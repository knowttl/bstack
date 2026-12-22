import test from 'node:test'
import assert from 'node:assert/strict'
import { rm, symlink, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { emptyRepo, git, run, snapshot } from './discovery-fixture.ts'
import { bootstrap, commitFiles, declaredFiles, lock, lockEntry, root, runSkill, writeFiles } from './tool-setup-fixture.ts'

const check = (repo: string, ...flags: string[]) => runSkill('verification', ['mise', 'check', '--repo', repo, ...flags])
const labels = (result: { data: { findings: { severity: string; code: string; path: string; pointer: string | null }[] } }) =>
  result.data.findings.map(item => `${item.severity} ${item.code} ${item.path} ${item.pointer ?? '-'}`)

async function declaredRepo(t: import('node:test').TestContext, changes: Record<string, string | null> = {}) {
  const { directory, repo } = await emptyRepo(t)
  const files = { ...declaredFiles, ...changes }
  await commitFiles(repo, Object.fromEntries(Object.entries(files).filter((entry): entry is [string, string] => entry[1] !== null)))
  return { directory, repo }
}

test('a declared project that follows the standard passes with and without the flag, including extra plain tasks', async t => {
  const { directory, repo } = await declaredRepo(t)
  const before = await snapshot(repo)
  for (const flags of [[], ['--declared']]) {
    const result = check(repo, ...flags)
    assert.equal(result.exit, 0, JSON.stringify(result))
    assert.deepEqual([result.data.adoption, result.data.state, result.data.profile, labels(result)], ['declared', 'assessed', 'portable', []])
    const record = join(directory, 'record.json')
    await writeFile(record, JSON.stringify(result.data))
    assert.equal(run('contract-test', repo, process.env, ['--schema', join(root, 'runtime/schemas/mise-assessment.schema.json'), '--input', record]).exit, 0)
  }
  assert.deepEqual(await snapshot(repo), before)
})

const toml = (tools: string, rest = '') => `[tools]\n${tools}\n${rest}`
const node = 'node = "24.14.0"'
const nodeLock = lockEntry('node', '24.14.0')

const broken: [string, Record<string, string | null>, string, RegExp][] = [
  ['a missing mise.toml', { 'mise.toml': null }, 'error config-missing mise.toml -', /Restore mise\.toml/],
  ['a missing mise.lock', { 'mise.lock': null }, 'error lock-missing mise.lock -', /MISE_SAFE=1 bin\/mise lock/],
  ['a pinned tool absent from the lock', { 'mise.toml': toml(`${node}\nuv = "0.13.15"`) }, 'error lock-drift mise.lock /tools/uv', /bin\/mise lock/],
  ['a locked version that differs from the pin', { 'mise.lock': lock(lockEntry('node', '24.13.0')) }, 'error lock-drift mise.lock /tools/node', /bin\/mise lock/],
  ['a locked tool that is not pinned', { 'mise.lock': lock(nodeLock, lockEntry('uv', '0.13.15')) }, 'error lock-drift mise.lock /tools/uv', /bin\/mise lock/],
  ['a platform without a checksum', { 'mise.lock': lock(lockEntry('node', '24.14.0', 'core:node', '')) }, 'error lock-checksum-missing mise.lock /tools/node', /bin\/mise lock/],
  ['a lock entry with no platform', { 'mise.lock': lock('[[tools.node]]\nversion = "24.14.0"\nbackend = "core:node"\n') }, 'error lock-checksum-missing mise.lock /tools/node', /bin\/mise lock/],
  ['a tool used by a native manifest', { 'pyproject.toml': '[project]\nname = "x"\n' }, 'error tool-undeclared mise.toml /tools/python', /Add python = "X\.Y\.Z"/],
  ['a tool used by a library lock', { 'pnpm-lock.yaml': 'lockfileVersion: 9\n' }, 'error tool-undeclared mise.toml /tools/pnpm', /Add pnpm = "X\.Y\.Z"/],
  ['a tool named by packageManager', { 'package.json': JSON.stringify({ packageManager: 'yarn@4.9.2', scripts: { test: 'node --test', docs: 'node docs.mjs' } }) }, 'error tool-undeclared mise.toml /tools/yarn', /Add yarn/],
  ['a tool in .tool-versions', { '.tool-versions': 'nodejs 24.14.0\nterraform 1.13.0\n' }, 'error tool-undeclared mise.toml /tools/terraform', /Add terraform/],
  ['an inexact version', { 'mise.toml': toml('node = "24"') }, 'error pin-inexact mise.toml /tools/node', /exact version/],
  ['a pin that drifts from its manifest', { '.node-version': '24.15.0\n' }, 'error pin-drift mise.toml /tools/node', /24\.15\.0/],
  ['conflicting manifests', { '.nvmrc': '24.13.0\n' }, 'error manifest-conflict .nvmrc line 1', /agree/],
  ['a validate task that drifts from the full command', { 'mise.toml': toml(node, '[tasks.validate]\nrun = "npm test"\n'), 'package.json': JSON.stringify({ scripts: { test: 'node --test', all: 'node --test' }, validation: { full: 'npm run all' } }) }, 'error task-drift mise.toml /tasks/validate/run', /npm run all/],
  ['[env]', { 'mise.toml': toml(node, '[env]\nA = "1"\n') }, 'error outside-profile mise.toml /env', /Remove \/env/],
  ['[settings]', { 'mise.toml': toml(node, '[settings]\nlockfile = true\n') }, 'error outside-profile mise.toml /settings', /Remove \/settings/],
  ['[hooks]', { 'mise.toml': toml(node, '[hooks]\nenter = "true"\n') }, 'error outside-profile mise.toml /hooks', /Remove \/hooks/],
  ['task includes', { 'mise.toml': toml(node, '[task_config]\nincludes = ["tasks"]\n') }, 'error outside-profile mise.toml /task_config', /Remove \/task_config/],
  ['an option table', { 'mise.toml': toml('node = { version = "24.14.0" }') }, 'error outside-profile mise.toml /tools/node', /plain "X\.Y\.Z" string/],
  ['a template in an extra task', { 'mise.toml': toml(node, '[tasks.docs]\nrun = "node {{ env.HOME }}/docs.mjs"\n') }, 'error outside-profile mise.toml /tasks/docs/run', /Remove \/tasks\/docs\/run/],
  ['an extra task with dependencies', { 'mise.toml': toml(node, '[tasks.docs]\nrun = "npm run docs"\ndepends = ["test"]\n') }, 'error outside-profile mise.toml /tasks/docs/depends', /Remove \/tasks\/docs\/depends/],
  ['another committed mise config', { '.mise.toml': '' }, 'error additional-config .mise.toml -', /git rm --cached \.mise\.toml/],
  ['a validation command that calls mise', { 'package.json': JSON.stringify({ scripts: { test: 'node --test', docs: 'node docs.mjs', all: 'bin/mise run test' }, validation: { full: 'npm run all' } }) }, 'error native-requires-mise package.json /validation/full', /native command/],
  ['a validation command that runs the bootstrap through a shell', { 'package.json': JSON.stringify({ scripts: { test: 'node --test', docs: 'node docs.mjs', all: 'bash -e bin/mise run test' }, validation: { full: 'npm run all' } }) }, 'error native-requires-mise package.json /validation/full', /native command/]
]

for (const [name, changes, expected, fix] of broken) {
  test(`a declared project fails on ${name}`, async t => {
    const { repo } = await declaredRepo(t, changes)
    const result = check(repo)
    assert.equal(result.exit, 1, JSON.stringify(result))
    assert.deepEqual(labels(result).filter(label => label.startsWith('error')), [expected])
    assert.equal(result.problems[0].path, expected.split(' ')[2])
    assert.match(result.problems[0].fix, fix)
  })
}

test('the flag reports a missing or replaced bootstrap in a project that must follow the standard', async t => {
  const { repo } = await declaredRepo(t, { 'bin/mise': null })
  assert.equal('adoption' in check(repo).data, false)
  assert.deepEqual(labels(check(repo, '--declared')), ['error bootstrap-missing bin/mise -'])
  await commitFiles(repo, { 'bin/mise': '#!/bin/sh\necho mine\n' })
  assert.equal('adoption' in check(repo).data, false)
  assert.deepEqual(labels(check(repo, '--declared')), ['error bootstrap-invalid bin/mise -'])
})

test('deleting or editing the committed bootstrap in the working tree does not hide the declaration', async t => {
  const { repo } = await declaredRepo(t)
  await writeFile(join(repo, 'bin/mise'), 'broken\n')
  assert.deepEqual(labels(check(repo)), ['error bootstrap-invalid bin/mise -'])
  await unlink(join(repo, 'bin/mise'))
  assert.deepEqual(labels(check(repo)), ['error bootstrap-missing bin/mise -'])
})

test('a checksum mise cannot record and an ignored local config are notices', async t => {
  const { repo } = await declaredRepo(t, {
    'mise.toml': toml(`${node}\nrust = "1.90.0"`), 'Cargo.toml': '[package]\nname = "x"\n', '.gitignore': 'mise.local.toml\n',
    'mise.lock': lock(nodeLock, '[[tools.rust]]\nversion = "1.90.0"\nbackend = "core:rust"\n')
  })
  await writeFile(join(repo, 'mise.local.toml'), '')
  const result = check(repo)
  assert.equal(result.exit, 0, JSON.stringify(result))
  assert.deepEqual(labels(result), ['notice additional-config mise.local.toml -', 'notice lock-checksum-unavailable mise.lock /tools/rust', 'notice unsourced-pin mise.toml /tools/rust'])
})

test('npm needs no pin and a locked build suffix still matches its pin', async t => {
  const { repo } = await declaredRepo(t, {
    'mise.toml': toml(`java = "21.0.2"\n${node}`),
    'mise.lock': lock(lockEntry('java', '21.0.2').replace('version = "21.0.2"', 'version = "21.0.2+13.0.LTS"'), nodeLock),
    'package.json': JSON.stringify({ packageManager: 'npm@11.6.0', scripts: { test: 'node --test' } })
  })
  const result = check(repo)
  assert.equal(result.exit, 0, JSON.stringify(result))
})

test('the verification v2 validate alias passes only beside the same program capabilities alias', async t => {
  const tasks = (program: string) => `[tasks.capabilities]\nrun = "${program} capabilities"\n\n[tasks.validate]\nrun = "node verify.mjs full"\n`
  const manifest = JSON.stringify({ scripts: { all: 'node --test' }, validation: { full: 'npm run all' } })
  const { repo } = await declaredRepo(t, { 'mise.toml': toml(node, tasks('node verify.mjs')), 'package.json': manifest })
  assert.equal(check(repo).exit, 0)
  await writeFiles(repo, { 'mise.toml': toml(node, tasks('node other.mjs')) })
  assert.deepEqual(check(repo).problems.map((problem: { code: string }) => problem.code), ['task-drift'])
  git(repo, 'rm', '-q', '--cached', 'bin/mise')
  await writeFiles(repo, { 'mise.toml': toml(node, tasks('node verify.mjs')) })
  assert.deepEqual(check(repo).problems.map((problem: { code: string }) => problem.code), ['task-drift'])
})

for (const [name, files] of [
  ['only mise.toml', { 'mise.toml': toml(node, '[env]\nA = "1"\n') }],
  ['mise.toml and mise.lock', { 'mise.toml': toml(node, '[env]\nA = "1"\n'), 'mise.lock': lock(lockEntry('node', '24.14.0', 'core:node', '')) }]
] as [string, Record<string, string>][]) {
  test(`a repo with ${name} keeps its legacy record beside an uncommitted, linked or hand-written bin/mise`, async t => {
    const { directory, repo } = await emptyRepo(t)
    await commitFiles(repo, { ...files, 'pnpm-lock.yaml': '' })
    const legacy = check(repo)
    assert.equal(legacy.exit, 0, JSON.stringify(legacy))
    assert.deepEqual(Object.keys(legacy.data), ['schema_version', 'state', 'profile', 'config_digest', 'inputs', 'tools', 'tasks', 'findings', 'limitations'])
    assert.deepEqual(labels(legacy), ['notice outside-profile mise.toml /env', 'notice unsourced-pin mise.toml /tools/node'])
    await writeFiles(repo, { 'bin/mise': bootstrap })
    assert.deepEqual(check(repo), legacy)
    await rm(join(repo, 'bin/mise'))
    await writeFile(join(directory, 'mise'), bootstrap)
    await symlink(join(directory, 'mise'), join(repo, 'bin/mise'))
    git(repo, 'add', '-A')
    assert.deepEqual(check(repo), legacy)
    await rm(join(repo, 'bin/mise'))
    await commitFiles(repo, { 'bin/mise': '#!/bin/sh\necho mine\n' })
    assert.deepEqual(check(repo), legacy)
  })
}

test('repo-audit inspect reports whether the tool setup is adopted and the next action', async t => {
  const status = (repo: string) => {
    const before = git(repo, 'status', '--porcelain')
    const { toolSetup } = runSkill('repo-audit', ['inspect', '--repo', repo]).data
    assert.equal(git(repo, 'status', '--porcelain'), before)
    return toolSetup
  }
  const legacy = await declaredRepo(t, { 'bin/mise': null })
  assert.deepEqual([status(legacy.repo).status, status(legacy.repo).problems], ['not adopted', []])
  assert.match(status(legacy.repo).nextAction, /^Suggestion: /)
  const passing = await declaredRepo(t)
  assert.equal(status(passing.repo).status, 'declared and passing')
  const failing = await declaredRepo(t, { 'mise.lock': null })
  const failed = status(failing.repo)
  assert.equal(failed.status, 'declared and failing')
  assert.match(failed.nextAction, /mise\.lock: Run MISE_SAFE=1 bin\/mise lock/)
  assert.deepEqual(failed.problems.map((problem: { code: string }) => problem.code), ['lock-missing'])
})
