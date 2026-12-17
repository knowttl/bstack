import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { isAbsolute, join, posix } from 'node:path'
import { validateData } from './schema.ts'
import { inspectJSON } from './json.ts'
import { CommandError } from './result.ts'
import { matchesPath, pathGlob } from './glob.ts'
import { bullets, commandLines, link } from './render.ts'
import type { CommandSpec } from './render.ts'
import schema from '../../schemas/kit-plan.json' with { type: 'json' }

const gatePath = posix.join('scripts', 'map-coverage.mjs')
const reservedPaths = ['SKILL.md', 'kit.json', 'features/README.md']
const defaultReadySeconds = 30
const exemptMinutes = 5
const entryContract = [
  'Each feature file starts with an H1 title and one paragraph describing the user-visible behavior.',
  'A `Source paths:` line then lists the repo paths that implement the feature, as backticked paths or `**` globs; change-impact checks read it.',
  'Exactly four H2 sections follow, in this order.',
  '',
  '1. `Sub-features` lists short IDs with one line for each behavior.',
  '2. `How to get to it (user POV)` lists every user entry point.',
  '3. `Driving it with <harness>` starts with `Preconditions:` and uses labeled bullets that pair each user action with an exact command and observable result.',
  '4. `Gotchas` lists traps that can waste or invalidate a verification run.'
]

type KitFeature = {
  id: string; title: string; summary: string; sourcePaths: string[]; subFeatures: { id: string; description: string }[]
  entryPoints: string[]; preconditions: string[]; gotchas: string[]
  steps: (CommandSpec & { label: string; expect: string; match: string; artifacts?: string[] })[]
}

type Validation = {
  version: 1; full: string; selective?: string; basePolicy?: 'trusted-base'; protectedPaths?: string[]; mandatory?: string[]
}

type Selection = {
  fullSuite: CommandSpec; fullSuiteMinutes: number; fullSuiteRuns: string[]; sources?: string[]; core?: CommandSpec[]
  map?: { sources: string[]; tests: CommandSpec[] }[]; seededFault?: { path: string; find: string; replace: string }
}

export type KitPlan = {
  schemaVersion: 1; app: string; description: string; surface: string; isolation: string; baseline: string[]; coverageGate?: boolean; selection?: Selection
  validation?: Validation
  launch: CommandSpec & { ready: { url?: string; output?: string }; readiness: string; teardown: string; timeoutSeconds?: number }
  doctor: CommandSpec & { asserts: string }
  drive: { harness: string; conventions: string[] }
  evidence: { directory: string; standards: string[] }
  cleanup: Partial<CommandSpec> & { notes: string[] }
  helpers: { path: string; purpose: string; invocation: string; content: string }[]
  features: KitFeature[]
}

function invalid(code: string, message: string, path: string): never {
  throw new CommandError('failed', [{ code, message, path, fix: 'Correct the kit plan and run kit scaffold again.' }])
}

function relativePath(value: string, path: string) {
  if (isAbsolute(value) || /^[A-Za-z]:/.test(value) || value.includes('\0') || value.split(/[\\/]/).includes('..')) {
    invalid('unsafe-path', `Expected a repo-relative path without parent traversal: ${value}`, path)
  }
}

export function kitDirectory(app: string) {
  return `.agents/skills/verify-${app}`
}

export function validateKitPlan(plan: KitPlan, { forUpdate = false } = {}) {
  validateData(schema, plan)
  const { launch, evidence, helpers, features } = plan
  if (Object.keys(launch.ready).length !== 1 || !(launch.ready.url ?? launch.ready.output)) invalid('invalid-ready', 'Declare exactly one of ready.url or ready.output.', '$/launch/ready')
  if (launch.ready.output) {
    try { new RegExp(launch.ready.output) } catch { invalid('invalid-ready', `ready.output is not a valid pattern: ${launch.ready.output}`, '$/launch/ready/output') }
  }
  if (launch.timeoutSeconds !== undefined && !(launch.timeoutSeconds >= 1 && launch.timeoutSeconds <= 600)) invalid('invalid-timeout', 'timeoutSeconds must be between 1 and 600.', '$/launch/timeoutSeconds')
  relativePath(evidence.directory, '$/evidence/directory')
  const kit = kitDirectory(plan.app)
  const evidenceDirectory = posix.normalize(evidence.directory)
  if (evidenceDirectory === kit || evidenceDirectory.startsWith(`${kit}/`)) invalid('evidence-inside-kit', 'Evidence must not live inside the committed kit directory.', '$/evidence/directory')
  const commands: [string, Partial<CommandSpec>][] = [['launch', launch], ['doctor', plan.doctor], ['cleanup', plan.cleanup], ...features.flatMap(feature => feature.steps.map((step, index): [string, Partial<CommandSpec>] => [`features/${feature.id}/steps/${index}`, step])),
    ...(plan.selection ? [plan.selection.fullSuite, ...plan.selection.core ?? [], ...(plan.selection.map ?? []).flatMap(entry => entry.tests)].map((spec): [string, Partial<CommandSpec>] => ['selection', spec]) : [])]
  for (const [path, command] of commands) if (command.cwd !== undefined) relativePath(command.cwd, `$/${path}/cwd`)
  const helperPaths = new Set()
  for (const [index, helper] of helpers.entries()) {
    relativePath(helper.path, `$/helpers/${index}/path`)
    const normalized = posix.normalize(helper.path)
    if (reservedPaths.includes(normalized) || normalized.startsWith('features/') || helperPaths.has(normalized) || (plan.coverageGate && normalized === gatePath)) invalid('helper-collision', `Helper path collides with another kit file: ${helper.path}`, `$/helpers/${index}/path`)
    helperPaths.add(normalized)
  }
  const ids = new Set()
  for (const [index, feature] of features.entries()) {
    if (ids.has(feature.id)) invalid('duplicate-feature', `Duplicate feature ID: ${feature.id}`, `$/features/${index}/id`)
    ids.add(feature.id)
    if (!forUpdate) {
      for (const field of ['title', 'summary'] as const) {
        if (/[\r\n]/u.test(feature[field]) || (field === 'summary' && feature[field].startsWith('Source paths:'))) invalid('invalid-feature-metadata', `Feature ${field} must be one line and cannot shadow the source declaration.`, `$/features/${index}/${field}`)
      }
    }
    for (const path of feature.sourcePaths) {
      if (forUpdate) relativePath(path, `$/features/${index}/sourcePaths`)
      else {
        if (/[`\r\n]/u.test(path)) invalid('invalid-source-path', 'Source paths cannot contain backticks or line breaks.', `$/features/${index}/sourcePaths`)
        pathGlob(path)
      }
    }
    for (const step of feature.steps) {
      for (const artifact of step.artifacts ?? []) {
        relativePath(artifact, `$/features/${index}/steps`)
        const normalized = posix.normalize(artifact.replaceAll('\\', '/'))
        if (!normalized.startsWith('{evidenceDir}/')) invalid('artifact-outside-evidence', `Captured artifacts must be inside {evidenceDir}: ${artifact}`, `$/features/${index}/steps`)
        if (normalized === `{evidenceDir}/${feature.id}.json`) invalid('evidence-collision', `Artifact path is reserved for the proof record: ${artifact}`, `$/features/${index}/steps`)
      }
      try { new RegExp(step.match) } catch { invalid('invalid-match', `Step match is not a valid pattern: ${step.match}`, `$/features/${index}/steps`) }
    }
  }
  for (const pattern of plan.validation?.protectedPaths ?? []) pathGlob(pattern)
  if (plan.selection) validateSelection(plan.selection)
  return plan
}

const featureToken = '{feature}'

function commandHasFeatureToken(spec: CommandSpec) {
  return spec.command.some(arg => arg.includes(featureToken)) ||
    (spec.cwd?.includes(featureToken) ?? false) ||
    Object.values(spec.env ?? {}).some(value => value.includes(featureToken))
}

function parseSelectionPattern(pattern: string, path: string) {
  relativePath(pattern, path)
  if (!pattern.includes('{') && !pattern.includes('}')) {
    return { kind: 'glob' as const, glob: pathGlob(pattern) }
  }
  const segments = pattern.split('/')
  const tokenIndices = segments.flatMap((segment, index) => segment === featureToken ? [index] : [])
  const invalidTokenSegment = segments.some(segment => (segment.includes('{') || segment.includes('}')) && segment !== featureToken)
  if (tokenIndices.length !== 1 || invalidTokenSegment) {
    invalid('invalid-feature-template', `Expected at most one whole-segment ${featureToken} placeholder in ${pattern}.`, path)
  }
  const tokenIndex = tokenIndices[0]
  const prefixSegments = segments.slice(0, tokenIndex)
  const suffixSegments = segments.slice(tokenIndex + 1)
  if (prefixSegments.includes('**')) {
    invalid('invalid-feature-template', `Cannot place ** before ${featureToken} in ${pattern}.`, path)
  }
  const prefix = prefixSegments.length ? pathGlob(prefixSegments.join('/')) : null
  const suffix = suffixSegments.length ? pathGlob(suffixSegments.join('/')) : null
  return { kind: 'feature' as const, prefixDepth: prefixSegments.length, prefix, suffix }
}

function matchSelectionPattern(pattern: string, filePath: string, validationPath = '$/selection'): { matched: boolean; feature?: string } {
  const parsed = parseSelectionPattern(pattern, validationPath)
  if (parsed.kind === 'glob') {
    const parts = filePath.split('/')
    return { matched: parts.some((_, index) => matchesPath(parsed.glob, parts.slice(0, index + 1).join('/'))) }
  }
  const segments = filePath.split('/')
  if (segments.length <= parsed.prefixDepth) return { matched: false }
  if (parsed.prefix && !matchesPath(parsed.prefix, segments.slice(0, parsed.prefixDepth).join('/'))) return { matched: false }
  const feature = segments[parsed.prefixDepth]
  if (!feature || feature === '.' || feature === '..') return { matched: false }
  const remainder = segments.slice(parsed.prefixDepth + 1)
  if (!parsed.suffix) return { matched: remainder.length === 0, feature }
  if (!remainder.length) return { matched: false }
  const matched = remainder.some((_, index) => matchesPath(parsed.suffix!, remainder.slice(0, index + 1).join('/')))
  return matched ? { matched: true, feature } : { matched: false }
}

function expandCommandFeature(spec: CommandSpec, feature: string): CommandSpec {
  return {
    command: spec.command.map(arg => arg.replaceAll(featureToken, feature)),
    ...(spec.cwd !== undefined ? { cwd: spec.cwd.replaceAll(featureToken, feature) } : {}),
    ...(spec.env !== undefined ? { env: Object.fromEntries(Object.entries(spec.env).map(([key, value]) => [key, value.replaceAll(featureToken, feature)])) } : {})
  }
}

function validateSelection(selection: Selection) {
  const { fullSuiteMinutes, sources, core, map, seededFault } = selection
  if (!(fullSuiteMinutes > 0)) invalid('invalid-full-suite-minutes', 'fullSuiteMinutes must be the measured full-suite time in minutes, above 0.', '$/selection/fullSuiteMinutes')
  const parts = [sources, core, map, seededFault]
  if (fullSuiteMinutes < exemptMinutes && !parts.some(Boolean)) return
  if (!sources || !core || !map || !seededFault) return invalid('selection-incomplete', `A selective test map (required at ${exemptMinutes} minutes or more, optional below) needs sources, core, map and seededFault.`, '$/selection')
  for (const path of [...sources, seededFault.path]) {
    relativePath(path, '$/selection')
    pathGlob(path)
  }
  for (const [index, entry] of map.entries()) {
    const entryPath = `$/selection/map/${index}`
    const parsedSources = entry.sources.map(source => parseSelectionPattern(source, `${entryPath}/sources`))
    const hasFeatureCommand = entry.tests.some(commandHasFeatureToken)
    if (hasFeatureCommand && parsedSources.some(parsed => parsed.kind !== 'feature')) {
      invalid('invalid-feature-template', `Every source pattern in a map entry whose test commands use ${featureToken} must declare a ${featureToken} segment.`, `${entryPath}/sources`)
    }
  }
  if (!covers(sources, seededFault.path) || !map.some(entry => covers(entry.sources, seededFault.path))) invalid('seeded-fault-unmapped', `seededFault.path ${seededFault.path} must be a source file a map entry covers.`, '$/selection/seededFault/path')
}

export function covers(globs: string[], path: string) {
  return globs.some(glob => matchSelectionPattern(glob, path).matched)
}

export function selectTests(selection: Selection, changed: string[]) {
  const full = (reason: string, unmapped: string[]) => ({ mode: 'full', reason, changed, unmapped, commands: [selection.fullSuite] })
  if (!selection.map) return full('exempt', [])
  const sources = changed.filter(path => covers(selection.sources!, path))
  const unmapped = sources.filter(path => !selection.map!.some(entry => covers(entry.sources, path)))
  if (unmapped.length) return full('unmapped', unmapped)
  const selectedCommands: CommandSpec[] = [...selection.core!]
  for (const entry of selection.map) {
    const usesFeature = entry.tests.some(commandHasFeatureToken)
    if (usesFeature) {
      const features = new Set<string>()
      for (const path of sources) {
        for (const pattern of entry.sources) {
          const result = matchSelectionPattern(pattern, path)
          if (result.matched && result.feature) features.add(result.feature)
        }
      }
      for (const feature of [...features].sort()) {
        for (const spec of entry.tests) selectedCommands.push(expandCommandFeature(spec, feature))
      }
    } else if (sources.some(path => covers(entry.sources, path))) {
      selectedCommands.push(...entry.tests)
    }
  }
  return { mode: 'selective', reason: 'mapped', changed, unmapped, commands: [...new Map(selectedCommands.map(spec => [JSON.stringify(spec), spec])).values()] }
}

function selectionLines(plan: KitPlan) {
  const selection = plan.selection
  if (!selection) return []
  return [
    '## Selective tests', '',
    ...commandLines('Full suite', selection.fullSuite), `It takes about ${selection.fullSuiteMinutes} minutes and also runs ${selection.fullSuiteRuns.join(', ')}.`,
    ...(selection.map ? [
      `For focused development, consult the verification skill's \`kit select --repo . --app ${plan.app} --base <ref>\`: it returns the core suite plus the tests mapped to the changed source files, or the full suite when any changed source file is unmapped.`,
      'Prefer map entries whose tests follow the native dependency or import graph, such as the tests of one package.',
      `\`kit check\` fails on any source file no map entry covers and seeds a fault in \`${selection.seededFault!.path}\` that the selected tests must catch.`, '',
      'On a confirmed selection miss, restore full validation until the fix is proven and file a map-gap task:', '',
      '```text', 'Map gap: <failing test> missed for <changed paths>', 'Selected run: <kit select output and its passing result>', 'Full run: <failing command and output>',
      'Fix: map the changed paths to the failing test in kit.json, run kit scaffold --update, then kit check.', '```'
    ] : [`Under ${exemptMinutes} minutes without an opt-in map, the selector returns the full suite.`]), ''
  ]
}

export async function readKitPlan(root: string, app: string, options?: { forUpdate?: boolean }) {
  let plan: KitPlan
  try { plan = inspectJSON(await readFile(join(root, kitDirectory(app), 'kit.json'), 'utf8')).value } catch (error) {
    if (error instanceof CommandError) throw error
    throw new CommandError('blocked', [{ code: 'kit-unavailable', message: `No readable kit at ${kitDirectory(app)}/kit.json.`, fix: 'Apply the scaffolded kit first.' }])
  }
  validateKitPlan(plan, options)
  if (plan.app !== app) throw new CommandError('failed', [{ code: 'kit-app-mismatch', path: `${kitDirectory(app)}/kit.json`, message: `Requested kit ${app} contains a plan for ${plan.app}.`, fix: `Restore kit.json for ${app} before checking, proving or updating this kit.` }])
  return plan
}

export function readySeconds(plan: KitPlan) {
  return plan.launch.timeoutSeconds ?? defaultReadySeconds
}

function documentedHelpers(plan: KitPlan) {
  const gate = { path: gatePath, purpose: 'Fail when a change touches a feature\'s source paths without updating its feature file or recording a no-impact reason.',
    invocation: `node ${kitDirectory(plan.app)}/${gatePath} --base origin/<default branch>` }
  return plan.coverageGate ? [...plan.helpers, gate] : plan.helpers
}

function skillDocument(plan: KitPlan) {
  const { app, launch, doctor, drive, evidence, cleanup, features } = plan
  const helpers = documentedHelpers(plan)
  const ready = launch.ready.url ? `a request to \`${launch.ready.url}\` succeeds` : `output matching \`${launch.ready.output}\` appears`
  return [
    '---', `name: verify-${app}`, `description: ${JSON.stringify(plan.description)}`, '---', '',
    `# Verify ${app}`, '',
    `Drive the real ${app} the way a user does: ${plan.surface}.`,
    `Commands here mirror ${link('kit.json', 'kit.json')}, which holds the same commands in machine form.`,
    'In any command, `{port}` is a free port, `{runDir}` a disposable directory and `{evidenceDir}` the evidence subdirectory, each chosen for the run.',
    `Read the ${link('feature map', 'features/README.md')} first, then follow the matching feature file.`, '',
    '## Validation', '',
    ...(plan.validation ? [
      plan.validation.selective
        ? 'The repository defines a successful run through `validation.full` and keeps `validation.selective` distinct, preserving documented legitimate selective no-impact behaviour separately from full validation and falling back to `validation.full` when coverage is uncertain or protected paths change.'
        : 'This kit declares full-only repository-owned validation through `validation.full` in `kit.json`.',
      'The registered full command runs all required suites, rejects missing suites, unexpected skips, missing prerequisites, infrastructure failures, test failures and zero tests executed per required test suite (including one empty suite beside a passing one), enforces existing thresholds and keeps static checks distinct from test suites.',
      'An intentional test-count reduction is fine; no suite inventory contract, count floor beyond nonempty, per-deletion approval or new reporting protocol is required, and optional `mise.toml` tasks delegate once to existing native commands without recursion.'
    ] : []),
    'A task orchestrator is a system that assigns tasks to agents and runs validation before review and merge.',
    'When one manages delivery, the agent doing a task updates and runs targeted tests, runs cheap formatting, lint and static checks, and maintains test-selection coverage.',
    'Fix failures and run the relevant regression tests after review fixes.',
    'The orchestrator owns authoritative validation and decides which results to reuse or rerun before review and merge, running the registered command in the intended checkout and trusting its exit status for suite success.',
    'Leave mandatory merge checks to the orchestrator and avoid repeating its completed validation.',
    'Without an orchestrator, follow the project delivery policy, including any required full run.',
    'Diagnose failures before retrying expensive checks.', '',
    '## Launch', '',
    ...commandLines('Command', launch), `Ready when ${ready}. ${launch.readiness}`, `Isolation: ${plan.isolation}`, `Teardown: ${launch.teardown}`, '',
    '## Doctor', '',
    ...commandLines('Command', doctor), `Read-only. ${doctor.asserts}`, 'Run it first, and again after any failed drive.', '',
    '## Drive', '',
    `Harness: ${drive.harness}.`, '', ...bullets(drive.conventions), '',
    ...features.map(feature => `- ${link(feature.title, `features/${feature.id}.md`)}`), '',
    '## Evidence', '',
    `Directory: \`${evidence.directory}\`.`, '', ...bullets(evidence.standards), '',
    '## Cleanup', '',
    ...(cleanup.command ? [...commandLines('Command', cleanup as CommandSpec), ''] : []),
    ...bullets(cleanup.notes), 'Cleanup removes what the run started and never the evidence directory.', '',
    '## Helpers', '',
    ...(helpers.length ? helpers.flatMap(helper => [`- \`${helper.path}\`: ${helper.purpose} Run \`${helper.invocation}\`.`]) : ['None.']), '',
    ...selectionLines(plan)
  ].join('\n')
}

function featureDocument(plan: KitPlan, feature: KitFeature) {
  return [
    `# ${feature.title}`, '', feature.summary, '',
    `Source paths: ${feature.sourcePaths.map(path => `\`${path}\``).join(', ')}`, '',
    '## Sub-features', '', ...feature.subFeatures.map(item => `- \`${item.id}\` ${item.description}`), '',
    '## How to get to it (user POV)', '', ...bullets(feature.entryPoints), '',
    `## Driving it with ${plan.drive.harness}`, '', 'Preconditions:', '', ...bullets(feature.preconditions), '',
    ...feature.steps.flatMap(step => [
      `- **${step.label}.** ${step.expect}`,
      ...commandLines('Run', step).map(line => `  ${line}`),
      ...(step.artifacts?.length ? [`  Required artifacts: ${step.artifacts.map(path => `\`${path}\``).join(', ')}.`] : [])
    ]), '',
    '## Gotchas', '', ...(feature.gotchas.length ? bullets(feature.gotchas) : ['- None recorded.']), ''
  ].join('\n')
}

function indexDocument(plan: KitPlan) {
  return [
    `# ${plan.app} verification map`, '',
    `This directory is the maintained source for verifying the user-facing behavior of ${plan.app}.`,
    'Read the index before driving the app, then use the matching feature file as the recipe.', '',
    '## Baseline preconditions', '', ...(plan.baseline.length ? bullets(plan.baseline) : ['- None beyond the launch command.']), '',
    '## Driving conventions', '', ...bullets(plan.drive.conventions), '',
    '## Proof and skip reporting', '', ...bullets(plan.evidence.standards),
    '- Report an unreachable path with the attempted command and the unmet precondition.',
    '- Do not report a skipped entry point as verified through a different path.', '',
    '## Feature entry contract', '', ...entryContract, '',
    '## Features', '', ...plan.features.map(feature => `- ${link(feature.title, `./${feature.id}.md`)} ${feature.summary}`), ''
  ].join('\n')
}

export function pointerDocument(plan: KitPlan) {
  return ['---', `name: verify-${plan.app}`, `description: ${JSON.stringify(plan.description)}`, '---', '',
    `Use the verification kit in ${link(kitDirectory(plan.app), `../../../${kitDirectory(plan.app)}/SKILL.md`)}.`, ''].join('\n')
}

export function agentsPointer(plan: KitPlan) {
  return `Verify changes on the real product with the kit in ${link(kitDirectory(plan.app), `${kitDirectory(plan.app)}/SKILL.md`)}.`
}

export function kitFiles(plan: KitPlan) {
  const kit = kitDirectory(plan.app)
  return [
    { path: `${kit}/SKILL.md`, content: skillDocument(plan) },
    { path: `${kit}/kit.json`, content: `${JSON.stringify(plan, null, 2)}\n` },
    { path: `${kit}/features/README.md`, content: indexDocument(plan) },
    ...plan.features.map(feature => ({ path: `${kit}/features/${feature.id}.md`, content: featureDocument(plan, feature) })),
    ...plan.helpers.map(helper => ({ path: `${kit}/${posix.normalize(helper.path)}`, content: helper.content })),
    ...(plan.coverageGate ? [{ path: `${kit}/${gatePath}`, content: readFileSync(new URL('../../assets/map-coverage.mjs', import.meta.url), 'utf8') }] : [])
  ]
}

export function managedFiles(plan: KitPlan) {
  return [...kitFiles(plan), { path: `.claude/skills/verify-${plan.app}/SKILL.md`, content: pointerDocument(plan) }]
}
