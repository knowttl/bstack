import { after } from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, rmSync, unlinkSync } from 'node:fs'
import { cp, mkdtemp, readdir, readFile, readlink, rm, mkdir, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { Worker } from 'node:worker_threads'
import { cloneRepository, cloneSeed, sharedSeedSync } from './fixture-seed.ts'

type Snapshot = { [name: string]: string | { link: string } | Snapshot }
type CliResult = { status: number; stdout: string; stderr: string }

const checkout = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const bridgePath = join(checkout, 'tests', 'scripts', 'cli-worker-bridge.ts')
const workerPath = join(checkout, 'tests', 'scripts', 'cli-worker.ts')

let bridge: { worker: Worker; control: Int32Array; data: Uint8Array } | null = null

function closeBridge() {
  if (!bridge) return
  const active = bridge
  bridge = null
  active.worker.postMessage('shutdown')
  active.worker.unref()
}

after(() => closeBridge())
process.once('exit', () => closeBridge())

function ensureBridge() {
  if (!bridge) {
    const sab = new SharedArrayBuffer(4 * 1024 * 1024)
    const worker = new Worker(bridgePath, { workerData: { sab, workerPath } })
    worker.unref()
    const control = new Int32Array(sab, 0, 2)
    const data = new Uint8Array(sab, 8)
    const failBridge = (message: string) => {
      if (Atomics.load(control, 0) !== 0) return
      const bytes = Buffer.from(message, 'utf8')
      const count = Math.min(bytes.length, data.byteLength)
      data.set(bytes.subarray(0, count))
      Atomics.store(control, 1, count)
      Atomics.store(control, 0, 3)
      Atomics.notify(control, 0)
    }
    worker.on('error', error => failBridge(error.message))
    worker.on('exit', code => failBridge(`CLI worker bridge exited with code ${code}`))
    bridge = { worker, control, data }
  }
  return bridge
}

export function runWorkerScript(script: string, args: readonly string[], cwd: string, env: NodeJS.ProcessEnv, platform?: string, extra?: readonly unknown[]): CliResult {
  if (env.NODE_OPTIONS) {
    const injected = platform ? ['--import', join(checkout, 'tests', 'inputs', 'injected-platform.ts')] : []
    const result = spawnSync(process.execPath, [...injected, script, ...args], {
      encoding: 'utf8', maxBuffer: Infinity, cwd, env: platform ? { ...env, BSTACK_TEST_PLATFORM: platform } : env
    })
    return { status: result.status ?? 1, stdout: result.stdout, stderr: result.stderr }
  }
  const active = ensureBridge()
  const cleanEnv: Record<string, string> = {}
  for (const [key, value] of Object.entries(env)) {
    if (value !== undefined) cleanEnv[key] = value
  }
  Atomics.store(active.control, 0, 0)
  active.worker.postMessage({ script, args: [...args], cwd, env: cleanEnv, platform, extra: extra ? [...extra] : undefined })
  Atomics.wait(active.control, 0, 0)
  const state = Atomics.load(active.control, 0)
  const length = Atomics.load(active.control, 1)
  const text = Buffer.from(active.data.subarray(0, length)).toString('utf8')
  if (state === 3) {
    closeBridge()
    throw new Error(text)
  }
  const raw = state === 2 ? readOverflow(text) : text
  const parsed = JSON.parse(raw) as { exitCode: number; stdout: string; stderr: string }
  return { status: parsed.exitCode, stdout: parsed.stdout, stderr: parsed.stderr }
}

function readOverflow(path: string) {
  try {
    return readFileSync(path, 'utf8')
  } finally {
    try { unlinkSync(path) } catch {}
  }
}

export function git(repo: string, ...args: readonly string[]) {
  const result = spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  return result.stdout.trim()
}

export function build(t: import('node:test').TestContext, name: string) {
  const seed = sharedSeedSync(`fixture-${name}`, directory => {
    const result = spawnSync(process.execPath, [join(checkout, 'tests', 'fixtures', 'build.ts'), name], { encoding: 'utf8' })
    assert.equal(result.status, 0, result.stderr)
    const fixture = JSON.parse(result.stdout.trim())
    cpSync(fixture.path, join(directory, 'fixture'), { recursive: true, verbatimSymlinks: true })
    rmSync(fixture.path, { recursive: true, force: true })
  })
  const path = mkdtempSync(join(tmpdir(), `bstack-${name}-`))
  t.after(() => rm(path, { recursive: true, force: true }))
  cpSync(join(seed, 'fixture'), path, { recursive: true, verbatimSymlinks: true })
  return path
}

export async function emptyRepo(t: import('node:test').TestContext) {
  const seed = sharedSeedSync('empty-git-repo', directory => {
    git(directory, 'init', '-q', '--template=')
  })
  const directory = await mkdtemp(join(tmpdir(), 'bstack discovery ü & [scope] '))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const repo = join(directory, 'target')
  cpSync(seed, repo, { recursive: true })
  return { directory, repo }
}

export async function repositoryFixture(t: import('node:test').TestContext, paths: readonly string[]) {
  const directory = await cloneSeed(t, paths.map((path) => join(checkout, path)), 'repository', async seed => {
    const repo = join(seed, 'target')
    await mkdir(repo)
    git(repo, 'init', '-q', '--template=')
    for (const path of paths) {
      await mkdir(dirname(join(repo, path)), { recursive: true })
      await cp(join(checkout, path), join(repo, path), { recursive: true,
        filter: source => !source.split(/[\\/]/).includes('node_modules') })
    }
    await symlink(join(checkout, 'node_modules'), join(repo, 'node_modules'), 'dir')
    await mkdir(join(repo, '.git/info'), { recursive: true })
    await writeFile(join(repo, '.git/info/exclude'), 'node_modules\n')
    git(repo, 'add', '.')
    git(repo, '-c', 'gc.auto=0', '-c', 'maintenance.auto=0', '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'Fixture base')
    git(repo, 'repack', '-a', '-d', '-q')
  }, async (seed, directory) => {
    const repo = join(directory, 'target')
    cpSync(join(seed, 'target'), repo, { recursive: true, verbatimSymlinks: true })
  })
  return join(directory, 'target')
}

function runSkill(skill: string, command: string, repo: string, env: NodeJS.ProcessEnv, extra: readonly string[], platform?: string) {
  const script = join(checkout, 'skills', skill, 'scripts', `${skill}.mjs`)
  const result = runWorkerScript(script, [...command.split(' '), '--repo', repo, '--json', ...extra], tmpdir(), env, platform)
  assert.equal(result.stderr.replace(/^\(node:\d+\) ExperimentalWarning: SQLite is an experimental feature and might change at any time\n\(Use `node --trace-warnings \.\.\.` to show where the warning was created\)\n/m, ''), '')
  return { exit: result.status, ...JSON.parse(result.stdout) }
}

export function run(command: string, repo: string, env = process.env, extra: readonly string[] = [], platform?: string) {
  return runSkill('repo-audit', command, repo, env, extra, platform)
}

export function runMaintenance(command: string, repo: string, env = process.env, extra: readonly string[] = [], platform?: string) {
  return runSkill('maintenance', command, repo, env, extra, platform)
}

export function runArchitecture(command: string, repo: string, env = process.env, extra: readonly string[] = [], platform?: string) {
  return runSkill('architecture', command, repo, env, extra, platform)
}

export function runGarden(command: string, repo: string, env = process.env, extra: readonly string[] = []) {
  return runSkill('garden', command, repo, env, extra)
}

export function runFormal(command: string, repo: string, env = process.env, extra: readonly string[] = []) {
  return runSkill('formal-verification', command, repo, env, extra)
}

export function runVerification(command: string, repo: string, env = process.env, extra: readonly string[] = []) {
  const script = join(checkout, 'skills', 'verification', 'scripts', 'verification.mjs')
  const result = runWorkerScript(script, [...command.split(' '), '--repo', repo, '--json', ...extra], tmpdir(), env)
  assert.equal(result.stderr, '')
  return { exit: result.status, ...JSON.parse(result.stdout) }
}

export async function snapshot(directory: string): Promise<Snapshot> {
  const files: Snapshot = {}
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)
    files[entry.name] = entry.isSymbolicLink() ? { link: await readlink(path) } : entry.isDirectory() ? await snapshot(path) : createHash('sha256').update(await readFile(path)).digest('hex')
  }
  return files
}
