import test from 'node:test'
import assert from 'node:assert/strict'
import { appendFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { build, git, snapshot } from './discovery-fixture.ts'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const entry = join(root, 'skills/plan/scripts/plan.mjs')
const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')

async function planCheck(t: import('node:test').TestContext, flag: string, target: string, plan: unknown) {
  const directory = await mkdtemp(join(tmpdir(), 'bstack plan ü & '))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const file = join(directory, 'plan.json')
  await writeFile(file, JSON.stringify(plan))
  const env = { ...process.env, HOME: directory, USERPROFILE: directory, XDG_CACHE_HOME: join(directory, 'cache'), LOCALAPPDATA: join(directory, 'cache') }
  const result = spawnSync(process.execPath, [entry, 'plan', 'check', flag, target, '--plan', file, '--json'], { encoding: 'utf8', env })
  assert.equal(result.stderr, '')
  return { exit: result.status, ...JSON.parse(result.stdout) }
}

const citation = (bytes: Buffer, path: string, needle: string, state = { kind: 'sha256', value: sha256(bytes) }) =>
  ({ location: `${path}:${bytes.toString('utf8').split('\n').findIndex(line => line.includes(needle)) + 1}`, state })

const unit = (id: string, title: string, dependsOn: never[] | string[], design: { location: string; state: { kind: string; value: string; }; }, evidence: ({ kind: string; ref: string; } | { kind: string; ref: string; nonFunctionalTarget: string; })[] | { kind: string; ref: string; }[]) => ({ id, title, core: true, userFacing: false, dependsOn, design: [design], boundary: 'pantry storage', doneWhen: [`${title} works for the user`], evidence })

async function pantryPlan(t: import('node:test').TestContext) {
  const target = build(t, 'design-only-idea')
  const bytes = await readFile(join(target, 'design.md'))
  const plan = { schemaVersion: 1, title: 'Pantry list plan', units: [
    unit('U1', 'Record a pantry item', [], citation(bytes, 'design.md', '### S1'), [{ kind: 'check', ref: 'add-item unit test' },
      { kind: 'check', ref: 'add-item timing check', nonFunctionalTarget: 'Adding an item takes under 200 ms with 500 items stored' }]),
    unit('U2', 'Build the shopping list', ['U1'], citation(bytes, 'design.md', '### S2'), [{ kind: 'kit-feature', ref: 'shopping-list' }]),
    unit('U3', 'Clear bought items', ['U2'], citation(bytes, 'design.md', '### S3'), [{ kind: 'check', ref: 'clear-list unit test' }])
  ] }
  return { target, bytes, plan }
}

test('the plan skill ships only the commands its procedure runs', () => {
  const result = spawnSync(process.execPath, [entry, '--help'], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(result.stdout.match(/^ {2}\S.*$/gm)!.map(line => line.trim()).sort(), ['apply', 'cite-check', 'plan check', 'plan render', 'prepare-apply', 'state show'])
})

test('a valid plan for a design-only idea lists its units dependencies first and writes nothing', async t => {
  const { target, plan } = await pantryPlan(t)
  plan.units.reverse()
  const before = await snapshot(target)
  const result = await planCheck(t, '--workspace', target, plan)
  assert.equal(result.exit, 0, JSON.stringify(result))
  assert.deepEqual(result.data, { units: 3, citationsChecked: 3, order: ['U1', 'U2', 'U3'] })
  assert.deepEqual(await snapshot(target), before)
})

for (const [name, mutate, codes, message] of [
  ['a unit with no evidence', (plan: Awaited<ReturnType<typeof pantryPlan>>['plan']) => { plan.units[1].evidence = [] }, ['unit-no-evidence']],
  ['a dependency cycle', (plan: Awaited<ReturnType<typeof pantryPlan>>['plan']) => { plan.units[0].dependsOn = ['U3'] }, ['dependency-cycle'], /U1 -> U3 -> U2 -> U1/],
  ['a unit that depends on itself', (plan: Awaited<ReturnType<typeof pantryPlan>>['plan']) => { plan.units[1].dependsOn = ['U2'] }, ['dependency-cycle'], /U2 -> U2/],
  ['a dependency on a unit the plan lacks', (plan: Awaited<ReturnType<typeof pantryPlan>>['plan']) => { plan.units[1].dependsOn = ['U9'] }, ['unknown-dependency']],
  ['a unit with no design citation', (plan: Awaited<ReturnType<typeof pantryPlan>>['plan']) => { plan.units[0].design = [] }, ['min-items']],
  ['a duplicate unit ID', (plan: Awaited<ReturnType<typeof pantryPlan>>['plan']) => { plan.units[1].id = 'U1' }, ['duplicate-id']],
  ['a citation line beyond the design', (plan: Awaited<ReturnType<typeof pantryPlan>>['plan']) => { plan.units[0].design[0].location = 'design.md:999' }, ['citation-line-out-of-range']],
  ['a citation of a missing file', (plan: Awaited<ReturnType<typeof pantryPlan>>['plan']) => { plan.units[0].design[0].location = 'missing.md:1' }, ['citation-file-unavailable']]
] satisfies [unknown, unknown, unknown, unknown?][]) {
  test(`plan check rejects ${name}`, async t => {
    const { target, plan } = await pantryPlan(t)
    mutate(plan)
    const result = await planCheck(t, '--workspace', target, plan)
    assert.equal(result.exit, 1, JSON.stringify(result))
    assert.deepEqual(result.problems.map((problem: NonNullable<typeof result.problems>[number]) => problem.code), codes)
    if (message) assert.match(result.problems[0].message, message)
  })
}

for (const [name, kit, evidence, exit, codes] of [
  ['rejects a user-facing unit that names no kit feature when the project has a kit', true, [{ kind: 'check', ref: 'clear-list unit test' }], 1, ['unit-no-kit-feature']],
  ['accepts a user-facing unit that names a kit feature when the project has a kit', true, [{ kind: 'check', ref: 'clear-list unit test' }, { kind: 'kit-feature', ref: 'clear-bought-items' }], 0, undefined],
  ['accepts a user-facing unit that names no kit feature when the project has no kit', false, [{ kind: 'check', ref: 'clear-list unit test' }], 0, undefined]
] satisfies [unknown, unknown, unknown, unknown, unknown][]) {
  test(`plan check ${name}`, async t => {
    const { target, plan } = await pantryPlan(t)
    if (kit) await mkdir(join(target, '.agents/skills/verify-pantry'), { recursive: true })
    Object.assign(plan.units[2], { userFacing: true, evidence })
    const result = await planCheck(t, '--workspace', target, plan)
    assert.equal(result.exit, exit, JSON.stringify(result))
    if (codes) assert.deepEqual(result.problems.map((problem: NonNullable<typeof result.problems>[number]) => problem.code), codes)
  })
}

test('plan check accepts check-only evidence when a verify-prefixed regular file is present', async t => {
  const { target, plan } = await pantryPlan(t)
  await mkdir(join(target, '.agents/skills'), { recursive: true })
  await writeFile(join(target, '.agents/skills/verify-notes.md'), '# Verification notes\n')
  plan.units[2].userFacing = true
  const result = await planCheck(t, '--workspace', target, plan)
  assert.equal(result.exit, 0, JSON.stringify(result))
})

test('plan check rejects a design citation after the design changes', async t => {
  const { target, plan } = await pantryPlan(t)
  await appendFile(join(target, 'design.md'), '- N3: Export finishes in under 1 second.\n')
  const result = await planCheck(t, '--workspace', target, plan)
  assert.equal(result.exit, 1, JSON.stringify(result))
  assert.deepEqual(result.problems.map((problem: NonNullable<typeof result.problems>[number]) => problem.code), ['stale-citation', 'stale-citation', 'stale-citation'])
})

test('plan check accepts revision-bound citations of an existing repo and rejects them once the design changes', async t => {
  const target = build(t, 'plan-existing-repo')
  const revision = { kind: 'revision', value: git(target, 'rev-parse', 'HEAD') }
  const design = await readFile(join(target, 'docs/export-design.md'))
  const plan = { schemaVersion: 1, title: 'Export plan', units: [
    unit('U1', 'Export saved articles', [], citation(design, 'docs/export-design.md', '### S1', revision), [{ kind: 'check', ref: 'export round-trip test' }]),
    unit('U2', 'Import a backup file', ['U1'], citation(await readFile(join(target, 'DESIGN.md')), 'DESIGN.md', 'The queue owns', revision), [{ kind: 'check', ref: 'import refusal test' }])
  ] }
  const accepted = await planCheck(t, '--repo', target, plan)
  assert.equal(accepted.exit, 0, JSON.stringify(accepted))
  assert.deepEqual(accepted.data, { units: 2, citationsChecked: 2, order: ['U1', 'U2'] })
  await appendFile(join(target, 'docs/export-design.md'), '- N2: Import takes under 1 second.\n')
  const rejected = await planCheck(t, '--repo', target, plan)
  assert.equal(rejected.exit, 1, JSON.stringify(rejected))
  assert.deepEqual(rejected.problems.map((problem: NonNullable<typeof rejected.problems>[number]) => problem.code), ['stale-citation'])
})

test('plan check without a plan is a usage error', () => {
  const result = spawnSync(process.execPath, [entry, 'plan', 'check', '--workspace', tmpdir(), '--json'], { encoding: 'utf8' })
  assert.equal(result.status, 3)
  assert.equal(JSON.parse(result.stdout).problems[0].code, 'missing-plan')
})

test('plan check enforces core-on-core, spike userFacing false, estimatedLines ceiling, and accepts migration metadata', async t => {
  const { target, bytes } = await pantryPlan(t)
  const cite = citation(bytes, 'design.md', '### S1')
  const invalid = {
    schemaVersion: 1,
    title: 'Bad plan',
    units: [
      { ...unit('U1', 'Spike: check speed', [], cite, [{ kind: 'check', ref: 'bench' }]), core: false, userFacing: true },
      { ...unit('U2', 'Core build', ['U1'], cite, [{ kind: 'check', ref: 'unit test' }]), core: true, estimatedLines: 950 }
    ]
  }
  const rejected = await planCheck(t, '--workspace', target, invalid)
  assert.equal(rejected.exit, 1, JSON.stringify(rejected))
  assert.deepEqual(rejected.problems.map((p: { code: string }) => p.code).sort(), ['core-depends-on-non-core', 'spike-user-facing', 'unit-too-large'])

  const migration = {
    schemaVersion: 1,
    title: 'Migration plan',
    removalCondition: 'src/done.ts',
    temporaryBreakage: 'Internal helpers may fail between U1 and U2.',
    boundaryChecks: ['npm run typecheck'],
    completionChecks: ['npm test'],
    units: [
      { ...unit('U1', 'Add schema', [], cite, [{ kind: 'check', ref: 'schema test' }]), estimatedLines: 120, filesToTouch: ['src/schema.ts'], verifyCommand: 'npm test -- schema', outOfScope: ['UI updates'] }
    ]
  }
  const accepted = await planCheck(t, '--workspace', target, migration)
  assert.equal(accepted.exit, 0, JSON.stringify(accepted))
})

test('plan render outputs sweep-compatible Markdown with handoff fields and feeds prepare-apply cleanly', async t => {
  const { target, bytes } = await pantryPlan(t)
  const cite = citation(bytes, 'design.md', '### S1')
  const scratch = await mkdtemp(join(tmpdir(), 'bstack plan render '))
  t.after(() => rm(scratch, { recursive: true, force: true }))
  const planFile = join(scratch, 'plan.json')
  const renderedMd = join(scratch, 'plan.md')
  await writeFile(planFile, JSON.stringify({
    schemaVersion: 1,
    title: 'Pantry plan',
    purpose: 'Build pantry tracking.',
    removalCondition: 'src/pantry.ts',
    units: [
      { ...unit('U1', 'Record item', [], cite, [{ kind: 'check', ref: 'unit test' }]), estimatedLines: 180, filesToTouch: ['src/pantry.ts'], verifyCommand: 'npm test -- pantry', outOfScope: ['export'] }
    ]
  }))
  const env = { ...process.env, HOME: scratch, USERPROFILE: scratch, XDG_CACHE_HOME: join(scratch, 'cache'), LOCALAPPDATA: join(scratch, 'cache') }
  const rendered = spawnSync(process.execPath, [entry, 'plan', 'render', '--workspace', target, '--plan', planFile, '--out', renderedMd, '--json'], { encoding: 'utf8', env })
  assert.equal(rendered.status, 0, rendered.stderr + rendered.stdout)
  const md = await readFile(renderedMd, 'utf8')
  assert.match(md, /^Design: `design\.md:\d+`$/m)
  assert.match(md, /Remove this plan when `src\/pantry\.ts` exists\./)
  assert.match(md, /Files to touch: `src\/pantry\.ts`/)
  assert.match(md, /Verify command: `npm test -- pantry`/)
  const prepared = spawnSync(process.execPath, [entry, 'prepare-apply', '--workspace', target, '--file', 'docs/plan.md', '--from', renderedMd, '--out', scratch, '--json'], { encoding: 'utf8', env })
  assert.equal(prepared.status, 0, prepared.stderr + prepared.stdout)
  const { data } = JSON.parse(prepared.stdout)
  const applied = spawnSync(process.execPath, [entry, 'apply', '--workspace', target, '--plan', data.changeSet, '--json'], { encoding: 'utf8', env })
  assert.equal(applied.status, 0, applied.stderr + applied.stdout)
  assert.equal(await readFile(join(target, 'docs/plan.md'), 'utf8'), md)
})
