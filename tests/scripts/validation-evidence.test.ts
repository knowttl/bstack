import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

function fixture(name: string) {
  return JSON.parse(readFileSync(join(import.meta.dirname, '../inputs/validation', `evidence-${name}.json`), 'utf8'))
}

function check(t: import('node:test').TestContext, evidence: unknown, expected?: unknown) {
  const directory = mkdtempSync(join(tmpdir(), 'validation-evidence-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const input = join(directory, 'input.json')
  writeFileSync(input, JSON.stringify({ evidence, expected }))
  const result = spawnSync(process.execPath, [join(import.meta.dirname, '../inputs/contract.ts'),
    '--mode', 'validation-evidence', '--workspace', directory, '--input', input, '--json'], { encoding: 'utf8' })
  assert.ifError(result.error)
  assert.equal(result.stderr, '')
  return { code: result.status, ...JSON.parse(result.stdout) }
}

for (const name of ['full', 'selective', 'fallback', 'failed']) {
  test(`validation evidence preserves the ${name} record and its outcome`, t => {
    const record = fixture(name)
    const output = check(t, record)
    assert.equal(output.code, 0, JSON.stringify(output.problems))
    assert.deepEqual(output.data, record)
  })
}

for (const [name, code, path] of [
  ['broken-sha', 'invalid-pattern', '$/base_sha'],
  ['broken-skip', 'invalid-pattern', '$/skipped/0/reason'],
  ['broken-coverage', 'missing-execution', '$/executed'],
  ['broken-fallback', 'invalid-fallback', '$/full_fallback']
]) {
  test(`validation evidence rejects ${name}`, t => {
    const output = check(t, fixture(name))
    assert.equal(output.code, 1)
    assert.deepEqual(output.problems.map(({ code, path }: { code: string; path: string }) => [code, path]), [[code, path]])
  })
}

const trusted = { mode: 'selective', base_sha: 'a'.repeat(40), head_sha: 'b'.repeat(40), mandatory: ['lint', 'api'] }

test('trusted coverage accepts a selective pass only for the same comparison and required checks', t => {
  const record = fixture('selective')
  assert.equal(check(t, record, trusted).code, 0)
  for (const key of ['base_sha', 'head_sha']) {
    const output = check(t, record, { ...trusted, [key]: 'c'.repeat(40) })
    assert.equal(output.problems[0].code, 'stale-evidence')
    assert.equal(output.problems[0].path, `$/${key}`)
  }
  const missing = check(t, record, { ...trusted, mandatory: ['web'] })
  assert.equal(missing.problems[0].code, 'missing-mandatory')
})

for (const [patch, problem] of [
  [{ schema_version: 2 }, 'invalid-const'],
  [{ head_sha: '0'.repeat(40) }, 'invalid-pattern'],
  [{ selected: ['lint', 'lint'] }, 'duplicate-item'],
  [{ executed: ['lint', 'api', 'web'] }, 'unselected-execution'],
  [{ skipped: [{ name: 'api', reason: 'unaffected' }] }, 'conflicting-skip'],
  [{ mode: 'full' }, 'incomplete-full'],
  [{ reports: [{ format: 'native', path: '  ' }] }, 'invalid-pattern']
] as const) {
  test(`selective evidence rejects ${problem} in ${Object.keys(patch)[0]}`, t => {
    const output = check(t, { ...fixture('selective'), ...patch })
    assert.equal(output.code, 1)
    assert.equal(output.problems[0].code, problem)
  })
}

test('an unavailable selected check requires a skip reason and a non-passing result', t => {
  const record = { ...fixture('full'), result: 'blocked', executed: ['lint', 'api'], skipped: [{ name: 'web', reason: 'browser unavailable' }] }
  assert.deepEqual(check(t, record, { ...trusted, mode: 'full' }).data, record)
  assert.equal(check(t, { ...record, skipped: [] }).problems[0].code, 'missing-execution')
  assert.equal(check(t, { ...record, result: 'passed' }).problems[0].code, 'missing-execution')
})

test('a trusted full request cannot be satisfied by selective evidence or a claimed fallback', t => {
  const full = { ...trusted, mode: 'full' }
  assert.equal(check(t, fixture('full'), full).code, 0)
  assert.equal(check(t, fixture('fallback'), trusted).code, 0)
  for (const [name, expected] of [['selective', full], ['fallback', full], ['full', trusted]] as const) {
    const output = check(t, fixture(name), expected)
    assert.equal(output.code, 1)
    assert.equal(output.problems[0].code, 'unexpected-mode')
  }
})

test('the split gate omits mandatory coverage in both modes and the full-only correction covers both', t => {
  const { broken, corrected } = JSON.parse(readFileSync(join(import.meta.dirname, '../inputs/validation/split-coverage.json'), 'utf8'))
  const manifest = JSON.parse(readFileSync(join(import.meta.dirname, '../../package.json'), 'utf8'))
  const mandatory = ['static', 'tests']
  for (const mode of ['full', 'selective']) {
    const checks = broken.observed[mode]
    const record = { ...fixture('full'), mode, selected: checks, executed: checks }
    assert.equal(check(t, record, { ...trusted, mode, mandatory }).problems[0].code, 'missing-mandatory')
  }
  const checks = corrected.observed.full
  const record = { ...fixture('full'), selected: checks, executed: checks }
  assert.equal(check(t, record, { ...trusted, mode: 'full', mandatory }).code, 0)
  assert.deepEqual(manifest.validation, corrected.validation)
  assert.equal(manifest.scripts.validate, corrected.scripts.validate)
})

test('the native full gate catches both a static defect and a failing test', t => {
  const directory = mkdtempSync(join(tmpdir(), 'validation-split-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const { scripts } = JSON.parse(readFileSync(join(import.meta.dirname, '../../package.json'), 'utf8'))
  writeFileSync(join(directory, 'package.json'), JSON.stringify({
    scripts: { validate: scripts.validate, check: 'node --check source.js', test: 'node --test sample.test.js' }
  }))
  const run = (name: string) => {
    const result = spawnSync('npm', ['run', name], {
      cwd: directory, encoding: 'utf8', env: { ...process.env, NODE_TEST_CONTEXT: undefined }
    })
    assert.ifError(result.error)
    return result.status
  }
  const source = join(directory, 'source.js')
  const suite = join(directory, 'sample.test.js')
  writeFileSync(source, 'const broken =')
  writeFileSync(suite, "require('node:test')('sample', () => {})")
  assert.equal(run('test'), 0)
  assert.equal(run('validate'), 1)
  writeFileSync(source, 'const value = 1')
  writeFileSync(suite, "require('node:test')('sample', () => { throw Error('defect') })")
  assert.equal(run('check'), 0)
  assert.equal(run('validate'), 1)
  writeFileSync(suite, "require('node:test')('sample', () => {})")
  assert.equal(run('validate'), 0)
})
