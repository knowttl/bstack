import test from 'node:test'
import assert from 'node:assert/strict'
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { build, emptyRepo, git, runArchitecture } from './discovery-fixture.ts'

const entry = join(resolve(dirname(fileURLToPath(import.meta.url)), '../..'), 'skills/architecture/scripts/architecture.mjs')

function commit(repo: string, message: string) {
  git(repo, 'add', '.')
  git(repo, '-c', 'user.name=Fixture author', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-qm', message)
  return git(repo, 'rev-parse', 'HEAD')
}

test('the architecture skill ships only the commands its procedure runs', () => {
  const result = spawnSync(process.execPath, [entry, '--help'], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(result.stdout.match(/^ {2}\S.*$/gm)!.map(line => line.trim()).sort(),
    ['apply', 'baseline check', 'cite-check', 'findings validate', 'measure', 'overlap', 'rule-proof', 'state show'])
})

test('a maintain pass finds the module added since the design was reviewed, its shared registry and a provable rule', async t => {
  const { directory, repo } = await emptyRepo(t)
  const env = { ...process.env, XDG_CACHE_HOME: join(directory, 'cache'), LOCALAPPDATA: join(directory, 'cache') }
  await mkdir(join(repo, 'src/core'), { recursive: true })
  await writeFile(join(repo, 'DESIGN.md'), '# Design\n\nThe core module owns pricing.\n')
  await writeFile(join(repo, 'src/core/price.mjs'), 'export const price = 1\n')
  await writeFile(join(repo, 'src/registry.mjs'), 'export const modules = ["core"]\n')
  const baseline = commit(repo, 'design reviewed')
  assert.equal(git(repo, 'log', '-1', '--format=%H', '--', 'DESIGN.md'), baseline)

  await mkdir(join(repo, 'src/billing'))
  await writeFile(join(repo, 'src/billing/invoice.mjs'), 'import { price } from "../core/price.mjs"\nexport const invoice = price\n')
  await writeFile(join(repo, 'src/registry.mjs'), 'export const modules = ["core", "billing"]\n')
  const added = commit(repo, 'add billing')
  await writeFile(join(repo, 'src/registry.mjs'), 'export const modules = ["core", "billing", "audit"]\n')
  const edited = commit(repo, 'register audit')

  const measured = runArchitecture('measure', repo, env, ['--range', `${baseline}..HEAD`])
  assert.equal(measured.exit, 0, JSON.stringify(measured))
  assert.deepEqual(measured.data.files.find((file: NonNullable<typeof measured.data.files>[number]) => file.path === 'src/billing/invoice.mjs').commits, [added])
  assert.deepEqual(measured.data.files.find((file: NonNullable<typeof measured.data.files>[number]) => file.path === 'src/registry.mjs').commits, [edited, added])
  assert.deepEqual(measured.data.files.find((file: NonNullable<typeof measured.data.files>[number]) => file.path === 'src/core/price.mjs').commits, [])

  const plans = ['billing', 'audit'].map(id => join(directory, `${id}.json`))
  await writeFile(plans[0], JSON.stringify({ schemaVersion: 1, id: 'billing', writePaths: ['src/billing/**', 'src/registry.mjs'], contracts: [] }))
  await writeFile(plans[1], JSON.stringify({ schemaVersion: 1, id: 'audit', writePaths: ['src/audit/**', 'src/registry.mjs'], contracts: [] }))
  const overlap = runArchitecture('overlap', repo, env, ['--plans', ...plans])
  assert.equal(overlap.exit, 0, JSON.stringify(overlap))
  assert.deepEqual(overlap.data.sharedPaths.map((shared: NonNullable<typeof overlap.data.sharedPaths>[number]) => shared.examplePath), ['src/registry.mjs'])

  const valid = join(directory, 'valid')
  const violation = join(directory, 'violation')
  for (const [root, source] of [[valid, 'import "./public.mjs"'], [violation, 'import "../core/private.mjs"']] satisfies [unknown, unknown][]) {
    await mkdir(root)
    await writeFile(join(root, 'source.mjs'), source)
  }
  const checkPlan = join(directory, 'check-plan.json')
  const rule = 'const source = require("node:fs").readFileSync("source.mjs", "utf8"); if (source.includes("/private")) { console.error("source.mjs:1: private-import: imports a private core module. Use ./public.mjs."); process.exit(1) }'
  await writeFile(checkPlan, JSON.stringify({ schemaVersion: 1, changeKind: 'feature', acceptanceSources: [{ id: 'design', path: 'DESIGN.md', contentHash: '0'.repeat(64) }],
    acceptanceCases: [{ id: 'boundary', sourceId: 'design', pointer: 'core', outcome: 'Private imports fail.', userJourney: false }],
    checks: [{ id: 'boundary', role: 'outcome', required: true, acceptanceCases: ['boundary'], inputScopes: ['**'],
      command: { executable: 'node', args: ['-e', rule], cwd: '.', versionArgs: ['--version'] } }] }))
  const proof = runArchitecture('rule-proof', repo, env, ['--check-plan', checkPlan, '--check-id', 'boundary', '--valid', valid, '--violation', violation, '--expect', 'private-import', '--replacement', './public.mjs'])
  assert.equal(proof.exit, 0, JSON.stringify(proof))
  assert.deepEqual(proof.data.cases.map((item: NonNullable<typeof proof.data.cases>[number]) => item.execution.exitCode), [0, 1])

  const debt = { rule: 'private-import', path: 'src/billing/invoice.mjs', key: 'core/price', reason: 'Billing predates the public pricing interface.', removalCondition: 'Import the public pricing interface.' }
  await writeFile(join(repo, 'baseline.json'), JSON.stringify({ schemaVersion: 1, entries: [debt] }))
  const violations = join(directory, 'violations.json')
  await writeFile(violations, JSON.stringify([{ rule: debt.rule, path: debt.path, key: debt.key }]))
  const retained = runArchitecture('baseline check', repo, env, ['--baseline', 'baseline.json', '--violations', violations])
  assert.equal(retained.exit, 0, JSON.stringify(retained))
  assert.deepEqual(retained.data.debt, [debt])
  await writeFile(violations, JSON.stringify([{ rule: debt.rule, path: debt.path, key: debt.key }, { rule: debt.rule, path: 'src/audit/log.mjs', key: 'core/price' }]))
  const rejected = runArchitecture('baseline check', repo, env, ['--baseline', 'baseline.json', '--violations', violations])
  assert.equal(rejected.exit, 1)
  assert.equal(rejected.problems[0].code, 'new-debt')
})

for (const { stack, command, violations } of [
  { stack: 'ts', command: { executable: 'npm', args: ['run', 'check'], cwd: '.', versionArgs: ['--version'] }, violations: [
    { path: 'src/discount.ts', source: 'export const discount = 1\n',
      expect: 'src/discount.ts:1: layout-convention: ', replacement: 'src/features/<feature>/discount.ts' },
    { path: 'src/features/checkout/index.ts', source: 'import { cart } from "../cart/index.ts"\nexport function checkout(total: number): string {\n  return `Paid ${cart(total)}`\n}\n',
      expect: 'src/features/checkout/index.ts:1: cross-feature-import: ', replacement: 'src/protocol/index.ts' },
    { path: 'src/features/refund/index.ts', source: 'export function refund(): number {\n  return 0\n}\n',
      expect: 'src/registry.ts:1: registry-stale: ', replacement: 'node layout.ts --write' }
  ] },
  { stack: 'py', command: { executable: 'python3', args: ['-B', 'layout.py'], cwd: '.', versionArgs: ['--version'] }, violations: [
    { path: 'app/discount.py', source: 'DISCOUNT = 1\n',
      expect: 'app/discount.py:1: layout-convention: ', replacement: 'app/features/<feature>/discount.py' },
    { path: 'app/features/checkout/__init__.py', source: 'from app.features.cart import total\n\ndef receipt(quantity: int) -> str:\n    return f"Paid {total(quantity)}"\n',
      expect: 'app/features/checkout/__init__.py:1: cross-feature-import: ', replacement: 'app/protocol/__init__.py' },
    { path: 'app/features/refund/__init__.py', source: 'def refund() -> int:\n    return 0\n',
      expect: 'app/registry.py:1: registry-stale: ', replacement: 'python3 layout.py --write' }
  ] }
]) {
  test(`${stack} layout convention passes the feature folders and rejects a misplaced file, a cross-feature import and an unregistered feature folder`, async t => {
    const directory = await mkdtemp(join(tmpdir(), 'bstack layout convention '))
    t.after(() => rm(directory, { recursive: true, force: true }))
    const env = { ...process.env, XDG_CACHE_HOME: join(directory, 'cache'), LOCALAPPDATA: join(directory, 'cache') }
    const valid = build(t, `${stack}-layout`)
    const plan = join(directory, 'plan.json')
    await writeFile(plan, JSON.stringify({ schemaVersion: 1, changeKind: 'feature',
      acceptanceSources: [{ id: 'design', path: 'DESIGN.md', contentHash: '0'.repeat(64) }],
      acceptanceCases: [{ id: 'layout', sourceId: 'design', pointer: 'layout', outcome: 'Each feature lives in its own isolated folder with colocated tests and a fresh registry.', userJourney: false }],
      checks: [{ id: 'layout', role: 'outcome', required: true, acceptanceCases: ['layout'], inputScopes: ['**'], command }] }))
    for (const [index, { path, source, expect, replacement }] of violations.entries()) {
      const violation = join(directory, `violation ${index}`)
      await cp(valid, violation, { recursive: true })
      await mkdir(dirname(join(violation, path)), { recursive: true })
      await writeFile(join(violation, path), source)
      const proof = runArchitecture('rule-proof', valid, env, ['--check-plan', plan, '--check-id', 'layout', '--valid', valid, '--violation', violation, '--expect', expect, '--replacement', replacement])
      assert.equal(proof.exit, 0, `${expect}${JSON.stringify(proof)}`)
      assert.deepEqual(proof.data.cases.map((item: NonNullable<typeof proof.data.cases>[number]) => [item.kind, item.status, item.execution.exitCode === 0]),
        [['valid', 'passed', true], ['violation', 'passed', false]])
    }
  })
}

test('architecture proves a 1000-code-line ceiling and pins existing oversized files in a shrinking baseline', async t => {
  const { directory, repo } = await emptyRepo(t)
  const env = { ...process.env, XDG_CACHE_HOME: join(directory, 'cache'), LOCALAPPDATA: join(directory, 'cache') }
  await writeFile(join(repo, 'DESIGN.md'), '# Design\n')
  commit(repo, 'seed design')
  const valid = join(directory, 'valid-lines')
  const violation = join(directory, 'violation-lines')
  await mkdir(valid)
  await mkdir(violation)
  const codeLines = (count: number) => Array.from({ length: count }, (_, index) => `export const v${index} = ${index}`).join('\n') + '\n'
  await writeFile(join(valid, 'module.mjs'), `\n${codeLines(1000)}\n`)
  await writeFile(join(violation, 'module.mjs'), codeLines(1001))
  const checker = 'const lines = require("node:fs").readFileSync("module.mjs", "utf8").split(/\\r?\\n/).filter(l => l.trim() && !l.trim().startsWith("//")); if (lines.length > 1000) { console.error("module.mjs:1: max-lines: file has " + lines.length + " code lines (limit 1000). Use smaller feature modules."); process.exit(1) }'
  const checkPlan = join(directory, 'lines-plan.json')
  await writeFile(checkPlan, JSON.stringify({ schemaVersion: 1, changeKind: 'feature', acceptanceSources: [{ id: 'design', path: 'DESIGN.md', contentHash: '0'.repeat(64) }],
    acceptanceCases: [{ id: 'max-lines', sourceId: 'design', pointer: 'god-files', outcome: 'Code files stay at or below 1000 code lines.', userJourney: false }],
    checks: [{ id: 'max-lines', role: 'outcome', required: true, acceptanceCases: ['max-lines'], inputScopes: ['**'],
      command: { executable: 'node', args: ['-e', checker], cwd: '.', versionArgs: ['--version'] } }] }))
  const proof = runArchitecture('rule-proof', repo, env, ['--check-plan', checkPlan, '--check-id', 'max-lines', '--valid', valid, '--violation', violation, '--expect', 'max-lines', '--replacement', 'smaller feature modules'])
  assert.equal(proof.exit, 0, JSON.stringify(proof))
  assert.deepEqual(proof.data.cases.map((item: NonNullable<typeof proof.data.cases>[number]) => item.execution.exitCode), [0, 1])

  const entryDebt = { rule: 'max-lines', path: 'src/legacy.mjs', key: 'high-water:1240', reason: 'Legacy god file awaiting split blueprint.', removalCondition: 'Split into billing and ledger feature folders under 1000 lines.' }
  await writeFile(join(repo, 'baseline.json'), JSON.stringify({ schemaVersion: 1, entries: [entryDebt] }))
  const violations = join(directory, 'line-violations.json')
  await writeFile(violations, JSON.stringify([{ rule: entryDebt.rule, path: entryDebt.path, key: entryDebt.key }]))
  assert.equal(runArchitecture('baseline check', repo, env, ['--baseline', 'baseline.json', '--violations', violations]).exit, 0)
  await writeFile(violations, JSON.stringify([{ rule: entryDebt.rule, path: entryDebt.path, key: 'high-water:1255' }]))
  const grown = runArchitecture('baseline check', repo, env, ['--baseline', 'baseline.json', '--violations', violations])
  assert.equal(grown.exit, 1)
  assert.ok(grown.problems.some((problem: NonNullable<typeof grown.problems>[number]) => problem.code === 'new-debt'))
})

test('architecture bundles boundary-and-type-discipline and separate-before-serializing-shared-state and defines the constraint ladder', async () => {
  const skillRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../skills/architecture')
  const [archRef, boundaryRef, typePrinciple, sharedStatePrinciple] = await Promise.all([
    readFile(join(skillRoot, 'references/architecture.md'), 'utf8'),
    readFile(join(skillRoot, 'references/boundary-checks.md'), 'utf8'),
    readFile(join(skillRoot, 'references/principles/boundary-and-type-discipline.md'), 'utf8'),
    readFile(join(skillRoot, 'references/principles/separate-before-serializing-shared-state.md'), 'utf8')
  ])
  assert.match(archRef, /^## Constraint ladder and trust tiers$/m)
  assert.match(boundaryRef, /^## Maximum code file length and god-file ratchet$/m)
  assert.match(typePrinciple, /^# Boundary and type discipline$/m)
  assert.match(sharedStatePrinciple, /^# Separate before serializing shared state$/m)
})

test('architecture documents hotspots mode and before-vs-after SVG visual review references', async () => {
  const skillRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../skills/architecture')
  const [skill, hotspotsRef, visualRef] = await Promise.all([
    readFile(join(skillRoot, 'SKILL.md'), 'utf8'),
    readFile(join(skillRoot, 'references/hotspots.md'), 'utf8'),
    readFile(join(skillRoot, 'references/visual-review.md'), 'utf8')
  ])
  assert.match(skill, /^## Hotspots checklist$/m)
  assert.ok(skill.includes('`references/hotspots.md`'))
  assert.ok(skill.includes('`references/visual-review.md`'))
  assert.match(hotspotsRef, /patchHotspots/)
  assert.match(hotspotsRef, /patchAreas/)
  assert.match(visualRef, /Before vs After inline SVGs/)
  assert.match(visualRef, /Take \/ Defer \/ Skip/)
})
