import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { run as check } from './formal-check.ts'
import { modelPath, readFormalPlan, suiteDirectory } from '../lib/formal-suite.ts'
import { isInside, resolveFilePath, resolvePath } from '../lib/paths.ts'
import { CommandError } from '../lib/result.ts'
import { runCommand } from '../lib/run.ts'
import type { Options } from '../lib/args.ts'
import type { CommandReturn } from '../lib/result.ts'

const chartStyles = [
  '  classDef blue fill:#dbeafe,stroke:#2563eb,color:#1e3a8a',
  '  classDef orange fill:#ffedd5,stroke:#ea580c,color:#7c2d12',
  '  classDef purple fill:#f3e8ff,stroke:#9333ea,color:#581c87',
  '  classDef yellow fill:#fef9c3,stroke:#ca8a04,color:#713f12',
  '  classDef teal fill:#ccfbf1,stroke:#0d9488,color:#134e4a',
  '  classDef tan fill:#f5e6d3,stroke:#a16207,color:#713f12',
  '  classDef pink fill:#fce7f3,stroke:#db2777,color:#831843',
  '  classDef bugPath stroke:#1f2937,stroke-width:4px',
  '  classDef repeats stroke-dasharray:5 5'
].join('\n')

export async function run(options: Options<'suite' | 'property' | 'view'>) {
  if (!options.property) throw new CommandError('usage-error', [{ code: 'missing-option', message: '--property is required.', fix: 'Supply --property <id> from the suite.' }])
  const checked = await check(options)
  const target = checked.inputs.target
  const plan = await readFormalPlan(target.root, options.suite!)
  const property = plan.properties.find(item => item.id === options.property)
  if (!property) throw new CommandError('usage-error', [{ code: 'property-unknown', message: `Unknown property ${options.property}.`, fix: `Choose one of: ${plan.properties.map(item => item.id).join(', ')}.` }])
  const cwd = await resolvePath(target.root, property.check.cwd ?? '.')
  const command = property.check.command
  const specs = command.filter(arg => arg.endsWith('.tla'))
  const configIndex = command.indexOf('-config')
  const config = command[configIndex + 1]
  const models = property.modelFiles.map(file => resolve(target.root, modelPath(suiteDirectory(plan.target), file.name)))
  if (resolve(cwd, command[0]) !== resolve(target.root, plan.tool.path) || specs.length !== 1 || configIndex < 0 || !config?.endsWith('.cfg')
    || ![specs[0], config].every(path => models.includes(resolve(cwd, path)))) {
    throw new CommandError('blocked', [{ code: 'chart-recipe-unsupported', message: 'Charting needs a direct run of the pinned tool of the suite with one suite .tla file and an explicit -config suite .cfg file.',
      fix: 'Use the documented TLA+ with Everystate recipe in the reviewed suite plan, repinned with formal scaffold --update if it still names a Java TLC command. Kani and wrapper commands have no chart recipe.' }])
  }
  const suite = await resolvePath(target.root, suiteDirectory(plan.target))
  const view = options.view ? await realpath(resolve(options.view)) : null
  if (view && isInside(suite, view)) throw new CommandError('usage-error', [{ code: 'view-inside-suite', message: 'The view module must stay outside the maintained suite.', fix: 'Keep the view in scratch or evidence and pass its path with --view.' }])
  const evidence = await resolvePath(target.root, plan.evidenceDirectory)
  await mkdir(evidence, { recursive: true })
  const out = await mkdtemp(join(evidence, `chart-${property.id}-`))
  const tool = await resolveFilePath(target.root, plan.tool.path)
  const shim = await mkdtemp(join(tmpdir(), 'bstack-chart-'))
  let execution
  try {
    await symlink(tool, join(shim, 'java'))
    execution = await runCommand(target, {
      executable: process.execPath,
      args: [fileURLToPath(new URL('../../scripts/statechart/statechart.ts', import.meta.url)), resolve(cwd, specs[0]), '--config', resolve(cwd, config), '--out', out,
        ...(view ? ['--view', view] : [])],
      cwd: relative(target.root, cwd) || '.', versionArgs: ['--version'], timeoutMs: 300000
    }, { env: { ...process.env, TLA2TOOLS: tool, JAVA: join(shim, 'java') } })
  } finally { await rm(shim, { recursive: true, force: true }) }
  if (execution.error || execution.timedOut || execution.cancelled || !([0, 1] as (number | null)[]).includes(execution.exitCode)) {
    throw new CommandError('blocked', [{ code: 'chart-unproven', message: 'The chart run did not complete, so the property is unproven.', fix: 'Read the local execution diagnostics, repair the pinned tool or model harness and rerun formal chart.' }], { path: out, execution })
  }
  let chart = await readFile(join(out, 'chart.mmd'), 'utf8').catch(error => error.code === 'ENOENT' ? null : Promise.reject(error))
  if (chart !== null) {
    chart = `${chart}\n${chartStyles}\n`
    await writeFile(join(out, 'chart.mmd'), chart)
  }
  return { status: execution.exitCode === 1 ? 'failed' : 'passed', inputs: checked.inputs,
    data: { path: out, report: join(out, 'report.md'), chart: chart === null ? null : join(out, 'chart.mmd'),
      outcome: execution.exitCode === 1 ? 'A model rule breaks; replay the report path against the transition table and real code.' : 'The checked model rules hold within their bounds.',
      diff: chart === null ? 'No chart: a large passing model exceeds the chart budget. Read report.md.' : `\u0060\u0060\u0060mermaid\n${chart}\u0060\u0060\u0060`, execution } } satisfies CommandReturn
}
