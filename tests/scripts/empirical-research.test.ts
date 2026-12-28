import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { emptyRepo, snapshot } from './discovery-fixture.ts'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (path: string) => readFile(join(root, path), 'utf8')
const entry = join(root, 'skills/empirical-research/scripts/empirical-research.mjs')

test('empirical-research passes package check and stays model-invocable and wired into routing and review contracts', async () => {
  const checked = spawnSync(process.execPath, [join(root, 'scripts/check-package.mjs'), '--skill', join(root, 'skills/empirical-research')], { encoding: 'utf8' })
  assert.equal(checked.status, 0, checked.stdout + checked.stderr)

  for (const ref of ['writing.md', 'principles/explain-the-number.md', 'principles/attack-the-premise.md']) {
    assert.equal(await read(`skills/empirical-research/references/${ref}`), await read(`runtime/references/${ref}`))
  }

  const skill = await read('skills/empirical-research/SKILL.md')
  assert.doesNotMatch(skill, /disable-model-invocation:\s*true/)
  assert.doesNotMatch(skill, /[\u2013\u2014]/)

  const policy = await read('skills/empirical-research/agents/openai.yaml')
  assert.match(policy, /allow_implicit_invocation:\s*true/)

  assert.match(await read('skills/bstack-mode/SKILL.md'), /\| `\/empirical-research` \| `model` \|/)
  assert.match(await read('docs/review-blocking.md'), /`empirical-research`/)
  const design = await read('skills/design/SKILL.md')
  assert.match(design, /\.agents\/skills\//)
  assert.match(design, /\/empirical-research/)
})

test('empirical-research cite-check passes on fresh bytes, fails on stale bytes, and leaves target unchanged', async t => {
  const fixture = await emptyRepo(t)
  const docContent = '# Vision\n\nKeep runtime zero-dependency.\n'
  await writeFile(join(fixture.repo, 'VISION.md'), docContent)
  const reportPath = join(fixture.directory, 'report.json')
  const digest = createHash('sha256').update(docContent).digest('hex')
  await writeFile(reportPath, JSON.stringify({
    schemaVersion: 1,
    mode: 'main-thread',
    host: 'test',
    capabilities: { subagents: false, web: false },
    briefs: [{
      id: 'documents',
      scope: ['VISION.md'],
      findings: 'Documented zero-dependency commitment at VISION.md:3.',
      limitations: [],
      files: [{ location: 'VISION.md:3', state: { kind: 'sha256', value: digest } }],
      web: []
    }]
  }))

  const before = await snapshot(fixture.repo)
  const ok = spawnSync(process.execPath, [entry, 'cite-check', '--repo', fixture.repo, '--report', reportPath, '--json'], { encoding: 'utf8' })
  assert.equal(ok.stderr, '')
  assert.equal(ok.status, 0, ok.stdout)
  assert.deepEqual(await snapshot(fixture.repo), before)

  await writeFile(join(fixture.repo, 'VISION.md'), '# Vision\n\nChanged text.\n')
  const stale = spawnSync(process.execPath, [entry, 'cite-check', '--repo', fixture.repo, '--report', reportPath, '--json'], { encoding: 'utf8' })
  assert.equal(stale.stderr, '')
  assert.equal(stale.status, 1)
  const payload = JSON.parse(stale.stdout) as { problems: Array<{ code: string }> }
  assert.ok(payload.problems.some(problem => problem.code === 'stale-citation'))
})
