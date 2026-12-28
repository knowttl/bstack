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

test('project-goals passes package check and bundles expected references', async () => {
  const checked = spawnSync(process.execPath, [join(root, 'scripts/check-package.mjs'), '--skill', join(root, 'skills/project-goals')], { encoding: 'utf8' })
  assert.equal(checked.status, 0, checked.stdout + checked.stderr)

  const expectedRefs = [
    'apply-workflow.md',
    'grilling.md',
    'agents-pointer.md',
    'writing.md',
    'principles/explain-the-number.md',
    'principles/attack-the-premise.md'
  ]
  for (const ref of expectedRefs) {
    const shipped = await read(`skills/project-goals/references/${ref}`)
    const runtime = await read(`runtime/references/${ref}`)
    assert.equal(shipped, runtime, `reference parity failed for ${ref}`)
  }
})

test('project-goals is model-invocable, supports create and maintain, proves runnable measures in scratch, and tags uninstrumented gaps', async () => {
  const skill = await read('skills/project-goals/SKILL.md')
  assert.doesNotMatch(skill, /disable-model-invocation:\s*true/)
  assert.match(skill, /GOALS\.md/)
  assert.match(skill, /Create checklist/)
  assert.match(skill, /Maintain checklist/)
  assert.match(skill, /uninstrumented/i)
  assert.match(skill, /missing lever/i)
  assert.match(skill, /"id": "goals"/)
  assert.match(skill, /origin`-free scratch clone/)
  assert.match(skill, /references\/project-goals\.md/)
  assert.doesNotMatch(skill, /[\u2013\u2014]/)

  const guide = await read('skills/project-goals/references/project-goals.md')
  assert.match(guide, /Project goals \(2-4 max\)/)
  assert.match(guide, /Subsystem goals/)
  assert.match(guide, /Rejected vanity metrics/)
  assert.match(guide, /regressed target/)
  assert.match(guide, /broken measure/)
  assert.match(guide, /unmapped subsystem/)
  assert.match(guide, /newly instrumentable/)
  assert.match(guide, /outgrown target/)
  assert.doesNotMatch(guide, /[\u2013\u2014]/)

  const policy = await read('skills/project-goals/agents/openai.yaml')
  assert.match(policy, /allow_implicit_invocation:\s*true/)
})

test('project-goals integrates with bstack-mode, design, prototype, optimize-audit, hill-climb, maintenance, and repo-audit', async () => {
  const router = await read('skills/bstack-mode/SKILL.md')
  assert.match(router, /\| `\/project-goals` \| `model` \|/)

  for (const path of [
    'skills/design/SKILL.md',
    'skills/prototype/SKILL.md',
    'skills/optimize-audit/SKILL.md',
    'skills/hill-climb/SKILL.md'
  ]) {
    const content = await read(path)
    assert.match(content, /GOALS\.md/, `${path} must reference GOALS.md`)
  }

  const maintenance = await read('skills/maintenance/SKILL.md')
  assert.match(maintenance, /\/project-goals maintain/)

  const sweepGuide = await read('skills/maintenance/references/sweep.md')
  assert.match(sweepGuide, /\/project-goals maintain/)

  const repoAudit = await read('skills/repo-audit/SKILL.md')
  assert.match(repoAudit, /\/project-goals/)
})

test('maintenance sweep routes broken links in registered id goals document to /project-goals maintain', async t => {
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
  await writeFile(join(fixture.repo, 'GOALS.md'), '# Project goals\n\nSee [missing benchmark](docs/missing-bench.md).\n')

  const env = {
    ...process.env,
    HOME: fixture.directory,
    USERPROFILE: fixture.directory,
    XDG_CACHE_HOME: join(fixture.directory, 'cache'),
    LOCALAPPDATA: join(fixture.directory, 'cache')
  }
  const result = spawnSync(process.execPath, [maintenanceEntry, 'sweep', '--repo', fixture.repo, '--json'], {
    encoding: 'utf8',
    env,
    maxBuffer: Infinity
  })
  assert.equal(result.stderr, '')
  assert.equal(result.status, 1)
  const payload = JSON.parse(result.stdout) as { problems: Array<{ code: string; path?: string; fix?: string }> }
  const broken = payload.problems.find(problem => problem.code === 'broken-local-link' && problem.path === 'GOALS.md')
  assert.ok(broken, `expected broken-local-link for GOALS.md, got ${JSON.stringify(payload.problems)}`)
  assert.equal(broken.fix, 'Run /project-goals maintain.')
})
