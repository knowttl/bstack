import test from 'node:test'
import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { readFile, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { emptyRepo, git, runMaintenance, runVerification } from './discovery-fixture.ts'
import full from '../inputs/validation/kit-full.json' with { type: 'json' }
import selective from '../inputs/validation/kit-selective.json' with { type: 'json' }
import missingFull from '../inputs/validation/kit-broken-missing-full.json' with { type: 'json' }

const makefile = `test-full:
\t@node checks.cjs
test-changed:
\t@node selector.cjs
`
const selector = `if (process.env.FALLBACK === 'yes') {
  require('node:child_process').execFileSync('make', ['test-full'], { stdio: 'inherit' })
} else {
  process.env.SELECTED = 'yes'
  require('./checks.cjs')
}
`
const checks = `if (!process.env.SELECTED) console.log('unrelated')
console.log('lint')
require('node:assert/strict').equal(typeof require('./shop.js'), 'number')
console.log('core')
require('node:assert/strict').ok(Number.isInteger(require('./shop.js')))
console.log('api')
require('node:assert/strict').ok(require('./api.cjs') > 0)
console.log('web')
require('node:assert/strict').equal(require('./web.cjs'), 10)
`

async function observations(repo: string, validation: typeof full.validation & { selective?: string }) {
  const comparison = { base_sha: 'a'.repeat(40), head_sha: git(repo, 'rev-parse', 'HEAD') }
  const suite = ['unrelated', 'lint', 'core', 'api', 'web']
  const graph = spawnSync(process.execPath, ['-e', `
    const depends = mod => mod.filename === require.resolve('./shop.js') || mod.children.some(depends)
    const affected = ['api', 'web'].filter(id => {
      const path = require.resolve('./' + id + '.cjs')
      require(path)
      return depends(require.cache[path])
    })
    console.log(JSON.stringify(affected))
  `], { cwd: repo, encoding: 'utf8' })
  assert.equal(graph.status, 0, graph.stderr)
  const affected = JSON.parse(graph.stdout) as string[]
  assert.deepEqual(affected, ['api', 'web'])
  const run = (kind: string) => {
    const command = kind === 'full' ? validation.full : validation.selective ?? validation.full
    const fallback = ['unknown', 'unresolved', 'protected'].includes(kind)
    const result = spawnSync('make', [command.split(' ')[1]], {
      cwd: repo, encoding: 'utf8', env: { ...process.env, MAKEFLAGS: '--no-print-directory', SELECTED: undefined, FALLBACK: fallback ? 'yes' : 'no' }
    })
    assert.ifError(result.error)
    assert.equal(result.status, kind === 'fault' ? 2 : 0, result.stderr)
    const executed = result.stdout.trim().split('\n')
    const mode = command === validation.full || fallback ? 'full' : 'selective'
    const selected = mode === 'full' ? suite : ['lint', 'core', ...affected]
    assert.deepEqual(executed, selected)
    return {
      kind, command, executed, filtered: mode === 'selective', exit: result.status,
      trace: command === validation.full ? ['node checks.cjs'] : fallback ? ['node selector.cjs', validation.full, 'node checks.cjs'] : ['node selector.cjs'],
      path: kind === 'source' || kind === 'fault' ? 'shop.js' : undefined,
      affected: kind === 'source' ? affected : undefined,
      failed: kind === 'fault' ? 'web' : undefined,
      evidence: {
        ...comparison, schema_version: 1, mode, full_fallback: fallback,
        selected, executed: [...executed], skipped: [] as { name: string; reason: string }[],
        result: kind === 'fault' ? 'failed' : 'passed'
      }
    }
  }
  const runs = [run('full')]
  if (validation.selective) runs.push(...['source', 'unknown', 'unresolved', 'protected'].map(run))
  await writeFile(join(repo, 'shop.js'), 'module.exports = 11')
  runs.push(run('fault'))
  await writeFile(join(repo, 'shop.js'), 'module.exports = 10')
  return { ...comparison, validation, suite, core: ['core'], sources: ['*.js'], runs }
}

function rejected(result: ReturnType<typeof runVerification>, code: string) {
  assert.equal(result.exit, 1, JSON.stringify(result))
  assert.equal(result.problems[0].code, code, JSON.stringify(result.problems))
  assert.match(result.problems[0].fix, /\S/)
}

for (const [name, plan] of Object.entries({ legacy: { ...full, validation: undefined }, full, selective })) {
  test(`kit scaffold, apply and check preserve a ${name} kit without a selection map`, async t => {
    const { directory, repo } = await emptyRepo(t)
    const env = { ...process.env, XDG_CACHE_HOME: join(directory, 'cache'), LOCALAPPDATA: join(directory, 'cache') }
    const path = join(directory, 'kit-plan.json')
    await writeFile(path, JSON.stringify(plan))
    await writeFile(join(repo, 'shop.js'), 'module.exports = 10')
    await writeFile(join(repo, 'api.cjs'), "module.exports = require('./shop.js')")
    await writeFile(join(repo, 'web.cjs'), "module.exports = require('./api.cjs')")
    await writeFile(join(repo, 'checks.cjs'), checks)
    await writeFile(join(repo, 'selector.cjs'), selector)
    await writeFile(join(repo, 'Makefile'), makefile)
    const scaffold = runVerification('kit scaffold', repo, env, ['--plan', path])
    assert.equal(scaffold.exit, 0, JSON.stringify(scaffold))
    const applied = runVerification('apply', repo, env, ['--plan', scaffold.data.path])
    assert.equal(applied.exit, 0, JSON.stringify(applied))
    const saved = JSON.parse(await readFile(join(repo, '.agents/skills/verify-shop/kit.json'), 'utf8'))
    assert.deepEqual(saved.validation, plan.validation)
    const guide = await readFile(join(repo, '.agents/skills/verify-shop/SKILL.md'), 'utf8')
    if (plan.validation) {
      assert.match(guide, name === 'full' ? /full-only repository-owned validation/ : /validation\.selective/)
      assert.match(guide, /zero tests executed per required test suite/i)
      assert.match(guide, /no Archon suite inventory contract/i)
    } else {
      assert.doesNotMatch(guide, /validation\.full/)
    }
    const input = join(directory, 'observations.json')
    const check = (extra: string[] = []) => runVerification('kit check', repo, env, ['--app', 'shop', ...extra])
    if (plan.validation) {
      git(repo, 'add', '.')
      git(repo, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'Applied validation kit')
      const withoutInput = check()
      assert.equal(withoutInput.exit, 0, JSON.stringify(withoutInput))
      const expectedSelective = 'selective' in plan.validation ? { selective: plan.validation.selective } : {}
      assert.deepEqual(withoutInput.data.validation, { mode: name === 'full' ? 'full' : 'selective', full: plan.validation.full, ...expectedSelective })
      const sweep = runMaintenance('sweep', repo, env)
      assert.deepEqual(sweep.problems.map((problem: { code: string }) => problem.code), ['contract-missing'])
      assert.deepEqual(sweep.data.coverageLimits, [])
      const trusted = await observations(repo, plan.validation)
      const inspect = async (report: typeof trusted) => {
        await writeFile(input, JSON.stringify(report))
        return check(['--input', input])
      }
      const filtered = structuredClone(trusted)
      filtered.runs[0].filtered = true
      rejected(await inspect(filtered), 'filtered-full')
      await writeFile(join(repo, 'shop.js'), 'module.exports = 11')
      rejected(await inspect(trusted), 'stale-evidence')
      await writeFile(join(repo, 'shop.js'), 'module.exports = 10')
      if (name === 'selective') {
        const broken = async (kind: string, code: string, edit: (run: typeof trusted.runs[number]) => void) => {
          const report = structuredClone(trusted)
          edit(report.runs.find(run => run.kind === kind)!)
          rejected(await inspect(report), code)
        }
        const local = join(repo, 'observations.json')
        await writeFile(local, JSON.stringify(trusted))
        rejected(check(['--input', local]), 'validation-required')
        await unlink(local)
        rejected(await inspect({ ...trusted, runs: trusted.runs.filter(run => run.kind !== 'unknown') }), 'validation-required')
        await writeFile(join(repo, 'Makefile'), 'test-full:\n\t@node checks.cjs\n')
        rejected(await inspect(trusted), 'validation-command')
        await writeFile(join(repo, 'Makefile'), makefile)
        await writeFile(join(repo, 'new.js'), 'module.exports = 1')
        const gap = await inspect(trusted)
        rejected(gap, 'uncovered-source')
        assert.equal(gap.problems[0].path, 'new.js')
        await unlink(join(repo, 'new.js'))
        const omit = (id: string) => (run: typeof trusted.runs[number]) => {
          run.executed = run.evidence.executed = run.evidence.selected = run.executed.filter(name => name !== id)
        }
        await broken('source', 'validation-command', run => { run.exit = 127 })
        await broken('source', 'stale-evidence', run => { run.evidence.head_sha = 'c'.repeat(40) })
        await broken('source', 'missing-mandatory', omit('lint'))
        await broken('source', 'missing-mandatory', omit('core'))
        await broken('source', 'missing-dependent', omit('web'))
        await broken('full', 'incomplete-suite', omit('api'))
        await broken('full', 'filtered-full', run => { run.trace.push(selective.validation.selective) })
        await broken('fault', 'seeded-fault-missed', run => {
          run.failed = undefined
          run.exit = 0
          run.evidence.result = 'passed'
        })
        for (const kind of ['unknown', 'unresolved', 'protected']) {
          await broken(kind, 'validation-fallback', run => {
            run.trace = []
            run.evidence.mode = 'selective'
            run.evidence.full_fallback = false
          })
        }
        for (const skipped of [[], [{ name: 'web', reason: 'unavailable' }]]) {
          await broken('source', 'missing-execution', run => {
            run.executed = run.evidence.executed = ['lint', 'core', 'api']
            run.evidence.skipped = skipped
          })
        }
        await broken('source', 'missing-execution', run => { run.executed = ['lint', 'core', 'api'] })
        const kit = join(repo, '.agents/skills/verify-shop/kit.json')
        const original = await readFile(kit, 'utf8')
        await writeFile(kit, JSON.stringify(missingFull))
        rejected(await inspect(trusted), 'missing-field')
        await writeFile(kit, JSON.stringify({ ...saved, validation: { ...saved.validation, mandatory: [] } }))
        rejected(await inspect(trusted), 'validation-policy')
        await writeFile(kit, JSON.stringify({ ...saved, validation: undefined }))
        rejected(await inspect(trusted), 'validation-policy')
        await writeFile(kit, original)
      }
      await writeFile(input, JSON.stringify(trusted))
    }
    const checked = check(plan.validation ? ['--input', input] : [])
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
