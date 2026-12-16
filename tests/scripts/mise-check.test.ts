import test from 'node:test'
import assert from 'node:assert/strict'
import { chmod, mkdir, readFile, stat, symlink, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { emptyRepo, git, run, runVerification, runWorkerScript, snapshot } from './discovery-fixture.ts'
import cases from '../inputs/mise/cases.json' with { type: 'json' }

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const schemaPath = join(root, 'runtime', 'schemas', 'mise-assessment.schema.json')

async function schemaProblems(directory: string, repo: string, value: unknown) {
  const file = join(directory, 'assessment.json')
  await writeFile(file, JSON.stringify(value))
  const result = run('contract-test', repo, process.env, ['--schema', schemaPath, '--input', file])
  return result.problems.map((problem: { code: string; path: string }) => `${problem.code} ${problem.path}`)
}

type Case = {
  files: Record<string, unknown>; exit: number; state: string; profile: string | null; findings: string[]
  tools: Record<string, string>; tasks: Record<string, string>; messageIncludes?: string[]; messageExcludes?: string[]
}

async function populate(repo: string, files: Record<string, unknown>) {
  for (const [path, contents] of Object.entries(files)) {
    await mkdir(dirname(join(repo, path)), { recursive: true })
    await writeFile(join(repo, path), typeof contents === 'string' ? contents : JSON.stringify(contents))
  }
}

async function fixture(t: import('node:test').TestContext, files: Record<string, unknown>) {
  const { directory, repo } = await emptyRepo(t)
  await populate(repo, files)
  const tripwire = join(directory, 'tripwire')
  await mkdir(tripwire)
  await writeFile(join(tripwire, 'mise'), `#!/bin/sh\necho called >> ${JSON.stringify(join(directory, 'mise-called'))}\nexit 86\n`)
  await chmod(join(tripwire, 'mise'), 0o755)
  return { directory, repo, env: { ...process.env, PATH: `${tripwire}:${process.env.PATH}` } }
}

const label = (finding: { severity: string; code: string; path: string | null; pointer: string | null }) => `${finding.severity} ${finding.code} ${finding.path ?? '-'} ${finding.pointer ?? '-'}`

for (const [name, value] of Object.entries(cases as Record<string, Case>)) {
  test(`mise check ${name}`, async t => {
    const { directory, repo, env } = await fixture(t, value.files)
    const before = await snapshot(repo)
    const result = runVerification('mise check', repo, env)
    assert.equal(result.exit, value.exit, JSON.stringify(result))
    assert.equal(result.data.state, value.state)
    assert.equal(result.data.profile, value.profile)
    assert.deepEqual(result.data.findings.map(label), value.findings)
    assert.deepEqual(Object.fromEntries(result.data.tools.map((tool: { name: string; status: string }) => [tool.name, tool.status])), value.tools)
    assert.deepEqual(Object.fromEntries(result.data.tasks.map((task: { name: string; status: string }) => [task.name, task.status])), value.tasks)
    assert.deepEqual(result.problems.map((problem: { code: string }) => problem.code), result.data.findings.filter((finding: { severity: string }) => finding.severity === 'error').map((finding: { code: string }) => finding.code))
    assert.equal(result.status, value.exit === 0 ? 'passed' : 'failed')
    assert.deepEqual(await schemaProblems(directory, repo, result.data), [])
    for (const text of value.messageIncludes ?? []) assert.ok(result.data.findings.some((finding: { message: string }) => finding.message.includes(text)), text)
    for (const text of value.messageExcludes ?? []) assert.ok(result.data.findings.every((finding: { message: string }) => !finding.message.includes(text)), text)
    assert.ok(result.data.findings.every((finding: { fix: string }) => /\S/.test(finding.fix)))
    assert.deepEqual(await snapshot(repo), before)
    await assert.rejects(stat(join(directory, 'mise-called')), { code: 'ENOENT' })
  })
}

test('mise check never runs the config it reads and leaves every byte in place', async t => {
  const { repo, env } = await fixture(t, (cases as Record<string, Case>)['n8-notices'].files)
  const before = await snapshot(repo)
  const result = runVerification('mise check', repo, env)
  assert.equal(result.exit, 0)
  await assert.rejects(stat(join(repo, 'ran')), { code: 'ENOENT' })
  assert.deepEqual(await snapshot(repo), before)
})

test('mise check is idempotent and its digest follows the bytes it read', async t => {
  const { repo, env } = await fixture(t, (cases as Record<string, Case>)['n2-matched'].files)
  const first = runVerification('mise check', repo, env)
  const second = runVerification('mise check', repo, env)
  assert.deepEqual(second, first)
  assert.match(first.data.config_digest, /^[0-9a-f]{64}$/)
  assert.deepEqual(first.data.inputs.map((input: { path: string }) => input.path), [
    '.go-version', '.node-version', '.nvmrc', '.python-version', '.tool-versions', 'go.work', 'mise.lock', 'mise.toml', 'package.json', 'pyproject.toml'
  ])
  await writeFile(join(repo, 'README.md'), 'unrelated\n')
  assert.equal(runVerification('mise check', repo, env).data.config_digest, first.data.config_digest)
  await writeFile(join(repo, '.nvmrc'), 'v24.14.0\n\n')
  const changed = runVerification('mise check', repo, env)
  assert.notEqual(changed.data.config_digest, first.data.config_digest)
  assert.equal(changed.exit, 0)
})

test('mise check blocks with changed-input when a manifest changes during the read', async t => {
  const files = (cases as Record<string, Case>)['n2-matched'].files
  const { repo, env } = await fixture(t, files)
  const before = await readFile(join(repo, 'package.json'), 'utf8')
  const result = runWorkerScript(join(root, 'skills', 'verification', 'scripts', 'verification.mjs'), ['mise', 'check', '--repo', repo, '--json'], repo,
    { ...env, NODE_OPTIONS: `--import ${join(root, 'tests', 'inputs', 'mise-mutate.ts')}`, BSTACK_TEST_MUTATE: 'package.json' })
  const parsed = JSON.parse(result.stdout)
  assert.equal(result.status, 2, result.stdout + result.stderr)
  assert.equal(parsed.status, 'blocked')
  assert.deepEqual(parsed.problems.map((problem: { code: string; path: string }) => [problem.code, problem.path]), [['changed-input', 'package.json']])
  assert.match(parsed.problems[0].fix, /\S/)
  assert.deepEqual(parsed.data, {})
  assert.equal(await readFile(join(repo, 'package.json'), 'utf8'), `${before}\n`)
})

test('the foundation bundle assesses the same repo to the same record', async t => {
  const { repo, env } = await fixture(t, (cases as Record<string, Case>)['n4-drift'].files)
  const expected = runVerification('mise check', repo, env)
  const result = runWorkerScript(join(root, 'skills', 'foundation', 'scripts', 'foundation.mjs'), ['mise', 'check', '--repo', repo, '--json'], repo, env)
  assert.equal(result.status, 1, result.stdout + result.stderr)
  assert.deepEqual(JSON.parse(result.stdout), JSON.parse(JSON.stringify(expected, (key, value) => key === 'exit' ? undefined : value)))
})

test('the assessment schema rejects unknown fields and unknown finding codes', async t => {
  const { directory, repo, env } = await fixture(t, (cases as Record<string, Case>)['n2-matched'].files)
  const { data } = runVerification('mise check', repo, env)
  assert.deepEqual(await schemaProblems(directory, repo, data), [])
  assert.deepEqual(await schemaProblems(directory, repo, { ...data, extra: true }), ['unknown-field $/extra'])
  assert.deepEqual(await schemaProblems(directory, repo, { ...data, tools: [{ ...data.tools[0], extra: true }] }), ['unknown-field $/tools/0/extra'])
  assert.deepEqual(await schemaProblems(directory, repo, { ...data, findings: [{ code: 'made-up', severity: 'error', path: null, pointer: null, message: 'x', fix: 'y' }] }), ['invalid-enum $/findings/0/code'])
  assert.deepEqual(await schemaProblems(directory, repo, { ...data, state: 'unknown' }), ['invalid-enum $/state'])
})

test('mise check rejects a mise.toml that resolves outside the repo before reading it', async t => {
  const { directory, repo, env } = await fixture(t, {})
  await writeFile(join(directory, 'outside.toml'), '[tools]\nnode = "24.14.0"\n')
  await symlink(join(directory, 'outside.toml'), join(repo, 'mise.toml'))
  const result = runVerification('mise check', repo, env)
  assert.equal(result.exit, 3)
  assert.deepEqual(result.problems.map((problem: { code: string }) => problem.code), ['escaping-path'])
  assert.equal(git(repo, 'status', '--porcelain'), '?? mise.toml')
})

test('mise check requires a repo target', async t => {
  const { repo, env } = await fixture(t, {})
  const result = runWorkerScript(join(root, 'skills', 'verification', 'scripts', 'verification.mjs'), ['mise', 'check', '--workspace', repo, '--json'], repo, env)
  assert.equal(result.status, 3)
  assert.equal(JSON.parse(result.stdout).problems[0].code, 'workspace-not-supported')
})

test('mise check quoted shell operators are text', async t => {
  for (const name of ['n7-quoted-operators-are-text', 'n7-quoted-operator-hides-no-entry-point']) {
    const { repo, env } = await fixture(t, (cases as Record<string, Case>)[name].files)
    const result = runVerification('mise check', repo, env)
    assert.equal(result.exit, 0, name + JSON.stringify(result.problems))
    assert.deepEqual(result.data.findings, [], name)
  }
  const { repo, env } = await fixture(t, (cases as Record<string, Case>)['n7-quoted-call-still-found'].files)
  const result = runVerification('mise check', repo, env)
  assert.deepEqual(result.problems.map((problem: { code: string }) => problem.code), ['native-requires-mise'])
})

test('mise check inspects command substitutions inside double quotes', async t => {
  const found = ['n7-substitution-in-double-quotes', 'n7-backticks-in-double-quotes', 'n7-nested-substitution-in-double-quotes']
  for (const name of [...found, 'n7-substitution-text-stays-literal']) {
    const { repo, env } = await fixture(t, (cases as Record<string, Case>)[name].files)
    const result = runVerification('mise check', repo, env)
    assert.deepEqual(result.problems.map((problem: { code: string }) => problem.code), found.includes(name) ? ['native-requires-mise'] : [], name)
  }
})

test('mise check detects mise behind quoted environment assignments and ignores quoted non-calls', async t => {
  const found = [
    'n7-quoted-assignment-double',
    'n7-quoted-assignment-spaces',
    'n7-quoted-assignment-wrapper',
    'n7-quoted-assignment-shell-c',
    'n7-quoted-assignment-task-recursion',
    'n7-partial-quoted-program'
  ]
  for (const name of [...found, 'n7-quoted-assignment-not-a-call']) {
    const { repo, env } = await fixture(t, (cases as Record<string, Case>)[name].files)
    const result = runVerification('mise check', repo, env)
    assert.deepEqual(result.problems.map((problem: { code: string }) => problem.code), found.includes(name) ? ['native-requires-mise'] : [], name)
  }
})
