import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const perfRoot = join(root, 'tests', 'fixtures', 'verification-v2', 'performance')
const validatorCli = join(perfRoot, 'validate-performance.mjs')
const manifestPath = join(perfRoot, 'manifest.json')
const contractCli = join(root, 'tests', 'inputs', 'contract.ts')
const verificationCli = join(root, 'skills', 'verification', 'scripts', 'verification.mjs')

type ValidatorResult = {
  command: string
  status: 'passed' | 'failed'
  comparable?: boolean
  problems: { code: string; path: string; message: string }[]
  summary?: {
    authority: string
    project: string
    workload: string
    mode: string
    resource_class: string
    before_revision: { base_sha: string; head_sha: string; integrated_tree_sha?: string | null }
    after_revision: { base_sha: string; head_sha: string; integrated_tree_sha?: string | null }
    queue_ms_delta: number | null
    execution_ms_delta: number | null
    duration_ms_delta: number | null
    peak_memory_mib_delta: number | null
  } | null
}

type Manifest = {
  manifest_version: number
  authority: string
  paths: Record<string, string>
  scenarios: {
    valid: { id: string; path: string; command: string }[]
    invalid: { id: string; path: string; command: string; expected_codes: string[] }[]
    compatibility: { id: string; path: string }[]
  }
}

function runValidator(...args: string[]) {
  const result = spawnSync(process.execPath, [validatorCli, ...args], {
    cwd: root,
    encoding: 'utf8'
  })
  const parsed = JSON.parse(result.stdout) as ValidatorResult
  return { status: result.status, parsed, stderr: result.stderr }
}

const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as Manifest

test('published consumer paths in manifest exist and schema is valid JSON', async () => {
  assert.equal(manifest.manifest_version, 1)
  assert.equal(manifest.authority, 'diagnostic_only')
  for (const relPath of Object.values(manifest.paths)) {
    const info = await stat(join(root, ...relPath.split('/')))
    assert.ok(info.isFile(), `Expected published path to exist: ${relPath}`)
  }
  const schemaText = await readFile(join(root, ...manifest.paths.schema.split('/')), 'utf8')
  const schema = JSON.parse(schemaText) as { $schema: string; properties: Record<string, unknown> }
  assert.equal(schema.$schema, 'https://json-schema.org/draft/2020-12/schema')
  assert.ok(schema.properties.sample_id)
  assert.ok(schema.properties.timing)
  assert.ok(schema.properties.stages)
  assert.ok(schema.properties.coverage)
})

test('verification skill reference covers AC-1 gaps, fields, unknown vs zero, non-goals and rollback', async () => {
  const refPath = join(root, ...manifest.paths.skill_reference.split('/'))
  const text = await readFile(refPath, 'utf8')
  assert.doesNotMatch(text, /[\u2013\u2014]/)
  for (const requiredPhrase of [
    'Current gaps before extension',
    'sample_id',
    'retry_of',
    'effective_cpu_cores',
    'effective_memory_mib',
    'resource_class',
    'peak_memory_mib',
    'queue_ms',
    'execution_ms',
    'timeout_type',
    'Distinguishing unknown from zero',
    'diagnostic_only',
    'Rollback'
  ]) {
    assert.ok(text.includes(requiredPhrase), `Missing required topic in reference: ${requiredPhrase}`)
  }
})

for (const scenario of manifest.scenarios.valid) {
  test(`valid portable scenario passes: ${scenario.id}`, () => {
    const filePath = join(root, ...scenario.path.split('/'))
    const { status, parsed } = runValidator(scenario.command, filePath)
    assert.equal(status, 0, JSON.stringify(parsed))
    assert.equal(parsed.status, 'passed')
    assert.deepEqual(parsed.problems, [])
    if (scenario.command === 'compare') {
      assert.equal(parsed.comparable, true)
      assert.equal(parsed.summary?.authority, 'diagnostic_only')
      assert.equal(parsed.summary?.execution_ms_delta, -900)
      assert.equal(parsed.summary?.duration_ms_delta, -900)
      assert.equal(parsed.summary?.peak_memory_mib_delta, -30)
      assert.notEqual(parsed.summary?.before_revision.head_sha, parsed.summary?.after_revision.head_sha)
    }
  })
}

for (const scenario of manifest.scenarios.invalid) {
  test(`seeded invalid or misleading scenario fails with expected diagnostic codes: ${scenario.id}`, () => {
    const filePath = join(root, ...scenario.path.split('/'))
    const { status, parsed } = runValidator(scenario.command, filePath)
    assert.equal(status, 1, JSON.stringify(parsed))
    assert.equal(parsed.status, 'failed')
    const codes = new Set(parsed.problems.map(item => item.code))
    for (const expected of scenario.expected_codes) {
      assert.ok(codes.has(expected), `Expected code ${expected} in ${JSON.stringify([...codes])}`)
    }
  })
}

test('disposable mutations catch zero CPU/memory limits, fresh reuse, missing skip reason and mode change comparison', async t => {
  const work = await mkdtemp(join(tmpdir(), 'bstack-perf-'))
  t.after(() => rm(work, { recursive: true, force: true }))

  const base = JSON.parse(
    await readFile(join(perfRoot, 'scenarios', 'valid-success.json'), 'utf8')
  ) as Record<string, unknown>

  const zeroHost = structuredClone(base) as { host: { effective_cpu_cores: number; effective_memory_mib: number } }
  zeroHost.host.effective_cpu_cores = 0
  zeroHost.host.effective_memory_mib = 0
  const zeroHostFile = join(work, 'zero-host.json')
  await writeFile(zeroHostFile, JSON.stringify(zeroHost))
  const zeroHostRes = runValidator('validate', zeroHostFile)
  assert.equal(zeroHostRes.status, 1)
  assert.ok(zeroHostRes.parsed.problems.some(p => p.code === 'invalid-host-metric'))

  const freshReuse = structuredClone(base) as { fresh: boolean; coverage: { executed_count: number; reused_count: number; executed?: unknown[] } }
  freshReuse.fresh = true
  freshReuse.coverage.executed_count = 2
  freshReuse.coverage.reused_count = 1
  delete freshReuse.coverage.executed
  const freshReuseFile = join(work, 'fresh-reuse.json')
  await writeFile(freshReuseFile, JSON.stringify(freshReuse))
  const freshReuseRes = runValidator('validate', freshReuseFile)
  assert.equal(freshReuseRes.status, 1)
  assert.ok(freshReuseRes.parsed.problems.some(p => p.code === 'fresh-with-reuse'))

  const badSkip = structuredClone(base) as { coverage: { skipped_count: number; skipped: { check: string; reason: string }[]; executed_count: number; executed?: unknown[] } }
  badSkip.coverage.executed_count = 2
  badSkip.coverage.skipped_count = 1
  badSkip.coverage.skipped = [{ check: 'integration', reason: '   ' }]
  delete badSkip.coverage.executed
  const badSkipFile = join(work, 'bad-skip.json')
  await writeFile(badSkipFile, JSON.stringify(badSkip))
  const badSkipRes = runValidator('validate', badSkipFile)
  assert.equal(badSkipRes.status, 1)
  assert.ok(badSkipRes.parsed.problems.some(p => p.code === 'missing-skip-reason'))

  const beforeCmp = structuredClone(base) as { sample_id: string; mode: string }
  const afterCmp = structuredClone(base) as { sample_id: string; mode: string }
  beforeCmp.sample_id = 'sample-mode-before'
  afterCmp.sample_id = 'sample-mode-after'
  afterCmp.mode = 'selective'
  const cmpFile = join(work, 'mode-change.json')
  await writeFile(cmpFile, JSON.stringify({ before: beforeCmp, after: afterCmp }))
  const cmpRes = runValidator('compare', cmpFile)
  assert.equal(cmpRes.status, 1)
  assert.equal(cmpRes.parsed.comparable, false)
  assert.ok(cmpRes.parsed.problems.some(p => p.code === 'comparison-mode-changed'))

  const withToken = structuredClone(base) as { reasons: { code: string; message: string }[] }
  withToken.reasons = [{ code: 'seeded_auth_header', message: ['Bea', 'rer ', 'SYNTHETIC_SAMPLE_123456'].join('') }]
  const withTokenFile = join(work, 'with-token.json')
  await writeFile(withTokenFile, JSON.stringify(withToken))
  const withTokenRes = runValidator('validate', withTokenFile)
  assert.equal(withTokenRes.status, 1)
  assert.ok(withTokenRes.parsed.problems.some(p => p.code === 'unsanitized-data'))
})

test('strict validation-evidence v1 stays compatible and rejects performance diagnostic payloads', async t => {
  const work = await mkdtemp(join(tmpdir(), 'bstack-perf-v1-'))
  t.after(() => rm(work, { recursive: true, force: true }))

  const compat = JSON.parse(
    await readFile(join(perfRoot, 'scenarios', 'compat-v1-evidence.json'), 'utf8')
  ) as { validation_evidence_v1: Record<string, unknown>; performance_diagnostic: Record<string, unknown> }

  const v1File = join(work, 'v1.json')
  const perfFile = join(work, 'perf.json')
  const perfAsV1File = join(work, 'perf-as-v1.json')
  await writeFile(v1File, JSON.stringify({ evidence: compat.validation_evidence_v1 }))
  await writeFile(perfFile, JSON.stringify(compat.performance_diagnostic))
  await writeFile(perfAsV1File, JSON.stringify({ evidence: compat.performance_diagnostic }))

  const v1Check = spawnSync(process.execPath, [contractCli, '--mode', 'validation-evidence', '--workspace', work, '--input', v1File, '--json'], {
    cwd: root,
    encoding: 'utf8'
  })
  assert.equal(v1Check.status, 0, v1Check.stderr)
  assert.equal(JSON.parse(v1Check.stdout).status, 'passed')

  const v1RejectsPerf = spawnSync(process.execPath, [contractCli, '--mode', 'validation-evidence', '--workspace', work, '--input', perfAsV1File, '--json'], {
    cwd: root,
    encoding: 'utf8'
  })
  assert.equal(v1RejectsPerf.status, 1)
  assert.equal(JSON.parse(v1RejectsPerf.stdout).status, 'failed')

  const perfCheck = runValidator('validate', perfFile)
  assert.equal(perfCheck.status, 0, JSON.stringify(perfCheck.parsed))
  assert.equal(perfCheck.parsed.status, 'passed')
})

test('verification v2 receipt pairs cleanly with optional performance diagnostic reusing shared fields', async t => {
  const work = await mkdtemp(join(tmpdir(), 'bstack-perf-v2-'))
  t.after(() => rm(work, { recursive: true, force: true }))

  const compat = JSON.parse(
    await readFile(join(perfRoot, 'scenarios', 'compat-v2-receipt.json'), 'utf8')
  ) as {
    verification_v2_receipt: {
      schema_version: number
      duration_ms: number
      workload: string
      revision: { base_sha: string; head_sha: string; integrated_tree_sha: string }
      fingerprints: { receipt_fingerprint: string }
      coverage: { selected: string[]; executed: unknown[]; reused: unknown[]; omitted: unknown[] }
      reasons: unknown[]
    }
    performance_diagnostic: {
      authority: string
      workload: string
      revision: { base_sha: string; head_sha: string; integrated_tree_sha: string }
      timing: { duration_ms: number }
      coverage: { selected_count: number; executed_count: number; reused_count: number; skipped_count: number }
      provenance: { source_contract: string; receipt_fingerprint: string }
      reasons: unknown[]
    }
  }

  const perfFile = join(work, 'perf-v2.json')
  await writeFile(perfFile, JSON.stringify(compat.performance_diagnostic))
  const perfCheck = runValidator('validate', perfFile)
  assert.equal(perfCheck.status, 0, JSON.stringify(perfCheck.parsed))

  assert.equal(compat.verification_v2_receipt.schema_version, 2)
  assert.equal(compat.performance_diagnostic.authority, 'diagnostic_only')
  assert.equal(compat.performance_diagnostic.timing.duration_ms, compat.verification_v2_receipt.duration_ms)
  assert.equal(compat.performance_diagnostic.workload, compat.verification_v2_receipt.workload)
  assert.deepEqual(compat.performance_diagnostic.revision, compat.verification_v2_receipt.revision)
  assert.equal(compat.performance_diagnostic.provenance.source_contract, 'v2')
  assert.equal(
    compat.performance_diagnostic.provenance.receipt_fingerprint,
    compat.verification_v2_receipt.fingerprints.receipt_fingerprint
  )
  assert.equal(compat.performance_diagnostic.coverage.selected_count, compat.verification_v2_receipt.coverage.selected.length)
  assert.equal(compat.performance_diagnostic.coverage.executed_count, compat.verification_v2_receipt.coverage.executed.length)
  assert.equal(compat.performance_diagnostic.coverage.reused_count, compat.verification_v2_receipt.coverage.reused.length)
  assert.deepEqual(compat.performance_diagnostic.reasons, compat.verification_v2_receipt.reasons)
})

test('existing verification skill commands and optional mise CLI remain intact', () => {
  const help = spawnSync(process.execPath, [verificationCli, '--help'], { cwd: root, encoding: 'utf8' })
  assert.equal(help.status, 0, help.stderr)
  assert.match(help.stdout, /kit check/)
  assert.match(help.stdout, /mise check/)

  const miseHelp = spawnSync(process.execPath, [verificationCli, 'mise', 'check', '--help'], { cwd: root, encoding: 'utf8' })
  assert.equal(miseHelp.status, 0, miseHelp.stderr)
  assert.match(miseHelp.stdout, /mise check/)
})

test('affected map registers performance suite, preserves overlap and runtime mappings, and depends on rule order', async () => {
  const script = [
    "import { loadAffected } from './scripts/lib/affected.ts'",
    'const affected = await loadAffected(process.cwd())',
    'console.log(JSON.stringify({',
    "  suite: [...affected.select('tests/scripts/verification-v2-performance.test.ts').tasks],",
    "  perfFixture: [...affected.select('tests/fixtures/verification-v2/performance/manifest.json').tasks],",
    "  v2Fixture: [...affected.select('tests/fixtures/verification-v2/manifest.json').tasks],",
    "  v2Schema: [...affected.select('runtime/schemas/verification-v2.schema.json').tasks],",
    "  v2Lib: [...affected.select('runtime/scripts/lib/verification-v2.ts').tasks],",
    "  skill: [...affected.select('skills/verification/references/performance-diagnostics.md').tasks]",
    '}))'
  ].join('\n')
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], { cwd: root, encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  const selected = JSON.parse(result.stdout) as {
    suite: string[]
    perfFixture: string[]
    v2Fixture: string[]
    v2Schema: string[]
    v2Lib: string[]
    skill: string[]
  }
  assert.ok(selected.suite.includes('verification-v2-performance'))
  assert.ok(selected.perfFixture.includes('verification-v2-performance'))
  assert.ok(selected.perfFixture.includes('verification-v2'))
  assert.ok(selected.v2Fixture.includes('verification-v2'))
  assert.ok(!selected.v2Fixture.includes('verification-v2-performance'))
  assert.ok(selected.v2Schema.includes('verification-v2'))
  assert.ok(selected.v2Schema.includes('generate-skills'))
  assert.ok(selected.v2Lib.includes('verification-v2'))
  assert.ok(selected.v2Lib.includes('generate-skills'))
  assert.ok(selected.skill.includes('verification-v2-performance'))
  assert.ok(selected.skill.includes('verification-v2'))

  const tempRoot = await mkdtemp(join(tmpdir(), 'bstack-affected-order-'))
  try {
    await mkdir(join(tempRoot, 'tests'), { recursive: true })
    await symlink(join(root, 'runtime'), join(tempRoot, 'runtime'), 'dir')
    await symlink(join(root, 'tests', 'scripts'), join(tempRoot, 'tests', 'scripts'), 'dir')
    await symlink(join(root, 'tests', 'package-check'), join(tempRoot, 'tests', 'package-check'), 'dir')
    await symlink(join(root, 'tests', 'tasks.json'), join(tempRoot, 'tests', 'tasks.json'), 'file')

    const map = JSON.parse(await readFile(join(root, 'tests', 'affected.json'), 'utf8')) as {
      paths: { pattern: string; tasks: string[] }[]
    }
    const perfIdx = map.paths.findIndex((entry) => entry.pattern === '^tests/fixtures/verification-v2/performance/')
    const v2Idx = map.paths.findIndex((entry) => entry.pattern === '^tests/fixtures/verification-v2/')
    assert.ok(perfIdx >= 0 && v2Idx >= 0 && perfIdx < v2Idx, 'specific performance fixture rule must precede broad v2 rule')
    const wrongOrderPaths = [...map.paths]
    ;[wrongOrderPaths[perfIdx], wrongOrderPaths[v2Idx]] = [wrongOrderPaths[v2Idx], wrongOrderPaths[perfIdx]]
    await writeFile(join(tempRoot, 'tests', 'affected.json'), JSON.stringify({ ...map, paths: wrongOrderPaths }, null, 2))

    const wrongOrderScript = [
      "import { loadAffected } from './scripts/lib/affected.ts'",
      `const affected = await loadAffected(${JSON.stringify(tempRoot)})`,
      "console.log(JSON.stringify([...affected.select('tests/fixtures/verification-v2/performance/manifest.json').tasks]))"
    ].join('\n')
    const wrongOrder = spawnSync(process.execPath, ['--input-type=module', '-e', wrongOrderScript], { cwd: root, encoding: 'utf8' })
    assert.equal(wrongOrder.status, 0, wrongOrder.stderr)
    const wrongTasks = JSON.parse(wrongOrder.stdout) as string[]
    assert.ok(wrongTasks.includes('verification-v2'))
    assert.ok(!wrongTasks.includes('verification-v2-performance'), 'broad v2 rule first must miss verification-v2-performance')
  } finally {
    await rm(tempRoot, { recursive: true, force: true })
  }
})
