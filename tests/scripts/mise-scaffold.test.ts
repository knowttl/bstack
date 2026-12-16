import test from 'node:test'
import assert from 'node:assert/strict'
import { chmod, mkdir, readdir, readFile, stat, unlink, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { emptyRepo, git, runVerification, runWorkerScript, snapshot } from './discovery-fixture.ts'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
type Plan = { schemaVersion: number; tools: { name: string; version?: string }[]; tasks: { name: string; run: string; description?: string }[]; extra?: boolean }

const manifests = {
  '.nvmrc': 'v24.14.0\n',
  'package.json': JSON.stringify({ name: 'fixture', packageManager: 'pnpm@10.22.0+sha512.abc', engines: { node: '>=24' },
    scripts: { lint: 'node lint.mjs', test: 'node --test', validate: 'pnpm lint && pnpm test' }, validation: { version: 1, full: 'pnpm run validate' } })
}
const approved: Plan = { schemaVersion: 1, tools: [{ name: 'pnpm' }, { name: 'node' }],
  tasks: [{ name: 'validate', run: 'pnpm run validate' }, { name: 'lint', run: 'pnpm lint', description: 'Check "style"' }, { name: 'test', run: 'pnpm test' }] }
const rendered = `[tools]
node = "24.14.0"
pnpm = "10.22.0"

[tasks.lint]
description = "Check \\"style\\""
run = "pnpm lint"

[tasks.test]
run = "pnpm test"

[tasks.validate]
run = "pnpm run validate"
`

async function fixture(t: import('node:test').TestContext, files: Record<string, string> = manifests, plan: unknown = approved) {
  const { directory, repo } = await emptyRepo(t)
  for (const [path, contents] of Object.entries(files)) {
    await mkdir(dirname(join(repo, path)), { recursive: true })
    await writeFile(join(repo, path), contents)
  }
  git(repo, 'add', '.')
  git(repo, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-q', '--allow-empty', '-m', 'Base')
  const tripwire = join(directory, 'tripwire')
  await mkdir(tripwire)
  await writeFile(join(tripwire, 'mise'), `#!/bin/sh\necho called >> ${JSON.stringify(join(directory, 'mise-called'))}\nexit 86\n`)
  await chmod(join(tripwire, 'mise'), 0o755)
  const planFile = join(directory, 'plan.json')
  await writeFile(planFile, JSON.stringify(plan))
  const cache = join(directory, 'cache')
  const env = { ...process.env, XDG_CACHE_HOME: cache, PATH: `${tripwire}:${process.env.PATH}` }
  const scaffold = (extra: NodeJS.ProcessEnv = {}) => runVerification('mise scaffold', repo, { ...env, ...extra }, ['--plan', planFile])
  const apply = (changeSet: string) => runVerification('apply', repo, env, ['--plan', changeSet])
  return { directory, repo, env, cache, planFile, scaffold, apply }
}

const codes = (result: { problems: { code: string }[] }) => result.problems.map(problem => problem.code)
const absent = (path: string) => assert.rejects(stat(path), { code: 'ENOENT' })

test('S1 an approved plan adds one exact file and repeats as a no-op', async t => {
  const { directory, repo, env, scaffold, apply } = await fixture(t)
  const before = await snapshot(repo)
  const proposed = scaffold()
  assert.equal(proposed.exit, 0, JSON.stringify(proposed))
  assert.equal(proposed.data.outcome, 'proposed')
  assert.equal(proposed.data.content, rendered)
  assert.deepEqual(proposed.data.files, ['mise.toml'])
  assert.deepEqual(await snapshot(repo), before)

  const applied = apply(proposed.data.path)
  assert.equal(applied.exit, 0, JSON.stringify(applied))
  assert.equal(await readFile(join(repo, 'mise.toml'), 'utf8'), rendered)
  assert.equal(git(repo, 'status', '--porcelain'), '?? mise.toml')
  assert.equal(apply(proposed.data.path).data.outcome, 'already-applied')

  const checked = runVerification('mise check', repo, env)
  assert.equal(checked.exit, 0, JSON.stringify(checked))
  assert.equal(checked.data.profile, 'portable')
  assert.deepEqual(checked.data.findings, [])

  const final = await snapshot(repo)
  const repeated = scaffold()
  assert.equal(repeated.exit, 0, JSON.stringify(repeated))
  assert.deepEqual([repeated.data.outcome, repeated.data.path, repeated.data.planDigest, repeated.data.files, repeated.data.diff], ['unchanged', null, null, [], ''])
  assert.deepEqual(await snapshot(repo), final)
  await absent(join(directory, 'mise-called'))
})

for (const [path, contents] of [['mise.toml', '[tools]\nnode = "22.0.0"\n'], ['mise.toml', `${rendered}\n`], ['mise.toml', 'not toml ['], ['.mise.toml', rendered],
  ['mise.local.toml', ''], ['mise.ci.toml', ''], ['.config/mise/config.toml', ''], ['.config/mise/conf.d/extra.toml', ''], ['.miserc.toml', '']]) {
  test(`S2 an existing ${path} holding ${JSON.stringify(contents.slice(0, 24))} blocks and keeps its bytes`, async t => {
    const { repo, cache, scaffold } = await fixture(t, { ...manifests, [path]: contents })
    const before = await snapshot(repo)
    const result = scaffold()
    assert.equal(result.exit, 2, JSON.stringify(result))
    assert.deepEqual(result.problems.map((problem: { code: string; path: string }) => [problem.code, problem.path]), [['mise-config-exists', path]])
    assert.deepEqual(await snapshot(repo), before)
    await absent(cache)
  })
}

test('S2 an identical file beside another mise config still blocks', async t => {
  const { scaffold } = await fixture(t, { ...manifests, 'mise.toml': rendered, 'mise.local.toml': '' })
  assert.deepEqual(codes(scaffold()), ['mise-config-exists'])
})

test('S3 a file created after the scaffold is never overwritten', async t => {
  const { repo, scaffold, apply } = await fixture(t)
  const proposed = scaffold()
  await writeFile(join(repo, 'mise.toml'), '# user file\n')
  const result = apply(proposed.data.path)
  assert.equal(result.exit, 1, JSON.stringify(result))
  assert.deepEqual(codes(result), ['changed-precondition'])
  assert.equal(await readFile(join(repo, 'mise.toml'), 'utf8'), '# user file\n')
})

test('S3 a manifest changed after the scaffold is reported as drift by the final check', async t => {
  const { repo, env, scaffold, apply } = await fixture(t)
  const proposed = scaffold()
  await writeFile(join(repo, '.nvmrc'), 'v24.15.0\n')
  assert.equal(apply(proposed.data.path).exit, 0)
  const result = runVerification('mise check', repo, env)
  assert.equal(result.exit, 1)
  assert.deepEqual(codes(result), ['pin-drift'])
})

test('S3 a manifest changed during the scaffold blocks with no change set', async t => {
  const { repo, cache, scaffold } = await fixture(t)
  const result = scaffold({ NODE_OPTIONS: `--import ${join(root, 'tests', 'inputs', 'mise-mutate.ts')}`, BSTACK_TEST_MUTATE: '.nvmrc' })
  assert.equal(result.exit, 2, JSON.stringify(result))
  assert.deepEqual(codes(result), ['changed-input'])
  await absent(cache)
  await absent(join(repo, 'mise.toml'))
})

for (const [fault, exit, written] of [['before-write', 2, false], ['after-replacement', 91, true], ['before-completion', 92, true], ['journal-io', 2, true]] as const) {
  test(`S4 an apply interrupted at ${fault} leaves an absent or complete file and resumes`, async t => {
    const { repo, env, scaffold } = await fixture(t)
    const proposed = scaffold()
    const script = join(root, 'skills/verification/scripts/verification.mjs')
    const args = ['apply', '--repo', repo, '--plan', proposed.data.path, '--json']
    const failed = runWorkerScript(script, args, repo, { ...env, NODE_OPTIONS: `--import ${join(root, 'tests/inputs/write-fault.ts')}`, BSTACK_TEST_FAULT: fault, BSTACK_TEST_DESTINATION: join(repo, 'mise.toml') })
    assert.equal(failed.status, exit, failed.stdout + failed.stderr)
    if (written) assert.equal(await readFile(join(repo, 'mise.toml'), 'utf8'), rendered)
    else await absent(join(repo, 'mise.toml'))
    const resumed = runWorkerScript(script, args, repo, env)
    assert.equal(resumed.status, 0, resumed.stdout + resumed.stderr)
    assert.equal(await readFile(join(repo, 'mise.toml'), 'utf8'), rendered)
    assert.deepEqual((await readdir(repo)).sort(), ['.git', '.nvmrc', 'mise.toml', 'package.json'])
  })
}

const packageWith = (value: object) => ({ 'package.json': JSON.stringify(value) })
const node = (version?: string): Plan => ({ schemaVersion: 1, tools: [{ name: 'node', ...(version ? { version } : {}) }], tasks: [] })
const task = (name: string, run: string): Plan => ({ schemaVersion: 1, tools: [], tasks: [{ name, run }] })

for (const [name, files, plan, expected] of [
  ['a version outside its range', packageWith({ engines: { node: '>=24' } }), node('22.1.0'), 'pin-incompatible'],
  ['a range with no supplied version', packageWith({ engines: { node: '>=24' } }), node(), 'version-required'],
  ['an undeclared tool with no version', {}, { ...node(), tools: [{ name: 'terraform' }] }, 'version-required'],
  ['a partial version', packageWith({ engines: { node: '>=24' } }), node('24'), 'pin-inexact'],
  ['a version that disagrees with the exact declaration', { '.nvmrc': '24.14.0\n' }, node('24.15.0'), 'pin-drift'],
  ['conflicting declarations', { '.nvmrc': '24.14.0\n', '.node-version': '24.15.0\n' }, node(), 'manifest-conflict'],
  ['an unreadable manifest', { 'package.json': '{' }, node(), 'config-unreadable'],
  ['an unsupported range', packageWith({ engines: { node: 'workspace:*' } }), node('24.14.0'), 'constraint-unreadable'],
  ['an option form', {}, node('path:/opt/node'), 'outside-profile'],
  ['a stale lock', { '.nvmrc': '24.14.0\n', 'mise.lock': '[[tools.node]]\nversion = "22.0.0"\n' }, node(), 'lock-drift'],
  ['a task with no native script', packageWith({ scripts: {} }), task('lint', 'npm run lint'), 'task-native-missing'],
  ['a task that calls mise', packageWith({ scripts: { test: 'mise run test' } }), task('test', 'npm test'), 'native-requires-mise'],
  ['a task with a quoted assignment before mise', {}, task('test', 'FOO="bar baz" mise run test'), 'native-requires-mise'],
  ['a validate task that differs from the declared full command', packageWith({ scripts: { test: 'node --test', all: 'node --test' }, validation: { full: 'npm run all' } }), task('validate', 'npm test'), 'task-drift'],
  ['a template in a task', {}, task('test', 'node {{ env.HOME }}/test.mjs'), 'outside-profile'],
  ['a selective task', {}, task('selective', 'node --test'), 'invalid-enum'],
  ['an unknown field', {}, { ...node('24.14.0'), extra: true }, 'unknown-field'],
  ['an empty plan', {}, { schemaVersion: 1, tools: [], tasks: [] }, 'empty-plan'],
  ['one tool named twice through an alias', {}, { ...node(), tools: [{ name: 'node', version: '24.14.0' }, { name: 'nodejs', version: '24.14.0' }] }, 'duplicate-entry']
] as [string, Record<string, string>, unknown, string][]) {
  test(`S5 ${name} is rejected with no change set`, async t => {
    const { directory, repo, cache, scaffold } = await fixture(t, files, plan)
    const before = await snapshot(repo)
    const result = scaffold()
    assert.equal(result.exit, 1, JSON.stringify(result))
    assert.deepEqual(codes(result), [expected])
    assert.match(result.problems[0].fix, /\S/)
    assert.deepEqual(await snapshot(repo), before)
    await absent(cache)
    await absent(join(directory, 'mise-called'))
  })
}

test('S5 an owner-supplied version inside its range is accepted with a notice', async t => {
  const { scaffold } = await fixture(t, packageWith({ engines: { node: '>=24' } }), node('24.14.0'))
  const result = scaffold()
  assert.equal(result.exit, 0, JSON.stringify(result))
  assert.equal(result.data.content, '[tools]\nnode = "24.14.0"\n')
  assert.deepEqual(codes({ problems: result.data.assessment.findings }), ['declaration-missing'])
})

test('a workspace scaffold returns only the rendered bytes', async t => {
  const { repo, env, cache, planFile } = await fixture(t)
  const before = await snapshot(repo)
  const result = runWorkerScript(join(root, 'skills/foundation/scripts/foundation.mjs'), ['mise', 'scaffold', '--workspace', repo, '--plan', planFile, '--json'], repo, env)
  assert.equal(result.status, 0, result.stdout + result.stderr)
  const { data } = JSON.parse(result.stdout)
  assert.deepEqual([data.outcome, data.path, data.planDigest, data.files, data.content], ['rendered', null, null, [], rendered])
  assert.deepEqual(await snapshot(repo), before)
  await absent(cache)
})

test('mise scaffold requires a readable plan', async t => {
  const { repo, env, planFile, scaffold } = await fixture(t)
  assert.deepEqual(codes(runVerification('mise scaffold', repo, env)), ['missing-plan'])
  await unlink(planFile)
  assert.deepEqual(codes(scaffold()), ['invalid-input'])
})
