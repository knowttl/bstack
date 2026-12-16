import test from 'node:test'
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { emptyRepo, runVerification, snapshot } from './discovery-fixture.ts'
import full from '../inputs/validation/kit-full.json' with { type: 'json' }

test('kit check resolves native entry points without invoking them and rejects full aliases of selective', async t => {
  const { directory, repo } = await emptyRepo(t)
  const env = { ...process.env, XDG_CACHE_HOME: join(directory, 'cache'), LOCALAPPDATA: join(directory, 'cache') }
  const path = join(directory, 'kit-plan.json')
  await writeFile(join(repo, 'shop.js'), "require('node:fs').writeFileSync('executed', 'yes')")
  const check = async (command: string, code: string | null, selective?: string) => {
    const plan = { ...full, validation: { version: 1, full: command, selective } }
    await writeFile(path, JSON.stringify(plan))
    const scaffold = runVerification('kit scaffold', repo, env, ['--plan', path, '--update'])
    assert.equal(scaffold.exit, 0, JSON.stringify(scaffold))
    if (scaffold.data.path) {
      const applied = runVerification('apply', repo, env, ['--plan', scaffold.data.path])
      assert.equal(applied.exit, 0, JSON.stringify(applied))
    }
    const before = await snapshot(repo)
    const result = runVerification('kit check', repo, env, ['--app', 'shop'])
    assert.deepEqual(await snapshot(repo), before)
    if (code === null) {
      assert.equal(result.exit, 0, JSON.stringify(result))
      assert.deepEqual(result.data.validation, { mode: selective ? 'selective' : 'full', full: command, ...(selective ? { selective } : {}) })
      return
    }
    assert.equal(result.exit, 1, JSON.stringify(result))
    assert.equal(result.problems[0].code, code, JSON.stringify(result))
    assert.match(result.problems[0].fix, /\S/)
  }
  await check('bstack-no-such-executable', 'validation-command')
  await check('node shop.js', 'validation-command', 'node missing.js')
  await check('node shop.js', null)
  await check('npm run validate', 'validation-command')
  const pkg = (validate: string) => writeFile(join(repo, 'package.json'), JSON.stringify({
    scripts: { validate, check: 'npm run changed', changed: 'node shop.js changed' }
  }))
  await pkg('npm run check')
  await check('npm run validate', 'filtered-full', 'npm run changed')
  await pkg('node shop.js')
  await check('npm run validate', null, 'npm run changed')
  await check('make test-full', 'validation-command')
  const make = (target: string) => writeFile(join(repo, 'Makefile'), `test-full: ${target}\ncheck: changed\nchanged:\n\tnode shop.js changed\nall:\n\tnode shop.js\n`)
  await make('check')
  await check('make test-full', 'filtered-full', 'make changed')
  await make('all')
  await check('make test-full', null, 'make changed')
})
