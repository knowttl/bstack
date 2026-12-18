import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

const BASE_SHA = 'a'.repeat(40)
const HEAD_SHA = 'b'.repeat(40)
const TREE_SHA = 'c'.repeat(40)
const INPUTS_FP = '1'.repeat(64)
const POLICY_FP = '2'.repeat(64)
const ENV_FP = '3'.repeat(64)
const TOOL_FP = '4'.repeat(64)
const RECEIPT_FP = '5'.repeat(64)
const PRIOR_RECEIPT_FP = '6'.repeat(64)

const REVISION = {
  base_sha: BASE_SHA,
  head_sha: HEAD_SHA,
  integrated_tree_sha: TREE_SHA
}

const ENVIRONMENT = {
  os: 'linux',
  arch: 'x64',
  environment_fingerprint: ENV_FP
}

const TOOLCHAIN = {
  runtime: 'node@24',
  runner: 'node-test',
  toolchain_fingerprint: TOOL_FP
}

const POLICY_REQUEST = {
  policy_source: 'trusted_base',
  policy_fingerprint: POLICY_FP,
  mandatory_checks: ['static', 'unit']
}

const POLICY_RECEIPT = {
  policy_source: 'trusted_base',
  policy_fingerprint: POLICY_FP,
  policy_changed: false,
  requires_broader_verification: false,
  mandatory_checks: ['static', 'unit']
}

const FINGERPRINTS = {
  inputs_fingerprint: INPUTS_FP,
  policy_fingerprint: POLICY_FP,
  environment_fingerprint: ENV_FP,
  toolchain_fingerprint: TOOL_FP,
  receipt_fingerprint: RECEIPT_FP
}

const TRUST = {
  status: 'trusted',
  authority: 'coordinator',
  policy_verified: true
}

const REUSE_PROVENANCE = {
  receipt_fingerprint: PRIOR_RECEIPT_FP,
  base_sha: BASE_SHA,
  head_sha: HEAD_SHA,
  integrated_tree_sha: TREE_SHA,
  inputs_fingerprint: INPUTS_FP,
  policy_fingerprint: POLICY_FP,
  environment_fingerprint: ENV_FP,
  toolchain_fingerprint: TOOL_FP,
  recorded_at: '2026-01-01T00:00:00Z'
}

function makeCapabilitiesResponse(level: 1 | 2 | 3) {
  const names = { 1: 'basic', 2: 'selective', 3: 'incremental' } as const
  return {
    schema_version: 2,
    message_type: 'response',
    operation: 'capabilities',
    result: 'ok',
    level,
    level_name: names[level],
    supported_operations: level === 1 ? ['capabilities', 'full'] : ['capabilities', 'plan', 'verify', 'full'],
    supports_fresh: true,
    supports_reuse: level === 3,
    workloads: ['default'],
    policy_fingerprint: POLICY_FP,
    environment: ENVIRONMENT,
    toolchain: TOOLCHAIN,
    duration_ms: 12,
    reasons: []
  }
}

function makePlanResponse(level: 2 | 3 = 3) {
  return {
    schema_version: 2,
    message_type: 'response',
    operation: 'plan',
    result: 'planned',
    level,
    workload: 'default',
    revision: REVISION,
    policy: POLICY_RECEIPT,
    environment: ENVIRONMENT,
    toolchain: TOOLCHAIN,
    selection: {
      mode: level === 3 ? 'incremental' : 'selective',
      full_fallback: false,
      selected: ['static', 'unit', 'api'],
      predicted_reuse: level === 3 ? ['static'] : [],
      omitted: [{ check: 'e2e', reason: 'unaffected by changed paths' }]
    },
    duration_ms: 25,
    reasons: []
  }
}

function makeVerifyResponse(level: 1 | 2 | 3 = 3) {
  const mode = level === 1 ? 'full' : level === 2 ? 'selective' : 'incremental'
  const reused = level === 3
    ? [{ check: 'static', reason: 'matching fingerprints', provenance: REUSE_PROVENANCE }]
    : []
  const executed = level === 3
    ? [{ check: 'unit', result: 'passed', duration_ms: 40, tests_executed: 10 }]
    : [
        { check: 'static', result: 'passed', duration_ms: 15 },
        { check: 'unit', result: 'passed', duration_ms: 40, tests_executed: 10 }
      ]
  return {
    schema_version: 2,
    message_type: 'response',
    operation: 'verify',
    fresh: false,
    level,
    workload: 'default',
    revision: REVISION,
    policy: POLICY_RECEIPT,
    environment: ENVIRONMENT,
    toolchain: TOOLCHAIN,
    fingerprints: FINGERPRINTS,
    trust: TRUST,
    coverage: {
      mode,
      full_fallback: false,
      selected: ['static', 'unit'],
      executed,
      reused,
      omitted: [],
      failed: []
    },
    duration_ms: 55,
    result: 'passed',
    reasons: []
  }
}

function makeFullResponse(level: 1 | 2 | 3 = 1, fresh = true) {
  return {
    schema_version: 2,
    message_type: 'response',
    operation: 'full',
    fresh,
    level,
    workload: 'default',
    revision: REVISION,
    policy: POLICY_RECEIPT,
    environment: ENVIRONMENT,
    toolchain: TOOLCHAIN,
    fingerprints: FINGERPRINTS,
    trust: TRUST,
    coverage: {
      mode: 'full',
      full_fallback: false,
      selected: ['static', 'unit', 'e2e'],
      executed: [
        { check: 'static', result: 'passed', duration_ms: 10 },
        { check: 'unit', result: 'passed', duration_ms: 30, tests_executed: 8 },
        { check: 'e2e', result: 'passed', duration_ms: 90, tests_executed: 3 }
      ],
      reused: [],
      omitted: [],
      failed: []
    },
    duration_ms: 130,
    result: 'passed',
    reasons: []
  }
}

function runContract(t: import('node:test').TestContext, mode: 'verification-v2' | 'validation-evidence', body: unknown) {
  const directory = mkdtempSync(join(tmpdir(), 'verification-v2-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const input = join(directory, 'input.json')
  writeFileSync(input, JSON.stringify(body))
  const result = spawnSync(process.execPath, [join(import.meta.dirname, '../inputs/contract.ts'),
    '--mode', mode, '--workspace', directory, '--input', input, '--json'], { encoding: 'utf8' })
  assert.ifError(result.error)
  assert.equal(result.stderr, '')
  return { code: result.status, ...JSON.parse(result.stdout) }
}

function checkV2(t: import('node:test').TestContext, payload: unknown, expected?: unknown) {
  return runContract(t, 'verification-v2', { payload, expected })
}

test('v1 validation-evidence mode still passes v1 fixtures and rejects schema_version 2', t => {
  const v1Full = JSON.parse(readFileSync(join(import.meta.dirname, '../inputs/validation/evidence-full.json'), 'utf8'))
  const ok = runContract(t, 'validation-evidence', { evidence: v1Full })
  assert.equal(ok.code, 0, JSON.stringify(ok.problems))
  const rejected = runContract(t, 'validation-evidence', { evidence: { ...v1Full, schema_version: 2 } })
  assert.equal(rejected.code, 1)
  assert.equal(rejected.problems[0].code, 'invalid-const')
})

test('v2 accepts valid requests for capabilities, plan, verify, and full', t => {
  const requests = [
    { schema_version: 2, message_type: 'request', operation: 'capabilities' },
    { schema_version: 2, message_type: 'request', operation: 'capabilities', workload: 'default' },
    { schema_version: 2, message_type: 'request', operation: 'plan', workload: 'default', revision: REVISION, policy: POLICY_REQUEST, changed_paths: ['src/app.ts'] },
    { schema_version: 2, message_type: 'request', operation: 'verify', workload: 'default', revision: REVISION, policy: POLICY_REQUEST, fresh: true },
    { schema_version: 2, message_type: 'request', operation: 'full', workload: 'default', revision: REVISION, policy: POLICY_REQUEST, fresh: false }
  ]
  for (const payload of requests) {
    const output = checkV2(t, payload)
    assert.equal(output.code, 0, JSON.stringify(output.problems))
    assert.deepEqual(output.data, payload)
  }
})

test('v2 accepts valid responses across levels 1, 2, and 3 including fresh runs and valid non-passing receipts', t => {
  const validPayloads = [
    makeCapabilitiesResponse(1),
    makeCapabilitiesResponse(2),
    makeCapabilitiesResponse(3),
    makePlanResponse(2),
    makePlanResponse(3),
    makeVerifyResponse(1),
    makeVerifyResponse(2),
    makeVerifyResponse(3),
    { ...makeVerifyResponse(2), fresh: true },
    makeFullResponse(1, true),
    makeFullResponse(2, false),
    makeFullResponse(3, true),
    {
      ...makeVerifyResponse(2),
      result: 'failed',
      coverage: {
        mode: 'selective',
        full_fallback: false,
        selected: ['static', 'unit'],
        executed: [
          { check: 'static', result: 'passed', duration_ms: 10 },
          { check: 'unit', result: 'failed', duration_ms: 20, reason: 'assertion failure' }
        ],
        reused: [],
        omitted: [],
        failed: ['unit']
      }
    },
    {
      ...makeVerifyResponse(2),
      result: 'blocked',
      trust: { status: 'uncertain', authority: 'coordinator', policy_verified: false },
      reasons: [{ code: 'runner-missing', message: 'Required test runner unavailable.' }],
      coverage: {
        mode: 'selective',
        full_fallback: false,
        selected: ['static', 'unit'],
        executed: [],
        reused: [],
        omitted: [
          { check: 'static', reason: 'runner unavailable' },
          { check: 'unit', reason: 'runner unavailable' }
        ],
        failed: []
      }
    }
  ]
  for (const payload of validPayloads) {
    const output = checkV2(t, payload)
    assert.equal(output.code, 0, JSON.stringify(output.problems))
    assert.deepEqual(output.data, payload)
  }
})

for (const [label, payload, expectedCode] of [
  ['wrong schema_version', { ...makeCapabilitiesResponse(1), schema_version: 1 }, 'invalid-const'],
  ['unknown operation', { schema_version: 2, message_type: 'request', operation: 'deploy' }, 'invalid-operation'],
  ['unknown message_type', { schema_version: 2, message_type: 'event', operation: 'capabilities' }, 'invalid-message-type'],
  ['non-boolean fresh on verify request', { schema_version: 2, message_type: 'request', operation: 'verify', workload: 'default', revision: REVISION, policy: POLICY_REQUEST, fresh: 'yes' }, 'invalid-type'],
  ['fresh on capabilities request', { schema_version: 2, message_type: 'request', operation: 'capabilities', fresh: true }, 'unknown-field'],
  ['fresh on capabilities response', { ...makeCapabilitiesResponse(1), fresh: false }, 'unknown-field'],
  ['fresh on plan request', { schema_version: 2, message_type: 'request', operation: 'plan', workload: 'default', revision: REVISION, policy: POLICY_REQUEST, fresh: true }, 'unknown-field'],
  ['fresh on plan response', { ...makePlanResponse(2), fresh: false }, 'unknown-field'],
  ['unknown field on verify response', { ...makeVerifyResponse(2), extra_field: true }, 'unknown-field'],
  ['non-snake_case field', { ...makeCapabilitiesResponse(1), durationMs: 10 }, 'unknown-field'],
  ['zero git sha', { ...makeVerifyResponse(2), revision: { ...REVISION, base_sha: '0'.repeat(40) } }, 'invalid-pattern'],
  ['bad sha256 fingerprint', { ...makeCapabilitiesResponse(1), policy_fingerprint: 'not-a-sha256' }, 'invalid-pattern'],
  ['negative duration_ms', { ...makeCapabilitiesResponse(1), duration_ms: -1 }, 'invalid-minimum'],
  ['plan claiming passed', { ...makePlanResponse(2), result: 'passed' }, 'invalid-enum'],
  ['capabilities level mismatch', { ...makeCapabilitiesResponse(2), level_name: 'basic' }, 'level-mismatch'],
  ['capabilities level 2 with supports_reuse true', { ...makeCapabilitiesResponse(2), supports_reuse: true }, 'unsupported-reuse-capability'],
  ['capabilities missing required operation', { ...makeCapabilitiesResponse(2), supported_operations: ['capabilities', 'full'] }, 'missing-operation-capability'],
  ['capabilities blocked without reasons', { ...makeCapabilitiesResponse(1), result: 'blocked', reasons: [] }, 'missing-reason'],
  ['plan level 2 predicting reuse', { ...makePlanResponse(2), selection: { ...makePlanResponse(2).selection, predicted_reuse: ['static'] } }, 'unsupported-reuse'],
  ['plan predicted_reuse not selected', { ...makePlanResponse(3), selection: { ...makePlanResponse(3).selection, predicted_reuse: ['e2e'] } }, 'unselected-reuse'],
  ['plan omitting mandatory check', { ...makePlanResponse(2), selection: { ...makePlanResponse(2).selection, selected: ['static', 'api'], omitted: [{ check: 'unit', reason: 'skipped' }] } }, 'omitted-mandatory'],
  ['plan omission colliding with selected', { ...makePlanResponse(2), selection: { ...makePlanResponse(2).selection, omitted: [{ check: 'static', reason: 'dup' }] } }, 'conflicting-omission'],
  ['plan missing mandatory check', { ...makePlanResponse(2), selection: { ...makePlanResponse(2).selection, selected: ['static'] } }, 'missing-mandatory'],
  ['plan policy change without full fallback', { ...makePlanResponse(3), policy: { ...POLICY_RECEIPT, policy_changed: true } }, 'policy-change-requires-full'],
  ['fresh verify with reused checks', { ...makeVerifyResponse(3), fresh: true }, 'fresh-reuse-violation'],
  ['untrusted passed receipt', { ...makeVerifyResponse(2), trust: { ...TRUST, status: 'untrusted' } }, 'untrusted-pass'],
  ['uncertain passed receipt', { ...makeVerifyResponse(2), trust: { ...TRUST, status: 'uncertain' } }, 'untrusted-pass'],
  ['unverified policy passed receipt', { ...makeVerifyResponse(2), trust: { ...TRUST, policy_verified: false } }, 'untrusted-pass'],
  ['stale reuse provenance inputs_fingerprint', {
    ...makeVerifyResponse(3),
    coverage: {
      ...makeVerifyResponse(3).coverage,
      reused: [{ check: 'static', reason: 'cached', provenance: { ...REUSE_PROVENANCE, inputs_fingerprint: '9'.repeat(64) } }]
    }
  }, 'stale-reuse-provenance'],
  ['fingerprint mismatch with policy', {
    ...makeVerifyResponse(2),
    fingerprints: { ...FINGERPRINTS, policy_fingerprint: '9'.repeat(64) }
  }, 'fingerprint-mismatch'],
  ['verify policy change without full fallback', {
    ...makeVerifyResponse(2),
    policy: { ...POLICY_RECEIPT, policy_changed: true }
  }, 'policy-change-requires-full'],
  ['verify pass omitting mandatory check', {
    ...makeVerifyResponse(2),
    coverage: {
      mode: 'selective',
      full_fallback: false,
      selected: ['static'],
      executed: [{ check: 'static', result: 'passed', duration_ms: 10 }],
      reused: [],
      omitted: [],
      failed: []
    }
  }, 'missing-mandatory'],
  ['full pass with omissions', {
    ...makeFullResponse(1, true),
    coverage: {
      ...makeFullResponse(1, true).coverage,
      selected: ['static', 'unit'],
      executed: [
        { check: 'static', result: 'passed', duration_ms: 10 },
        { check: 'unit', result: 'passed', duration_ms: 20 }
      ],
      omitted: [{ check: 'e2e', reason: 'too slow' }]
    }
  }, 'incomplete-full'],
  ['full with selective mode', {
    ...makeFullResponse(2, true),
    coverage: { ...makeFullResponse(2, true).coverage, mode: 'selective' }
  }, 'invalid-full-mode'],
  ['verify level 1 in selective mode', {
    ...makeVerifyResponse(1),
    coverage: { ...makeVerifyResponse(1).coverage, mode: 'selective' }
  }, 'invalid-level-mode'],
  ['verify level 2 with reused check', {
    ...makeVerifyResponse(3),
    level: 2
  }, 'unsupported-reuse'],
  ['missing execution for selected check', {
    ...makeVerifyResponse(2),
    coverage: {
      ...makeVerifyResponse(2).coverage,
      executed: [{ check: 'static', result: 'passed', duration_ms: 10 }]
    }
  }, 'missing-execution'],
  ['conflicting coverage executed and reused', {
    ...makeVerifyResponse(3),
    coverage: {
      ...makeVerifyResponse(3).coverage,
      executed: [
        { check: 'static', result: 'passed', duration_ms: 10 },
        { check: 'unit', result: 'passed', duration_ms: 20 }
      ]
    }
  }, 'conflicting-coverage'],
  ['failed receipt without failed checks', {
    ...makeVerifyResponse(2),
    result: 'failed'
  }, 'failed-without-failures'],
  ['blocked receipt without reasons', {
    ...makeVerifyResponse(2),
    result: 'blocked',
    reasons: []
  }, 'missing-reason'],
  ['inconsistent failures list', {
    ...makeVerifyResponse(2),
    result: 'failed',
    coverage: {
      ...makeVerifyResponse(2).coverage,
      failed: ['unit']
    }
  }, 'inconsistent-failures']
] as const) {
  test(`v2 rejects ${label}`, t => {
    const output = checkV2(t, payload)
    assert.equal(output.code, 1)
    assert.ok(output.problems.some((problem: { code: string }) => problem.code === expectedCode), JSON.stringify(output.problems))
  })
}

test('v2 enforces expected context bindings on receipts', t => {
  const receipt = makeVerifyResponse(3)
  const expected = {
    operation: 'verify',
    message_type: 'response',
    workload: 'default',
    fresh: false,
    base_sha: BASE_SHA,
    head_sha: HEAD_SHA,
    integrated_tree_sha: TREE_SHA,
    policy_fingerprint: POLICY_FP,
    environment_fingerprint: ENV_FP,
    toolchain_fingerprint: TOOL_FP,
    mandatory_checks: ['static', 'unit']
  }
  assert.equal(checkV2(t, receipt, expected).code, 0)

  const mismatches: [Record<string, unknown>, string][] = [
    [{ operation: 'full' }, 'unexpected-operation'],
    [{ message_type: 'request' }, 'unexpected-message-type'],
    [{ workload: 'other' }, 'unexpected-workload'],
    [{ fresh: true }, 'unexpected-fresh'],
    [{ base_sha: 'f'.repeat(40) }, 'stale-evidence'],
    [{ head_sha: 'f'.repeat(40) }, 'stale-evidence'],
    [{ integrated_tree_sha: 'f'.repeat(40) }, 'stale-evidence'],
    [{ policy_fingerprint: 'f'.repeat(64) }, 'stale-policy'],
    [{ environment_fingerprint: 'f'.repeat(64) }, 'stale-environment'],
    [{ toolchain_fingerprint: 'f'.repeat(64) }, 'stale-toolchain'],
    [{ mandatory_checks: ['static', 'unit', 'security'] }, 'missing-mandatory']
  ]
  for (const [override, code] of mismatches) {
    const output = checkV2(t, receipt, { ...expected, ...override })
    assert.equal(output.code, 1)
    assert.equal(output.problems[0].code, code)
  }
})

test('v2 rejects level 1 and level 2 full receipts with reused checks', t => {
  const reusedEntry = {
    check: 'static',
    reason: 'cached',
    provenance: {
      receipt_fingerprint: RECEIPT_FP,
      base_sha: BASE_SHA,
      head_sha: HEAD_SHA,
      integrated_tree_sha: TREE_SHA,
      inputs_fingerprint: INPUTS_FP,
      policy_fingerprint: POLICY_FP,
      environment_fingerprint: ENV_FP,
      toolchain_fingerprint: TOOL_FP,
      recorded_at: '2026-01-01T00:00:00Z'
    }
  }
  for (const level of [1, 2] as const) {
    const base = makeFullResponse(level, false)
    const payload = {
      ...base,
      coverage: {
        ...base.coverage,
        executed: base.coverage.executed.filter(item => item.check !== 'static'),
        reused: [reusedEntry]
      }
    }
    const output = checkV2(t, payload)
    assert.equal(output.code, 1)
    assert.ok(output.problems.some((problem: { code: string }) => problem.code === 'unsupported-reuse'), JSON.stringify(output.problems))
  }
  const level2Incremental = {
    ...makeVerifyResponse(2),
    coverage: { ...makeVerifyResponse(2).coverage, mode: 'incremental' }
  }
  const incOutput = checkV2(t, level2Incremental)
  assert.equal(incOutput.code, 1)
  assert.ok(incOutput.problems.some((problem: { code: string }) => problem.code === 'invalid-level-mode'), JSON.stringify(incOutput.problems))
})

test('v2 rejects full-mode verify passes and full plans with omitted checks', t => {
  const policyFallback = {
    ...makeVerifyResponse(2),
    policy: {
      ...makeVerifyResponse(2).policy,
      policy_changed: true,
      requires_broader_verification: true
    },
    coverage: {
      mode: 'full',
      full_fallback: true,
      selected: ['static', 'unit'],
      executed: [
        { check: 'static', result: 'passed', duration_ms: 10 },
        { check: 'unit', result: 'passed', duration_ms: 20 }
      ],
      reused: [],
      omitted: [{ check: 'integration', reason: 'skipped' }],
      failed: []
    },
    reasons: [{ code: 'policy_changed', message: 'Policy changed, running full verification.' }]
  }
  const fallbackOutput = checkV2(t, policyFallback)
  assert.equal(fallbackOutput.code, 1)
  assert.ok(fallbackOutput.problems.some((problem: { code: string }) => problem.code === 'incomplete-full'), JSON.stringify(fallbackOutput.problems))

  const level1Verify = {
    ...makeVerifyResponse(1),
    coverage: {
      ...makeVerifyResponse(1).coverage,
      omitted: [{ check: 'integration', reason: 'skipped' }]
    }
  }
  const l1Output = checkV2(t, level1Verify)
  assert.equal(l1Output.code, 1)
  assert.ok(l1Output.problems.some((problem: { code: string }) => problem.code === 'incomplete-full'), JSON.stringify(l1Output.problems))

  const fullPlanWithOmission = {
    ...makePlanResponse(2),
    selection: {
      mode: 'full',
      full_fallback: true,
      selected: ['static', 'unit'],
      predicted_reuse: [],
      omitted: [{ check: 'integration', reason: 'skipped' }]
    },
    reasons: [{ code: 'unknown_path', message: 'Fallback to full plan.' }]
  }
  const planOutput = checkV2(t, fullPlanWithOmission)
  assert.equal(planOutput.code, 1)
  assert.ok(planOutput.problems.some((problem: { code: string }) => problem.code === 'incomplete-full'), JSON.stringify(planOutput.problems))
})
