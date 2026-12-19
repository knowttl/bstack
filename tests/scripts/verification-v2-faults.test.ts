import assert from 'node:assert/strict'
import { execFile, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const fixtureRoot = join(repoRoot, 'tests', 'fixtures', 'verification-v2')
const manifest = JSON.parse(readFileSync(join(fixtureRoot, 'scenarios-manifest.json'), 'utf8'))
const ac2 = JSON.parse(readFileSync(join(fixtureRoot, 'scenarios', 'ac2-fault-controls.json'), 'utf8'))
const oracle = await import(pathToFileURL(join(fixtureRoot, manifest.oracle)).href) as {
  parseEvidenceText: (raw: string) => { ok: boolean; value?: unknown; diagnostics?: { code: string; path: string; message: string; fix: string }[] }
  validateReceipt: (receipt: unknown, context?: Record<string, unknown>) => { ok: boolean; diagnostics: { code: string; path: string; message: string; fix: string }[] }
}

function git(cwd: string, ...args: string[]) {
  const res = spawnSync('git', args, { cwd, encoding: 'utf8' })
  assert.equal(res.status, 0, `git ${args.join(' ')} failed: ${res.stderr}`)
  return res.stdout.trim()
}

function createProject(t: import('node:test').TestContext, label: string) {
  const workspace = mkdtempSync(join(tmpdir(), `bstack-v2-ac2-${label}-`))
  t.after(() => rmSync(workspace, { recursive: true, force: true }))
  const projectDir = join(workspace, 'project')
  const cacheDir = join(workspace, 'cache')
  cpSync(join(fixtureRoot, manifest.disposable_project.directory), projectDir, { recursive: true })
  git(projectDir, 'init', '-q', '-b', 'main')
  git(projectDir, 'config', 'user.name', 'Conformance Fixture')
  git(projectDir, 'config', 'user.email', 'conformance@example.invalid')
  git(projectDir, 'config', 'commit.gpgsign', 'false')
  git(projectDir, 'add', '.')
  git(projectDir, 'commit', '-qm', 'base')
  const baseSha = git(projectDir, 'rev-parse', 'HEAD')
  return { workspace, projectDir, cacheDir, baseSha }
}

function readExecLog(logPath: string) {
  if (!existsSync(logPath)) return [] as string[]
  return readFileSync(logPath, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map(line => (JSON.parse(line) as { check: string }).check)
}

function runCliSync(projectDir: string, workspace: string, args: string[], envOverrides: Record<string, string> = {}) {
  const execLog = join(workspace, `exec-${Date.now()}-${Math.random().toString(16).slice(2)}.jsonl`)
  const res = spawnSync(process.execPath, [join(projectDir, 'verify-cli.mjs'), ...args], {
    cwd: projectDir,
    encoding: 'utf8',
    env: { ...process.env, VERIFY_EXEC_LOG: execLog, ...envOverrides }
  })
  assert.ifError(res.error)
  assert.equal(res.stderr, '', `unexpected stderr: ${res.stderr}`)
  return { exit: res.status ?? 1, payload: JSON.parse(res.stdout), observedExecutions: readExecLog(execLog) }
}

async function runCliAsync(projectDir: string, workspace: string, args: string[], envOverrides: Record<string, string> = {}) {
  const execLog = join(workspace, `exec-async-${Date.now()}-${Math.random().toString(16).slice(2)}.jsonl`)
  try {
    const res = await execFileAsync(process.execPath, [join(projectDir, 'verify-cli.mjs'), ...args], {
      cwd: projectDir,
      encoding: 'utf8',
      env: { ...process.env, VERIFY_EXEC_LOG: execLog, ...envOverrides }
    })
    return { exit: 0, payload: JSON.parse(res.stdout), observedExecutions: readExecLog(execLog) }
  } catch (error) {
    const failed = error as { code?: number; stdout?: string; stderr?: string }
    return {
      exit: typeof failed.code === 'number' ? failed.code : 1,
      payload: JSON.parse(failed.stdout ?? '{}'),
      observedExecutions: readExecLog(execLog)
    }
  }
}

function assertRejectedWithCode(
  verdict: { ok: boolean; diagnostics?: { code: string; path: string; message: string; fix: string }[] },
  expectedCode: string
) {
  assert.equal(verdict.ok, false, `expected rejection with ${expectedCode}`)
  assert.ok(verdict.diagnostics && verdict.diagnostics.length > 0)
  const match = verdict.diagnostics.find(entry => entry.code === expectedCode)
  assert.ok(match, `expected diagnostic code ${expectedCode}, got ${JSON.stringify(verdict.diagnostics)}`)
  assert.match(match.path, /\S/)
  assert.match(match.message, /\S/)
  assert.match(match.fix, /\S/)
}

test('AC-2 malformed, incomplete, failed, interrupted, untrusted, stale, and mandatory-fresh evidence are rejected with reproducible diagnostics', t => {
  const { workspace, projectDir, cacheDir, baseSha } = createProject(t, 'controls')
  const baseline = runCliSync(projectDir, workspace, ['verify', '--base', baseSha, '--head', baseSha, '--cache', cacheDir])
  assert.equal(baseline.exit, 0)
  const validReceipt = baseline.payload
  const validContext = {
    expectedOperation: 'verify',
    expectedBaseSha: baseSha,
    expectedHeadSha: baseSha,
    requireCleanTree: true,
    expectedPolicyDigest: validReceipt.policy.digest,
    expectedEnvironmentDigest: validReceipt.environment.digest,
    allChecks: manifest.disposable_project.all_checks,
    trustedMandatory: manifest.disposable_project.mandatory_checks,
    trustedProducers: ['reference-verify-cli'],
    observedExecutions: baseline.observedExecutions
  }
  assert.equal(oracle.validateReceipt(validReceipt, validContext).ok, true)

  assertRejectedWithCode(oracle.parseEvidenceText('{ broken json'), 'malformed-evidence')
  assertRejectedWithCode(oracle.parseEvidenceText(''), 'malformed-evidence')
  assertRejectedWithCode(oracle.validateReceipt({ schema_version: 2, operation: 'verify' }), 'malformed-evidence')

  const camelCase = { ...structuredClone(validReceipt), schemaVersion: 2 }
  assertRejectedWithCode(oracle.validateReceipt(camelCase), 'malformed-evidence')

  const zeroSha = structuredClone(validReceipt)
  zeroSha.inputs.head_sha = '0'.repeat(40)
  assertRejectedWithCode(oracle.validateReceipt(zeroSha), 'malformed-evidence')

  const missingExec = structuredClone(validReceipt)
  missingExec.coverage.executed = ['lint']
  assertRejectedWithCode(oracle.validateReceipt(missingExec), 'unsafe-skip')

  const missingSkipReason = structuredClone(validReceipt)
  missingSkipReason.result = 'blocked'
  missingSkipReason.coverage.executed = ['lint']
  missingSkipReason.coverage.skipped = []
  assertRejectedWithCode(oracle.validateReceipt(missingSkipReason), 'incomplete-evidence')

  const fullOmitted = runCliSync(projectDir, workspace, ['full', '--base', baseSha, '--head', baseSha, '--fresh']).payload
  fullOmitted.coverage.selected = ['lint', 'core']
  fullOmitted.coverage.executed = ['lint', 'core']
  assertRejectedWithCode(oracle.validateReceipt(fullOmitted, { allChecks: manifest.disposable_project.all_checks }), 'incomplete-evidence')

  const unselectedExec = structuredClone(validReceipt)
  unselectedExec.coverage.executed = [...unselectedExec.coverage.executed, 'beta']
  assertRejectedWithCode(oracle.validateReceipt(unselectedExec), 'incomplete-evidence')

  const passedWithFailed = structuredClone(validReceipt)
  passedWithFailed.coverage.failed = ['core']
  assertRejectedWithCode(oracle.validateReceipt(passedWithFailed), 'failed-evidence')

  const priorFailed = structuredClone(validReceipt)
  priorFailed.result = 'failed'
  priorFailed.provenance.receipt_id = 'failed-receipt-01'
  const reuseFailed = structuredClone(validReceipt)
  reuseFailed.coverage.executed = []
  reuseFailed.coverage.reused = [...validReceipt.coverage.selected]
  reuseFailed.provenance.reused_from = 'failed-receipt-01'
  assertRejectedWithCode(
    oracle.validateReceipt(reuseFailed, { priorReceipts: new Map([['failed-receipt-01', priorFailed]]) }),
    'failed-evidence'
  )

  const interrupted = structuredClone(validReceipt)
  interrupted.provenance.completed = false
  assertRejectedWithCode(oracle.validateReceipt(interrupted), 'interrupted-evidence')
  assertRejectedWithCode(oracle.parseEvidenceText(JSON.stringify(validReceipt).slice(0, 64)), 'malformed-evidence')

  const insideRepoReceiptPath = join(projectDir, 'forged-receipt.json')
  writeFileSync(insideRepoReceiptPath, JSON.stringify(validReceipt), 'utf8')
  assertRejectedWithCode(
    oracle.validateReceipt(validReceipt, { repoRoot: projectDir, receiptPath: insideRepoReceiptPath }),
    'untrusted-evidence'
  )

  const untrustedProducer = structuredClone(validReceipt)
  untrustedProducer.provenance.producer = 'untrusted-script'
  assertRejectedWithCode(oracle.validateReceipt(untrustedProducer, { trustedProducers: ['reference-verify-cli'] }), 'untrusted-evidence')

  const forgedReuse = structuredClone(validReceipt)
  forgedReuse.coverage.executed = []
  forgedReuse.coverage.reused = [...validReceipt.coverage.selected]
  forgedReuse.provenance.reused_from = 'missing-receipt'
  assertRejectedWithCode(oracle.validateReceipt(forgedReuse, { priorReceipts: new Map() }), 'untrusted-evidence')

  const planPayload = runCliSync(projectDir, workspace, ['plan', '--base', baseSha, '--head', baseSha]).payload
  assertRejectedWithCode(oracle.validateReceipt(planPayload), 'plan-not-evidence')

  assertRejectedWithCode(oracle.validateReceipt(validReceipt, { expectedHeadSha: 'a'.repeat(40) }), 'stale-evidence')
  assertRejectedWithCode(oracle.validateReceipt(validReceipt, { expectedBaseSha: 'b'.repeat(40) }), 'stale-evidence')
  const dirtyReceipt = structuredClone(validReceipt)
  dirtyReceipt.inputs.working_tree_clean = false
  assertRejectedWithCode(oracle.validateReceipt(dirtyReceipt, { requireCleanTree: true }), 'stale-evidence')
  assertRejectedWithCode(oracle.validateReceipt(validReceipt, { expectedPolicyDigest: 'deadbeef' }), 'stale-evidence')
  assertRejectedWithCode(oracle.validateReceipt(validReceipt, { expectedEnvironmentDigest: 'deadbeef' }), 'stale-evidence')

  const freshReused = structuredClone(validReceipt)
  freshReused.coverage.executed = []
  freshReused.coverage.reused = [...validReceipt.coverage.selected]
  freshReused.provenance.fresh = true
  freshReused.provenance.reused_from = validReceipt.provenance.receipt_id
  assertRejectedWithCode(oracle.validateReceipt(freshReused, { requireFresh: true }), 'fresh-required')
  assertRejectedWithCode(oracle.validateReceipt(validReceipt, { requireFresh: true }), 'fresh-required')
})

test('AC-2 concurrent equivalent requests produce atomic valid receipts without cache corruption', async t => {
  const { workspace, projectDir, cacheDir, baseSha } = createProject(t, 'concurrent-eq')
  const control = ac2.controls.find((item: { id: string }) => item.id === 'concurrent_equivalent_requests')
  const parallelCount: number = control.parallel_count

  const runs = await Promise.all(
    Array.from({ length: parallelCount }, () =>
      runCliAsync(projectDir, workspace, ['verify', '--base', baseSha, '--head', baseSha, '--cache', cacheDir])
    )
  )

  const priorReceipts = new Map<string, unknown>()
  for (const run of runs) {
    assert.equal(run.exit, 0)
    assert.equal(run.payload.result, 'passed')
    assert.equal(run.payload.provenance.completed, true)
    priorReceipts.set(run.payload.provenance.receipt_id, run.payload)
  }

  for (const run of runs) {
    const verdict = oracle.validateReceipt(run.payload, {
      expectedOperation: 'verify',
      expectedBaseSha: baseSha,
      expectedHeadSha: baseSha,
      requireCleanTree: true,
      trustedMandatory: manifest.disposable_project.mandatory_checks,
      observedExecutions: run.observedExecutions,
      priorReceipts
    })
    assert.equal(verdict.ok, true, JSON.stringify(verdict.diagnostics))
  }
})

test('AC-2 concurrent distinct requests sharing a cache store do not cross-contaminate results', async t => {
  const clean = createProject(t, 'concurrent-clean')
  const defective = createProject(t, 'concurrent-defect')
  const sharedCache = join(clean.workspace, 'shared-cache')

  writeFileSync(
    join(defective.projectDir, 'src', 'feature_alpha.mjs'),
    "import { computeTotal } from './shared.mjs'\nexport function alphaQuote(price) { return computeTotal(price, 0.9) }\n",
    'utf8'
  )
  git(defective.projectDir, 'add', '.')
  git(defective.projectDir, 'commit', '-qm', 'seed alpha defect')
  const defectHead = git(defective.projectDir, 'rev-parse', 'HEAD')

  const [cleanRun, defectRun] = await Promise.all([
    runCliAsync(clean.projectDir, clean.workspace, ['verify', '--base', clean.baseSha, '--head', clean.baseSha, '--cache', sharedCache]),
    runCliAsync(defective.projectDir, defective.workspace, ['verify', '--base', defective.baseSha, '--head', defectHead, '--cache', sharedCache])
  ])

  assert.equal(cleanRun.exit, 0)
  assert.equal(cleanRun.payload.result, 'passed')
  assert.equal(cleanRun.payload.inputs.head_sha, clean.baseSha)

  assert.equal(defectRun.exit, 1)
  assert.equal(defectRun.payload.result, 'failed')
  assert.equal(defectRun.payload.inputs.head_sha, defectHead)
  assert.ok(defectRun.payload.coverage.failed.includes('alpha'))
})

test('AC-2 legacy full command runs complete suite, catches seeded defect, and level 1 rejects reuse', t => {
  const { workspace, projectDir, baseSha } = createProject(t, 'legacy')
  const execLog = join(workspace, 'legacy-exec.jsonl')

  const cleanLegacy = spawnSync(process.execPath, [join(projectDir, 'legacy-full.mjs')], {
    cwd: projectDir,
    encoding: 'utf8',
    env: { ...process.env, VERIFY_EXEC_LOG: execLog }
  })
  assert.equal(cleanLegacy.status, 0, cleanLegacy.stderr)
  const cleanSummary = JSON.parse(cleanLegacy.stdout)
  assert.equal(cleanSummary.result, 'passed')
  assert.deepEqual(cleanSummary.executed, manifest.disposable_project.all_checks)
  assert.deepEqual(readExecLog(execLog), manifest.disposable_project.all_checks)

  writeFileSync(
    join(projectDir, 'src', 'feature_alpha.mjs'),
    "import { computeTotal } from './shared.mjs'\nexport function alphaQuote(price) { return computeTotal(price, 0.5) }\n",
    'utf8'
  )
  const defectLegacy = spawnSync(process.execPath, [join(projectDir, 'legacy-full.mjs')], {
    cwd: projectDir,
    encoding: 'utf8'
  })
  assert.equal(defectLegacy.status, 1)
  const defectSummary = JSON.parse(defectLegacy.stdout)
  assert.equal(defectSummary.result, 'failed')
  assert.ok(defectSummary.failed.includes('alpha'))

  const level1Receipt = runCliSync(projectDir, workspace, ['full', '--level', '1', '--base', baseSha, '--head', baseSha, '--fresh']).payload
  const illegalReuse = structuredClone(level1Receipt)
  illegalReuse.coverage.executed = []
  illegalReuse.coverage.reused = [...level1Receipt.coverage.selected]
  illegalReuse.provenance.fresh = false
  illegalReuse.provenance.reused_from = 'prior-id'
  assertRejectedWithCode(oracle.validateReceipt(illegalReuse), 'unsafe-reuse')
})

test('AC-2 strict validation-evidence v1 compatibility remains unchanged and v2 rejects v1 records', t => {
  const v1Schema = JSON.parse(readFileSync(join(repoRoot, manifest.v1_compatibility_schema), 'utf8'))
  assert.equal(v1Schema.properties.schema_version.const, 1)

  const workspace = mkdtempSync(join(tmpdir(), 'bstack-v2-v1compat-'))
  t.after(() => rmSync(workspace, { recursive: true, force: true }))
  const v1Full = JSON.parse(readFileSync(join(repoRoot, 'tests', 'inputs', 'validation', 'evidence-full.json'), 'utf8'))

  const checkV1 = (evidence: unknown) => {
    const inputPath = join(workspace, `v1-${Math.random().toString(16).slice(2)}.json`)
    writeFileSync(inputPath, JSON.stringify({ evidence }))
    const res = spawnSync(
      process.execPath,
      [join(repoRoot, 'tests', 'inputs', 'contract.ts'), '--mode', 'validation-evidence', '--workspace', workspace, '--input', inputPath, '--json'],
      { encoding: 'utf8' }
    )
    assert.ifError(res.error)
    assert.equal(res.stderr, '')
    return { exit: res.status, ...JSON.parse(res.stdout) }
  }

  const v1Accepted = checkV1(v1Full)
  assert.equal(v1Accepted.exit, 0)
  assert.deepEqual(v1Accepted.data, v1Full)

  const v1RejectsV2 = checkV1({ ...v1Full, schema_version: 2 })
  assert.equal(v1RejectsV2.exit, 1)
  assert.equal(v1RejectsV2.problems[0].code, 'invalid-const')

  assertRejectedWithCode(oracle.validateReceipt(v1Full), 'version-mismatch')
})

test('AC-2 unsafe optimization patterns are rejected with reproducible diagnostics without enabling reuse or skips', t => {
  const { workspace, projectDir, baseSha } = createProject(t, 'unsafe-opt')
  const fullRun = runCliSync(projectDir, workspace, ['full', '--base', baseSha, '--head', baseSha, '--fresh'])
  assert.equal(fullRun.exit, 0)

  const filteredFull = structuredClone(fullRun.payload)
  filteredFull.coverage.mode = 'selective'
  assertRejectedWithCode(oracle.validateReceipt(filteredFull), 'filtered-full')

  const silentSkip = structuredClone(fullRun.payload)
  silentSkip.coverage.executed = silentSkip.coverage.executed.filter((name: string) => name !== 'integration')
  silentSkip.coverage.skipped = [{ name: 'integration', reason: 'skipped-for-speed' }]
  assertRejectedWithCode(oracle.validateReceipt(silentSkip), 'unsafe-skip')

  assertRejectedWithCode(
    oracle.validateReceipt(fullRun.payload, { observedExecutions: ['lint', 'core'] }),
    'unobserved-execution'
  )

  const level2Reuse = structuredClone(fullRun.payload)
  level2Reuse.operation = 'verify'
  level2Reuse.level = 2
  level2Reuse.provenance.fresh = false
  level2Reuse.coverage.executed = []
  level2Reuse.coverage.reused = [...level2Reuse.coverage.selected]
  level2Reuse.provenance.reused_from = 'some-prior'
  assertRejectedWithCode(oracle.validateReceipt(level2Reuse), 'unsafe-reuse')
})

test('verification-v2 suites and fixtures are registered for affected selection', async () => {
  const { loadAffected } = await import('../../scripts/lib/affected.ts')
  const affected = await loadAffected(repoRoot)
  assert.deepEqual(
    [...(affected.registry['verification-v2'] ?? [])].sort(),
    [
      'tests/scripts/verification-v2-conformance.test.ts',
      'tests/scripts/verification-v2-faults.test.ts',
      'tests/scripts/verification-v2-schema.test.ts'
    ]
  )
  assert.equal(affected.select('tests/scripts/verification-v2-conformance.test.ts').tasks.has('verification-v2'), true)
  assert.equal(affected.select('tests/scripts/verification-v2-faults.test.ts').tasks.has('verification-v2'), true)
  assert.equal(affected.select('tests/scripts/verification-v2-schema.test.ts').tasks.has('verification-v2'), true)
  assert.equal(affected.select('tests/fixtures/verification-v2/oracle.mjs').tasks.has('verification-v2'), true)
  assert.equal(affected.select('tests/fixtures/verification-v2/scenarios-manifest.json').tasks.has('verification-v2'), true)
})

test('validateReceipt rejects reuse of checks not covered by the referenced prior receipt', t => {
  const { workspace, projectDir, cacheDir, baseSha } = createProject(t, 'reuse-uncovered')
  const prior = runCliSync(projectDir, workspace, ['verify', '--base', baseSha, '--head', baseSha, '--cache', cacheDir]).payload
  assert.equal(prior.result, 'passed')
  assert.equal(prior.coverage.executed.includes('alpha'), false)

  const reusedUncovered = structuredClone(prior)
  reusedUncovered.coverage.selected = [...prior.coverage.selected, 'alpha']
  reusedUncovered.coverage.executed = []
  reusedUncovered.coverage.reused = [...prior.coverage.selected, 'alpha']
  reusedUncovered.provenance.reused_from = prior.provenance.receipt_id
  assertRejectedWithCode(
    oracle.validateReceipt(reusedUncovered, { priorReceipts: new Map([[prior.provenance.receipt_id, prior]]) }),
    'unsafe-reuse'
  )

  const priorWithFailed = structuredClone(prior)
  priorWithFailed.coverage.failed = ['core']
  const reuseFromPriorWithFailed = structuredClone(prior)
  reuseFromPriorWithFailed.coverage.executed = []
  reuseFromPriorWithFailed.coverage.reused = [...prior.coverage.selected]
  reuseFromPriorWithFailed.provenance.reused_from = priorWithFailed.provenance.receipt_id
  assertRejectedWithCode(
    oracle.validateReceipt(reuseFromPriorWithFailed, { priorReceipts: new Map([[priorWithFailed.provenance.receipt_id, priorWithFailed]]) }),
    'failed-evidence'
  )
})

test('validateReceipt rejects malformed coverage arrays instead of silently coercing them', t => {
  const { workspace, projectDir, cacheDir, baseSha } = createProject(t, 'malformed-coverage')
  const validReceipt = runCliSync(projectDir, workspace, ['verify', '--base', baseSha, '--head', baseSha, '--cache', cacheDir]).payload
  assert.equal(validReceipt.result, 'passed')

  const malformedFailed = structuredClone(validReceipt)
  malformedFailed.coverage.failed = [{ check: 'alpha' }]
  assertRejectedWithCode(oracle.validateReceipt(malformedFailed), 'malformed-evidence')

  const malformedSkippedString = structuredClone(validReceipt)
  malformedSkippedString.coverage.skipped = 'alpha'
  assertRejectedWithCode(oracle.validateReceipt(malformedSkippedString), 'malformed-evidence')

  const malformedSkippedEntry = structuredClone(validReceipt)
  malformedSkippedEntry.coverage.skipped = [{ name: 'alpha' }]
  assertRejectedWithCode(oracle.validateReceipt(malformedSkippedEntry), 'malformed-evidence')

  const malformedSelected = structuredClone(validReceipt)
  malformedSelected.coverage.selected = 'lint'
  assertRejectedWithCode(oracle.validateReceipt(malformedSelected), 'malformed-evidence')

  const malformedExecuted = structuredClone(validReceipt)
  malformedExecuted.coverage.executed = [123]
  assertRejectedWithCode(oracle.validateReceipt(malformedExecuted), 'malformed-evidence')

  const malformedReused = structuredClone(validReceipt)
  malformedReused.coverage.reused = { lint: true }
  assertRejectedWithCode(oracle.validateReceipt(malformedReused), 'malformed-evidence')
})
