import schema from '../../schemas/verification-v2.schema.json' with { type: 'json' }
import { canonicalJSON } from './fingerprint.ts'
import { CommandError } from './result.ts'
import type { Problem } from './result.ts'

export type VerificationV2Operation = 'capabilities' | 'plan' | 'verify' | 'full'
export type VerificationV2MessageType = 'request' | 'response'
export type VerificationV2Level = 1 | 2 | 3
export type VerificationV2LevelName = 'basic' | 'selective' | 'incremental'
export type VerificationV2CoverageMode = 'full' | 'selective' | 'incremental'

export type VerificationV2ReasonEntry = {
  code: string
  message: string
  scope?: string
}

export type VerificationV2Revision = {
  base_sha: string
  head_sha: string
  integrated_tree_sha: string
}

export type VerificationV2PolicyRequest = {
  policy_source: 'trusted_base' | 'candidate_override'
  policy_fingerprint: string
  mandatory_checks: string[]
  protected_paths?: string[]
}

export type VerificationV2PolicyReceipt = {
  policy_source: 'trusted_base' | 'candidate_override'
  policy_fingerprint: string
  policy_changed: boolean
  requires_broader_verification: boolean
  mandatory_checks: string[]
  protected_paths?: string[]
}

export type VerificationV2Environment = {
  os: string
  arch: string
  environment_fingerprint: string
}

export type VerificationV2Toolchain = {
  runtime: string
  runner: string
  toolchain_fingerprint: string
}

export type VerificationV2Fingerprints = {
  inputs_fingerprint: string
  policy_fingerprint: string
  environment_fingerprint: string
  toolchain_fingerprint: string
  receipt_fingerprint: string
}

export type VerificationV2Trust = {
  status: 'trusted' | 'untrusted' | 'uncertain'
  authority: 'coordinator' | 'project_runner' | 'reused_receipt'
  policy_verified: boolean
  reasons?: VerificationV2ReasonEntry[]
}

export type VerificationV2OmittedCheck = {
  check: string
  reason: string
}

export type VerificationV2ExecutedCheck = {
  check: string
  result: 'passed' | 'failed' | 'blocked'
  duration_ms: number
  tests_executed?: number
  reason?: string
}

export type VerificationV2ReuseProvenance = {
  receipt_fingerprint: string
  base_sha: string
  head_sha: string
  integrated_tree_sha: string
  inputs_fingerprint: string
  policy_fingerprint: string
  environment_fingerprint: string
  toolchain_fingerprint: string
  recorded_at: string
}

export type VerificationV2ReusedCheck = {
  check: string
  reason: string
  provenance: VerificationV2ReuseProvenance
}

export type VerificationV2ReportRef = {
  format: 'ctrf' | 'junit' | 'native'
  path: string
}

export type VerificationV2Coverage = {
  mode: VerificationV2CoverageMode
  full_fallback: boolean
  selected: string[]
  executed: VerificationV2ExecutedCheck[]
  reused: VerificationV2ReusedCheck[]
  omitted: VerificationV2OmittedCheck[]
  failed: string[]
}

export type CapabilitiesRequest = {
  schema_version: 2
  message_type: 'request'
  operation: 'capabilities'
  workload?: string
}

export type CapabilitiesResponse = {
  schema_version: 2
  message_type: 'response'
  operation: 'capabilities'
  result: 'ok' | 'blocked' | 'unsupported'
  level: VerificationV2Level
  level_name: VerificationV2LevelName
  supported_operations: VerificationV2Operation[]
  supports_fresh: boolean
  supports_reuse: boolean
  workloads: string[]
  policy_fingerprint: string
  environment: VerificationV2Environment
  toolchain: VerificationV2Toolchain
  duration_ms: number
  reasons: VerificationV2ReasonEntry[]
  limitations?: string[]
}

export type PlanRequest = {
  schema_version: 2
  message_type: 'request'
  operation: 'plan'
  workload: string
  revision: VerificationV2Revision
  policy: VerificationV2PolicyRequest
  changed_paths?: string[]
}

export type PlanResponse = {
  schema_version: 2
  message_type: 'response'
  operation: 'plan'
  result: 'planned' | 'blocked' | 'unsupported'
  level: VerificationV2Level
  workload: string
  revision: VerificationV2Revision
  policy: VerificationV2PolicyReceipt
  environment: VerificationV2Environment
  toolchain: VerificationV2Toolchain
  selection: {
    mode: VerificationV2CoverageMode
    full_fallback: boolean
    selected: string[]
    predicted_reuse: string[]
    omitted: VerificationV2OmittedCheck[]
  }
  duration_ms: number
  reasons: VerificationV2ReasonEntry[]
}

export type VerifyRequest = {
  schema_version: 2
  message_type: 'request'
  operation: 'verify'
  fresh?: boolean
  workload: string
  revision: VerificationV2Revision
  policy: VerificationV2PolicyRequest
  changed_paths?: string[]
}

export type VerifyResponse = {
  schema_version: 2
  message_type: 'response'
  operation: 'verify'
  fresh: boolean
  level: VerificationV2Level
  workload: string
  revision: VerificationV2Revision
  policy: VerificationV2PolicyReceipt
  environment: VerificationV2Environment
  toolchain: VerificationV2Toolchain
  fingerprints: VerificationV2Fingerprints
  trust: VerificationV2Trust
  coverage: VerificationV2Coverage
  duration_ms: number
  result: 'passed' | 'failed' | 'blocked' | 'unsupported'
  reasons: VerificationV2ReasonEntry[]
  reports?: VerificationV2ReportRef[]
}

export type FullRequest = {
  schema_version: 2
  message_type: 'request'
  operation: 'full'
  fresh?: boolean
  workload: string
  revision: VerificationV2Revision
  policy: VerificationV2PolicyRequest
}

export type FullResponse = {
  schema_version: 2
  message_type: 'response'
  operation: 'full'
  fresh: boolean
  level: VerificationV2Level
  workload: string
  revision: VerificationV2Revision
  policy: VerificationV2PolicyReceipt
  environment: VerificationV2Environment
  toolchain: VerificationV2Toolchain
  fingerprints: VerificationV2Fingerprints
  trust: VerificationV2Trust
  coverage: VerificationV2Coverage
  duration_ms: number
  result: 'passed' | 'failed' | 'blocked' | 'unsupported'
  reasons: VerificationV2ReasonEntry[]
  reports?: VerificationV2ReportRef[]
}

export type VerificationV2Message =
  | CapabilitiesRequest
  | CapabilitiesResponse
  | PlanRequest
  | PlanResponse
  | VerifyRequest
  | VerifyResponse
  | FullRequest
  | FullResponse

export type VerificationV2Expected = {
  operation?: VerificationV2Operation
  message_type?: VerificationV2MessageType
  workload?: string
  fresh?: boolean
  base_sha?: string
  head_sha?: string
  integrated_tree_sha?: string
  policy_fingerprint?: string
  environment_fingerprint?: string
  toolchain_fingerprint?: string
  mandatory_checks?: string[]
}

type SchemaNode = {
  $ref?: string
  type?: string | string[]
  const?: unknown
  enum?: unknown[]
  properties?: Record<string, SchemaNode>
  required?: string[]
  additionalProperties?: boolean | SchemaNode
  items?: SchemaNode
  minItems?: number
  minLength?: number
  minimum?: number
  pattern?: string
  uniqueItems?: boolean
}

const OPERATIONS: VerificationV2Operation[] = ['capabilities', 'plan', 'verify', 'full']
const MESSAGE_TYPES: VerificationV2MessageType[] = ['request', 'response']
const LEVEL_NAMES: Record<VerificationV2Level, VerificationV2LevelName> = {
  1: 'basic',
  2: 'selective',
  3: 'incremental'
}
const DEFS = schema.$defs as Record<string, SchemaNode>
const SCHEMA_FIX = 'Supply a payload matching verification-v2.schema.json and its consistency rules.'

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function matchesType(value: unknown, type: string): boolean {
  if (type === 'object') return isObject(value)
  if (type === 'array') return Array.isArray(value)
  if (type === 'null') return value === null
  if (type === 'integer') return Number.isInteger(value)
  return typeof value === type && (type !== 'number' || Number.isFinite(value))
}

function resolveRef(node: SchemaNode): SchemaNode {
  if (!node.$ref) return node
  const prefix = '#/$defs/'
  if (!node.$ref.startsWith(prefix)) {
    throw new CommandError('failed', [{ code: 'invalid-schema', path: '$', message: `Unsupported ref: ${node.$ref}`, fix: SCHEMA_FIX }])
  }
  const target = DEFS[node.$ref.slice(prefix.length)]
  if (!target) {
    throw new CommandError('failed', [{ code: 'invalid-schema', path: '$', message: `Missing schema definition: ${node.$ref}`, fix: SCHEMA_FIX }])
  }
  return target
}

function validateBranch(rootNode: SchemaNode, input: unknown, problems: Problem[]) {
  function visit(rawNode: SchemaNode, value: unknown, path: string) {
    const node = resolveRef(rawNode)
    const add = (code: string, message: string, at = path) => problems.push({ code, message, path: at, fix: SCHEMA_FIX })
    if (node.type && !(Array.isArray(node.type) ? node.type : [node.type]).some(type => matchesType(value, type))) {
      add('invalid-type', `Expected ${JSON.stringify(node.type)}.`)
      return
    }
    if (Object.hasOwn(node, 'const') && canonicalJSON(value) !== canonicalJSON(node.const)) {
      add('invalid-const', `Expected constant ${JSON.stringify(node.const)}.`)
    }
    if (node.enum && !node.enum.some(item => canonicalJSON(item) === canonicalJSON(value))) {
      add('invalid-enum', 'Value is not in the allowed enum.')
    }
    if (typeof value === 'string') {
      if (node.minLength !== undefined && [...value].length < node.minLength) {
        add('min-length', `Expected at least ${node.minLength} characters.`)
      }
      if (node.pattern !== undefined && !new RegExp(node.pattern, 'u').test(value)) {
        add('invalid-pattern', `Value must match ${node.pattern}.`)
      }
    }
    if (typeof value === 'number') {
      if (node.minimum !== undefined && value < node.minimum) {
        add('invalid-minimum', `Expected value >= ${node.minimum}.`)
      }
    }
    if (Array.isArray(value)) {
      if (node.uniqueItems && new Set(value.map(canonicalJSON)).size !== value.length) {
        add('duplicate-item', 'Array items must be unique.')
      }
      if (node.minItems !== undefined && value.length < node.minItems) {
        add('min-items', `Expected at least ${node.minItems} items.`)
      }
      if (node.items) {
        value.forEach((item, index) => visit(node.items!, item, `${path}/${index}`))
      }
    }
    if (isObject(value)) {
      for (const key of node.required ?? []) {
        if (!Object.hasOwn(value, key)) add('missing-field', `Missing required field: ${key}`, `${path}/${key}`)
      }
      for (const [key, item] of Object.entries(value)) {
        if (Object.hasOwn(node.properties ?? {}, key)) {
          visit(node.properties![key], item, `${path}/${key}`)
        } else if (node.additionalProperties === false) {
          add('unknown-field', `Unknown input field: ${key}`, `${path}/${key}`)
        } else if (isObject(node.additionalProperties)) {
          visit(node.additionalProperties, item, `${path}/${key}`)
        }
      }
    }
  }
  visit(rootNode, input, '$')
}

function validateCapabilitiesResponse(record: CapabilitiesResponse, problems: Problem[]) {
  const add = (code: string, path: string, message: string) => problems.push({ code, path, message, fix: SCHEMA_FIX })
  if (LEVEL_NAMES[record.level] !== record.level_name) {
    add('level-mismatch', '$/level_name', `Level ${record.level} must use level_name ${LEVEL_NAMES[record.level]}.`)
  }
  if (record.level < 3 && record.supports_reuse !== false) {
    add('unsupported-reuse-capability', '$/supports_reuse', 'Levels below 3 must report supports_reuse as false.')
  }
  const requiredOps: VerificationV2Operation[] = record.level === 1
    ? ['capabilities', 'full']
    : ['capabilities', 'plan', 'verify', 'full']
  for (const op of requiredOps) {
    if (!record.supported_operations.includes(op)) {
      add('missing-operation-capability', '$/supported_operations', `Level ${record.level} must include operation ${op}.`)
    }
  }
  if (record.result !== 'ok' && record.reasons.length === 0) {
    add('missing-reason', '$/reasons', 'Non-ok capabilities response must include at least one reason.')
  }
}

function validatePlanResponse(record: PlanResponse, problems: Problem[]) {
  const add = (code: string, path: string, message: string) => problems.push({ code, path, message, fix: SCHEMA_FIX })
  const selectedSet = new Set(record.selection.selected)
  const mandatorySet = new Set(record.policy.mandatory_checks)
  if (record.level === 1 && record.selection.mode !== 'full') {
    add('invalid-level-mode', '$/selection/mode', 'Level 1 plan must use full mode.')
  }
  if (record.level === 2 && record.selection.mode === 'incremental') {
    add('invalid-level-mode', '$/selection/mode', 'Level 2 plan cannot use incremental mode.')
  }
  if (record.level < 3 && record.selection.predicted_reuse.length > 0) {
    add('unsupported-reuse', '$/selection/predicted_reuse', 'Levels below 3 cannot predict reused checks.')
  }
  if (record.result === 'planned' && record.selection.mode === 'full' && record.selection.omitted.length > 0) {
    add('incomplete-full', '$/selection/omitted', 'Full plan cannot omit checks.')
  }
  for (const [index, check] of record.selection.predicted_reuse.entries()) {
    if (!selectedSet.has(check)) {
      add('unselected-reuse', `$/selection/predicted_reuse/${index}`, `Predicted reuse check was not selected: ${check}.`)
    }
  }
  const omittedSet = new Set<string>()
  for (const [index, entry] of record.selection.omitted.entries()) {
    if (omittedSet.has(entry.check) || selectedSet.has(entry.check)) {
      add('conflicting-omission', `$/selection/omitted/${index}/check`, `Omitted check duplicates another entry or selected check: ${entry.check}.`)
    }
    omittedSet.add(entry.check)
    if (mandatorySet.has(entry.check)) {
      add('omitted-mandatory', `$/selection/omitted/${index}/check`, `Mandatory check cannot be omitted: ${entry.check}.`)
    }
  }
  if (record.result === 'planned') {
    for (const check of mandatorySet) {
      if (!selectedSet.has(check)) {
        add('missing-mandatory', '$/selection/selected', `Mandatory check must be selected in a planned response: ${check}.`)
      }
    }
  }
  if (record.policy.policy_changed || record.policy.requires_broader_verification) {
    if (record.selection.full_fallback !== true || record.selection.mode !== 'full' || record.selection.predicted_reuse.length > 0) {
      add('policy-change-requires-full', '$/selection', 'Policy changes and broader verification require full fallback with no predicted reuse.')
    }
  }
  if (record.selection.full_fallback) {
    if (record.selection.mode !== 'full') {
      add('invalid-fallback', '$/selection/full_fallback', 'Fallback plan must report full mode.')
    }
    if (record.reasons.length === 0) {
      add('invalid-fallback', '$/reasons', 'Fallback plan must include at least one reason.')
    }
  }
  if (record.result !== 'planned' && record.reasons.length === 0) {
    add('missing-reason', '$/reasons', 'Non-planned plan response must include at least one reason.')
  }
}

function validateReceiptResponse(record: VerifyResponse | FullResponse, problems: Problem[]) {
  const add = (code: string, path: string, message: string) => problems.push({ code, path, message, fix: SCHEMA_FIX })
  if (record.fingerprints.policy_fingerprint !== record.policy.policy_fingerprint) {
    add('fingerprint-mismatch', '$/fingerprints/policy_fingerprint', 'Policy fingerprint must match policy.policy_fingerprint.')
  }
  if (record.fingerprints.environment_fingerprint !== record.environment.environment_fingerprint) {
    add('fingerprint-mismatch', '$/fingerprints/environment_fingerprint', 'Environment fingerprint must match environment.environment_fingerprint.')
  }
  if (record.fingerprints.toolchain_fingerprint !== record.toolchain.toolchain_fingerprint) {
    add('fingerprint-mismatch', '$/fingerprints/toolchain_fingerprint', 'Toolchain fingerprint must match toolchain.toolchain_fingerprint.')
  }
  if ((record.trust.status !== 'trusted' || record.trust.policy_verified !== true) && record.result === 'passed') {
    add('untrusted-pass', '$/result', 'Untrusted or unverified receipt cannot report passed.')
  }
  if ((record.result === 'blocked' || record.result === 'unsupported') && record.reasons.length === 0) {
    add('missing-reason', '$/reasons', 'Blocked or unsupported receipt must include at least one reason.')
  }
  if (record.operation === 'full') {
    if (record.coverage.mode !== 'full') {
      add('invalid-full-mode', '$/coverage/mode', 'Full operation must report full coverage mode.')
    }
    if (record.coverage.full_fallback !== false) {
      add('invalid-full-mode', '$/coverage/full_fallback', 'Full operation must report full_fallback as false.')
    }
  } else if (record.coverage.full_fallback) {
    if (record.coverage.mode !== 'full') {
      add('invalid-fallback', '$/coverage/full_fallback', 'Fallback verify receipt must report full coverage mode.')
    }
    if (record.reasons.length === 0) {
      add('invalid-fallback', '$/reasons', 'Fallback verify receipt must include at least one reason.')
    }
  }
  if (record.level === 1 && record.coverage.mode !== 'full') {
    add('invalid-level-mode', '$/coverage/mode', 'Level 1 receipt must run in full mode.')
  }
  if (record.level === 2 && record.coverage.mode === 'incremental') {
    add('invalid-level-mode', '$/coverage/mode', 'Level 2 receipt cannot run in incremental mode.')
  }
  if (record.level < 3 && record.coverage.reused.length > 0) {
    add('unsupported-reuse', '$/coverage/reused', 'Levels below 3 cannot reuse checks.')
  }
  if (record.result === 'passed' && record.coverage.mode === 'full' && record.coverage.omitted.length > 0) {
    add('incomplete-full', '$/coverage/omitted', 'Full pass cannot omit checks.')
  }
  if (record.fresh && record.coverage.reused.length > 0) {
    add('fresh-reuse-violation', '$/coverage/reused', 'Fresh verification cannot reuse checks.')
  }
  if (record.policy.policy_changed || record.policy.requires_broader_verification) {
    const missingFallback = record.operation === 'verify' && record.coverage.full_fallback !== true
    if (record.coverage.mode !== 'full' || record.coverage.reused.length > 0 || missingFallback) {
      add('policy-change-requires-full', '$/coverage', 'Policy changes and broader verification require full coverage with no reuse.')
    }
  }

  const selectedSet = new Set(record.coverage.selected)
  const executedMap = new Map<string, VerificationV2ExecutedCheck>()
  for (const [index, item] of record.coverage.executed.entries()) {
    if (executedMap.has(item.check)) {
      add('duplicate-check', `$/coverage/executed/${index}/check`, `Duplicate executed check: ${item.check}.`)
    } else {
      executedMap.set(item.check, item)
    }
    if (!selectedSet.has(item.check)) {
      add('unselected-execution', `$/coverage/executed/${index}/check`, `Executed check was not selected: ${item.check}.`)
    }
  }

  const reusedSet = new Set<string>()
  for (const [index, item] of record.coverage.reused.entries()) {
    if (reusedSet.has(item.check)) {
      add('duplicate-check', `$/coverage/reused/${index}/check`, `Duplicate reused check: ${item.check}.`)
    } else {
      reusedSet.add(item.check)
    }
    if (!selectedSet.has(item.check)) {
      add('unselected-reuse', `$/coverage/reused/${index}/check`, `Reused check was not selected: ${item.check}.`)
    }
    if (executedMap.has(item.check)) {
      add('conflicting-coverage', `$/coverage/reused/${index}/check`, `Check cannot be both executed and reused: ${item.check}.`)
    }
    for (const field of ['inputs_fingerprint', 'policy_fingerprint', 'environment_fingerprint', 'toolchain_fingerprint'] as const) {
      if (item.provenance[field] !== record.fingerprints[field]) {
        add('stale-reuse-provenance', `$/coverage/reused/${index}/provenance/${field}`, `Reused check ${item.check} provenance ${field} does not match receipt fingerprints.`)
      }
    }
  }

  const omittedSet = new Set<string>()
  for (const [index, item] of record.coverage.omitted.entries()) {
    if (omittedSet.has(item.check)) {
      add('duplicate-check', `$/coverage/omitted/${index}/check`, `Duplicate omitted check: ${item.check}.`)
    } else {
      omittedSet.add(item.check)
    }
    if (executedMap.has(item.check) || reusedSet.has(item.check)) {
      add('conflicting-coverage', `$/coverage/omitted/${index}/check`, `Check cannot be both omitted and executed or reused: ${item.check}.`)
    }
  }

  for (const check of selectedSet) {
    if (!executedMap.has(check) && !reusedSet.has(check) && !omittedSet.has(check)) {
      add('missing-execution', '$/coverage/selected', `Selected check is not accounted for in executed, reused, or omitted: ${check}.`)
    }
  }

  const actualFailed = new Set([...executedMap.values()].filter(item => item.result === 'failed').map(item => item.check))
  const reportedFailed = new Set(record.coverage.failed)
  if (actualFailed.size !== reportedFailed.size || [...actualFailed].some(check => !reportedFailed.has(check))) {
    add('inconsistent-failures', '$/coverage/failed', 'coverage.failed must exactly match executed checks with result failed.')
  }

  if (record.result === 'passed') {
    if (record.coverage.failed.length > 0 || [...executedMap.values()].some(item => item.result !== 'passed')) {
      add('passed-with-failure', '$/result', 'Passed receipt cannot contain failed or non-passing executed checks.')
    }
    for (const check of selectedSet) {
      if (!executedMap.has(check) && !reusedSet.has(check)) {
        add('missing-execution', '$/coverage/executed', `Selected check must be executed or reused for a passed receipt: ${check}.`)
      }
    }
    for (const check of record.policy.mandatory_checks) {
      if (!selectedSet.has(check) || omittedSet.has(check) || (!executedMap.has(check) && !reusedSet.has(check))) {
        add('missing-mandatory', '$/coverage', `Mandatory check must be selected and executed or reused for a passed receipt: ${check}.`)
      }
    }
  }

  if (record.result === 'failed' && record.coverage.failed.length === 0) {
    add('failed-without-failures', '$/coverage/failed', 'Failed receipt must report at least one failed check.')
  }
}

function validateExpected(record: VerificationV2Message, expected: VerificationV2Expected, problems: Problem[]) {
  const add = (code: string, path: string, message: string) => problems.push({ code, path, message, fix: SCHEMA_FIX })
  if (expected.operation !== undefined && record.operation !== expected.operation) {
    add('unexpected-operation', '$/operation', `Expected operation ${expected.operation}, got ${record.operation}.`)
  }
  if (expected.message_type !== undefined && record.message_type !== expected.message_type) {
    add('unexpected-message-type', '$/message_type', `Expected message_type ${expected.message_type}, got ${record.message_type}.`)
  }
  if (expected.workload !== undefined) {
    if (record.operation === 'capabilities' && record.message_type === 'response') {
      if (!record.workloads.includes(expected.workload)) {
        add('unexpected-workload', '$/workloads', `Expected capabilities workloads to include ${expected.workload}.`)
      }
    } else if ('workload' in record && record.workload !== expected.workload) {
      add('unexpected-workload', '$/workload', `Expected workload ${expected.workload}.`)
    }
  }
  if (expected.fresh !== undefined && 'fresh' in record && record.fresh !== expected.fresh) {
    add('unexpected-fresh', '$/fresh', `Expected fresh to be ${String(expected.fresh)}.`)
  }
  if ('revision' in record) {
    for (const field of ['base_sha', 'head_sha', 'integrated_tree_sha'] as const) {
      if (expected[field] !== undefined && record.revision[field] !== expected[field]) {
        add('stale-evidence', `$/revision/${field}`, `Expected revision.${field} to match trusted context.`)
      }
    }
  }
  if (expected.policy_fingerprint !== undefined) {
    if (record.operation === 'capabilities' && record.message_type === 'response') {
      if (record.policy_fingerprint !== expected.policy_fingerprint) {
        add('stale-policy', '$/policy_fingerprint', 'Expected policy_fingerprint to match trusted policy.')
      }
    } else if ('policy' in record && record.policy.policy_fingerprint !== expected.policy_fingerprint) {
      add('stale-policy', '$/policy/policy_fingerprint', 'Expected policy.policy_fingerprint to match trusted policy.')
    }
  }
  if (expected.environment_fingerprint !== undefined && 'environment' in record) {
    if (record.environment.environment_fingerprint !== expected.environment_fingerprint) {
      add('stale-environment', '$/environment/environment_fingerprint', 'Expected environment_fingerprint to match trusted environment.')
    }
  }
  if (expected.toolchain_fingerprint !== undefined && 'toolchain' in record) {
    if (record.toolchain.toolchain_fingerprint !== expected.toolchain_fingerprint) {
      add('stale-toolchain', '$/toolchain/toolchain_fingerprint', 'Expected toolchain_fingerprint to match trusted toolchain.')
    }
  }
  if (expected.mandatory_checks !== undefined) {
    if ((record.operation === 'verify' || record.operation === 'full') && record.message_type === 'response' && record.result === 'passed') {
      const covered = new Set([
        ...record.coverage.executed.map(item => item.check),
        ...record.coverage.reused.map(item => item.check)
      ])
      for (const check of expected.mandatory_checks) {
        if (!covered.has(check)) {
          add('missing-mandatory', '$/coverage', `Expected mandatory check was not executed or reused: ${check}.`)
        }
      }
    } else if (record.operation === 'plan' && record.message_type === 'response' && record.result === 'planned') {
      const selected = new Set(record.selection.selected)
      for (const check of expected.mandatory_checks) {
        if (!selected.has(check)) {
          add('missing-mandatory', '$/selection/selected', `Expected mandatory check was not selected: ${check}.`)
        }
      }
    }
  }
}

export function validateVerificationV2(input: unknown, expected?: VerificationV2Expected): VerificationV2Message {
  if (!isObject(input)) {
    throw new CommandError('failed', [{ code: 'invalid-type', path: '$', message: 'Expected an object.', fix: SCHEMA_FIX }])
  }
  const dispatchProblems: Problem[] = []
  if (!Object.hasOwn(input, 'schema_version')) {
    dispatchProblems.push({ code: 'missing-field', path: '$/schema_version', message: 'Missing required field: schema_version', fix: SCHEMA_FIX })
  } else if (input.schema_version !== 2) {
    dispatchProblems.push({ code: 'invalid-const', path: '$/schema_version', message: 'Expected constant 2.', fix: SCHEMA_FIX })
  }
  const op = input.operation
  if (typeof op !== 'string' || !OPERATIONS.includes(op as VerificationV2Operation)) {
    dispatchProblems.push({ code: 'invalid-operation', path: '$/operation', message: 'Unsupported or missing operation.', fix: SCHEMA_FIX })
  }
  const messageType = input.message_type
  if (typeof messageType !== 'string' || !MESSAGE_TYPES.includes(messageType as VerificationV2MessageType)) {
    dispatchProblems.push({ code: 'invalid-message-type', path: '$/message_type', message: 'Unsupported or missing message_type.', fix: SCHEMA_FIX })
  }
  if (dispatchProblems.length) {
    throw new CommandError('failed', dispatchProblems)
  }

  const branchKey = `${op as VerificationV2Operation}_${messageType as VerificationV2MessageType}`
  const branchSchema = DEFS[branchKey]
  const problems: Problem[] = []
  validateBranch(branchSchema, input, problems)
  if (problems.length) {
    throw new CommandError('failed', problems)
  }

  const record = input as VerificationV2Message
  if (record.message_type === 'response') {
    if (record.operation === 'capabilities') validateCapabilitiesResponse(record, problems)
    else if (record.operation === 'plan') validatePlanResponse(record, problems)
    else validateReceiptResponse(record, problems)
  }
  if (expected) {
    validateExpected(record, expected, problems)
  }
  if (problems.length) {
    throw new CommandError('failed', problems)
  }
  return record
}
