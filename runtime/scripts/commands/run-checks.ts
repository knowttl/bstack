import { readFile, stat, writeFile } from 'node:fs/promises'
import { basename, join, relative, resolve } from 'node:path'
import { resolveTarget } from '../lib/repo.ts'
import { CommandError } from '../lib/result.ts'
import { inspectJSON } from '../lib/json.ts'
import { validateData, validateIds } from '../lib/schema.ts'
import { isInside, resolvePath } from '../lib/paths.ts'
import { pathGlob, matchesPath } from '../lib/glob.ts'
import { repoFiles, readGit } from '../lib/discovery.ts'
import { canonicalJSON, hashBytes, fingerprint } from '../lib/fingerprint.ts'
import { createScratch, scratchDirectory } from '../lib/scratch.ts'
import { runCommand } from '../lib/run.ts'
import { leafCommand, packageManifestPath } from './contract.ts'
import type { Options } from '../lib/args.ts'
import type { CommandReturn, Problem, Status } from '../lib/result.ts'
import type { Target } from '../lib/repo.ts'
import type { ChildCommand, Execution } from '../lib/run.ts'

export type CheckPlan = {
  changeKind: string
  checks: { id: string; role: string; required: boolean; acceptanceCases: string[]; command: ChildCommand; inputScopes: string[]; skipReason?: string }[]
  acceptanceCases: { id: string; sourceId: string; pointer: string; outcome: string; userJourney: boolean }[]
  acceptanceSources: { id: string; path: string; contentHash: string }[]
}

type CapturedCheck = {
  id: string; role: string; required: boolean; acceptanceCases: string[]; command: ChildCommand; active: boolean
  status: string; satisfied: boolean; reason: string | null; execution: Execution | null; order: number
}

export type CheckPathCache = { files?: string[]; lsFiles?: string[]; headTree?: string[]; head?: string | null }

export async function checkCommandPaths<Check extends { command: ChildCommand }>(target: Pick<Target, 'root'>, checks: Check[], paths: string[] = [], cache?: CheckPathCache) {
  const files = cache?.files ?? await repoFiles(target.root)
  const lsFiles = cache?.lsFiles ?? readGit(target.root, ['ls-files', '-z']).stdout.split('\0')
  const headTree = cache?.headTree ?? readGit(target.root, ['ls-tree', '-r', '--name-only', '-z', 'HEAD']).stdout.split('\0')
  if (cache) {
    cache.files = files
    cache.lsFiles = lsFiles
    cache.headTree = headTree
  }
  const known = new Set([...paths, ...files, ...lsFiles, ...headTree].filter(Boolean))
  return new Map(await Promise.all(checks.map(async check => {
    const name = check.command.executable.split(/[\\/]/).at(-1)!.toLowerCase().replace(/\.(exe|cmd|bat)$/, '')
    const resolved: { commands: { executable: string; args: readonly string[]; cwd: string; versionArgs?: readonly string[] }[]; configPaths: string[] } = { commands: [check.command], configPaths: [] }
    if (['npm', 'pnpm', 'yarn'].includes(name)) {
      resolved.configPaths.push(await packageManifestPath(target.root, await resolvePath(target.root, check.command.cwd), name))
      try {
        const aliases = await leafCommand(target.root, check.command, [], true)
        resolved.commands.push(...aliases.commands)
        resolved.configPaths.push(...aliases.configPaths)
      } catch {}
    }
    const named = (await Promise.all(resolved.commands.map(async command => {
      const cwd = await resolvePath(target.root, command.cwd)
      const executable = command.executable.includes('/') || command.executable.includes('\\') ? [command.executable] : []
      const arguments_ = [...command.args, ...(command.versionArgs ?? [])].map(arg => arg.startsWith('-') ? arg.includes('=') ? arg.slice(arg.indexOf('=') + 1) : '' : arg)
      return [...executable, ...arguments_].filter(Boolean).flatMap(input => [resolve(target.root, command.cwd, input), resolve(cwd, input)])
    }))).flat()
    const internal = [...resolved.configPaths, ...named].filter(path => isInside(target.root, path))
    const actual = await Promise.all(internal.map(path => resolvePath(target.root, relative(target.root, path) || '.', undefined, true)))
    return [check, [...new Set([...internal, ...actual]
      .filter(path => isInside(target.root, path)).map(path => relative(target.root, path).split('\\').join('/'))
      .flatMap(path => [...known].filter(file => file === path || file.startsWith(path ? `${path}/` : ''))))]] as const
  })))
}

export async function checkInputState(target: Pick<Target, 'root'>, plan: CheckPlan, planPath: string, cache?: CheckPathCache) {
  const scopes = plan.checks.flatMap(check => check.inputScopes)
  const globs = scopes.map(pathGlob)
  const stateCache: CheckPathCache = cache ?? {}
  const files = stateCache.files ?? (stateCache.files = await repoFiles(target.root))
  const declaredPaths = [...scopes.filter(scope => !/[*?]/.test(scope)), ...plan.acceptanceSources.map(source => source.path)]
  const commandPaths = await checkCommandPaths(target, plan.checks, [], stateCache)
  const paths = [...declaredPaths, ...[...commandPaths.values()].flat(), ...files.filter(path => globs.some(glob => matchesPath(glob, path)))]
  const baseCommit = stateCache.head !== undefined ? stateCache.head : (() => {
    const head = readGit(target.root, ['rev-parse', '--verify', 'HEAD'])
    stateCache.head = head.status === 0 ? head.stdout.trim() : null
    return stateCache.head
  })()
  let planContentHash = null
  try { planContentHash = hashBytes(await readFile(planPath)) } catch (error: any) {
    if (error.code !== 'ENOENT') throw error
  }
  return fingerprint(target, { baseCommit, paths,
    inputs: { planDigest: hashBytes(canonicalJSON(plan)), planContentHash } })
}

export async function run(options: Options<'plan' | 'phase' | 'prior-run'>) {
  if (!options.plan || (options.phase && !['before', 'after'].includes(options.phase)) || (options.phase === 'before' && options['prior-run'])) {
    throw new CommandError('usage-error', [{ code: 'invalid-check-options', message: 'Supply a plan and phase before or after. Prior runs apply only after changes.', fix: 'Use --plan <file> [--phase before|after] [--prior-run <id>].' }])
  }
  const target = await resolveTarget(options)
  const phase = options.phase ?? 'after'
  const schema = JSON.parse(await readFile(new URL('../../schemas/check-plan.json', import.meta.url), 'utf8'))
  let plan: CheckPlan
  let validatedPlanContentHash
  try {
    const bytes = await readFile(options.plan)
    plan = inspectJSON(bytes.toString('utf8')).value
    validatedPlanContentHash = hashBytes(bytes)
  } catch (error) {
    if (error instanceof CommandError) throw error
    throw new CommandError('failed', [{ code: 'invalid-check-plan', message: 'Check plan must be readable JSON.', fix: 'Supply a plan following schemas/check-plan.json.' }])
  }
  validateData(schema, plan)
  if (options['prior-run'] && !['bug-fix', 'refactor'].includes(plan.changeKind)) {
    throw new CommandError('usage-error', [{ code: 'unexpected-prior-run', message: 'Only bug fixes and refactors use prior runs.', fix: 'Omit --prior-run for this change kind.' }])
  }
  for (const key of ['checks', 'acceptanceCases', 'acceptanceSources'] as const) validateIds(plan[key], `$/${key}`)
  const problems: Problem[] = []
  const problem = (code: string, message: string) =>problems.push({ code, message, fix: 'Review the check plan and capture the required evidence against the correct state.' })
  for (const source of plan.acceptanceSources) {
    const path = await resolvePath(target.root, source.path)
    let bytes
    try { bytes = await readFile(path) } catch { problem('acceptance-source-unavailable', `Source ${source.id} is unavailable.`); continue }
    if (hashBytes(bytes) !== source.contentHash) problem('stale-acceptance-source', `Source ${source.id} no longer matches its approved bytes.`)
    for (const acceptance of plan.acceptanceCases.filter(item => item.sourceId === source.id)) {
      if (!bytes.toString('utf8').includes(acceptance.pointer)) problem('missing-acceptance-pointer', `Case ${acceptance.id} pointer is absent from ${source.id}.`)
    }
  }
  for (const acceptance of plan.acceptanceCases) {
    if (!plan.acceptanceSources.some(source => source.id === acceptance.sourceId)) problem('missing-source-id', `Case ${acceptance.id} names an unknown source.`)
  }
  for (const check of plan.checks) {
    for (const id of check.acceptanceCases) if (!plan.acceptanceCases.some(item => item.id === id)) problem('missing-case-id', `Check ${check.id} names unknown case ${id}.`)
    const cwd = await resolvePath(target.root, check.command.cwd)
    try {
      if (!(await stat(cwd)).isDirectory()) problem('invalid-cwd', `Check ${check.id} needs an existing working directory.`)
    } catch (error: any) {
      if (!['ENOENT', 'ENOTDIR'].includes(error.code)) throw error
      problem('invalid-cwd', `Check ${check.id} needs an existing working directory.`)
    }
    if (check.command.timeoutMs !== undefined && (!Number.isSafeInteger(check.command.timeoutMs) || check.command.timeoutMs <= 0)) problem('invalid-timeout', `Check ${check.id} needs a positive safe timeout.`)
    check.inputScopes.forEach(pathGlob)
  }
  const required = (role: string) => plan.checks.filter(check => check.required && check.role === role)
  const isActive = (check: { role: string }) =>phase === 'after' || ['reproduction', 'protection'].includes(check.role)
  if (!plan.checks.some(check => isActive(check) && check.required)) problem('no-required-checks', 'This phase has no required checks.')
  if (plan.changeKind === 'bug-fix' && !required('reproduction').length) problem('missing-reproduction', 'A bug fix needs a required reproduction check.')
  if (plan.changeKind === 'refactor') {
    if (!required('protection').length) problem('missing-protection', 'A refactor needs required protective checks.')
    if (!required('compatibility').length) problem('missing-compatibility', 'A refactor needs a required compatibility check.')
  }
  if (problems.length) throw new CommandError('failed', problems)
  const planDigest = hashBytes(canonicalJSON(plan))
  async function inputState() {
    return checkInputState(target, plan, options.plan!)
  }
  const originalState = await inputState()
  if (originalState.state.inputs.planContentHash !== validatedPlanContentHash || !plan.acceptanceSources.every(source =>
    originalState.state.files.some(file => file.path === source.path && file.present && file.contentHash === source.contentHash))) {
    problem('stale-check-inputs', 'Approved plan or acceptance sources changed before capture.')
    throw new CommandError('failed', problems)
  }
  const startedAt = new Date().toISOString()
  let prior = null
  if (phase === 'after' && ['bug-fix', 'refactor'].includes(plan.changeKind)) {
    if (options['prior-run']) {
      try { prior = JSON.parse(await readFile(join(await scratchDirectory(target, options['prior-run']), 'checks.json'), 'utf8')) } catch {}
    }
    if (!prior || prior.schemaVersion !== 1 || prior.phase !== 'before' || prior.planDigest !== planDigest || prior.originalState?.state.root !== target.root || prior.status !== 'passed' || prior.finalState?.fingerprint !== prior.originalState?.fingerprint || !prior.completedAt || prior.completedAt > startedAt) {
      problem('missing-prior-evidence', 'The change needs a completed passing before capture for this target and exact plan.')
    } else {
      if (prior.originalState.fingerprint === originalState.fingerprint) problem('unchanged-original-state', 'Before and after inputs are identical. Capture protection before structural edits.')
      const role = plan.changeKind === 'bug-fix' ? 'reproduction' : 'protection'
      for (const check of required(role)) {
        const captured = prior.checks?.find((item: { id: string }) => item.id === check.id)
        if (!captured?.satisfied || !captured.execution) problem('invalid-prior-check', `Prior capture does not establish ${check.id}.`)
      }
    }
  }
  const directory = await createScratch(target)
  const checks: CapturedCheck[] = []
  const controller = new AbortController()
  const cancel = () => controller.abort()
  process.on('SIGINT', cancel)
  process.on('SIGTERM', cancel)
  try {
    for (const check of plan.checks) {
      const active = isActive(check)
      const reason = !active ? 'Check belongs to the after phase.' : problems.length ? 'Prior evidence prerequisite was not met.' : check.skipReason
      const captured: CapturedCheck = { id: check.id, role: check.role, required: check.required, acceptanceCases: check.acceptanceCases,
        command: check.command, active, status: 'unverified', satisfied: false, reason: reason ?? null,
        execution: null, order: checks.length + 1 }
      checks.push(captured)
      if (reason) continue
      try { captured.execution = await runCommand(target, check.command, { signal: controller.signal }) } catch (error) {
        captured.reason = (error as Error).message
        captured.status = 'blocked'
        continue
      }
      const execution = captured.execution
      captured.status = execution.status
      captured.reason = execution.error ?? (execution.cancelled ? 'Check was cancelled.' : execution.timedOut ? 'Check timed out.' : execution.status !== 'passed' ? 'Command did not pass.' : null)
      const reproduced = phase === 'before' && plan.changeKind === 'bug-fix' && check.role === 'reproduction'
      captured.satisfied = reproduced ? execution.status === 'failed' && execution.exitCode !== null && execution.exitCode !== 0 && !execution.signal && !execution.cancelled && !execution.timedOut && execution.toolVersion.status === 'passed' : execution.status === 'passed'
      if (reproduced && !captured.satisfied) captured.reason = 'Reproduction must execute normally and fail against the original state.'
    }
  } finally {
    process.removeListener('SIGINT', cancel)
    process.removeListener('SIGTERM', cancel)
  }
  const finalState = await inputState().catch(() => null)
  const inputsChanged = !finalState || originalState.fingerprint !== finalState.fingerprint
  if (inputsChanged) {
    problem('inputs-changed-during-run', 'inputs changed during run')
    for (const captured of checks.filter(check => check.execution)) {
      captured.status = 'blocked'
      captured.reason = 'inputs changed during run'
      captured.satisfied = false
    }
  }
  const coverage = plan.acceptanceCases.map(acceptance => {
    const evidence = checks.filter(check => check.active && check.acceptanceCases.includes(acceptance.id))
    const successful = (check: CapturedCheck) =>check.satisfied && check.status === 'passed'
    const status = evidence.some(check => check.status === 'failed' && check.execution?.toolVersion.status === 'passed' && !check.execution.cancelled && !check.execution.timedOut) ? 'failed'
      : evidence.some(successful) && evidence.filter(check => check.required).every(successful) ? 'passed' : 'unverified'
    return { id: acceptance.id, sourceId: acceptance.sourceId, pointer: acceptance.pointer, outcome: acceptance.outcome, userJourney: acceptance.userJourney,
      status, checkIds: evidence.map(check => check.id), reason: status === 'unverified' ? 'No completed successful check establishes this case.' : null }
  })
  const unsatisfied = checks.filter(check => check.active && check.required && !check.satisfied)
  let status: Status = problems.length || unsatisfied.length ? 'blocked' : 'passed'
  if (unsatisfied.some(check => check.status === 'failed')) status = 'failed'
  if (phase === 'after' && coverage.some(item => item.userJourney && item.status !== 'passed')) status = coverage.some(item => item.userJourney && item.status === 'failed') ? 'failed' : 'blocked'
  const journeyCoverage = coverage.some(item => item.userJourney && item.status === 'passed') ? 'User journey evidence captured.' : 'No user journey is verified by this result.'
  const data = { schemaVersion: 1, runId: basename(directory), phase, status, planDigest, originalState, finalState, startedAt,
    completedAt: new Date().toISOString(), priorRun: prior?.runId ?? null, executionOrder: [...(prior ? [prior.runId] : []), basename(directory)], checks, coverage, journeyCoverage,
    limitations: ['Capture compares declared inputs only before and after the run; changes restored before completion are not detected. Outside dependencies require separate live probe record and compare evidence.'] }
  const path = join(directory, 'checks.json')
  await writeFile(path, JSON.stringify(data, null, 2) + '\n', { flag: 'wx' })
  return { status, problems, inputs: { repo: target.root, plan: options.plan, phase }, data: { ...data, path } } satisfies CommandReturn
}
