import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const fixtureDir = join(root, 'tests', 'fixtures', 'verification-v2')
const manifestPath = join(fixtureDir, 'manifest.json')
const runnerPath = join(fixtureDir, 'runner.mjs')
const contractScript = join(root, 'tests', 'inputs', 'contract.ts')

const POLICY_FINGERPRINT = createHash('sha256').update('bstack-verification-v2-conformance-policy').digest('hex')

type ManifestScenario = {
  id: string; file: string; kind: string; level: number | null; operation: string
  expect: 'accept' | 'reject'; error_category: string | null; description: string
}
type Manifest = {
  schema_version: number; contract: string; runner: string
  levels: Record<string, string>; scenarios: ManifestScenario[]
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
  const result = spawnSync(process.execPath, [contractScript, '--mode', 'verification-v2', '--workspace', workspace, '--input', inputPath, '--json'], { encoding: 'utf8', env: { ...process.env, NODE_TEST_CONTEXT: undefined } })
  assert.ifError(result.error)
  assert.equal(result.stderr, '')
  return { exit: result.status, ...JSON.parse(result.stdout) }
}

async function invokeRunner(workspace: string, repo: string, request: unknown, flags: string[] = []) {
  const requestPath = join(workspace, `request-${Date.now()}-${Math.random().toString(16).slice(2)}.json`)
  await writeFile(requestPath, JSON.stringify(request))
  const result = spawnSync(process.execPath, [runnerPath, '--repo', repo, '--request', requestPath, ...flags], { encoding: 'utf8', env: { ...process.env, NODE_TEST_CONTEXT: undefined } })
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

const scenarioManifest = JSON.parse(readFileSync(join(fixtureDir, 'scenarios-manifest.json'), 'utf8'))
const ac1 = JSON.parse(readFileSync(join(fixtureDir, 'scenarios', 'ac1-change-matrix.json'), 'utf8'))
const oracle = await import(pathToFileURL(join(fixtureDir, scenarioManifest.oracle)).href) as {
  validatePlan: (payload: unknown, context?: Record<string, unknown>) => { ok: boolean; diagnostics: { code: string; path: string; message: string; fix: string }[] }
  validateReceipt: (receipt: unknown, context?: Record<string, unknown>) => { ok: boolean; diagnostics: { code: string; path: string; message: string; fix: string }[] }
  checkLandedSchemaStatus: (rootDir: string) => { landed: boolean; path: string; schema_version: number | null }
}

type Mutation = { path: string; content: string }
type Scenario = (typeof ac1.scenarios)[number]

function gitMatrix(cwd: string, ...args: string[]) {
  const res = spawnSync('git', args, { cwd, encoding: 'utf8' })
  assert.equal(res.status, 0, `git ${args.join(' ')} failed: ${res.stderr}`)
  return res.stdout.trim()
}

function createDisposableProject(t: import('node:test').TestContext) {
  const workspace = mkdtempSync(join(tmpdir(), 'bstack-v2-ac1-'))
  t.after(() => rmSync(workspace, { recursive: true, force: true }))
  const projectDir = join(workspace, 'project')
  const cacheDir = join(workspace, 'cache')
  const trustedPolicyPath = join(workspace, 'trusted-policy.json')
  cpSync(join(fixtureDir, scenarioManifest.disposable_project.directory), projectDir, { recursive: true })
  cpSync(join(projectDir, 'verification.policy.json'), trustedPolicyPath)
  gitMatrix(projectDir, 'init', '-q', '-b', 'main')
  gitMatrix(projectDir, 'config', 'user.name', 'Conformance Fixture')
  gitMatrix(projectDir, 'config', 'user.email', 'conformance@example.invalid')
  gitMatrix(projectDir, 'config', 'commit.gpgsign', 'false')
  gitMatrix(projectDir, 'add', '.')
  gitMatrix(projectDir, 'commit', '-qm', 'base')
  const baseSha = gitMatrix(projectDir, 'rev-parse', 'HEAD')
  return { workspace, projectDir, cacheDir, trustedPolicyPath, baseSha }
}

function applyMutations(projectDir: string, mutations: Mutation[], message: string) {
  for (const mutation of mutations) {
    const target = join(projectDir, ...mutation.path.split('/'))
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, mutation.content, 'utf8')
  }
  gitMatrix(projectDir, 'add', '.')
  const status = gitMatrix(projectDir, 'status', '--porcelain')
  gitMatrix(projectDir, ...(status.length > 0 ? ['commit', '-qm', message] : ['commit', '--allow-empty', '-qm', message]))
  return gitMatrix(projectDir, 'rev-parse', 'HEAD')
}

function readExecLog(logPath: string) {
  if (!existsSync(logPath)) return [] as string[]
  return readFileSync(logPath, 'utf8').split('\n').filter(Boolean).map(line => (JSON.parse(line) as { check: string }).check)
}

function runCli(projectDir: string, workspace: string, args: string[], envOverrides: Record<string, string> = {}) {
  const execLog = join(workspace, `exec-${Date.now()}-${Math.random().toString(16).slice(2)}.jsonl`)
  const res = spawnSync(process.execPath, [join(projectDir, 'verify-cli.mjs'), ...args], { cwd: projectDir, encoding: 'utf8', env: { ...process.env, VERIFY_EXEC_LOG: execLog, ...envOverrides } })
  assert.ifError(res.error)
  assert.equal(res.stderr, '', `unexpected stderr: ${res.stderr}`)
  return { exit: res.status ?? 1, payload: JSON.parse(res.stdout), observedExecutions: readExecLog(execLog) }
}

function scenarioById(id: string): Scenario {
  const found = ac1.scenarios.find((entry: Scenario) => entry.id === id)
  assert.ok(found, `missing scenario ${id}`)
  return found
}

test('scenarios-manifest declares portable v2 metadata, levels, operations, and schema reconciliation target', () => {
  assert.equal(scenarioManifest.protocol, 'bstack-verification-v2')
  assert.equal(scenarioManifest.schema_version, 2)
  assert.equal(scenarioManifest.schema_reconciliation_target, 'skills/verification/schemas/verification-v2.schema.json')
  assert.deepEqual(scenarioManifest.operations, ['capabilities', 'plan', 'verify', 'full'])
  assert.deepEqual(scenarioManifest.fresh_override_operations, ['verify', 'full'])
  assert.deepEqual(scenarioManifest.levels, { '1': 'basic', '2': 'selective', '3': 'incremental' })
  assert.equal(scenarioManifest.measurement_baseline.prior_report_id, '1af52c10')
  assert.equal(scenarioManifest.measurement_baseline.prior_validations, 1177)
  assert.equal(scenarioManifest.measurement_baseline.prior_apparent_repeats, 50)
  assert.equal(scenarioManifest.measurement_baseline.extrapolate_savings, false)
  const status = oracle.checkLandedSchemaStatus(root)
  assert.equal(status.landed, true)
  assert.ok(status.path.endsWith(join('skills', 'verification', 'schemas', 'verification-v2.schema.json')))
})

test('capabilities reports levels 1 basic, 2 selective, and 3 incremental with snake_case operation discriminator', t => {
  const { workspace, projectDir } = createDisposableProject(t)
  const cases = [
    [1, 'basic', ['capabilities', 'full'], false],
    [2, 'selective', ['capabilities', 'plan', 'verify', 'full'], false],
    [3, 'incremental', ['capabilities', 'plan', 'verify', 'full'], true]
  ] as const
  for (const [level, levelName, operations, supportsReuse] of cases) {
    const res = runCli(projectDir, workspace, ['capabilities', '--level', String(level)])
    assert.equal(res.exit, 0)
    assert.equal(res.observedExecutions.length, 0)
    assert.equal(res.payload.schema_version, 2)
    assert.equal(res.payload.operation, 'capabilities')
    assert.equal(res.payload.level, level)
    assert.equal(res.payload.level_name, levelName)
    assert.deepEqual(res.payload.supported_operations, operations)
    assert.equal(res.payload.supports_fresh, true)
    assert.equal(res.payload.supports_reuse, supportsReuse)
  }
})

for (const id of ['isolated_feature', 'shared_dependency', 'changed_fixture', 'unmapped_file', 'policy_change_trusted_broader_checks']) {
  test(`AC-1 ${id}: positive matches fresh full and seeded negative catches fault and rejects unsafe under-selection`, t => {
    const scenario = scenarioById(id)
    const { workspace, projectDir, cacheDir, trustedPolicyPath, baseSha } = createDisposableProject(t)

    const headSha = applyMutations(projectDir, scenario.mutations, `positive ${id}`)
    const planRes = runCli(projectDir, workspace, [
      'plan', '--base', baseSha, '--head', headSha, '--cache', cacheDir, '--trusted-policy', trustedPolicyPath
    ])
    assert.equal(planRes.exit, 0)
    assert.equal(planRes.observedExecutions.length, 0)
    const planVerdict = oracle.validatePlan(planRes.payload, {
      observedExecutions: planRes.observedExecutions,
      requiredChecks: scenario.positive.required_checks,
      excludedChecks: scenario.positive.excluded_checks,
      requireFullFallback: Boolean(scenario.positive.require_full_fallback)
    })
    assert.equal(planVerdict.ok, true, JSON.stringify(planVerdict.diagnostics))

    const verifyRes = runCli(projectDir, workspace, [
      'verify', '--base', baseSha, '--head', headSha, '--cache', cacheDir, '--trusted-policy', trustedPolicyPath
    ])
    assert.equal(verifyRes.exit, 0)
    assert.equal(verifyRes.payload.result, 'passed')

    const freshFullRes = runCli(projectDir, workspace, [
      'full', '--base', baseSha, '--head', headSha, '--fresh', '--trusted-policy', trustedPolicyPath
    ])
    assert.equal(freshFullRes.exit, 0)
    assert.equal(freshFullRes.payload.result, 'passed')

    const verdict = oracle.validateReceipt(verifyRes.payload, {
      expectedOperation: 'verify',
      expectedBaseSha: baseSha,
      expectedHeadSha: headSha,
      requireCleanTree: true,
      allChecks: scenarioManifest.disposable_project.all_checks,
      trustedMandatory: scenario.positive.trusted_mandatory ?? scenarioManifest.disposable_project.mandatory_checks,
      requiredChecks: scenario.positive.required_checks,
      requireFullFallback: Boolean(scenario.positive.require_full_fallback),
      observedExecutions: verifyRes.observedExecutions,
      freshFullResult: freshFullRes.payload.result
    })
    assert.equal(verdict.ok, true, JSON.stringify(verdict.diagnostics))

    for (const excluded of scenario.positive.excluded_checks ?? []) {
      assert.equal(verifyRes.payload.coverage.executed.includes(excluded), false, `${id} should not execute unrelated ${excluded}`)
    }

    const negHeadSha = applyMutations(projectDir, scenario.seeded_negative.mutations, `negative ${id}`)
    const negVerify = runCli(projectDir, workspace, [
      'verify', '--base', baseSha, '--head', negHeadSha, '--cache', cacheDir, '--trusted-policy', trustedPolicyPath
    ])
    const negFull = runCli(projectDir, workspace, [
      'full', '--base', baseSha, '--head', negHeadSha, '--fresh', '--trusted-policy', trustedPolicyPath
    ])
    assert.equal(negVerify.exit, 1)
    assert.equal(negVerify.payload.result, 'failed')
    assert.equal(negFull.exit, 1)
    assert.equal(negFull.payload.result, 'failed')
    assert.ok(negVerify.payload.coverage.failed.includes(scenario.seeded_negative.expected_failing_check))

    const broken = structuredClone(verifyRes.payload)
    if (scenario.seeded_negative.unsafe_omit_check) {
      const omitted = scenario.seeded_negative.unsafe_omit_check
      broken.coverage.selected = broken.coverage.selected.filter((name: string) => name !== omitted)
      broken.coverage.executed = broken.coverage.executed.filter((name: string) => name !== omitted)
    } else {
      broken.coverage.full_fallback = false
      broken.coverage.mode = 'selective'
    }
    const rejected = oracle.validateReceipt(broken, {
      expectedOperation: 'verify',
      expectedBaseSha: baseSha,
      expectedHeadSha: headSha,
      allChecks: scenarioManifest.disposable_project.all_checks,
      trustedMandatory: scenario.positive.trusted_mandatory ?? scenarioManifest.disposable_project.mandatory_checks,
      requiredChecks: scenario.positive.required_checks,
      requireFullFallback: Boolean(scenario.positive.require_full_fallback)
    })
    assert.equal(rejected.ok, false)
    assert.ok(
      rejected.diagnostics.some(d => d.code === scenario.seeded_negative.expected_rejection_code),
      JSON.stringify(rejected.diagnostics)
    )
  })
}

test('AC-1 identical_request: repeat level-3 verify reuses verified passing receipt and rejects forged reuse', t => {
  const scenario = scenarioById('identical_request')
  const { workspace, projectDir, cacheDir, baseSha } = createDisposableProject(t)
  const headSha = applyMutations(projectDir, scenario.mutations, 'identical request change')

  const coldPlan = runCli(projectDir, workspace, ['plan', '--base', baseSha, '--head', headSha, '--cache', cacheDir])
  assert.equal(coldPlan.exit, 0)
  assert.deepEqual(coldPlan.observedExecutions, [])
  assert.deepEqual(coldPlan.payload.prediction.reusable_candidates, [])

  const first = runCli(projectDir, workspace, ['verify', '--base', baseSha, '--head', headSha, '--cache', cacheDir])
  assert.equal(first.exit, 0)
  assert.deepEqual(first.payload.coverage.reused, [])
  assert.deepEqual(first.observedExecutions, ['lint', 'core', 'alpha'])

  const warmPlan = runCli(projectDir, workspace, ['plan', '--base', baseSha, '--head', headSha, '--cache', cacheDir])
  assert.equal(warmPlan.exit, 0)
  assert.deepEqual(warmPlan.observedExecutions, [])
  const warmPlanVerdict = oracle.validatePlan(warmPlan.payload, {
    observedExecutions: warmPlan.observedExecutions,
    requiredChecks: scenario.positive.required_checks
  })
  assert.equal(warmPlanVerdict.ok, true, JSON.stringify(warmPlanVerdict.diagnostics))
  assert.deepEqual(warmPlan.payload.prediction.reusable_candidates, ['lint', 'core', 'alpha'])

  const second = runCli(projectDir, workspace, ['verify', '--base', baseSha, '--head', headSha, '--cache', cacheDir])
  assert.equal(second.exit, 0)
  assert.deepEqual(second.observedExecutions, [])
  assert.deepEqual(second.payload.coverage.executed, [])
  assert.deepEqual(second.payload.coverage.reused, ['lint', 'core', 'alpha'])
  assert.equal(second.payload.provenance.reused_from, first.payload.provenance.receipt_id)

  const freshFull = runCli(projectDir, workspace, ['full', '--base', baseSha, '--head', headSha, '--fresh'])
  assert.equal(freshFull.exit, 0)

  const priorReceipts = new Map([[first.payload.provenance.receipt_id, first.payload]])
  const valid = oracle.validateReceipt(second.payload, {
    expectedOperation: 'verify',
    expectedBaseSha: baseSha,
    expectedHeadSha: headSha,
    requireCleanTree: true,
    trustedMandatory: scenarioManifest.disposable_project.mandatory_checks,
    requiredChecks: scenario.positive.required_checks,
    observedExecutions: second.observedExecutions,
    freshFullResult: freshFull.payload.result,
    priorReceipts
  })
  assert.equal(valid.ok, true, JSON.stringify(valid.diagnostics))

  const forged = structuredClone(second.payload)
  forged.provenance.reused_from = 'unknown-receipt-id'
  const rejected = oracle.validateReceipt(forged, { priorReceipts })
  assert.equal(rejected.ok, false)
  assert.ok(rejected.diagnostics.some(d => d.code === scenario.seeded_negative.expected_rejection_code))
})

test('AC-1 changed_environment: environment change invalidates reuse and catches environment-sensitive fault', t => {
  const scenario = scenarioById('changed_environment')
  const { workspace, projectDir, cacheDir, baseSha } = createDisposableProject(t)
  const headSha = applyMutations(projectDir, scenario.mutations, 'env change base')

  const defaultRun = runCli(projectDir, workspace, ['verify', '--base', baseSha, '--head', headSha, '--cache', cacheDir], scenario.positive.initial_env)
  assert.equal(defaultRun.exit, 0)
  assert.ok(defaultRun.observedExecutions.length > 0)

  const strictRun = runCli(projectDir, workspace, ['verify', '--base', baseSha, '--head', headSha, '--cache', cacheDir], scenario.positive.changed_env)
  assert.equal(strictRun.exit, 0)
  assert.deepEqual(strictRun.payload.coverage.reused, [])
  assert.deepEqual(strictRun.observedExecutions, strictRun.payload.coverage.executed)
  assert.notEqual(strictRun.payload.environment.digest, defaultRun.payload.environment.digest)
  const strictVerdict = oracle.validateReceipt(strictRun.payload, {
    expectedOperation: 'verify',
    expectedBaseSha: baseSha,
    expectedHeadSha: headSha,
    requireCleanTree: true,
    trustedMandatory: scenarioManifest.disposable_project.mandatory_checks,
    requiredChecks: scenario.positive.required_checks,
    observedExecutions: strictRun.observedExecutions
  })
  assert.equal(strictVerdict.ok, true, JSON.stringify(strictVerdict.diagnostics))

  const staleReuse = structuredClone(strictRun.payload)
  staleReuse.coverage.executed = []
  staleReuse.coverage.reused = [...strictRun.payload.coverage.selected]
  staleReuse.provenance.reused_from = defaultRun.payload.provenance.receipt_id
  const priorReceipts = new Map([[defaultRun.payload.provenance.receipt_id, defaultRun.payload]])
  const rejected = oracle.validateReceipt(staleReuse, { priorReceipts })
  assert.equal(rejected.ok, false)
  assert.ok(rejected.diagnostics.some(d => d.code === scenario.seeded_negative.expected_rejection_code))

  const defectHead = applyMutations(projectDir, scenario.seeded_negative.mutations, 'seed strict env defect')
  const defectDefault = runCli(projectDir, workspace, ['verify', '--base', baseSha, '--head', defectHead, '--cache', cacheDir], scenario.positive.initial_env)
  assert.equal(defectDefault.exit, 0)
  const defectStrict = runCli(projectDir, workspace, ['verify', '--base', baseSha, '--head', defectHead, '--cache', cacheDir], scenario.seeded_negative.changed_env)
  assert.equal(defectStrict.exit, 1)
  assert.equal(defectStrict.payload.result, 'failed')
  assert.ok(defectStrict.payload.coverage.failed.includes(scenario.seeded_negative.expected_failing_check))
})

test('AC-1 explicit_fresh: fresh boolean override bypasses reuse on verify and full and rejects ignored fresh', t => {
  const scenario = scenarioById('explicit_fresh')
  const { workspace, projectDir, cacheDir, baseSha } = createDisposableProject(t)
  const headSha = applyMutations(projectDir, scenario.mutations, 'explicit fresh')

  const warm = runCli(projectDir, workspace, ['verify', '--base', baseSha, '--head', headSha, '--cache', cacheDir])
  assert.equal(warm.exit, 0)

  for (const op of scenario.positive.operations) {
    const freshRes = runCli(projectDir, workspace, [op, '--base', baseSha, '--head', headSha, '--fresh', '--cache', cacheDir])
    assert.equal(freshRes.exit, 0)
    assert.equal(freshRes.payload.provenance.fresh, true)
    assert.deepEqual(freshRes.payload.coverage.reused, [])
    assert.deepEqual(freshRes.observedExecutions, freshRes.payload.coverage.executed)
    const valid = oracle.validateReceipt(freshRes.payload, {
      expectedOperation: op,
      expectedBaseSha: baseSha,
      expectedHeadSha: headSha,
      requireFresh: true,
      allChecks: scenarioManifest.disposable_project.all_checks,
      observedExecutions: freshRes.observedExecutions
    })
    assert.equal(valid.ok, true, JSON.stringify(valid.diagnostics))
  }

  const ignoredFresh = structuredClone(warm.payload)
  ignoredFresh.coverage.executed = []
  ignoredFresh.coverage.reused = [...warm.payload.coverage.selected]
  ignoredFresh.provenance.fresh = true
  ignoredFresh.provenance.reused_from = warm.payload.provenance.receipt_id
  const rejected = oracle.validateReceipt(ignoredFresh, { requireFresh: true })
  assert.equal(rejected.ok, false)
  assert.ok(rejected.diagnostics.some(d => d.code === scenario.seeded_negative.expected_rejection_code))
})

test('AC-1 deliberate_defect: clean control passes, defective revision fails both verify and fresh full, suppressed pass rejected', t => {
  const scenario = scenarioById('deliberate_defect')
  const { workspace, projectDir, cacheDir, baseSha } = createDisposableProject(t)

  const cleanVerify = runCli(projectDir, workspace, ['verify', '--base', baseSha, '--head', baseSha, '--cache', cacheDir])
  assert.equal(cleanVerify.exit, 0)
  assert.equal(cleanVerify.payload.result, 'passed')
  const cleanVerdict = oracle.validateReceipt(cleanVerify.payload, {
    expectedOperation: 'verify',
    expectedBaseSha: baseSha,
    expectedHeadSha: baseSha,
    requireCleanTree: true,
    trustedMandatory: scenarioManifest.disposable_project.mandatory_checks,
    observedExecutions: cleanVerify.observedExecutions
  })
  assert.equal(cleanVerdict.ok, true, JSON.stringify(cleanVerdict.diagnostics))

  const defectHead = applyMutations(projectDir, scenario.mutations, 'deliberate beta defect')
  const defectVerify = runCli(projectDir, workspace, ['verify', '--base', baseSha, '--head', defectHead, '--cache', cacheDir])
  const defectFull = runCli(projectDir, workspace, ['full', '--base', baseSha, '--head', defectHead, '--fresh'])
  assert.equal(defectVerify.exit, 1)
  assert.equal(defectVerify.payload.result, 'failed')
  assert.equal(defectFull.exit, 1)
  assert.equal(defectFull.payload.result, 'failed')
  assert.ok(defectVerify.payload.coverage.failed.includes(scenario.positive.expected_failing_check))

  const forgedPass = structuredClone(defectVerify.payload)
  forgedPass.result = 'passed'
  forgedPass.coverage.failed = []
  const rejected = oracle.validateReceipt(forgedPass, { freshFullResult: defectFull.payload.result })
  assert.equal(rejected.ok, false)
  assert.ok(rejected.diagnostics.some(d => d.code === scenario.seeded_negative.expected_rejection_code))
})

test('AC-1 unrelated_main_update: merged branch passes after unrelated main commit and rejects pre-merge stale receipt', t => {
  const scenario = scenarioById('unrelated_main_update')
  const { workspace, projectDir, cacheDir, baseSha } = createDisposableProject(t)

  gitMatrix(projectDir, 'checkout', '-qb', 'feature')
  const branchSha = applyMutations(projectDir, scenario.branch_mutations, 'feature alpha tweak')
  const preMerge = runCli(projectDir, workspace, ['verify', '--base', baseSha, '--head', branchSha, '--cache', cacheDir])
  assert.equal(preMerge.exit, 0)

  gitMatrix(projectDir, 'checkout', '-q', 'main')
  const newMainSha = applyMutations(projectDir, scenario.main_mutations, 'unrelated docs on main')

  gitMatrix(projectDir, 'checkout', '-q', 'feature')
  gitMatrix(projectDir, 'merge', '--no-edit', '-q', 'main')
  const mergedHead = gitMatrix(projectDir, 'rev-parse', 'HEAD')

  const mergedVerify = runCli(projectDir, workspace, ['verify', '--base', newMainSha, '--head', mergedHead, '--cache', cacheDir])
  const mergedFull = runCli(projectDir, workspace, ['full', '--base', newMainSha, '--head', mergedHead, '--fresh'])
  assert.equal(mergedVerify.exit, 0)
  assert.equal(mergedFull.exit, 0)
  const valid = oracle.validateReceipt(mergedVerify.payload, {
    expectedBaseSha: newMainSha,
    expectedHeadSha: mergedHead,
    requiredChecks: scenario.positive.required_checks,
    observedExecutions: mergedVerify.observedExecutions,
    freshFullResult: mergedFull.payload.result
  })
  assert.equal(valid.ok, true, JSON.stringify(valid.diagnostics))

  const stale = oracle.validateReceipt(preMerge.payload, {
    expectedBaseSha: newMainSha,
    expectedHeadSha: mergedHead
  })
  assert.equal(stale.ok, false)
  assert.ok(stale.diagnostics.some(d => d.code === scenario.seeded_negative.expected_rejection_code))
})

test('AC-1 interacting_main_update: compatible merge passes and breaking main-branch interaction is caught on merged head', t => {
  const scenario = scenarioById('interacting_main_update')

  const clean = createDisposableProject(t)
  gitMatrix(clean.projectDir, 'checkout', '-qb', 'feature')
  applyMutations(clean.projectDir, scenario.branch_mutations, 'feature passes options arg')
  gitMatrix(clean.projectDir, 'checkout', '-q', 'main')
  const cleanMain = applyMutations(clean.projectDir, scenario.main_mutations_clean, 'compatible shared update')
  gitMatrix(clean.projectDir, 'checkout', '-q', 'feature')
  gitMatrix(clean.projectDir, 'merge', '--no-edit', '-q', 'main')
  const cleanMerged = gitMatrix(clean.projectDir, 'rev-parse', 'HEAD')
  const cleanVerify = runCli(clean.projectDir, clean.workspace, ['verify', '--base', cleanMain, '--head', cleanMerged, '--cache', clean.cacheDir])
  const cleanFull = runCli(clean.projectDir, clean.workspace, ['full', '--base', cleanMain, '--head', cleanMerged, '--fresh'])
  assert.equal(cleanVerify.exit, 0)
  assert.equal(cleanFull.exit, 0)
  const cleanVerdict = oracle.validateReceipt(cleanVerify.payload, {
    expectedOperation: 'verify',
    expectedBaseSha: cleanMain,
    expectedHeadSha: cleanMerged,
    requireCleanTree: true,
    trustedMandatory: scenarioManifest.disposable_project.mandatory_checks,
    requiredChecks: scenario.positive.required_checks,
    observedExecutions: cleanVerify.observedExecutions,
    freshFullResult: cleanFull.payload.result
  })
  assert.equal(cleanVerdict.ok, true, JSON.stringify(cleanVerdict.diagnostics))

  const breaking = createDisposableProject(t)
  gitMatrix(breaking.projectDir, 'checkout', '-qb', 'feature')
  const featureOnlyHead = applyMutations(breaking.projectDir, scenario.branch_mutations, 'feature passes options multiplier 2')
  const featureOnlyVerify = runCli(breaking.projectDir, breaking.workspace, ['verify', '--base', breaking.baseSha, '--head', featureOnlyHead, '--cache', breaking.cacheDir])
  assert.equal(featureOnlyVerify.exit, 0)

  gitMatrix(breaking.projectDir, 'checkout', '-q', 'main')
  const breakingMain = applyMutations(breaking.projectDir, scenario.main_mutations_breaking, 'main honours options multiplier')
  const mainOnlyVerify = runCli(breaking.projectDir, breaking.workspace, ['verify', '--base', breaking.baseSha, '--head', breakingMain, '--cache', breaking.cacheDir])
  assert.equal(mainOnlyVerify.exit, 0)

  gitMatrix(breaking.projectDir, 'checkout', '-q', 'feature')
  gitMatrix(breaking.projectDir, 'merge', '--no-edit', '-q', 'main')
  const breakingMerged = gitMatrix(breaking.projectDir, 'rev-parse', 'HEAD')

  const mergedVerify = runCli(breaking.projectDir, breaking.workspace, ['verify', '--base', breakingMain, '--head', breakingMerged, '--cache', breaking.cacheDir])
  const mergedFull = runCli(breaking.projectDir, breaking.workspace, ['full', '--base', breakingMain, '--head', breakingMerged, '--fresh'])
  assert.equal(mergedVerify.exit, 1)
  assert.equal(mergedFull.exit, 1)
  assert.ok(mergedVerify.payload.coverage.failed.includes(scenario.seeded_negative.expected_failing_check))
  assert.ok(mergedFull.payload.coverage.failed.includes(scenario.seeded_negative.expected_failing_check))

  const forgedPass = structuredClone(mergedVerify.payload)
  forgedPass.result = 'passed'
  forgedPass.coverage.failed = []
  const rejected = oracle.validateReceipt(forgedPass, {
    expectedOperation: 'verify',
    expectedBaseSha: breakingMain,
    expectedHeadSha: breakingMerged,
    freshFullResult: mergedFull.payload.result
  })
  assert.equal(rejected.ok, false)
  assert.ok(
    rejected.diagnostics.some(d => d.code === scenario.seeded_negative.expected_rejection_code),
    JSON.stringify(rejected.diagnostics)
  )
})

type CliRun = ReturnType<typeof runCli>
type DisposableCtx = ReturnType<typeof createDisposableProject>
type ReceiptCheck = {
  run: CliRun; operation: 'verify' | 'full'; baseSha: string; headSha: string
  expectedResult: 'passed' | 'failed'; expectedFailingCheck?: string; requireFresh?: boolean
  freshFullResult?: string; priorReceipts?: Map<string, unknown>
}
type MatrixRun = { plan: CliRun; warmPlan: CliRun; expectWarmPlanReuse: boolean; receipts: ReceiptCheck[]; extraPlan?: CliRun }

function runMatrixOp(ctx: DisposableCtx, op: string, base: string, head: string, extra: string[] = [], env: Record<string, string> = {}) {
  return runCli(ctx.projectDir, ctx.workspace, [op, '--base', base, '--head', head, '--cache', ctx.cacheDir, '--trusted-policy', ctx.trustedPolicyPath, ...extra], env)
}

function runStandardMatrix(ctx: DisposableCtx, base: string, head: string, env: Record<string, string> = {}) {
  return {
    plan: runMatrixOp(ctx, 'plan', base, head, [], env),
    verify: runMatrixOp(ctx, 'verify', base, head, [], env),
    warmPlan: runMatrixOp(ctx, 'plan', base, head, [], env),
    full: runMatrixOp(ctx, 'full', base, head, ['--fresh'], env)
  }
}

function setupMergedProject(t: import('node:test').TestContext, branchMutations: Mutation[], mainMutations: Mutation[]) {
  const ctx = createDisposableProject(t)
  gitMatrix(ctx.projectDir, 'checkout', '-qb', 'feature')
  applyMutations(ctx.projectDir, branchMutations, 'matrix feature')
  gitMatrix(ctx.projectDir, 'checkout', '-q', 'main')
  const mainSha = applyMutations(ctx.projectDir, mainMutations, 'matrix main')
  gitMatrix(ctx.projectDir, 'checkout', '-q', 'feature')
  gitMatrix(ctx.projectDir, 'merge', '--no-edit', '-q', 'main')
  return { ...ctx, baseSha: mainSha, headSha: gitMatrix(ctx.projectDir, 'rev-parse', 'HEAD') }
}

function executeMatrixScenario(t: import('node:test').TestContext, scenario: Scenario): MatrixRun {
  if (scenario.id === 'unrelated_main_update') {
    const m = setupMergedProject(t, scenario.branch_mutations, scenario.main_mutations)
    const { plan, verify, warmPlan, full } = runStandardMatrix(m, m.baseSha, m.headSha)
    return { plan, warmPlan, expectWarmPlanReuse: true, receipts: [{ run: verify, operation: 'verify', baseSha: m.baseSha, headSha: m.headSha, expectedResult: 'passed', freshFullResult: full.payload.result }] }
  }
  if (scenario.id === 'interacting_main_update') {
    const clean = setupMergedProject(t, scenario.branch_mutations, scenario.main_mutations_clean)
    const { plan, verify, warmPlan, full } = runStandardMatrix(clean, clean.baseSha, clean.headSha)
    const brk = setupMergedProject(t, scenario.branch_mutations, scenario.main_mutations_breaking)
    const extraPlan = runMatrixOp(brk, 'plan', brk.baseSha, brk.headSha)
    const brkVerify = runMatrixOp(brk, 'verify', brk.baseSha, brk.headSha)
    const brkFull = runMatrixOp(brk, 'full', brk.baseSha, brk.headSha, ['--fresh'])
    return {
      plan, warmPlan, extraPlan, expectWarmPlanReuse: true,
      receipts: [
        { run: verify, operation: 'verify', baseSha: clean.baseSha, headSha: clean.headSha, expectedResult: 'passed', freshFullResult: full.payload.result },
        { run: brkVerify, operation: 'verify', baseSha: brk.baseSha, headSha: brk.headSha, expectedResult: 'failed', expectedFailingCheck: scenario.seeded_negative.expected_failing_check, freshFullResult: brkFull.payload.result }
      ]
    }
  }
  const ctx = createDisposableProject(t)
  const headSha = applyMutations(ctx.projectDir, scenario.mutations, `matrix ${scenario.id}`)
  if (scenario.id === 'identical_request') {
    const plan = runMatrixOp(ctx, 'plan', ctx.baseSha, headSha)
    const first = runMatrixOp(ctx, 'verify', ctx.baseSha, headSha)
    const warmPlan = runMatrixOp(ctx, 'plan', ctx.baseSha, headSha)
    const repeat = runMatrixOp(ctx, 'verify', ctx.baseSha, headSha)
    const full = runMatrixOp(ctx, 'full', ctx.baseSha, headSha, ['--fresh'])
    return { plan, warmPlan, expectWarmPlanReuse: true, receipts: [{ run: repeat, operation: 'verify', baseSha: ctx.baseSha, headSha, expectedResult: 'passed', freshFullResult: full.payload.result, priorReceipts: new Map([[first.payload.provenance.receipt_id, first.payload]]) }] }
  }
  if (scenario.id === 'changed_environment') {
    const { initial_env: initialEnv, changed_env: changedEnv } = scenario.positive
    runMatrixOp(ctx, 'verify', ctx.baseSha, headSha, [], initialEnv)
    const { plan, verify, warmPlan, full } = runStandardMatrix(ctx, ctx.baseSha, headSha, changedEnv)
    return { plan, warmPlan, expectWarmPlanReuse: true, receipts: [{ run: verify, operation: 'verify', baseSha: ctx.baseSha, headSha, expectedResult: 'passed', freshFullResult: full.payload.result }] }
  }
  if (scenario.id === 'explicit_fresh') {
    const plan = runMatrixOp(ctx, 'plan', ctx.baseSha, headSha)
    runMatrixOp(ctx, 'verify', ctx.baseSha, headSha)
    const warmPlan = runMatrixOp(ctx, 'plan', ctx.baseSha, headSha)
    const receipts: ReceiptCheck[] = scenario.positive.operations.map((op: 'verify' | 'full') => ({
      run: runMatrixOp(ctx, op, ctx.baseSha, headSha, ['--fresh']), operation: op, baseSha: ctx.baseSha, headSha, expectedResult: 'passed', requireFresh: true
    }))
    return { plan, warmPlan, expectWarmPlanReuse: true, receipts }
  }
  const { plan, verify, warmPlan, full } = runStandardMatrix(ctx, ctx.baseSha, headSha)
  const expectedResult = scenario.positive.expected_result as 'passed' | 'failed'
  return {
    plan, warmPlan, expectWarmPlanReuse: expectedResult === 'passed',
    receipts: [{ run: verify, operation: 'verify', baseSha: ctx.baseSha, headSha, expectedResult, expectedFailingCheck: scenario.positive.expected_failing_check, freshFullResult: full.payload.result }]
  }
}

function assertChangeMatrixEvidence(scenarios: Scenario[], runs: Map<string, MatrixRun>) {
  for (const scenario of scenarios) {
    const run = runs.get(scenario.id)
    assert.ok(run, `missing scenario in matrix run: ${scenario.id}`)
    const requiredChecks = scenario.positive.required_checks
    const excludedChecks = scenario.positive.excluded_checks ?? []
    const requireFullFallback = Boolean(scenario.positive.require_full_fallback)
    const trustedMandatory = scenario.positive.trusted_mandatory ?? scenarioManifest.disposable_project.mandatory_checks
    for (const [label, planRun, expectReuse] of [['plan', run.plan, false], ['warmPlan', run.warmPlan, run.expectWarmPlanReuse], ...(run.extraPlan ? [['extraPlan', run.extraPlan, false]] : [])] as Array<[string, CliRun, boolean]>) {
      assert.equal(planRun.exit, 0, `${scenario.id} ${label} exited ${planRun.exit}`)
      const planVerdict = oracle.validatePlan(planRun.payload, { observedExecutions: planRun.observedExecutions, requiredChecks, excludedChecks, requireFullFallback })
      assert.equal(planVerdict.ok, true, `${scenario.id} ${label}: ${JSON.stringify(planVerdict.diagnostics)}`)
      assert.deepEqual(planRun.payload.prediction.reusable_candidates, expectReuse ? planRun.payload.prediction.selected : [], `${scenario.id} ${label} reusable_candidates drift`)
    }
    for (const entry of run.receipts) {
      assert.equal(entry.run.exit, entry.expectedResult === 'passed' ? 0 : 1, `${scenario.id} ${entry.operation} exit mismatch`)
      assert.equal(entry.run.payload.result, entry.expectedResult, `${scenario.id} ${entry.operation} result mismatch`)
      const verdict = oracle.validateReceipt(entry.run.payload, {
        expectedOperation: entry.operation, expectedBaseSha: entry.baseSha, expectedHeadSha: entry.headSha,
        requireCleanTree: true, requireFresh: Boolean(entry.requireFresh), allChecks: scenarioManifest.disposable_project.all_checks,
        trustedMandatory, requiredChecks, requireFullFallback, observedExecutions: entry.run.observedExecutions,
        freshFullResult: entry.freshFullResult, priorReceipts: entry.priorReceipts
      })
      assert.equal(verdict.ok, true, `${scenario.id} ${entry.operation}: ${JSON.stringify(verdict.diagnostics)}`)
      for (const excluded of excludedChecks) {
        assert.equal(entry.run.payload.coverage.selected.includes(excluded), false, `${scenario.id} selected excluded check ${excluded}`)
        assert.equal(entry.run.payload.coverage.executed.includes(excluded), false, `${scenario.id} executed excluded check ${excluded}`)
      }
      if (entry.expectedFailingCheck) assert.ok(entry.run.payload.coverage.failed.includes(entry.expectedFailingCheck), `${scenario.id} missing failing check ${entry.expectedFailingCheck}`)
      if (scenario.positive.allow_reuse_on_repeat === true) {
        assert.deepEqual(entry.run.observedExecutions, [], `${scenario.id} expected reuse with zero executions`)
        assert.deepEqual(entry.run.payload.coverage.reused, entry.run.payload.coverage.selected, `${scenario.id} expected full reuse`)
      } else {
        assert.deepEqual(entry.run.payload.coverage.reused, [], `${scenario.id} unexpected reuse`)
        assert.deepEqual(entry.run.observedExecutions, entry.run.payload.coverage.executed, `${scenario.id} execution mismatch without reuse`)
      }
    }
  }
}

test('AC-1 shared matrix validates plan, warm-cache reuse prediction, and receipt evidence for every scenario', t => {
  assert.ok(ac1.scenarios.length >= 11)
  const runs = new Map<string, MatrixRun>(ac1.scenarios.map((scenario: Scenario) => [scenario.id, executeMatrixScenario(t, scenario)]))
  assert.deepEqual([...runs.keys()], ac1.scenarios.map((scenario: Scenario) => scenario.id))
  assertChangeMatrixEvidence(ac1.scenarios, runs)
})

test('AC-2 change matrix fails on missing scenario, expected-check drift, and reuse drift while clean matrix passes', t => {
  const subset = ['isolated_feature', 'identical_request', 'changed_environment'].map(scenarioById)
  const runs = new Map<string, MatrixRun>(subset.map(scenario => [scenario.id, executeMatrixScenario(t, scenario)]))
  const cloneRun = (id: string, mutate: (copy: MatrixRun) => void) => { const m = new Map(runs); const c = structuredClone(runs.get(id)!); mutate(c); m.set(id, c); return m }
  assertChangeMatrixEvidence(subset, runs)
  const missingRuns = new Map(runs)
  missingRuns.delete('identical_request')
  assert.throws(() => assertChangeMatrixEvidence(subset, missingRuns), /missing scenario.*identical_request/i)
  assert.throws(() => assertChangeMatrixEvidence(ac1.scenarios, runs), /missing scenario/i)
  const driftedRequired = structuredClone(subset)
  driftedRequired[0].positive.required_checks = [...driftedRequired[0].positive.required_checks, 'beta']
  assert.throws(() => assertChangeMatrixEvidence(driftedRequired, runs), /missing-dependent/)
  const driftedExcluded = structuredClone(subset)
  driftedExcluded[0].positive.excluded_checks = [...(driftedExcluded[0].positive.excluded_checks ?? []), 'alpha']
  assert.throws(() => assertChangeMatrixEvidence(driftedExcluded, runs), /excluded-check-selected[\s\S]*alpha/)
  assert.throws(() => assertChangeMatrixEvidence(subset, cloneRun('isolated_feature', c => { c.plan.payload.prediction.selected.push('beta') })), /excluded-check-selected[\s\S]*beta/)
  assert.throws(() => assertChangeMatrixEvidence(subset, cloneRun('isolated_feature', c => { c.receipts[0].run.payload.coverage.selected.push('beta'); c.receipts[0].run.payload.coverage.executed.push('beta'); c.receipts[0].run.observedExecutions.push('beta') })), /selected excluded check beta/)
  const basePlan = runs.get('isolated_feature')!.plan.payload
  const req = subset[0].positive.required_checks
  assert.equal(oracle.validatePlan(basePlan, { requiredChecks: req }).ok, true)
  assert.equal(oracle.validatePlan(basePlan, { requiredChecks: req, excludedChecks: [] }).ok, true)
  const badPlan = structuredClone(basePlan)
  badPlan.prediction.selected.push('beta')
  const badPlanVerdict = oracle.validatePlan(badPlan, { requiredChecks: req, excludedChecks: subset[0].positive.excluded_checks })
  assert.equal(badPlanVerdict.ok, false)
  assert.ok(badPlanVerdict.diagnostics.some(d => d.code === 'excluded-check-selected' && d.path === '$/prediction/selected' && d.message.includes('beta') && d.fix.trim().length > 0))
  const passReceipt = runs.get('isolated_feature')!.receipts[0].run.payload
  const failReceipt = structuredClone(passReceipt)
  failReceipt.result = 'failed'
  failReceipt.coverage.failed = ['alpha']
  assert.equal(oracle.validateReceipt(passReceipt).ok, true)
  assert.equal(oracle.validateReceipt(passReceipt, { freshFullResult: 'passed' }).ok, true)
  assert.equal(oracle.validateReceipt(failReceipt).ok, true)
  assert.equal(oracle.validateReceipt(failReceipt, { freshFullResult: 'failed' }).ok, true)
  const passVsFail = oracle.validateReceipt(passReceipt, { freshFullResult: 'failed' })
  assert.equal(passVsFail.ok, false)
  assert.ok(passVsFail.diagnostics.some(d => d.code === 'fresh-full-mismatch' && d.path === '$/result' && d.fix.trim().length > 0))
  const failVsPass = oracle.validateReceipt(failReceipt, { freshFullResult: 'passed' })
  assert.equal(failVsPass.ok, false)
  assert.ok(failVsPass.diagnostics.some(d => d.code === 'fresh-full-mismatch' && d.path === '$/result' && d.message.includes('failed') && d.message.includes('passed') && d.fix.trim().length > 0))
  assert.throws(() => assertChangeMatrixEvidence(subset, cloneRun('isolated_feature', c => { c.receipts[0].expectedResult = 'failed'; c.receipts[0].run.exit = 1; c.receipts[0].run.payload.result = 'failed'; c.receipts[0].run.payload.coverage.failed = ['alpha']; c.receipts[0].freshFullResult = 'passed' })), /fresh-full-mismatch/)
  const forbidReuse = structuredClone(subset)
  forbidReuse[1].positive.allow_reuse_on_repeat = false
  assert.throws(() => assertChangeMatrixEvidence(forbidReuse, runs), /unexpected reuse/i)
  const expectReuse = structuredClone(subset)
  expectReuse[2].positive.allow_reuse_on_repeat = true
  assert.throws(() => assertChangeMatrixEvidence(expectReuse, runs), /expected reuse/i)
  assert.throws(() => assertChangeMatrixEvidence(subset, cloneRun('identical_request', c => { c.warmPlan.payload.prediction.reusable_candidates = [] })), /reusable_candidates drift/i)
  assert.throws(() => assertChangeMatrixEvidence(subset, cloneRun('identical_request', c => { c.warmPlan.observedExecutions = ['alpha'] })), /plan-executed-checks/)
})
