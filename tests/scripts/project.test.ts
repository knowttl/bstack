import test from 'node:test'
import assert from 'node:assert/strict'
import { chmod, readFile, writeFile, mkdir, mkdtemp, rm, readdir, stat, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { snapshot } from './discovery-fixture.ts'
import { bootstrap, declaredFiles, lock, lockEntry, runSkill } from './tool-setup-fixture.ts'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
type Command = { id: string; executable: string; args: string[]; versionArgs: string[]; cwd: string; timeoutMs: number }

const canonical = (value: unknown): string => Array.isArray(value) ? `[${value.map(canonical).join(',')}]`
  : value && typeof value === 'object' ? `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`).join(',')}}` : JSON.stringify(value)!
const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')

async function save(context: Awaited<ReturnType<typeof setup>>) {
  const { plan, changeSet, findings } = context
  changeSet.findingsDigest = hash(canonical(findings))
  const { planDigest: oldChangeDigest, ...change } = changeSet
  changeSet.planDigest = hash(canonical(change))
  plan.changeSetDigest = changeSet.planDigest
  const { planDigest: oldPlanDigest, ...creation } = plan
  plan.planDigest = hash(canonical(creation))
  await writeFile(join(context.directory, 'findings.json'), JSON.stringify(findings))
  await writeFile(join(context.directory, 'changes.json'), JSON.stringify(changeSet))
  await writeFile(context.file, JSON.stringify(plan))
}

async function setup(t: import('node:test').TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'bstack-create ü & '))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const workspace = join(directory, 'idea')
  const destination = join(workspace, 'pantry ü &')
  await mkdir(workspace)
  await writeFile(join(workspace, 'brief.md'), 'Approved local pantry list.\n')
  const contents = {
    'VISION.md': '# Pantry\nA household marks supplies to buy.\n',
    'GLOSSARY.md': '# Terms\nAn item is a named pantry supply.\n',
    'docs/design.md': '# Foundation\nThe list owns marks. The CLI prints the list.\n',
    'journey.mjs': "import assert from 'node:assert/strict'\nconst needed = new Set()\nneeded.add('Rice')\nassert.deepEqual([...needed], ['Rice'])\nconsole.log('shopping list: Rice')\n",
    'README.md': '# Pantry\n\nRun `node journey.mjs` to print the shopping list.\n',
    'AGENTS.md': '# Agent instructions\n\nFollow the setup and validation policy in [README.md](README.md).\n'
  }
  const findings = JSON.parse(await readFile(join(root, 'tests/inputs/findings-foundation.json'), 'utf8'))
  findings.target = { mode: 'workspace', root: destination, revision: null }
  findings.reviewedScope = Object.keys(contents)
  Object.assign(findings.findings[0], { files: Object.keys(contents), scope: Object.keys(contents), category: 'missing-protection', resolved: true })
  const changeSet = { schemaVersion: 1, target: findings.target, findings: 'findings.json', findingsDigest: '', selectedFindingIds: ['F-001'],
    reviewedScope: Object.keys(contents).map(path => ({ path, resolvedPath: join(destination, path) })),
    edits: Object.entries(contents).map(([path, content], index) => ({ id: `E-${index}`, findingId: 'F-001', path, originalHash: null, proposedHash: hash(content), operation: 'create', payload: { content }, proposedContent: content })), planDigest: '' }
  const command = { id: 'journey', executable: 'node', args: ['journey.mjs'], versionArgs: ['--version'], cwd: '.', timeoutMs: 10000 }
  const plan = { schemaVersion: 1, workspace, destination: { path: 'pantry ü &', resolvedPath: destination, allowEmpty: false }, toolSetup: 'declined' as unknown, stack: 'Node built-in CLI', firstJourney: 'Mark Rice and print the shopping list',
    visionPath: 'VISION.md', glossaryPath: 'GLOSSARY.md', changeSet: 'changes.json', changeSetDigest: '', prerequisites: [] as Command[], setupCommands: [] as Command[], journeyCommand: command, planDigest: '' }
  const context = { directory, workspace, destination, findings, changeSet, plan, file: join(directory, 'create.json'),
    env: { ...process.env, HOME: directory, USERPROFILE: directory, XDG_CACHE_HOME: join(directory, 'cache'), LOCALAPPDATA: join(directory, 'cache') } as NodeJS.ProcessEnv }
  await save(context)
  return context
}

function execute(context: Awaited<ReturnType<typeof setup>>, { dryRun = false, fault }: { dryRun?: boolean; fault?: string } = {}) {
  const result = spawnSync(process.execPath, [...(fault ? ['--import', join(root, 'tests/inputs/create-fault.ts')] : []), join(root, 'skills/foundation/scripts/foundation.mjs'),
    'project', 'create', '--workspace', context.workspace, '--plan', context.file, '--json', ...(dryRun ? ['--dry-run'] : [])],
  { encoding: 'utf8', env: { ...context.env, BSTACK_TEST_FAULT: fault, BSTACK_TEST_DESTINATION: context.destination } })
  return { exit: result.status, ...(result.stdout ? JSON.parse(result.stdout) : {}), stderr: result.stderr }
}

test('reviewed scratch scaffold creates a minimal Git project and passes its native journey', async t => {
  const context = await setup(t)
  const config = join(context.directory, '.gitconfig')
  await writeFile(config, '[user]\n\tname = Fixture owner\n\temail = fixture@example.invalid\n')
  const configBefore = await readFile(config)
  const before = await snapshot(context.workspace)
  const preview = execute(context, { dryRun: true })
  assert.equal(preview.exit, 0, JSON.stringify(preview))
  assert.deepEqual(await snapshot(context.workspace), before)
  assert.match(preview.data.diff, /\+A household marks supplies to buy/)
  assert.equal(await readFile(join(preview.data.scratch, 'VISION.md'), 'utf8'), context.changeSet.edits[0].proposedContent)
  const created = execute(context)
  assert.equal(created.exit, 0, JSON.stringify(created))
  assert.equal(created.data.commands[0].stdout, 'shopping list: Rice\n')
  assert.equal(created.data.gitComplete, true)
  assert.deepEqual(await readFile(config), configBefore)
  assert.equal(created.data.pending.length, 2)
  assert.equal(spawnSync('git', ['-C', context.destination, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' }).stdout.trim(), context.destination)
  assert.equal(await readFile(join(context.workspace, 'brief.md'), 'utf8'), 'Approved local pantry list.\n')
  assert.equal(execute(context).exit, 0)
  assert.equal(await readFile(join(context.destination, 'GLOSSARY.md'), 'utf8'), context.changeSet.edits[1].proposedContent)
  assert.match(await readFile(join(context.destination, 'AGENTS.md'), 'utf8'), /\[README\.md\]\(README\.md\)/)
})

for (const [name, code, mutate] of [
  ['unknown input', 'unknown-field', (context: Awaited<ReturnType<typeof setup>>) => { (context.plan as typeof context.plan & {extra?: boolean}).extra = true }],
  ['changed payload', 'payload-mismatch', (context: Awaited<ReturnType<typeof setup>>) => { context.changeSet.edits[1].proposedContent = 'changed' }],
  ['unresolved decision', 'unresolved-decision', (context: Awaited<ReturnType<typeof setup>>) => { Object.assign(context.findings.findings[0], { category: 'decision', resolved: false }) }],
  ['unselected edits', 'unselected-finding', (context: Awaited<ReturnType<typeof setup>>) => { context.changeSet.edits[1].findingId = 'F-002' }],
  ['escaping path', 'scope-mismatch', (context: Awaited<ReturnType<typeof setup>>) => { context.changeSet.edits[1].path = '../outside' }],
  ['missing vision', 'invalid-const', (context: Awaited<ReturnType<typeof setup>>) => { context.plan.visionPath = 'other.md' }],
  ['missing glossary', 'missing-approved-document', (context: Awaited<ReturnType<typeof setup>>) => { context.plan.glossaryPath = 'missing.md' }],
  ['Git payload', 'invalid-scaffold', (context: Awaited<ReturnType<typeof setup>>) => { (context.plan as {glossaryPath: unknown}).glossaryPath = null; context.changeSet.edits[1].path = '.git/config'; context.changeSet.reviewedScope[1] = { path: '.git/config', resolvedPath: join(context.destination, '.git/config') }; context.findings.reviewedScope[1] = '.git/config'; context.findings.findings[0].scope[1] = '.git/config'; context.findings.findings[0].files[1] = '.git/config' }],
  ['missing prerequisite', 'missing-prerequisite', (context: Awaited<ReturnType<typeof setup>>) => { context.plan.prerequisites.push({ ...context.plan.journeyCommand, id: 'prerequisite', executable: 'bstack-not-installed', args: ['--version'] }) }],
  ['invalid timeout', 'invalid-command', (context: Awaited<ReturnType<typeof setup>>) => { context.plan.journeyCommand.timeoutMs = 0 }],
  ['missing command directory', 'invalid-command-directory', (context: Awaited<ReturnType<typeof setup>>) => { context.plan.journeyCommand.cwd = 'missing' }]
] satisfies [unknown, unknown, unknown][]) {
  test(`${name} leaves the destination unchanged in preview and execution`, async t => {
    const context = await setup(t)
    mutate(context)
    await save(context)
    const before = await snapshot(context.workspace)
    const preview = execute(context, { dryRun: true })
    const applied = execute(context)
    assert.notEqual(preview.exit, 0)
    assert.notEqual(applied.exit, 0)
    assert.equal(preview.problems[0].code, code, JSON.stringify(preview))
    assert.equal(applied.problems[0].code, code, JSON.stringify(applied))
    assert.deepEqual(await snapshot(context.workspace), before)
  })
}

for (const [phase, select] of [
  ['prerequisite', (plan: Awaited<ReturnType<typeof setup>>['plan']) => { plan.prerequisites = [{ ...plan.journeyCommand, id: 'prerequisite' }]; return plan.prerequisites[0] }],
  ['setup', (plan: Awaited<ReturnType<typeof setup>>['plan']) => { plan.setupCommands = [{ ...plan.journeyCommand, id: 'setup' }]; return plan.setupCommands[0] }],
  ['journey', (plan: Awaited<ReturnType<typeof setup>>['plan']) => plan.journeyCommand]
] satisfies [unknown, unknown][]) {
  for (const [field, value] of [['executable', 'node\u0000'], ['args', ['journey.mjs\u0000']], ['versionArgs', ['--version\u0000']]] satisfies [unknown, unknown][]) {
    test(`NUL in ${phase} ${field} rejects preview and execution without writes`, async t => {
      const context = await setup(t)
      ;(select(context.plan) as unknown as Record<string, unknown>)[field] = value
      await save(context)
      const before = await snapshot(context.workspace)
      const preview = execute(context, { dryRun: true })
      const applied = execute(context)
      assert.notEqual(preview.exit, 0)
      assert.notEqual(applied.exit, 0)
      assert.equal(preview.problems[0].code, 'invalid-pattern', JSON.stringify(preview))
      assert.equal(applied.problems[0].code, 'invalid-pattern', JSON.stringify(applied))
      assert.deepEqual(await snapshot(context.workspace), before)
    })
  }
}

for (const [name, allowEmpty, content, expected] of [['unselected empty', false, false, 2], ['selected empty', true, false, 0], ['nonempty', true, true, 2]] satisfies [unknown, unknown, unknown, unknown][]) {
  test(`${name} destination is handled without adopting unrelated content`, async t => {
    const context = await setup(t)
    await mkdir(context.destination)
    if (content) await writeFile(join(context.destination, 'user.txt'), 'user\n')
    context.plan.destination.allowEmpty = allowEmpty
    await save(context)
    const before = await snapshot(context.workspace)
    const result = execute(context)
    assert.equal(result.exit, expected, JSON.stringify(result))
    if (expected !== 0) assert.deepEqual(await snapshot(context.workspace), before)
  })
}

test('destination symlink collision leaves both the link and its target unchanged', async t => {
  const context = await setup(t)
  const outside = join(context.directory, 'outside')
  await mkdir(outside)
  await symlink(outside, context.destination, process.platform === 'win32' ? 'junction' : 'dir')
  assert.notEqual(execute(context).exit, 0)
  assert.deepEqual(await readdir(outside), [])
})

for (const fault of ['directory', 'temporary', 'partial-temporary', 'file', 'git', 'partial-git']) {
  test(`interruption after ${fault} creation resumes without duplicate setup effects`, async t => {
    const context = await setup(t)
    context.plan.setupCommands.push({ ...context.plan.journeyCommand, id: 'setup', args: ['-e', "require('node:fs').appendFileSync('setup-count.txt','once\\n')"] })
    await save(context)
    assert.equal(execute(context, { fault }).exit, 91)
    const resumed = execute(context)
    assert.equal(resumed.exit, 0, JSON.stringify(resumed))
    assert.equal(await readFile(join(context.destination, 'setup-count.txt'), 'utf8'), 'once\n')
    assert.equal(execute(context).exit, 0)
    assert.equal(await readFile(join(context.destination, 'setup-count.txt'), 'utf8'), 'once\n')
  })
}

for (const path of ['unrelated.txt', 'VISION.md']) {
  test(`user edit at ${path} after interruption blocks remaining creation`, async t => {
    const context = await setup(t)
    assert.equal(execute(context, { fault: 'file' }).exit, 91)
    await writeFile(join(context.destination, path), 'user bytes\n')
    const before = await snapshot(context.workspace)
    assert.equal(execute(context).exit, 2)
    assert.deepEqual(await snapshot(context.workspace), before)
  })
}

for (const phase of ['setup', 'journey']) {
  test(`${phase} failure retains the created project as unverified`, async t => {
    const context = await setup(t)
    const failing = { ...context.plan.journeyCommand, id: phase, args: ['-e', 'process.exit(1)'] }
    if (phase === 'setup') context.plan.setupCommands.push(failing)
    else context.plan.journeyCommand = failing
    await save(context)
    const result = execute(context)
    assert.equal(result.exit, 2, JSON.stringify(result))
    assert.equal(result.data.verified, false)
    assert.equal(result.data.commands[0].exitCode, 1)
    assert.equal(await readFile(join(context.destination, 'VISION.md'), 'utf8'), context.changeSet.edits[0].proposedContent)
    assert.equal(execute(context).exit, 2)
  })
}

test('interrupted setup is retained as unverified and never rerun automatically', async t => {
  const context = await setup(t)
  context.plan.setupCommands.push({ ...context.plan.journeyCommand, id: 'setup', args: ['-e', "require('node:fs').appendFileSync('setup-count.txt','once\\n')"] })
  await save(context)
  assert.equal(execute(context, { fault: 'setup' }).exit, 91)
  const resumed = execute(context)
  assert.equal(resumed.exit, 2)
  assert.equal(resumed.data.commands[0].status, 'unverified')
  assert.equal(await readFile(join(context.destination, 'setup-count.txt'), 'utf8'), 'once\n')
})

test('malformed JSON plan leaves the workspace unchanged', async t => {
  const context = await setup(t)
  await writeFile(context.file, '{"schemaVersion":1,')
  const before = await snapshot(context.workspace)
  assert.notEqual(execute(context).exit, 0)
  assert.deepEqual(await snapshot(context.workspace), before)
})

test('a changed recorded temporary blocks recovery without removing user bytes', async t => {
  const context = await setup(t)
  assert.equal(execute(context, { fault: 'temporary' }).exit, 91)
  const temporary = (await readdir(context.destination)).find(path => path.startsWith('.bstack-'))
  await writeFile(join(context.destination, temporary!), 'user bytes\n')
  const before = await snapshot(context.workspace)
  const result = execute(context)
  assert.equal(result.exit, 2)
  assert.equal(result.problems[0].code, 'user-change')
  assert.deepEqual(await snapshot(context.workspace), before)
})

test('removed Git metadata blocks a completed creation without recreating it', async t => {
  const context = await setup(t)
  assert.equal(execute(context).exit, 0)
  await rm(join(context.destination, '.git'), { recursive: true })
  const before = await snapshot(context.workspace)
  const result = execute(context)
  assert.equal(result.exit, 2)
  assert.equal(result.problems[0].code, 'git-collision')
  assert.deepEqual(await snapshot(context.workspace), before)
})

for (const [fault, path] of [[undefined, 'GLOSSARY.md'], [undefined, 'docs'], [undefined, ''], ['completed-file', 'VISION.md'], ['completed-file', '']] satisfies [unknown, unknown][]) {
  test(`removal of ${path || 'the destination'} after ${fault || 'completion'} blocks creation without writes`, async t => {
    const context = await setup(t)
    assert.equal(execute(context, { fault }).exit, fault ? 91 : 0)
    await rm(join(context.destination, path), { recursive: true })
    const before = await snapshot(context.workspace)
    const result = execute(context)
    assert.equal(result.exit, 2, JSON.stringify(result))
    assert.equal(result.problems[0].code, 'user-change')
    assert.deepEqual(await snapshot(context.workspace), before)
  })
}

test('recovered replacement completion protects a later scaffold deletion', async t => {
  const context = await setup(t)
  assert.equal(execute(context, { fault: 'file' }).exit, 91)
  assert.equal(execute(context).exit, 0)
  await rm(join(context.destination, 'VISION.md'))
  const before = await snapshot(context.workspace)
  assert.equal(execute(context).exit, 2)
  assert.deepEqual(await snapshot(context.workspace), before)
})

function addFile(context: Awaited<ReturnType<typeof setup>>, path: string, content: string) {
  const { changeSet, findings, destination } = context
  findings.reviewedScope.push(path)
  findings.findings[0].files = findings.findings[0].scope = [...findings.reviewedScope]
  changeSet.reviewedScope.push({ path, resolvedPath: join(destination, path) })
  changeSet.edits.push({ ...changeSet.edits[0], id: `E-${changeSet.edits.length}`, path, proposedHash: hash(content), payload: { content }, proposedContent: content })
}

async function isolatePath(context: Awaited<ReturnType<typeof setup>>, tripwire: boolean) {
  const bin = join(context.directory, 'bin')
  await mkdir(bin)
  for (const name of ['git', 'sh']) await symlink(spawnSync('/bin/sh', ['-c', `command -v ${name}`], { encoding: 'utf8' }).stdout.trim(), join(bin, name))
  if (tripwire) {
    await writeFile(join(bin, 'mise'), `#!/bin/sh\necho called >> '${join(context.directory, 'mise-called')}'\nexit 86\n`)
    await chmod(join(bin, 'mise'), 0o755)
  }
  context.env.PATH = bin
}

for (const tripwire of [false, true]) {
  test(`S6 an opted-in project creates natively with mise ${tripwire ? 'as a tripwire' : 'absent'}`, async t => {
    const context = await setup(t)
    await isolatePath(context, tripwire)
    addFile(context, '.nvmrc', '24.14.0\n')
    context.plan.setupCommands.push({ ...context.plan.journeyCommand, id: 'setup', args: ['-e', "console.log('setup ran')"] })
    await save(context)
    const draft = execute(context, { dryRun: true })
    assert.equal(draft.exit, 0, JSON.stringify(draft))

    const misePlan = join(context.directory, 'mise-plan.json')
    await writeFile(misePlan, JSON.stringify({ schemaVersion: 1, tools: [{ name: 'node' }], tasks: [{ name: 'test', run: 'node journey.mjs' }] }))
    const scaffold = spawnSync(process.execPath, [join(root, 'skills/foundation/scripts/foundation.mjs'), 'mise', 'scaffold', '--workspace', draft.data.scratch, '--plan', misePlan, '--json'], { encoding: 'utf8', env: context.env })
    assert.equal(scaffold.status, 0, scaffold.stdout + scaffold.stderr)
    const content = JSON.parse(scaffold.stdout).data.content
    assert.equal(content, '[tools]\nnode = "24.14.0"\n\n[tasks.test]\nrun = "node journey.mjs"\n')
    addFile(context, 'mise.toml', content)
    await save(context)

    const preview = execute(context, { dryRun: true })
    assert.equal(preview.data.mise.profile, 'portable', JSON.stringify(preview))
    const created = execute(context)
    assert.equal(created.exit, 0, JSON.stringify(created))
    assert.deepEqual(created.data.commands.map((command: { id: string; stdout: string }) => [command.id, command.stdout]), [['setup', 'setup ran\n'], ['journey', 'shopping list: Rice\n']])
    assert.equal(await readFile(join(context.destination, 'mise.toml'), 'utf8'), content)
    assert.equal(execute(context).exit, 0)
    await assert.rejects(stat(join(context.directory, 'mise-called')), { code: 'ENOENT' })
  })
}

test('S6 a project without the opt-in reports the same fields as before and is not scanned for mise', async t => {
  const context = await setup(t)
  await isolatePath(context, true)
  const preview = execute(context, { dryRun: true })
  assert.deepEqual(Object.keys(preview.data), ['dryRun', 'planDigest', 'destination', 'scratch', 'diff', 'prerequisiteResults', 'setupCommands', 'journeyCommand'])
  context.plan.journeyCommand = { ...context.plan.journeyCommand, executable: 'mise', args: ['run', 'test'] }
  await save(context)
  const created = execute(context)
  assert.deepEqual(Object.keys(created.data), ['planDigest', 'destination', 'diff', 'scratch', 'recovery', 'fileJournal', 'directories', 'gitComplete', 'prerequisiteResults', 'commands', 'verified', 'pending'])
  assert.deepEqual(created.problems.map((problem: { code: string }) => problem.code), ['creation-unverified'])
  await assert.rejects(stat(join(context.destination, 'mise.toml')), { code: 'ENOENT' })
})

for (const [name, phase, command, files] of [
  ['journey that runs mise', 'journey', { executable: 'mise', args: ['run', 'test'] }, {}],
  ['setup that runs mise', 'setup', { executable: 'mise', args: ['install'] }, {}],
  ['journey behind env', 'journey', { executable: 'env', args: ['CI=1', 'mise', 'exec', '--', 'node', 'journey.mjs'] }, {}],
  ['journey in a shell string', 'journey', { executable: 'sh', args: ['-c', 'echo ready && mise run test'] }, {}],
  ['journey with a quoted assignment before mise', 'journey', { executable: 'sh', args: ['-c', 'FOO="bar baz" mise run test'] }, {}],
  ['journey through an npm script in a shell string', 'journey', { executable: 'sh', args: ['-c', 'npm run journey'] }, { 'package.json': '{"scripts":{"journey":"mise run test"}}' }],
  ['setup through a nested npm script', 'setup', { executable: 'npm', args: ['run', 'setup'] }, { 'package.json': '{"scripts":{"setup":"npm run tools","tools":"mise install"}}' }],
  ['journey through a make target in its directory', 'journey', { executable: 'make', args: ['journey'], cwd: 'app' }, { 'app/Makefile': 'journey:\n\tmise run test\n' }]
] as [string, 'setup' | 'journey', Partial<Command>, Record<string, string>][]) {
  test(`S7 a ${name} blocks before any write`, async t => {
    const context = await setup(t)
    await isolatePath(context, true)
    addFile(context, 'mise.toml', '[tools]\nnode = "24.14.0"\n')
    addFile(context, '.nvmrc', '24.14.0\n')
    for (const [path, content] of Object.entries(files)) addFile(context, path, content)
    const declared = { ...context.plan.journeyCommand, id: phase, ...command }
    if (phase === 'setup') context.plan.setupCommands.push(declared)
    else context.plan.journeyCommand = declared
    await save(context)
    const before = await snapshot(context.workspace)
    for (const dryRun of [true, false]) {
      const result = execute(context, { dryRun })
      assert.equal(result.exit, 2, JSON.stringify(result))
      assert.deepEqual(result.problems.map((problem: { code: string; path: string }) => [problem.code, problem.path]), [['native-requires-mise', `$/commands/${phase}`]])
    }
    assert.deepEqual(await snapshot(context.workspace), before)
    await assert.rejects(stat(join(context.directory, 'mise-called')), { code: 'ENOENT' })
  })
}

test('S7 an argument that only mentions mise does not block', async t => {
  const context = await setup(t)
  addFile(context, 'mise.toml', '[tools]\nnode = "24.14.0"\n')
  addFile(context, '.nvmrc', '24.14.0\n')
  context.plan.journeyCommand.args = ['journey.mjs', '&& mise run', 'it\'s "mise"']
  await save(context)
  const result = execute(context)
  assert.equal(result.exit, 0, JSON.stringify(result))
})

test('an assessment error in the scaffold mise.toml blocks before any write', async t => {
  const context = await setup(t)
  addFile(context, 'mise.toml', '[tools]\nnode = "24.15.0"\n')
  addFile(context, '.nvmrc', '24.14.0\n')
  await save(context)
  const before = await snapshot(context.workspace)
  const result = execute(context)
  assert.equal(result.exit, 2, JSON.stringify(result))
  assert.deepEqual(result.problems.map((problem: { code: string }) => problem.code), ['pin-drift'])
  assert.deepEqual(await snapshot(context.workspace), before)
})

const toolSetup = { prerequisites: ['make'], libraries: ['.'], quickCheck: 'node journey.mjs' }

async function withToolSetup(t: import('node:test').TestContext, changes: Record<string, string | null> = {}) {
  const context = await setup(t)
  const scaffold = join(context.directory, 'scaffold')
  await mkdir(scaffold)
  const native = { '.node-version': declaredFiles['.node-version'], 'package.json': declaredFiles['package.json'], 'package-lock.json': declaredFiles['package-lock.json'] }
  for (const [path, content] of Object.entries(native)) await writeFile(join(scaffold, path), content)
  const planFile = join(context.directory, 'mise-plan.json')
  await writeFile(planFile, JSON.stringify({ schemaVersion: 1, tools: [{ name: 'node' }], tasks: [], setup: toolSetup }))
  const { data } = runSkill('foundation', ['mise', 'scaffold', '--workspace', scaffold, '--plan', planFile])
  const readme = context.changeSet.edits.findIndex(edit => edit.path === 'README.md')
  const files: Record<string, string | null> = { ...native, 'mise.toml': data.content, 'mise.lock': declaredFiles['mise.lock'], 'bin/mise': bootstrap,
    ...Object.fromEntries(data.setup.files.map((file: { path: string; content: string }) => [file.path, file.content])), 'README.md': `# Pantry\n\n${data.setup.readme}`, ...changes }
  const text = files['README.md']!
  Object.assign(context.changeSet.edits[readme], { proposedHash: hash(text), payload: { content: text }, proposedContent: text })
  for (const [path, content] of Object.entries(files)) if (path !== 'README.md' && content !== null) addFile(context, path, content)
  context.plan.toolSetup = toolSetup
  await save(context)
  return context
}

test('a new project includes the tool setup by default, executable and passing the declared check', async t => {
  const context = await withToolSetup(t)
  await isolatePath(context, true)
  const preview = execute(context, { dryRun: true })
  assert.equal(preview.exit, 0, JSON.stringify(preview))
  assert.equal(preview.data.mise.adoption, 'declared')
  const created = execute(context)
  assert.equal(created.exit, 0, JSON.stringify(created))
  for (const root of [preview.data.scratch, context.destination]) {
    for (const path of ['bin/mise', 'scripts/setup.sh', 'scripts/with-tools.sh']) assert.equal((await stat(join(root, path))).mode & 0o777, 0o755, path)
  }
  assert.equal(spawnSync('git', ['-C', context.destination, 'add', '-A']).status, 0)
  const checked = runSkill('foundation', ['mise', 'check', '--repo', context.destination])
  assert.deepEqual([checked.exit, checked.data.adoption, checked.data.findings], [0, 'declared', []])
  await assert.rejects(stat(join(context.directory, 'mise-called')), { code: 'ENOENT' })
})

for (const [name, changes, code, path] of [
  ['mise.toml', { 'mise.toml': null }, 'config-missing', 'mise.toml'],
  ['mise.lock', { 'mise.lock': null }, 'lock-missing', 'mise.lock'],
  ['the bootstrap', { 'bin/mise': null }, 'bootstrap-missing', 'bin/mise'],
  ['the setup script', { 'scripts/setup.sh': null }, 'setup-file-missing', 'scripts/setup.sh'],
  ['the wrapper', { 'scripts/with-tools.sh': null }, 'setup-file-missing', 'scripts/with-tools.sh'],
  ['the README section', { 'README.md': '# Pantry\n' }, 'readme-setup-missing', 'README.md'],
  ['an unchanged setup script', { 'scripts/setup.sh': '#!/bin/sh\nnpm install\n' }, 'setup-file-changed', 'scripts/setup.sh'],
  ['a hand-written bootstrap', { 'bin/mise': '#!/bin/sh\n' }, 'bootstrap-invalid', 'bin/mise'],
  ['a current bootstrap', { 'bin/mise': bootstrap.replace('2026.11.6', '2026.9.12') }, 'bootstrap-outdated', 'bin/mise'],
  ['a generated lock', { 'mise.lock': lockEntry('node', '24.14.0') }, 'lock-not-generated', 'mise.lock'],
  ['a checksum', { 'mise.lock': lock(lockEntry('node', '24.14.0', 'core:node', '')) }, 'lock-checksum-missing', 'mise.lock'],
  ['a pin for a used tool', { 'go.mod': 'module example.com/x\n' }, 'tool-undeclared', 'mise.toml']
] as [string, Record<string, string | null>, string, string][]) {
  test(`creation is refused before any write without ${name}`, async t => {
    const context = await withToolSetup(t, changes)
    const before = await snapshot(context.workspace)
    for (const dryRun of [true, false]) {
      const result = execute(context, { dryRun })
      assert.equal(result.exit, 2, JSON.stringify(result))
      assert.deepEqual(result.problems.map((problem: { code: string; path: string }) => [problem.code, problem.path]), [[code, path]])
      assert.match(result.problems[0].fix, /\S/)
    }
    assert.deepEqual(await snapshot(context.workspace), before)
  })
}

test('a plan that neither describes nor declines the tool setup is refused', async t => {
  const context = await setup(t)
  delete (context.plan as { toolSetup?: unknown }).toolSetup
  await save(context)
  const result = execute(context)
  assert.deepEqual([result.exit, result.problems[0].code], [2, 'tool-setup-missing'])
  assert.match(result.problems[0].message, /mise\.toml, mise\.lock, bin\/mise, scripts\/setup\.sh, scripts\/with-tools\.sh/)
  assert.match(result.problems[0].fix, /"declined"/)
})

test('a plan that declines the tool setup cannot include its bootstrap', async t => {
  const context = await setup(t)
  addFile(context, 'bin/mise', bootstrap)
  await save(context)
  assert.deepEqual(execute(context).problems.map((problem: { code: string }) => problem.code), ['tool-setup-conflict'])
})

for (const [name, executable, args, cwd] of [
  ['directly', 'bash', ['scripts/setup.sh'], '.'],
  ['behind shell options', 'bash', ['-e', '-o', 'pipefail', 'scripts/setup.sh'], '.'],
  ['behind env', 'env', ['FOO=a b', 'bash', 'scripts/setup.sh'], '.'],
  ['from its own folder', 'bash', ['setup.sh'], 'scripts']
] as [string, string, string[], string][]) {
  test(`creation never runs the setup script ${name}, because it installs tools`, async t => {
    const context = await withToolSetup(t)
    context.plan.setupCommands.push({ ...context.plan.journeyCommand, id: 'setup', executable, args, cwd })
    await save(context)
    const result = execute(context)
    assert.deepEqual(result.problems.map((problem: { code: string; path: string }) => [problem.code, problem.path]), [['native-requires-mise', '$/commands/setup']])
    await assert.rejects(stat(context.destination), { code: 'ENOENT' })
  })
}
