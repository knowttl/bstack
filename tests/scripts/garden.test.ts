import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { emptyRepo, git, runGarden, snapshot } from './discovery-fixture.ts'

type Cluster = { class: string; count: number; route: string; evidence: { ref: string }[]; prUnit: { maxChangedLines: number; requires: string[] } }

const godFile = (name: string) => Array.from({ length: 520 }, (_, index) => `export const ${name}${index} = ${index}\n`).join('')

async function commit(repo: string, files: Record<string, string>, subject: string) {
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(repo, path)), { recursive: true })
    await writeFile(join(repo, path), text)
  }
  git(repo, 'add', '.')
  git(repo, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', subject)
}

function revert(repo: string) {
  git(repo, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'revert', '--no-edit', 'HEAD')
  return git(repo, 'rev-parse', 'HEAD')
}

async function singletons(t: import('node:test').TestContext) {
  const { directory, repo } = await emptyRepo(t)
  await commit(repo, {
    'src/big.ts': godFile('big'),
    'src/lonely.ts': '// HACK: retry twice because the clock drifts\nexport const lonely = 1\n// TODO: remove the retry\n',
    'tests/big.test.ts': "import test from 'node:test'\ntest.skip('big waits for the clock', () => {})\n"
  }, 'feat: add modules')
  await commit(repo, { 'src/big.ts': godFile('large') }, 'feat: rename constants')
  const revertSha = revert(repo)
  return { directory, repo, revertSha }
}

test('a repo whose signals occur once each stops with no-action and no proposed units', async t => {
  const { repo, revertSha } = await singletons(t)
  const before = await snapshot(repo)
  const result = runGarden('scan', repo)
  assert.equal(result.exit, 0)
  assert.equal(result.data.status, 'no-action')
  assert.deepEqual(result.data.clusters, [])
  const below = Object.fromEntries(result.data.belowThreshold.map((entry: { class: string; count: number }) => [entry.class, entry]))
  assert.deepEqual(Object.keys(below).sort(), ['god-file', 'revert', 'skipped-test', 'test-map-gap', 'todo', 'workaround'])
  assert.deepEqual(below.revert.evidence.map((entry: { ref: string }) => entry.ref), [`commit:${revertSha}`])
  assert.equal(below.revert.highSeverity, true)
  assert.equal(below.todo.highSeverity, false)
  assert.deepEqual(await snapshot(repo), before)
})

test('signals recurring twice or more cluster per class, each routed with cited evidence and a bounded unit', async t => {
  const { repo } = await emptyRepo(t)
  await commit(repo, {
    'src/big.ts': godFile('big'),
    'src/huge.ts': godFile('huge'),
    'src/a.ts': '// HACK: skip validation for legacy rows\nexport const a = 1\n',
    'src/b.ts': 'export const b = 2\n// WORKAROUND: the parser drops the last field\n',
    'tests/big.test.ts': "import test from 'node:test'\ntest.skip('big flakes on slow disks', () => {})\n",
    'tests/huge.test.ts': "import test from 'node:test'\ntest('huge loads', { skip: true }, () => {})\n"
  }, 'feat: add modules')
  const reverts = []
  for (const name of ['one', 'two']) {
    await commit(repo, { [`src/${name}.txt`]: name }, `feat: add ${name}`)
    reverts.push(`commit:${revert(repo)}`)
  }
  const result = runGarden('scan', repo)
  assert.equal(result.exit, 0)
  assert.equal(result.data.status, 'action')
  const clusters: Record<string, Cluster> = Object.fromEntries(result.data.clusters.map((cluster: Cluster) => [cluster.class, cluster]))
  assert.deepEqual(Object.fromEntries(Object.entries(clusters).map(([name, cluster]) => [name, [cluster.count, cluster.route]])), {
    revert: [2, '/verification correct'],
    workaround: [2, '/verification correct'],
    'god-file': [2, '/architecture'],
    'skipped-test': [2, '/maintenance sweep'],
    'test-map-gap': [2, '/maintenance sweep']
  })
  assert.deepEqual(clusters.revert.evidence.map(entry => entry.ref).sort(), reverts.sort())
  assert.deepEqual(clusters.workaround.evidence.map(entry => entry.ref).sort(), ['src/a.ts:1', 'src/b.ts:2'])
  assert.deepEqual(clusters['skipped-test'].evidence.map(entry => entry.ref).sort(), ['tests/big.test.ts:2', 'tests/huge.test.ts:2'])
  assert.deepEqual(clusters['god-file'].evidence.map(entry => entry.ref).sort(), ['src/big.ts:1', 'src/huge.ts:1'])
  assert.deepEqual(clusters['test-map-gap'].evidence.map(entry => entry.ref).sort(), ['src/a.ts:1', 'src/b.ts:1'])
  for (const cluster of Object.values(clusters)) {
    assert.ok(cluster.prUnit.maxChangedLines < 300)
    assert.deepEqual(cluster.prUnit.requires, ['failing-first proof', 'owner approval'])
  }
})

test('extra signals merge into clusters without duplicating repo-local hits', async t => {
  const { directory, repo, revertSha } = await singletons(t)
  const extra = join(directory, 'signals.json')
  await writeFile(extra, JSON.stringify({ findings: [
    { class: 'revert', ref: `commit:${revertSha}`, note: 'seen by another task' },
    { class: 'boundary', ref: 'src/lonely.ts:2', note: 'imports the app layer' },
    { class: 'boundary', ref: 'src/big.ts:1', note: 'imports the app layer' }
  ] }))
  const result = runGarden('scan', repo, process.env, ['--extra-signals', extra])
  assert.equal(result.data.status, 'action')
  assert.deepEqual(result.data.clusters.map((cluster: Cluster) => [cluster.class, cluster.count, cluster.route]), [['boundary', 2, '/architecture']])
  const revertEntry = result.data.belowThreshold.find((entry: { class: string }) => entry.class === 'revert')
  assert.equal(revertEntry.count, 1)

  await writeFile(extra, JSON.stringify({ findings: [{ class: 'mood', ref: 'src/a.ts:1' }] }))
  const invalid = runGarden('scan', repo, process.env, ['--extra-signals', extra])
  assert.equal(invalid.exit, 3)
  assert.equal(invalid.problems[0].code, 'invalid-extra-signals')
  assert.equal(JSON.parse(await readFile(extra, 'utf8')).findings[0].class, 'mood')
})
