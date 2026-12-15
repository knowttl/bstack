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
