import test from 'node:test'
import assert from 'node:assert/strict'
import { cp, lstat, mkdir, readFile, readdir, readlink, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { root, command, fixture, inventory, interrupt } from './install-fixture.ts'

const legacyRelease = 'e10158ba867ec0a6199296393fc3174b304d1f09'
const hosts = ['agents', 'claude']
const skills = ['repo-audit', 'verification']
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
  const f = await fixture(t)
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
  const other = join(f.directory, 'other-repo/skills/notes')
  await mkdir(other, { recursive: true })
  await writeFile(join(other, 'SKILL.md'), '# Notes from another repository\n')
  await mkdir(join(f.home, '.agents/skills/kun'))
  await writeFile(join(f.home, '.agents/skills/kun/SKILL.md'), '# Kun\n')
  await symlink('../../.agents/skills/kun', join(f.home, '.claude/skills/kun'))
  for (const host of hosts) await symlink(other, join(f.home, `.${host}/skills/notes`), 'dir')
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

for (const boundary of ['link-prepared', 'migrate-aside', 'link-activate']) {
  test(`an interrupted legacy migration after ${boundary} keeps the copy recoverable and resumes`, async t => {
    const f = await legacyCopies(t)
    const args = ['--scope', 'user', '--host', 'agents', '--skill', 'repo-audit', '--link']
    const copy = await inventory(destination(f.home, 'agents', 'repo-audit'))
    await interrupt(f, boundary)
    assert.equal(f.run(...args).status, 86)
    delete f.env.NODE_OPTIONS
    const parent = join(f.home, '.agents/skills')
    const journal = JSON.parse(await readFile(join(parent, '.bstack-install-journal.json'), 'utf8'))
    const entry = await lstat(destination(f.home, 'agents', 'repo-audit')).catch(() => null)
    if (boundary === 'link-prepared') assert.deepEqual(await inventory(destination(f.home, 'agents', 'repo-audit')), copy)
    else if (boundary === 'migrate-aside') {
      assert.equal(entry, null)
      assert.deepEqual(await inventory(join(journal.migration.backup, 'repo-audit')), copy)
      assert.equal((await lstat(journal.linkStage)).isSymbolicLink(), true)
    } else assert.equal(entry?.isSymbolicLink(), true)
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
