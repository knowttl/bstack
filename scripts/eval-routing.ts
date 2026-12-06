import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { emitResult } from '../runtime/scripts/lib/result.ts'
import type { Problem } from '../runtime/scripts/lib/result.ts'
import {
  runRoutingEval,
  validateRoutingSuite,
  writeFrozenSplit
} from './lib/routing-eval.ts'
import type { CatalogMode, SplitName, TierName } from './lib/routing-eval.ts'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const defaultSuiteDir = join(root, 'tests', 'eval', 'routing')
const defaultSkillsFile = join(root, 'runtime', 'skills.json')
const defaultSkillsDir = join(root, 'skills')

const help = [
  'Usage:',
  '  node scripts/eval-routing.ts check [--suite-dir <dir>] [--skills-file <file>] [--json]',
  '  node scripts/eval-routing.ts freeze [--suite-dir <dir>] --seed <seed> [--held-out-ratio <0.35>] [--json]',
  '  node scripts/eval-routing.ts run [--suite-dir <dir>] [--skills-dir <dir>] [--split <all|train|held-out>] [--tier <all|standard|hard>] [--catalog <with-descriptions|router-only>] [--provider <claude|codex|command>] [--model <model>] [--effort <low|medium|high>] [--command <bin>] [--command-arg <arg>] [--repeat <n>] [--concurrency <n>] [--output <file>] [--json]',
  '',
  'Validates the versioned bstack-mode routing eval suite, freezes stratified splits and runs real bstack-mode routing.'
].join('\n')

function parseOptions(
  args: readonly string[],
  valueFlags: readonly string[],
  boolFlags: readonly string[],
  multiFlags: readonly string[] = []
) {
  const values: Record<string, string> = {}
  const flags: Record<string, boolean> = {}
  const multi: Record<string, string[]> = {}
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (boolFlags.includes(arg)) {
      flags[arg] = true
    } else if (multiFlags.includes(arg)) {
      const next = args[i + 1]
      if (next === undefined) throw new Error(`Option ${arg} requires a value.`)
      multi[arg] ??= []
      multi[arg].push(next)
      i++
    } else if (valueFlags.includes(arg)) {
      const next = args[i + 1]
      if (next === undefined || next.startsWith('--')) throw new Error(`Option ${arg} requires a value.`)
      values[arg] = next
      i++
    } else {
      throw new Error(`Unknown argument: ${arg}`)
    }
  }
  return { values, flags, multi }
}

const rawArgs = process.argv.slice(2)
const wantJson = rawArgs.includes('--json')

try {
  if (!rawArgs.length || rawArgs.includes('--help') || rawArgs.includes('-h')) {
    console.log(help)
    process.exit(0)
  }

  const subcommand = rawArgs[0]
  const rest = rawArgs.slice(1)

  if (subcommand === 'check') {
    const { values, flags } = parseOptions(rest, ['--suite-dir', '--skills-file'], ['--json'])
    const suiteDir = resolve(process.cwd(), values['--suite-dir'] ?? defaultSuiteDir)
    const skillsFilePath = resolve(process.cwd(), values['--skills-file'] ?? defaultSkillsFile)
    const { problems, summary } = await validateRoutingSuite(suiteDir, skillsFilePath)
    emitResult(
      {
        command: 'eval-routing check',
        status: problems.length ? 'failed' : 'passed',
        data: summary,
        problems
      },
      Boolean(flags['--json'])
    )
  } else if (subcommand === 'freeze') {
    const { values, flags } = parseOptions(rest, ['--suite-dir', '--seed', '--held-out-ratio'], ['--json'])
    const suiteDir = resolve(process.cwd(), values['--suite-dir'] ?? defaultSuiteDir)
    const seed = values['--seed']
    if (!seed || !seed.trim() || seed === 'unfrozen') throw new Error('freeze requires a recorded --seed <value>.')
    const ratio = values['--held-out-ratio'] ? Number(values['--held-out-ratio']) : 0.35
    if (!Number.isFinite(ratio) || ratio <= 0 || ratio >= 1) throw new Error('--held-out-ratio must be between 0 and 1.')
    const data = await writeFrozenSplit(suiteDir, seed, ratio)
    emitResult({ command: 'eval-routing freeze', status: 'passed', data }, Boolean(flags['--json']))
  } else if (subcommand === 'run') {
    const { values, flags, multi } = parseOptions(
      rest,
      ['--suite-dir', '--skills-dir', '--split', '--tier', '--catalog', '--provider', '--model', '--effort', '--command', '--repeat', '--concurrency', '--output'],
      ['--json'],
      ['--command-arg']
    )
    const split = (values['--split'] ?? 'held-out') as 'all' | SplitName
    if (!['all', 'train', 'held-out'].includes(split)) throw new Error('--split must be all, train or held-out.')
    const tier = (values['--tier'] ?? 'all') as 'all' | TierName
    if (!['all', 'standard', 'hard'].includes(tier)) throw new Error('--tier must be all, standard or hard.')
    const catalogMode = (values['--catalog'] ?? 'with-descriptions') as CatalogMode
    if (!['with-descriptions', 'router-only'].includes(catalogMode)) throw new Error('--catalog must be with-descriptions or router-only.')
    const provider = (values['--provider'] ?? 'claude') as 'claude' | 'codex' | 'command'
    if (!['claude', 'codex', 'command'].includes(provider)) throw new Error('--provider must be claude, codex or command.')
    const model = values['--model'] ?? (provider === 'codex' ? 'gpt-6.1-sol' : provider === 'claude' ? 'claude-sonnet-5-5' : 'command')
    const effort = values['--effort'] ?? 'medium'
    const repeat = values['--repeat'] ? Number(values['--repeat']) : 1
    if (!Number.isInteger(repeat) || repeat < 1) throw new Error('--repeat must be a positive integer.')
    const concurrency = values['--concurrency'] ? Number(values['--concurrency']) : 2
    if (!Number.isInteger(concurrency) || concurrency < 1) throw new Error('--concurrency must be a positive integer.')
    const suiteDir = resolve(process.cwd(), values['--suite-dir'] ?? defaultSuiteDir)
    const skillsDir = resolve(process.cwd(), values['--skills-dir'] ?? defaultSkillsDir)
    const report = await runRoutingEval({
      suiteDir,
      skillsDir,
      split,
      tier,
      catalogMode,
      provider,
      model,
      effort,
      command: values['--command'],
      commandArgs: multi['--command-arg'] ?? [],
      repeat,
      concurrency,
      outputPath: values['--output'],
      cwd: process.cwd()
    })
    if (!flags['--json']) {
      const pct = (value: number) => `${(value * 100).toFixed(2)}%`
      const tiers = Object.entries(report.byTier)
        .map(([name, stats]) => `${name}=${stats.totalCorrect}/${stats.totalPredictions}(${pct(stats.accuracy)})`)
        .join(' ')
      console.log(
        `eval-routing: ${report.summary.totalCorrect}/${report.summary.totalPredictions} (${pct(report.summary.accuracy)}) ` +
        `${tiers} split=${report.split} catalog=${report.catalogMode} repeat=${report.repeat} model=${report.model} (${report.effort}) ` +
        `runs=[${report.summary.runAccuracies.map(pct).join(', ')}] misroutes=${report.misroutes.length}`
      )
    } else {
      emitResult({ command: 'eval-routing run', status: 'passed', data: report }, true)
    }
  } else {
    throw new Error(`Unknown subcommand: ${subcommand}`)
  }
} catch (error) {
  const problems: Problem[] = [{ code: 'eval-routing-error', message: (error as Error).message, fix: 'Run node scripts/eval-routing.ts --help.' }]
  emitResult({ command: 'eval-routing', status: 'usage-error', problems }, wantJson)
}
