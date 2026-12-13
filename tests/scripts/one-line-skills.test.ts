import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (path: string) => readFile(join(root, path), 'utf8')
const userOnlySkills = [
  'bstack-mode',
  'formal-verification',
  'foundation',
  'halve',
  'hill-climb',
  'maintenance',
  'optimize-audit',
  'prune-tests'
]

test('shared references are single-sourced in runtime/references and copied identically into consuming skills', async () => {
  const metricContract = await read('runtime/references/metric-contract.md')
  const testing = await read('runtime/references/testing.md')
  const mutationPruning = await read('runtime/references/mutation-pruning.md')
  for (const skill of ['hill-climb', 'halve', 'prune-tests']) {
    assert.equal(await read(`skills/${skill}/references/metric-contract.md`), metricContract, skill)
  }
  for (const skill of ['verification', 'prune-tests']) {
    assert.equal(await read(`skills/${skill}/references/testing.md`), testing, skill)
    assert.equal(await read(`skills/${skill}/references/mutation-pruning.md`), mutationPruning, skill)
  }
})

test('shared metric contract states all five one-line execution rules and worktree PR delivery', async () => {
  const text = await read('runtime/references/metric-contract.md')
  for (const pattern of [
    /named target is enough to start/i,
    /new branch in a new (?:`git worktree`|worktree)/i,
    /open a PR/i,
    /wait for the user's approval before merging/i,
    /no remote exists, leave the branch/i,
    /`?"100x"`? and `?"half"`? are directions, not pass conditions/i,
    /never edits the measurement/i,
    /own numbers are never the result/i,
    /no verification kit/i,
    /forbids shrinking benchmark workloads.*prune-tests.*right-sizing/i
  ]) {
    assert.match(text, pattern)
  }
})

test('hill-climb covers empirical triggers, profiling ceiling, held-out comparison, anti-gaming and design escalation', async () => {
  const text = await read('skills/hill-climb/SKILL.md')
  for (const pattern of [
    /make this 100x faster/i,
    /more efficient/i,
    /high quality/i,
    /measure it empirically/i,
    /Profile first/i,
    /ceiling/i,
    /Remove work before speeding it up/i,
    /Keep going past the first win/i,
    /design change/i,
    /held-out inputs/i,
    /skipped work, smaller inputs, benchmark-only branches, weaker validation and cost moved outside the timer/i,
    /maintainability still holds.*clear, idiomatic code over fragile micro-obfuscation/i,
    /no verification kit/i
  ]) {
    assert.match(text, pattern)
  }
})

test('halve covers observable inventory, cut order, feature cuts, separate counts, anti-gaming and dynamic loading', async () => {
  const text = await read('skills/halve/SKILL.md')
  for (const pattern of [
    /delete half of the codebase while still ensuring nothing breaks/i,
    /CLI.*API.*UI.*config keys.*stored data.*scheduled jobs/is,
    /Dead code/i,
    /Unused dependencies/i,
    /Duplicates/i,
    /Needless layers/i,
    /feature cuts/i,
    /production.*test lines separately/is,
    /minifying, moving code into config, generated files or dependencies, and editing surviving tests/i,
    /No static callers is not proof where loading is dynamic/i,
    /these listed behaviours still work/i,
    /never `"nothing breaks"`/i
  ]) {
    assert.match(text, pattern)
  }
  const checked = spawnSync(process.execPath, [join(root, 'scripts/check-package.mjs'), '--skill', join(root, 'skills/halve')], { encoding: 'utf8' })
  assert.equal(checked.status, 0, checked.stdout + checked.stderr)
})

test('prune-tests covers seeded bugs, per-test evidence, cold/warm separation, anti-gaming and security exemptions', async () => {
  const text = await read('skills/prune-tests/SKILL.md')
  for (const pattern of [
    /delete any low value tests and make it 100x faster/i,
    /delete half the tests/i,
    /seed a frozen set of/i,
    /every single seeded bug/i,
    /evidence for each deleted test/i,
    /cold.*warm/is,
    /setup.*workers.*sleeps/is,
    /separately from deletions/i,
    /right-sizing oversized synthetic test data or iteration counts.*boundary condition.*separately from deletions/is,
    /skip.*nightly.*not a speed-up/is,
    /Never delete security, authentication, authorization/i,
    /references\/testing\.md/,
    /references\/mutation-pruning\.md/,
    /references\/metric-contract\.md/
  ]) {
    assert.match(text, pattern)
  }
  const checked = spawnSync(process.execPath, [join(root, 'scripts/check-package.mjs'), '--skill', join(root, 'skills/prune-tests')], { encoding: 'utf8' })
  assert.equal(checked.status, 0, checked.stdout + checked.stderr)
})

test('user-only skills restrict Scope to explicit invocation and bstack-mode marks and names them instead of starting them', async () => {
  for (const name of userOnlySkills) {
    const doc = await read(`skills/${name}/SKILL.md`)
    const scope = doc.match(/^## Scope\r?\n([\s\S]*?)(?=\r?\n## |(?![\s\S]))/m)?.[1] ?? ''
    assert.match(scope, /explicitly invokes/i, `${name} Scope must require explicit invocation`)
    assert.match(scope, /Do not start it implicitly/i, `${name} Scope must forbid implicit start`)
  }
  const router = await read('skills/bstack-mode/SKILL.md')
  const routingSection = router.match(/^## Route to the right skill\r?\n([\s\S]*?)(?=\r?\n## |(?![\s\S]))/m)?.[1] ?? ''
  assert.match(routingSection, /do not start it yourself/i)
  assert.match(routingSection, /for the user to type/i)
  const rows = routingSection.split(/\r?\n/).filter(line => /^\s*\|.*\|\s*$/.test(line)).slice(2)
  const userOnlySet = new Set(userOnlySkills)
  for (const row of rows) {
    const skillMatch = row.match(/`\/([a-z][a-z0-9-]*)(?:\s+[^`]+)?`/)
    assert.ok(skillMatch, row)
    const target = skillMatch[1]
    const expectedStart = userOnlySet.has(target) ? '`user-only`' : '`model`'
    assert.ok(row.includes(`| ${expectedStart} |`), `bstack-mode row for /${target} must be marked ${expectedStart}: ${row}`)
  }
  for (const required of ['halve', 'prune-tests', 'hill-climb']) {
    assert.ok(rows.some(row => row.includes(`\`/${required}\``)), `bstack-mode must route /${required}`)
  }
})
