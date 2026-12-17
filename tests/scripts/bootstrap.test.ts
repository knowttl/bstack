import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, cpSync, mkdirSync, writeFileSync } from 'node:fs'
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { availableParallelism, cpus, tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn, spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { hash } from '../../scripts/lib/test-evidence.ts'
import { cloneSeed, sharedSeedSync } from './fixture-seed.ts'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const bootstrapNpmBinDir = process.platform === 'win32' ? null : sharedSeedSync('bootstrap-fake-npm', directory => {
  const realNpm = spawnSync('which', ['npm'], { encoding: 'utf8' }).stdout.trim()
  const version = spawnSync('npm', ['--version'], { encoding: 'utf8' }).stdout.trim()
  const bin = join(directory, 'bin')
  mkdirSync(bin, { recursive: true })
  const shim = join(bin, 'npm')
  writeFileSync(shim, `#!/bin/sh
if [ "$1" = "--version" ]; then
  printf '%s\\n' ${JSON.stringify(version)}
  exit 0
fi
exec ${JSON.stringify(realNpm)} "$@"
`, 'utf8')
  chmodSync(shim, 0o755)
})

function bootstrapEnv() {
  const { NODE_TEST_CONTEXT, ...inherited } = process.env
  return bootstrapNpmBinDir
    ? { ...inherited, PATH: `${join(bootstrapNpmBinDir, 'bin')}${delimiter}${inherited.PATH ?? ''}` }
    : inherited
}

async function sandbox(t: import('node:test').TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'bstack bootstrap '))
  t.after(() => rm(directory, { recursive: true, force: true }))
  await mkdir(join(directory, 'scripts'))
  await cp(join(root, 'scripts', 'test.ts'), join(directory, 'scripts', 'test.ts'))
  await cp(join(root, 'scripts', 'test-reporter.ts'), join(directory, 'scripts', 'test-reporter.ts'))
  await mkdir(join(directory, 'scripts', 'lib'))
  await cp(join(root, 'scripts', 'lib', 'external-load.ts'), join(directory, 'scripts', 'lib', 'external-load.ts'))
  return directory
}

function run(directory: string, ...args: readonly string[]) {
  return spawnSync(process.execPath, [join(directory, 'scripts', 'test.ts'), ...args], { encoding: 'utf8', env: bootstrapEnv() })
}

test('discovery sorts explicit suites and excludes fixture, dependency and evaluation tests', async t => {
  const directory = await sandbox(t)
  for (const folder of ['scripts', 'package-check', 'scripts/node_modules', 'eval/workspace', 'fixtures/excluded']) {
    await mkdir(join(directory, 'tests', folder), { recursive: true })
  }
  await writeFile(join(directory, 'tests', 'scripts', 'z.test.ts'), "import test from 'node:test'\ntest('script suite executed', () => {})\n")
  await writeFile(join(directory, 'tests', 'package-check', 'a.test.ts'), "import test from 'node:test'\ntest('package suite executed', () => {})\n")
  for (const folder of ['fixtures/excluded', 'scripts/node_modules', 'eval/workspace']) {
    await cp(join(root, 'tests', 'fixtures', 'excluded', 'failing.test.ts'), join(directory, 'tests', folder, 'failing.test.ts'))
  }
  const result = run(directory)
  assert.equal(result.status, 0, result.stderr + result.stdout)
  assert.match(result.stdout, /Selected 2 suite\(s\): tests[\\/]package-check[\\/]a.test.ts, tests[\\/]scripts[\\/]z.test.ts/)
  assert.match(result.stdout, /# tests 2/)
  assert.match(result.stdout, /script suite executed/)
  assert.match(result.stdout, /package suite executed/)
})

test('task selection executes a deduplicated union and rejects unknown tasks', async t => {
  const directory = await sandbox(t)
  await mkdir(join(directory, 'tests', 'scripts'), { recursive: true })
  await writeFile(join(directory, 'tests', 'tasks.json'), JSON.stringify({
    'T0.1': ['tests/scripts/selected.test.ts'], 'other': ['tests/scripts/selected.test.ts', 'tests/scripts/second.test.ts']
  }))
  await writeFile(join(directory, 'tests', 'scripts', 'selected.test.ts'), "import test from 'node:test'\ntest('registered suite executed', () => {})\n")
  await writeFile(join(directory, 'tests', 'scripts', 'second.test.ts'), "import test from 'node:test'\ntest('second suite executed', () => {})\n")
  await cp(join(root, 'tests', 'fixtures', 'excluded', 'failing.test.ts'), join(directory, 'tests', 'scripts', 'other.test.ts'))
  const selected = run(directory, '--task', 'T0.1', '--task', 'other', '--task', 'T0.1')
  assert.equal(selected.status, 0, selected.stderr + selected.stdout)
  assert.match(selected.stdout, /registered suite executed/)
  assert.match(selected.stdout, /# tests 2\n/)
  assert.match(selected.stdout, /second suite executed/)
  const unknown = run(directory, '--task', 'T0.1', '--task', 'T99')
  assert.equal(unknown.status, 1)
  assert.match(unknown.stderr, /Unknown task: T99/)
})

for (const args of [['--task'], ['--task', 'T0.1', '--typo', 'other'], ['--capture', '.cache/run.json', '--task', 'T0.1']]) {
  test(`invalid runner arguments fail: ${args.join(' ')}`, async t => {
    const result = run(await sandbox(t), ...args)
    assert.equal(result.status, 1)
    assert.match(result.stderr, /Usage: npm test/)
  })
}

test('an empty selected suite fails', async t => {
  const directory = await sandbox(t)
  const result = run(directory)
  assert.equal(result.status, 1)
  assert.match(result.stderr, /No test suites selected/)
})

async function overlapSandbox(t: import('node:test').TestContext, suites: number) {
  const directory = await sandbox(t)
  await mkdir(join(directory, 'tests', 'scripts'), { recursive: true })
  await mkdir(join(directory, 'active'))
  const source = `import test from 'node:test'
import { appendFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
test('records overlapping suites', async () => {
  const active = ${JSON.stringify(join(directory, 'active'))}
  await writeFile(join(active, String(process.pid)), '')
  let peak = 0
  for (const deadline = Date.now() + 3000; Date.now() < deadline && peak < Number(process.env.EXPECTED_OVERLAP);) {
    peak = Math.max(peak, (await readdir(active)).length)
    await new Promise(resolve => setTimeout(resolve, 20))
  }
  await appendFile(${JSON.stringify(join(directory, 'peaks'))}, peak + '\\n')
  await new Promise(resolve => setTimeout(resolve, 200))
  await rm(join(active, String(process.pid)))
})
`
  for (let index = 0; index < suites; index++) await writeFile(join(directory, 'tests', 'scripts', `s${index}.test.ts`), source)
  return directory
}

function runWithConcurrency(directory: string, expected: number, concurrency?: string) {
  const { NODE_TEST_CONTEXT, BSTACK_TEST_CONCURRENCY, ...env } = process.env
  return spawnSync(process.execPath, [join(directory, 'scripts', 'test.ts')], { encoding: 'utf8',
    env: { ...env, EXPECTED_OVERLAP: String(expected), ...concurrency === undefined ? {} : { BSTACK_TEST_CONCURRENCY: concurrency } } })
}

async function peakOverlap(directory: string) {
  return Math.max(...(await readFile(join(directory, 'peaks'), 'utf8')).trim().split('\n').map(Number))
}

test('suites run on at most a third of the available cores by default', async t => {
  const expected = availableParallelism() < cpus().length
    ? Math.max(1, Math.min(availableParallelism(), Math.floor(cpus().length / 2)))
    : Math.max(1, Math.floor(availableParallelism() / 3))
  const directory = await overlapSandbox(t, expected + 2)
  const result = runWithConcurrency(directory, expected)
  assert.equal(result.status, 0, result.stderr + result.stdout)
  assert.equal(await peakOverlap(directory), expected)
})

test('BSTACK_TEST_CONCURRENCY overrides the default suite concurrency', async t => {
  const directory = await overlapSandbox(t, 4)
  const result = runWithConcurrency(directory, 2, '2')
  assert.equal(result.status, 0, result.stderr + result.stdout)
  assert.equal(await peakOverlap(directory), 2)
})

for (const value of ['0', '-1', 'two', '']) {
  test(`BSTACK_TEST_CONCURRENCY rejects ${JSON.stringify(value)}`, async t => {
    const result = runWithConcurrency(await overlapSandbox(t, 1), 1, value)
    assert.equal(result.status, 1)
    assert.match(result.stderr, /BSTACK_TEST_CONCURRENCY must be a positive integer/)
  })
}

async function suiteSandbox(t: import('node:test').TestContext, suites: Record<string, string>) {
  const directory = await sandbox(t)
  await mkdir(join(directory, 'tests', 'scripts'), { recursive: true })
  for (const [name, source] of Object.entries(suites)) await writeFile(join(directory, 'tests', 'scripts', `${name}.test.ts`), source)
  return directory
}

const listedSkip = 'transcripts releases early inspection streams across large host histories'

async function applyWindowsSkipsHere(directory: string) {
  const runner = join(directory, 'scripts', 'test.ts')
  const source = await readFile(runner, 'utf8')
  const applied = source.replace('when: windows,', 'when: true,')
  assert.notEqual(applied, source)
  await writeFile(runner, applied)
}

const passingSuite = "import test from 'node:test'\ntest('passes', () => {})\n"

for (const [path, concurrency] of [['single worker', '1'], ['parallel worker', '2']] as const) {
  for (const [kind, source] of [
    ['no tests', 'export {}\n'],
    ['only an empty suite', "import { describe } from 'node:test'\ndescribe('hollow', () => {})\n"]
  ] as const) {
    test(`the ${path} run rejects a file with ${kind} beside a passing one`, async t => {
      const directory = await suiteSandbox(t, { passing: passingSuite, hollow: source })
      const result = runWithConcurrency(directory, 1, concurrency)
      assert.equal(result.status, 1, result.stderr + result.stdout)
      assert.match(result.stderr, /^Test file ran no tests: tests\/scripts\/hollow\.test\.ts$/m)
      assert.doesNotMatch(result.stderr, /passing\.test\.ts/)
    })
  }

  test(`the ${path} run names every unlisted skip`, async t => {
    const directory = await suiteSandbox(t, {
      passing: passingSuite,
      skipping: `import test, { describe } from 'node:test'
test('runs', () => {})
test('declared skip', { skip: true }, () => {})
test('parent', async t => { await t.test('nested skip', t => t.skip('no network')) })
describe.skip('skipped suite', () => { test('hidden', () => {}) })
test.skip('${listedSkip}', () => {})
`
    })
    await applyWindowsSkipsHere(directory)
    const result = runWithConcurrency(directory, 1, concurrency)
    assert.equal(result.status, 1, result.stderr + result.stdout)
    assert.deepEqual(result.stderr.split('\n').filter(line => line.startsWith('Unexpected skip')).sort(), [
      'Unexpected skip in tests/scripts/skipping.test.ts: declared skip',
      'Unexpected skip in tests/scripts/skipping.test.ts: nested skip (no network)',
      'Unexpected skip in tests/scripts/skipping.test.ts: skipped suite',
      `Unexpected skip in tests/scripts/skipping.test.ts: ${listedSkip}`
    ])
  })

  test(`the ${path} run accepts a skip listed for its file`, async t => {
    const directory = await suiteSandbox(t, {
      passing: passingSuite,
      recall: `import test from 'node:test'\ntest.skip('${listedSkip}', () => {})\n`
    })
    await applyWindowsSkipsHere(directory)
    const result = runWithConcurrency(directory, 1, concurrency)
    assert.equal(result.status, 0, result.stderr + result.stdout)
    assert.match(result.stdout, /# skipped 1\n/)
  })
}

test('a skip listed for Windows is accepted only there', async t => {
  const directory = await suiteSandbox(t, {
    recall: `import test from 'node:test'\ntest.skip('${listedSkip}', () => {})\n`
  })
  const result = runWithConcurrency(directory, 1, '1')
  assert.equal(result.status, process.platform === 'win32' ? 0 : 1, result.stderr + result.stdout)
})

test('a skipped model checker test fails the run', async t => {
  const name = 'rule-proof passes unchanged on the charge-once pair with the pinned checker and records its version'
  const directory = await suiteSandbox(t, { formal: `import test from 'node:test'\ntest.skip('${name}', () => {})\n` })
  const result = runWithConcurrency(directory, 1, '1')
  assert.equal(result.status, 1, result.stderr + result.stdout)
  assert.ok(result.stderr.includes(`Unexpected skip in tests/scripts/formal.test.ts: ${name}`), result.stderr)
})

const evidenceSeedInputs = ['scripts', 'runtime/scripts/lib'].map(path => join(root, path))

async function evidenceSandbox(t: import('node:test').TestContext, source = "import test from 'node:test'\ntest('recorded behaviour', () => {})\n") {
  const directory = await cloneSeed(t, evidenceSeedInputs, { evidenceSandbox: source }, async seed => {
    const target = join(seed, 'target')
    await mkdir(target, { recursive: true })
    await cp(join(root, 'scripts'), join(target, 'scripts'), { recursive: true })
    await cp(join(root, 'node_modules', 'acorn'), join(target, 'node_modules', 'acorn'), { recursive: true })
    await cp(join(root, 'runtime', 'scripts', 'lib'), join(target, 'runtime', 'scripts', 'lib'), { recursive: true })
    await mkdir(join(target, 'tests', 'scripts'), { recursive: true })
    await writeFile(join(target, 'tests', 'scripts', 'selected.test.ts'), source)
    await writeFile(join(target, '.gitignore'), '.cache/\nnode_modules/\n')
    for (const args of [['init', '-q', '--template='], ['add', '.'], ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'initial'],
      ['update-ref', 'refs/remotes/origin/main', 'HEAD']]) {
      const result = spawnSync('git', args, { cwd: target, encoding: 'utf8' })
      assert.equal(result.status, 0, result.stderr)
    }
  }, async (seed, destination) => {
    cpSync(join(seed, 'target'), join(destination, 'target'), { recursive: true, verbatimSymlinks: true })
  })
  return join(directory, 'target')
}

function attach(directory: string, runPath = '.cache/run.json') {
  return spawnSync(process.execPath, [join(directory, 'scripts', 'task-evidence.ts'), runPath, 'speed'],
    { cwd: directory, encoding: 'utf8', env: bootstrapEnv() })
}

test('ordinary full-suite invocation retains attachable evidence in a Git checkout', async t => {
  const directory = await evidenceSandbox(t)
  assert.equal(run(directory).status, 0)
  assert.equal(attach(directory, '.cache/full-suite.json').status, 0)
})

test('post-capture documentation attaches while source changes require fresh evidence', async t => {
  const directory = await evidenceSandbox(t)
  await mkdir(join(directory, 'docs'))
  const plan = '# Plan\n## Progress\nPending\n## Acceptance case coverage\nBound assignments\n'
  await writeFile(join(directory, 'docs/implementation-plan.md'), plan)
  assert.equal(spawnSync('git', ['add', '.'], { cwd: directory }).status, 0)
  assert.equal(spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'plan'], { cwd: directory }).status, 0)
  assert.equal(run(directory, '--capture', '.cache/run.json').status, 0)
  await writeFile(join(directory, 'README.md'), 'Updated usage prose\n')
  await writeFile(join(directory, 'docs/usage.md'), 'Usage prose\n')
  await writeFile(join(directory, 'tests/scripts/selected.contract.md'), 'Contract prose\n')
  await writeFile(join(directory, 'docs/implementation-plan.md'), plan.replace('Pending', 'Completed'))
  const attached = attach(directory)
  assert.equal(attached.status, 0, attached.stderr + attached.stdout)
  const record = JSON.parse(await readFile(join(directory, 'tests/eval/results/tasks/speed.json'), 'utf8'))
  assert.deepEqual(record.validation.postCaptureDocumentation, [
    { path: 'README.md', before: null, after: { path: 'README.md', executable: false, sha256: hash('Updated usage prose\n') } },
    { path: 'docs/implementation-plan.md', before: { path: 'docs/implementation-plan.md', executable: false, sha256: hash(plan) },
      after: { path: 'docs/implementation-plan.md', executable: false, sha256: hash(plan.replace('Pending', 'Completed')) } },
    { path: 'docs/usage.md', before: null, after: { path: 'docs/usage.md', executable: false, sha256: hash('Usage prose\n') } },
    { path: 'tests/scripts/selected.contract.md', before: null,
      after: { path: 'tests/scripts/selected.contract.md', executable: false, sha256: hash('Contract prose\n') } }
  ])
  await writeFile(join(directory, 'docs/implementation-plan.md'), plan.replace('Bound assignments', 'Changed assignments'))
  assert.equal(attach(directory).status, 1)
  await writeFile(join(directory, 'docs/implementation-plan.md'), plan.replace('Pending', 'Completed'))
  await writeFile(join(directory, 'tests/scripts/selected.test.ts'), '// changed source\n')
  const rejected = attach(directory)
  assert.equal(rejected.status, 1)
  assert.match(rejected.stderr, /Commit source inputs before attaching evidence/)
})

test('ordinary tests execute without a base and invalidate older capture', async t => {
  const directory = await evidenceSandbox(t)
  assert.equal(run(directory).status, 0)
  const removed = spawnSync('git', ['update-ref', '-d', 'refs/remotes/origin/main'], { cwd: directory })
  assert.equal(removed.status, 0)
  const result = run(directory)
  assert.equal(result.status, 0, result.stderr + result.stdout)
  assert.match(result.stdout, /recorded behaviour/)
  assert.match(result.stdout, /# tests 1/)
  assert.equal(attach(directory, '.cache/full-suite.json').status, 1)
  assert.equal(run(directory, '--capture', '.cache/run.json').status, 1)
})

test('Windows evidence environment launches the npm JavaScript entry point', async t => {
  const directory = await sandbox(t)
  const cli = join(directory, 'npm-cli.js')
  await writeFile(cli, "console.log('11.13.0')\n")
  const result = spawnSync(process.execPath, ['--input-type=module', '-e',
    `import { environment } from ${JSON.stringify(join(root, 'scripts/lib/test-evidence.ts'))};
    Object.defineProperty(process, 'platform', { value: 'win32' });
    console.log(JSON.stringify(await environment()));`],
  { encoding: 'utf8', env: { ...process.env, npm_execpath: cli } })
  assert.equal(result.status, 0, result.stderr)
  assert.equal(JSON.parse(result.stdout).tools.npm, '11.13.0')
})

test('attachment preserves inventory paths and captured artifact hashes', async t => {
  const directory = await evidenceSandbox(t)
  await cp(join(root, 'tests/fixtures/installer-collision'), join(directory, 'tests/fixtures/installer-collision'), { recursive: true })
  const staged = spawnSync('git', ['add', '.'], { cwd: directory })
  assert.equal(staged.status, 0)
  const committed = spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'fixture'], { cwd: directory })
  assert.equal(committed.status, 0)
  assert.equal(run(directory, '--capture', '.cache/run.json').status, 0)
  assert.equal(attach(directory).status, 0)
  const capture = JSON.parse(await readFile(join(directory, '.cache/run.json'), 'utf8'))
  const record = JSON.parse(await readFile(join(directory, 'tests/eval/results/tasks/speed.json'), 'utf8'))
  assert.deepEqual(record.validation.inputs, capture.inputs)
  assert.equal(hash(JSON.stringify(record.validation.inputs.files)), record.validation.inputs.sha256)
  assert.equal(hash(await readFile(join(directory, record.commands[0].outputArtifact))), record.validation.outputSha256)
  assert.equal(hash(await readFile(join(directory, record.validation.eventsArtifact))), record.validation.eventsSha256)
})

test('capture and attachment bind task artifacts consumed by tests', async t => {
  const directory = await evidenceSandbox(t,
    "import test from 'node:test'\nimport assert from 'node:assert/strict'\nimport { readFileSync } from 'node:fs'\ntest('consumed task evidence', () => assert.equal(readFileSync('tests/eval/results/tasks/T0.5.C5b.node24-check.txt', 'utf8'), 'check-package: passed\\n'))\n")
  const artifact = join(directory, 'tests/eval/results/tasks/T0.5.C5b.node24-check.txt')
  await mkdir(dirname(artifact), { recursive: true })
  await writeFile(artifact, 'check-package: passed\n')
  await writeFile(join(directory, 'tests/eval/results/tasks/other.json'), '{}\n')
  assert.equal(spawnSync('git', ['add', '.'], { cwd: directory }).status, 0)
  assert.equal(spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'consumed task evidence'], { cwd: directory }).status, 0)
  assert.equal(run(directory, '--capture', '.cache/run.json').status, 0)
  assert.equal(attach(directory).status, 0)
  const record = JSON.parse(await readFile(join(directory, 'tests/eval/results/tasks/speed.json'), 'utf8'))
  assert.ok(record.validation.inputs.files.some((file: NonNullable<typeof record.validation.inputs.files>[number]) => file.path === 'tests/eval/results/tasks/T0.5.C5b.node24-check.txt'))
  assert.ok(record.validation.inputs.files.some((file: NonNullable<typeof record.validation.inputs.files>[number]) => file.path === 'tests/eval/results/tasks/other.json'))
  await rm(artifact)
  assert.equal(run(directory, '--capture', '.cache/dirty.json').status, 1)
  assert.equal(attach(directory).status, 1)
  assert.equal(spawnSync('git', ['add', '-u'], { cwd: directory }).status, 0)
  assert.equal(spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'delete consumed evidence'], { cwd: directory }).status, 0)
  const stale = attach(directory)
  assert.equal(stale.status, 1)
  assert.match(stale.stderr, /Evidence inputs or environment changed/)
  assert.equal(run(directory).status, 1)
})

test('capture streams TAP and stderr before a blocked suite finishes', { timeout: 15000 }, async t => {
  const server = createServer()
  t.after(() => { server.closeAllConnections(); server.close() })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const request = once(server, 'request')
  const directory = await evidenceSandbox(t,
    `import test from 'node:test'\ntest('live progress', () => { console.log('stdout progress'); console.error('stderr progress') })\ntest('blocked suite', async () => { await fetch('http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}/release') })\n`)
  const { NODE_TEST_CONTEXT, ...env } = process.env
  const child = spawn(process.execPath, [join(directory, 'scripts/test.ts'), '--capture', '.cache/run.json'],
    { cwd: directory, env, stdio: ['ignore', 'pipe', 'pipe'] })
  t.after(() => child.kill())
  const completion = once(child, 'close')
  let terminal = ''
  const progress = new Promise<void>(resolve => {
    const receive = (chunk: Buffer) => {
      terminal += chunk
      if (terminal.includes('ok 1 - live progress') && terminal.includes('stdout progress') && terminal.includes('stderr progress')) resolve()
    }
    child.stdout.on('data', receive)
    child.stderr.on('data', receive)
  })
  const [, response] = await request
  await progress
  assert.equal(child.exitCode, null)
  response.end('continue')
  const [code] = await completion
  assert.equal(code, 0, terminal)
  const output = await readFile(join(directory, '.cache/run.json.tap'), 'utf8')
  assert.match(output, /stdout progress/)
  assert.match(output, /stderr progress/)
  assert.match(output, /ok 1 - live progress/)
})

test('ordinary tests still execute dirty source but its evidence cannot attach', async t => {
  const directory = await evidenceSandbox(t)
  await writeFile(join(directory, 'tests/scripts/selected.test.ts'), "import test from 'node:test'\ntest('dirty behaviour', () => {})\n")
  const result = run(directory)
  assert.equal(result.status, 0, result.stderr + result.stdout)
  assert.match(result.stdout, /dirty behaviour/)
  assert.equal(attach(directory, '.cache/full-suite.json').status, 1)
})

test('full-run evidence attaches identities and output without executing tests again', async t => {
  const directory = await evidenceSandbox(t,
    "import test from 'node:test'\nimport { appendFileSync } from 'node:fs'\ntest('recorded behaviour', () => appendFileSync('.cache/executions', 'run\\n'))\n")
  const result = run(directory, '--capture', '.cache/run.json')
  assert.equal(result.status, 0, result.stderr + result.stdout)
  assert.equal(attach(directory).status, 0)
  const record = JSON.parse(await readFile(join(directory, 'tests/eval/results/tasks/speed.json'), 'utf8'))
  assert.equal(record.validation.counts.tests, 1)
  assert.deepEqual(record.validation.suites, ['tests/scripts/selected.test.ts'])
  const identities = await readFile(join(directory, record.validation.eventsArtifact), 'utf8')
  assert.match(identities, /recorded behaviour/)
  assert.ok(!identities.includes(directory))
  spawnSync('git', ['add', 'tests/eval/results/tasks'], { cwd: directory })
  const commit = spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'evidence'], { cwd: directory })
  assert.equal(commit.status, 0)
  assert.equal(attach(directory).status, 0)
  assert.equal(await readFile(join(directory, '.cache/executions'), 'utf8'), 'run\n')
})

for (const change of ['source', 'new input', 'deleted input', 'base', 'output', 'identities', 'environment']) {
  test(`full-run evidence rejects changed ${change}`, async t => {
    const directory = await evidenceSandbox(t)
    assert.equal(run(directory, '--capture', '.cache/run.json').status, 0)
    if (change === 'source') await writeFile(join(directory, 'tests/scripts/selected.test.ts'), '// changed\n')
    if (change === 'new input') await writeFile(join(directory, 'new.mjs'), '// new\n')
    if (change === 'deleted input') await rm(join(directory, 'tests/scripts/selected.test.ts'))
    if (change === 'base') {
      spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '--allow-empty', '-qm', 'new base'], { cwd: directory })
      spawnSync('git', ['update-ref', 'refs/remotes/origin/main', 'HEAD'], { cwd: directory })
    }
    if (change === 'output') await writeFile(join(directory, '.cache/run.json.tap'), 'invented pass\n')
    if (change === 'identities') await writeFile(join(directory, '.cache/run.json.events'), '{}\n')
    if (change === 'environment') {
      const path = join(directory, '.cache/run.json')
      const record = JSON.parse(await readFile(path, 'utf8'))
      record.environment.node = 'v0.0.0'
      await writeFile(path, JSON.stringify(record))
    }
    assert.equal(attach(directory).status, 1)
  })
}

test('failed full-suite evidence cannot attach a passing record', async t => {
  const directory = await evidenceSandbox(t, "import test from 'node:test'\ntest('failure', () => { throw Error('expected') })\n")
  assert.equal(run(directory, '--capture', '.cache/run.json').status, 1)
  assert.equal(attach(directory).status, 1)
})

for (const option of ['skip', 'todo']) {
  test(`full-suite evidence with ${option} cannot attach a passing record`, async t => {
    const directory = await evidenceSandbox(t, `import test from 'node:test'\ntest('unfinished', { ${option}: true }, () => {})\n`)
    assert.equal(run(directory, '--capture', '.cache/run.json').status, option === 'skip' ? 1 : 0)
    assert.equal(attach(directory).status, 1)
  })
}

test('capture rejects uncommitted source and invalidates an older successful capture', async t => {
  const directory = await evidenceSandbox(t)
  assert.equal(run(directory, '--capture', '.cache/run.json').status, 0)
  await writeFile(join(directory, 'tests/scripts/selected.test.ts'), '// changed\n')
  assert.equal(run(directory, '--capture', '.cache/run.json').status, 1)
  assert.equal(attach(directory).status, 1)
})

for (const [state, restoreArgs] of [['unstaged', ['--worktree']], ['staged', ['--staged', '--worktree']]] satisfies [unknown, unknown][]) {
  test(`attachment rejects ${state} restoration of tested source over an untested HEAD`, async t => {
    const directory = await evidenceSandbox(t)
    const path = join(directory, 'tests/scripts/selected.test.ts')
    assert.equal(run(directory, '--capture', '.cache/run.json').status, 0)
    const capture = JSON.parse(await readFile(join(directory, '.cache/run.json'), 'utf8'))
    await writeFile(path, "import test from 'node:test'\ntest('untested behaviour', () => {})\n")
    assert.equal(spawnSync('git', ['add', '.'], { cwd: directory }).status, 0)
    assert.equal(spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'untested source'], { cwd: directory }).status, 0)
    assert.equal(spawnSync('git', ['restore', `--source=${capture.sourceRevision}`, ...restoreArgs, 'tests/scripts/selected.test.ts'], { cwd: directory }).status, 0)
    const result = attach(directory)
    assert.equal(result.status, 1, result.stderr + result.stdout)
    assert.match(result.stderr, /Commit source inputs before attaching evidence/)
  })
}

test('attachment rejects untracked restoration of a file deleted from HEAD', async t => {
  const directory = await evidenceSandbox(t)
  const path = join(directory, 'tests/scripts/selected.test.ts')
  const tested = await readFile(path, 'utf8')
  assert.equal(run(directory, '--capture', '.cache/run.json').status, 0)
  assert.equal(spawnSync('git', ['rm', 'tests/scripts/selected.test.ts'], { cwd: directory }).status, 0)
  assert.equal(spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'delete tested source'], { cwd: directory }).status, 0)
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, tested)
  const result = attach(directory)
  assert.equal(result.status, 1, result.stderr + result.stdout)
  assert.match(result.stderr, /Commit source inputs before attaching evidence/)
})

test('capture rejects source changes made during test execution', async t => {
  const directory = await evidenceSandbox(t,
    "import test from 'node:test'\nimport { writeFileSync } from 'node:fs'\ntest('mutates authored input', () => writeFileSync('new.mjs', '// changed\\n'))\n")
  assert.equal(run(directory, '--capture', '.cache/run.json').status, 1)
  assert.equal(attach(directory).status, 1)
})

test('refreshing full-suite evidence preserves task acceptance and blocked limitations', async t => {
  const directory = await evidenceSandbox(t)
  assert.equal(run(directory, '--capture', '.cache/run.json').status, 0)
  assert.equal(attach(directory).status, 0)
  const path = join(directory, 'tests/eval/results/tasks/speed.json')
  const record = JSON.parse(await readFile(path, 'utf8'))
  record.status = 'blocked'
  record.cases = [{ id: 'AC-1', kind: 'manual', procedure: 'approval', status: 'blocked', artifact: null,
    reason: 'not run', nextPrerequisite: 'author review' }]
  record.limitations = ['Manual approval remains blocked.']
  await writeFile(path, JSON.stringify(record))
  assert.equal(attach(directory).status, 0)
  const updated = JSON.parse(await readFile(path, 'utf8'))
  assert.equal(updated.status, 'blocked')
  assert.deepEqual(updated.cases, record.cases)
  assert.ok(updated.limitations.includes(record.limitations[0]))
})

test('full-suite runs record timing and load without failing on the budget themselves', async t => {
  const directory = await sandbox(t)
  await mkdir(join(directory, 'tests', 'scripts'), { recursive: true })
  await writeFile(join(directory, 'tests', 'scripts', 'timed.test.ts'),
    "import test from 'node:test'\ntest('waits briefly', () => new Promise(resolve => setTimeout(resolve, 60)))\n")
  const { NODE_TEST_CONTEXT, BSTACK_TEST_BUDGET_MS, ...baseEnv } = process.env
  const timingPath = join(directory, '.cache', 'full-suite-timing.json')
  const run = spawnSync(process.execPath, [join(directory, 'scripts', 'test.ts')], {
    encoding: 'utf8', env: { ...baseEnv, BSTACK_TEST_BUDGET_MS: '60000' }
  })
  assert.equal(run.status, 0, run.stderr + run.stdout)
  const record = JSON.parse(await readFile(timingPath, 'utf8'))
  assert.equal(record.schemaVersion, 3)
  assert.equal(record.passed, true)
  assert.equal(record.enforced, true)
  assert.equal(record.budgetMs, 60000)
  assert.equal(typeof record.startLoad1m, 'number')
  assert.ok(record.externalLoad === null || record.externalLoad >= 0)
  assert.ok(record.cpus > 0 && record.availableParallelism > 0)
  assert.ok(record.durationMs > 0 && record.durationMs < 60000)

  const slow = spawnSync(process.execPath, [join(directory, 'scripts', 'test.ts')], {
    encoding: 'utf8', env: { ...baseEnv, BSTACK_TEST_BUDGET_MS: '1' }
  })
  assert.equal(slow.status, 0, slow.stderr + slow.stdout)
  assert.equal(JSON.parse(await readFile(timingPath, 'utf8')).budgetMs, 1)

  const badBudget = spawnSync(process.execPath, [join(directory, 'scripts', 'test.ts')], {
    encoding: 'utf8', env: { ...baseEnv, BSTACK_TEST_BUDGET_MS: 'zero' }
  })
  assert.equal(badBudget.status, 1)
  assert.match(badBudget.stderr, /BSTACK_TEST_BUDGET_MS must be a positive integer/)
})

test('task runs write no full-suite timing record', async t => {
  const directory = await sandbox(t)
  await mkdir(join(directory, 'tests', 'scripts'), { recursive: true })
  await writeFile(join(directory, 'tests', 'tasks.json'), JSON.stringify({ T1: ['tests/scripts/one.test.ts'] }))
  await writeFile(join(directory, 'tests', 'scripts', 'one.test.ts'),
    "import test from 'node:test'\ntest('task work', () => new Promise(resolve => setTimeout(resolve, 40)))\n")
  const { NODE_TEST_CONTEXT, BSTACK_TEST_BUDGET_MS, ...baseEnv } = process.env
  const taskRun = spawnSync(process.execPath, [join(directory, 'scripts', 'test.ts'), '--task', 'T1'], {
    encoding: 'utf8', env: { ...baseEnv, BSTACK_TEST_BUDGET_MS: '1' }
  })
  assert.equal(taskRun.status, 0, taskRun.stderr + taskRun.stdout)
  await assert.rejects(readFile(join(directory, '.cache', 'full-suite-timing.json'), 'utf8'), { code: 'ENOENT' })
})

test('check-test-budget enforces the budget only when start load was under 1 per core', async t => {
  const directory = await sandbox(t)
  const timingPath = join(directory, 'timing.json')
  const baseRecord = {
    schemaVersion: 3, sourceRevision: null, durationMs: 310000, budgetMs: 300000, passed: true, enforced: true,
    workers: 5, availableParallelism: 8, cpus: 12, startLoad1m: 3, externalLoad: 2,
    slowestSuites: [{ suite: 'tests/scripts/evidence-validate.test.ts', durationMs: 60000 }]
  }
  const check = async (patch: Record<string, unknown>) => {
    await writeFile(timingPath, JSON.stringify({ ...baseRecord, ...patch }))
    return spawnSync(process.execPath, [join(root, 'scripts', 'check-test-budget.ts'), '--file', timingPath], { encoding: 'utf8' })
  }

  const regressed = await check({ startLoad1m: 3 })
  assert.equal(regressed.status, 1, regressed.stderr + regressed.stdout)
  assert.match(regressed.stderr, /310\.0s exceeded 300\.0s budget at start load 3\.00 on 8 cores/)
  assert.match(regressed.stderr, /evidence-validate\.test\.ts/)

  const loaded = await check({ startLoad1m: 8 })
  assert.equal(loaded.status, 0, loaded.stderr + loaded.stdout)
  assert.match(loaded.stdout, /test-budget: skipped \(load was not under 1 per core on 8 cores: start 8\.00/)

  const loadedAndFast = await check({ startLoad1m: 20, durationMs: 120000 })
  assert.equal(loadedAndFast.status, 0, loadedAndFast.stderr + loadedAndFast.stdout)
  assert.match(loadedAndFast.stdout, /skipped \(load was not under 1 per core on 8 cores: start 20\.00/)

  const loadedMidRun = await check({ startLoad1m: 0, externalLoad: 14 })
  assert.equal(loadedMidRun.status, 0, loadedMidRun.stderr + loadedMidRun.stdout)
  assert.match(loadedMidRun.stdout, /skipped \(load was not under 1 per core on 8 cores: start 0\.00, external 14\.00 runnable processes outside the suite/)

  const externalUnmeasured = await check({ startLoad1m: 0, externalLoad: null })
  assert.equal(externalUnmeasured.status, 1, externalUnmeasured.stderr + externalUnmeasured.stdout)

  const withinBudget = await check({ startLoad1m: 3, durationMs: 120000 })
  assert.equal(withinBudget.status, 0, withinBudget.stderr + withinBudget.stdout)
  assert.match(withinBudget.stdout, /test-budget: passed \(120\.0s \/ 300\.0s at start load 3\.00 on 8 cores\)/)

  const reduced = await check({ enforced: false })
  assert.equal(reduced.status, 0, reduced.stderr + reduced.stdout)
  assert.match(reduced.stdout, /skipped \(run used reduced concurrency/)

  const failedRun = await check({ durationMs: 120000, passed: false, startLoad1m: 20 })
  assert.equal(failedRun.status, 1)
  assert.match(failedRun.stderr, /latest full-suite run did not pass/)

  const oldSchema = await check({ schemaVersion: 2 })
  assert.equal(oldSchema.status, 1)
  assert.match(oldSchema.stderr, /Invalid full-suite timing record/)
})

function fullRun(directory: string, env: Record<string, string>) {
  const { BSTACK_TEST_BUDGET_MS, ...baseEnv } = bootstrapEnv()
  return spawnSync(process.execPath, [join(directory, 'scripts', 'test.ts')], { encoding: 'utf8', env: { ...baseEnv, ...env } })
}

async function delayCacheStep(directory: string, step: 'suiteKeys' | 'recordPasses') {
  const pause = 'new Promise(resolve => setTimeout(resolve, 1500))'
  await writeFile(join(directory, 'scripts', 'lib', 'suite-cache.ts'), `export const readPasses = async () => ({})
export const suiteKeys = async () => { ${step === 'suiteKeys' ? `await ${pause}; ` : ''}return new Map<string, string>() }
export const recordPasses = async () => { ${step === 'recordPasses' ? `await ${pause}` : ''} }
`)
  for (const args of [['add', '.'], ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'delay']]) {
    assert.equal(spawnSync('git', args, { cwd: directory, encoding: 'utf8' }).status, 0)
  }
}

test('the recorded wall time covers suite setup and the final cache write', async t => {
  for (const step of ['suiteKeys', 'recordPasses'] as const) {
    const directory = await evidenceSandbox(t)
    await delayCacheStep(directory, step)
    const result = fullRun(directory, { BSTACK_TEST_BUDGET_MS: '1000' })
    assert.equal(result.status, 0, result.stderr + result.stdout)
    const record = JSON.parse(await readFile(join(directory, '.cache', 'full-suite-timing.json'), 'utf8'))
    assert.ok(record.durationMs >= 1400, `${step} delay of 1500ms missing from recorded ${record.durationMs}ms`)
  }
})

test('full-suite timing is recorded and bound to HEAD when release evidence capture falls back', async t => {
  const directory = await evidenceSandbox(t)
  assert.equal(spawnSync('git', ['update-ref', '-d', 'refs/remotes/origin/main'], { cwd: directory }).status, 0)
  const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: directory, encoding: 'utf8' }).stdout.trim()
  const result = fullRun(directory, {})
  assert.equal(result.status, 0, result.stderr + result.stdout)
  assert.match(result.stderr, /Evidence capture unavailable/)
  const record = JSON.parse(await readFile(join(directory, '.cache', 'full-suite-timing.json'), 'utf8'))
  assert.equal(record.sourceRevision, head)
  assert.equal(record.passed, true)
  assert.equal(record.enforced, true)
})

test('external load that begins after the suite starts makes the budget check skip with the measured load', async t => {
  const busyProcesses = Math.min(availableParallelism(), cpus().length) * 3
  const busy = JSON.stringify('const end = Date.now() + 4500; while (Date.now() < end);')
  const launcher = `for i in $(seq ${busyProcesses}); do ${JSON.stringify(process.execPath)} -e ${busy} & done`
  const directory = await evidenceSandbox(t,
    "import test from 'node:test'\nimport { spawn } from 'node:child_process'\n" +
    `test('external load arrives mid-run', () => { spawn('sh', ['-c', ${JSON.stringify(launcher)}], { detached: true, stdio: 'ignore' }).unref(); return new Promise(resolve => setTimeout(resolve, 3200)) })\n`)
  const preload = join(directory, 'mock-load.cjs')
  await writeFile(preload, `const os = require('node:os')
const { syncBuiltinESMExports } = require('node:module')
os.loadavg = () => [0, 0, 0]
syncBuiltinESMExports()
`)
  const result = fullRun(directory, { BSTACK_TEST_BUDGET_MS: '10', NODE_OPTIONS: `--require ${JSON.stringify(preload)}` })
  assert.equal(result.status, 0, result.stderr + result.stdout)
  const check = spawnSync(process.execPath, [join(root, 'scripts', 'check-test-budget.ts'), '--file', join(directory, '.cache', 'full-suite-timing.json')],
    { encoding: 'utf8' })
  assert.equal(check.status, 0, check.stderr + check.stdout)
  assert.match(check.stdout, /test-budget: skipped \(load was not under 1 per core.*external/)
})
