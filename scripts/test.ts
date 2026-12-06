import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { createWriteStream, existsSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { finished } from 'node:stream/promises'
import type { CaptureBinding } from './lib/test-evidence.ts'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const suiteRoots = ['scripts', 'package-check'].map(name => join(root, 'tests', name))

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
  const suiteName = (path: string) => relative(root, path).replaceAll('\\', '/')
  const passesPath = join(root, '.cache', 'suite-passes.json')
  let cache: typeof import('./lib/suite-cache.ts') | null = null
  let keys: Map<string, string> | null = null
  try {
    cache = await import('./lib/suite-cache.ts')
    keys = await cache.suiteKeys(root, files.map(suiteName))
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
  const concurrency = process.env.BSTACK_TEST_CONCURRENCY ?? String(Math.max(1, Math.floor(availableParallelism() / 3)))
  if (!/^[1-9]\d*$/.test(concurrency)) throw new Error('BSTACK_TEST_CONCURRENCY must be a positive integer')
  console.log(`Selected ${files.length} suite(s): ${files.map(path => relative(root, path)).join(', ')}`)
  let binding!: CaptureBinding
  let evidence!: typeof import('./lib/test-evidence.ts')
  let redactEvidence!: typeof import('./lib/evaluation-host.ts').redactEvidence
  if (capture) {
    try {
      evidence = await import('./lib/test-evidence.ts')
      const host = await import('./lib/evaluation-host.ts')
      redactEvidence = host.redactEvidence
      await mkdir(dirname(capture), { recursive: true })
      const committed = evidence.inputsCommitted(root)
      if (!committed && args[0] === '--capture') throw new Error('Commit source inputs before capturing evidence')
      binding = { sourceRevision: evidence.git(root, 'rev-parse', 'HEAD'), baseRevision: evidence.git(root, 'rev-parse', 'origin/main'),
        committed, environment: await evidence.environment(), inputs: await evidence.inputs(root) }
    } catch (error) {
      if (args[0] === '--capture') throw error
      console.error(`Evidence capture unavailable: ${(error as Error).message}`)
      capture = null
    }
  }
  const runnerArgs = ['--test', `--test-concurrency=${concurrency}`, '--test-reporter=tap', ...(capture ? ['--test-reporter-destination=stdout',
    `--test-reporter=${join(root, 'scripts', 'test-reporter.ts')}`, `--test-reporter-destination=${capture}.events`] : []), ...files.map(path => relative(root, path))]
  const child = spawn(process.execPath, runnerArgs, { cwd: root, stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit' })
  const transcript = capture ? createWriteStream(`${capture}.tap`) : null
  if (transcript) {
    child.stdout!.pipe(process.stdout, { end: false })
    child.stderr!.pipe(process.stderr, { end: false })
    child.stdout!.pipe(transcript, { end: false })
    child.stderr!.pipe(transcript, { end: false })
  }
  const completion = new Promise<number>((resolve, reject) => {
    child.once('error', reject)
    child.once('close', code => { transcript?.end(); resolve(code ?? 1) })
  })
  const saved = transcript ? finished(transcript).catch(error => { child.kill(); throw error }) : Promise.resolve()
  process.exitCode = (await Promise.all([completion, saved]))[0]
  if (capture) {
    const output = redactEvidence(await readFile(`${capture}.tap`, 'utf8'))
    const events = redactEvidence(await readFile(`${capture}.events`, 'utf8'))
    await writeFile(`${capture}.tap`, output)
    await writeFile(`${capture}.events`, events)
    if (JSON.stringify(binding.inputs) !== JSON.stringify(await evidence.inputs(root))) throw new Error('Evidence inputs changed during the suite')
    await writeFile(capture, JSON.stringify({ schemaVersion: 1, ...binding,
      command: { executable: 'node', args: ['scripts/test.ts', ...args], cwd: '.', exitCode: process.exitCode },
      suites: files.map(path => relative(root, path).replaceAll('\\', '/')),
      outputSha256: evidence.hash(output), eventsSha256: evidence.hash(events) }, null, 2) + '\n')
  }
  if (process.exitCode === 0 && cache && keys) await cache.recordPasses(passesPath, keys)
} catch (error) {
  console.error((error as Error).message)
  process.exitCode = 1
}
