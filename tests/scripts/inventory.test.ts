import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, readFile, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { build, emptyRepo, run, snapshot } from './discovery-fixture.ts'

test('py-ledger CONTRIBUTING is the standards source without requiring CODING_STANDARDS', t => {
  const repo = build(t, 'py-ledger')
  const result = run('inventory', repo)
  assert.equal(result.exit, 0)
  assert.deepEqual(result.problems, [])
  assert.equal(result.data.files.find((file: NonNullable<typeof result.data.files>[number]) => file.path === 'CONTRIBUTING.md').kind, 'standards')
  assert.ok(!result.data.absent.includes('standards'))
  assert.ok(result.data.absent.includes('vision'))
})

test('ts-shop import-only CLAUDE stub produces a version-limited merge candidate', t => {
  const repo = build(t, 'ts-shop')
  const result = run('inventory', repo)
  assert.equal(result.exit, 0)
  const candidate = result.data.candidates.find((candidate: NonNullable<typeof result.data.candidates>[number]) => candidate.path === 'CLAUDE.md')
  assert.equal(candidate.code, 'merge-claude-instructions')
  assert.equal(candidate.destination, 'AGENTS.md')
  assert.equal(candidate.requiresEquivalentContent, true)
  assert.match(candidate.versionLimit, /v2\.1\.277/)
  assert.match(candidate.versionLimit, /v2\.1\.281/)
  assert.match(candidate.versionLimit, /plugin disabled/)
})

test('inventory preserves repo instruction scopes and ignores outside instructions without writes', async t => {
  const { directory, repo } = await emptyRepo(t)
  await mkdir(join(repo, 'packages', 'web'), { recursive: true })
  await mkdir(join(repo, '.claude'))
  for (const [path, content] of [['AGENTS.md', 'Root instructions\n'], ['CLAUDE.md', '@AGENTS.md\n'], ['.claude/CLAUDE.md', '@../AGENTS.md\n'], ['packages/web/CLAUDE.md', 'Distinct web guidance\n'], ['CLAUDE.local.md', 'Local guidance\n']] satisfies [unknown, unknown][]) await writeFile(join(repo, path), content)
  for (const name of ['AGENTS.md', 'CLAUDE.md', 'CLAUDE.local.md']) await writeFile(join(directory, name), 'Outside guidance\n')
  await mkdir(join(directory, '.claude'))
  await writeFile(join(directory, '.claude', 'CLAUDE.md'), 'Outside host guidance\n')
  const before = await snapshot(directory)
  const result = run('inventory', repo)
  assert.equal(result.exit, 0)
  assert.deepEqual(result.data.candidates.map((candidate: NonNullable<typeof result.data.candidates>[number]) => candidate.path), ['.claude/CLAUDE.md', 'CLAUDE.md'])
  assert.deepEqual(result.data.files.find((file: NonNullable<typeof result.data.files>[number]) => file.path === 'packages/web/CLAUDE.md'), {
    path: 'packages/web/CLAUDE.md', hash: createHash('sha256').update('Distinct web guidance\n').digest('hex'), kind: 'instructions',
    directory: 'packages/web', scope: 'packages/web', insideRepo: true, scoped: true, local: false
  })
  assert.ok(result.data.shadowing.some((file: NonNullable<typeof result.data.shadowing>[number]) => file.path === 'CLAUDE.local.md' && file.insideRepo && !file.modifiable))
  assert.deepEqual(result.data.files.filter((file: NonNullable<typeof result.data.files>[number]) => file.kind === 'instructions').map((file: {path: string; scope: string}) => file.path), ['.claude/CLAUDE.md', 'AGENTS.md', 'CLAUDE.local.md', 'CLAUDE.md', 'packages/web/CLAUDE.md'])
  assert.deepEqual(result.data.shadowing.map((file: NonNullable<typeof result.data.shadowing>[number]) => file.path), ['CLAUDE.local.md'])
  assert.deepEqual(await snapshot(directory), before)
})

test('inventory discovers equivalent names and exact-byte hashes and tolerates absent documents', async t => {
  const { repo } = await emptyRepo(t)
  await mkdir(join(repo, 'docs', 'adrs'), { recursive: true })
  const documents = [['docs/product-requirements.md', 'vision'], ['PRINCIPLES.md', 'principles'], ['GOALS.md', 'goals'], ['docs/architecture.rst', 'design'], ['docs/domain_vocabulary.txt', 'glossary'], ['docs/context-map.md', 'context-map'], ['docs/review-standards.md', 'standards'], ['docs/adrs/001-choice.md', 'decisions'], ['docs/known-debt.md', 'audit'], ['README.md', 'context']] satisfies [unknown, unknown][]
  for (const [path] of documents) await writeFile(join(repo, path), `Source: ${path}\r\n`)
  const result = run('inventory', repo)
  assert.equal(result.exit, 0)
  for (const [path, kind] of documents) assert.deepEqual(result.data.files.find((file: NonNullable<typeof result.data.files>[number]) => file.path === path), { path, kind, hash: createHash('sha256').update(await readFile(join(repo, path))).digest('hex') })
  assert.deepEqual(result.data.absent, ['instructions'])
  assert.deepEqual(result.data.candidates, [])
})

test('inventory classifies GOALS.md as goals while leaving vision absent', async t => {
  const { repo } = await emptyRepo(t)
  await writeFile(join(repo, 'GOALS.md'), '# Project goals\n')
  const result = run('inventory', repo)
  assert.equal(result.exit, 0)
  assert.equal(result.data.files.find((file: NonNullable<typeof result.data.files>[number]) => file.path === 'GOALS.md')?.kind, 'goals')
  assert.ok(result.data.absent.includes('vision'))
  assert.ok(!result.data.absent.includes('goals'))
})

test('inventory classifies PRINCIPLES.md as principles while leaving design and vision absent', async t => {
  const { repo } = await emptyRepo(t)
  await writeFile(join(repo, 'PRINCIPLES.md'), '# Project principles\n')
  const result = run('inventory', repo)
  assert.equal(result.exit, 0)
  assert.equal(result.data.files.find((file: NonNullable<typeof result.data.files>[number]) => file.path === 'PRINCIPLES.md')?.kind, 'principles')
  assert.ok(result.data.absent.includes('design'))
  assert.ok(result.data.absent.includes('vision'))
  assert.ok(!result.data.absent.includes('principles'))
})

test('a local-only instruction is a shadowing report without a merge candidate', async t => {
  const { repo } = await emptyRepo(t)
  await writeFile(join(repo, 'CLAUDE.local.md'), 'Local-only rules\n')
  const result = run('inventory', repo)
  assert.equal(result.exit, 0)
  assert.deepEqual(result.data.candidates, [])
  assert.ok(result.data.shadowing.some((file: NonNullable<typeof result.data.shadowing>[number]) => file.path === 'CLAUDE.local.md' && file.modifiable === false))
})

test('equivalent nested instructions consolidate within their own scope', async t => {
  const { repo } = await emptyRepo(t)
  await mkdir(join(repo, 'web', '.claude'), { recursive: true })
  await writeFile(join(repo, 'web', 'AGENTS.md'), 'Web-specific rules\n')
  await writeFile(join(repo, 'web', '.claude', 'CLAUDE.md'), '@../AGENTS.md\n')
  const result = run('inventory', repo)
  assert.equal(result.exit, 0)
  assert.deepEqual(result.data.candidates.map(({ path, destination, scope }: NonNullable<typeof result.data.candidates>[number]) => ({ path, destination, scope })), [{ path: 'web/.claude/CLAUDE.md', destination: 'web/AGENTS.md', scope: 'web' }])
})

test('nested consolidation ignores an AGENTS instruction linked outside the repo', async t => {
  const { directory, repo } = await emptyRepo(t)
  await mkdir(join(repo, 'web', '.claude'), { recursive: true })
  await writeFile(join(directory, 'AGENTS.md'), 'Outside guidance\n')
  await symlink(join(directory, 'AGENTS.md'), join(repo, 'web', 'AGENTS.md'))
  await writeFile(join(repo, 'web', '.claude', 'CLAUDE.md'), '@../AGENTS.md\n')
  const result = run('inventory', repo)
  assert.equal(result.exit, 0)
  assert.deepEqual(result.data.files.map((file: NonNullable<typeof result.data.files>[number]) => file.path), ['web/.claude/CLAUDE.md'])
  assert.deepEqual(result.data.candidates, [])
})

for (const [directory, name, shadowingScopes] of [
  ['.claude', 'AGENTS.md', []],
  ['.claude', 'CLAUDE.local.md', ['.claude']],
  ['web/.claude', 'AGENTS.md', []],
  ['web/.claude', 'CLAUDE.local.md', ['web/.claude']]
] satisfies [unknown, unknown, unknown][]) {
  test(`inventory preserves the containing scope of ${directory}/${name}`, async t => {
    const { repo } = await emptyRepo(t)
    await mkdir(join(repo, directory), { recursive: true })
    await writeFile(join(repo, directory, name), 'Scoped fixture guidance\n')
    const result = run('inventory', repo)
    assert.equal(result.exit, 0)
    const file = result.data.files.find((file: NonNullable<typeof result.data.files>[number]) => file.path === `${directory}/${name}`)
    assert.equal(file.scope, directory)
    assert.equal(file.scoped, true)
    assert.deepEqual(result.data.shadowing.filter((file: NonNullable<typeof result.data.shadowing>[number]) => file.insideRepo).map((file: {path: string; scope: string}) => file.scope), shadowingScopes)
    assert.deepEqual(result.data.candidates, [])
  })
}
