import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { emptyRepo } from './discovery-fixture.ts'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (path: string) => readFile(join(root, path), 'utf8')
const maintenanceEntry = join(root, 'skills/maintenance/scripts/maintenance.mjs')
const goalsEntry = join(root, 'skills/project-goals/scripts/project-goals.mjs')

test('project-goals passes package check, stays model-invocable, and integrates with downstream skills and maintenance docs', async () => {
  const checked = spawnSync(process.execPath, [join(root, 'scripts/check-package.mjs'), '--skill', join(root, 'skills/project-goals')], { encoding: 'utf8' })
  assert.equal(checked.status, 0, checked.stdout + checked.stderr)

  for (const ref of ['apply-workflow.md', 'grilling.md', 'agents-pointer.md', 'writing.md', 'principles/explain-the-number.md', 'principles/attack-the-premise.md']) {
    assert.equal(await read(`skills/project-goals/references/${ref}`), await read(`runtime/references/${ref}`))
  }

  const skill = await read('skills/project-goals/SKILL.md')
  assert.doesNotMatch(skill, /disable-model-invocation:\s*true/)
  assert.doesNotMatch(skill, /[\u2013\u2014]/)
  assert.doesNotMatch(await read('skills/project-goals/references/project-goals.md'), /[\u2013\u2014]/)
  assert.match(await read('skills/project-goals/agents/openai.yaml'), /allow_implicit_invocation:\s*true/)
  assert.match(await read('skills/bstack-mode/SKILL.md'), /\| `\/project-goals` \| `model` \|/)

  for (const path of ['skills/design/SKILL.md', 'skills/prototype/SKILL.md', 'skills/optimize-audit/SKILL.md', 'skills/hill-climb/SKILL.md']) {
    assert.match(await read(path), /GOALS\.md/, `${path} must reference GOALS.md`)
  }

  assert.match(await read('skills/maintenance/SKILL.md'), /\/project-goals maintain/)
  assert.match(await read('skills/maintenance/references/create.md'), /`id` `goals`/)
  assert.match(await read('skills/maintenance/references/sweep.md'), /\/project-goals maintain/)
  assert.match(await read('skills/repo-audit/SKILL.md'), /\/project-goals/)
})

test('project-goals docs check and maintenance sweep validate registered id goals documents', async t => {
  const fixture = await emptyRepo(t)
  await mkdir(join(fixture.repo, '.bstack'))
  const contract = {
    schemaVersion: 1,
    documents: [{ id: 'goals', path: 'GOALS.md' }],
    scopes: [],
    rules: [],
    checks: [],
    generators: [],
    acceptanceSources: []
  }
  await writeFile(join(fixture.repo, '.bstack/project.json'), JSON.stringify(contract, null, 2))
  await writeFile(join(fixture.repo, 'README.md'), '# Demo\n')
  await writeFile(join(fixture.repo, 'GOALS.md'), '# Project goals\n\nSee [README](README.md).\n')

  const env = {
    ...process.env,
    HOME: fixture.directory,
    USERPROFILE: fixture.directory,
    XDG_CACHE_HOME: join(fixture.directory, 'cache'),
    LOCALAPPDATA: join(fixture.directory, 'cache')
  }

  const valid = spawnSync(process.execPath, [goalsEntry, 'docs', 'check', '--repo', fixture.repo, '--json'], { encoding: 'utf8', env, maxBuffer: Infinity })
  assert.equal(valid.stderr, '')
  assert.equal(valid.status, 0, valid.stdout)

  await writeFile(join(fixture.repo, 'GOALS.md'), '# Project goals\n\nSee [missing benchmark](docs/missing-bench.md).\n')
  const brokenDocs = spawnSync(process.execPath, [goalsEntry, 'docs', 'check', '--repo', fixture.repo, '--json'], { encoding: 'utf8', env, maxBuffer: Infinity })
  assert.equal(brokenDocs.stderr, '')
  assert.equal(brokenDocs.status, 1)
  const brokenDocsPayload = JSON.parse(brokenDocs.stdout) as { problems: Array<{ code: string; path?: string }> }
  assert.ok(brokenDocsPayload.problems.some(problem => problem.code === 'broken-local-link' && problem.path === 'GOALS.md'))

  const sweep = spawnSync(process.execPath, [maintenanceEntry, 'sweep', '--repo', fixture.repo, '--json'], { encoding: 'utf8', env, maxBuffer: Infinity })
  assert.equal(sweep.stderr, '')
  assert.equal(sweep.status, 1)
  const sweepPayload = JSON.parse(sweep.stdout) as { problems: Array<{ code: string; path?: string; fix?: string }> }
  const broken = sweepPayload.problems.find(problem => problem.code === 'broken-local-link' && problem.path === 'GOALS.md')
  assert.ok(broken, `expected broken-local-link for GOALS.md, got ${JSON.stringify(sweepPayload.problems)}`)
  assert.equal(broken.fix, 'Run /project-goals maintain.')
})
