import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { emptyRepo, runVerification } from './discovery-fixture.ts'
import evidence from '../../runtime/schemas/validation-evidence.schema.json' with { type: 'json' }
import full from '../inputs/validation/kit-full.json' with { type: 'json' }
import selective from '../inputs/validation/kit-selective.json' with { type: 'json' }
import missingFull from '../inputs/validation/kit-broken-missing-full.json' with { type: 'json' }

for (const [name, plan] of Object.entries({ legacy: { ...full, validation: undefined }, full, selective })) {
  test(`kit scaffold, apply and check preserve a ${name} kit without a selection map`, async t => {
    const { directory, repo } = await emptyRepo(t)
    const env = { ...process.env, XDG_CACHE_HOME: join(directory, 'cache'), LOCALAPPDATA: join(directory, 'cache') }
    const path = join(directory, 'kit-plan.json')
    await writeFile(path, JSON.stringify(plan))
    await writeFile(join(repo, 'shop.js'), "console.log('Ready')")
    const scaffold = runVerification('kit scaffold', repo, env, ['--plan', path])
    assert.equal(scaffold.exit, 0, JSON.stringify(scaffold))
    const applied = runVerification('apply', repo, env, ['--plan', scaffold.data.path])
    assert.equal(applied.exit, 0, JSON.stringify(applied))
    const saved = JSON.parse(await readFile(join(repo, '.agents/skills/verify-shop/kit.json'), 'utf8'))
    assert.deepEqual(saved.validation, plan.validation)
    const guide = await readFile(join(repo, '.agents/skills/verify-shop/SKILL.md'), 'utf8')
    if (plan.validation) {
      assert.match(guide, name === 'full' ? /full-only validation/ : /validation\.selective/)
      assert.ok(guide.includes(evidence.properties.result.enum.map(value => '`' + value + '`').join(', ')))
    } else {
      assert.doesNotMatch(guide, /validation\.full/)
    }
    const checked = runVerification('kit check', repo, env, ['--app', 'shop'])
    assert.equal(checked.exit, 0, JSON.stringify(checked))
  })
}

test('kit scaffold rejects malformed native commands, policy and coverage declarations', async t => {
  const { directory, repo } = await emptyRepo(t)
  const path = join(directory, 'kit-plan.json')
  const withValidation = (fields: object) => ({ ...full, validation: { ...full.validation, ...fields } })
  const cases = [
    [missingFull, 'missing-field', '$/validation/full'],
    [withValidation({ version: 2 }), 'invalid-const', '$/validation/version'],
    [withValidation({ full: '   ' }), 'invalid-pattern', '$/validation/full'],
    [withValidation({ selective: 'node\0test' }), 'invalid-pattern', '$/validation/selective'],
    [withValidation({ basePolicy: 'head' }), 'invalid-const', '$/validation/basePolicy'],
    [withValidation({ protectedPaths: ['../Makefile'] }), 'invalid-glob', '../Makefile'],
    [withValidation({ mandatory: [' '] }), 'invalid-pattern', '$/validation/mandatory/0'],
    [withValidation({ mandatory: ['lint', 'lint'] }), 'duplicate-item', '$/validation/mandatory'],
    [withValidation({ map: [] }), 'unknown-field', '$/validation/map']
  ] as const
  for (const [plan, code, at] of cases) {
    await writeFile(path, JSON.stringify(plan))
    const result = runVerification('kit scaffold', repo, process.env, ['--plan', path])
    assert.equal(result.exit, 1, JSON.stringify(result))
    assert.deepEqual([result.problems[0].code, result.problems[0].path], [code, at])
  }
})
