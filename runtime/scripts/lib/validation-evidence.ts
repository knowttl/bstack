import schema from '../../schemas/validation-evidence.schema.json' with { type: 'json' }
import { CommandError } from './result.ts'
import { validateData } from './schema.ts'

type Comparison = { base_sha: string; head_sha: string }

export type ValidationEvidence = Comparison & {
  schema_version: 1
  mode: 'full' | 'selective'
  selected: string[]
  executed: string[]
  skipped: { name: string; reason: string }[]
  full_fallback: boolean
  result: 'passed' | 'failed' | 'blocked'
  reports?: { format: 'ctrf' | 'junit' | 'native'; path: string }[]
}

function invalid(code: string, path: string, message: string): never {
  throw new CommandError('failed', [{ code, path, message, fix: 'Run the required checks for the trusted base and head and record their actual outcomes.' }])
}

export function validateValidationEvidence(input: unknown, expected?: Comparison & { mode: ValidationEvidence['mode']; mandatory: string[] }) {
  validateData(schema, input)
  const record = input as ValidationEvidence
  if (record.full_fallback && record.mode !== 'full') invalid('invalid-fallback', '$/full_fallback', 'Fallback must report full mode.')
  if (expected) {
    const requested = record.full_fallback ? 'selective' : record.mode
    if (requested !== expected.mode) invalid('unexpected-mode', '$/mode', 'Mode and fallback must match the trusted request.')
    for (const field of ['base_sha', 'head_sha'] as const) {
      if (record[field] !== expected[field]) invalid('stale-evidence', `$/${field}`, `Expected ${field} to match the trusted comparison.`)
    }
  }
  const selected = new Set(record.selected)
  const executed = new Set(record.executed)
  const skipped = new Set<string>()
  for (const name of executed) {
    if (!selected.has(name)) invalid('unselected-execution', '$/executed', `Executed check was not selected: ${name}.`)
  }
  for (const [index, { name }] of record.skipped.entries()) {
    if (skipped.has(name) || executed.has(name)) invalid('conflicting-skip', `$/skipped/${index}/name`, `Check already recorded: ${name}.`)
    skipped.add(name)
  }
  for (const name of selected) {
    if (!executed.has(name) && (record.result === 'passed' || !skipped.has(name))) {
      invalid('missing-execution', '$/executed', `Selected check did not run: ${name}. Report a non-passing result and a skip reason.`)
    }
  }
  if (record.result === 'passed') {
    if (record.mode === 'full' && skipped.size) invalid('incomplete-full', '$/skipped', 'A full pass cannot skip checks.')
    for (const name of expected?.mandatory ?? []) {
      if (!executed.has(name)) invalid('missing-mandatory', '$/executed', `Mandatory check did not run: ${name}.`)
    }
  }
  return record
}
