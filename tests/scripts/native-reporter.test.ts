import test from 'node:test'
import assert from 'node:assert/strict'
import { cpSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { cloneSeed } from './fixture-seed.ts'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const seedInputs = ['scripts', 'runtime/scripts/lib'].map(path => join(root, path))

type NativeEvent = {
  type: string
  kind?: string
  file: string | null
  name?: string
  line?: number
  column?: number
  nesting?: number
  skip?: string | boolean
  todo?: string | boolean
  counts?: {
    tests: number
    failed: number
    passed: number
    cancelled: number
    skipped: number
    todo: number
    topLevel: number
    suites: number
  }
  success?: boolean
  duration_ms?: number
}

async function reporterSandbox(
  t: import('node:test').TestContext,
  suites: Record<string, string>,
  options: { reporterSource?: string; tasks?: Record<string, string[]> } = {}
) {
  const directory = await cloneSeed(t, seedInputs, { nativeReporterSandbox: true }, async seed => {
    const target = join(seed, 'target')
    await mkdir(target, { recursive: true })
    cpSync(join(root, 'scripts'), join(target, 'scripts'), { recursive: true })
    cpSync(join(root, 'node_modules', 'acorn'), join(target, 'node_modules', 'acorn'), { recursive: true })
    cpSync(join(root, 'runtime', 'scripts', 'lib'), join(target, 'runtime', 'scripts', 'lib'), { recursive: true })
    await writeFile(join(target, '.gitignore'), '.cache/\nnode_modules/\n')
    for (const args of [
      ['init', '-q', '--template='],
      ['add', '.'],
      ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'base'],
      ['update-ref', 'refs/remotes/origin/main', 'HEAD']
    ]) {
      const result = spawnSync('git', args, { cwd: target, encoding: 'utf8' })
      assert.equal(result.status, 0, result.stderr)
    }
  }, async (seed, destination) => {
    cpSync(join(seed, 'target'), join(destination, 'target'), { recursive: true, verbatimSymlinks: true })
  })
  const target = join(directory, 'target')
  await mkdir(join(target, 'tests', 'scripts'), { recursive: true })
  for (const [name, source] of Object.entries(suites)) {
    await writeFile(join(target, 'tests', 'scripts', name), source)
  }
  if (options.tasks) {
    await writeFile(join(target, 'tests', 'tasks.json'), JSON.stringify(options.tasks))
  }
  if (options.reporterSource) {
    await writeFile(join(target, 'scripts', 'test-reporter.ts'), options.reporterSource)
  }
  for (const args of [
    ['add', '.'],
    ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'suites'],
    ['update-ref', 'refs/remotes/origin/main', 'HEAD']
  ]) {
    const result = spawnSync('git', args, { cwd: target, encoding: 'utf8' })
    assert.equal(result.status, 0, result.stderr)
  }
  return target
}

function runNative(directory: string, args: readonly string[], envPatch: Record<string, string> = {}) {
  const { NODE_TEST_CONTEXT, BSTACK_TEST_CONCURRENCY, BSTACK_TEST_BUDGET_MS, ...baseEnv } = process.env
  return spawnSync(process.execPath, [join(directory, 'scripts', 'test.ts'), ...args], {
    cwd: directory,
    encoding: 'utf8',
    env: { ...baseEnv, ...envPatch }
  })
}

async function readEvents(directory: string, relativePath = '.cache/run.json.events') {
  const raw = await readFile(join(directory, relativePath), 'utf8')
  return raw.trim().split('\n').filter(Boolean).map(line => JSON.parse(line) as NativeEvent)
}

for (const concurrency of ['1', '2']) {
  test(`clean native run preserves suite counts, identity, timing units and attachable evidence (concurrency=${concurrency})`, async t => {
    const directory = await reporterSandbox(t, {
      'alpha.test.ts': `import test, { describe } from 'node:test'
describe('alpha suite', () => {
  test('fast case', () => {})
  test('nested parent', async t => {
    await t.test('child one', () => {})
    await t.test('child two', () => {})
  })
})
`,
      'beta.test.ts': `import test from 'node:test'
test('beta one', () => {})
test('beta two', () => {})
`
    })
    const result = runNative(directory, ['--capture', '.cache/run.json'], { BSTACK_TEST_CONCURRENCY: concurrency })
    assert.equal(result.status, 0, result.stderr + result.stdout)
    const events = await readEvents(directory)
    const fileSummaries = events.filter(event => event.type === 'test:summary' && event.file !== null)
    const overall = events.findLast(event => event.type === 'test:summary' && event.file === null)
    assert.ok(overall?.counts)
    assert.equal(overall.success, true)
    assert.equal(typeof overall.duration_ms, 'number')
    assert.ok(typeof overall.duration_ms === 'number' && Number.isFinite(overall.duration_ms) && overall.duration_ms >= 0)
    assert.equal(fileSummaries.length, 2)

    const alpha = fileSummaries.find(event => event.file === 'tests/scripts/alpha.test.ts')
    const beta = fileSummaries.find(event => event.file === 'tests/scripts/beta.test.ts')
    assert.deepEqual(alpha?.counts, { tests: 4, failed: 0, passed: 4, cancelled: 0, skipped: 0, todo: 0, topLevel: 1, suites: 1 })
    assert.deepEqual(beta?.counts, { tests: 2, failed: 0, passed: 2, cancelled: 0, skipped: 0, todo: 0, topLevel: 2, suites: 0 })
    assert.equal(alpha?.success, true)
    assert.equal(beta?.success, true)
    assert.equal(fileSummaries.reduce((sum, item) => sum + (item.counts?.tests ?? 0), 0), overall.counts.tests)
    assert.equal(fileSummaries.reduce((sum, item) => sum + (item.counts?.suites ?? 0), 0), overall.counts.suites)
    assert.equal(fileSummaries.reduce((sum, item) => sum + (item.counts?.passed ?? 0), 0), overall.counts.passed)

    const leaf = events.find(event => event.type === 'test:pass' && event.name === 'child one')
    assert.equal(leaf?.file, 'tests/scripts/alpha.test.ts')
    assert.equal(leaf?.kind, 'test')
    assert.equal(leaf?.nesting, 2)
    assert.equal(typeof leaf?.line, 'number')
    assert.equal(typeof leaf?.column, 'number')

    const attached = spawnSync(process.execPath, [join(directory, 'scripts', 'task-evidence.ts'), '.cache/run.json', 'native-clean'], {
      cwd: directory,
      encoding: 'utf8'
    })
    assert.equal(attached.status, 0, attached.stderr + attached.stdout)
  })
}

test('seeded assertion, timeout, empty-file and unexpected-skip failures mark only affected files failed and block evidence attachment', async t => {
  const directory = await reporterSandbox(t, {
    'pass.test.ts': "import test from 'node:test'\ntest('ok', () => {})\n",
    'fail.test.ts': `import test, { describe } from 'node:test'
import assert from 'node:assert/strict'
describe('failing suite', () => {
  test('assertion boom', () => { assert.equal(1, 2) })
  test('timed out', { timeout: 25 }, () => new Promise(resolve => setTimeout(resolve, 400)))
})
`,
    'empty.test.ts': 'export {}\n',
    'skip.test.ts': `import test, { describe } from 'node:test'
test('todo work', { todo: 'pending follow-up' }, () => {})
test('skipped work', { skip: 'unlisted reason' }, () => {})
describe.skip('skipped suite', () => { test('hidden', () => {}) })
`
  })
  const result = runNative(directory, ['--capture', '.cache/run.json'], { BSTACK_TEST_CONCURRENCY: '2' })
  assert.equal(result.status, 1, result.stderr + result.stdout)
  assert.match(result.stderr, /Test file ran no tests: tests\/scripts\/empty\.test\.ts/)
  assert.match(result.stderr, /Unexpected skip in tests\/scripts\/skip\.test\.ts: skipped work \(unlisted reason\)/)

  const events = await readEvents(directory)
  const byFile = new Map(events.filter(event => event.type === 'test:summary' && event.file !== null).map(event => [event.file!, event]))
  const overall = events.findLast(event => event.type === 'test:summary' && event.file === null)
  assert.equal(overall?.success, false)
  assert.equal(overall?.counts?.cancelled, 1)
  assert.equal(byFile.get('tests/scripts/pass.test.ts')?.success, true)
  assert.equal(byFile.get('tests/scripts/fail.test.ts')?.success, false)
  assert.deepEqual(byFile.get('tests/scripts/fail.test.ts')?.counts, {
    tests: 2, failed: 2, passed: 0, cancelled: 0, skipped: 0, todo: 0, topLevel: 1, suites: 1
  })
  assert.equal(byFile.get('tests/scripts/empty.test.ts')?.success, false)
  assert.equal(byFile.get('tests/scripts/skip.test.ts')?.success, false)
  assert.deepEqual(byFile.get('tests/scripts/skip.test.ts')?.counts, {
    tests: 2, failed: 0, passed: 0, cancelled: 0, skipped: 1, todo: 1, topLevel: 3, suites: 1
  })

  const skippedEvent = events.find(event => event.name === 'skipped work')
  const todoEvent = events.find(event => event.name === 'todo work')
  assert.equal(skippedEvent?.skip, 'unlisted reason')
  assert.equal(todoEvent?.todo, 'pending follow-up')

  const attached = spawnSync(process.execPath, [join(directory, 'scripts', 'task-evidence.ts'), '.cache/run.json', 'native-fail'], {
    cwd: directory,
    encoding: 'utf8'
  })
  assert.equal(attached.status, 1)
})

test('duplicated reporter events and duplicate task selection cannot inflate counts or durations', async t => {
  const duplicatingReporter = `import { relative } from 'node:path'
import type { EventData } from 'node:test'
import type { TestEvent } from 'node:test/reporters'

type ReportData = { file?: string; name?: string; line?: number; column?: number; nesting?: number;
  skip?: string | boolean; todo?: string | boolean; counts?: EventData.TestSummary['counts'];
  success?: boolean; duration_ms?: number; details?: { duration_ms: number; type?: string } }

export default async function* evidence(events: AsyncIterable<TestEvent>) {
  for await (const event of events) {
    const { type } = event
    if (!['test:pass', 'test:fail', 'test:summary'].includes(type)) continue
    const data = event.data as ReportData
    const line = JSON.stringify({ type, kind: data.details?.type, file: data.file ? relative(process.cwd(), data.file).replaceAll('\\\\', '/') : null,
      name: data.name, line: data.line, column: data.column, nesting: data.nesting,
      skip: data.skip, todo: data.todo, counts: data.counts, success: data.success,
      duration_ms: data.duration_ms ?? data.details?.duration_ms }) + '\\n'
    yield line
    yield line
  }
}
`
  const directory = await reporterSandbox(t, {
    'dup.test.ts': "import test from 'node:test'\ntest('counted once', () => {})\n"
  }, {
    reporterSource: duplicatingReporter,
    tasks: { A: ['tests/scripts/dup.test.ts'], B: ['tests/scripts/dup.test.ts'] }
  })
  const result = runNative(directory, ['--capture', '.cache/run.json'], { BSTACK_TEST_CONCURRENCY: '1' })
  assert.equal(result.status, 0, result.stderr + result.stdout)
  const events = await readEvents(directory)
  const passEvents = events.filter(event => event.type === 'test:pass' && event.name === 'counted once')
  const fileSummary = events.find(event => event.type === 'test:summary' && event.file === 'tests/scripts/dup.test.ts')
  const overall = events.findLast(event => event.type === 'test:summary' && event.file === null)
  assert.equal(passEvents.length, 1)
  assert.equal(fileSummary?.counts?.tests, 1)
  assert.equal(fileSummary?.counts?.passed, 1)
  assert.equal(overall?.counts?.tests, 1)
  assert.equal(overall?.counts?.passed, 1)
  assert.equal(overall?.success, true)

  const taskResult = runNative(directory, ['--task', 'A', '--task', 'B', '--task', 'A'], { BSTACK_TEST_CONCURRENCY: '1' })
  assert.equal(taskResult.status, 0, taskResult.stderr + taskResult.stdout)
  assert.match(taskResult.stdout, /Selected 1 suite\(s\):/)
})

test('worker crash and truncated partial event output fail affected suites and overall status', async t => {
  const crashDirectory = await reporterSandbox(t, {
    'pass.test.ts': "import test from 'node:test'\ntest('healthy sibling', () => {})\n",
    'crash.test.ts': `import test from 'node:test'
test('passes before crash', () => {})
test('kills worker mid-run', () => { process.exit(42) })
`
  })
  const crashResult = runNative(crashDirectory, ['--capture', '.cache/run.json'], { BSTACK_TEST_CONCURRENCY: '2' })
  assert.equal(crashResult.status, 42, crashResult.stderr + crashResult.stdout)
  const crashEvents = await readEvents(crashDirectory)
  const crashByFile = new Map(crashEvents.filter(event => event.type === 'test:summary' && event.file !== null).map(event => [event.file!, event]))
  const crashOverall = crashEvents.findLast(event => event.type === 'test:summary' && event.file === null)
  assert.equal(crashOverall?.success, false)
  assert.equal(crashByFile.get('tests/scripts/crash.test.ts')?.success, false)
  assert.equal(crashByFile.get('tests/scripts/pass.test.ts')?.success, true)

  const truncatedReporter = `import { relative } from 'node:path'
import type { EventData } from 'node:test'
import type { TestEvent } from 'node:test/reporters'

type ReportData = { file?: string; name?: string; line?: number; column?: number; nesting?: number;
  skip?: string | boolean; todo?: string | boolean; counts?: EventData.TestSummary['counts'];
  success?: boolean; duration_ms?: number; details?: { duration_ms: number; type?: string } }

export default async function* evidence(events: AsyncIterable<TestEvent>) {
  for await (const event of events) {
    const { type } = event
    if (!['test:pass', 'test:fail', 'test:summary'].includes(type)) continue
    const data = event.data as ReportData
    yield JSON.stringify({ type, kind: data.details?.type, file: data.file ? relative(process.cwd(), data.file).replaceAll('\\\\', '/') : null,
      name: data.name, line: data.line, column: data.column, nesting: data.nesting,
      skip: data.skip, todo: data.todo, counts: data.counts, success: data.success,
      duration_ms: data.duration_ms ?? data.details?.duration_ms }) + '\\n'
  }
  yield '{"type":"test:pass","file":'
}
`
  const partialDirectory = await reporterSandbox(t, {
    'partial.test.ts': "import test from 'node:test'\ntest('emits before truncation', () => {})\n"
  }, { reporterSource: truncatedReporter })
  const partialResult = runNative(partialDirectory, ['--capture', '.cache/run.json'], { BSTACK_TEST_CONCURRENCY: '1' })
  assert.equal(partialResult.status, 0, partialResult.stderr + partialResult.stdout)
  const partialEvents = await readEvents(partialDirectory)
  const partialFile = partialEvents.find(event => event.type === 'test:summary' && event.file === 'tests/scripts/partial.test.ts')
  const partialOverall = partialEvents.findLast(event => event.type === 'test:summary' && event.file === null)
  assert.equal(partialFile?.success, false)
  assert.equal(partialOverall?.success, false)
})

test('zero-duration events preserve zero milliseconds without failing status or timing output', async t => {
  const zeroReporter = `import { relative } from 'node:path'
import type { EventData } from 'node:test'
import type { TestEvent } from 'node:test/reporters'

type ReportData = { file?: string; name?: string; line?: number; column?: number; nesting?: number;
  skip?: string | boolean; todo?: string | boolean; counts?: EventData.TestSummary['counts'];
  success?: boolean; duration_ms?: number; details?: { duration_ms: number; type?: string } }

export default async function* evidence(events: AsyncIterable<TestEvent>) {
  for await (const event of events) {
    const { type } = event
    if (!['test:pass', 'test:fail', 'test:summary'].includes(type)) continue
    const data = event.data as ReportData
    yield JSON.stringify({ type, kind: data.details?.type, file: data.file ? relative(process.cwd(), data.file).replaceAll('\\\\', '/') : null,
      name: data.name, line: data.line, column: data.column, nesting: data.nesting,
      skip: data.skip, todo: data.todo, counts: data.counts, success: data.success,
      duration_ms: 0 }) + '\\n'
  }
}
`
  const directory = await reporterSandbox(t, {
    'zero.test.ts': "import test from 'node:test'\ntest('instant case', () => {})\n"
  }, { reporterSource: zeroReporter })
  const result = runNative(directory, [], { BSTACK_TEST_CONCURRENCY: '1' })
  assert.equal(result.status, 0, result.stderr + result.stdout)
  const events = await readEvents(directory, '.cache/full-suite.json.events')
  const fileSummary = events.find(event => event.type === 'test:summary' && event.file === 'tests/scripts/zero.test.ts')
  const overall = events.findLast(event => event.type === 'test:summary' && event.file === null)
  assert.equal(fileSummary?.duration_ms, 0)
  assert.equal(fileSummary?.success, true)
  assert.equal(fileSummary?.counts?.passed, 1)
  assert.equal(overall?.success, true)
  const timing = JSON.parse(await readFile(join(directory, '.cache', 'full-suite-timing.json'), 'utf8'))
  assert.deepEqual(timing.slowestSuites, [{ suite: 'tests/scripts/zero.test.ts', durationMs: 0 }])
})

test('overlapping concurrent suites and concurrent describes keep wall duration distinct from summed stage durations', async t => {
  const directory = await reporterSandbox(t, {
    'slow-a.test.ts': "import test from 'node:test'\ntest('a', () => new Promise(resolve => setTimeout(resolve, 900)))\n",
    'slow-b.test.ts': `import test, { describe } from 'node:test'
describe('concurrent group', { concurrency: true }, () => {
  test('b1', () => new Promise(resolve => setTimeout(resolve, 850)))
  test('b2', () => new Promise(resolve => setTimeout(resolve, 850)))
})
`
  })
  const result = runNative(directory, ['--capture', '.cache/run.json'], { BSTACK_TEST_CONCURRENCY: '2' })
  assert.equal(result.status, 0, result.stderr + result.stdout)
  const events = await readEvents(directory)
  const slowA = events.find(event => event.type === 'test:summary' && event.file === 'tests/scripts/slow-a.test.ts')
  const slowB = events.find(event => event.type === 'test:summary' && event.file === 'tests/scripts/slow-b.test.ts')
  const b1 = events.find(event => event.type === 'test:pass' && event.file === 'tests/scripts/slow-b.test.ts' && event.name === 'b1')
  const b2 = events.find(event => event.type === 'test:pass' && event.file === 'tests/scripts/slow-b.test.ts' && event.name === 'b2')
  const overall = events.findLast(event => event.type === 'test:summary' && event.file === null)
  assert.ok(slowA?.duration_ms && slowA.duration_ms >= 850)
  assert.ok(b1?.duration_ms && b1.duration_ms >= 800)
  assert.ok(b2?.duration_ms && b2.duration_ms >= 800)
  assert.ok(slowB?.duration_ms && slowB.duration_ms >= 800 && b1.duration_ms + b2.duration_ms > slowB.duration_ms)
  assert.deepEqual(slowB?.counts, { tests: 2, failed: 0, passed: 2, cancelled: 0, skipped: 0, todo: 0, topLevel: 1, suites: 1 })
  assert.ok(overall?.duration_ms && slowA.duration_ms + slowB.duration_ms > overall.duration_ms)
})

test('native runner operates without mise on PATH and records slowestSuites even when capture falls back', async t => {
  const directory = await reporterSandbox(t, {
    'native.test.ts': "import test from 'node:test'\ntest('runs without mise', () => new Promise(resolve => setTimeout(resolve, 25)))\n"
  })
  assert.equal(spawnSync('git', ['update-ref', '-d', 'refs/remotes/origin/main'], { cwd: directory }).status, 0)
  const result = runNative(directory, [], {
    PATH: dirname(process.execPath),
    BSTACK_TEST_CONCURRENCY: '1'
  })
  assert.equal(result.status, 0, result.stderr + result.stdout)
  const timing = JSON.parse(await readFile(join(directory, '.cache', 'full-suite-timing.json'), 'utf8'))
  assert.equal(timing.passed, true)
  assert.equal(timing.slowestSuites.length, 1)
  assert.equal(timing.slowestSuites[0].suite, 'tests/scripts/native.test.ts')
  assert.ok(timing.slowestSuites[0].durationMs >= 15)
})
