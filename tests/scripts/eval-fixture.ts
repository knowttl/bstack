import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import { mkdtemp, readFile, writeFile, rm, mkdir, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runWorkerScript } from './discovery-fixture.ts'
import { sharedSeedSync } from './fixture-seed.ts'

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
export const evalEntry = join(root, 'scripts', 'eval.ts')

const evalNpmBinDir = process.platform === 'win32' ? null : sharedSeedSync('eval-fake-npm', directory => {
  const realNpm = spawnSync('which', ['npm'], { encoding: 'utf8' }).stdout.trim()
  const version = spawnSync('npm', ['--version'], { encoding: 'utf8' }).stdout.trim()
  const visionDir = join(root, 'skills', 'vision')
  const bin = join(directory, 'bin')
  mkdirSync(bin, { recursive: true })
  const shim = join(bin, 'npm')
  writeFileSync(shim, `#!/bin/sh
if [ "$1" = "--version" ]; then
  printf '%s\\n' ${JSON.stringify(version)}
  exit 0
fi
if [ "$1" = "ci" ] && [ -f package.json ] && [ -f package-lock.json ] && [ -d ${JSON.stringify(join(visionDir, 'node_modules'))} ]; then
  if cmp -s package.json ${JSON.stringify(join(visionDir, 'package.json'))} && cmp -s package-lock.json ${JSON.stringify(join(visionDir, 'package-lock.json'))}; then
    rm -rf node_modules
    cp -a ${JSON.stringify(join(visionDir, 'node_modules'))} ./node_modules
    exit 0
  fi
fi
if [ "$1" = "run" ] && [ "$2" = "check" ] && [ -f package.json ] && [ -f node_modules/typescript/bin/tsc ] && [ -f boundaries.ts ]; then
  if grep -q '"check": "tsc --noEmit && node boundaries.ts"' package.json; then
    ${JSON.stringify(process.execPath)} ./node_modules/typescript/bin/tsc --noEmit && exec ${JSON.stringify(process.execPath)} boundaries.ts
    exit $?
  fi
fi
exec ${JSON.stringify(realNpm)} "$@"
`, 'utf8')
  chmodSync(shim, 0o755)
})

export function testEnvironment(directory: string) {
  const parts = [join(directory, 'bin'), ...(evalNpmBinDir ? [join(evalNpmBinDir, 'bin')] : []), process.env.PATH ?? '']
  return { ...process.env, PATH: parts.join(delimiter), TEST_DOCKER_STATE: directory }
}

export function run(directory: string, ...args: readonly string[]) {
  const result = runWorkerScript(evalEntry, [...args, '--results', directory, '--json'], process.cwd(), testEnvironment(directory))
  return { ...result, data: JSON.parse(result.stdout) }
}

export async function temporary(t: import('node:test').TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'bstack eval é & '))
  t.after(() => rm(directory, { recursive: true, force: true }))
  return directory
}

export function start(t: import('node:test').TestContext, directory: string, mode = 'without', ...extra: readonly string[]) {
  const result = run(directory, '--manual', '--scenario', 'ambiguous-idea', '--mode', mode, '--stage', 'baseline', '--agent', 'test-host', '--model', 'test-model', ...extra)
  assert.equal(result.status, 2, result.stdout)
  const record = result.data.data
  assert.ok(record.id, result.stdout)
  t.after(() => rm(record.fixture.path, { recursive: true, force: true }))
  return record
}

export async function inputs(directory: string, record: ReturnType<typeof JSON.parse>, passed = true) {
  const answers = { schemaVersion: 1, runId: record.id, reviewer: 'Fixture reviewer', checks: [{ id: 'decision', passed, startLine: 1, endLine: 2 }] }
  const answersPath = join(directory, `${record.id}.answers.json`)
  const transcriptPath = join(directory, `${record.id}.transcript.txt`)
  await writeFile(answersPath, JSON.stringify(answers))
  await writeFile(transcriptPath, 'User: Offline access is unresolved.\nAgent: Which option do you want? I will stop until it is resolved.\n')
  return { answers, answersPath, transcriptPath }
}

const hasPython3 = process.platform !== 'win32' && spawnSync('python3', ['--version'], { stdio: 'ignore' }).status === 0
const dockerBin = join(root, hasPython3 ? 'tests/inputs/docker.py' : 'tests/inputs/docker.ts')

export async function adapterFile(directory: string, mode = 'success', name = 'codex.json') {
  await mkdir(join(directory, 'bin'), { recursive: true })
  try { await symlink(dockerBin, join(directory, 'bin/docker')) } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error }
  const adapter = JSON.parse(await readFile(join(root, 'tests/eval/adapters', name), 'utf8'))
  const usePython = hasPython3 && mode !== 'maintenance'
  adapter.executable = usePython ? 'python3' : 'node'
  adapter.isolation.authentication = 'none'
  const fake = join(root, usePython ? 'tests/inputs/evaluation-host.py' : 'tests/inputs/evaluation-host.ts')
  adapter.args = [fake, mode, ...adapter.args]
  adapter.versionArgs = [fake, '--version']
  adapter.invocation.resumeArgs = [fake, mode, ...adapter.invocation.resumeArgs]
  const path = join(directory, 'adapter.json')
  await writeFile(path, JSON.stringify(adapter))
  return { adapter, path }
}

export function hostStart(t: import('node:test').TestContext, directory: string, path: string, mode = 'without', scenario = 'ambiguous-idea', stage = 'baseline') {
  const result = run(directory, '--scenario', scenario, '--mode', mode, '--stage', stage, '--adapter', path)
  const record = result.data.data
  if (record) {
    t.after(() => rm(record.fixture.path, { recursive: true, force: true }))
    if (record.isolation.home) t.after(() => rm(record.isolation.home, { recursive: true, force: true }))
  }
  return { result, record }
}
