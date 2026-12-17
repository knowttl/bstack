import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { chmod, cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, git, runFormal, runMaintenance, snapshot } from './discovery-fixture.ts'
import { sharedSeedSync } from './fixture-seed.ts'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const entry = join(root, 'skills/formal-verification/scripts/formal-verification.mjs')
const fixtures = join(root, 'tests/fixtures')
const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
const suite = '.agents/skills/formal-charge-once'
const pin = readPin(readFileSync(join(fixtures, 'formal-charge-once/FIXTURE.md'), 'utf8'))
const platform = `${process.platform}-${process.arch}`
const checkerPath = join(root, 'node_modules/everystate/native', platform, process.platform === 'win32' ? 'everystate.exe' : 'everystate')
const delimiter = process.platform === 'win32' ? ';' : ':'
const violation = 'Invariant NoDoubleCharge is violated'

type PlanOptions = {
  model?: { name: string; content: string }[]
  steps?: { action: string; code: string; atomicBecause: string }[]
  tool?: string
  command?: string[]
  syncCommit?: string | null
}
type Fixture = {
  repo: string; cache: string; env: NodeJS.ProcessEnv; tool: string;
  call: (command: string, extra?: readonly string[]) => ReturnType<typeof runFormal>
  plan: (options?: PlanOptions) => ReturnType<typeof plan>
  write: (value: unknown) => Promise<string>
  apply: (value: unknown, extra?: readonly string[]) => Promise<ReturnType<typeof runFormal>>
  commit: (message: string) => void
  check: () => ReturnType<typeof runFormal>
}

function readPin(record: string) {
  const checker = /^- Checker: `(?<name>[^@`]+)@(?<version>[^`]+)`, release <(?<url>https:\S+)>, reporting "(?<reporting>[^"]+)"\.$/m.exec(record)?.groups
  assert.ok(checker, 'formal-charge-once/FIXTURE.md must record the checker package, version, release URL and reported version on its "- Checker:" line')
  const hashes = Object.fromEntries([...record.matchAll(/^- sha256 (?<platform>[a-z0-9]+-[a-z0-9]+): `(?<hash>[0-9a-f]{64})`$/gm)].map(match => [match.groups!.platform, match.groups!.hash]))
  assert.ok(Object.keys(hashes).length > 0, 'formal-charge-once/FIXTURE.md must record one "- sha256 <platform>-<arch>: `<hash>`" line per platform')
  return { name: checker.name, version: checker.version, url: checker.url, reporting: checker.reporting, hashes }
}

function requireChecker() {
  const expected = pin.hashes[platform]
  const help = `The pinned checker ${pin.name}@${pin.version} for ${platform} must be at ${checkerPath} with sha256 ${expected ?? '(no pin for this platform)'}. Run npm ci.`
  assert.ok(expected, help)
  const bytes = existsSync(checkerPath) ? readFileSync(checkerPath) : null
  assert.ok(bytes && sha256(bytes) === expected, help)
  return bytes
}

async function modelFiles(tla: string) {
  return Promise.all([['ChargeOnce.tla', tla], ['ChargeOnce.cfg', 'formal-charge-once/formal/ChargeOnce.cfg']].map(async ([name, path]) => ({ name, content: await readFile(join(fixtures, path), 'utf8') })))
}

async function plan(repo: string, { model, steps, tool, command, syncCommit = git(repo, 'rev-parse', 'HEAD') }: PlanOptions = {}) {
  return {
    schemaVersion: 1, target: 'charge-once', description: 'Prove that an order is charged at most once however two workers interleave.',
    tool: { name: 'Everystate', path: 'tools/everystate', sha256: tool, version: pin.reporting },
    evidenceDirectory: '.formal-evidence/charge-once',
    properties: [{
      id: 'charge-once', title: 'Charge once', statement: 'However two workers interleave, an order is charged at most once.', harm: 'A customer is charged twice for one order.',
      design: { location: 'PROPERTY.md:5', state: { kind: 'sha256', value: sha256(await readFile(join(repo, 'PROPERTY.md'))) } },
      sourcePaths: ['src/charge.ts'], ...(syncCommit && { syncCommit }), bounds: ['Two workers and one order.'], assumptions: ['store.compareAndSet is atomic, trusted from the store documentation.'],
      check: { command: command ?? ['tools/everystate', '-config', `${suite}/model/ChargeOnce.cfg`, '-workers', '1', `${suite}/model/ChargeOnce.tla`], violation },
      modelFiles: model ?? await modelFiles('formal-charge-once/formal/ChargeOnce.tla'),
      steps: steps ?? [
        { action: 'Claim(w)', code: 'src/charge.ts:2', atomicBecause: 'compareAndSet reads and writes the status in one atomic store call' },
        { action: 'Charge(w)', code: 'src/charge.ts:3', atomicBecause: 'one call to the payment gateway' },
        { action: 'Finish(w)', code: 'src/charge.ts:4', atomicBecause: 'one write of the final status' }
      ]
    }]
  }
}

const brokenSteps = [
  { action: 'Read(w)', code: 'src/charge.ts:2', atomicBecause: 'get only reads, so another worker can claim before this one writes' },
  { action: 'Claim(w)', code: 'src/charge.ts:3', atomicBecause: 'one write of the claimed status' },
  { action: 'Charge(w)', code: 'src/charge.ts:4', atomicBecause: 'one call to the payment gateway' },
  { action: 'Finish(w)', code: 'src/charge.ts:5', atomicBecause: 'one write of the final status' }
]

const exiting = (status: number) => `#!/bin/sh\nexit ${status}\n`

async function installTool(repo: string, tool: 'real' | 'missing' | 'truncated' | 'not-executable' | Buffer | string) {
  const file = join(repo, 'tools/everystate')
  await mkdir(join(repo, 'tools'), { recursive: true })
  if (tool === 'missing') return
  const real = tool === 'real' || tool === 'not-executable' || tool === 'truncated' ? requireChecker() : null
  await writeFile(file, tool === 'truncated' ? real!.subarray(0, 1000) : real ?? tool as Buffer | string)
  await chmod(file, tool === 'not-executable' ? 0o644 : 0o755)
}

async function decoys(f: Fixture) {
  const directory = join(f.cache, 'decoys')
  const marker = join(directory, 'called')
  await mkdir(directory)
  for (const name of ['java', 'mise']) {
    await writeFile(join(directory, name), `#!${process.execPath}\nimport { appendFileSync } from 'node:fs'; appendFileSync(${JSON.stringify(marker)}, '${name}\\n'); process.exit(3)\n`)
    await chmod(join(directory, name), 0o755)
  }
  f.env.PATH = `${directory}${delimiter}${process.env.PATH}`
  return marker
}

async function setup(t: import('node:test').TestContext, { real, tool: toolBytes }: { real?: boolean; tool?: Buffer | string } = {}) {
  const repo = build(t, 'formal-charge-once')
  const cache = await mkdtemp(join(tmpdir(), 'bstack formal cache '))
  t.after(() => rm(cache, { recursive: true, force: true }))
  const stub = Buffer.from(toolBytes ?? 'a stand-in for the pinned tool\n')
  await mkdir(join(repo, 'tools'))
  if (real) await installTool(repo, 'real')
  else await installTool(repo, stub)
  const env = { ...process.env, XDG_CACHE_HOME: cache, LOCALAPPDATA: cache }
  const f = { repo, cache, env, tool: real ? pin.hashes[platform] : sha256(stub), call: (command: string, extra: readonly string[] = []) => runFormal(command, repo, env, extra) } as unknown as Fixture
  f.plan = options => plan(repo, { tool: f.tool, ...options })
  f.write = async (value: unknown) => {
    const file = join(cache, 'suite-plan.json')
    await writeFile(file, JSON.stringify(value))
    return file
  }
  const initialHead = git(repo, 'rev-parse', 'HEAD')
  f.apply = async (value: unknown, extra = []) => {
    if (!real && !toolBytes && !extra.length && git(repo, 'rev-parse', 'HEAD') === initialHead && git(repo, 'status', '--porcelain') === '') {
      const planJson = JSON.stringify(value)
      const defaultJson = JSON.stringify(await f.plan())
      if (planJson === defaultJson) {
        const seed = sharedSeedSync('formal-charge-once-default-apply', directory => {
          const seededRepo = join(directory, 'repo')
          const seededCache = join(directory, 'cache')
          cpSync(repo, seededRepo, { recursive: true, verbatimSymlinks: true })
          const seededEnv = { ...process.env, XDG_CACHE_HOME: seededCache, LOCALAPPDATA: seededCache }
          const seededPlan = join(directory, 'plan.json')
          writeFileSync(seededPlan, planJson)
          const scaffold = runFormal('formal scaffold', seededRepo, seededEnv, ['--plan', seededPlan])
          assert.equal(scaffold.exit, 0, JSON.stringify(scaffold))
          if (scaffold.data.path) {
            const applied = runFormal('apply', seededRepo, seededEnv, ['--plan', scaffold.data.path])
            assert.equal(applied.exit, 0, JSON.stringify(applied))
          }
          writeFileSync(join(directory, 'scaffold.json'), JSON.stringify(scaffold))
        })
        for (const entry of ['.agents', '.claude', 'AGENTS.md']) {
          cpSync(join(seed, 'repo', entry), join(repo, entry), { recursive: true, force: true, verbatimSymlinks: true })
        }
        return JSON.parse(readFileSync(join(seed, 'scaffold.json'), 'utf8'))
      }
    }
    const scaffold = f.call('formal scaffold', ['--plan', await f.write(value), ...extra])
    assert.equal(scaffold.exit, 0, JSON.stringify(scaffold))
    if (scaffold.data.path) {
      const applied = f.call('apply', ['--plan', scaffold.data.path])
      assert.equal(applied.exit, 0, JSON.stringify(applied))
    }
    return scaffold
  }
  f.commit = (message) => {
    git(repo, 'add', '-A')
    git(repo, 'commit', '-q', '-m', message)
  }
  f.check = () => f.call('formal check', ['--suite', 'charge-once'])
  return f
}

const codes = (result: ReturnType<typeof JSON.parse>) => result.problems.map((problem: NonNullable<typeof result.problems>[number]) => problem.code)

for (const sourcePath of ['src', 's*', 'src/charge.ts', 'src/*.ts', 'src/**']) {
  test(`formal commands and the coverage gate agree that ${sourcePath} covers the charge code`, async t => {
    const f = await setup(t)
    const value = await f.plan()
    value.properties[0].sourcePaths = [sourcePath]
    await f.apply(value)
    assert.equal(f.check().exit, 0)
    const swept = runMaintenance('sweep', f.repo, f.env)
    assert.deepEqual(swept.problems.filter((problem: NonNullable<typeof swept.problems>[number]) => problem.fix === 'Run /formal-verification maintain.'), [])
    f.commit('Add the suite')
    git(f.repo, 'checkout', '-q', '-b', 'change')
    await changeSource(f)
    f.commit('Change charge')
    const gate = spawnSync(process.execPath, [join(f.repo, suite, 'scripts/map-coverage.mjs'), '--base', 'main'], { cwd: f.repo, encoding: 'utf8' })
    assert.equal(gate.status, 1, gate.stdout + gate.stderr)
    assert.match(gate.stdout, /formal-proof-coverage: src\/charge\.ts changed without updating a model file/)
  })
}

test('sweep excludes the installed authoring skill and still detects an incomplete formal suite', async t => {
  const f = await setup(t)
  await f.apply(await f.plan())
  await cp(join(root, 'skills/formal-verification'), join(f.repo, '.agents/skills/formal-verification'), { recursive: true })
  const swept = runMaintenance('sweep', f.repo, f.env)
  assert.deepEqual(swept.problems.filter((problem: NonNullable<typeof swept.problems>[number]) => problem.fix === 'Run /formal-verification maintain.'), [])
  await mkdir(join(f.repo, '.agents/skills/formal-incomplete'))
  const broken = runMaintenance('sweep', f.repo, f.env)
  assert.deepEqual(broken.problems.filter((problem: NonNullable<typeof broken.problems>[number]) => problem.fix === 'Run /formal-verification maintain.').map((problem: ReturnType<typeof JSON.parse>) => problem.code), ['suite-unavailable'])
})

test('the formal-verification skill ships only the commands its procedure runs', () => {
  const result = spawnSync(process.execPath, [entry, '--help'], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(result.stdout.match(/^ {2}\S.*$/gm)!.map(line => line.trim()).sort(), ['apply', 'cite-check', 'formal chart', 'formal check', 'formal scaffold', 'rule-proof', 'state show'])
})

test('formal chart reports a missing checker as unproven without invoking java or mise or writing evidence', async t => {
  const f = await setup(t)
  await f.apply(await f.plan())
  await rm(join(f.repo, 'tools/everystate'))
  const marker = await decoys(f)
  const before = await snapshot(f.repo)
  const result = f.call('formal chart', ['--suite', 'charge-once', '--property', 'charge-once'])
  assert.equal(result.exit, 2, JSON.stringify(result))
  assert.equal(result.status, 'blocked')
  assert.deepEqual(codes(result), ['tool-missing'])
  assert.match(result.problems[0].message, /unproven, not passing/)
  await assert.rejects(readFile(marker), { code: 'ENOENT' })
  assert.deepEqual(await snapshot(f.repo), before)
})

test('scaffold renders the suite, property files, transition table and model files from the plan and rejects a model step that cites no atomic code step', async t => {
  const f = await setup(t)
  const before = await snapshot(f.repo)
  const unatomic = await f.plan()
  unatomic.properties[0].steps[0].code = ''
  const rejected = f.call('formal scaffold', ['--plan', await f.write(unatomic)])
  assert.equal(rejected.exit, 1, JSON.stringify(rejected))
  assert.deepEqual(await snapshot(f.repo), before)
  const scaffold = f.call('formal scaffold', ['--plan', await f.write(await f.plan())])
  assert.equal(scaffold.exit, 0, JSON.stringify(scaffold))
  assert.deepEqual(scaffold.data.files.toSorted(), [`${suite}/SKILL.md`, `${suite}/model/ChargeOnce.cfg`, `${suite}/model/ChargeOnce.tla`, `${suite}/properties/charge-once.md`,
    `${suite}/scripts/map-coverage.mjs`, `${suite}/suite.json`, '.claude/skills/formal-charge-once/SKILL.md', 'AGENTS.md'].toSorted())
  assert.deepEqual(await snapshot(f.repo), before)
  const applied = f.call('apply', ['--plan', scaffold.data.path])
  assert.equal(applied.exit, 0, JSON.stringify(applied))
  const property = await readFile(join(f.repo, suite, 'properties/charge-once.md'), 'utf8')
  assert.match(property, /^Source paths: `src\/charge\.ts`$/m)
  assert.match(property, new RegExp(`^Source paths: \`src/charge\\.ts\`\\nSynced at: ${git(f.repo, 'rev-parse', 'HEAD')}$`, 'm'))
  assert.match(property, /^Model files: `model\/ChargeOnce\.tla`, `model\/ChargeOnce\.cfg`$/m)
  assert.match(property, /^\| `Claim\(w\)` \| `src\/charge\.ts:2` \| compareAndSet reads and writes the status in one atomic store call \|$/m)
  assert.equal(await readFile(join(f.repo, suite, 'model/ChargeOnce.tla'), 'utf8'), await readFile(join(fixtures, 'formal-charge-once/formal/ChargeOnce.tla'), 'utf8'))
  const skill = await readFile(join(f.repo, suite, 'SKILL.md'), 'utf8')
  assert.match(skill, /^---\nname: formal-charge-once\ndescription: /)
  assert.match(skill, new RegExp(`sha256 \`${f.tool}\``))
  assert.match(skill, /Any other nonzero exit is a modeling error or a harness problem/)
  assert.match(skill, /For TLA\+ with Everystate, read each `State n: <Action \.\.\.>` line of the trace, find the action in the transition table of the property file, and write one line per state as "the actor does the code step \(`path:line`\)"\.\nEverystate 0\.4\.2 prints no action arguments, so take the actor from the state's variables.*\nEnd with the state that breaks the property.*\nFor Kani, give the concrete failing inputs and the failing assertion\./)
  assert.match(await readFile(join(f.repo, '.claude/skills/formal-charge-once/SKILL.md'), 'utf8'), /\.\.\/\.\.\/\.\.\/\.agents\/skills\/formal-charge-once\/SKILL\.md/)
  assert.match(await readFile(join(f.repo, 'AGENTS.md'), 'utf8'), /\.agents\/skills\/formal-charge-once\/SKILL\.md/)
  assert.deepEqual(git(f.repo, 'status', '--porcelain', '--', 'src', 'formal', 'PROPERTY.md'), '')
  assert.equal(f.check().exit, 0)
})

test('an unchanged plan updates to nothing and a changed model replaces only its file', async t => {
  const f = await setup(t)
  await f.apply(await f.plan())
  const again = f.call('formal scaffold', ['--plan', await f.write(await f.plan()), '--update'])
  assert.equal(again.exit, 0, JSON.stringify(again))
  assert.deepEqual(again.data, { path: null, planDigest: null, files: [], diff: '' })
  const changed = await f.plan()
  changed.properties[0].modelFiles[1].content += '\\* reviewed\n'
  const update = f.call('formal scaffold', ['--plan', await f.write(changed), '--update'])
  assert.deepEqual(update.data.files.toSorted(), [`${suite}/model/ChargeOnce.cfg`, `${suite}/suite.json`])
})

const rejections = [
  ['a model step that cites code outside the property source paths', (plan: Awaited<ReturnType<Fixture['plan']>>) => { plan.properties[0].steps[0].code = 'PROPERTY.md:1' }, 'step-outside-source-paths'],
  ['a model step in a sibling directory with the same prefix', (value: Awaited<ReturnType<typeof plan>>) => { value.properties[0].sourcePaths = ['src']; value.properties[0].steps[0].code = 'src-other/charge.ts:2' }, 'step-outside-source-paths'],
  ['a model step that cites a line the file does not have', (plan: Awaited<ReturnType<Fixture['plan']>>) => { plan.properties[0].steps[0].code = 'src/charge.ts:99' }, 'step-code-missing'],
  ['a module header that does not name its file', (plan: Awaited<ReturnType<Fixture['plan']>>) => { plan.properties[0].modelFiles[0].content = plan.properties[0].modelFiles[0].content.replace('MODULE ChargeOnce', 'MODULE Other') }, 'module-name-mismatch'],
  ['evidence inside the suite', (plan: Awaited<ReturnType<Fixture['plan']>>) => { plan.evidenceDirectory = `${suite}/states` }, 'evidence-inside-suite'],
  ['a model file used by two entries', (plan: Awaited<ReturnType<Fixture['plan']>>) => { plan.properties.push({ ...structuredClone(plan.properties[0]), id: 'second' }) }, 'duplicate-model-file']
] satisfies [unknown, unknown, unknown][]
for (const [name, change, code] of rejections) {
  test(`scaffold rejects ${name} and writes nothing`, async t => {
    const f = await setup(t)
    const value = await f.plan()
    change(value)
    const before = await snapshot(f.repo)
    const result = f.call('formal scaffold', ['--plan', await f.write(value)])
    assert.equal(result.exit, 1, JSON.stringify(result))
    assert.ok(codes(result).includes(code), JSON.stringify(result.problems))
    assert.deepEqual(await snapshot(f.repo), before)
  })
}

test('scaffold refuses to overwrite an applied suite without --update', async t => {
  const f = await setup(t)
  await f.apply(await f.plan())
  const result = f.call('formal scaffold', ['--plan', await f.write(await f.plan())])
  assert.equal(result.exit, 2)
  assert.equal(result.problems[0].code, 'suite-exists')
})

const drift = [
  ['a hand-edited suite file', (f: Awaited<ReturnType<typeof setup>>) => edit(f, 'SKILL.md', (text) => `${text}Extra.\n`), 'file-drift'],
  ['a deleted model file', (f: Awaited<ReturnType<typeof setup>>) => rm(join(f.repo, suite, 'model/ChargeOnce.cfg')), 'file-missing'],
  ['a property file the plan does not list', (f: Awaited<ReturnType<typeof setup>>) => writeFile(join(f.repo, suite, 'properties/extra.md'), '# Extra\n'), 'orphan-property-file'],
  ['a model file the plan does not list', (f: Awaited<ReturnType<typeof setup>>) => writeFile(join(f.repo, suite, 'model/Extra.tla'), 'extra\n'), 'orphan-model-file'],
  ['a missing AGENTS.md pointer', (f: Awaited<ReturnType<typeof setup>>) => writeFile(join(f.repo, 'AGENTS.md'), '# Agent instructions\n'), 'pointer-missing'],
  ['a source path that matches no file', (f: Awaited<ReturnType<typeof setup>>) => rm(join(f.repo, 'src/charge.ts')), 'source-path-missing'],
  ['a cited code line that no longer exists', (f: Awaited<ReturnType<typeof setup>>) => writeFile(join(f.repo, 'src/charge.ts'), 'export function charge() {}\n'), 'step-code-missing'],
  ['a design section whose bytes changed', (f: Awaited<ReturnType<typeof setup>>) => writeFile(join(f.repo, 'PROPERTY.md'), '# Charge once\n\n## charge-once\n\nChanged.\n\nMore.\n'), 'design-stale-citation']
] satisfies [unknown, unknown, unknown][]
async function edit(f: Fixture, path: string, change: (text: string) => string) {
  const file = join(f.repo, suite, path)
  await writeFile(file, change(await readFile(file, 'utf8')))
}
for (const [name, seed, code] of drift) {
  test(`check fails on ${name}`, async t => {
    const f = await setup(t)
    await f.apply(await f.plan())
    assert.equal(f.check().exit, 0)
    await seed(f)
    const before = await snapshot(f.repo)
    const result = f.check()
    assert.equal(result.exit, 1, JSON.stringify(result))
    assert.equal(result.status, 'failed')
    assert.ok(codes(result).includes(code), JSON.stringify(result.problems))
    assert.deepEqual(await snapshot(f.repo), before)
  })
}

test('check fails on a property file with no Source paths line, a drifted transition table and a tool file that differs from its pin, and reports a missing tool as unproven', async t => {
  const f = await setup(t)
  await f.apply(await f.plan())
  assert.equal(f.check().exit, 0)
  const property = join(f.repo, suite, 'properties/charge-once.md')
  const tool = join(f.repo, 'tools/everystate')
  const [applied, pinned] = await Promise.all([readFile(property, 'utf8'), readFile(tool)])
  for (const [seed, restore, code] of [
    [() => writeFile(property, applied.replace(/^Source paths:.*\n/m, '')), () => writeFile(property, applied), 'source-paths-missing'],
    [() => writeFile(property, applied.replace('src/charge.ts:3', 'src/charge.ts:4')), () => writeFile(property, applied), 'table-drift'],
    [() => writeFile(tool, 'a different tool\n'), () => writeFile(tool, pinned), 'tool-hash-mismatch']
  ] satisfies [unknown, unknown, unknown][]) {
    await seed()
    const failed = f.check()
    assert.equal(failed.exit, 1, JSON.stringify(failed))
    assert.deepEqual(codes(failed), [code])
    await restore()
    assert.equal(f.check().exit, 0)
  }
  await rm(tool)
  const missing = f.check()
  assert.equal(missing.exit, 2, JSON.stringify(missing))
  assert.equal(missing.status, 'blocked')
  assert.deepEqual(codes(missing), ['tool-missing'])
  assert.match(missing.problems[0].message, /unproven, not passing/)
})

test('check blocks on a suite that was never applied', async t => {
  const f = await setup(t)
  const result = f.check()
  assert.equal(result.exit, 2)
  assert.equal(result.problems[0].code, 'suite-unavailable')
})

async function splitClaimInPlace(f: Awaited<ReturnType<typeof setup>>) {
  const file = join(f.repo, 'src/charge.ts')
  await writeFile(file, (await readFile(file, 'utf8')).replace("!store.compareAndSet(orderId, 'pending', 'charging')", "!(store.get(orderId) === 'pending' && store.set(orderId, 'charging'))"))
}

test('check reports a change to a cited line that reached main, and moving the sync commit after the re-proof clears it', async t => {
  const f = await setup(t)
  const synced = git(f.repo, 'rev-parse', 'HEAD')
  await f.apply(await f.plan())
  f.commit('feat: add the charge-once suite')
  assert.equal(f.check().exit, 0)
  await splitClaimInPlace(f)
  f.commit('refactor: read the status before claiming')
  const head = git(f.repo, 'rev-parse', 'HEAD')

  const gate = spawnSync(process.execPath, [join(f.repo, suite, 'scripts/map-coverage.mjs'), '--base', 'main'], { cwd: f.repo, encoding: 'utf8' })
  assert.equal(gate.status, 0, gate.stdout + gate.stderr)
  const drifted = f.check()
  assert.equal(drifted.exit, 1, JSON.stringify(drifted))
  assert.deepEqual(codes(drifted), ['source-changed-since-sync'])
  assert.equal(drifted.problems[0].path, `${suite}/properties/charge-once.md`)
  assert.match(drifted.problems[0].message, new RegExp(`changed between ${synced} and HEAD: src/charge\\.ts`))
  const swept = runMaintenance('sweep', f.repo, f.env)
  assert.deepEqual(swept.problems.filter((problem: NonNullable<typeof swept.problems>[number]) => problem.fix === 'Run /formal-verification maintain.').map((problem: ReturnType<typeof JSON.parse>) => problem.code), ['source-changed-since-sync'])

  assert.equal(f.call('formal check', ['--suite', 'charge-once', '--sync-commit', synced]).exit, 1)
  assert.equal(f.call('formal check', ['--suite', 'charge-once', '--sync-commit', head]).exit, 0)
  await f.apply(await f.plan({ syncCommit: head }), ['--update'])
  assert.match(await readFile(join(f.repo, suite, 'properties/charge-once.md'), 'utf8'), new RegExp(`^Synced at: ${head}$`, 'm'))
  f.commit('chore: record the new sync commit')
  assert.equal(f.check().exit, 0)
  assert.deepEqual(runMaintenance('sweep', f.repo, f.env).problems.filter((problem: ReturnType<typeof JSON.parse>) => problem.fix === 'Run /formal-verification maintain.'), [])
})

for (const [name, syncCommit, message] of [
  ['records none', null, /records no sync commit/],
  ['names a commit the repo does not have', '1'.repeat(40), /Sync commit 1{40} of property charge-once is not in this repo/]
] satisfies [unknown, unknown, unknown][]) {
  test(`check reports sync-commit-missing when a property ${name}, falls back to the last commit that changed the suite and recovers through a proposed commit`, async t => {
    const f = await setup(t)
    await f.apply(await f.plan({ syncCommit }))
    const uncommitted = f.check()
    assert.deepEqual(codes(uncommitted), ['sync-commit-missing'])
    assert.match(uncommitted.problems[0].message, message)
    assert.match(uncommitted.problems[0].message, /No commit has changed \.agents\/skills\/formal-charge-once, so drift cannot be checked/)
    f.commit('feat: add the charge-once suite')
    const fallback = git(f.repo, 'rev-parse', 'HEAD')
    const missing = f.check()
    assert.deepEqual(codes(missing), ['sync-commit-missing'])
    assert.match(missing.problems[0].message, new RegExp(`Drift is checked from ${fallback}, the last commit that changed`))
    await splitClaimInPlace(f)
    f.commit('refactor: read the status before claiming')
    const drifted = f.check()
    assert.deepEqual(codes(drifted), ['sync-commit-missing', 'source-changed-since-sync'])
    assert.match(drifted.problems[1].message, new RegExp(`changed between ${fallback} and HEAD: src/charge\\.ts\\. Drift is checked from ${fallback}`))
    const head = git(f.repo, 'rev-parse', 'HEAD')
    assert.equal(f.call('formal check', ['--suite', 'charge-once', '--sync-commit', head]).exit, 0)
    await f.apply(await f.plan({ syncCommit: head }), ['--update'])
    f.commit('chore: record the sync commit')
    assert.equal(f.check().exit, 0)
  })
}

for (const [name, value] of [['a short hash', 'abc1234'], ['a hash the repo does not have', '1'.repeat(40)]] satisfies [unknown, unknown][]) {
  test(`check refuses ${name} as the proposed sync commit`, async t => {
    const f = await setup(t)
    await f.apply(await f.plan())
    const result = f.call('formal check', ['--suite', 'charge-once', '--sync-commit', value])
    assert.equal(result.status, 'usage-error', JSON.stringify(result))
    assert.deepEqual(codes(result), ['invalid-sync-commit'])
  })
}

async function gatedBranch(t: import('node:test').TestContext, options?: Parameters<typeof setup>[1]) {
  const f = await setup(t, options)
  await f.apply(await f.plan())
  f.commit('feat: add the charge-once suite')
  git(f.repo, 'checkout', '-q', '-b', 'change')
  return { ...f, gate: () => spawnSync(process.execPath, [join(f.repo, suite, 'scripts/map-coverage.mjs'), '--base', 'main'], { cwd: f.repo, encoding: 'utf8' }) }
}
const changeSource = (f: Awaited<ReturnType<typeof setup>> | Awaited<ReturnType<typeof gatedBranch>>) => writeFile(join(f.repo, 'src/charge.ts'), 'export function charge(store, orderId, gateway) {\n  // retry once\n  if (!store.compareAndSet(orderId, \'pending\', \'charging\')) return false\n  gateway.charge(orderId)\n  store.set(orderId, \'charged\')\n  return true\n}\n')

for (const [name, message, exit] of [
  ['a source change with no model change', 'Change charge', 1],
  ['a source change with a no-impact reason for the property', 'Change charge\n\nNo-proof-impact: charge-once: comment only', 0],
  ['a source change with a no-impact reason for another property', 'Change charge\n\nNo-proof-impact: refund-once: not this one', 1],
  ['a source change with an empty no-impact reason', 'Change charge\n\nNo-proof-impact: charge-once:', 1],
  ['a source change with the kit trailer instead', 'Change charge\n\nNo-map-impact: charge-once: comment only', 1]
] satisfies [unknown, unknown, unknown][]) {
  test(`the generalised coverage gate exits ${exit} for ${name}`, async t => {
    const f = await gatedBranch(t)
    await changeSource(f)
    f.commit(message)
    const gate = f.gate()
    assert.equal(gate.status, exit, gate.stdout + gate.stderr)
    if (exit === 1) assert.match(gate.stdout, new RegExp(`^${suite}/properties/charge-once\\.md:\\d+: formal-proof-coverage: src/charge\\.ts changed without updating a model file of this property\\. Use an update to a model file of this property or a "No-proof-impact: charge-once: <reason>" line in a commit message\\.$`, 'm'))
    else assert.match(gate.stdout, /^formal-proof-coverage: ok \(1 properties checked\)$/m)
  })
}

test('the generalised coverage gate fails a source change when no model changed and accepts it with a No-proof-impact line', async t => {
  const f = await gatedBranch(t)
  await changeSource(f)
  f.commit('Change charge')
  assert.equal(f.gate().status, 1)
  git(f.repo, 'commit', '-q', '--amend', '-m', 'Change charge\n\nNo-proof-impact: charge-once: comment only')
  assert.equal(f.gate().status, 0)
})

test('the generalised coverage gate accepts a source change that comes with a model change', async t => {
  const f = await gatedBranch(t)
  await changeSource(f)
  await writeFile(join(f.repo, suite, 'model/ChargeOnce.cfg'), `${await readFile(join(f.repo, suite, 'model/ChargeOnce.cfg'), 'utf8')}\n`)
  f.commit('Change charge and its model')
  assert.equal(f.gate().status, 0)
})

test('the coverage gate rejects a property file without its Model files line', async t => {
  const f = await gatedBranch(t)
  await edit(f, 'properties/charge-once.md', (text) => text.replace(/^Model files:.*\n/m, ''))
  f.commit('Remove the model line')
  const gate = f.gate()
  assert.equal(gate.status, 2)
  assert.match(gate.stderr, /formal-proof-coverage: .* must contain exactly one complete "Model files:" line/)
})

test('sweep routes a drifted formal suite to its maintain mode, reports a missing tool as a limit and leaves a verify kit alone', async t => {
  const f = await setup(t)
  await f.apply(await f.plan())
  const sweep = () => runMaintenance('sweep', f.repo, f.env)
  const formal = (swept: ReturnType<typeof JSON.parse>) => swept.problems.filter((problem: NonNullable<typeof swept.problems>[number]) => problem.fix === 'Run /formal-verification maintain.')
  assert.deepEqual(formal(sweep()), [])
  await rm(join(f.repo, 'tools/everystate'))
  const unproven = sweep()
  assert.deepEqual(formal(unproven), [])
  assert.deepEqual(unproven.data.coverageLimits.map((limit: NonNullable<typeof unproven.data.coverageLimits>[number]) => limit.path), ['tools/everystate'])
  await writeFile(join(f.repo, 'tools/everystate'), 'a different tool\n')
  await mkdir(join(f.repo, '.agents/skills/verify-formal-charge-once'), { recursive: true })
  await writeFile(join(f.repo, '.agents/skills/verify-formal-charge-once/kit.json'), '{}')
  const before = await snapshot(f.repo)
  const swept = sweep()
  assert.deepEqual(await snapshot(f.repo), before)
  assert.deepEqual(formal(swept).map((problem: ReturnType<typeof JSON.parse>) => problem.code), ['tool-hash-mismatch'])
  assert.ok(swept.problems.filter((problem: NonNullable<typeof swept.problems>[number]) => problem.fix === 'Run /verification maintain.').length > 0)
})

test('formal chart refuses a wrong checker hash before running the compiler', async t => {
  const f = await setup(t, { real: true })
  await f.apply(await f.plan())
  await writeFile(join(f.repo, 'tools/everystate'), 'wrong checker')
  const before = await snapshot(f.repo)
  const result = f.call('formal chart', ['--suite', 'charge-once', '--property', 'charge-once'])
  assert.equal(result.exit, 1, JSON.stringify(result))
  assert.deepEqual(codes(result), ['tool-hash-mismatch'])
  assert.deepEqual(await snapshot(f.repo), before)
})

test('formal chart blocks a hash-matching checker that runs but proves nothing as unproven', async t => {
  const f = await setup(t, { tool: exiting(0) })
  await f.apply(await f.plan())
  const result = f.call('formal chart', ['--suite', 'charge-once', '--property', 'charge-once'])
  assert.equal(result.exit, 2, JSON.stringify(result))
  assert.equal(result.status, 'blocked')
  assert.deepEqual(codes(result), ['chart-unproven'])
})

test('formal chart blocks the old Java TLC recipe as unsupported and writes nothing', async t => {
  const f = await setup(t)
  const model = `${suite}/model/ChargeOnce`
  await f.apply(await f.plan({ command: ['java', '-cp', 'tools/tla2tools.jar', 'tlc2.TLC', '-config', `${model}.cfg`, '-workers', '1', `${model}.tla`] }))
  const before = await snapshot(f.repo)
  const result = f.call('formal chart', ['--suite', 'charge-once', '--property', 'charge-once'])
  assert.equal(result.exit, 2, JSON.stringify(result))
  assert.equal(result.status, 'blocked')
  assert.deepEqual(codes(result), ['chart-recipe-unsupported'])
  assert.deepEqual(await snapshot(f.repo), before)
})

test('formal chart draws the charge-once violation with the pinned checker and no Java, and reports its shortest transition-table path', async t => {
  const f = await setup(t, { real: true })
  const marker = await decoys(f)
  await cp(join(fixtures, 'formal-charge-once-violation/overlay/src/charge.ts'), join(f.repo, 'src/charge.ts'))
  f.commit('Split the claim')
  await f.apply(await f.plan({ model: await modelFiles('formal-charge-once-violation/overlay/formal/ChargeOnce.tla'), steps: brokenSteps }))
  const result = f.call('formal chart', ['--suite', 'charge-once', '--property', 'charge-once'])
  assert.equal(result.exit, 1, JSON.stringify(result))
  assert.equal(result.status, 'failed')
  await assert.rejects(readFile(marker), { code: 'ENOENT' })
  assert.equal(dirname(result.data.path), join(f.repo, '.formal-evidence/charge-once'))
  const chart = await readFile(result.data.chart, 'utf8')
  assert.match(chart, /stateDiagram-v2/)
  assert.match(chart, /class \S+ breaks/)
  assert.match(chart, /class \S+ bugPath/)
  assert.equal(result.data.diff, `\u0060\u0060\u0060mermaid\n${chart}\u0060\u0060\u0060`)
  const definitions = new Set([...chart.matchAll(/^\s*classDef (\S+) /gm)].map(match => match[1]))
  for (const [, names] of chart.matchAll(/^\s*class \S+ (\S+)\s*$/gm)) {
    for (const name of names.split(',')) assert.ok(definitions.has(name), `Missing Mermaid definition for ${name}`)
  }
  for (const name of ['bugPath', 'repeats', 'blue', 'orange', 'purple', 'yellow', 'teal', 'tan', 'pink']) {
    assert.ok(definitions.has(name), `Missing local Mermaid definition for ${name}`)
  }
  const report = await readFile(result.data.report, 'utf8')
  assert.match(report, /## NoDoubleCharge breaks\nThe shortest path has 6 steps:/)
  assert.deepEqual([...report.matchAll(/^\d+\. (Read|Claim|Charge|Finish)(?:\([^\n)]*\))?:/gm)].map(match => match[1]).sort(), ['Charge', 'Charge', 'Claim', 'Claim', 'Read', 'Read'])
  assert.equal(f.check().exit, 0)
})

async function proofRepos(t: import('node:test').TestContext, clean: Parameters<typeof installTool>[1], broken: Parameters<typeof installTool>[1] = clean) {
  const repos = { clean: build(t, 'formal-charge-once'), broken: build(t, 'formal-charge-once-violation') }
  await installTool(repos.clean, clean)
  await installTool(repos.broken, broken)
  return repos
}

const proof = (clean: string, broken: string) => runFormal('rule-proof', clean, process.env, ['--check-plan', join(clean, 'check-plan.json'), '--check-id', 'everystate-charge-once',
  '--valid', clean, '--violation', broken, '--expect', violation, '--no-replacement', 'A violated invariant names the property and nothing to use instead.'])
const caseStatuses = (result: ReturnType<typeof proof>) => result.data.cases.map((item: NonNullable<typeof result.data.cases>[number]) => item.status)

test('rule-proof passes unchanged on the charge-once pair with the pinned checker and records its version', async t => {
  const { clean, broken } = await proofRepos(t, 'real')
  const result = proof(clean, broken)
  assert.equal(result.exit, 0, JSON.stringify(result))
  assert.equal(result.status, 'passed')
  assert.equal(result.data.checkId, 'everystate-charge-once')
  assert.deepEqual(result.data.cases.map((item: NonNullable<typeof result.data.cases>[number]) => item.execution.exitCode), [0, 12])
  assert.equal(result.data.cases[0].execution.toolVersion.stdout, `${pin.reporting}\n`)
  assert.match(result.data.cases[0].execution.stdout, /12 distinct states found/)
  assert.ok(result.data.cases[1].execution.stdout.includes(violation))

  const flawed = build(t, 'formal-charge-once')
  await installTool(flawed, 'real')
  const model = join(flawed, 'formal/ChargeOnce.tla')
  await writeFile(model, (await readFile(model, 'utf8')).replace('    /\\ UNCHANGED charges\n', ''))
  const modeling = proof(clean, flawed)
  assert.equal(modeling.status, 'failed', JSON.stringify(modeling))
  assert.deepEqual(modeling.data.cases.map((item: NonNullable<typeof modeling.data.cases>[number]) => item.execution.exitCode), [0, 75])
  assert.ok(!modeling.data.cases[1].execution.stdout.includes(violation))
})

const unsound = [
  ['a missing checker', 'missing', 'missing', 'blocked', ['blocked']],
  ['a corrupt checker', 'truncated', 'truncated', 'blocked', ['blocked']],
  ['a checker that is not executable', 'not-executable', 'not-executable', 'blocked', ['blocked']],
  ['a checker that always exits 0', exiting(0), exiting(0), 'failed', ['passed', 'failed']],
  ['a checker that exits 12 without the diagnostic on the clean control', exiting(12), exiting(12), 'blocked', ['blocked']],
  ['a checker that exits 12 without the diagnostic on the violation', 'real', exiting(12), 'blocked', ['passed', 'blocked']]
] satisfies [unknown, Parameters<typeof installTool>[1], Parameters<typeof installTool>[1], unknown, unknown][]
for (const [name, clean, broken, status, cases] of unsound) {
  test(`rule-proof does not pass with ${name}`, async t => {
    const repos = await proofRepos(t, clean, broken)
    const result = proof(repos.clean, repos.broken)
    assert.notEqual(result.status, 'passed', JSON.stringify(result))
    assert.equal(result.status, status)
    assert.deepEqual(caseStatuses(result), cases)
  })
}

test('the walkthrough on a scratch break in the real code is flagged, fails the updated model and returns to the original result', async t => {
  const f = await gatedBranch(t, { real: true })
  const run = async () => {
    const [command, ...args] = (await f.plan()).properties[0].check.command
    const result = spawnSync(join(f.repo, command), args, { cwd: f.repo, encoding: 'utf8' })
    return { exit: result.status, output: result.stdout + result.stderr }
  }
  const original = await run()
  assert.equal(original.exit, 0, original.output)
  assert.equal(f.check().exit, 0)

  await cp(join(fixtures, 'formal-charge-once-violation/overlay/src/charge.ts'), join(f.repo, 'src/charge.ts'))
  f.commit('Split the claim')
  const flagged = f.gate()
  assert.equal(flagged.status, 1, flagged.stdout)
  assert.match(flagged.stdout, /formal-proof-coverage: src\/charge\.ts changed without updating a model file/)
  assert.equal((await run()).exit, 0)

  await f.apply(await f.plan({ model: await modelFiles('formal-charge-once-violation/overlay/formal/ChargeOnce.tla'), steps: brokenSteps }), ['--update'])
  f.commit('Update the model to match')
  assert.equal(f.gate().status, 0)
  assert.equal(f.check().exit, 0)
  const failed = await run()
  assert.equal(failed.exit, 12)
  assert.ok(failed.output.includes(violation), failed.output)

  git(f.repo, 'checkout', '-q', 'main', '--', '.')
  git(f.repo, 'commit', '-q', '-m', 'Restore the code and the model')
  assert.equal(git(f.repo, 'diff', 'main', '--stat'), '')
  assert.equal(f.check().exit, 0)
  const restored = await run()
  assert.equal(restored.exit, original.exit)
  assert.match(restored.output, /12 distinct states found/)
})

const withModelConfig = async (f: Fixture, config: string) => {
  const value = await f.plan()
  value.properties[0].modelFiles[1].content = config
  return value
}

for (const word of ['PROPERTY', 'PROPERTIES']) {
  test(`scaffold refuses SYMMETRY together with ${word} and writes nothing`, async t => {
    const f = await setup(t)
    const before = await snapshot(f.repo)
    const result = f.call('formal scaffold', ['--plan', await f.write(await withModelConfig(f, `SPECIFICATION Spec\nCONSTANTS Workers = {w1, w2}\nSYMMETRY Symmetry\n${word} Done\n`))])
    assert.equal(result.exit, 1, JSON.stringify(result))
    assert.equal(result.status, 'failed')
    assert.deepEqual(codes(result), ['symmetry-with-temporal-property'])
    assert.deepEqual(await snapshot(f.repo), before)
  })
}

for (const [name, config] of [
  ['SYMMETRY with INVARIANT only', 'SPECIFICATION Spec\nCONSTANTS Workers = {w1, w2}\nSYMMETRY Symmetry\nINVARIANT NoDoubleCharge\n'],
  ['SYMMETRY with PROPERTY only in comments', 'SPECIFICATION Spec\nCONSTANTS Workers = {w1, w2}\nSYMMETRY Symmetry\nINVARIANT NoDoubleCharge\n\\* PROPERTY Done\n(* PROPERTIES Done *)\n'],
  ['PROPERTY with SYMMETRY only in comments', 'SPECIFICATION Spec\nCONSTANTS Workers = {w1, w2}\nINVARIANT NoDoubleCharge\nPROPERTY Done\n\\* SYMMETRY Symmetry\n']
] satisfies [unknown, unknown][]) {
  test(`scaffold accepts ${name}`, async t => {
    const f = await setup(t)
    await f.apply(await withModelConfig(f, config))
    assert.equal(f.check().exit, 0)
  })
}

test('the pinned checker holds a liveness property under weak fairness and reports its violation without it', async t => {
  requireChecker()
  const directory = await mkdtemp(join(tmpdir(), 'bstack liveness '))
  t.after(() => rm(directory, { recursive: true, force: true }))
  await writeFile(join(directory, 'Count.tla'), `---- MODULE Count ----
EXTENDS Naturals
VARIABLE x
vars == <<x>>
Init == x = 0
Step == x < 2 /\\ x' = x + 1
Next == Step \\/ (x = 2 /\\ UNCHANGED x)
Fair == Init /\\ [][Next]_vars /\\ WF_vars(Step)
Unfair == Init /\\ [][Next]_vars
Reaches == <>(x = 2)
====
`)
  const check = (specification: string) => {
    writeFileSync(join(directory, `${specification}.cfg`), `SPECIFICATION ${specification}\nPROPERTY Reaches\n`)
    const result = spawnSync(checkerPath, ['-config', `${specification}.cfg`, '-workers', '1', 'Count.tla'], { cwd: directory, encoding: 'utf8' })
    return { exit: result.status, output: result.stdout + result.stderr }
  }
  const fair = check('Fair')
  assert.equal(fair.exit, 0, fair.output)
  assert.match(fair.output, /No error has been found/)
  const unfair = check('Unfair')
  assert.equal(unfair.exit, 13, unfair.output)
  assert.match(unfair.output, /Temporal properties were violated\./)
})
