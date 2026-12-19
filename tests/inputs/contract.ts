import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from '../../runtime/scripts/lib/args.ts'
import { CommandError, emitResult } from '../../runtime/scripts/lib/result.ts'
import type { Problem } from '../../runtime/scripts/lib/result.ts'
import { resolveTarget } from '../../runtime/scripts/lib/repo.ts'
import { resolvePath } from '../../runtime/scripts/lib/paths.ts'
import { createScratch } from '../../runtime/scripts/lib/scratch.ts'
import { validateValidationEvidence } from '../../runtime/scripts/lib/validation-evidence.ts'
import { validateVerificationV2 } from '../../runtime/scripts/lib/verification-v2.ts'

const argv = process.argv.slice(2)
let inputs = {}
async function run() {
  const options = parseArgs(argv, ['input', 'mode'])
  if (!options.input || !options.mode || !['repo', 'draft', 'validation-evidence', 'verification-v2'].includes(options.mode)) {
    throw new CommandError('usage-error', [{ code: 'missing-input', message: 'Select --input and --mode repo|draft|validation-evidence|verification-v2.', fix: 'Supply the test command inputs.' }])
  }
  let input
  try {
    input = JSON.parse(await readFile(options.input, 'utf8'))
  } catch {
    throw new CommandError('failed', [{ code: 'invalid-input', message: 'Input must be readable JSON.', fix: 'Supply a readable JSON input file.' }])
  }
  if (options.mode === 'validation-evidence') {
    const data = validateValidationEvidence(input.evidence, input.expected)
    return emitResult({ command: 'contract-test', status: 'passed', data }, options.json)
  }
  if (options.mode === 'verification-v2') {
    const data = validateVerificationV2(input.payload, input.expected)
    return emitResult({ command: 'contract-test', status: 'passed', data }, options.json)
  }
  const problems: Problem[] = []
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    problems.push({ code: 'invalid-input', message: 'Input must be an object.', fix: 'Supply an input object.' })
  } else {
    for (const field of Object.keys(input)) {
      if (!['schemaVersion', 'paths', 'scratch'].includes(field)) problems.push({ code: 'unknown-field', message: `Unknown input field: ${field}`, fix: 'Remove the unknown field.' })
    }
    if (input.schemaVersion !== 1 || !Array.isArray(input.paths) || input.paths.some((path: string) => typeof path !== 'string') || typeof input.scratch !== 'boolean') {
      problems.push({ code: 'invalid-input', message: 'Expected schemaVersion 1, string paths and boolean scratch.', fix: 'Use the documented input shape.' })
    }
  }
  if (problems.length) throw new CommandError('failed', problems)
  const target = await resolveTarget(options, { draftOnly: options.mode === 'draft' })
  inputs = { target, file: options.input }
  const paths = []
  for (const path of input.paths) {
    try {
      paths.push(await resolvePath(target.root, path))
    } catch (error) {
      if (!(error instanceof CommandError)) throw error
      problems.push(...error.problems)
    }
  }
  if (problems.length) throw new CommandError('usage-error', problems)
  let scratch = null
  if (input.scratch) {
    scratch = await createScratch(target)
    await writeFile(join(scratch, 'draft.txt'), 'draft\n')
  }
  emitResult({ command: 'contract-test', status: 'passed', data: { paths, scratch }, inputs }, options.json)
}

try {
  await run()
} catch (error) {
  emitResult({ command: 'contract-test', status: error instanceof CommandError ? error.status : 'blocked',
    problems: error instanceof CommandError ? error.problems : [{ code: 'io-unavailable', message: (error as Error).message, fix: 'Restore filesystem access and retry.' }], inputs }, argv.includes('--json'))
}
