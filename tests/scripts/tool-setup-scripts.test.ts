import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmod, mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { declaredFiles, executable, runSkill, writeFiles } from './tool-setup-fixture.ts'

type Setup = { prerequisites: string[]; libraries: string[]; quickCheck: string }
const plain: Setup = { prerequisites: [], libraries: ['.'], quickCheck: 'node --version' }
const utilities = ['awk', 'bash', 'cat', 'cut', 'dirname', 'env', 'grep', 'gzip', 'head', 'paste', 'readlink', 'sed', 'sh', 'sha256sum', 'sort', 'tar']

async function project(t: import('node:test').TestContext, setup = plain, files: Record<string, string | null> = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'bstack-setup ü '))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const repo = join(directory, 'project')
  const { 'mise.toml': config, 'mise.lock': lock, 'bin/mise': bootstrap, ...scaffold } = { ...declaredFiles, ...files }
  await writeFiles(repo, Object.fromEntries(Object.entries(scaffold).filter((entry): entry is [string, string] => entry[1] !== null)))
  const plan = join(directory, 'plan.json')
  await writeFile(plan, JSON.stringify({ schemaVersion: 1, tools: [{ name: 'node' }], tasks: [{ name: 'test', run: 'npm test' }], setup }))
  const result = runSkill('foundation', ['mise', 'scaffold', '--workspace', repo, '--plan', plan])
  const bin = join(directory, 'path')
  await mkdir(bin)
  for (const name of utilities) await symlink(spawnSync('/bin/sh', ['-c', `command -v ${name}`], { encoding: 'utf8' }).stdout.trim(), join(bin, name))
  const home = join(directory, 'home')
  await mkdir(home)
  const log = join(directory, 'log')
  await writeFile(log, '')
  if (result.exit === 0) {
    await writeFiles(repo, { 'mise.toml': files['mise.toml'] ?? result.data.content, ...Object.fromEntries(result.data.setup.files.map((file: { path: string; content: string }) => [file.path, file.content])) })
    for (const path of ['scripts/setup.sh', 'scripts/with-tools.sh']) await chmod(join(repo, path), 0o755)
  }
  const execute = (script: string, ...args: string[]) => {
    const run = spawnSync(join(repo, script), args, { encoding: 'utf8', cwd: home, env: { HOME: home, PATH: bin, LOG: log } })
    return { exit: run.status, stdout: run.stdout, stderr: run.stderr }
  }
  return { directory, repo, bin, home, log, result, execute, calls: () => readFile(log, 'utf8') }
}

const tool = (name: string, version: string) => `[ "$1" = --version ] && echo v${version} && exit 0\necho "${name} $* in $PWD" >> "$LOG"`

async function fakeMise(path: string, tools: string, version = '2026.11.6') {
  await executable(path, `echo "mise safe=$MISE_SAFE offline=$MISE_OFFLINE $*" >> "$LOG"
case "$*" in
--version) echo "${version} linux-x64" ;;
*bin-paths*) echo '${tools}' ;;
*) exit 1 ;;
esac`)
}

test('matching tools already on PATH are used as they are, without mise', async t => {
  const context = await project(t)
  await executable(join(context.bin, 'node'), tool('node', '24.14.0'))
  await fakeMise(join(context.bin, 'mise'), '/nowhere')
  assert.deepEqual(context.execute('scripts/with-tools.sh', '--check'), { exit: 0, stdout: 'node 24.14.0\n', stderr: '' })
  assert.equal(context.execute('scripts/with-tools.sh', 'node', 'a b').exit, 0)
  assert.equal(await context.calls(), `node a b in ${context.home}\n`)
  assert.equal(context.execute('scripts/with-tools.sh', '--print-path').stdout, `${context.bin}\n`)
})

test('the wrapper finds mise without PATH, puts its tool folders first and never installs', async t => {
  const context = await project(t)
  await executable(join(context.bin, 'node'), tool('old node', '22.0.0'))
  const tools = join(context.directory, 'tools')
  await executable(join(tools, 'node'), tool('declared node', '24.14.0'))
  await fakeMise(join(context.home, '.local/share/mise/bootstrap/mise-2026.11.6'), tools)
  assert.deepEqual(context.execute('scripts/with-tools.sh', 'node', 'run'), { exit: 0, stdout: '', stderr: '' })
  const calls = await context.calls()
  assert.match(calls, /declared node run/)
  assert.deepEqual(calls.split('\n').filter(line => line.startsWith('mise')).map(line => line.replace(context.repo, 'ROOT')), [
    'mise safe=1 offline=1 --version', 'mise safe=1 offline=1 -C ROOT bin-paths node@24.14.0'
  ])
})

test('a mise shim is never started or accepted as a matching tool', async t => {
  const context = await project(t)
  const shims = join(context.home, 'custom/shims')
  await executable(join(context.home, 'custom/mise'), 'echo shim >> "$LOG"\necho v24.14.0')
  await mkdir(shims)
  await symlink(join(context.home, 'custom/mise'), join(shims, 'node'))
  const run = spawnSync(join(context.repo, 'scripts/with-tools.sh'), ['--check'], { encoding: 'utf8', env: { HOME: context.home, PATH: `${shims}:${context.bin}`, LOG: context.log } })
  assert.equal(run.status, 1)
  assert.match(run.stderr, /node 24\.14\.0 is declared, but PATH has none/)
  assert.equal(await context.calls(), '')
})

for (const [name, version, message] of [['absent', null, /no mise 2026\.11\.6 or newer was found/], ['too old', '2026.9.1', /mise 2026\.9\.1 is older than 2026\.11\.6/], ['missing the version', '2026.12.0', /does not have every declared version installed/]] as const) {
  test(`the command does not start when mise is ${name}`, async t => {
    const context = await project(t)
    await executable(join(context.bin, 'node'), tool('node', '22.0.0'))
    if (version) await fakeMise(join(context.home, '.local/bin/mise'), '/nowhere', version)
    const run = context.execute('scripts/with-tools.sh', 'node', 'run')
    assert.deepEqual([run.exit, run.stdout], [1, ''])
    assert.match(run.stderr, message)
    assert.match(run.stderr, /node 24\.14\.0 is declared, but PATH has 22\.0\.0/)
    assert.match(run.stderr, /run .*scripts\/setup\.sh/)
    assert.doesNotMatch(await context.calls(), /node run/)
  })
}

test('the wrapper refuses a version it cannot read exactly', async t => {
  const context = await project(t, plain, { 'mise.toml': '[tools]\nnode = "24"\n' })
  const run = context.execute('scripts/with-tools.sh', 'env')
  assert.equal(run.exit, 1)
  assert.match(run.stderr, /mise\.toml line 2 is not an exact tool version/)
})

test('setup lists every missing prerequisite and starts no install', async t => {
  const context = await project(t, { ...plain, prerequisites: ['docker', 'make'] })
  await executable(join(context.repo, 'bin/mise'), 'echo bootstrap >> "$LOG"')
  await rm(join(context.bin, 'gzip'))
  const run = context.execute('scripts/setup.sh')
  assert.equal(run.exit, 1)
  for (const name of ['docker', 'make', 'gzip', 'curl or wget']) assert.ok(run.stderr.includes(`  - ${name}\n`), run.stderr)
  assert.equal(await context.calls(), '')
})

test('setup installs the locked tools, then the locked libraries, then runs the quick check', async t => {
  const context = await project(t, { prerequisites: [], libraries: ['.', 'web app'], quickCheck: 'npm test && node done.mjs' }, { 'web app/pnpm-lock.yaml': 'lockfileVersion: 9\n' })
  await executable(join(context.bin, 'curl'), 'exit 0')
  const tools = join(context.directory, 'tools')
  for (const name of ['node', 'npm', 'pnpm']) await executable(join(context.directory, 'prepared', name), tool(name, '24.14.0'))
  await writeFiles(context.repo, { 'bin/mise': `#!/bin/sh\necho "bootstrap safe=$MISE_SAFE version=\${MISE_VERSION:-unset} $*" >> "$LOG"\n/bin/cp -r '${join(context.directory, 'prepared')}' '${tools}'\n` })
  await fakeMise(join(context.home, '.local/bin/mise'), tools)
  const run = context.execute('scripts/setup.sh')
  assert.equal(run.exit, 0, run.stderr)
  assert.match(run.stdout, /setup: tools\nnode 24\.14\.0\n[\s\S]*setup: quick check\nsetup: ready/)
  assert.deepEqual((await context.calls()).split('\n').filter(line => line && !line.startsWith('mise')), [
    'bootstrap safe=1 version=unset install --locked node',
    `npm ci --no-audit --no-fund in ${context.repo}`,
    `pnpm install --frozen-lockfile in ${join(context.repo, 'web app')}`,
    `npm test in ${context.repo}`,
    `node done.mjs in ${context.repo}`
  ])
})

test('a failed library install or quick check fails setup without claiming it is ready', async t => {
  for (const failing of ['ci', 'test']) {
    const context = await project(t, { ...plain, quickCheck: 'npm test' })
    await executable(join(context.bin, 'node'), tool('node', '24.14.0'))
    await executable(join(context.bin, 'npm'), `[ "$1" != ${failing} ]`)
    const run = context.execute('scripts/setup.sh')
    assert.notEqual(run.exit, 0)
    assert.doesNotMatch(run.stdout, /setup: ready/)
  }
})

for (const [name, setup, files, code] of [
  ['a library folder without a lock', { ...plain, libraries: ['.', 'web'] }, {}, 'library-lock-missing'],
  ['a library lock that setup would skip', plain, { 'web/uv.lock': '' }, 'library-not-installed'],
  ['declared libraries without a lock', { ...plain, libraries: [] }, { 'package.json': '{"scripts":{"test":"node --test"},"dependencies":{"a":"1.0.0"}}', 'package-lock.json': null }, 'library-lock-missing'],
  ['a quick check that calls mise', { ...plain, quickCheck: 'bin/mise run test' }, {}, 'native-requires-mise'],
  ['a quick check that runs setup again', { ...plain, quickCheck: 'bash scripts/setup.sh' }, {}, 'native-requires-mise'],
  ['a folder outside the project', { ...plain, libraries: ['../other'] }, {}, 'invalid-pattern']
] as [string, Setup, Record<string, string | null>, string][]) {
  test(`mise scaffold rejects ${name}`, async t => {
    const { result } = await project(t, setup, files)
    assert.equal(result.exit, 1, JSON.stringify(result))
    assert.deepEqual(result.problems.map((problem: { code: string }) => problem.code), [code])
    await assert.rejects(stat(join(result.inputs?.target?.root ?? '/nowhere', 'scripts')), { code: 'ENOENT' })
  })
}

test('the README section says when to run setup and never asks for it in every worktree', async t => {
  const { result } = await project(t, { ...plain, prerequisites: ['docker'] })
  const { readme } = result.data.setup
  for (const text of ['./scripts/setup.sh', './scripts/with-tools.sh --check', '`docker`', 'on a fresh clone, or when a host command fails because a tool or library is missing']) assert.ok(readme.includes(text), text)
  assert.doesNotMatch(readme, /worktree/)
})

test('mise scaffold rejects every spelling of a quick check that runs setup again', async t => {
  const packageWith = (all: string) => ({ 'package.json': JSON.stringify({ name: 'fixture', version: '1.0.0', scripts: { test: 'node --test', all } }) })
  const context = await project(t)
  const plan = join(context.directory, 'again.json')
  for (const [quickCheck, files] of [
    ['scripts/setup.sh'],
    ['./scripts/setup.sh --again'],
    ['bash -e scripts/setup.sh'],
    ['bash -eu -o pipefail scripts/setup.sh'],
    ['bash -euo pipefail scripts/setup.sh'],
    ['bash --norc -- scripts/setup.sh'],
    ['bash scripts/setup.sh -c later'],
    ['bash < scripts/setup.sh'],
    ['env FOO=1 bash scripts/setup.sh'],
    ['env -S "bash -e scripts/setup.sh"'],
    ['env -C scripts bash setup.sh'],
    ['FOO="a b" scripts/setup.sh'],
    ['timeout -k 5 60 nice -n 5 bash -x scripts/setup.sh'],
    ["bash -ec 'npm test && bash -e scripts/setup.sh'"],
    ['npm test; bash scripts/setup.sh'],
    ['npm test || (bash scripts/setup.sh)'],
    ['if true; then . scripts/setup.sh; fi'],
    ['source ./scripts/setup.sh'],
    ['echo "$(bash scripts/setup.sh)"'],
    ['"$PWD/scripts/setup.sh"'],
    ['cd scripts && ./setup.sh'],
    ['scripts/with-tools.sh bash -e scripts/setup.sh'],
    ['npm run all', packageWith('bash -e scripts/setup.sh')],
    ['bash bin/mise install']
  ] as [string, Record<string, string>?][]) {
    await writeFiles(context.repo, { 'package.json': declaredFiles['package.json'], ...files })
    await writeFile(plan, JSON.stringify({ schemaVersion: 1, tools: [{ name: 'node' }], tasks: [{ name: 'test', run: 'npm test' }], setup: { ...plain, quickCheck } }))
    const result = runSkill('foundation', ['mise', 'scaffold', '--workspace', context.repo, '--plan', plan])
    assert.deepEqual([result.exit, result.problems.map((problem: { code: string }) => problem.code)], [1, ['native-requires-mise']], quickCheck)
  }
})

test('mise scaffold accepts a quick check that only resembles the setup script', async t => {
  const context = await project(t)
  const plan = join(context.directory, 'similar.json')
  for (const quickCheck of [
    'my-scripts/setup.sh',
    'bash -e my-scripts/setup.sh',
    'web/scripts/setup.sh',
    'scripts/setup.sh.test',
    'bash scripts/check.sh scripts/setup.sh',
    'bash -c "npm test" scripts/setup.sh',
    'shellcheck scripts/setup.sh',
    'echo "bash scripts/setup.sh"',
    'cd web && scripts/setup.sh',
    'scripts/with-tools.sh npm test'
  ]) {
    await writeFile(plan, JSON.stringify({ schemaVersion: 1, tools: [{ name: 'node' }], tasks: [{ name: 'test', run: 'npm test' }], setup: { ...plain, quickCheck } }))
    const result = runSkill('foundation', ['mise', 'scaffold', '--workspace', context.repo, '--plan', plan])
    assert.deepEqual([result.exit, result.problems], [0, []], quickCheck)
  }
})
