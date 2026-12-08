import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const defaultBudgetMs = 300_000
const defaultTimingPath = join(root, '.cache', 'full-suite-timing.json')

type SuiteEntry = { suite: string; durationMs: number }
type TimingRecord = {
  schemaVersion: number
  sourceRevision: string | null
  durationMs: number
  budgetMs: number
  passed: boolean
  enforced: boolean
  availableParallelism: number
  cpus: number
  startLoad1m: number
  peakLoad1m: number
  workers: number
  slowestSuites: SuiteEntry[]
}

function parseArgs(args: readonly string[]) {
  let file: string | null = null
  let budgetMs: number | null = null
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--file') {
      const value = args[++i]
      if (!value || value.startsWith('--')) throw new Error('Expected a path after --file')
      file = resolve(root, value)
    } else if (args[i] === '--budget') {
      const value = args[++i]
      if (!value || !/^[1-9]\d*$/.test(value)) throw new Error('Expected a positive integer millisecond value after --budget')
      budgetMs = Number(value)
    } else {
      throw new Error('Usage: node scripts/check-test-budget.ts [--file <path>] [--budget <ms>]')
    }
  }
  return { file, budgetMs }
}

function currentHead() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return null
  }
}

function isTimingRecord(value: unknown): value is TimingRecord {
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  return record.schemaVersion === 3 &&
    typeof record.durationMs === 'number' && Number.isFinite(record.durationMs) && record.durationMs >= 0 &&
    typeof record.budgetMs === 'number' && Number.isFinite(record.budgetMs) && record.budgetMs > 0 &&
    typeof record.passed === 'boolean' &&
    typeof record.enforced === 'boolean' &&
    typeof record.availableParallelism === 'number' && record.availableParallelism > 0 &&
    typeof record.cpus === 'number' && record.cpus > 0 &&
    typeof record.startLoad1m === 'number' && Number.isFinite(record.startLoad1m) && record.startLoad1m >= 0 &&
    typeof record.peakLoad1m === 'number' && Number.isFinite(record.peakLoad1m) && record.peakLoad1m >= 0 &&
    typeof record.workers === 'number' && record.workers > 0 &&
    Array.isArray(record.slowestSuites)
}

function formatSlowest(suites: readonly SuiteEntry[]) {
  if (!suites.length) return ''
  return ' Slowest: ' + suites.slice(0, 5).map(item => `${item.suite} (${(item.durationMs / 1000).toFixed(1)}s)`).join(', ')
}

try {
  const { file, budgetMs } = parseArgs(process.argv.slice(2))
  const timingPath = file ?? defaultTimingPath
  let raw: string
  try {
    raw = await readFile(timingPath, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT' && !file) {
      console.log('test-budget: no full-suite timing recorded yet')
      process.exit(0)
    }
    throw error
  }
  const parsed: unknown = JSON.parse(raw)
  if (!isTimingRecord(parsed)) {
    throw new Error(`Invalid full-suite timing record: ${timingPath}`)
  }
  if (!file && parsed.sourceRevision) {
    const head = currentHead()
    if (head && head !== parsed.sourceRevision) {
      console.log('test-budget: skipped stale timing for previous commit')
      process.exit(0)
    }
  }
  const cores = Math.min(parsed.cpus, parsed.availableParallelism)
  const externalPeak = parsed.peakLoad1m - parsed.workers
  const limit = budgetMs ?? Math.min(defaultBudgetMs, parsed.budgetMs)
  if (!parsed.passed) {
    console.error(`test-budget: failed (latest full-suite run did not pass; duration ${(parsed.durationMs / 1000).toFixed(1)}s)`)
    process.exitCode = 1
  } else if (!parsed.enforced) {
    console.log(`test-budget: skipped (run used reduced concurrency; ${(parsed.durationMs / 1000).toFixed(1)}s)`)
  } else if (parsed.startLoad1m >= cores || externalPeak >= cores) {
    console.log(`test-budget: skipped (load was not under 1 per core on ${cores} cores: start ${parsed.startLoad1m.toFixed(2)}, peak ${parsed.peakLoad1m.toFixed(2)} less ${parsed.workers} suite workers; ${(parsed.durationMs / 1000).toFixed(1)}s)`)
  } else if (parsed.durationMs > limit) {
    console.error(`test-budget: failed (full-suite wall time ${(parsed.durationMs / 1000).toFixed(1)}s exceeded ${(limit / 1000).toFixed(1)}s budget at start load ${parsed.startLoad1m.toFixed(2)} on ${cores} cores).${formatSlowest(parsed.slowestSuites)}`)
    process.exitCode = 1
  } else {
    console.log(`test-budget: passed (${(parsed.durationMs / 1000).toFixed(1)}s / ${(limit / 1000).toFixed(1)}s at start load ${parsed.startLoad1m.toFixed(2)} on ${cores} cores)`)
  }
} catch (error) {
  console.error(`test-budget: ${(error as Error).message}`)
  process.exitCode = 1
}
