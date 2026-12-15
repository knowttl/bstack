import { readFile, realpath } from 'node:fs/promises'
import { isDeepStrictEqual } from 'node:util'
import { readGit } from './discovery.ts'
import { inspectJSON } from './json.ts'
import { covers, kitDirectory } from './kit.ts'
import type { KitPlan } from './kit.ts'
import { isInside } from './paths.ts'
import { CommandError } from './result.ts'
import { validateData } from './schema.ts'
import { checkValidationCommands } from './validation-command.ts'
import { validateValidationEvidence } from './validation-evidence.ts'

const kinds = ['full', 'source', 'unknown', 'unresolved', 'protected', 'fault'] as const
type Run = {
  kind: typeof kinds[number]; path?: string; affected?: string[]; command: string; trace: string[]; filtered: boolean
  executed: string[]; exit: number; failed?: string; evidence: unknown
}
type Observations = {
  base_sha: string; head_sha: string; validation: NonNullable<KitPlan['validation']>
  suite: string[]; core: string[]; sources: string[]; runs: Run[]
}

const name = { type: 'string', pattern: '\\S' }
const names = { type: 'array', items: name, uniqueItems: true, minItems: 1 }
const schema = {
  type: 'object', additionalProperties: false,
  required: ['base_sha', 'head_sha', 'validation', 'suite', 'core', 'sources', 'runs'],
  properties: {
    base_sha: name, head_sha: name, validation: { type: 'object' }, suite: names, core: names, sources: names,
    runs: { type: 'array', items: {
      type: 'object', additionalProperties: false, required: ['kind', 'command', 'trace', 'filtered', 'executed', 'exit', 'evidence'],
      properties: {
        kind: { enum: [...kinds] }, path: name, affected: names, command: name, filtered: { type: 'boolean' }, trace: { type: 'array', items: name },
        executed: { ...names, minItems: 0 }, exit: { type: 'integer' }, failed: name, evidence: { type: 'object' }
      }
    } }
  }
}

function fail(code: string, path: string, message: string, fix: string): never {
  throw new CommandError('failed', [{ code, path, message, fix }])
}

async function observations(root: string, input: string) {
  const file = await realpath(input).catch(() => null)
  if (!file || isInside(root, file)) fail('validation-required', input, 'Expected trusted observations outside the repository.', 'Pass an independent runner capture with --input.')
  let data
  try { data = inspectJSON(await readFile(file, 'utf8')).value } catch (error) {
    if (error instanceof CommandError) throw error
    fail('invalid-input', input, 'Cannot read validation observations.', 'Supply a readable JSON capture from the trusted runner.')
  }
  validateData(schema, data)
  return data as Observations
}

function checkRun(run: Run, trusted: Observations, mandatory: string[], affected: string[]) {
  const { validation, suite, base_sha, head_sha } = trusted
  const path = run.path ?? run.kind
  const selective = run.kind !== 'full' && validation.selective
  const protectedSource = run.path && covers(validation.protectedPaths ?? [], run.path)
  const fallback = Boolean(selective && (protectedSource || ['unknown', 'unresolved', 'protected'].includes(run.kind)))
  const full = !selective || fallback
  const command = selective || validation.full
  if (run.command !== command || [126, 127].includes(run.exit)) {
    fail('validation-command', path, `Expected a runnable ${command}, observed ${run.command} (exit ${run.exit}).`, 'Restore the trusted entry point and rerun the probe.')
  }
  const record = validateValidationEvidence(run.evidence, { base_sha, head_sha, mode: selective ? 'selective' : 'full', mandatory })
  if (record.full_fallback !== fallback || (fallback && !run.trace.includes(validation.full))) {
    fail('validation-fallback', path, `Unexpected fallback for ${run.kind}.`, 'Run and trace the trusted full command for unknown files, unresolved bases and protected changes.')
  }
  const fullTrace = fallback ? run.trace.slice(run.trace.indexOf(validation.full) + 1) : run.trace
  if (full && (run.filtered || validation.selective && fullTrace.some(entry => entry === validation.selective || entry.startsWith(validation.selective + ' ')))) {
    fail('filtered-full', path, 'The full suite invoked selective filtering.', 'Remove selector calls from the full command and run the complete suite directly.')
  }
  if (run.kind === 'fault') {
    if (run.exit <= 0 || record.result !== 'failed' || !run.failed || !affected.includes(run.failed) || !run.executed.includes(run.failed)) {
      fail('seeded-fault-missed', path, 'No affected check caught the seeded defect.', 'Seed the defect in a covered file and capture the failing check after a passing control.')
    }
  } else if (run.exit !== 0 || run.failed || record.result !== 'passed') {
    fail('validation-failed', path, `The clean ${run.kind} probe did not pass.`, 'Repair the failing checks and repeat the clean control.')
  }
  for (const id of new Set([...record.selected, ...run.executed])) {
    if (!record.executed.includes(id) || !run.executed.includes(id)) {
      fail('missing-execution', path, `Execution of ${id} does not match the selected checks and runner observations.`, 'Run every selected check and record the actual execution.')
    }
    if (!suite.includes(id)) fail('incomplete-suite', path, `Check ${id} is outside the trusted full suite.`, 'Include every validation check in the independent suite inventory.')
  }
  for (const id of full ? suite : [...mandatory, ...affected]) {
    if (run.executed.includes(id)) continue
    const code = mandatory.includes(id) ? 'missing-mandatory' : full ? 'incomplete-suite' : 'missing-dependent'
    fail(code, path, `${run.kind} omitted required check ${id}.`, 'Run all core and transitively affected tests, or run the complete trusted suite.')
  }
}

export async function checkValidation(root: string, plan: KitPlan, files: string[], input?: string) {
  const policy = plan.validation
  if (!policy && !input) return
  const trusted = input && await observations(root, input)
  if (!policy || (trusted && !isDeepStrictEqual(trusted.validation, policy))) {
    fail('validation-policy', kitDirectory(plan.app), 'The kit changed or removed the trusted validation policy.', 'Restore the approved base policy and run trusted full validation before approving any change.')
  }
  await checkValidationCommands(root, policy)
  if (!trusted) fail('validation-required', kitDirectory(plan.app), 'Native validation has no independent observations.', 'Supply trusted validation probes from outside the repository with --input.')
  const head = readGit(root, ['rev-parse', '--verify', 'HEAD'])
  if (head.status !== 0 || head.stdout.trim() !== trusted.head_sha) {
    fail('stale-evidence', 'head_sha', 'The observed head differs from the checkout.', 'Capture validation for the current checkout.')
  }
  const mandatory = [...new Set([...trusted.core, ...(policy.mandatory ?? [])])]
  const sources = files.filter(path => covers(trusted.sources, path))
  const required = policy.selective ? kinds : ['full', 'fault']
  for (const kind of required) {
    if (kind !== 'source' && !trusted.runs.some(run => run.kind === kind)) {
      fail('validation-required', kind, `Missing ${kind} probe.`, `Capture the ${kind} case with the trusted runner.`)
    }
  }
  const dependencies = new Map<string, string[]>()
  for (const run of trusted.runs) {
    if (!required.includes(run.kind)) fail('unexpected-mode', run.kind, 'Unexpected selective probe for a full-only kit.', 'Use the approved full command.')
    if (run.kind !== 'source') continue
    if (!run.path || !sources.includes(run.path) || dependencies.has(run.path) || !run.affected?.length) {
      fail('uncovered-source', run.path ?? 'source', 'Expected one independent affected set per source.', 'Resolve the native dependency closure or require full validation.')
    }
    dependencies.set(run.path, run.affected)
  }
  for (const path of sources) {
    if (policy.selective && !dependencies.has(path)) {
      fail('uncovered-source', path, `No affected tests established for ${path}.`, 'Require full validation until the native selector covers this source.')
    }
  }
  for (const run of trusted.runs) {
    if (run.kind === 'fault' && (!run.path || !sources.includes(run.path))) {
      fail('seeded-fault-invalid', run.path ?? 'fault', 'The seeded defect has no covered source.', 'Seed a file in the trusted source inventory.')
    }
    checkRun(run, trusted, mandatory, dependencies.get(run.path ?? '') ?? trusted.suite)
  }
  const status = readGit(root, ['status', '--porcelain', '--untracked-files=all'])
  if (status.status !== 0 || status.stdout) {
    fail('stale-evidence', 'head_sha', 'Working files differ from the observed revision or cannot be verified.', 'Check a clean checkout of the captured head.')
  }
  return { sources: sources.length, probes: trusted.runs.length, head_sha: trusted.head_sha }
}
