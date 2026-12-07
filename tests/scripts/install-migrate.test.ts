import test from 'node:test'
import assert from 'node:assert/strict'
import { cpSync } from 'node:fs'
import { access, cp, lstat, mkdir, readFile, readdir, readlink, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { cloneSeed } from './fixture-seed.ts'
import { root, command, fixture, fixtureContext, prepareFixture, relocateOwnership, inventory, interrupt } from './install-fixture.ts'

const legacyRelease = 'e10158ba867ec0a6199296393fc3174b304d1f09'
const hosts = ['agents', 'claude']
const skills = ['repo-audit', 'verification']
const migrateSeedInputs = ['install', 'runtime', 'skills/repo-audit', 'skills/verification', 'scripts/check-package.mjs', 'skills/vision/package.json'].map(path => join(root, path))
const recordName = (skill: string) => skill === 'repo-audit' ? '.bstack-install.json' : `.bstack-install-${skill}.json`

async function snapshot(directory: string): Promise<Record<string, string>> {
  const entries: Record<string, string> = {}
  for (const name of (await readdir(directory)).sort()) {
    const path = join(directory, name)
    const info = await lstat(path)
    if (info.isSymbolicLink()) entries[name] = `link:${await readlink(path)}`
    else if (info.isDirectory()) for (const [child, value] of Object.entries(await snapshot(path))) entries[`${name}/${child}`] = value
    else entries[name] = (await readFile(path)).toString('base64')
  }
  return entries
}

async function legacyCopies(t: import('node:test').TestContext) {
  const directory = await cloneSeed(t, migrateSeedInputs, 'install-migrate-legacy-copies', async seed => {
    await prepareFixture(seed, false)
    const f = fixtureContext(seed)
    await cp(join(root, 'skills/verification'), join(f.checkout, 'skills/verification'), { recursive: true })
    f.git('add', '.')
    f.git('commit', '-m', 'add verification')
    for (const name of ['install', 'lifecycle', 'links']) {
      const path = `install/${name}.mjs`
      f.git('update-index', '--assume-unchanged', path)
      const shown = command('git', ['show', `${legacyRelease}:${path}`], root, f.env)
      assert.equal(shown.status, 0, shown.stderr)
      await writeFile(join(f.checkout, path), shown.stdout.replaceAll(/(\.\.\/runtime\/scripts\/lib\/[a-z-]+)\.mjs/g, '$1.ts'))
    }
    const seeded = f.run('--scope', 'user', '--host', 'all')
    assert.equal(seeded.status, 0, seeded.stdout + seeded.stderr)
    for (const name of ['install', 'lifecycle', 'links']) await cp(join(root, `install/${name}.mjs`), join(f.checkout, `install/${name}.mjs`))
    const other = join(seed, 'other-repo/skills/notes')
    await mkdir(other, { recursive: true })
    await writeFile(join(other, 'SKILL.md'), '# Notes from another repository\n')
    await mkdir(join(f.home, '.agents/skills/kun'))
    await writeFile(join(f.home, '.agents/skills/kun/SKILL.md'), '# Kun\n')
    await symlink('../../.agents/skills/kun', join(f.home, '.claude/skills/kun'))
  }, async (seed, directory) => {
    cpSync(seed, directory, { recursive: true, verbatimSymlinks: true })
    for (const host of hosts) {
      const parent = join(directory, 'home', `.${host}/skills`)
      await relocateOwnership(seed, directory, join(parent, recordName('repo-audit')), true)
      await relocateOwnership(seed, directory, join(parent, recordName('verification')), false)
      await symlink(join(directory, 'other-repo/skills/notes'), join(parent, 'notes'), 'dir')
    }
  })
  const f = fixtureContext(directory)
  for (const host of hosts) {
    const parent = join(f.home, `.${host}/skills`)
    const pinned = JSON.parse(await readFile(join(parent, recordName('repo-audit')), 'utf8'))
    const unpinned = JSON.parse(await readFile(join(parent, recordName('verification')), 'utf8'))
    for (const saved of [pinned, unpinned]) {
      assert.equal(saved.mode, 'copy')
      assert.equal(Object.hasOwn(saved, 'source'), false)
    }
    assert.equal(typeof pinned.runtime.identity.ino, 'string')
    assert.equal(unpinned.runtime, null)
  }
  const foreign = async () => ({ other: await inventory(join(f.directory, 'other-repo')), kun: await inventory(join(f.home, '.agents/skills/kun')),
    links: await Promise.all([...hosts.map(host => readlink(join(f.home, `.${host}/skills/notes`))), readlink(join(f.home, '.claude/skills/kun'))]) })
  return { ...f, args: ['--scope', 'user', '--host', 'all', '--link'], foreign, before: await foreign() }
}

const pattern = (text: string) => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
const destination = (home: string, host: string, skill: string) => join(home, `.${host}/skills/${skill}`)

async function assertLinked(f: Awaited<ReturnType<typeof legacyCopies>>) {
  for (const host of hosts) {
    for (const skill of skills) {
      assert.equal(await readlink(destination(f.home, host, skill)), join(f.checkout, 'skills', skill))
      const saved = JSON.parse(await readFile(join(f.home, `.${host}/skills`, recordName(skill)), 'utf8'))
      assert.equal(saved.mode, 'link')
      assert.equal(saved.source, join(f.checkout, 'skills', skill))
    }
  }
  assert.deepEqual(await f.foreign(), f.before)
  const repeated = f.run(...f.args)
  assert.equal(repeated.status, 0, repeated.stdout)
  assert.deepEqual(repeated.value.data.changes, [])
  assert.deepEqual(repeated.value.data.destinations.map((entry: { action: string }) => entry.action), ['no-op', 'no-op', 'no-op', 'no-op'])
}

test('linking over legacy copy installs previews and applies a migration for every owned copy and leaves foreign skills alone', async t => {
  const f = await legacyCopies(t)
  const copies = Object.fromEntries(await Promise.all(hosts.flatMap(host => skills.map(async skill =>
    [`${host}/${skill}`, await inventory(destination(f.home, host, skill))]))))
  const homeBefore = await snapshot(f.home)
  const preview = f.run(...f.args, '--dry-run')
  assert.equal(preview.status, 0, preview.stdout)
  assert.deepEqual(preview.value.data.changes.filter((change: { action: string }) => change.action === 'migrate-copy').map((change: { path: string }) => change.path).sort(),
    hosts.flatMap(host => skills.map(skill => destination(f.home, host, skill))).sort())
  assert.deepEqual(await snapshot(f.home), homeBefore)
  const migrated = f.run(...f.args)
  assert.equal(migrated.status, 0, migrated.stdout)
  for (const installation of migrated.value.data.installations) {
    const [host, skill] = installation.destination.split('/.').at(-1).split('/skills/')
    assert.deepEqual(await inventory(join(installation.backup, skill)), copies[`${host}/${skill}`])
  }
  await assertLinked(f)
})

test('linking refuses an unknown folder and an edited legacy copy until their exact replacement decisions are given', async t => {
  const f = await legacyCopies(t)
  const unknown = destination(f.home, 'claude', 'repo-audit')
  const edited = destination(f.home, 'agents', 'verification')
  await rm(join(f.home, '.claude/skills', recordName('repo-audit')))
  await writeFile(join(edited, 'SKILL.md'), '# Edited outside the installer\n')
  const homeBefore = await snapshot(f.home)
  const preview = f.run(...f.args, '--dry-run')
  assert.equal(preview.status, 2, preview.stdout)
  assert.deepEqual(preview.value.problems.map((problem: { path: string }) => problem.path).sort(), [unknown, edited].sort())
  const decisions = preview.value.problems.map((problem: { message: string, fix: string, path: string }) => {
    assert.match(problem.message, new RegExp(pattern(problem.path)))
    const decision = /--replace '([^']+)' /.exec(problem.fix)?.[1] ?? ''
    assert.match(decision, new RegExp(`^(claude|agents):${pattern(problem.path)}:[0-9a-f]{64}$`))
    return decision
  })
  assert.deepEqual(preview.value.data.changes.filter((change: { action: string }) => change.action === 'migrate-copy').map((change: { path: string }) => change.path).sort(),
    [destination(f.home, 'agents', 'repo-audit'), destination(f.home, 'claude', 'verification')].sort())
  assert.equal(preview.value.data.changes.some((change: { path: string }) => [unknown, edited].includes(change.path)), false)
  const refused = f.run(...f.args)
  assert.equal(refused.status, 2, refused.stdout)
  assert.deepEqual(await snapshot(f.home), homeBefore)
  const plain = command(process.execPath, [join(f.checkout, 'install/install.mjs'), ...f.args, '--dry-run'], f.project, f.env)
  assert.match(plain.stdout, new RegExp(`unowned-collision: .*${pattern(edited)}.* Fix: .*--replace '${pattern(decisions.find((decision: string) => decision.includes(edited)) ?? '')}'`))
  const decided = f.run(...f.args, ...decisions.flatMap((decision: string) => ['--replace', decision]))
  assert.equal(decided.status, 0, decided.stdout)
  const backup = decided.value.data.installations.find((installation: { destination: string }) => installation.destination === edited).backup
  assert.equal(await readFile(join(backup, 'verification/SKILL.md'), 'utf8'), '# Edited outside the installer\n')
  await assertLinked(f)
})

test('linking refuses a foreign link at a skill destination and names the path to move', async t => {
  const f = await legacyCopies(t)
  const foreign = destination(f.home, 'agents', 'repo-audit')
  await rm(foreign, { recursive: true })
  await symlink(join(f.directory, 'other-repo/skills/notes'), foreign, 'dir')
  const result = f.run(...f.args, '--dry-run')
  assert.equal(result.status, 2, result.stdout)
  assert.equal(result.value.problems.length, 1)
  assert.match(result.value.problems[0].message, new RegExp(`link .*${pattern(foreign)}`))
  assert.match(result.value.problems[0].fix, new RegExp(`^Move ${pattern(foreign)} aside`))
  assert.equal(await readlink(foreign), join(f.directory, 'other-repo/skills/notes'))
})

for (const boundary of ['link-prepared', 'migrate-exchange', 'migrate-aside']) {
  test(`an interrupted legacy migration after ${boundary} leaves the copy or the link in place and resumes`, async t => {
    const f = await legacyCopies(t)
    const args = ['--scope', 'user', '--host', 'agents', '--skill', 'repo-audit', '--link']
    const copy = await inventory(destination(f.home, 'agents', 'repo-audit'))
    await interrupt(f, boundary)
    assert.equal(f.run(...args).status, 86)
    delete f.env.NODE_OPTIONS
    const parent = join(f.home, '.agents/skills')
    if (boundary === 'link-prepared') assert.deepEqual(await inventory(destination(f.home, 'agents', 'repo-audit')), copy)
    else assert.equal(await readlink(destination(f.home, 'agents', 'repo-audit')), f.source)
    if (boundary === 'migrate-exchange') {
      const journal = JSON.parse(await readFile(join(parent, '.bstack-install-journal.json'), 'utf8'))
      assert.deepEqual(await inventory(journal.linkStage), copy)
    }
    const resumed = f.run(...args)
    assert.equal(resumed.status, 0, resumed.stdout)
    assert.equal(await readlink(destination(f.home, 'agents', 'repo-audit')), f.source)
    const backups = (await readdir(parent)).filter(name => name.startsWith('.bstack-backup-'))
    assert.equal(backups.length, 1)
    assert.deepEqual(await inventory(join(parent, backups[0], 'repo-audit')), copy)
    const repeated = f.run(...args)
    assert.equal(repeated.status, 0, repeated.stdout)
    assert.deepEqual(repeated.value.data.changes, [])
  })
}

test('a second installer run in the same scope is refused while a migration is in progress', async t => {
  const f = await legacyCopies(t)
  const copies = Object.fromEntries(await Promise.all(hosts.flatMap(host => skills.map(async skill =>
    [`${host}/${skill}`, await inventory(destination(f.home, host, skill))]))))
  const env = { ...f.env }
  await interrupt(f, 'migrate-pause')
  const first = spawn(process.execPath, [join(f.checkout, 'install/install.mjs'), ...f.args, '--json'], { cwd: f.project, env: f.env, stdio: ['ignore', 'pipe', 'pipe'] })
  t.after(() => { first.kill() })
  let output = ''
  first.stdout.on('data', chunk => { output += chunk })
  const exited = once(first, 'exit')
  while (!await access(join(f.directory, 'paused')).then(() => true, () => false)) await new Promise(resolve => setTimeout(resolve, 50))
  const homeBefore = await snapshot(f.home)
  const second = command(process.execPath, [join(f.checkout, 'install/install.mjs'), ...f.args, '--json'], f.project, env)
  assert.equal(second.status, 2, second.stdout)
  const refused = JSON.parse(second.stdout)
  assert.deepEqual(refused.problems.map((problem: { code: string }) => problem.code), ['install-locked'])
  assert.match(refused.problems[0].message, new RegExp(pattern(f.home)))
  assert.deepEqual(await snapshot(f.home), homeBefore)
  await writeFile(join(f.directory, 'release'), '')
  const [status] = await exited
  assert.equal(status, 0, output)
  delete f.env.NODE_OPTIONS
  for (const installation of JSON.parse(output).data.installations) {
    const [host, skill] = installation.destination.split('/.').at(-1).split('/skills/')
    assert.deepEqual(await inventory(join(installation.backup, skill)), copies[`${host}/${skill}`])
  }
  await assertLinked(f)
})

test('a legacy migration without an atomic exchange is refused and moves nothing', async t => {
  const f = await legacyCopies(t)
  const bin = join(f.directory, 'bin-without-python')
  await mkdir(bin)
  for (const tool of ['git', 'npm', 'node']) await symlink(await realpath(command('which', [tool], f.directory, f.env).stdout.trim()), join(bin, tool))
  f.env.PATH = bin
  const homeBefore = await snapshot(f.home)
  for (const extra of [['--dry-run'], []]) {
    const refused = f.run(...f.args, ...extra)
    assert.equal(refused.status, 2, refused.stdout)
    const problem = refused.value.problems.find((entry: { code: string }) => entry.code === 'non-atomic-unavailable')
    assert.match(problem.message, /python3/)
    assert.match(problem.fix, /python3/)
    assert.deepEqual(await snapshot(f.home), homeBefore)
  }
})
