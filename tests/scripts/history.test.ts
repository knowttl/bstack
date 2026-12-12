import test from 'node:test'
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { emptyRepo, git, run } from './discovery-fixture.ts'

test('history counts fix and revert commits and lists the recent ones with their files', async t => {
  const { repo } = await emptyRepo(t)
  for (const [subject, file] of [['feat: add', 'a.mjs'], ['fix(core): repair', 'b.mjs'], ['Revert "feat: add"', 'c.mjs']]) {
    await writeFile(join(repo, file), `${subject}\n`)
    git(repo, 'add', '-A')
    git(repo, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', subject)
  }
  const result = run('history', repo)
  assert.equal(result.exit, 0)
  assert.deepEqual(result.problems, [])
  assert.deepEqual({ commits: result.data.git.commits, fixes: result.data.git.fixes, reverts: result.data.git.reverts }, { commits: 3, fixes: 1, reverts: 1 })
  assert.deepEqual(result.data.git.recentFixes.map((item: { subject: string; files: string[] }) => [item.subject, item.files]),
    [['Revert "feat: add"', ['c.mjs']], ['fix(core): repair', ['b.mjs']]])
  assert.deepEqual(result.data.limitations, [])
})
