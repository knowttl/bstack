import { existsSync, readFileSync } from 'node:fs'
import { isAbsolute, relative, resolve } from 'node:path'

const SHA_PATTERN = /^(?!0{40}$)[0-9a-f]{40}$/
const SNAKE_KEY_PATTERN = /^[a-z][a-z0-9_]*$/
const VALID_OPERATIONS = new Set(['capabilities', 'plan', 'verify', 'full'])
const VALID_RESULTS = new Set(['passed', 'failed', 'blocked'])

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isStringArray(value) {
  return Array.isArray(value) && value.every(item => typeof item === 'string' && item.trim().length > 0)
}

function isValidSkipEntry(entry) {
  return isPlainObject(entry) &&
    typeof entry.name === 'string' &&
    entry.name.trim().length > 0 &&
    typeof entry.reason === 'string' &&
    entry.reason.trim().length > 0
}

function hasOnlySnakeKeys(value, path, diagnostics) {
  if (Array.isArray(value)) {
    value.forEach((item, index) => hasOnlySnakeKeys(item, `${path}/${index}`, diagnostics))
    return
  }
  if (!isPlainObject(value)) return
  for (const [key, child] of Object.entries(value)) {
    if (!SNAKE_KEY_PATTERN.test(key) && path !== '$/environment/vars') {
      diagnostics.push({
        code: 'malformed-evidence',
        path: `${path}/${key}`,
        message: `Field name must be snake_case: ${key}.`,
        fix: 'Use snake_case keys throughout verification v2 JSON payloads.'
      })
    }
    hasOnlySnakeKeys(child, `${path}/${key}`, diagnostics)
  }
}

function isInside(parent, candidate) {
  const rel = relative(resolve(parent), resolve(candidate))
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

export function parseEvidenceText(rawText) {
  if (typeof rawText !== 'string' || rawText.trim().length === 0) {
    return {
      ok: false,
      diagnostics: [{
        code: 'malformed-evidence',
        path: '$',
        message: 'Evidence payload is empty.',
        fix: 'Emit a complete JSON receipt on stdout or in an external receipt file.'
      }]
    }
  }
  try {
    return { ok: true, value: JSON.parse(rawText) }
  } catch (error) {
    return {
      ok: false,
      diagnostics: [{
        code: 'malformed-evidence',
        path: '$',
        message: `Malformed JSON evidence: ${error instanceof Error ? error.message : String(error)}`,
        fix: 'Write receipts atomically as valid JSON.'
      }]
    }
  }
}

export function validatePlan(payload, context = {}) {
  const diagnostics = []
  if (!isPlainObject(payload)) {
    return {
      ok: false,
      diagnostics: [{
        code: 'malformed-evidence',
        path: '$',
        message: 'Plan output must be a JSON object.',
        fix: 'Return a verification v2 plan object.'
      }]
    }
  }
  hasOnlySnakeKeys(payload, '$', diagnostics)
  if (payload.schema_version !== 2) {
    diagnostics.push({
      code: 'version-mismatch',
      path: '$/schema_version',
      message: `Expected schema_version 2, received ${String(payload.schema_version)}.`,
      fix: 'Emit schema_version: 2 for verification v2 operations.'
    })
  }
  if (payload.operation !== 'plan') {
    diagnostics.push({
      code: 'unexpected-operation',
      path: '$/operation',
      message: `Expected operation "plan", received ${String(payload.operation)}.`,
      fix: 'Set operation to "plan" for prediction commands.'
    })
  }
  if ('result' in payload) {
    diagnostics.push({
      code: 'plan-not-evidence',
      path: '$/result',
      message: 'Plan must predict only and never emit a pass/fail result.',
      fix: 'Remove result from plan output; use verify or full for execution receipts.'
    })
  }
  if (!isPlainObject(payload.prediction) || !isStringArray(payload.prediction.selected)) {
    diagnostics.push({
      code: 'malformed-evidence',
      path: '$/prediction/selected',
      message: 'Plan must declare predicted selected checks.',
      fix: 'Include prediction.selected as a list of check names.'
    })
  }
  if (Array.isArray(context.observedExecutions) && context.observedExecutions.length > 0) {
    diagnostics.push({
      code: 'plan-executed-checks',
      path: '$/operation',
      message: `Plan executed checks: ${context.observedExecutions.join(', ')}.`,
      fix: 'Plan must remain read-only and execute zero checks.'
    })
  }
  if (Array.isArray(context.requiredChecks) && isPlainObject(payload.prediction) && isStringArray(payload.prediction.selected)) {
    for (const required of context.requiredChecks) {
      if (!payload.prediction.selected.includes(required)) {
        diagnostics.push({
          code: 'missing-dependent',
          path: '$/prediction/selected',
          message: `Plan omitted required check: ${required}.`,
          fix: 'Include all mandatory and transitively affected checks in the plan.'
        })
      }
    }
  }
  if (Array.isArray(context.excludedChecks) && isPlainObject(payload.prediction) && isStringArray(payload.prediction.selected)) {
    for (const excluded of context.excludedChecks) {
      if (payload.prediction.selected.includes(excluded)) {
        diagnostics.push({
          code: 'excluded-check-selected',
          path: '$/prediction/selected',
          message: `Plan selected excluded check: ${excluded}.`,
          fix: 'Exclude unaffected checks from prediction.selected when selective pruning applies.'
        })
      }
    }
  }
  if (context.requireFullFallback && payload.prediction?.full_fallback !== true) {
    diagnostics.push({
      code: 'missing-fallback',
      path: '$/prediction/full_fallback',
      message: 'Plan failed to predict full fallback for unmapped or policy change.',
      fix: 'Set full_fallback to true and select the complete suite.'
    })
  }
  return { ok: diagnostics.length === 0, diagnostics }
}

export function validateReceipt(receipt, context = {}) {
  const diagnostics = []
  if (!isPlainObject(receipt)) {
    return {
      ok: false,
      diagnostics: [{
        code: 'malformed-evidence',
        path: '$',
        message: 'Receipt must be a JSON object.',
        fix: 'Emit a valid verification v2 receipt object.'
      }]
    }
  }

  hasOnlySnakeKeys(receipt, '$', diagnostics)

  if (receipt.schema_version !== 2) {
    diagnostics.push({
      code: 'version-mismatch',
      path: '$/schema_version',
      message: `Expected schema_version 2, received ${String(receipt.schema_version)}.`,
      fix: 'Use schema_version 2 for v2 verification receipts; keep v1 evidence on the v1 validator.'
    })
  }

  if (receipt.operation === 'plan') {
    diagnostics.push({
      code: 'plan-not-evidence',
      path: '$/operation',
      message: 'A plan prediction cannot grant a verification pass.',
      fix: 'Execute verify or full and supply the resulting receipt.'
    })
    return { ok: false, diagnostics }
  }

  if (!VALID_OPERATIONS.has(receipt.operation) || !['verify', 'full'].includes(receipt.operation)) {
    diagnostics.push({
      code: 'malformed-evidence',
      path: '$/operation',
      message: `Receipt operation must be "verify" or "full", received ${String(receipt.operation)}.`,
      fix: 'Set operation to "verify" or "full".'
    })
  }

  if (context.expectedOperation && receipt.operation !== context.expectedOperation) {
    diagnostics.push({
      code: 'unexpected-operation',
      path: '$/operation',
      message: `Expected operation ${context.expectedOperation}, received ${String(receipt.operation)}.`,
      fix: 'Invoke the requested verification operation.'
    })
  }

  if (![1, 2, 3].includes(receipt.level)) {
    diagnostics.push({
      code: 'malformed-evidence',
      path: '$/level',
      message: `Level must be 1, 2, or 3; received ${String(receipt.level)}.`,
      fix: 'Declare level 1 (basic), 2 (selective), or 3 (incremental).'
    })
  }

  if (!VALID_RESULTS.has(receipt.result)) {
    diagnostics.push({
      code: 'malformed-evidence',
      path: '$/result',
      message: `Invalid receipt result: ${String(receipt.result)}.`,
      fix: 'Report result as "passed", "failed", or "blocked".'
    })
  }

  const requiredSections = ['inputs', 'policy', 'environment', 'coverage', 'reasons', 'provenance']
  for (const section of requiredSections) {
    if (section === 'reasons') {
      if (!Array.isArray(receipt.reasons)) {
        diagnostics.push({
          code: 'malformed-evidence',
          path: '$/reasons',
          message: 'Receipt must include a reasons array.',
          fix: 'Record structured reasons for selection, fallback, reuse, or failure.'
        })
      }
    } else if (!isPlainObject(receipt[section])) {
      diagnostics.push({
        code: 'malformed-evidence',
        path: `$/${section}`,
        message: `Receipt is missing required object section: ${section}.`,
        fix: `Populate ${section} binding in the verification receipt.`
      })
    }
  }

  if (diagnostics.length > 0 && (!isPlainObject(receipt.inputs) || !isPlainObject(receipt.coverage) || !isPlainObject(receipt.provenance))) {
    return { ok: false, diagnostics }
  }

  const { inputs, policy, environment, coverage, provenance } = receipt

  if (provenance.completed !== true) {
    diagnostics.push({
      code: 'interrupted-evidence',
      path: '$/provenance/completed',
      message: 'Receipt is marked incomplete or interrupted.',
      fix: 'Rerun verification to completion; never reuse or accept interrupted evidence.'
    })
  }

  if (context.receiptPath && context.repoRoot && isInside(context.repoRoot, context.receiptPath)) {
    diagnostics.push({
      code: 'untrusted-evidence',
      path: '$/provenance/receipt_id',
      message: 'Receipt was loaded from inside the untrusted repository working tree.',
      fix: 'Store and read verification receipts outside the repository working tree.'
    })
  }

  if (context.trustedProducers && !context.trustedProducers.includes(provenance.producer)) {
    diagnostics.push({
      code: 'untrusted-evidence',
      path: '$/provenance/producer',
      message: `Untrusted receipt producer: ${String(provenance.producer)}.`,
      fix: 'Accept receipts only from the trusted verification runner.'
    })
  }

  if (typeof inputs.base_sha !== 'string' || !SHA_PATTERN.test(inputs.base_sha)) {
    diagnostics.push({
      code: 'malformed-evidence',
      path: '$/inputs/base_sha',
      message: `Invalid base_sha: ${String(inputs.base_sha)}.`,
      fix: 'Bind a 40-character non-zero lowercase hex commit SHA.'
    })
  }
  if (typeof inputs.head_sha !== 'string' || !SHA_PATTERN.test(inputs.head_sha)) {
    diagnostics.push({
      code: 'malformed-evidence',
      path: '$/inputs/head_sha',
      message: `Invalid head_sha: ${String(inputs.head_sha)}.`,
      fix: 'Bind a 40-character non-zero lowercase hex commit SHA.'
    })
  }

  if (context.expectedBaseSha && inputs.base_sha !== context.expectedBaseSha) {
    diagnostics.push({
      code: 'stale-evidence',
      path: '$/inputs/base_sha',
      message: `Stale base_sha: expected ${context.expectedBaseSha}, got ${String(inputs.base_sha)}.`,
      fix: 'Rerun verification against the current base commit.'
    })
  }
  if (context.expectedHeadSha && inputs.head_sha !== context.expectedHeadSha) {
    diagnostics.push({
      code: 'stale-evidence',
      path: '$/inputs/head_sha',
      message: `Stale head_sha: expected ${context.expectedHeadSha}, got ${String(inputs.head_sha)}.`,
      fix: 'Rerun verification against the current head commit.'
    })
  }
  if (context.requireCleanTree && inputs.working_tree_clean !== true) {
    diagnostics.push({
      code: 'stale-evidence',
      path: '$/inputs/working_tree_clean',
      message: 'Receipt was captured on a dirty working tree.',
      fix: 'Commit or clean working tree changes and rerun verification.'
    })
  }
  if (context.expectedPolicyDigest && policy?.digest !== context.expectedPolicyDigest) {
    diagnostics.push({
      code: 'stale-evidence',
      path: '$/policy/digest',
      message: `Policy digest mismatch: expected ${context.expectedPolicyDigest}, got ${String(policy?.digest)}.`,
      fix: 'Rerun verification under the trusted effective policy.'
    })
  }
  if (context.expectedEnvironmentDigest && environment?.digest !== context.expectedEnvironmentDigest) {
    diagnostics.push({
      code: 'stale-evidence',
      path: '$/environment/digest',
      message: `Environment digest mismatch: expected ${context.expectedEnvironmentDigest}, got ${String(environment?.digest)}.`,
      fix: 'Invalidate cached results when runtime environment changes and rerun fresh.'
    })
  }

  const selectedValid = isStringArray(coverage.selected)
  const executedValid = isStringArray(coverage.executed)
  const reusedValid = isStringArray(coverage.reused)
  const skippedValid = Array.isArray(coverage.skipped) && coverage.skipped.every(isValidSkipEntry)
  const failedValid = isStringArray(coverage.failed)

  if (!selectedValid) {
    diagnostics.push({
      code: 'malformed-evidence',
      path: '$/coverage/selected',
      message: 'coverage.selected must be an array of non-empty check names.',
      fix: 'Record coverage.selected as an array of non-empty strings.'
    })
  }
  if (!executedValid) {
    diagnostics.push({
      code: 'malformed-evidence',
      path: '$/coverage/executed',
      message: 'coverage.executed must be an array of non-empty check names.',
      fix: 'Record coverage.executed as an array of non-empty strings.'
    })
  }
  if (!reusedValid) {
    diagnostics.push({
      code: 'malformed-evidence',
      path: '$/coverage/reused',
      message: 'coverage.reused must be an array of non-empty check names.',
      fix: 'Record coverage.reused as an array of non-empty strings.'
    })
  }
  if (!skippedValid) {
    diagnostics.push({
      code: 'malformed-evidence',
      path: '$/coverage/skipped',
      message: 'coverage.skipped must be an array of objects with non-empty string name and reason.',
      fix: 'Record each skipped check as { name, reason } with non-empty strings.'
    })
  }
  if (!failedValid) {
    diagnostics.push({
      code: 'malformed-evidence',
      path: '$/coverage/failed',
      message: 'coverage.failed must be an array of non-empty check names.',
      fix: 'Record coverage.failed as an array of non-empty strings.'
    })
  }

  const selected = selectedValid ? coverage.selected : []
  const executed = executedValid ? coverage.executed : []
  const reused = reusedValid ? coverage.reused : []
  const skipped = skippedValid ? coverage.skipped : []
  const failed = failedValid ? coverage.failed : []
  const covered = new Set([...executed, ...reused])

  if (selectedValid && selected.length === 0) {
    diagnostics.push({
      code: 'incomplete-evidence',
      path: '$/coverage/selected',
      message: 'Coverage must select at least one check.',
      fix: 'Record all selected checks in coverage.selected.'
    })
  }

  for (const name of executed) {
    if (!selected.includes(name)) {
      diagnostics.push({
        code: 'incomplete-evidence',
        path: '$/coverage/executed',
        message: `Executed check was not selected: ${name}.`,
        fix: 'Ensure coverage.selected includes every executed check.'
      })
    }
  }
  for (const name of reused) {
    if (!selected.includes(name)) {
      diagnostics.push({
        code: 'unsafe-reuse',
        path: '$/coverage/reused',
        message: `Reused check was not selected: ${name}.`,
        fix: 'Only reuse checks that belong to coverage.selected.'
      })
    }
    if (executed.includes(name)) {
      diagnostics.push({
        code: 'malformed-evidence',
        path: '$/coverage/reused',
        message: `Check cannot be both executed and reused: ${name}.`,
        fix: 'Report each check in either executed or reused, never both.'
      })
    }
  }

  if (reused.length > 0) {
    if (receipt.level < 3) {
      diagnostics.push({
        code: 'unsafe-reuse',
        path: '$/coverage/reused',
        message: `Reuse is forbidden at level ${String(receipt.level)}.`,
        fix: 'Execute checks directly when level < 3.'
      })
    }
    if (context.requireFresh || provenance.fresh === true) {
      diagnostics.push({
        code: 'fresh-required',
        path: '$/coverage/reused',
        message: 'Fresh execution was required, but receipt reported reused checks.',
        fix: 'Bypass reuse completely when fresh is true or mandatory.'
      })
    }
    if (typeof provenance.reused_from !== 'string' || provenance.reused_from.trim().length === 0) {
      diagnostics.push({
        code: 'untrusted-evidence',
        path: '$/provenance/reused_from',
        message: 'Reused checks require a verified reused_from receipt reference.',
        fix: 'Bind provenance.reused_from to a verified passing prior receipt.'
      })
    } else if (context.priorReceipts) {
      const prior = context.priorReceipts.get(provenance.reused_from)
      if (!prior) {
        diagnostics.push({
          code: 'untrusted-evidence',
          path: '$/provenance/reused_from',
          message: `Unknown prior receipt referenced by reuse: ${provenance.reused_from}.`,
          fix: 'Reuse only from a verified prior receipt in the trusted cache.'
        })
      } else if (prior.result !== 'passed' || prior.provenance?.completed !== true) {
        diagnostics.push({
          code: 'failed-evidence',
          path: '$/provenance/reused_from',
          message: `Cannot reuse non-passing or incomplete prior receipt ${provenance.reused_from}.`,
          fix: 'Re-execute checks fresh after any failure or interruption.'
        })
      } else if (
        prior.inputs?.base_sha !== inputs.base_sha ||
        prior.inputs?.head_sha !== inputs.head_sha ||
        prior.policy?.digest !== policy?.digest ||
        prior.environment?.digest !== environment?.digest
      ) {
        diagnostics.push({
          code: 'stale-evidence',
          path: '$/provenance/reused_from',
          message: `Prior receipt ${provenance.reused_from} does not match current revision, policy, or environment.`,
          fix: 'Invalidate stale receipts and execute fresh.'
        })
      } else {
        const priorFailed = isStringArray(prior.coverage?.failed) ? new Set(prior.coverage.failed) : null
        const priorExecuted = isStringArray(prior.coverage?.executed) ? prior.coverage.executed : []
        const priorReused = isStringArray(prior.coverage?.reused) ? prior.coverage.reused : []
        if (priorFailed === null || priorFailed.size > 0) {
          diagnostics.push({
            code: 'failed-evidence',
            path: '$/provenance/reused_from',
            message: `Prior receipt ${provenance.reused_from} has malformed or non-empty failed checks and cannot be reused.`,
            fix: 'Reuse only from a verified passing prior receipt with no failed checks.'
          })
        } else {
          const priorCovered = new Set([...priorExecuted, ...priorReused].filter(name => !priorFailed.has(name)))
          for (const name of reused) {
            if (!priorCovered.has(name)) {
              diagnostics.push({
                code: 'unsafe-reuse',
                path: '$/coverage/reused',
                message: `Reused check ${name} was not covered by prior receipt ${provenance.reused_from}.`,
                fix: 'Only reuse checks that were executed or validly reused in the referenced prior receipt.'
              })
            }
          }
        }
      }
    }
  }

  if (context.requireFresh && provenance.fresh !== true) {
    diagnostics.push({
      code: 'fresh-required',
      path: '$/provenance/fresh',
      message: 'Fresh override was requested, but provenance.fresh is not true.',
      fix: 'Record provenance.fresh: true and execute all selected checks without reuse.'
    })
  }

  if (receipt.operation === 'full') {
    if (coverage.mode !== 'full') {
      diagnostics.push({
        code: 'filtered-full',
        path: '$/coverage/mode',
        message: `Full operation reported mode ${String(coverage.mode)}.`,
        fix: 'Run the complete suite without selective filtering for full operations.'
      })
    }
    if (Array.isArray(context.allChecks)) {
      for (const check of context.allChecks) {
        if (!selected.includes(check)) {
          diagnostics.push({
            code: 'incomplete-evidence',
            path: '$/coverage/selected',
            message: `Full operation omitted check ${check}.`,
            fix: 'Select and execute every check in the full suite.'
          })
        }
      }
    }
  }

  if (context.requireFullFallback) {
    if (coverage.full_fallback !== true || coverage.mode !== 'full') {
      diagnostics.push({
        code: 'missing-fallback',
        path: '$/coverage/full_fallback',
        message: 'Expected full fallback for unmapped, protected, or policy change.',
        fix: 'Escalate to full mode and set coverage.full_fallback to true.'
      })
    }
    if (Array.isArray(context.allChecks)) {
      for (const check of context.allChecks) {
        if (!covered.has(check)) {
          diagnostics.push({
            code: 'incomplete-evidence',
            path: '$/coverage/executed',
            message: `Full fallback omitted required check ${check}.`,
            fix: 'Run the complete suite during full fallback.'
          })
        }
      }
    }
  }

  for (const name of selected) {
    if (!covered.has(name)) {
      if (receipt.result === 'passed') {
        diagnostics.push({
          code: 'unsafe-skip',
          path: '$/coverage/skipped',
          message: `Selected check ${name} did not run, yet receipt claimed passed.`,
          fix: 'Never grant a pass when any selected check is unexecuted or skipped.'
        })
      } else {
        const hasSkipReason = skipped.some(entry => isPlainObject(entry) && entry.name === name && typeof entry.reason === 'string' && entry.reason.trim().length > 0)
        if (!hasSkipReason) {
          diagnostics.push({
            code: 'incomplete-evidence',
            path: '$/coverage/executed',
            message: `Selected check ${name} neither executed nor recorded a skip reason.`,
            fix: 'Record execution or a non-passing skip reason for every selected check.'
          })
        }
      }
    }
  }

  if (receipt.result === 'passed') {
    if (skipped.length > 0) {
      diagnostics.push({
        code: 'unsafe-skip',
        path: '$/coverage/skipped',
        message: 'A passing receipt cannot contain skipped checks.',
        fix: 'Report blocked or failed whenever any check is skipped.'
      })
    }
    if (failed.length > 0) {
      diagnostics.push({
        code: 'failed-evidence',
        path: '$/coverage/failed',
        message: `Receipt claimed passed despite failed checks: ${failed.join(', ')}.`,
        fix: 'Report result: "failed" whenever any check fails.'
      })
    }
  }

  for (const mandatory of context.trustedMandatory ?? []) {
    if (!covered.has(mandatory)) {
      diagnostics.push({
        code: 'missing-mandatory',
        path: '$/coverage/executed',
        message: `Trusted mandatory check was not covered: ${mandatory}.`,
        fix: 'Always include all trusted mandatory checks.'
      })
    }
  }

  for (const required of context.requiredChecks ?? []) {
    if (!covered.has(required)) {
      diagnostics.push({
        code: 'missing-dependent',
        path: '$/coverage/executed',
        message: `Required affected check was not covered: ${required}.`,
        fix: 'Include all transitively affected checks or fall back to full.'
      })
    }
  }

  if (Array.isArray(context.observedExecutions)) {
    const observedSet = new Set(context.observedExecutions)
    for (const name of executed) {
      if (!observedSet.has(name)) {
        diagnostics.push({
          code: 'unobserved-execution',
          path: '$/coverage/executed',
          message: `Receipt claimed execution of ${name}, but independent runner observed none.`,
          fix: 'Report only checks that actually executed in coverage.executed.'
        })
      }
    }
  }

  if (context.freshFullResult && receipt.result === 'passed' && context.freshFullResult !== 'passed') {
    diagnostics.push({
      code: 'fresh-full-mismatch',
      path: '$/result',
      message: `Receipt claimed passed, but fresh full execution on the identical revision returned ${context.freshFullResult}.`,
      fix: 'Selective or incremental verification must never pass when fresh full fails.'
    })
  } else if (context.freshFullResult === 'passed' && receipt.result === 'failed') {
    diagnostics.push({
      code: 'fresh-full-mismatch',
      path: '$/result',
      message: 'Receipt claimed failed, but fresh full execution on the identical revision returned passed.',
      fix: 'Investigate flaky or misconfigured selective verification so failing receipts agree with fresh full execution.'
    })
  }

  return { ok: diagnostics.length === 0, diagnostics }
}

export function checkLandedSchemaStatus(repoRoot) {
  const schemaPath = resolve(repoRoot, 'skills', 'verification', 'schemas', 'verification-v2.schema.json')
  if (!existsSync(schemaPath)) {
    return { landed: false, path: schemaPath, schema_version: null }
  }
  const parsed = JSON.parse(readFileSync(schemaPath, 'utf8'))
  return {
    landed: true,
    path: schemaPath,
    title: parsed.title ?? null,
    schema_version: parsed.properties?.schema_version?.const ?? null
  }
}
