import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { cp, mkdir, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { git, runWorkerScript } from './discovery-fixture.ts'
import { cloneSeed, sharedSeedSync } from './fixture-seed.ts'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const rootGateTestEntry = join(root, 'scripts/gate-test.ts')
const rootGateTestBytes = readFileSync(rootGateTestEntry, 'utf8')
const rootAffectedBytes = readFileSync(join(root, 'scripts/lib/affected.ts'), 'utf8')
const gateNpmBinDir = process.platform === 'win32' ? null : sharedSeedSync('gate-fake-npm', directory => {
  const realNpm = spawnSync('which', ['npm'], { encoding: 'utf8' }).stdout.trim()
  const version = spawnSync('npm', ['--version'], { encoding: 'utf8' }).stdout.trim()
  const bin = join(directory, 'bin')
  mkdirSync(bin, { recursive: true })
  const shim = join(bin, 'npm')
  const script = `#!/bin/sh
if [ "$1" = "--version" ]; then
  printf '%s\\n' ${JSON.stringify(version)}
  exit 0
fi
if [ "$1" = "run" ] && [ "$2" = "check" ] && [ -f record.mjs ] && grep -q '"check":"node record.mjs check"' package.json; then
  printf 'CHECK \\n'
  exit 0
fi
if [ "$1" = "test" ] && [ -f package.json ]; then
  shift
  if [ "$1" = "--" ]; then
    shift
  fi
  if grep -q '"test":"node scripts/test.ts"' package.json; then
    exec ${JSON.stringify(process.execPath)} scripts/test.ts "$@"
  fi
  if [ -f record.mjs ]; then
    printf 'TEST %s\\n' "$*"
    exit 0
  fi
fi
exec ${JSON.stringify(realNpm)} "$@"
`
  writeFileSync(shim, script, 'utf8')
  chmodSync(shim, 0o755)
})
const full = ['CHECK ', 'TEST ']
const registry: Record<string, string[]> = JSON.parse(await readFile(join(root, 'tests/tasks.json'), 'utf8'))
const seedInputs = ['scripts/gate-test.ts', 'scripts/lib', 'scripts/test.ts', 'scripts/test-reporter.ts', 'tests/tasks.json', 'tests/affected.json', 'runtime'].map(path => join(root, path))

async function put(repo: string, path: string, contents: string) {
  await mkdir(dirname(join(repo, path)), { recursive: true })
  await writeFile(join(repo, path), contents)
}

async function fixture(t: import('node:test').TestContext, { remote = true, realRunner = false } = {}) {
  const directory = await cloneSeed(t, seedInputs, { gateFixture: true, realRunner }, async seed => {
    const repo = join(seed, 'target')
    await mkdir(repo, { recursive: true })
    git(repo, 'init', '-q', '--template=')
    for (const path of ['scripts/gate-test.ts', 'scripts/lib/affected.ts', 'scripts/test.ts', 'tests/tasks.json', 'tests/affected.json', 'runtime']) {
      await mkdir(dirname(join(repo, path)), { recursive: true })
      await cp(join(root, path), join(repo, path), { recursive: true })
    }
    if (realRunner) {
      for (const path of ['scripts/lib', 'scripts/test-reporter.ts']) {
        await mkdir(dirname(join(repo, path)), { recursive: true })
        await cp(join(root, path), join(repo, path), { recursive: true })
      }
      await mkdir(join(repo, 'node_modules'), { recursive: true })
      await symlink(join(root, 'node_modules/acorn'), join(repo, 'node_modules/acorn'), 'dir')
    }
    await put(repo, '.gitignore', '.cache/\nnode_modules/\n')
    await put(repo, 'config.yaml', '{}\n')
    await put(repo, 'record.mjs', "console.log(process.argv[2].toUpperCase(), process.argv.slice(3).join(' '))\n")
    await put(repo, 'package.json', JSON.stringify({ type: 'module', scripts: {
      check: 'node record.mjs check', test: realRunner ? 'node scripts/test.ts' : 'node record.mjs test'
    } }))
    await put(repo, 'README.md', 'Usage\n')
    await put(repo, 'skills/architecture/SKILL.md', '# Architecture\n')
    await put(repo, 'runtime/scripts/commands/measure.ts', 'console.log(2 + 2)\n')
    await put(repo, 'runtime/scripts/commands/contract.ts', 'export const version = 1\n')
    await put(repo, 'runtime/scripts/commands/docs-check.ts', "import { version } from './contract.ts'\nconsole.log(version)\n")
    await mkdir(join(repo, 'tests/package-check'), { recursive: true })
    for (const path of new Set(Object.values(registry).flat())) {
      const name = path.split('/').at(-1)!.replace('.test.ts', '')
      const command = ({ measure: ['measure', '4'], 'docs-check': ['docs-check', '1'] } as Record<string, string[]>)[name]
      await put(repo, path, command ?
        `import test from 'node:test'\nimport assert from 'node:assert/strict'\nimport { execFileSync } from 'node:child_process'\ntest('${name} public result', () => assert.equal(execFileSync(process.execPath, ['runtime/scripts/commands/${command[0]}.ts'], { encoding: 'utf8' }).trim(), '${command[1]}'))\n` :
        `import test from 'node:test'\ntest('${name} fixture', () => console.log('SUITE ${name}'))\n`)
    }
    git(repo, 'add', '.')
    git(repo, '-c', 'user.name=Fixture Author', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'base')
    git(repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
  }, async (seed, directory) => {
    cpSync(join(seed, 'target'), join(directory, 'target'), { recursive: true, verbatimSymlinks: true })
  })
  const repo = join(directory, 'target')
  if (!remote) await rm(join(repo, '.git/refs/remotes/origin/main'), { force: true })
  return repo
}

function gate(repo: string, realNpm = false) {
  const { NODE_TEST_CONTEXT, ...inherited } = process.env
  const env: NodeJS.ProcessEnv = {
    ...inherited,
    BSTACK_TEST_CONCURRENCY: '1',
    ...(!realNpm && gateNpmBinDir ? { PATH: `${join(gateNpmBinDir, 'bin')}${delimiter}${inherited.PATH ?? ''}` } : {})
  }
  const canReuseWorker = !realNpm && !env.NODE_OPTIONS && (() => {
    try {
      return readFileSync(join(repo, 'scripts/gate-test.ts'), 'utf8') === rootGateTestBytes &&
        readFileSync(join(repo, 'scripts/lib/affected.ts'), 'utf8') === rootAffectedBytes
    } catch {
      return false
    }
  })()
  if (canReuseWorker) {
    return runWorkerScript(rootGateTestEntry, [], tmpdir(), env, undefined, [repo])
  }
  return spawnSync(process.execPath, [join(repo, 'scripts/gate-test.ts')], { cwd: tmpdir(), encoding: 'utf8', env, maxBuffer: 8 * 1024 * 1024 })
}

function records(result: ReturnType<typeof gate> | import("child_process").SpawnSyncReturns<string>) {
  assert.equal(result.status, 0, result.stdout + result.stderr)
  return result.stdout.split('\n').filter(line => /^(CHECK|TEST)/.test(line))
}

for (const [path, reason] of [
  ['scripts/test.ts', 'shared infrastructure'], ['scripts/gate-test.ts', 'shared infrastructure'],
  ['tests/affected.json', 'shared infrastructure'], ['tests/tasks.json', 'shared infrastructure'],
  ['scripts/generate-skills.ts', 'shared infrastructure'], ['scripts/lib/evaluation.ts', 'shared infrastructure'],
  ['scripts/generate-checker.ts', 'shared infrastructure'], ['scripts/lib/release-evidence.ts', 'shared infrastructure'],
  ['tests/eval/scenarios/new.json', 'shared infrastructure'], ['tests/scripts/discovery-fixture.ts', 'shared infrastructure'],
  ['runtime/scripts/lib/result.ts', 'shared infrastructure'], ['runtime/skills.json', 'shared infrastructure'],
  ['runtime/schemas/findings.schema.json', 'shared infrastructure'],
  ['docs/evaluation.md', 'shared infrastructure'],
  ['tests/fixtures/example/new.mjs', 'shared infrastructure'], ['package.json', 'shared infrastructure'],
  ['package-lock.json', 'shared infrastructure'],
  ['install/package-lock.json', 'shared infrastructure'],
  ['unknown.txt', 'unmapped path'], ['skills/architecture/scripts/architecture.mjs', 'unmatched generated artifact'],
  ['skills/architecture/schemas/measure-exclusions.json', 'unmatched generated artifact']
] satisfies [unknown, unknown][]) {
  test(`${path} falls back to the full offline gate`, async t => {
    const repo = await fixture(t)
    const original = await readFile(join(repo, path), 'utf8').catch(() => '')
    await put(repo, path, original + '\n')
    const result = gate(repo)
    assert.deepEqual(records(result), full)
    assert.match(result.stdout, new RegExp(reason))
  })
}

test('an empty diff runs the full gate', async t => {
  const result = gate(await fixture(t), true)
  assert.deepEqual(records(result), full)
  assert.match(result.stdout, /empty diff/)
})

test('an unresolved base runs the full gate', async t => {
  const result = gate(await fixture(t, { remote: false }))
  assert.deepEqual(records(result), full)
  assert.match(result.stdout, /Base: unresolved/)
})

for (const state of ['missing base', 'empty', 'committed', 'staged', 'unstaged', 'untracked', 'renamed', 'deleted', 'staged then restored']) {
  test(`the real runner executes every suite for a ${state} full fallback`, async t => {
    const repo = await fixture(t, { remote: state !== 'missing base', realRunner: true })
    const path = 'config.yaml'
    if (state === 'deleted') await rm(join(repo, path))
    else if (state === 'renamed') await rename(join(repo, path), join(repo, 'unknown.yaml'))
    else if (!['missing base', 'empty'].includes(state)) await put(repo, state === 'untracked' ? 'unknown.yaml' : path, '{}\n\n')
    if (['committed', 'staged', 'renamed', 'staged then restored'].includes(state)) git(repo, 'add', '.')
    if (state === 'staged then restored') await put(repo, path, '{}\n')
    if (state === 'committed') git(repo, '-c', 'user.name=Fixture Author', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'change')
    const result = gate(repo)
    assert.equal(result.status, 0, result.stdout + result.stderr)
    assert.match(result.stdout, /Gate: full suite /)
    const suites = [...new Set(Object.values(registry).flat())].sort()
    assert.ok(result.stdout.includes(`Selected ${suites.length} suite(s): ${suites.join(', ')}\n`), result.stdout)
    assert.match(result.stdout, /# fail 0\n/)
    if (state === 'missing base') assert.match(result.stderr, /Evidence capture unavailable: .*origin\/main/)
    else {
      const evidence = JSON.parse(await readFile(join(repo, '.cache/full-suite.json'), 'utf8'))
      assert.deepEqual(evidence.suites, suites)
      assert.equal(evidence.command.exitCode, 0)
    }
  })
}

test('evaluation-contract prose runs the full evaluation harness through the real runner', async t => {
  const repo = await fixture(t, { realRunner: true })
  await put(repo, 'docs/evaluation.md', '# Changed evaluation contract\n')
  const result = gate(repo)
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.match(result.stdout, /Gate: full suite /)
  assert.match(result.stdout, /SUITE eval\n/)
  assert.match(result.stdout, /SUITE eval-impact\n/)
  assert.match(result.stdout, /SUITE eval-judge\n/)
})

test('a full fallback without a base propagates a failing suite', async t => {
  const repo = await fixture(t, { remote: false, realRunner: true })
  await put(repo, 'runtime/scripts/commands/measure.ts', 'console.log(5)\n')
  const result = gate(repo)
  assert.equal(result.status, 1, result.stdout + result.stderr)
  assert.match(result.stdout, /Gate: full suite /)
  assert.match(result.stdout, /not ok .*measure public result/)
})

for (const state of ['committed', 'staged', 'unstaged', 'untracked', 'renamed', 'deleted', 'staged then restored']) {
  test(`${state} paths participate in selection`, async t => {
    const repo = await fixture(t)
    const path = 'skills/architecture/SKILL.md'
    if (state === 'deleted') await rm(join(repo, path))
    else if (state === 'renamed') {
      await mkdir(join(repo, 'skills/architecture/references'), { recursive: true })
      await rename(join(repo, path), join(repo, 'skills/architecture/references/renamed.md'))
    }
    else await put(repo, state === 'untracked' ? 'skills/architecture/references/new.md' : path, '# Changed\n')
    if (['committed', 'staged', 'renamed', 'staged then restored'].includes(state)) git(repo, 'add', '.')
    if (state === 'staged then restored') await put(repo, path, '# Architecture\n')
    if (state === 'committed') git(repo, '-c', 'user.name=Fixture Author', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'change')
    const result = gate(repo)
    assert.deepEqual(records(result), ['CHECK ', 'TEST --task T3.1 --task architecture'])
    assert.match(result.stdout, /Base: [a-f0-9]{40}/)
    assert.match(result.stdout, /Paths: .*skills\/architecture\//)
    if (state === 'renamed') {
      assert.match(result.stdout, /Paths: .*references\/renamed.md/)
      assert.match(result.stdout, /Paths: .*SKILL.md/)
    }
  })
}

test('a generated bundle follows its authored command and does not add unrelated installer tests', async t => {
  const repo = await fixture(t)
  await put(repo, 'runtime/scripts/commands/measure.ts', 'console.log(4)\n')
  await put(repo, 'skills/architecture/scripts/architecture.mjs', '// generated consequence\n')
  assert.deepEqual(records(gate(repo)), ['CHECK ', 'TEST --task T2.4 --task T3.1 --task architecture'])
})

test('a generated reference follows its authored shared reference', async t => {
  const repo = await fixture(t)
  await put(repo, 'runtime/references/mechanics.md', '# Mechanics\n')
  await put(repo, 'skills/how/references/mechanics.md', '# Mechanics\n')
  assert.deepEqual(records(gate(repo)), ['CHECK ', 'TEST --task T2.14 --task T3.1'])
})

for (const [command, bundles, suite] of [
  ['inspect', ['repo-audit'], 'existing-repo'],
  ['inventory', ['repo-audit', 'agents-md'], 'existing-repo'],
  ['findings', ['verification'], 'existing-repo'],
  ['apply', ['verification'], 'existing-repo'],
  ['run-checks', ['verification'], 'existing-repo'],
  ['kit-scaffold', ['verification'], 'verification-create'],
  ['kit-check', ['verification', 'prototype', 'hill-climb'], 'verification-create'],
  ['kit-prove', ['verification', 'prototype', 'hill-climb'], 'verification-create'],
  ['baseline', ['verification', 'architecture'], 'maintained-checks'],
  ['contract-test', ['repo-audit'], 'apply']
] satisfies [unknown, unknown, unknown][]) {
  test(`${command} and its regenerated bundles run the ${suite} journey`, async t => {
    const repo = await fixture(t, { realRunner: true })
    const path = `runtime/scripts/commands/${command}.ts`
    await put(repo, path, await readFile(join(repo, path), 'utf8') + '\n')
    for (const skill of bundles) await put(repo, `skills/${skill}/scripts/${skill}.mjs`, '// generated consequence\n')
    const result = gate(repo)
    assert.equal(result.status, 0, result.stdout + result.stderr)
    assert.match(result.stdout, /Gate: affected tasks /)
    assert.ok(result.stdout.includes(`SUITE ${suite}\n`), result.stdout)
  })
}

test('an owned schema selects its protocol users', async t => {
  const repo = await fixture(t)
  await put(repo, 'runtime/schemas/measure-exclusions.json', '{}\n')
  await put(repo, 'skills/architecture/schemas/measure-exclusions.json', '{}\n')
  assert.deepEqual(records(gate(repo)), ['CHECK ', 'TEST --task T2.4 --task T3.1 --task architecture'])
})

test('installer task aliases form one runner invocation', async t => {
  const repo = await fixture(t)
  await put(repo, 'install/install.mjs', '// change\n')
  const result = gate(repo)
  assert.deepEqual(records(result), ['CHECK ', 'TEST --task C25a --task C25b --task C25c --task T0.4 --task T0.5 --task T1.2 --task T3.1'])
})

test('a missing registered task forces full validation', async t => {
  const repo = await fixture(t)
  const tasks = { ...registry }
  delete tasks.architecture
  await put(repo, 'tests/tasks.json', JSON.stringify(tasks))
  const result = gate(repo)
  assert.deepEqual(records(result), full)
  assert.match(result.stdout, /incomplete task map: architecture/)
})

test('a missing dependency declaration forces full validation', async t => {
  const repo = await fixture(t)
  await put(repo, 'runtime/scripts/commands/measure.ts', "import './overlap.ts'\n")
  const result = gate(repo)
  assert.deepEqual(records(result), full)
  assert.match(result.stdout, /undeclared dependency: overlap -> measure/)
})

test('an unregistered discovered suite forces full validation', async t => {
  const repo = await fixture(t)
  await put(repo, 'tests/scripts/new.test.ts', '// new suite\n')
  const result = gate(repo)
  assert.deepEqual(records(result), full)
  assert.match(result.stdout, /unregistered suite/)
})

test('selected module proof has a clean control and propagates an independently seeded failure', async t => {
  const repo = await fixture(t, { realRunner: true })
  await put(repo, 'runtime/scripts/commands/measure.ts', 'console.log(4)\n')
  const clean = gate(repo)
  assert.equal(clean.status, 0, clean.stdout + clean.stderr)
  assert.match(clean.stdout, /measure public result/)
  assert.match(clean.stdout, /# tests 5\n/)
  await put(repo, 'runtime/scripts/commands/measure.ts', 'console.log(5)\n')
  const broken = gate(repo)
  assert.equal(broken.status, 1, broken.stdout + broken.stderr)
  assert.match(broken.stdout, /not ok .*measure public result/)
})

test('a changed protocol selects the dependent public-command test and propagates its failure', async t => {
  const repo = await fixture(t, { realRunner: true })
  await put(repo, 'runtime/scripts/commands/contract.ts', 'export const version = 1 // compatible\n')
  const clean = gate(repo)
  assert.equal(clean.status, 0, clean.stdout + clean.stderr)
  assert.match(clean.stdout, /docs-check public result/)
  await put(repo, 'runtime/scripts/commands/contract.ts', 'export const version = 2\n')
  const broken = gate(repo)
  assert.equal(broken.status, 1, broken.stdout + broken.stderr)
  assert.match(broken.stdout, /Modules: .*docs-check/)
  assert.match(broken.stdout, /not ok .*docs-check public result/)
})

test('a failed package check prevents test execution', async t => {
  const repo = await fixture(t)
  await put(repo, 'package.json', JSON.stringify({ type: 'module', scripts: {
    check: 'node -e "process.exit(7)"', test: 'node record.mjs test'
  } }))
  const result = gate(repo)
  assert.equal(result.status, 7)
  assert.doesNotMatch(result.stdout, /^TEST/m)
})

test('a dependency map naming an unmapped dependent forces full validation', async t => {
  const repo = await fixture(t)
  const map = JSON.parse(await readFile(join(repo, 'tests/affected.json'), 'utf8'))
  map.commands.measure.dependents.push('missing-command')
  await put(repo, 'tests/affected.json', JSON.stringify(map))
  const result = gate(repo)
  assert.deepEqual(records(result), full)
  assert.match(result.stdout, /incomplete dependency map: measure/)
})

test('an always task without declared reads forces full validation', async t => {
  const repo = await fixture(t)
  const map = JSON.parse(await readFile(join(repo, 'tests/affected.json'), 'utf8'))
  delete map.reads['T3.1']
  await put(repo, 'tests/affected.json', JSON.stringify(map))
  const result = gate(repo)
  assert.deepEqual(records(result), full)
  assert.match(result.stdout, /undeclared always inputs: T3.1/)
})

test('a command file missing from the dependency map forces full validation', async t => {
  const repo = await fixture(t)
  await put(repo, 'runtime/scripts/commands/unlisted.ts', 'console.log(1)\n')
  const result = gate(repo)
  assert.deepEqual(records(result), full)
  assert.match(result.stdout, /unmapped command: unlisted/)
})

test('a changed suite selects only the tasks that register it', async t => {
  const repo = await fixture(t)
  await put(repo, 'tests/scripts/history.test.ts', "import test from 'node:test'\ntest('history fixture', () => {})\n")
  assert.deepEqual(records(gate(repo)), ['CHECK ', 'TEST --task T3.1 --task history'])
})

function runner(repo: string, ...args: readonly string[]) {
  return runnerWithConcurrency(repo, '1', ...args)
}

function runnerWithConcurrency(repo: string, concurrency: string, ...args: readonly string[]) {
  const { NODE_TEST_CONTEXT, ...inherited } = process.env
  return spawnSync(process.execPath, ['scripts/test.ts', ...args], { cwd: repo, encoding: 'utf8', env: { ...inherited, BSTACK_TEST_CONCURRENCY: concurrency }, maxBuffer: 8 * 1024 * 1024 })
}

const cachedTasks = ['--task', 'T2.4', '--task', 'history']

test('a task run skips unchanged passing suites and reruns suites whose inputs changed', async t => {
  const repo = await fixture(t, { realRunner: true })
  const first = runner(repo, ...cachedTasks)
  assert.equal(first.status, 0, first.stdout + first.stderr)
  assert.match(first.stdout, /measure public result/)
  assert.match(first.stdout, /SUITE history\n/)
  const repeat = runner(repo, ...cachedTasks)
  assert.equal(repeat.status, 0, repeat.stdout + repeat.stderr)
  assert.match(repeat.stdout, /Cached 3 passing suite\(s\) with unchanged inputs: tests\/scripts\/history.test.ts, tests\/scripts\/measure.test.ts, tests\/scripts\/overlap.test.ts\n/)
  assert.doesNotMatch(repeat.stdout, /measure public result|SUITE/)
  await put(repo, 'runtime/scripts/commands/measure.ts', 'console.log(5)\n')
  const changed = runner(repo, ...cachedTasks)
  assert.equal(changed.status, 1, changed.stdout + changed.stderr)
  assert.match(changed.stdout, /Cached 1 passing suite\(s\) with unchanged inputs: tests\/scripts\/history.test.ts\n/)
  assert.match(changed.stdout, /not ok .*measure public result/)
  assert.match(changed.stdout, /SUITE overlap\n/)
  const retried = runner(repo, ...cachedTasks)
  assert.equal(retried.status, 1, retried.stdout + retried.stderr)
  assert.match(retried.stdout, /not ok .*measure public result/)
})

for (const [entry, contents] of [['corrupt', '{ not json'], ['stale', null], ['malformed', '["tests/scripts/history.test.ts"]']] satisfies [string, string | null][]) {
  test(`a ${entry} cache entry falls back to running the suite`, async t => {
    const repo = await fixture(t, { realRunner: true })
    assert.equal(runner(repo, '--task', 'history').status, 0)
    const path = join(repo, '.cache/suite-passes.json')
    const passes = JSON.parse(await readFile(path, 'utf8'))
    await writeFile(path, contents ?? JSON.stringify({ ...passes, 'tests/scripts/history.test.ts': 'stale' }))
    const result = runner(repo, '--task', 'history')
    assert.equal(result.status, 0, result.stdout + result.stderr)
    assert.doesNotMatch(result.stdout, /Cached/)
    assert.match(result.stdout, /SUITE history\n/)
    assert.match(runner(repo, '--task', 'history').stdout, /Cached 1 passing suite\(s\)/)
  })
}

for (const concurrency of ['1', '2']) {
  for (const [kind, contents, message] of [
    ['empty', 'export {}\n', /^Test file ran no tests: tests\/scripts\/history\.test\.ts$/m],
    ['unexpectedly skipped', "import test from 'node:test'\ntest('history runs', () => {})\ntest.skip('history fixture', () => {})\n",
      /^Unexpected skip in tests\/scripts\/history\.test\.ts: history fixture$/m]
  ] satisfies [string, string, RegExp][]) {
    test(`an ${kind} suite is never a cached pass with ${concurrency} worker(s)`, async t => {
      const repo = await fixture(t, { realRunner: true })
      await put(repo, 'tests/scripts/history.test.ts', contents)
      for (const args of [cachedTasks, [], cachedTasks]) {
        const result = runnerWithConcurrency(repo, concurrency, ...args)
        assert.equal(result.status, 1, result.stdout + result.stderr)
        assert.match(result.stderr, message)
        assert.doesNotMatch(result.stdout, /Cached/)
      }
      const evidence = JSON.parse(await readFile(join(repo, '.cache/full-suite.json'), 'utf8'))
      assert.equal(evidence.command.exitCode, 1)
    })
  }
}

test('removing a test from a suite that still runs others passes', async t => {
  const repo = await fixture(t, { realRunner: true })
  const kept = "import test from 'node:test'\ntest('kept', () => {})\n"
  await put(repo, 'tests/scripts/history.test.ts', `${kept}test('removed', () => {})\n`)
  const both = runner(repo, '--task', 'history')
  assert.equal(both.status, 0, both.stdout + both.stderr)
  assert.match(both.stdout, /# tests 2\n/)
  await put(repo, 'tests/scripts/history.test.ts', kept)
  const fewer = runner(repo, '--task', 'history')
  assert.equal(fewer.status, 0, fewer.stdout + fewer.stderr)
  assert.match(fewer.stdout, /# tests 1\n/)
  assert.match(runner(repo, '--task', 'history').stdout, /Cached 1 passing suite\(s\)/)
})

test('a full run ignores cached passes and runs every suite', async t => {
  const repo = await fixture(t, { realRunner: true })
  assert.equal(runner(repo, '--task', 'history').status, 0)
  const result = runner(repo)
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.doesNotMatch(result.stdout, /Cached/)
  const suites = [...new Set(Object.values(registry).flat())].sort()
  assert.ok(result.stdout.includes(`Selected ${suites.length} suite(s): ${suites.join(', ')}\n`), result.stdout)
  assert.match(result.stdout, /SUITE history\n/)
  assert.deepEqual(JSON.parse(await readFile(join(repo, '.cache/full-suite.json'), 'utf8')).suites, suites)
})

test('a cached always-run suite reruns when a skill it reads changes', async t => {
  const repo = await fixture(t, { realRunner: true })
  await put(repo, 'skills/glossary/agents/openai.yaml', 'policy:\n  allow_implicit_invocation: true\n')
  await put(repo, 'tests/scripts/skill-skeleton.test.ts', "import test from 'node:test'\nimport assert from 'node:assert/strict'\nimport { readFileSync } from 'node:fs'\ntest('skeleton policy', () => assert.match(readFileSync('skills/glossary/agents/openai.yaml', 'utf8'), /allow_implicit_invocation: true/))\n")
  const first = runner(repo, '--task', 'T3.1')
  assert.equal(first.status, 0, first.stdout + first.stderr)
  await put(repo, 'skills/glossary/agents/openai.yaml', 'policy:\n  allow_implicit_invocation: false\n')
  const changed = runner(repo, '--task', 'T3.1')
  assert.equal(changed.status, 1, changed.stdout + changed.stderr)
  assert.match(changed.stdout, /not ok .*skeleton policy/)
})

test('a cached always-run suite stays cached when an unrelated command changes', async t => {
  const repo = await fixture(t, { realRunner: true })
  assert.equal(runner(repo, '--task', 'T3.1', '--task', 'history').status, 0)
  await put(repo, 'runtime/scripts/commands/history.ts', 'console.log(3)\n')
  const result = runner(repo, '--task', 'T3.1', '--task', 'history')
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.match(result.stdout, /Cached 2 passing suite\(s\) with unchanged inputs: tests\/scripts\/package-check.test.ts, tests\/scripts\/skill-skeleton.test.ts\n/)
  assert.match(result.stdout, /Selected 1 suite\(s\): tests\/scripts\/history.test.ts\n/)
})

test('scripts/check.ts fails early on an unregistered suite and runs checks once registered or removed', async t => {
  const repo = await fixture(t)
  await cp(join(root, 'scripts/check.ts'), join(repo, 'scripts/check.ts'))
  const stubChecks = [
    ['tsc', 'node_modules/typescript/bin/tsc'],
    ['generate-skills', 'scripts/generate-skills.ts'],
    ['generate-readme', 'scripts/generate-readme.ts'],
    ['generate-contract', 'scripts/generate-contract.ts'],
    ['check-package', 'scripts/check-package.mjs'],
    ['generate-checker', 'scripts/generate-checker.ts'],
    ['eval-routing', 'scripts/eval-routing.ts'],
    ['oxlint', 'node_modules/oxlint/bin/oxlint'],
    ['check-comments', 'scripts/check-comments.mjs'],
    ['test-budget', 'scripts/check-test-budget.ts']
  ] as const
  for (const [name, scriptPath] of stubChecks) await put(repo, scriptPath, `console.log('RAN ${name}')\n`)

  const runCheckScript = () => spawnSync(process.execPath, [join(repo, 'scripts/check.ts')], { cwd: repo, encoding: 'utf8' })
  const unregisteredPath = 'tests/scripts/unregistered.test.ts'
  await put(repo, unregisteredPath, "import test from 'node:test'\ntest('unregistered', () => {})\n")

  const failed = runCheckScript()
  assert.equal(failed.status, 1, failed.stdout + failed.stderr)
  assert.equal(failed.stderr, `unregistered suite: ${unregisteredPath}\n`)
  assert.equal(failed.stdout, '')

  const registeredTasks = { ...registry, 'gate-test': [...registry['gate-test'], unregisteredPath] }
  await put(repo, 'tests/tasks.json', JSON.stringify(registeredTasks))
  const registered = runCheckScript()
  assert.equal(registered.status, 0, registered.stdout + registered.stderr)
  assert.equal(registered.stderr, '')
  for (const [name] of stubChecks) assert.match(registered.stdout, new RegExp(`^RAN ${name}$`, 'm'))

  await rm(join(repo, unregisteredPath))
  await put(repo, 'tests/tasks.json', JSON.stringify(registry))
  const removed = runCheckScript()
  assert.equal(removed.status, 0, removed.stdout + removed.stderr)
  assert.equal(removed.stderr, '')
  for (const [name] of stubChecks) assert.match(removed.stdout, new RegExp(`^RAN ${name}$`, 'm'))
})
