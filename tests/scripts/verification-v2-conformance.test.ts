import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const fixtureRoot = join(repoRoot, 'tests', 'fixtures', 'verification-v2')
const manifest = JSON.parse(readFileSync(join(fixtureRoot, 'manifest.json'), 'utf8'))
const ac1 = JSON.parse(readFileSync(join(fixtureRoot, 'scenarios', 'ac1-change-matrix.json'), 'utf8'))
const oracle = await import(pathToFileURL(join(fixtureRoot, manifest.oracle)).href) as {
  validatePlan: (payload: unknown, context?: Record<string, unknown>) => { ok: boolean; diagnostics: { code: string; path: string; message: string; fix: string }[] }
  validateReceipt: (receipt: unknown, context?: Record<string, unknown>) => { ok: boolean; diagnostics: { code: string; path: string; message: string; fix: string }[] }
  checkLandedSchemaStatus: (root: string) => { landed: boolean; path: string; schema_version: number | null }
}

type Mutation = { path: string; content: string }
type Scenario = (typeof ac1.scenarios)[number]

function git(cwd: string, ...args: string[]) {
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
  cpSync(join(fixtureRoot, manifest.disposable_project.directory), projectDir, { recursive: true })
  cpSync(join(projectDir, 'verification.policy.json'), trustedPolicyPath)
  git(projectDir, 'init', '-q', '-b', 'main')
  git(projectDir, 'config', 'user.name', 'Conformance Fixture')
  git(projectDir, 'config', 'user.email', 'conformance@example.invalid')
  git(projectDir, 'config', 'commit.gpgsign', 'false')
  git(projectDir, 'add', '.')
  git(projectDir, 'commit', '-qm', 'base')
  const baseSha = git(projectDir, 'rev-parse', 'HEAD')
  return { workspace, projectDir, cacheDir, trustedPolicyPath, baseSha }
}

function applyMutations(projectDir: string, mutations: Mutation[], message: string) {
  for (const mutation of mutations) {
    const target = join(projectDir, ...mutation.path.split('/'))
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, mutation.content, 'utf8')
  }
  git(projectDir, 'add', '.')
  const status = git(projectDir, 'status', '--porcelain')
  if (status.length > 0) {
    git(projectDir, 'commit', '-qm', message)
  } else {
    git(projectDir, 'commit', '--allow-empty', '-qm', message)
  }
  return git(projectDir, 'rev-parse', 'HEAD')
}

function readExecLog(logPath: string) {
  if (!existsSync(logPath)) return [] as string[]
  return readFileSync(logPath, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map(line => (JSON.parse(line) as { check: string }).check)
}

function runCli(
  projectDir: string,
  workspace: string,
  args: string[],
  envOverrides: Record<string, string> = {}
) {
  const execLog = join(workspace, `exec-${Date.now()}-${Math.random().toString(16).slice(2)}.jsonl`)
  const res = spawnSync(process.execPath, [join(projectDir, 'verify-cli.mjs'), ...args], {
    cwd: projectDir,
    encoding: 'utf8',
    env: { ...process.env, VERIFY_EXEC_LOG: execLog, ...envOverrides }
  })
  assert.ifError(res.error)
  assert.equal(res.stderr, '', `unexpected stderr: ${res.stderr}`)
  const payload = JSON.parse(res.stdout)
  const observedExecutions = readExecLog(execLog)
  return { exit: res.status ?? 1, payload, observedExecutions }
}

function scenarioById(id: string): Scenario {
  const found = ac1.scenarios.find((entry: Scenario) => entry.id === id)
  assert.ok(found, `missing scenario ${id}`)
  return found
}

test('manifest declares portable v2 metadata, levels, operations, and schema reconciliation target', () => {
  assert.equal(manifest.protocol, 'bstack-verification-v2')
  assert.equal(manifest.schema_version, 2)
  assert.equal(manifest.schema_reconciliation_target, 'skills/verification/schemas/verification-v2.schema.json')
  assert.deepEqual(manifest.operations, ['capabilities', 'plan', 'verify', 'full'])
  assert.deepEqual(manifest.fresh_override_operations, ['verify', 'full'])
  assert.deepEqual(manifest.levels, { '1': 'basic', '2': 'selective', '3': 'incremental' })
  assert.equal(manifest.measurement_baseline.prior_report_id, '1af52c10')
  assert.equal(manifest.measurement_baseline.prior_validations, 1177)
  assert.equal(manifest.measurement_baseline.prior_apparent_repeats, 50)
  assert.equal(manifest.measurement_baseline.extrapolate_savings, false)
  const status = oracle.checkLandedSchemaStatus(repoRoot)
  assert.equal(typeof status.landed, 'boolean')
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
      allChecks: manifest.disposable_project.all_checks,
      trustedMandatory: scenario.positive.trusted_mandatory ?? manifest.disposable_project.mandatory_checks,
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
      allChecks: manifest.disposable_project.all_checks,
      trustedMandatory: scenario.positive.trusted_mandatory ?? manifest.disposable_project.mandatory_checks,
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
    trustedMandatory: manifest.disposable_project.mandatory_checks,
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
    trustedMandatory: manifest.disposable_project.mandatory_checks,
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
      allChecks: manifest.disposable_project.all_checks,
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
    trustedMandatory: manifest.disposable_project.mandatory_checks,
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

  git(projectDir, 'checkout', '-qb', 'feature')
  const branchSha = applyMutations(projectDir, scenario.branch_mutations, 'feature alpha tweak')
  const preMerge = runCli(projectDir, workspace, ['verify', '--base', baseSha, '--head', branchSha, '--cache', cacheDir])
  assert.equal(preMerge.exit, 0)

  git(projectDir, 'checkout', '-q', 'main')
  const newMainSha = applyMutations(projectDir, scenario.main_mutations, 'unrelated docs on main')

  git(projectDir, 'checkout', '-q', 'feature')
  git(projectDir, 'merge', '--no-edit', '-q', 'main')
  const mergedHead = git(projectDir, 'rev-parse', 'HEAD')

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
  git(clean.projectDir, 'checkout', '-qb', 'feature')
  applyMutations(clean.projectDir, scenario.branch_mutations, 'feature passes options arg')
  git(clean.projectDir, 'checkout', '-q', 'main')
  const cleanMain = applyMutations(clean.projectDir, scenario.main_mutations_clean, 'compatible shared update')
  git(clean.projectDir, 'checkout', '-q', 'feature')
  git(clean.projectDir, 'merge', '--no-edit', '-q', 'main')
  const cleanMerged = git(clean.projectDir, 'rev-parse', 'HEAD')
  const cleanVerify = runCli(clean.projectDir, clean.workspace, ['verify', '--base', cleanMain, '--head', cleanMerged, '--cache', clean.cacheDir])
  const cleanFull = runCli(clean.projectDir, clean.workspace, ['full', '--base', cleanMain, '--head', cleanMerged, '--fresh'])
  assert.equal(cleanVerify.exit, 0)
  assert.equal(cleanFull.exit, 0)
  const cleanVerdict = oracle.validateReceipt(cleanVerify.payload, {
    expectedOperation: 'verify',
    expectedBaseSha: cleanMain,
    expectedHeadSha: cleanMerged,
    requireCleanTree: true,
    trustedMandatory: manifest.disposable_project.mandatory_checks,
    requiredChecks: scenario.positive.required_checks,
    observedExecutions: cleanVerify.observedExecutions,
    freshFullResult: cleanFull.payload.result
  })
  assert.equal(cleanVerdict.ok, true, JSON.stringify(cleanVerdict.diagnostics))

  const breaking = createDisposableProject(t)
  git(breaking.projectDir, 'checkout', '-qb', 'feature')
  const featureOnlyHead = applyMutations(breaking.projectDir, scenario.branch_mutations, 'feature passes options multiplier 2')
  const featureOnlyVerify = runCli(breaking.projectDir, breaking.workspace, ['verify', '--base', breaking.baseSha, '--head', featureOnlyHead, '--cache', breaking.cacheDir])
  assert.equal(featureOnlyVerify.exit, 0)

  git(breaking.projectDir, 'checkout', '-q', 'main')
  const breakingMain = applyMutations(breaking.projectDir, scenario.main_mutations_breaking, 'main honours options multiplier')
  const mainOnlyVerify = runCli(breaking.projectDir, breaking.workspace, ['verify', '--base', breaking.baseSha, '--head', breakingMain, '--cache', breaking.cacheDir])
  assert.equal(mainOnlyVerify.exit, 0)

  git(breaking.projectDir, 'checkout', '-q', 'feature')
  git(breaking.projectDir, 'merge', '--no-edit', '-q', 'main')
  const breakingMerged = git(breaking.projectDir, 'rev-parse', 'HEAD')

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
