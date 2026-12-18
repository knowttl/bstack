import { access, constants, mkdir, mkdtemp, readdir, readFile, rm, stat, statfs, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync, spawn } from 'node:child_process'
import { createWriteStream, existsSync } from 'node:fs'
import { availableParallelism, cpus, loadavg, tmpdir } from 'node:os'
import { performance } from 'node:perf_hooks'
import { finished } from 'node:stream/promises'
import { externalRunnable } from './lib/external-load.ts'
import type { CaptureBinding } from './lib/test-evidence.ts'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const suiteRoots = ['scripts', 'package-check'].map(name => join(root, 'tests', name))
const defaultBudgetMs = 300_000
const runEnteredAt = performance.now()
const loadSampleIntervalMs = 1000
const windows = process.platform === 'win32'
const allowedSkips: { when: boolean; reason: string; tests: Record<string, string[]> }[] = [
  {
    when: windows,
    reason: 'Windows lacks the POSIX file names, modes, symlinks or signals these tests depend on.',
    tests: {
      'tests/scripts/checker-execution.test.ts': [
        'portable collection resolves committed assessment directory aliases',
        'portable collection resolves untracked assessment directory aliases',
        'portable collection resolves absent assessment directory aliases',
        'portable collection resolves escaping assessment directory aliases',
        'repository and assessment aliases preserve portable review identity',
        'portable executable files and directory scopes survive clone permissions',
        'execution exception preserves diagnostics from the preceding failed leaf'
      ],
      'tests/scripts/command-contract.test.ts': [
        'Git target preserves trailing whitespace "repo "',
        'Git target preserves trailing whitespace "repo \\t\\r"'
      ],
      'tests/scripts/eval-batch.test.ts': [
        'ledger interruption releases its owned lock: SIGINT during acquire',
        'ledger interruption releases its owned lock: SIGTERM during acquire',
        'ledger interruption releases its owned lock: SIGHUP during acquire',
        'ledger interruption releases its owned lock: SIGINT during append'
      ],
      'tests/scripts/recall.test.ts': ['transcripts releases early inspection streams across large host histories'],
      'tests/scripts/run-checks.test.ts': [
        'a product file replaced by a dangling link retains completed command evidence',
        'a acceptance source replaced by a dangling link retains completed command evidence',
        'glob capture fingerprints the literal file src/star*.ts',
        'glob capture fingerprints the literal file src/question?.ts',
        'before protection capture is blocked by changed mode from an optional check',
        'before reproduction capture is blocked by changed mode from an optional check',
        'capture combines glob discovery with explicit symlink from a literal scope'
      ]
    }
  },
  {
    when: windows || process.getuid?.() === 0,
    reason: 'A read-only directory does not stop writes on Windows or for root.',
    tests: {
      'tests/scripts/eval-container.test.ts': [
        'a without-skill score artifact failure preserves cleanup for retry',
        'a with-skill score artifact failure preserves cleanup for retry'
      ]
    }
  },
  {
    when: process.platform === 'darwin',
    reason: 'macOS ignores XDG_CACHE_HOME, so these tests cannot place scratch inside the target.',
    tests: {
      'tests/scripts/run-checks.test.ts': [
        'before capture rejects scratch inside the target before any command executes',
        'after capture rejects scratch inside the target before any command executes'
      ]
    }
  }
]

function headRevision() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return null
  }
}

type TapCounts = {
  tests: number
  suites: number
  pass: number
  fail: number
  cancelled: number
  skipped: number
  todo: number
}

type ReporterEvent = {
  type?: string
  kind?: string
  file?: string | null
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

async function discover(directory: string): Promise<string[]> {
  let entries
  try {
    entries = await readdir(directory, { withFileTypes: true })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
  const files = []
  for (const entry of entries) {
    const path = join(directory, entry.name)
    if (entry.isDirectory() && entry.name !== 'node_modules') files.push(...await discover(path))
    else if (entry.isFile() && entry.name.endsWith('.test.ts')) files.push(path)
  }
  return files
}

function parseTapWorker(raw: string) {
  const lines = raw.replace(/\r\n/g, '\n').split('\n')
  const counts: TapCounts = { tests: 0, suites: 0, pass: 0, fail: 0, cancelled: 0, skipped: 0, todo: 0 }
  let start = 0
  if (lines[0] === 'TAP version 13') start = 1
  let end = lines.length
  while (end > start && lines[end - 1] === '') end--
  const footerMatchers: [RegExp, keyof TapCounts | 'plan' | 'duration'][] = [
    [/^# duration_ms /, 'duration'],
    [/^# todo (\d+)$/, 'todo'],
    [/^# skipped (\d+)$/, 'skipped'],
    [/^# cancelled (\d+)$/, 'cancelled'],
    [/^# fail (\d+)$/, 'fail'],
    [/^# pass (\d+)$/, 'pass'],
    [/^# suites (\d+)$/, 'suites'],
    [/^# tests (\d+)$/, 'tests'],
    [/^1\.\.(\d+)$/, 'plan']
  ]
  for (const [pattern, key] of footerMatchers) {
    if (end > start) {
      const match = pattern.exec(lines[end - 1])
      if (match) {
        if (key !== 'duration' && key !== 'plan') counts[key] = Number(match[1])
        end--
      }
    }
  }
  return { body: lines.slice(start, end), counts }
}

type WorkerPart = { raw: string; suites: string[]; exitCode: number }

function safeDuration(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0
}

function suiteProblems(rawParts: string[], suiteNames: string[]) {
  const active = new Set<string>()
  const skips: string[] = []
  const failingFiles = new Set<string>()
  for (const line of rawParts.join('\n').split('\n')) {
    if (!line) continue
    let event: ReporterEvent
    try { event = JSON.parse(line) as ReporterEvent } catch { continue }
    const { type, kind, file, name, skip } = event
    if (!file || !name || type !== 'test:pass' && type !== 'test:fail') continue
    const skipped = skip !== undefined && skip !== false
    const placeholder = type === 'test:pass' && event.nesting === 0 && name.replaceAll('\\', '/') === file
    if (skipped || kind !== 'suite' && !placeholder) active.add(file)
    if (skipped && !allowedSkips.some(({ when, tests }) => when && tests[file]?.includes(name))) {
      failingFiles.add(file)
      skips.push(`Unexpected skip in ${file}: ${name}${typeof skip === 'string' && skip ? ` (${skip})` : ''}`)
    }
  }
  const emptyFiles = suiteNames.filter(name => !active.has(name))
  for (const name of emptyFiles) failingFiles.add(name)
  return {
    messages: [...emptyFiles.map(name => `Test file ran no tests: ${name}`), ...skips],
    failingFiles
  }
}

function buildMergedEvents(
  workerParts: WorkerPart[],
  suiteNames: string[],
  totalDurationMs: number,
  overallSuccess: boolean,
  failingFiles: ReadonlySet<string> = new Set()
) {
  const events: ReporterEvent[] = []
  const byFile = new Map<string, { tests: number; failed: number; passed: number; cancelled: number; skipped: number; todo: number; topLevel: number; suites: number; durationMs: number; success: boolean }>()
  for (const name of suiteNames) {
    byFile.set(name, { tests: 0, failed: 0, passed: 0, cancelled: 0, skipped: 0, todo: 0, topLevel: 0, suites: 0, durationMs: 0, success: !failingFiles.has(name) })
  }
  const totals = { tests: 0, failed: 0, passed: 0, cancelled: 0, skipped: 0, todo: 0, topLevel: 0, suites: 0 }
  let workerSummarySuccess = true
  for (const part of workerParts) {
    let sawWorkerSummary = false
    let parseError = false
    const seenLines = new Set<string>()
    for (const line of part.raw.split('\n')) {
      if (!line) continue
      let parsed: ReporterEvent
      try { parsed = JSON.parse(line) as ReporterEvent } catch {
        parseError = true
        continue
      }
      if (parsed.type === 'test:summary') {
        if (parsed.file === null && parsed.counts) {
          if (!sawWorkerSummary) {
            totals.tests += parsed.counts.tests ?? 0
            totals.failed += parsed.counts.failed ?? 0
            totals.passed += parsed.counts.passed ?? 0
            totals.cancelled += parsed.counts.cancelled ?? 0
            totals.skipped += parsed.counts.skipped ?? 0
            totals.todo += parsed.counts.todo ?? 0
            totals.topLevel += parsed.counts.topLevel ?? 0
            totals.suites += parsed.counts.suites ?? 0
            sawWorkerSummary = true
          }
          if (!parsed.success) workerSummarySuccess = false
        }
        continue
      }
      if (seenLines.has(line)) continue
      seenLines.add(line)
      events.push(parsed)
      if (parsed.file && byFile.has(parsed.file)) {
        const entry = byFile.get(parsed.file)!
        if (parsed.type === 'test:pass' || parsed.type === 'test:fail') {
          if (parsed.nesting === 0) {
            entry.topLevel++
            entry.durationMs += safeDuration(parsed.duration_ms)
          }
          if (parsed.kind === 'suite') {
            entry.suites++
            if (parsed.type === 'test:fail') entry.success = false
          } else {
            entry.tests++
            if (parsed.type === 'test:fail') {
              entry.failed++
              entry.success = false
            } else if (parsed.skip !== undefined && parsed.skip !== false) {
              entry.skipped++
            } else if (parsed.todo !== undefined && parsed.todo !== false) {
              entry.todo++
            } else {
              entry.passed++
            }
          }
        }
      }
    }
    if (parseError || !sawWorkerSummary || part.exitCode !== 0 && part.suites.every(name => byFile.get(name)?.success)) {
      workerSummarySuccess = false
      for (const name of part.suites) {
        const entry = byFile.get(name)
        if (entry) entry.success = false
      }
    }
  }
  for (const name of suiteNames) {
    const entry = byFile.get(name)!
    events.push({
      type: 'test:summary',
      file: name,
      counts: {
        tests: entry.tests,
        failed: entry.failed,
        passed: entry.passed,
        cancelled: entry.cancelled,
        skipped: entry.skipped,
        todo: entry.todo,
        topLevel: entry.topLevel,
        suites: entry.suites
      },
      success: entry.success,
      duration_ms: entry.durationMs
    })
  }
  events.push({
    type: 'test:summary',
    file: null,
    counts: totals,
    success: overallSuccess && workerSummarySuccess,
    duration_ms: safeDuration(totalDurationMs)
  })
  return {
    text: events.map(event => JSON.stringify(event)).join('\n') + '\n',
    byFile
  }
}

try {
  const args = process.argv.slice(2)
  if (args.length && (args.length % 2 || !args.every((arg, index) => index % 2 ? arg && !arg.startsWith('--') :
    arg === '--task' || arg === '--capture' && args.length === 2))) {
    throw new Error('Usage: npm test -- [--task <id> ... | --capture <run.json>]')
  }
  let capture = args[0] === '--capture' ? resolve(root, args[1]) :
    !args.length && existsSync(join(root, '.git')) ? join(root, '.cache', 'full-suite.json') : null
  if (capture) {
    if (!relative(join(root, '.cache'), capture) || relative(join(root, '.cache'), capture).startsWith('..')) {
      throw new Error('Capture must be a file inside .cache/')
    }
    await rm(capture, { force: true })
  }
  let files = (await Promise.all(suiteRoots.map(discover))).flat().sort()
  if (args[0] === '--task') {
    const tasks = JSON.parse(await readFile(join(root, 'tests', 'tasks.json'), 'utf8'))
    const selected = args.filter((_, index) => index % 2).flatMap(id => {
      const suites = Object.hasOwn(tasks, id) ? tasks[id] : undefined
      if (!Array.isArray(suites)) throw new Error(`Unknown task: ${id}`)
      const paths = suites.map(path => resolve(root, path))
      if (paths.some(path => !files.includes(path))) throw new Error(`Task ${id} registers an undiscovered suite`)
      return paths
    })
    files = files.filter(path => selected.includes(path))
  }
  if (!files.length) throw new Error('No test suites selected')
  let binding!: CaptureBinding
  let evidence!: typeof import('./lib/test-evidence.ts')
  let redactEvidence!: typeof import('./lib/evaluation-host.ts').redactEvidence
  let precomputedInputs: Awaited<ReturnType<typeof import('./lib/test-evidence.ts').inputs>> | undefined
  if (capture) {
    try {
      evidence = await import('./lib/test-evidence.ts')
      const host = await import('./lib/evaluation-host.ts')
      redactEvidence = host.redactEvidence
      await mkdir(dirname(capture), { recursive: true })
      const committed = evidence.inputsCommitted(root)
      if (!committed && args[0] === '--capture') throw new Error('Commit source inputs before capturing evidence')
      precomputedInputs = await evidence.inputs(root)
      binding = { sourceRevision: evidence.git(root, 'rev-parse', 'HEAD'), baseRevision: evidence.git(root, 'rev-parse', 'origin/main'),
        committed, environment: await evidence.environment(), inputs: precomputedInputs }
    } catch (error) {
      if (args[0] === '--capture') throw error
      console.error(`Evidence capture unavailable: ${(error as Error).message}`)
      capture = null
    }
  }
  const suiteName = (path: string) => relative(root, path).replaceAll('\\', '/')
  const passesPath = join(root, '.cache', 'suite-passes.json')
  let cache: typeof import('./lib/suite-cache.ts') | null = null
  let keys: Map<string, string> | null = null
  try {
    cache = await import('./lib/suite-cache.ts')
    keys = await cache.suiteKeys(root, files.map(suiteName), precomputedInputs)
  } catch (error) {
    console.error(`Suite cache unavailable: ${(error as Error).message}`)
  }
  if (args[0] === '--task' && cache && keys) {
    const passes = await cache.readPasses(passesPath)
    const cached = files.filter(path => passes[suiteName(path)] === keys!.get(suiteName(path)))
    for (const path of cached) keys.delete(suiteName(path))
    files = files.filter(path => !cached.includes(path))
    if (cached.length) console.log(`Cached ${cached.length} passing suite(s) with unchanged inputs: ${cached.map(suiteName).join(', ')}`)
    if (!files.length) process.exit(0)
  }
  const defaultConcurrency = availableParallelism() < cpus().length
    ? Math.max(1, Math.min(availableParallelism(), Math.floor(cpus().length / 2)))
    : Math.max(1, Math.floor(availableParallelism() / 3))
  const concurrency = process.env.BSTACK_TEST_CONCURRENCY ?? String(defaultConcurrency)
  if (!/^[1-9]\d*$/.test(concurrency)) throw new Error('BSTACK_TEST_CONCURRENCY must be a positive integer')
  const explicitBudget = process.env.BSTACK_TEST_BUDGET_MS
  if (explicitBudget !== undefined && !/^[1-9]\d*$/.test(explicitBudget)) throw new Error('BSTACK_TEST_BUDGET_MS must be a positive integer')
  const budgetMs = explicitBudget !== undefined ? Number(explicitBudget) : defaultBudgetMs
  console.log(`Selected ${files.length} suite(s): ${files.map(path => relative(root, path)).join(', ')}`)
  const timingsPath = join(root, '.cache', 'suite-timings.json')
  const defaultWeightsPath = join(root, 'scripts', 'suite-weights.json')
  let defaultWeights: Record<string, number> = {}
  try { defaultWeights = JSON.parse(await readFile(defaultWeightsPath, 'utf8')) } catch {}
  let cachedTimings: Record<string, number> = {}
  try { cachedTimings = JSON.parse(await readFile(timingsPath, 'utf8')) } catch {}
  const timings: Record<string, number> = { ...defaultWeights, ...cachedTimings }
  const weights = new Map(await Promise.all(files.map(async path => {
    const name = suiteName(path)
    if (typeof timings[name] === 'number' && timings[name] > 0) return [path, timings[name]] as const
    const info = await stat(path).catch(() => null)
    return [path, info?.size ?? 0] as const
  })))
  const scheduled = [...files].sort((a, b) => (weights.get(b) ?? 0) - (weights.get(a) ?? 0) || a.localeCompare(b))
  const workerCount = Math.min(scheduled.length, Number(concurrency))
  let baseTmp = tmpdir()
  if (process.platform === 'linux' && !process.env.TMPDIR) {
    try {
      await access('/dev/shm', constants.W_OK | constants.R_OK)
      const shm = await statfs('/dev/shm')
      if (shm.bavail * shm.bsize >= 2 * 1024 ** 3) baseTmp = '/dev/shm'
    } catch {}
  }
  const runTmpDir = await mkdtemp(join(baseTmp, 'bstack-test-'))
  const seedDir = join(runTmpDir, 'seeds')
  const xdgCache = join(runTmpDir, 'xdg-cache')
  const compileCache = join(runTmpDir, 'node-compile-cache')
  await mkdir(seedDir, { recursive: true })
  await mkdir(xdgCache, { recursive: true })
  await mkdir(compileCache, { recursive: true })
  const goCache = join(root, '.cache', 'go-build')
  const workerEnv: NodeJS.ProcessEnv = {
    ...process.env,
    BSTACK_SEED_DIR: seedDir,
    TMPDIR: runTmpDir,
    ...(process.env.GOMAXPROCS ? {} : { GOMAXPROCS: String(Math.max(1, Math.min(2, workerCount))) }),
    ...(process.env.GOCACHE ? {} : { GOCACHE: goCache }),
    ...(process.env.NODE_COMPILE_CACHE ? {} : { NODE_COMPILE_CACHE: compileCache }),
    ...(process.env.XDG_CACHE_HOME ? {} : { XDG_CACHE_HOME: xdgCache }),
    ...(process.env.LOCALAPPDATA ? {} : { LOCALAPPDATA: xdgCache })
  }
  const startedAt = performance.now()
  const startLoad1m = Number(loadavg()[0].toFixed(2))
  let externalSum = 0
  let externalSamples = 0
  const loadSampler = setInterval(() => {
    const runnable = externalRunnable(process.pid)
    if (runnable === null) return
    externalSum += runnable
    externalSamples++
  }, loadSampleIntervalMs)
  loadSampler.unref()
  let mergedEventsText = ''
  const measuredTotals = new Map<string, number>()
  const eventsBase = capture ?? join(runTmpDir, 'run')
  const rejectProblems = (rawParts: string[]) => {
    const problems = suiteProblems(rawParts, files.map(suiteName))
    for (const problem of problems.messages) console.error(problem)
    if (problems.messages.length && process.exitCode === 0) process.exitCode = 1
    return problems
  }
  try {
    if (workerCount === 1) {
      const runnerArgs = ['--test', '--test-isolation=none', '--test-reporter=tap', '--test-reporter-destination=stdout',
        `--test-reporter=${join(root, 'scripts', 'test-reporter.ts')}`, `--test-reporter-destination=${eventsBase}.events`, ...scheduled.map(path => relative(root, path))]
      const child = spawn(process.execPath, runnerArgs, { cwd: root, stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit', env: workerEnv })
      const transcript = capture ? createWriteStream(`${capture}.tap`) : null
      if (transcript) {
        child.stdout!.pipe(process.stdout, { end: false })
        child.stderr!.pipe(process.stderr, { end: false })
        child.stdout!.pipe(transcript, { end: false })
        child.stderr!.pipe(transcript, { end: false })
      }
      const completion = new Promise<number>((resolveCode, reject) => {
        child.once('error', reject)
        child.once('close', code => { transcript?.end(); resolveCode(code ?? 1) })
      })
      const saved = transcript ? finished(transcript).catch(error => { child.kill(); throw error }) : Promise.resolve()
      process.exitCode = (await Promise.all([completion, saved]))[0]
      const rawEvents = await readFile(`${eventsBase}.events`, 'utf8').catch(() => '')
      const problems = rejectProblems([rawEvents])
      if (capture || !args.length) {
        const merged = buildMergedEvents(
          [{ raw: rawEvents, suites: files.map(suiteName), exitCode: process.exitCode ?? 1 }],
          files.map(suiteName),
          performance.now() - startedAt,
          process.exitCode === 0,
          problems.failingFiles
        )
        mergedEventsText = merged.text
        for (const [name, entry] of merged.byFile) measuredTotals.set(name, entry.durationMs)
      }
    } else {
      const batches: string[][] = []
      const soloCount = Math.min(scheduled.length, workerCount * 2)
      if (scheduled.length <= soloCount) {
        for (const path of scheduled) batches.push([path])
      } else {
        for (let i = 0; i < soloCount; i++) batches.push([scheduled[i]])
        const rest = scheduled.slice(soloCount)
        const packCount = Math.min(rest.length, workerCount * 2)
        const packed: string[][] = Array.from({ length: packCount }, () => [])
        const loads = new Array<number>(packCount).fill(0)
        for (const path of rest) {
          let lightest = 0
          for (let i = 1; i < packCount; i++) {
            if (loads[i] < loads[lightest]) lightest = i
          }
          packed[lightest].push(path)
          loads[lightest] += weights.get(path) ?? 0
        }
        const order = packed.map((batch, index) => ({ batch, load: loads[index] })).sort((a, b) => b.load - a.load)
        batches.push(...order.map(item => item.batch))
      }
      const transcript = capture ? createWriteStream(`${capture}.tap`) : null
      const emit = (text: string) => {
        process.stdout.write(text)
        transcript?.write(text)
      }
      emit('TAP version 13\n')
      let rootIndex = 0
      const totalCounts: TapCounts = { tests: 0, suites: 0, pass: 0, fail: 0, cancelled: 0, skipped: 0, todo: 0 }
      const workerRecords: { eventPath: string; suites: string[]; exitCode: number }[] = []
      const codes: number[] = []
      let nextBatch = 0
      const runBatch = (batch: string[], index: number) => new Promise<number>((resolveCode, reject) => {
        const eventPath = `${eventsBase}.worker-${index}.events`
        const record = { eventPath, suites: batch.map(suiteName), exitCode: 1 }
        workerRecords.push(record)
        const runnerArgs = ['--test', '--test-isolation=none', '--test-reporter=tap', '--test-reporter-destination=stdout',
          `--test-reporter=${join(root, 'scripts', 'test-reporter.ts')}`, `--test-reporter-destination=${eventPath}`, ...batch.map(path => relative(root, path))]
        const child = spawn(process.execPath, runnerArgs, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], env: workerEnv })
        const outChunks: Buffer[] = []
        child.stdout!.on('data', chunk => outChunks.push(chunk))
        child.stderr!.on('data', chunk => {
          process.stderr.write(chunk)
          transcript?.write(chunk)
        })
        child.once('error', reject)
        child.once('close', code => {
          const parsed = parseTapWorker(Buffer.concat(outChunks).toString('utf8'))
          const renumbered = parsed.body.map(line => line.replace(/^(not ok |ok )\d+( -|$)/, (_, prefix: string, suffix: string) => `${prefix}${++rootIndex}${suffix}`))
          if (renumbered.length) emit(renumbered.join('\n') + '\n')
          totalCounts.tests += parsed.counts.tests
          totalCounts.suites += parsed.counts.suites
          totalCounts.pass += parsed.counts.pass
          totalCounts.fail += parsed.counts.fail
          totalCounts.cancelled += parsed.counts.cancelled
          totalCounts.skipped += parsed.counts.skipped
          totalCounts.todo += parsed.counts.todo
          record.exitCode = code ?? 1
          resolveCode(record.exitCode)
        })
      })
      await Promise.all(Array.from({ length: Math.min(workerCount, batches.length) }, async () => {
        while (nextBatch < batches.length) {
          const index = nextBatch++
          codes.push(await runBatch(batches[index], index))
        }
      }))
      const elapsedMs = performance.now() - startedAt
      emit(`1..${rootIndex}\n# tests ${totalCounts.tests}\n# suites ${totalCounts.suites}\n# pass ${totalCounts.pass}\n# fail ${totalCounts.fail}\n# cancelled ${totalCounts.cancelled}\n# skipped ${totalCounts.skipped}\n# todo ${totalCounts.todo}\n# duration_ms ${elapsedMs}\n`)
      transcript?.end()
      if (transcript) await finished(transcript)
      process.exitCode = codes.find(code => code !== 0) ?? 0
      const workerParts: WorkerPart[] = await Promise.all(workerRecords.map(async record => ({
        raw: await readFile(record.eventPath, 'utf8').catch(() => ''),
        suites: record.suites,
        exitCode: record.exitCode
      })))
      await Promise.all(workerRecords.map(record => rm(record.eventPath, { force: true })))
      const problems = rejectProblems(workerParts.map(part => part.raw))
      if (capture || !args.length) {
        const merged = buildMergedEvents(workerParts, files.map(suiteName), elapsedMs, process.exitCode === 0, problems.failingFiles)
        mergedEventsText = merged.text
        for (const [name, entry] of merged.byFile) measuredTotals.set(name, entry.durationMs)
      }
    }
  } finally {
    clearInterval(loadSampler)
    await rm(runTmpDir, { recursive: true, force: true })
  }
  if (capture) {
    const output = redactEvidence(await readFile(`${capture}.tap`, 'utf8'))
    const events = redactEvidence(mergedEventsText)
    await writeFile(`${capture}.tap`, output)
    await writeFile(`${capture}.events`, events)
    if (JSON.stringify(binding.inputs) !== JSON.stringify(await evidence.inputs(root))) throw new Error('Evidence inputs changed during the suite')
    await writeFile(capture, JSON.stringify({ schemaVersion: 1, ...binding,
      command: { executable: 'node', args: ['scripts/test.ts', ...args], cwd: '.', exitCode: process.exitCode },
      suites: files.map(path => relative(root, path).replaceAll('\\', '/')),
      outputSha256: evidence.hash(output), eventsSha256: evidence.hash(events) }, null, 2) + '\n')
    const measured: Record<string, number> = { ...cachedTimings }
    for (const [name, duration] of measuredTotals) measured[name] = Math.round(duration)
    await writeFile(timingsPath, JSON.stringify(measured, null, 2) + '\n').catch(() => {})
  }
  if (process.exitCode === 0 && cache && keys) await cache.recordPasses(passesPath, keys)
  if (!args.length) {
    const budgetPath = join(root, '.cache', 'full-suite-timing.json')
    const budgetEnforced = explicitBudget !== undefined || Number(concurrency) >= defaultConcurrency
    const cpuCount = cpus().length
    const slowestSuites = [...measuredTotals.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([suite, duration]) => ({ suite, durationMs: Math.round(duration) }))
    await mkdir(dirname(budgetPath), { recursive: true })
    await writeFile(budgetPath, JSON.stringify({
      schemaVersion: 3,
      recordedAt: new Date().toISOString(),
      sourceRevision: headRevision(),
      durationMs: Math.round(performance.now() - runEnteredAt),
      budgetMs,
      passed: process.exitCode === 0,
      enforced: budgetEnforced,
      workers: workerCount,
      availableParallelism: availableParallelism(),
      cpus: cpuCount,
      startLoad1m,
      externalLoad: externalSamples ? Number((externalSum / externalSamples).toFixed(2)) : null,
      slowestSuites
    }, null, 2) + '\n')
  }
} catch (error) {
  console.error((error as Error).message)
  process.exitCode = 1
}
