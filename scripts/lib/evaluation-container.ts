import type { Check, ContainerTurn, Execution, HostedRecord, MachineCheck, ProcessCapture } from './evaluation-types.ts'
import { readFile, writeFile, rm, mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { execFileSync, spawn } from 'node:child_process'
import { performance } from 'node:perf_hooks'
import { root, fail } from './evaluation.ts'
import { hashBytes, canonicalJSON } from '../../runtime/scripts/lib/fingerprint.ts'

export const image = 'bstack-eval-toolchain:node24-codex0.162.1'

const dockerVersionCache = new Map<string, ProcessCapture>()
const assertionProgramCache = new Map<string, Promise<string>>()

function captureDirect(executable: string, args: readonly string[], cwd: string, timeoutMs: number, outputLimitBytes: number): Promise<ProcessCapture> {
  return new Promise(done => {
    const started = performance.now()
    let stdout = Buffer.alloc(0)
    let stderr = Buffer.alloc(0)
    let timedOut = false
    let error: string | null = null
    let outputTruncated = false
    const proc = spawn(executable, args, { cwd, env: process.env, shell: false, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] })
    proc.stdout.on('data', chunk => { outputTruncated ||= stdout.length + chunk.length > outputLimitBytes; stdout = Buffer.concat([stdout, chunk]).subarray(-outputLimitBytes) })
    proc.stderr.on('data', chunk => { outputTruncated ||= stderr.length + chunk.length > outputLimitBytes; stderr = Buffer.concat([stderr, chunk]).subarray(-outputLimitBytes) })
    proc.on('error', failure => { error = failure.message })
    const timer = setTimeout(() => {
      timedOut = true
      if (proc.pid) {
        try { process.kill(process.platform === 'win32' ? proc.pid : -proc.pid, 'SIGKILL') } catch {}
      }
    }, timeoutMs)
    proc.on('close', (exitCode, signal) => {
      clearTimeout(timer)
      done({
        status: error ? 'blocked' : exitCode === 0 && !timedOut ? 'passed' : 'failed',
        stdout: stdout.toString('utf8'),
        stderr: stderr.toString('utf8'),
        durationMs: performance.now() - started,
        exitCode,
        signal,
        timedOut,
        cancelled: false,
        outputTruncated,
        error
      })
    })
  })
}

async function docker(args: readonly string[], timeoutMs = 120000, outputLimitBytes = 16777216): Promise<Execution> {
  const pathKey = process.env.PATH ?? ''
  let toolVersion = pathKey ? dockerVersionCache.get(pathKey) : undefined
  if (!toolVersion) {
    toolVersion = await captureDirect('docker', ['--version'], root, timeoutMs, outputLimitBytes)
    if (toolVersion.status !== 'passed') return { ...toolVersion, toolVersion }
    if (pathKey) dockerVersionCache.set(pathKey, toolVersion)
  }
  return { ...await captureDirect('docker', args, root, timeoutMs, outputLimitBytes), toolVersion }
}

function completed(result: ProcessCapture, operation: string) {
  if (result.status !== 'passed' || result.outputTruncated) fail(`Evaluation container ${operation} failed: ${result.stderr || result.error || result.exitCode}`)
  return result.stdout.trim()
}

export async function createContainer(name: string, imageId: string, paths: readonly string[], workdir: string, env: NodeJS.ProcessEnv) {
  const mounts = paths.map((path) => ({ Type: 'bind', Source: path, Destination: path, RW: true }))
  const environment = Object.entries(env).filter(([key]) => key !== 'PATH').flatMap(([key, value]) => ['--env', `${key}=${value}`])
  const user = `${process.getuid!()}:${process.getgid!()}`
  const options = ['--name', name, '--user', user, '--network', 'bridge', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
    '--cpus', '2', '--memory', '4g', '--workdir', workdir,
    ...mounts.flatMap(mount => ['--mount', `type=bind,source=${mount.Source},target=${mount.Destination}`]), ...environment]
  completed(await docker(['create', ...options, imageId, 'node', '-e', 'setInterval(() => {}, 2147483647)']), 'creation')
  const actual = JSON.parse(completed(await docker(['inspect', name]), 'inspection'))[0]
  const observed = actual.Mounts.map(({ Type, Source, Destination, RW }: (typeof mounts)[number]) => ({ Type, Source, Destination, RW }))
  const byDestination = (left: (typeof mounts)[number], right: (typeof mounts)[number]) => left.Destination.localeCompare(right.Destination)
  if (canonicalJSON(observed.sort(byDestination)) !== canonicalJSON([...mounts].sort(byDestination)) || actual.Image !== imageId || actual.Config.User !== user ||
      actual.HostConfig.Privileged || actual.HostConfig.NetworkMode !== 'bridge' ||
      actual.HostConfig.NanoCpus !== 2_000_000_000 || actual.HostConfig.Memory !== 4 * 1024 ** 3 ||
      Object.keys(actual.HostConfig.PortBindings ?? {}).length || actual.HostConfig.VolumesFrom?.length ||
      actual.HostConfig.CapAdd?.length || canonicalJSON(actual.HostConfig.CapDrop) !== canonicalJSON(['ALL']) ||
      !actual.HostConfig.SecurityOpt.includes('no-new-privileges')) fail('Evaluation container configuration does not match the isolated execution contract.')
  return { name, imageId, mounts, user, network: 'bridge', privileged: false, publishedPorts: [], verified: true }
}

export async function containerTurn(record: HostedRecord, args: readonly string[], env: NodeJS.ProcessEnv, capture: (result: Execution) => Promise<void>) {
  const committed = (path: string) => execFileSync('git', ['show', `${record.sourceRevision}:${path}`], { cwd: root, maxBuffer: 16777216 })
  const imageData = JSON.parse(completed(await docker(['image', 'inspect', image]), 'image inspection'))[0]
  const recipeHash = hashBytes(await readFile(join(root, 'tests/eval/container/Dockerfile')))
  if (!/^sha256:[a-f0-9]{64}$/.test(imageData.Id)) fail('Evaluation image has no immutable image ID.')
  if (record.execution && (record.execution.imageId !== imageData.Id || record.execution.recipeHash !== recipeHash)) fail('Evaluation container image changed during this conversation.')
  record.execution ??= { method: 'docker', image, imageId: imageData.Id, recipeHash, turns: [] }
  const name = `bstack-eval-${randomUUID()}`
  const turn: ContainerTurn = { name, imageId: imageData.Id, verified: false }
  record.execution.turns.push(turn)
  try {
    Object.assign(turn, await createContainer(name, imageData.Id, [record.fixture.path, record.isolation.home], record.fixture.path, env))
    completed(await docker(['start', name]), 'startup')
    if (record.fixture.name.startsWith('py-') && !record.fixtureRuntime) {
      const prepared = await docker(['exec', name,
        'sh', '-c', 'mkdir -p "$XDG_CACHE_HOME" && cp -R /opt/uv-cache "$XDG_CACHE_HOME/uv" && uv sync --locked --offline --python 3.12.15'])
      completed(prepared, 'locked Python fixture preparation')
      record.fixtureRuntime = { imageId: imageData.Id, python: '3.12.15', result: prepared }
    }
    const query = 'const {execFile}=require("node:child_process");const {promisify}=require("node:util");const run=promisify(execFile);const [executable,...args]=JSON.parse(process.argv[1]);' +
      'Promise.all([run("git",["--version"],{encoding:"utf8"}),run("npm",["--version"],{encoding:"utf8"}),run(executable,args,{encoding:"utf8"})]).then(([g,n,a])=>' +
      'console.log(JSON.stringify({node:process.version,git:g.stdout.trim(),npm:n.stdout.trim(),agent:a.stdout.trim()})))'
    const version = await docker(['exec', name,
      'node', '-e', query, JSON.stringify([record.adapter.executable, ...record.adapter.versionArgs])])
    const toolchain = JSON.parse(completed(version, 'toolchain version query'))
    if (Object.entries(toolchain).some(([key, value]) => record.tools[key] && record.tools[key] !== value)) fail('Evaluation container tool versions differ from the recorded toolchain.')
    turn.toolchain = toolchain
    record.execution.toolchain = toolchain
    const checks = record.scenario.checks.filter((check): check is Check & { machine: MachineCheck } => Boolean(check.machine))
    let program: string | null = null
    if (checks.length) {
      const cacheKey = `${root}\0${record.sourceRevision}`
      let cached = assertionProgramCache.get(cacheKey)
      if (!cached) {
        cached = (async () => (await (await import('esbuild')).transform(committed('tests/eval/container/assertions.ts').toString('utf8'), { loader: 'ts', format: 'esm', target: 'node24' })).code)()
        assertionProgramCache.set(cacheKey, cached)
      }
      program = await cached
    }
    async function assertions(input: { action: 'snapshot' } | { action: 'evaluate'; checks: Check[]; before: unknown; events: unknown[]; installer?: Execution; skills?: Record<string, string> }) {
      const path = join(record.isolation.home, 'tmp', `${name}-assertions.json`)
      const grader = join(record.isolation.home, 'tmp', `${name}-grader`)
      try {
        if (input.action === 'evaluate') {
          input.skills = {}
          for (const skill of new Set(checks.filter((check) => check.machine.type === 'citeCheck').map(check => check.skill))) {
            const paths = execFileSync('git', ['ls-tree', '-r', '--name-only', '-z', record.sourceRevision, '--',
              `skills/${skill}/scripts`, `skills/${skill}/schemas`], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean)
            for (const path of paths) {
              const destination = join(grader, skill, ...path.slice(`skills/${skill}/`.length).split('/'))
              await mkdir(dirname(destination), { recursive: true })
              await writeFile(destination, committed(path), { mode: 0o600 })
            }
            input.skills[skill] = join(grader, skill, 'scripts', `${skill}.mjs`)
          }
        }
        await writeFile(path, JSON.stringify({ kind: record.fixture.kind, ...input }), { mode: 0o600 })
        const result = await docker(['exec', name,
          'node', '--input-type=module', '-e', program!, path],
          120000 * (1 + checks.filter((check) => ['command', 'citeCheck'].includes(check.machine.type)).length))
        return JSON.parse(completed(result, 'machine assertions'))
      } finally {
        await rm(path, { force: true })
        await rm(grader, { recursive: true, force: true })
      }
    }
    if (checks.length && !record.fixtureSnapshot) record.fixtureSnapshot = await assertions({ action: 'snapshot' })
    const result = await docker(['exec', name, record.adapter.executable, ...args], record.adapter.timeoutMs, record.adapter.outputLimitBytes)
    result.toolVersion = { ...version, stdout: `${toolchain.agent}\n` }
    await capture(result)
    if (checks.length && record.turns.length === record.scenario.answers.length + 1) {
      const events = record.turns.map((turn) => turn.result.stdout)
        .flatMap(stdout => stdout.trim().split(/\r?\n/).map(line => JSON.parse(line)))
      record.machineResults = await assertions({ action: 'evaluate', checks, before: record.fixtureSnapshot,
        events, installer: record.installer })
    }
  } finally {
    const removal = await docker(['rm', '--force', name])
    if (removal.status !== 'passed' && !/No such container/.test(removal.stderr)) completed(removal, 'cleanup')
    turn.removedAt = new Date().toISOString()
  }
}
