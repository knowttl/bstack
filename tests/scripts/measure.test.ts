import test from 'node:test'
import assert from 'node:assert/strict'
import { appendFile, mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { build, emptyRepo, git, runArchitecture as run, snapshot } from './discovery-fixture.ts'

function commitIndex(repo: string, message: string, date?: string) {
  const result = spawnSync('git', ['-C', repo, '-c', 'user.name=Fixture Author', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-qm', message], {
    encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date }
  })
  assert.equal(result.status, 0, result.stderr)
  return git(repo, 'rev-parse', 'HEAD')
}

function commit(repo: string, message: string, date?: string) {
  git(repo, 'add', '.')
  return commitIndex(repo, message, date)
}

test('ts-shop mixed responsibilities and coupled cluster have supporting signal commits', async t => {
  const repo = build(t, 'ts-shop')
  const base = git(repo, 'rev-parse', 'HEAD')
  await appendFile(join(repo, 'packages/web/ui.ts'), '\n// Pricing change\n')
  await appendFile(join(repo, 'packages/core/a.ts'), '\n// Coupled change\n')
  await appendFile(join(repo, 'packages/core/b.ts'), '\n// Coupled change\n')
  const first = commit(repo, 'feat: update pricing and coupled rules')
  await appendFile(join(repo, 'packages/core/a.ts'), '\n// Second change\n')
  await appendFile(join(repo, 'packages/core/b.ts'), '\n// Second change\n')
  const second = commit(repo, 'feat: update coupled rules')
  const result = run('measure', repo, process.env, ['--range', `${base}..HEAD`])
  assert.equal(result.exit, 0)
  assert.deepEqual(result.data.files.find((file: NonNullable<typeof result.data.files>[number]) => file.path === 'packages/web/ui.ts').commits, [first])
  assert.deepEqual(result.data.coChangePairs.find((pair: NonNullable<typeof result.data.coChangePairs>[number]) => pair.paths.join(',') === 'packages/core/a.ts,packages/core/b.ts'), {
    paths: ['packages/core/a.ts', 'packages/core/b.ts'], commits: [second, first], changeCount: 2
  })
  assert.deepEqual(result.data.range, { requested: `${base}..HEAD`, base, head: second, resolved: `${base}..${second}` })
  assert.ok(result.data.exclusions.files.some((file: NonNullable<typeof result.data.exclusions.files>[number]) => file.path === 'package-lock.json' && file.reason === 'lockfile'))
})

test('py-ledger cohesive module and startup remain signals without a violation classification', t => {
  const repo = build(t, 'py-ledger')
  const head = git(repo, 'rev-parse', 'HEAD')
  const result = run('measure', repo, process.env, ['--range', 'HEAD'])
  assert.equal(result.exit, 0)
  assert.deepEqual(Object.keys(result.data.files.find((file: NonNullable<typeof result.data.files>[number]) => file.path === 'startup.py')).sort(), ['bytes', 'changeCount', 'commits', 'lines', 'path'])
  assert.deepEqual(result.data.files.find((file: NonNullable<typeof result.data.files>[number]) => file.path === 'ledger/book.py').commits, [head])
  assert.ok(result.data.files.find((file: NonNullable<typeof result.data.files>[number]) => file.path === 'startup.py').bytes > 0)
  assert.ok(result.data.files.find((file: NonNullable<typeof result.data.files>[number]) => file.path === 'startup.py').lines > 0)
  assert.deepEqual(result.data.exclusions.files, [{ path: 'uv.lock', reason: 'lockfile', pattern: '**/uv.lock' }])
  assert.equal(result.status, 'passed')
})

test('measure joins chained renames, excludes declared formatting and generated paths, and stays read-only', async t => {
  const { directory, repo } = await emptyRepo(t)
  await writeFile(join(repo, 'old ü & 😀.txt'), 'Stable bytes\n')
  await writeFile(join(repo, 'peer.txt'), 'Peer\n')
  const seed = commit(repo, 'seed')
  git(repo, 'mv', 'old ü & 😀.txt', 'middle ü & 😀.txt')
  const first = commit(repo, 'rename')
  git(repo, 'mv', 'middle ü & 😀.txt', 'new ü & 😀.txt')
  const second = commit(repo, 'rename again')
  await appendFile(join(repo, 'peer.txt'), '\n')
  await appendFile(join(repo, 'new ü & 😀.txt'), '\n')
  const formatting = commit(repo, 'style: broad formatting')
  await mkdir(join(repo, 'dist'))
  await writeFile(join(repo, 'dist/output.txt'), 'Generated\n')
  await writeFile(join(repo, 'generated ü 😀.txt'), 'Generated\n')
  await writeFile(join(repo, 'package-lock.json'), '{}\n')
  commit(repo, 'build: outputs')
  const policy = join(directory, 'exclusions ü &.json')
  await writeFile(policy, JSON.stringify({ schemaVersion: 1, generatedPaths: ['generated *.txt'], formattingCommits: [formatting] }))
  await writeFile(join(repo, 'new ü & 😀.txt'), 'Uncommitted bytes should not change measurements\n')
  const before = await snapshot(repo)
  const result = run('measure', repo, process.env, ['--range', 'HEAD', '--exclusions', policy])
  assert.equal(result.exit, 0)
  assert.deepEqual(result.data.files.find((file: NonNullable<typeof result.data.files>[number]) => file.path === 'new ü & 😀.txt'), { path: 'new ü & 😀.txt', bytes: 14, lines: 2, commits: [second, first, seed], changeCount: 3 })
  assert.deepEqual(result.data.files.find((file: NonNullable<typeof result.data.files>[number]) => file.path === 'peer.txt').commits, [seed])
  assert.equal(result.data.files.length, 2)
  assert.deepEqual(result.data.coChangePairs, [{ paths: ['new ü & 😀.txt', 'peer.txt'], commits: [seed], changeCount: 1 }])
  assert.deepEqual(result.data.exclusions.formattingCommits, [formatting])
  assert.deepEqual(result.data.exclusions.files.map((file: NonNullable<typeof result.data.exclusions.files>[number]) => file.path), ['dist/output.txt', 'generated ü 😀.txt', 'package-lock.json'])
  assert.equal(result.data.renames.length, 2)
  assert.deepEqual(run('measure', repo, process.env, ['--range', 'HEAD', '--exclusions', policy]).data, result.data)
  assert.deepEqual(await snapshot(repo), before)
})

for (const scenario of [
  { label: 'generated-directory', originalPath: 'dist/output.txt', generatedPaths: [] },
  { label: 'lockfile', originalPath: 'package-lock.json', generatedPaths: [] },
  { label: 'declared-generated', originalPath: 'output.generated.txt', generatedPaths: ['*.generated.txt'] }
]) {
  test(`measure omits ${scenario.label} rename evidence`, async t => {
    const { directory, repo } = await emptyRepo(t)
    await mkdir(dirname(join(repo, scenario.originalPath)), { recursive: true })
    await writeFile(join(repo, scenario.originalPath), 'Stable\n')
    await writeFile(join(repo, 'peer.txt'), 'Peer\n')
    const seed = commit(repo, 'seed excluded file and peer')
    git(repo, 'mv', scenario.originalPath, 'source.txt')
    await appendFile(join(repo, 'peer.txt'), 'Changed\n')
    const renamed = commit(repo, 'rename excluded file and change peer')
    const policy = join(directory, 'exclusions.json')
    await writeFile(policy, JSON.stringify({ schemaVersion: 1, generatedPaths: scenario.generatedPaths, formattingCommits: [] }))
    const result = run('measure', repo, process.env, ['--range', 'HEAD', '--exclusions', policy])
    assert.equal(result.exit, 0)
    assert.deepEqual(result.data.renames, [])
    assert.deepEqual(result.data.files.find((file: NonNullable<typeof result.data.files>[number]) => file.path === 'source.txt'), { path: 'source.txt', bytes: 7, lines: 1, commits: [], changeCount: 0 })
    assert.deepEqual(result.data.files.find((file: NonNullable<typeof result.data.files>[number]) => file.path === 'peer.txt').commits, [renamed, seed])
    assert.deepEqual(result.data.coChangePairs, [])
  })
  test(`measure omits renames through a ${scenario.label} destination`, async t => {
    const { directory, repo } = await emptyRepo(t)
    await writeFile(join(repo, 'old.txt'), 'Stable\n')
    const seed = commit(repo, 'seed authored file')
    await mkdir(dirname(join(repo, scenario.originalPath)), { recursive: true })
    git(repo, 'mv', 'old.txt', scenario.originalPath)
    commit(repo, 'rename into excluded destination')
    git(repo, 'mv', scenario.originalPath, 'source.txt')
    commit(repo, 'rename out of excluded destination')
    const policy = join(directory, 'exclusions.json')
    await writeFile(policy, JSON.stringify({ schemaVersion: 1, generatedPaths: scenario.generatedPaths, formattingCommits: [] }))
    const result = run('measure', repo, process.env, ['--range', 'HEAD', '--exclusions', policy])
    assert.equal(result.exit, 0)
    assert.deepEqual(result.data.renames, [])
    assert.deepEqual(result.data.files.find((file: NonNullable<typeof result.data.files>[number]) => file.path === 'source.txt').commits, [seed])
  })
}

test('measure retains formatting-only rename evidence', async t => {
  const { directory, repo } = await emptyRepo(t)
  await writeFile(join(repo, 'old.txt'), 'Stable\n')
  await writeFile(join(repo, 'peer.txt'), 'Peer\n')
  const seed = commit(repo, 'seed authored files')
  git(repo, 'mv', 'old.txt', 'source.txt')
  const renamed = commit(repo, 'formatting rename')
  const policy = join(directory, 'exclusions.json')
  await writeFile(policy, JSON.stringify({ schemaVersion: 1, generatedPaths: [], formattingCommits: [renamed] }))
  const result = run('measure', repo, process.env, ['--range', 'HEAD', '--exclusions', policy])
  assert.equal(result.exit, 0)
  assert.deepEqual(result.data.renames, [{ commit: renamed, path: 'source.txt', originalPath: 'old.txt', canonicalPath: 'source.txt' }])
  assert.deepEqual(result.data.files.find((file: NonNullable<typeof result.data.files>[number]) => file.path === 'source.txt').commits, [seed])
  assert.deepEqual(result.data.coChangePairs, [{ paths: ['peer.txt', 'source.txt'], commits: [seed], changeCount: 1 }])
})

test('measure honours empty ranges, missing history, and deleted paths', async t => {
  const { repo } = await emptyRepo(t)
  assert.equal(run('measure', repo, process.env, ['--range', 'HEAD']).exit, 2)
  await writeFile(join(repo, 'removed.txt'), 'Gone\n')
  const seed = commit(repo, 'seed')
  git(repo, 'rm', 'removed.txt')
  commit(repo, 'delete')
  assert.deepEqual(run('measure', repo, process.env, ['--range', `${seed}..HEAD`]).data.files, [])
  const empty = run('measure', repo, process.env, ['--range', 'HEAD..HEAD'])
  assert.equal(empty.exit, 0)
  assert.deepEqual(empty.data.coChangePairs, [])
  assert.deepEqual(empty.data.files, [])
})

for (const scenario of [
  { boundary: 'no', formatting: [], replacement: ['replacementRename', 'addition'] },
  { boundary: 'addition', formatting: ['addition'], replacement: ['replacementRename'] },
  { boundary: 'deletion', formatting: ['deletion'], replacement: ['replacementRename', 'addition'] }
]) {
  test(`measure separates reused rename paths with ${scenario.boundary} formatting exclusion`, async t => {
    const { directory, repo } = await emptyRepo(t)
    await writeFile(join(repo, 'old.txt'), 'Original bytes\n')
    await writeFile(join(repo, 'peer.txt'), 'Peer\n')
    const seed = commit(repo, 'seed')
    git(repo, 'mv', 'old.txt', 'reused.txt')
    commit(repo, 'rename original')
    git(repo, 'rm', 'reused.txt')
    const deletion = commit(repo, 'delete original')
    await writeFile(join(repo, 'reused.txt'), 'Replacement bytes\n')
    const addition = commit(repo, 'add replacement')
    git(repo, 'mv', 'reused.txt', 'final.txt')
    const replacementRename = commit(repo, 'rename replacement')
    const commits = { deletion, addition, replacementRename }
    const policy = join(directory, 'exclusions.json')
    await writeFile(policy, JSON.stringify({ schemaVersion: 1, generatedPaths: [], formattingCommits: scenario.formatting.map(name => commits[name as keyof typeof commits]) }))
    const result = run('measure', repo, process.env, ['--range', 'HEAD', '--exclusions', policy])
    assert.equal(result.exit, 0)
    assert.deepEqual(result.data.files.find((file: NonNullable<typeof result.data.files>[number]) => file.path === 'final.txt').commits, scenario.replacement.map(name => commits[name as keyof typeof commits]))
    assert.deepEqual(result.data.files.map((file: NonNullable<typeof result.data.files>[number]) => file.path), ['final.txt', 'peer.txt'])
    assert.deepEqual(result.data.files.find((file: NonNullable<typeof result.data.files>[number]) => file.path === 'peer.txt').commits, [seed])
    assert.deepEqual(result.data.renames.map((rename: NonNullable<typeof result.data.renames>[number]) => rename.canonicalPath), ['final.txt'])
    assert.deepEqual(result.data.coChangePairs, [])
  })
}

test('measure separates a recreated rename source without a deletion commit', async t => {
  const { repo } = await emptyRepo(t)
  await writeFile(join(repo, 'old.txt'), 'Original bytes\n')
  await writeFile(join(repo, 'peer.txt'), 'Peer\n')
  const seed = commit(repo, 'seed')
  git(repo, 'mv', 'old.txt', 'middle.txt')
  const originalRename = commit(repo, 'rename original')
  await writeFile(join(repo, 'old.txt'), 'Replacement bytes\n')
  const addition = commit(repo, 'add replacement')
  git(repo, 'mv', 'old.txt', 'final.txt')
  const replacementRename = commit(repo, 'rename replacement')
  const result = run('measure', repo, process.env, ['--range', 'HEAD'])
  assert.equal(result.exit, 0)
  assert.deepEqual(result.data.files.find((file: NonNullable<typeof result.data.files>[number]) => file.path === 'final.txt').commits, [replacementRename, addition])
  assert.deepEqual(result.data.files.find((file: NonNullable<typeof result.data.files>[number]) => file.path === 'middle.txt').commits, [originalRename, seed])
  assert.deepEqual(result.data.renames.map((rename: NonNullable<typeof result.data.renames>[number]) => rename.canonicalPath), ['final.txt', 'middle.txt'])
  assert.deepEqual(result.data.coChangePairs, [{ paths: ['middle.txt', 'peer.txt'], commits: [seed], changeCount: 1 }])
})

for (const scenario of [
  { head: 'renamed', merge: 'modified', formatting: [], supporting: ['merged', 'modified', 'renamed', 'seed'], pairs: ['merged', 'modified', 'seed'] },
  { head: 'modified', merge: 'renamed', formatting: [], supporting: ['merged', 'modified', 'renamed', 'seed'], pairs: ['modified', 'seed'] },
  { head: 'renamed', merge: 'modified', formatting: ['renamed'], supporting: ['merged', 'modified', 'seed'], pairs: ['merged', 'modified', 'seed'] }
]) {
  test(`measure follows merged branch modifications with ${scenario.head} first and exclusions ${scenario.formatting}`, async t => {
    const { directory, repo } = await emptyRepo(t)
    await writeFile(join(repo, 'a.txt'), 'Original\n')
    await writeFile(join(repo, 'peer.txt'), 'Peer\n')
    const seed = commit(repo, 'seed', '2026-01-01T00:00:00Z')
    git(repo, 'checkout', '-qb', 'renamed')
    git(repo, 'mv', 'a.txt', 'b.txt')
    const renamed = commit(repo, 'rename on main', '2026-01-02T00:00:00Z')
    git(repo, 'checkout', '-qb', 'modified', seed)
    await appendFile(join(repo, 'a.txt'), 'Branch change\n')
    await appendFile(join(repo, 'peer.txt'), 'Branch change\n')
    const modified = commit(repo, 'modify on side', '2026-01-03T00:00:00Z')
    git(repo, 'checkout', '-q', scenario.head)
    git(repo, '-c', 'user.name=Fixture Author', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false', 'merge', '--no-ff', '-qm', 'merge side', scenario.merge)
    const merged = git(repo, 'rev-parse', 'HEAD')
    const commits = { seed, renamed, modified, merged }
    const policy = join(directory, 'exclusions.json')
    await writeFile(policy, JSON.stringify({ schemaVersion: 1, generatedPaths: [], formattingCommits: scenario.formatting.map(name => commits[name as keyof typeof commits]) }))
    const result = run('measure', repo, process.env, ['--range', 'HEAD', '--exclusions', policy])
    assert.equal(result.exit, 0)
    assert.deepEqual(result.data.files.map((file: NonNullable<typeof result.data.files>[number]) => file.path), ['b.txt', 'peer.txt'])
    assert.deepEqual(new Set(result.data.files.find((file: NonNullable<typeof result.data.files>[number]) => file.path === 'b.txt').commits), new Set(scenario.supporting.map(name => commits[name as keyof typeof commits])))
    assert.deepEqual(new Set(result.data.coChangePairs.find((pair: NonNullable<typeof result.data.coChangePairs>[number]) => pair.paths.join(',') === 'b.txt,peer.txt').commits), new Set(scenario.pairs.map(name => commits[name as keyof typeof commits])))
  })
}

test('measure preserves both retained rename descendants without pairing one historical path', async t => {
  const { repo } = await emptyRepo(t)
  await writeFile(join(repo, 'a.txt'), 'Original\n')
  const seed = commit(repo, 'seed')
  git(repo, 'checkout', '-qb', 'left')
  git(repo, 'mv', 'a.txt', 'b.txt')
  const left = commit(repo, 'rename left')
  git(repo, 'checkout', '-qb', 'right', seed)
  git(repo, 'mv', 'a.txt', 'c.txt')
  const right = commit(repo, 'rename right')
  git(repo, 'checkout', '-q', 'left')
  const merge = spawnSync('git', ['-C', repo, '-c', 'user.name=Fixture Author', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false', 'merge', '--no-ff', '--no-commit', 'right'], { encoding: 'utf8' })
  assert.equal(merge.status, 1)
  const merged = commit(repo, 'retain both names')
  const result = run('measure', repo, process.env, ['--range', 'HEAD'])
  assert.equal(result.exit, 0)
  assert.deepEqual(result.data.files.map((file: NonNullable<typeof result.data.files>[number]) => file.path), ['b.txt', 'c.txt'])
  assert.deepEqual(new Set(result.data.files.find((file: NonNullable<typeof result.data.files>[number]) => file.path === 'b.txt').commits), new Set([left, seed]))
  assert.deepEqual(new Set(result.data.files.find((file: NonNullable<typeof result.data.files>[number]) => file.path === 'c.txt').commits), new Set([merged, right, seed]))
  assert.deepEqual(result.data.coChangePairs, [])
})

test('measure excludes gitlinks removed before the selected head', async t => {
  const { repo } = await emptyRepo(t)
  await writeFile(join(repo, 'peer.txt'), 'Peer\n')
  const seed = commit(repo, 'seed')
  git(repo, 'update-index', '--add', '--cacheinfo', `160000,${seed},dependency`)
  const added = commitIndex(repo, 'add gitlink')
  git(repo, 'update-index', '--cacheinfo', `160000,${added},dependency`)
  await appendFile(join(repo, 'peer.txt'), 'Changed\n')
  git(repo, 'add', 'peer.txt')
  const updated = commitIndex(repo, 'update gitlink and peer')
  git(repo, 'rm', '--cached', 'dependency')
  commitIndex(repo, 'remove gitlink')
  const result = run('measure', repo, process.env, ['--range', 'HEAD'])
  assert.equal(result.exit, 0)
  assert.deepEqual(result.data.files.map((file: NonNullable<typeof result.data.files>[number]) => file.path), ['peer.txt'])
  assert.deepEqual(result.data.files[0].commits, [updated, seed])
  assert.deepEqual(result.data.coChangePairs, [])
  assert.deepEqual(result.data.exclusions.files, [{ path: 'dependency', reason: 'non-blob' }])
})

test('measure excludes gitlink type changes without losing separate blob lifetimes', async t => {
  const { repo } = await emptyRepo(t)
  await writeFile(join(repo, 'dependency'), 'Original blob\n')
  await writeFile(join(repo, 'peer.txt'), 'Peer\n')
  const seed = commit(repo, 'seed blobs')
  git(repo, 'update-index', '--cacheinfo', `160000,${seed},dependency`)
  commitIndex(repo, 'replace blob with gitlink')
  git(repo, 'rm', '--cached', 'dependency')
  await writeFile(join(repo, 'dependency'), 'Replacement blob\n')
  commit(repo, 'replace gitlink with blob')
  git(repo, 'mv', 'dependency', 'final.txt')
  const renamed = commit(repo, 'rename replacement blob')
  const result = run('measure', repo, process.env, ['--range', 'HEAD'])
  assert.equal(result.exit, 0)
  assert.deepEqual(result.data.files.find((file: NonNullable<typeof result.data.files>[number]) => file.path === 'final.txt').commits, [renamed])
  assert.deepEqual(result.data.files.map((file: NonNullable<typeof result.data.files>[number]) => file.path), ['final.txt', 'peer.txt'])
  assert.deepEqual(result.data.coChangePairs, [])
  assert.deepEqual(result.data.exclusions.files, [{ path: 'dependency', reason: 'non-blob' }])
})

test('measure limits a reused endpoint path to its replacement lifetime', async t => {
  const { repo } = await emptyRepo(t)
  await writeFile(join(repo, 'old.txt'), 'Original bytes\n')
  await writeFile(join(repo, 'peer.txt'), 'Peer\n')
  const seed = commit(repo, 'seed original and peer')
  git(repo, 'mv', 'old.txt', 'reused.txt')
  commit(repo, 'rename original')
  git(repo, 'rm', 'reused.txt')
  commit(repo, 'delete original')
  await writeFile(join(repo, 'reused.txt'), 'Replacement bytes\n')
  const replacement = commit(repo, 'add unrelated replacement')
  const result = run('measure', repo, process.env, ['--range', 'HEAD'])
  assert.equal(result.exit, 0)
  assert.deepEqual(result.data.files, [
    { path: 'peer.txt', bytes: 5, lines: 1, commits: [seed], changeCount: 1 },
    { path: 'reused.txt', bytes: 18, lines: 1, commits: [replacement], changeCount: 1 }
  ])
  assert.deepEqual(result.data.coChangePairs, [])
  assert.deepEqual(result.data.renames, [])
})

test('measure and discovery apply the same generated directory conventions', async t => {
  const { repo } = await emptyRepo(t)
  await Promise.all(['node_modules', '.venv', 'venv', '__pycache__', 'dist', 'build', '.cache'].map(async name => {
    await mkdir(join(repo, 'nested', name), { recursive: true })
    await writeFile(join(repo, 'nested', name, 'output.txt'), 'Generated\n')
  }))
  await mkdir(join(repo, 'nested', 'distillery'))
  await writeFile(join(repo, 'nested', 'distillery', 'source.txt'), 'Authored\n')
  await writeFile(join(repo, 'build'), 'Authored file\n')
  commit(repo, 'seed directories and authored files')
  const result = run('measure', repo, process.env, ['--range', 'HEAD'])
  assert.equal(result.exit, 0)
  assert.deepEqual(result.data.files.map((file: NonNullable<typeof result.data.files>[number]) => file.path), ['build', 'nested/distillery/source.txt'])
  assert.equal(result.data.exclusions.files.length, 7)
})

test('measure reads head inventory and history larger than one MiB', async t => {
  const { repo } = await emptyRepo(t)
  const blob = spawnSync('git', ['-C', repo, 'hash-object', '-w', '--stdin'], { input: 'Generated\n', encoding: 'utf8' })
  assert.equal(blob.status, 0, blob.stderr)
  const hash = blob.stdout.trim()
  const lines = Array.from({ length: 4400 }, (_, index) => `100644 blob ${hash}\tdist/${String(index).padStart(4, '0')}-${'x'.repeat(230)}.txt`).join('\n') + '\n'
  const indexed = spawnSync('git', ['-C', repo, 'update-index', '--index-info'], { input: lines, encoding: 'utf8' })
  assert.equal(indexed.status, 0, indexed.stderr)
  commitIndex(repo, 'generated inventory')
  const result = run('measure', repo, process.env, ['--range', 'HEAD'])
  assert.equal(result.exit, 0)
  assert.deepEqual(result.data.files, [])
  assert.deepEqual(result.data.coChangePairs, [])
  assert.equal(result.data.exclusions.files.length, 4400)
})

for (const [count, pairs, skipped] of [[100, 4950, false], [101, 0, true]] as const) {
  test(`measure ${skipped ? 'skips and names' : 'pairs'} a commit that changes ${count} measured paths`, async t => {
    const { repo } = await emptyRepo(t)
    await Promise.all(Array.from({ length: count }, (_, index) => writeFile(join(repo, `file-${index}.txt`), 'Authored\n')))
    const broad = commit(repo, 'broad change')
    const result = run('measure', repo, process.env, ['--range', 'HEAD'])
    assert.equal(result.exit, 0)
    assert.equal(result.data.coChangePairs.length, pairs)
    assert.deepEqual(result.data.files.map((file: NonNullable<typeof result.data.files>[number]) => file.commits), Array.from({ length: count }, () => [broad]))
    assert.equal(result.data.limitations.some((limitation: string) => limitation.includes(`${broad} (${count} paths)`)), skipped)
  })
}

for (const range of ['', '--all', 'HEAD...HEAD', '..HEAD', 'HEAD..']) {
  test(`measure rejects missing or unsupported range ${JSON.stringify(range)}`, async t => {
    const { repo } = await emptyRepo(t)
    assert.equal(run('measure', repo, process.env, range ? ['--range', range] : []).exit, 3)
  })
}

test('measure rejects unknown exclusion fields and out-of-range formatting commits', async t => {
  const repo = build(t, 'py-ledger')
  const policy = join(repo, 'policy.json')
  await writeFile(policy, JSON.stringify({ schemaVersion: 1, generatedPaths: [], formattingCommits: [], typo: [] }))
  assert.equal(run('measure', repo, process.env, ['--range', 'HEAD', '--exclusions', policy]).problems[0].code, 'unknown-field')
  await writeFile(policy, JSON.stringify({ schemaVersion: 1, generatedPaths: [], formattingCommits: ['HEAD'] }))
  assert.equal(run('measure', repo, process.env, ['--range', 'HEAD..HEAD', '--exclusions', policy]).problems[0].code, 'exclusion-outside-range')
})

for (const platform of ['win32', 'darwin']) {
  test(`measure preserves literal Git paths with injected ${platform}`, async t => {
    const { repo } = await emptyRepo(t)
    await writeFile(join(repo, 'literal ü & [notes]; 😀.txt'), 'Bytes\n')
    const head = commit(repo, 'seed')
    const result = run('measure', repo, process.env, ['--range', 'HEAD'], platform)
    assert.equal(result.exit, 0)
    assert.deepEqual(result.data.files, [{ path: 'literal ü & [notes]; 😀.txt', bytes: 6, lines: 1, commits: [head], changeCount: 1 }])
  })
}

test('measure reports revision-bound line counts and null for binary blobs', async t => {
  const { repo } = await emptyRepo(t)
  await writeFile(join(repo, 'empty.txt'), '')
  await writeFile(join(repo, 'no-newline.txt'), 'a\nb')
  await writeFile(join(repo, 'crlf.txt'), 'one\r\ntwo\r\nthree\r\n')
  await writeFile(join(repo, 'blob.bin'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x0a]))
  commit(repo, 'seed line count cases')
  await writeFile(join(repo, 'no-newline.txt'), 'mutated\nin\nworking\ntree\n')
  const result = run('measure', repo, process.env, ['--range', 'HEAD'])
  assert.equal(result.exit, 0)
  const byPath = new Map(result.data.files.map((file: { path: string; lines: number | null }) => [file.path, file.lines]))
  assert.equal(byPath.get('empty.txt'), 0)
  assert.equal(byPath.get('no-newline.txt'), 2)
  assert.equal(byPath.get('crlf.txt'), 3)
  assert.equal(byPath.get('blob.bin'), null)
})

test('measure supports --since windows and identifies repeated patch hotspots and patch areas', async t => {
  const { directory, repo } = await emptyRepo(t)
  const oldDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()
  const recentOne = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString()
  const recentTwo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString()
  const recentThree = new Date(Date.now() - 1 * 24 * 60 * 60 * 1000).toISOString()
  await mkdir(join(repo, 'src/billing'), { recursive: true })
  await mkdir(join(repo, 'src/auth'), { recursive: true })
  await writeFile(join(repo, 'src/billing/calc.ts'), 'export const calc = 1\n')
  await writeFile(join(repo, 'src/billing/tax.ts'), 'export const tax = 1\n')
  await writeFile(join(repo, 'src/billing/bundle.mjs'), '// Generated by scripts/build.ts. Do not edit.\nexport const b = 1\n')
  await writeFile(join(repo, 'src/auth/token.ts'), 'export const token = 1\n')
  await writeFile(join(repo, 'src/auth/session.ts'), 'export const session = 1\n')
  commit(repo, 'feat: initial modules', oldDate)
  await appendFile(join(repo, 'src/billing/calc.ts'), 'export const oldFix = 1\n')
  commit(repo, 'fix(billing): old patch outside window', oldDate)
  await appendFile(join(repo, 'src/billing/calc.ts'), 'export const oldFix2 = 2\n')
  commit(repo, 'hotfix: second old patch outside window', oldDate)

  await appendFile(join(repo, 'src/billing/calc.ts'), 'export const recentFix1 = 1\n')
  await appendFile(join(repo, 'src/billing/bundle.mjs'), 'export const b1 = 1\n')
  const calcFix1 = commit(repo, 'fix(billing): guard negative discount', recentOne)
  await appendFile(join(repo, 'src/billing/calc.ts'), 'export const recentFix2 = 2\n')
  await appendFile(join(repo, 'src/billing/bundle.mjs'), 'export const b2 = 2\n')
  const calcFix2 = commit(repo, 'fix(billing): clamp rounding drift', recentTwo)
  await appendFile(join(repo, 'src/billing/tax.ts'), 'export const feat1 = 1\n')
  commit(repo, 'feat(billing): add regional tax', recentTwo)
  await appendFile(join(repo, 'src/billing/tax.ts'), 'export const feat2 = 2\n')
  commit(repo, 'feat(billing): add exemption code', recentThree)
  await appendFile(join(repo, 'src/billing/tax.ts'), 'export const singleFix = 1\n')
  const taxFix = commit(repo, 'fix(billing): handle zero rate', recentThree)
  await appendFile(join(repo, 'src/auth/token.ts'), 'export const authFix1 = 1\n')
  const authFix1 = commit(repo, 'fix(auth): reject expired token', recentTwo)
  await appendFile(join(repo, 'src/auth/session.ts'), 'export const authFix2 = 2\n')
  const authFix2 = commit(repo, 'Revert "feat(auth): cache stale session"', recentThree)

  const recent = run('measure', repo, process.env, ['--since', '7d'])
  assert.equal(recent.exit, 0, JSON.stringify(recent))
  assert.equal(recent.data.range.since, '7d')
  assert.equal(recent.data.range.requested, 'HEAD')
  assert.deepEqual(recent.data.patchHotspots, [{
    path: 'src/billing/calc.ts',
    patchCount: 2,
    changeCount: 2,
    commits: [
      { commit: calcFix2, subject: 'fix(billing): clamp rounding drift' },
      { commit: calcFix1, subject: 'fix(billing): guard negative discount' }
    ]
  }])
  assert.deepEqual(recent.data.patchAreas, [
    {
      area: 'src/billing',
      patchCount: 3,
      files: ['src/billing/calc.ts', 'src/billing/tax.ts'],
      commits: [
        { commit: taxFix, subject: 'fix(billing): handle zero rate' },
        { commit: calcFix2, subject: 'fix(billing): clamp rounding drift' },
        { commit: calcFix1, subject: 'fix(billing): guard negative discount' }
      ]
    },
    {
      area: 'src/auth',
      patchCount: 2,
      files: ['src/auth/session.ts', 'src/auth/token.ts'],
      commits: [
        { commit: authFix2, subject: 'Revert "feat(auth): cache stale session"' },
        { commit: authFix1, subject: 'fix(auth): reject expired token' }
      ]
    }
  ])

  const policy = join(directory, 'exclusions.json')
  await writeFile(policy, JSON.stringify({ schemaVersion: 1, generatedPaths: [], formattingCommits: [calcFix2] }))
  const excluded = run('measure', repo, process.env, ['--since', '7d', '--exclusions', policy])
  assert.equal(excluded.exit, 0, JSON.stringify(excluded))
  assert.deepEqual(excluded.data.patchHotspots, [])

  for (const invalid of ['0d', '-7d', '']) {
    const bad = run('measure', repo, process.env, ['--since', invalid])
    assert.equal(bad.exit, 3, invalid)
    assert.ok(['invalid-since', 'missing-value'].includes(bad.problems[0].code), JSON.stringify(bad))
  }
})
