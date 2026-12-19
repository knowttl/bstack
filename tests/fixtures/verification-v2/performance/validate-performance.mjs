import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const GIT_SHA = /^(?!0{40}$)[0-9a-f]{40}$/
const TREE_SHA = /^(?!0{40}$)(?!0{64}$)(?:[0-9a-f]{40}|[0-9a-f]{64})$/
const SHA256_HEX = /^(?!0{64}$)[0-9a-f]{64}$/
const MODES = new Set(['full', 'selective', 'incremental'])
const RESOURCE_CLASSES = new Set(['small', 'medium', 'large', 'shared-host', 'dedicated', 'unknown'])
const STAGE_KINDS = new Set(['queue', 'setup', 'execution', 'teardown'])
const OUTCOMES = new Set(['passed', 'failed', 'timed_out', 'blocked', 'partial', 'interrupted'])
const TIMEOUT_TYPES = new Set(['none', 'per_test', 'suite_ceiling', 'stage', 'infrastructure', 'unknown'])
const SOURCE_CONTRACTS = new Set(['v1', 'v2', 'native-command'])
const EXECUTED_RESULTS = new Set(['passed', 'failed', 'timed_out', 'blocked', 'interrupted'])

const TOP_LEVEL_KEYS = new Set([
  'schema_version',
  'record_type',
  'authority',
  'sample_id',
  'attempt',
  'retry_of',
  'retry_reason',
  'project',
  'revision',
  'host',
  'workload',
  'mode',
  'fresh',
  'full_fallback',
  'peak_memory_mib',
  'timing',
  'stages',
  'outcome',
  'timeout_type',
  'coverage',
  'reasons',
  'provenance',
  'unmeasured_fields',
  'limitations'
])

const SENSITIVE_PATTERNS = [
  { label: 'bearer-token', pattern: /\bBearer\s+[A-Za-z0-9._-]{12,}/i },
  { label: 'api-token', pattern: /\b(?:ghp|gho|ghu|ghs|ghr|sk|xoxb|xoxp)_[A-Za-z0-9_-]{10,}\b/ },
  { label: 'private-key', pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { label: 'home-path', pattern: /(?:^|[\s"'=])(?:\/home\/[^/\s]+|\/Users\/[^/\s]+|[A-Za-z]:\\Users\\[^\\\s]+)/ },
  { label: 'credential-kv', pattern: /\b(?:password|secret|api_key|access_token)\s*[:=]\s*["']?[^\s"',]{6,}/i }
]

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0
}

function isNonNegativeInt(value) {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

function isNonNegativeNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

function addProblem(problems, code, path, message) {
  problems.push({ code, path, message })
}

function scanSensitive(value, path, problems) {
  if (typeof value === 'string') {
    for (const item of SENSITIVE_PATTERNS) {
      if (item.pattern.test(value)) {
        addProblem(problems, 'unsanitized-data', path, `Sensitive or unsanitized content matched (${item.label}).`)
      }
    }
    return
  }
  if (Array.isArray(value)) {
    value.forEach((entry, index) => scanSensitive(entry, `${path}/${index}`, problems))
    return
  }
  if (isRecord(value)) {
    for (const [key, entry] of Object.entries(value)) {
      scanSensitive(entry, `${path}/${key}`, problems)
    }
  }
}

function resolveFieldPath(record, dotted) {
  const parts = dotted.split('.')
  let current = record
  for (const part of parts) {
    if (!isRecord(current) || !Object.hasOwn(current, part)) return { found: false, value: undefined }
    current = current[part]
  }
  return { found: true, value: current }
}

function mergedWallSpan(intervals) {
  if (intervals.length === 0) return 0
  const sorted = [...intervals].sort((a, b) => a.start - b.start || a.end - b.end)
  let total = 0
  let curStart = sorted[0].start
  let curEnd = sorted[0].end
  for (let i = 1; i < sorted.length; i++) {
    const next = sorted[i]
    if (next.start <= curEnd) {
      if (next.end > curEnd) curEnd = next.end
    } else {
      total += curEnd - curStart
      curStart = next.start
      curEnd = next.end
    }
  }
  total += curEnd - curStart
  return total
}

function hasOverlappingIntervals(intervals) {
  if (intervals.length < 2) return false
  const sorted = [...intervals].sort((a, b) => a.start - b.start || a.end - b.end)
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].start < sorted[i - 1].end) return true
  }
  return false
}

export function validateRecord(record, rootPath = '$') {
  const problems = []
  if (!isRecord(record)) {
    addProblem(problems, 'schema-violation', rootPath, 'Record must be a JSON object.')
    return problems
  }

  for (const key of Object.keys(record)) {
    if (!TOP_LEVEL_KEYS.has(key)) {
      addProblem(problems, 'unknown-field', `${rootPath}/${key}`, `Unexpected field: ${key}.`)
    }
  }

  if (record.schema_version !== 1) {
    addProblem(problems, 'unsupported-schema-version', `${rootPath}/schema_version`, 'schema_version must be 1.')
  }
  if (record.record_type !== 'verification-performance-diagnostic') {
    addProblem(problems, 'invalid-record-type', `${rootPath}/record_type`, 'record_type must be verification-performance-diagnostic.')
  }
  if (record.authority !== 'diagnostic_only') {
    addProblem(problems, 'diagnostic-authority-violation', `${rootPath}/authority`, 'authority must be diagnostic_only; performance diagnostics never grant pass or merge authority.')
  }

  if (!isNonEmptyString(record.sample_id)) {
    addProblem(problems, 'invalid-sample-id', `${rootPath}/sample_id`, 'sample_id must be a non-empty string.')
  }
  if (!Number.isInteger(record.attempt) || record.attempt < 1) {
    addProblem(problems, 'invalid-retry-identity', `${rootPath}/attempt`, 'attempt must be an integer >= 1.')
  } else if (record.attempt === 1) {
    if (record.retry_of !== null) {
      addProblem(problems, 'invalid-retry-identity', `${rootPath}/retry_of`, 'attempt 1 must set retry_of to null.')
    }
    if (record.retry_reason !== null) {
      addProblem(problems, 'invalid-retry-identity', `${rootPath}/retry_reason`, 'attempt 1 must set retry_reason to null.')
    }
  } else {
    if (!isNonEmptyString(record.retry_of)) {
      addProblem(problems, 'invalid-retry-identity', `${rootPath}/retry_of`, 'attempt > 1 must name prior sample_id in retry_of.')
    } else if (record.retry_of === record.sample_id) {
      addProblem(problems, 'invalid-retry-identity', `${rootPath}/retry_of`, 'retry_of must differ from sample_id.')
    }
    if (!isNonEmptyString(record.retry_reason)) {
      addProblem(problems, 'invalid-retry-identity', `${rootPath}/retry_reason`, 'attempt > 1 must include a non-empty retry_reason.')
    }
  }

  if (!isNonEmptyString(record.project)) {
    addProblem(problems, 'schema-violation', `${rootPath}/project`, 'project must be a non-empty string.')
  }

  if (!isRecord(record.revision)) {
    addProblem(problems, 'schema-violation', `${rootPath}/revision`, 'revision must be an object.')
  } else {
    if (typeof record.revision.base_sha !== 'string' || !GIT_SHA.test(record.revision.base_sha)) {
      addProblem(problems, 'invalid-revision', `${rootPath}/revision/base_sha`, 'base_sha must be a non-zero 40-char lowercase hex SHA.')
    }
    if (typeof record.revision.head_sha !== 'string' || !GIT_SHA.test(record.revision.head_sha)) {
      addProblem(problems, 'invalid-revision', `${rootPath}/revision/head_sha`, 'head_sha must be a non-zero 40-char lowercase hex SHA.')
    }
    if (
      record.revision.integrated_tree_sha !== undefined &&
      record.revision.integrated_tree_sha !== null &&
      (typeof record.revision.integrated_tree_sha !== 'string' || !TREE_SHA.test(record.revision.integrated_tree_sha))
    ) {
      addProblem(problems, 'invalid-revision', `${rootPath}/revision/integrated_tree_sha`, 'integrated_tree_sha must be null or a valid non-zero tree SHA.')
    }
  }

  if (!isRecord(record.host)) {
    addProblem(problems, 'schema-violation', `${rootPath}/host`, 'host must be an object.')
  } else {
    if (!isNonEmptyString(record.host.host_id)) addProblem(problems, 'schema-violation', `${rootPath}/host/host_id`, 'host_id must be a non-empty string.')
    if (!isNonEmptyString(record.host.os)) addProblem(problems, 'schema-violation', `${rootPath}/host/os`, 'os must be a non-empty string.')
    if (!isNonEmptyString(record.host.arch)) addProblem(problems, 'schema-violation', `${rootPath}/host/arch`, 'arch must be a non-empty string.')
    if (record.host.effective_cpu_cores !== null && (typeof record.host.effective_cpu_cores !== 'number' || !Number.isFinite(record.host.effective_cpu_cores) || record.host.effective_cpu_cores <= 0)) {
      addProblem(problems, 'invalid-host-metric', `${rootPath}/host/effective_cpu_cores`, 'effective_cpu_cores must be a positive number or null.')
    }
    if (record.host.effective_memory_mib !== null && (!Number.isInteger(record.host.effective_memory_mib) || record.host.effective_memory_mib < 1)) {
      addProblem(problems, 'invalid-host-metric', `${rootPath}/host/effective_memory_mib`, 'effective_memory_mib must be a positive integer or null.')
    }
    if (!RESOURCE_CLASSES.has(record.host.resource_class)) {
      addProblem(problems, 'invalid-resource-class', `${rootPath}/host/resource_class`, 'resource_class must be a supported resource class.')
    }
    if (record.host.start_load_1m !== undefined && record.host.start_load_1m !== null && !isNonNegativeNumber(record.host.start_load_1m)) {
      addProblem(problems, 'invalid-host-metric', `${rootPath}/host/start_load_1m`, 'start_load_1m must be a non-negative number or null.')
    }
  }

  if (!isNonEmptyString(record.workload)) addProblem(problems, 'schema-violation', `${rootPath}/workload`, 'workload must be a non-empty string.')
  if (!MODES.has(record.mode)) addProblem(problems, 'schema-violation', `${rootPath}/mode`, 'mode must be full, selective, or incremental.')
  if (typeof record.fresh !== 'boolean') addProblem(problems, 'schema-violation', `${rootPath}/fresh`, 'fresh must be a boolean.')
  if (typeof record.full_fallback !== 'boolean') addProblem(problems, 'schema-violation', `${rootPath}/full_fallback`, 'full_fallback must be a boolean.')
  if (record.full_fallback && record.mode !== 'full') {
    addProblem(problems, 'invalid-fallback', `${rootPath}/full_fallback`, 'full_fallback requires mode to be full.')
  }
  if (record.peak_memory_mib !== null && !isNonNegativeNumber(record.peak_memory_mib)) {
    addProblem(problems, 'invalid-memory-metric', `${rootPath}/peak_memory_mib`, 'peak_memory_mib must be a non-negative number or null.')
  }

  if (!isRecord(record.timing)) {
    addProblem(problems, 'schema-violation', `${rootPath}/timing`, 'timing must be an object.')
  } else {
    if (record.timing.unit !== 'ms') addProblem(problems, 'invalid-unit', `${rootPath}/timing/unit`, 'timing.unit must be ms.')
    for (const field of ['queue_ms', 'execution_ms', 'duration_ms']) {
      if (record.timing[field] !== null && !isNonNegativeInt(record.timing[field])) {
        addProblem(problems, 'invalid-timing', `${rootPath}/timing/${field}`, `${field} must be a non-negative integer or null.`)
      }
    }
    const { queue_ms: q, execution_ms: e, duration_ms: d } = record.timing
    if (isNonNegativeInt(q) && isNonNegativeInt(e) && isNonNegativeInt(d) && d !== q + e) {
      addProblem(problems, 'timing-sum-mismatch', `${rootPath}/timing/duration_ms`, `duration_ms (${d}) must equal queue_ms (${q}) + execution_ms (${e}).`)
    }
    if (isNonNegativeInt(e) && isNonNegativeInt(d) && d < e) {
      addProblem(problems, 'timing-bound-violation', `${rootPath}/timing/duration_ms`, `duration_ms (${d}) cannot be less than execution_ms (${e}).`)
    }
  }

  const executionIntervals = []
  let executionStageSum = 0
  let allExecutionDurationsKnown = true
  if (!Array.isArray(record.stages)) {
    addProblem(problems, 'schema-violation', `${rootPath}/stages`, 'stages must be an array.')
  } else {
    const seenStages = new Set()
    record.stages.forEach((stage, index) => {
      const sp = `${rootPath}/stages/${index}`
      if (!isRecord(stage)) {
        addProblem(problems, 'schema-violation', sp, 'stage must be an object.')
        return
      }
      if (!isNonEmptyString(stage.stage_id)) {
        addProblem(problems, 'schema-violation', `${sp}/stage_id`, 'stage_id must be a non-empty string.')
      } else if (seenStages.has(stage.stage_id)) {
        addProblem(problems, 'duplicate-stage-id', `${sp}/stage_id`, `Duplicate stage_id: ${stage.stage_id}.`)
      } else {
        seenStages.add(stage.stage_id)
      }
      if (!isNonEmptyString(stage.name)) addProblem(problems, 'schema-violation', `${sp}/name`, 'stage name must be a non-empty string.')
      if (!STAGE_KINDS.has(stage.kind)) addProblem(problems, 'schema-violation', `${sp}/kind`, 'stage kind must be queue, setup, execution, or teardown.')
      if (stage.unit !== 'ms') addProblem(problems, 'invalid-unit', `${sp}/unit`, 'stage unit must be ms.')
      const startOk = stage.start_ms === null || isNonNegativeInt(stage.start_ms)
      const endOk = stage.end_ms === null || isNonNegativeInt(stage.end_ms)
      const durOk = stage.duration_ms === null || isNonNegativeInt(stage.duration_ms)
      if (!startOk) addProblem(problems, 'invalid-stage-boundaries', `${sp}/start_ms`, 'start_ms must be a non-negative integer or null.')
      if (!endOk) addProblem(problems, 'invalid-stage-boundaries', `${sp}/end_ms`, 'end_ms must be a non-negative integer or null.')
      if (!durOk) addProblem(problems, 'invalid-stage-boundaries', `${sp}/duration_ms`, 'duration_ms must be a non-negative integer or null.')
      if (isNonNegativeInt(stage.start_ms) && isNonNegativeInt(stage.end_ms)) {
        if (stage.end_ms < stage.start_ms) {
          addProblem(problems, 'invalid-stage-boundaries', `${sp}/end_ms`, 'end_ms must be >= start_ms.')
        } else if (isNonNegativeInt(stage.duration_ms) && stage.duration_ms !== stage.end_ms - stage.start_ms) {
          addProblem(problems, 'invalid-stage-boundaries', `${sp}/duration_ms`, 'stage duration_ms must equal end_ms - start_ms.')
        }
      }
      if (stage.kind === 'execution' || stage.kind === 'setup' || stage.kind === 'teardown') {
        if (isNonNegativeInt(stage.start_ms) && isNonNegativeInt(stage.end_ms) && stage.end_ms >= stage.start_ms) {
          executionIntervals.push({ start: stage.start_ms, end: stage.end_ms })
        }
        if (isNonNegativeInt(stage.duration_ms)) {
          executionStageSum += stage.duration_ms
        } else {
          allExecutionDurationsKnown = false
        }
      }
    })
  }

  if (isRecord(record.timing) && isNonNegativeInt(record.timing.execution_ms) && executionIntervals.length > 0) {
    const wallSpan = mergedWallSpan(executionIntervals)
    if (hasOverlappingIntervals(executionIntervals) && allExecutionDurationsKnown && executionStageSum > wallSpan && record.timing.execution_ms >= executionStageSum) {
      addProblem(
        problems,
        'concurrent-stage-sum-as-wall-time',
        `${rootPath}/timing/execution_ms`,
        `execution_ms (${record.timing.execution_ms}) reports the sum of concurrent stages (${executionStageSum}) instead of wall span (${wallSpan}).`
      )
    } else if (record.timing.execution_ms < wallSpan) {
      addProblem(
        problems,
        'stage-exceeds-execution-wall',
        `${rootPath}/timing/execution_ms`,
        `execution_ms (${record.timing.execution_ms}) is smaller than observed stage wall span (${wallSpan}).`
      )
    }
  }

  if (!OUTCOMES.has(record.outcome)) addProblem(problems, 'schema-violation', `${rootPath}/outcome`, 'Unsupported outcome.')
  if (!TIMEOUT_TYPES.has(record.timeout_type)) addProblem(problems, 'schema-violation', `${rootPath}/timeout_type`, 'Unsupported timeout_type.')
  if (record.outcome === 'timed_out' && record.timeout_type === 'none') {
    addProblem(problems, 'timeout-outcome-mismatch', `${rootPath}/timeout_type`, 'timed_out outcome requires timeout_type other than none.')
  }
  if ((record.outcome === 'passed' || record.outcome === 'failed' || record.outcome === 'blocked') && record.timeout_type !== 'none') {
    addProblem(problems, 'timeout-outcome-mismatch', `${rootPath}/timeout_type`, `${record.outcome} outcome must report timeout_type none.`)
  }

  if (!isRecord(record.coverage)) {
    addProblem(problems, 'schema-violation', `${rootPath}/coverage`, 'coverage must be an object.')
  } else {
    const cov = record.coverage
    for (const field of ['selected_count', 'executed_count', 'reused_count', 'skipped_count', 'failed_count']) {
      if (cov[field] !== null && !isNonNegativeInt(cov[field])) {
        addProblem(problems, 'invalid-coverage-count', `${rootPath}/coverage/${field}`, `${field} must be a non-negative integer or null.`)
      }
    }
    const executedChecks = new Set()
    const reusedChecks = new Set()
    const skippedChecks = new Set()

    if (cov.executed !== undefined) {
      if (!Array.isArray(cov.executed)) {
        addProblem(problems, 'schema-violation', `${rootPath}/coverage/executed`, 'coverage.executed must be an array.')
      } else {
        cov.executed.forEach((item, index) => {
          const p = `${rootPath}/coverage/executed/${index}`
          if (!isRecord(item) || !isNonEmptyString(item.check) || !EXECUTED_RESULTS.has(item.result) || (item.duration_ms !== null && !isNonNegativeInt(item.duration_ms))) {
            addProblem(problems, 'schema-violation', p, 'Invalid executed check entry.')
            return
          }
          if (executedChecks.has(item.check)) addProblem(problems, 'duplicate-check-entry', p, `Duplicate executed check: ${item.check}.`)
          executedChecks.add(item.check)
        })
        if (isNonNegativeInt(cov.executed_count) && cov.executed_count !== cov.executed.length) {
          addProblem(problems, 'count-mismatch', `${rootPath}/coverage/executed_count`, `executed_count (${cov.executed_count}) does not match executed array length (${cov.executed.length}).`)
        }
      }
    }

    if (cov.reused !== undefined) {
      if (!Array.isArray(cov.reused)) {
        addProblem(problems, 'schema-violation', `${rootPath}/coverage/reused`, 'coverage.reused must be an array.')
      } else {
        cov.reused.forEach((item, index) => {
          const p = `${rootPath}/coverage/reused/${index}`
          if (!isRecord(item) || !isNonEmptyString(item.check) || !isNonEmptyString(item.reason) || !isRecord(item.provenance) || !isNonEmptyString(item.provenance.recorded_at)) {
            addProblem(problems, 'schema-violation', p, 'Invalid reused check entry.')
            return
          }
          if (item.provenance.receipt_fingerprint !== null && (typeof item.provenance.receipt_fingerprint !== 'string' || !SHA256_HEX.test(item.provenance.receipt_fingerprint))) {
            addProblem(problems, 'invalid-provenance', `${p}/provenance/receipt_fingerprint`, 'receipt_fingerprint must be null or 64-char hex SHA-256.')
          }
          if (reusedChecks.has(item.check)) addProblem(problems, 'duplicate-check-entry', p, `Duplicate reused check: ${item.check}.`)
          reusedChecks.add(item.check)
          if (executedChecks.has(item.check)) {
            addProblem(problems, 'reuse-counted-as-execution', p, `Check ${item.check} is recorded in both executed and reused.`)
          }
        })
        if (isNonNegativeInt(cov.reused_count) && cov.reused_count !== cov.reused.length) {
          addProblem(problems, 'count-mismatch', `${rootPath}/coverage/reused_count`, `reused_count (${cov.reused_count}) does not match reused array length (${cov.reused.length}).`)
        }
      }
    }

    if (cov.skipped !== undefined) {
      if (!Array.isArray(cov.skipped)) {
        addProblem(problems, 'schema-violation', `${rootPath}/coverage/skipped`, 'coverage.skipped must be an array.')
      } else {
        cov.skipped.forEach((item, index) => {
          const p = `${rootPath}/coverage/skipped/${index}`
          if (!isRecord(item) || !isNonEmptyString(item.check) || !isNonEmptyString(item.reason)) {
            addProblem(problems, 'missing-skip-reason', p, 'Skipped check must include non-empty check and reason.')
            return
          }
          if (skippedChecks.has(item.check) || executedChecks.has(item.check) || reusedChecks.has(item.check)) {
            addProblem(problems, 'conflicting-check-accounting', p, `Check ${item.check} appears in multiple coverage buckets.`)
          }
          skippedChecks.add(item.check)
        })
        if (isNonNegativeInt(cov.skipped_count) && cov.skipped_count !== cov.skipped.length) {
          addProblem(problems, 'count-mismatch', `${rootPath}/coverage/skipped_count`, `skipped_count (${cov.skipped_count}) does not match skipped array length (${cov.skipped.length}).`)
        }
      }
    }

    if (record.fresh && isNonNegativeInt(cov.reused_count) && cov.reused_count > 0) {
      addProblem(problems, 'fresh-with-reuse', `${rootPath}/coverage/reused_count`, 'fresh run cannot report reused_count > 0.')
    }
    if (isNonNegativeInt(cov.selected_count) && isNonNegativeInt(cov.executed_count) && isNonNegativeInt(cov.reused_count) && isNonNegativeInt(cov.skipped_count)) {
      const accounted = cov.executed_count + cov.reused_count + cov.skipped_count
      if (accounted > cov.selected_count) {
        addProblem(problems, 'coverage-overcounted', `${rootPath}/coverage`, `executed + reused + skipped (${accounted}) exceeds selected_count (${cov.selected_count}).`)
      }
      if ((record.outcome === 'passed' || record.outcome === 'failed') && accounted !== cov.selected_count) {
        addProblem(problems, 'coverage-incomplete', `${rootPath}/coverage`, `Completed ${record.outcome} run must account for all selected_count (${cov.selected_count}) checks; got ${accounted}.`)
      }
    }
    if (isNonNegativeInt(cov.failed_count)) {
      if (record.outcome === 'passed' && cov.failed_count > 0) {
        addProblem(problems, 'outcome-failure-mismatch', `${rootPath}/coverage/failed_count`, 'passed outcome cannot report failed_count > 0.')
      }
      if (record.outcome === 'failed' && cov.failed_count === 0) {
        addProblem(problems, 'outcome-failure-mismatch', `${rootPath}/coverage/failed_count`, 'failed outcome must report failed_count > 0 or null.')
      }
    }
  }

  if (!Array.isArray(record.reasons)) {
    addProblem(problems, 'schema-violation', `${rootPath}/reasons`, 'reasons must be an array.')
  } else {
    record.reasons.forEach((reason, index) => {
      const p = `${rootPath}/reasons/${index}`
      if (!isRecord(reason) || !isNonEmptyString(reason.code) || !isNonEmptyString(reason.message)) {
        addProblem(problems, 'schema-violation', p, 'Each reason must have non-empty code and message.')
      }
      if (isRecord(reason) && reason.code === 'reused_verified_check' && isRecord(record.coverage) && record.coverage.reused_count === 0) {
        addProblem(problems, 'reuse-counted-as-execution', p, 'Reasons report reused_verified_check while coverage.reused_count is 0.')
      }
    })
  }

  if (!isRecord(record.provenance)) {
    addProblem(problems, 'schema-violation', `${rootPath}/provenance`, 'provenance must be an object.')
  } else {
    if (!SOURCE_CONTRACTS.has(record.provenance.source_contract)) {
      addProblem(problems, 'invalid-provenance', `${rootPath}/provenance/source_contract`, 'source_contract must be v1, v2, or native-command.')
    }
    if (record.provenance.receipt_fingerprint !== null && (typeof record.provenance.receipt_fingerprint !== 'string' || !SHA256_HEX.test(record.provenance.receipt_fingerprint))) {
      addProblem(problems, 'invalid-provenance', `${rootPath}/provenance/receipt_fingerprint`, 'receipt_fingerprint must be null or 64-char hex SHA-256.')
    }
    if (!isNonEmptyString(record.provenance.recorded_at)) {
      addProblem(problems, 'invalid-provenance', `${rootPath}/provenance/recorded_at`, 'recorded_at must be a non-empty ISO timestamp string.')
    }
  }

  if (record.unmeasured_fields !== undefined) {
    if (!Array.isArray(record.unmeasured_fields)) {
      addProblem(problems, 'schema-violation', `${rootPath}/unmeasured_fields`, 'unmeasured_fields must be an array.')
    } else {
      for (const fieldPath of record.unmeasured_fields) {
        if (!isNonEmptyString(fieldPath)) {
          addProblem(problems, 'schema-violation', `${rootPath}/unmeasured_fields`, 'unmeasured_fields entries must be non-empty strings.')
          continue
        }
        const resolved = resolveFieldPath(record, fieldPath)
        if (!resolved.found) {
          addProblem(problems, 'unknown-unmeasured-field', `${rootPath}/unmeasured_fields`, `Declared unmeasured field does not exist: ${fieldPath}.`)
        } else if (resolved.value !== null) {
          addProblem(problems, 'unknown-encoded-as-zero', `${rootPath}/${fieldPath.replaceAll('.', '/')}`, `Field ${fieldPath} is marked unmeasured but carries ${JSON.stringify(resolved.value)} instead of null.`)
        }
      }
    }
  }

  scanSensitive(record, rootPath, problems)
  return problems
}

export function validateBatch(records) {
  const problems = []
  if (!Array.isArray(records) || records.length === 0) {
    addProblem(problems, 'schema-violation', '$', 'Batch must be a non-empty array of records.')
    return problems
  }
  const seenIds = new Set()
  records.forEach((record, index) => {
    const prefix = `$[${index}]`
    problems.push(...validateRecord(record, prefix))
    if (isRecord(record) && isNonEmptyString(record.sample_id)) {
      if (seenIds.has(record.sample_id)) {
        addProblem(problems, 'duplicate-sample-id', `${prefix}/sample_id`, `Duplicate sample_id in batch: ${record.sample_id}.`)
      }
      seenIds.add(record.sample_id)
    }
  })
  return problems
}

export function compareSamples(before, after) {
  const problems = []
  problems.push(...validateRecord(before, '$.before'))
  problems.push(...validateRecord(after, '$.after'))
  if (problems.length > 0) {
    return { comparable: false, problems, summary: null }
  }
  if (before.sample_id === after.sample_id) {
    addProblem(problems, 'duplicate-sample-id', '$.after/sample_id', 'before and after samples must have distinct sample_id values.')
  }
  if (before.project !== after.project) {
    addProblem(problems, 'comparison-project-changed', '$.after/project', `Cannot compare different projects (${before.project} vs ${after.project}).`)
  }
  if (before.workload !== after.workload) {
    addProblem(problems, 'comparison-workload-changed', '$.after/workload', `Cannot compare different workloads (${before.workload} vs ${after.workload}).`)
  }
  if (before.mode !== after.mode) {
    addProblem(problems, 'comparison-mode-changed', '$.after/mode', `Cannot compare different modes (${before.mode} vs ${after.mode}) as equivalent runs.`)
  }
  if (before.fresh !== after.fresh) {
    addProblem(problems, 'comparison-fresh-changed', '$.after/fresh', 'Cannot compare a fresh run against a non-fresh run without separate attribution.')
  }
  if (before.host.resource_class !== after.host.resource_class) {
    addProblem(problems, 'comparison-resource-class-changed', '$.after/host/resource_class', `Cannot compare different resource classes (${before.host.resource_class} vs ${after.host.resource_class}).`)
  }
  if (before.coverage.reused_count === 0 && after.coverage.reused_count !== null && after.coverage.reused_count > 0 && after.coverage.executed_count === 0) {
    addProblem(problems, 'comparison-reuse-as-execution', '$.after/coverage', 'Cannot present a reuse-only run as an execution speedup over an executed run.')
  }
  if (problems.length > 0) {
    return { comparable: false, problems, summary: null }
  }
  const delta = (a, b) => (a === null || b === null ? null : b - a)
  return {
    comparable: true,
    problems: [],
    summary: {
      authority: 'diagnostic_only',
      project: before.project,
      workload: before.workload,
      mode: before.mode,
      resource_class: before.host.resource_class,
      before_revision: before.revision,
      after_revision: after.revision,
      queue_ms_delta: delta(before.timing.queue_ms, after.timing.queue_ms),
      execution_ms_delta: delta(before.timing.execution_ms, after.timing.execution_ms),
      duration_ms_delta: delta(before.timing.duration_ms, after.timing.duration_ms),
      peak_memory_mib_delta: delta(before.peak_memory_mib, after.peak_memory_mib)
    }
  }
}

function readJsonFile(filePath) {
  return JSON.parse(readFileSync(resolve(filePath), 'utf8'))
}

function main(argv) {
  const [command, ...rest] = argv
  if (!command || command === '--help') {
    console.log('Usage:\n  node validate-performance.mjs validate <file>\n  node validate-performance.mjs batch <file>\n  node validate-performance.mjs compare <file-or-before> [after]')
    return
  }
  try {
    if (command === 'validate') {
      const payload = readJsonFile(rest[0])
      const problems = validateRecord(payload)
      const status = problems.length === 0 ? 'passed' : 'failed'
      console.log(JSON.stringify({ command, status, problems }, null, 2))
      if (status !== 'passed') process.exitCode = 1
      return
    }
    if (command === 'batch') {
      const payload = readJsonFile(rest[0])
      const records = Array.isArray(payload) ? payload : payload?.samples
      const problems = validateBatch(records)
      const status = problems.length === 0 ? 'passed' : 'failed'
      console.log(JSON.stringify({ command, status, problems }, null, 2))
      if (status !== 'passed') process.exitCode = 1
      return
    }
    if (command === 'compare') {
      let before
      let after
      if (rest.length === 1) {
        const pair = readJsonFile(rest[0])
        before = pair.before
        after = pair.after
      } else if (rest.length === 2) {
        before = readJsonFile(rest[0])
        after = readJsonFile(rest[1])
      } else {
        throw new Error('compare requires either <pair.json> or <before.json> <after.json>.')
      }
      const result = compareSamples(before, after)
      const status = result.comparable ? 'passed' : 'failed'
      console.log(JSON.stringify({ command, status, ...result }, null, 2))
      if (status !== 'passed') process.exitCode = 1
      return
    }
    throw new Error(`Unknown command: ${command}`)
  } catch (error) {
    console.log(JSON.stringify({
      command,
      status: 'failed',
      problems: [{ code: 'parse-or-io-error', path: '$', message: error.message }]
    }, null, 2))
    process.exitCode = 1
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2))
}
