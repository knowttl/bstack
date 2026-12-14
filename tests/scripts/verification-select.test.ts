import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { emptyRepo, git, runVerification } from './discovery-fixture.ts'

function commit(repo: string, message: string) {
  git(repo, 'add', '-A')
  git(repo, '-c', 'user.name=Fixture Author', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-qm', message)
}

function basePlan(selection: Record<string, unknown>) {
  return {
    schemaVersion: 1,
    app: 'shop',
    description: 'Verify the shop CLI features.',
    surface: 'a Node CLI',
    isolation: 'Each run uses its own temp directory.',
    baseline: ['Node 24 is on PATH.'],
    launch: {
      command: [process.execPath, '-e', 'console.log("ready")'],
      ready: { output: 'ready' },
      readiness: 'Prints ready.',
      teardown: 'Process exits on its own.'
    },
    doctor: { command: [process.execPath, '-e', 'console.log("ok")'], asserts: 'Prints ok.' },
    drive: { harness: 'Node CLI', conventions: ['Run from repo root.'] },
    evidence: { directory: '.verification/shop', standards: ['Record stdout.'] },
    cleanup: { notes: ['Remove run directory.'] },
    helpers: [],
    selection,
    features: [{
      id: 'cart',
      title: 'Cart',
      summary: 'Calculates cart totals.',
      sourcePaths: ['src/features/cart/**'],
      subFeatures: [{ id: 'cart-total', description: 'Totals quantity.' }],
      entryPoints: ['Run node src/main.ts'],
      preconditions: ['Repo built.'],
      steps: [{ label: 'Run', command: [process.execPath, 'src/main.ts'], expect: 'Paid 24', match: 'Paid 24' }],
      gotchas: ['None.']
    }]
  }
}

async function createNodeFeatureRepo(t: import('node:test').TestContext) {
  const { directory, repo } = await emptyRepo(t)
  const env = { ...process.env, XDG_CACHE_HOME: join(directory, 'cache'), LOCALAPPDATA: join(directory, 'cache') }
  await mkdir(join(repo, 'src/features/cart'), { recursive: true })
  await mkdir(join(repo, 'src/protocol'), { recursive: true })
  await writeFile(join(repo, 'src/protocol/index.ts'), 'export type Money = number\n')
  await writeFile(join(repo, 'src/features/cart/index.ts'), 'export function total(qty: number): number { return qty * 12 }\n')
  await writeFile(join(repo, 'src/features/cart/feature.test.ts'), 'import test from "node:test"; import assert from "node:assert/strict"; import { total } from "./index.ts"; test("cart", () => assert.equal(total(2), 24))\n')
  await writeFile(join(repo, 'src/main.ts'), 'import { total } from "./features/cart/index.ts"; console.log(`Paid ${total(2)}`)\n')
  commit(repo, 'seed shop features')
  const call = (command: string, extra: readonly string[] = []) => runVerification(command, repo, env, extra)
  return { directory, repo, call }
}

test('kit select and kit check support opt-in maps under 5 minutes and {feature} templates for new feature folders', async t => {
  const { directory, repo, call } = await createNodeFeatureRepo(t)
  const coreCmd = { command: [process.execPath, 'src/main.ts'] }
  const fullSuite = { command: [process.execPath, '--test', 'src/features/cart/feature.test.ts'] }
  const planPath = join(directory, 'kit-plan.json')
  await writeFile(planPath, JSON.stringify(basePlan({
    fullSuite,
    fullSuiteMinutes: 2,
    fullSuiteRuns: ['post-merge', 'nightly'],
    sources: ['src/**'],
    core: [coreCmd],
    map: [
      {
        sources: ['src/features/{feature}/**'],
        tests: [{ command: [process.execPath, '--test', 'src/features/{feature}/feature.test.ts'] }]
      },
      { sources: ['src/protocol/**'], tests: [fullSuite] },
      { sources: ['src/main.ts'], tests: [coreCmd] }
    ],
    seededFault: { path: 'src/features/cart/index.ts', find: 'qty * 12', replace: 'qty * 13' }
  })))

  const scaffold = call('kit scaffold', ['--plan', planPath])
  assert.equal(scaffold.exit, 0, JSON.stringify(scaffold))
  assert.equal(call('apply', ['--plan', scaffold.data.path]).exit, 0)
  commit(repo, 'apply verification kit')

  const checked = call('kit check', ['--app', 'shop'])
  assert.equal(checked.exit, 0, JSON.stringify(checked))
  assert.deepEqual(checked.data.selection, { mode: 'selective', sources: 4, seededFault: 'caught' })

  await mkdir(join(repo, 'src/features/billing'), { recursive: true })
  await writeFile(join(repo, 'src/features/billing/index.ts'), 'export function charge(n: number): number { return n }\n')
  await writeFile(join(repo, 'src/features/billing/feature.test.ts'), 'import test from "node:test"; import assert from "node:assert/strict"; import { charge } from "./index.ts"; test("billing", () => assert.equal(charge(5), 5))\n')

  assert.equal(call('kit check', ['--app', 'shop']).exit, 0)
  const selected = call('kit select', ['--app', 'shop', '--base', 'HEAD'])
  assert.equal(selected.exit, 0, JSON.stringify(selected))
  assert.deepEqual(selected.data, {
    mode: 'selective',
    reason: 'mapped',
    changed: ['src/features/billing/feature.test.ts', 'src/features/billing/index.ts'],
    unmapped: [],
    commands: [
      coreCmd,
      { command: [process.execPath, '--test', 'src/features/billing/feature.test.ts'] }
    ]
  })

  await writeFile(join(repo, 'src/rogue.ts'), 'export const x = 1\n')
  const fallback = call('kit select', ['--app', 'shop', '--base', 'HEAD'])
  assert.equal(fallback.exit, 0, JSON.stringify(fallback))
  assert.equal(fallback.data.mode, 'full')
  assert.equal(fallback.data.reason, 'unmapped')
  assert.deepEqual(fallback.data.unmapped, ['src/rogue.ts'])
})

test('kit select and kit check support mirrored production and test trees with {feature} templates', async t => {
  const { directory, repo } = await emptyRepo(t)
  const env = { ...process.env, XDG_CACHE_HOME: join(directory, 'cache'), LOCALAPPDATA: join(directory, 'cache') }
  await mkdir(join(repo, 'src/main/cart'), { recursive: true })
  await mkdir(join(repo, 'src/test/cart'), { recursive: true })
  await writeFile(join(repo, 'src/main/cart/index.ts'), 'export function total(qty: number): number { return qty * 12 }\n')
  await writeFile(join(repo, 'src/test/cart/cart.test.ts'), 'import test from "node:test"; import assert from "node:assert/strict"; import { total } from "../../main/cart/index.ts"; test("cart", () => assert.equal(total(2), 24))\n')
  commit(repo, 'seed mirrored layout')
  const call = (command: string, extra: readonly string[] = []) => runVerification(command, repo, env, extra)
  const coreCmd = { command: [process.execPath, '-e', 'console.log("ok")'] }
  const fullSuite = { command: [process.execPath, '--test', 'src/test/cart/cart.test.ts'] }
  const planPath = join(directory, 'mirrored-plan.json')
  const plan = basePlan({
    fullSuite,
    fullSuiteMinutes: 1,
    fullSuiteRuns: ['post-merge'],
    sources: ['src/main/**', 'src/test/**'],
    core: [coreCmd],
    map: [{
      sources: ['src/main/{feature}/**', 'src/test/{feature}/**'],
      tests: [{ command: [process.execPath, '--test', 'src/test/{feature}/{feature}.test.ts'] }]
    }],
    seededFault: { path: 'src/main/cart/index.ts', find: 'qty * 12', replace: 'qty * 13' }
  })
  plan.features[0].sourcePaths = ['src/main/cart/**']
  await writeFile(planPath, JSON.stringify(plan))

  const scaffold = call('kit scaffold', ['--plan', planPath])
  assert.equal(scaffold.exit, 0, JSON.stringify(scaffold))
  assert.equal(call('apply', ['--plan', scaffold.data.path]).exit, 0)
  commit(repo, 'apply mirrored kit')

  assert.deepEqual(call('kit check', ['--app', 'shop']).data.selection, { mode: 'selective', sources: 2, seededFault: 'caught' })

  await mkdir(join(repo, 'src/main/shipping'), { recursive: true })
  await mkdir(join(repo, 'src/test/shipping'), { recursive: true })
  await writeFile(join(repo, 'src/main/shipping/index.ts'), 'export function rate(): number { return 7 }\n')
  await writeFile(join(repo, 'src/test/shipping/shipping.test.ts'), 'import test from "node:test"; import assert from "node:assert/strict"; import { rate } from "../../main/shipping/index.ts"; test("shipping", () => assert.equal(rate(), 7))\n')

  assert.equal(call('kit check', ['--app', 'shop']).exit, 0)
  const selected = call('kit select', ['--app', 'shop', '--base', 'HEAD'])
  assert.equal(selected.exit, 0, JSON.stringify(selected))
  assert.deepEqual(selected.data.commands, [
    coreCmd,
    { command: [process.execPath, '--test', 'src/test/shipping/shipping.test.ts'] }
  ])
})

test('kit scaffold rejects invalid {feature} template configurations', async t => {
  const { directory, call } = await createNodeFeatureRepo(t)
  const coreCmd = { command: [process.execPath, 'src/main.ts'] }
  const fullSuite = { command: [process.execPath, '--test', 'src/features/cart/feature.test.ts'] }
  for (const [label, sources, tests] of [
    ['test uses {feature} without capturing it in sources', ['src/features/**'], [{ command: [process.execPath, '--test', 'src/features/{feature}/feature.test.ts'] }]],
    ['wildcard ** precedes {feature}', ['**/features/{feature}/**'], [{ command: [process.execPath, '--test', 'src/features/{feature}/feature.test.ts'] }]],
    ['unknown placeholder token', ['src/features/{module}/**'], [coreCmd]]
  ] satisfies [string, string[], { command: string[] }[]][]) {
    const planPath = join(directory, `${label.replaceAll(/\W+/g, '-')}.json`)
    await writeFile(planPath, JSON.stringify(basePlan({
      fullSuite,
      fullSuiteMinutes: 10,
      fullSuiteRuns: ['post-merge'],
      sources: ['src/**'],
      core: [coreCmd],
      map: [{ sources, tests }, { sources: ['src/protocol/**', 'src/main.ts'], tests: [coreCmd] }],
      seededFault: { path: 'src/features/cart/index.ts', find: 'qty * 12', replace: 'qty * 13' }
    })))
    const result = call('kit scaffold', ['--plan', planPath])
    assert.equal(result.status, 'failed', label)
    assert.equal(result.problems[0].code, 'invalid-feature-template', `${label}: ${JSON.stringify(result)}`)
  }
})
