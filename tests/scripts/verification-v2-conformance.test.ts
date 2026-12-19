import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const fixtureDir = join(root, 'tests', 'fixtures', 'verification-v2')
const manifestPath = join(fixtureDir, 'manifest.json')
const runnerPath = join(fixtureDir, 'runner.mjs')
const contractScript = join(root, 'tests', 'inputs', 'contract.ts')

const POLICY_FINGERPRINT = createHash('sha256').update('bstack-verification-v2-conformance-policy').digest('hex')

type ManifestScenario = {
  id: string
  file: string
  kind: string
  level: number | null
  operation: string
  expect: 'accept' | 'reject'
  error_category: string | null
  description: string
}

type Manifest = {
  schema_version: number
  contract: string
  runner: string
  levels: Record<string, string>
  scenarios: ManifestScenario[]
}

function git(repo: string, ...args: string[]) {
  const result = spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8' })
  assert.ifError(result.error)
  assert.equal(result.status, 0, result.stderr)
  return result.stdout.trim()
}

async function validateContract(workspace: string, payload: unknown, expected?: unknown) {
  const inputPath = join(workspace, `contract-${Date.now()}-${Math.random().toString(16).slice(2)}.json`)
  await writeFile(inputPath, JSON.stringify({ payload, expected }))
  const result = spawnSync(process.execPath, [
    contractScript,
    '--mode', 'verification-v2',
    '--workspace', workspace,
    '--input', inputPath,
    '--json'
  ], { encoding: 'utf8', env: { ...process.env, NODE_TEST_CONTEXT: undefined } })
  assert.ifError(result.error)
  assert.equal(result.stderr, '')
  return { exit: result.status, ...JSON.parse(result.stdout) }
}

async function invokeRunner(workspace: string, repo: string, request: unknown, flags: string[] = []) {
  const requestPath = join(workspace, `request-${Date.now()}-${Math.random().toString(16).slice(2)}.json`)
  await writeFile(requestPath, JSON.stringify(request))
  const result = spawnSync(process.execPath, [
    runnerPath,
    '--repo', repo,
    '--request', requestPath,
    ...flags
  ], { encoding: 'utf8', env: { ...process.env, NODE_TEST_CONTEXT: undefined } })
  assert.ifError(result.error)
  assert.equal(result.stderr, '', result.stderr)
  return { exit: result.status, response: JSON.parse(result.stdout) }
}

async function createDisposableRepo(t: import('node:test').TestContext) {
  const workspace = await mkdtemp(join(tmpdir(), 'bstack-v2-conformance-'))
  t.after(() => rm(workspace, { recursive: true, force: true }))
  const repo = join(workspace, 'repo')
  await mkdir(join(repo, 'src'), { recursive: true })
  await mkdir(join(repo, 'tests', 'unit'), { recursive: true })
  await mkdir(join(repo, 'tests', 'integration'), { recursive: true })

  await writeFile(join(repo, 'package.json'), `${JSON.stringify({
    name: 'v2-conformance-fixture',
    private: true,
    type: 'module',
    scripts: {
      validate: 'node --check src/math.mjs src/api.mjs && node --test tests/unit/math.test.mjs tests/integration/api.test.mjs'
    }
  }, null, 2)}\n`)
  await writeFile(join(repo, 'src/math.mjs'), 'export function add(a, b) { return a + b }\n')
  await writeFile(join(repo, 'src/api.mjs'), "import { add } from './math.mjs'\nexport function quote(a, b) { return add(a, b) }\n")
  await writeFile(join(repo, 'tests/unit/math.test.mjs'), `import test from 'node:test'
import assert from 'node:assert/strict'
import { add } from '../../src/math.mjs'

test('adds positive integers', () => {
  assert.equal(add(2, 3), 5)
})

test('adds zero', () => {
  assert.equal(add(7, 0), 7)
})
`)
  await writeFile(join(repo, 'tests/integration/api.test.mjs'), `import test from 'node:test'
import assert from 'node:assert/strict'
import { quote } from '../../src/api.mjs'

test('computes quote from math module', () => {
  assert.equal(quote(4, 6), 10)
})
`)

  git(repo, 'init', '-q')
  git(repo, 'add', '.')
  git(repo, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'Initial fixture')
  const baseSha = git(repo, 'rev-parse', 'HEAD')

  await writeFile(join(repo, 'src/math.mjs'), 'export function add(a, b) { return Number(a) + Number(b) }\n')
  git(repo, 'add', 'src/math.mjs')
  git(repo, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'Update math module')
  const headSha = git(repo, 'rev-parse', 'HEAD')
  const integratedTreeSha = git(repo, 'rev-parse', 'HEAD^{tree}')

  return {
    workspace,
    repo,
    revision: { base_sha: baseSha, head_sha: headSha, integrated_tree_sha: integratedTreeSha },
    policy: {
      policy_source: 'trusted_base' as const,
      policy_fingerprint: POLICY_FINGERPRINT,
      mandatory_checks: ['static'],
      protected_paths: ['package.json']
    }
  }
}

test('manifest lists valid and negative verification v2 fixtures matching contract outcomes', async t => {
  const workspace = await mkdtemp(join(tmpdir(), 'bstack-v2-manifest-'))
  t.after(() => rm(workspace, { recursive: true, force: true }))
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as Manifest
  assert.equal(manifest.schema_version, 2)
  assert.equal(manifest.runner, 'runner.mjs')
  assert.deepEqual(manifest.levels, { '1': 'basic', '2': 'selective', '3': 'incremental' })
  await stat(join(fixtureDir, manifest.runner))
  assert.ok(manifest.scenarios.length >= 20)

  for (const scenario of manifest.scenarios) {
    const filePath = join(fixtureDir, scenario.file)
    const payload = JSON.parse(await readFile(filePath, 'utf8'))
    const validation = await validateContract(workspace, payload)
    if (scenario.expect === 'accept') {
      assert.equal(validation.exit, 0, `${scenario.id}: ${JSON.stringify(validation.problems)}`)
      assert.equal(validation.status, 'passed', scenario.id)
    } else {
      assert.equal(validation.exit, 1, `${scenario.id} should be rejected`)
      assert.equal(validation.status, 'failed', scenario.id)
      assert.ok(Array.isArray(validation.problems) && validation.problems.length > 0, scenario.id)
    }
  }
})

test('simple v1 npm validate works unchanged alongside opt-in v2 capabilities and non-executing plan', async t => {
  const { workspace, repo, revision, policy } = await createDisposableRepo(t)

  const v1 = spawnSync('npm', ['run', '--silent', 'validate'], {
    cwd: repo,
    encoding: 'utf8',
    env: { ...process.env, NODE_TEST_CONTEXT: undefined }
  })
  assert.ifError(v1.error)
  assert.equal(v1.status, 0, v1.stderr)

  for (const [level, levelName, supportsReuse] of [
    [1, 'basic', false],
    [2, 'selective', false],
    [3, 'incremental', true]
  ] as const) {
    const cap = await invokeRunner(workspace, repo, {
      schema_version: 2,
      message_type: 'request',
      operation: 'capabilities',
      workload: 'default'
    }, ['--level', String(level)])
    assert.equal(cap.exit, 0)
    assert.equal(cap.response.level, level)
    assert.equal(cap.response.level_name, levelName)
    assert.equal(cap.response.supports_reuse, supportsReuse)
    const validated = await validateContract(workspace, cap.response, {
      operation: 'capabilities',
      message_type: 'response',
      workload: 'default'
    })
    assert.equal(validated.exit, 0, JSON.stringify(validated.problems))
  }

  const planCacheDir = join(workspace, 'plan-cache')
  const plan = await invokeRunner(workspace, repo, {
    schema_version: 2,
    message_type: 'request',
    operation: 'plan',
    workload: 'default',
    revision,
    policy,
    changed_paths: ['src/math.mjs']
  }, ['--level', '2', '--cache', planCacheDir])
  assert.equal(plan.exit, 0)
  assert.equal(plan.response.result, 'planned')
  assert.equal(plan.response.selection.mode, 'selective')
  assert.deepEqual(plan.response.selection.selected, ['static', 'unit'])
  assert.deepEqual(plan.response.selection.omitted, [{ check: 'integration', reason: 'unaffected' }])
  await assert.rejects(stat(planCacheDir), { code: 'ENOENT' })
  const validatedPlan = await validateContract(workspace, plan.response, {
    operation: 'plan',
    message_type: 'response',
    ...revision,
    policy_fingerprint: policy.policy_fingerprint,
    mandatory_checks: ['static']
  })
  assert.equal(validatedPlan.exit, 0, JSON.stringify(validatedPlan.problems))
})

test('level 1 full and verify execute all checks without reuse or omission', async t => {
  const { workspace, repo, revision, policy } = await createDisposableRepo(t)
  const expectedBase = {
    message_type: 'response',
    workload: 'default',
    ...revision,
    policy_fingerprint: policy.policy_fingerprint,
    mandatory_checks: ['static']
  }

  const fullRun = await invokeRunner(workspace, repo, {
    schema_version: 2,
    message_type: 'request',
    operation: 'full',
    fresh: true,
    workload: 'default',
    revision,
    policy
  }, ['--level', '1'])
  assert.equal(fullRun.exit, 0)
  assert.equal(fullRun.response.result, 'passed')
  assert.equal(fullRun.response.coverage.mode, 'full')
  assert.deepEqual(fullRun.response.coverage.selected, ['static', 'unit', 'integration'])
  assert.equal(fullRun.response.coverage.executed.length, 3)
  assert.deepEqual(fullRun.response.coverage.reused, [])
  assert.deepEqual(fullRun.response.coverage.omitted, [])
  const validatedFull = await validateContract(workspace, fullRun.response, { ...expectedBase, operation: 'full', fresh: true })
  assert.equal(validatedFull.exit, 0, JSON.stringify(validatedFull.problems))

  const verifyRun = await invokeRunner(workspace, repo, {
    schema_version: 2,
    message_type: 'request',
    operation: 'verify',
    workload: 'default',
    revision,
    policy,
    changed_paths: ['src/math.mjs']
  }, ['--level', '1'])
  assert.equal(verifyRun.exit, 0)
  assert.equal(verifyRun.response.coverage.mode, 'full')
  assert.equal(verifyRun.response.coverage.executed.length, 3)
  assert.deepEqual(verifyRun.response.coverage.reused, [])
  assert.deepEqual(verifyRun.response.coverage.omitted, [])
  const validatedVerify = await validateContract(workspace, verifyRun.response, { ...expectedBase, operation: 'verify' })
  assert.equal(validatedVerify.exit, 0, JSON.stringify(validatedVerify.problems))
})

test('level 2 selective verify prunes unaffected checks and falls back safely on unknown path or policy change', async t => {
  const { workspace, repo, revision, policy } = await createDisposableRepo(t)
  const expectedBase = {
    operation: 'verify',
    message_type: 'response',
    workload: 'default',
    ...revision,
    policy_fingerprint: policy.policy_fingerprint,
    mandatory_checks: ['static']
  }

  const selective = await invokeRunner(workspace, repo, {
    schema_version: 2,
    message_type: 'request',
    operation: 'verify',
    workload: 'default',
    revision,
    policy,
    changed_paths: ['src/math.mjs']
  }, ['--level', '2'])
  assert.equal(selective.exit, 0)
  assert.equal(selective.response.coverage.mode, 'selective')
  assert.equal(selective.response.coverage.full_fallback, false)
  assert.deepEqual(selective.response.coverage.selected, ['static', 'unit'])
  assert.deepEqual(selective.response.coverage.omitted, [{ check: 'integration', reason: 'unaffected' }])
  assert.equal((await validateContract(workspace, selective.response, expectedBase)).exit, 0)

  const unknownFallback = await invokeRunner(workspace, repo, {
    schema_version: 2,
    message_type: 'request',
    operation: 'verify',
    workload: 'default',
    revision,
    policy,
    changed_paths: ['unknown.txt']
  }, ['--level', '2'])
  assert.equal(unknownFallback.exit, 0)
  assert.equal(unknownFallback.response.coverage.mode, 'full')
  assert.equal(unknownFallback.response.coverage.full_fallback, true)
  assert.deepEqual(unknownFallback.response.coverage.selected, ['static', 'unit', 'integration'])
  assert.deepEqual(unknownFallback.response.coverage.omitted, [])
  assert.equal((await validateContract(workspace, unknownFallback.response, expectedBase)).exit, 0)

  const policyFallback = await invokeRunner(workspace, repo, {
    schema_version: 2,
    message_type: 'request',
    operation: 'verify',
    workload: 'default',
    revision,
    policy,
    changed_paths: ['src/math.mjs']
  }, ['--level', '2', '--policy-changed'])
  assert.equal(policyFallback.exit, 0)
  assert.equal(policyFallback.response.policy.policy_changed, true)
  assert.equal(policyFallback.response.policy.requires_broader_verification, true)
  assert.equal(policyFallback.response.coverage.mode, 'full')
  assert.equal(policyFallback.response.coverage.full_fallback, true)
  assert.equal(policyFallback.response.coverage.executed.length, 3)
  assert.equal((await validateContract(workspace, policyFallback.response, expectedBase)).exit, 0)
})

test('level 3 incremental verify reuses matching checks with provenance and fresh bypasses reuse', async t => {
  const { workspace, repo, revision, policy } = await createDisposableRepo(t)
  const cacheDir = join(workspace, 'cache')
  const verifyRequest = {
    schema_version: 2,
    message_type: 'request',
    operation: 'verify',
    workload: 'default',
    revision,
    policy,
    changed_paths: ['src/math.mjs']
  }

  const cold = await invokeRunner(workspace, repo, verifyRequest, ['--level', '3', '--cache', cacheDir])
  assert.equal(cold.exit, 0)
  assert.equal(cold.response.coverage.executed.length, 2)
  assert.equal(cold.response.coverage.reused.length, 0)
  assert.equal((await validateContract(workspace, cold.response, { operation: 'verify', ...revision })).exit, 0)

  const warm = await invokeRunner(workspace, repo, verifyRequest, ['--level', '3', '--cache', cacheDir])
  assert.equal(warm.exit, 0)
  assert.equal(warm.response.coverage.mode, 'incremental')
  assert.equal(warm.response.coverage.executed.length, 0)
  assert.equal(warm.response.coverage.reused.length, 2)
  for (const reused of warm.response.coverage.reused) {
    assert.equal(reused.reason, 'matching_input_and_policy_fingerprints')
    assert.equal(reused.provenance.receipt_fingerprint, cold.response.fingerprints.receipt_fingerprint)
    assert.equal(reused.provenance.inputs_fingerprint, warm.response.fingerprints.inputs_fingerprint)
    assert.equal(reused.provenance.policy_fingerprint, warm.response.fingerprints.policy_fingerprint)
  }
  assert.equal((await validateContract(workspace, warm.response, { operation: 'verify', ...revision })).exit, 0)

  const freshVerify = await invokeRunner(workspace, repo, { ...verifyRequest, fresh: true }, ['--level', '3', '--cache', cacheDir])
  assert.equal(freshVerify.exit, 0)
  assert.equal(freshVerify.response.fresh, true)
  assert.equal(freshVerify.response.coverage.executed.length, 2)
  assert.deepEqual(freshVerify.response.coverage.reused, [])
  assert.equal((await validateContract(workspace, freshVerify.response, { operation: 'verify', fresh: true, ...revision })).exit, 0)

  const freshFull = await invokeRunner(workspace, repo, {
    schema_version: 2,
    message_type: 'request',
    operation: 'full',
    fresh: true,
    workload: 'default',
    revision,
    policy
  }, ['--level', '3', '--cache', cacheDir])
  assert.equal(freshFull.exit, 0)
  assert.equal(freshFull.response.coverage.mode, 'full')
  assert.equal(freshFull.response.coverage.executed.length, 3)
  assert.deepEqual(freshFull.response.coverage.reused, [])
  assert.deepEqual(freshFull.response.coverage.omitted, [])
  assert.equal((await validateContract(workspace, freshFull.response, { operation: 'full', fresh: true, ...revision })).exit, 0)
})

test('seeded real fault and empty suite propagate structured failures and seeded invalid passes are rejected', async t => {
  const { workspace, repo, revision, policy } = await createDisposableRepo(t)

  await writeFile(join(repo, 'src/math.mjs'), 'export function add(a, b) { return a - b }\n')
  const failedVerify = await invokeRunner(workspace, repo, {
    schema_version: 2,
    message_type: 'request',
    operation: 'verify',
    workload: 'default',
    revision,
    policy,
    changed_paths: ['src/math.mjs']
  }, ['--level', '2'])
  assert.equal(failedVerify.exit, 1)
  assert.equal(failedVerify.response.result, 'failed')
  assert.deepEqual(failedVerify.response.coverage.failed, ['unit'])
  assert.equal((await validateContract(workspace, failedVerify.response, { operation: 'verify', ...revision })).exit, 0)

  const failedFull = await invokeRunner(workspace, repo, {
    schema_version: 2,
    message_type: 'request',
    operation: 'full',
    workload: 'default',
    revision,
    policy
  }, ['--level', '1'])
  assert.equal(failedFull.exit, 1)
  assert.equal(failedFull.response.result, 'failed')
  assert.ok(failedFull.response.coverage.failed.includes('unit'))
  assert.equal((await validateContract(workspace, failedFull.response, { operation: 'full', ...revision })).exit, 0)

  await writeFile(join(repo, 'src/math.mjs'), 'export function add(a, b) { return a + b }\n')
  await writeFile(join(repo, 'tests/unit/math.test.mjs'), 'export const empty = true\n')
  const emptySuite = await invokeRunner(workspace, repo, {
    schema_version: 2,
    message_type: 'request',
    operation: 'verify',
    workload: 'default',
    revision,
    policy,
    changed_paths: ['src/math.mjs']
  }, ['--level', '2'])
  assert.equal(emptySuite.exit, 1)
  assert.equal(emptySuite.response.result, 'failed')
  assert.deepEqual(emptySuite.response.coverage.failed, ['unit'])
  assert.equal((await validateContract(workspace, emptySuite.response, { operation: 'verify', ...revision })).exit, 0)

  await writeFile(join(repo, 'tests/unit/math.test.mjs'), `import test from 'node:test'
import assert from 'node:assert/strict'
import { add } from '../../src/math.mjs'

test('adds positive integers', () => {
  assert.equal(add(2, 3), 5)
})
`)

  const invalidCases: Array<[string, Record<string, unknown>, string[], string]> = [
    ['untrusted-pass', { schema_version: 2, message_type: 'request', operation: 'verify', workload: 'default', revision, policy, changed_paths: ['src/math.mjs'] }, ['--level', '2'], 'untrusted-pass'],
    ['fresh-with-reuse', { schema_version: 2, message_type: 'request', operation: 'verify', fresh: true, workload: 'default', revision, policy, changed_paths: ['src/math.mjs'] }, ['--level', '3'], 'fresh-reuse-violation'],
    ['stale-provenance', { schema_version: 2, message_type: 'request', operation: 'verify', workload: 'default', revision, policy, changed_paths: ['src/math.mjs'] }, ['--level', '3'], 'stale-reuse-provenance'],
    ['omitted-mandatory', { schema_version: 2, message_type: 'request', operation: 'verify', workload: 'default', revision, policy, changed_paths: ['src/math.mjs'] }, ['--level', '2'], 'missing-mandatory'],
    ['full-with-omission', { schema_version: 2, message_type: 'request', operation: 'full', fresh: true, workload: 'default', revision, policy }, ['--level', '1'], 'incomplete-full'],
    ['plan-claims-pass', { schema_version: 2, message_type: 'request', operation: 'plan', workload: 'default', revision, policy, changed_paths: ['src/math.mjs'] }, ['--level', '2'], 'invalid-enum']
  ]

  for (const [kind, request, flags, expectedCode] of invalidCases) {
    const seeded = await invokeRunner(workspace, repo, request, [...flags, '--seed-invalid', kind])
    assert.equal(seeded.exit, 0, kind)
    const validated = await validateContract(workspace, seeded.response)
    assert.equal(validated.exit, 1, `${kind} should be rejected`)
    assert.equal(validated.status, 'failed', kind)
    assert.ok(validated.problems.some((problem: { code: string }) => problem.code === expectedCode), `${kind}: ${JSON.stringify(validated.problems)}`)
  }
})
