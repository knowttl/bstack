import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { emptyRepo, snapshot } from './discovery-fixture.ts'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (path: string) => readFile(join(root, path), 'utf8')
const maintenanceEntry = join(root, 'skills/maintenance/scripts/maintenance.mjs')
const principlesEntry = join(root, 'skills/principles/scripts/principles.mjs')

test('principles and vision pass package check, stay model-invocable, and integrate with routing and verification', async () => {
  for (const skill of ['skills/principles', 'skills/vision']) {
    const checked = spawnSync(process.execPath, [join(root, 'scripts/check-package.mjs'), '--skill', join(root, skill)], { encoding: 'utf8' })
    assert.equal(checked.status, 0, checked.stdout + checked.stderr)
  }

  for (const ref of ['apply-workflow.md', 'grilling.md', 'agents-pointer.md', 'writing.md', 'principles/laziness-and-subtraction.md']) {
    assert.equal(await read(`skills/principles/references/${ref}`), await read(`runtime/references/${ref}`))
  }

  const principlesSkill = await read('skills/principles/SKILL.md')
  assert.doesNotMatch(principlesSkill, /disable-model-invocation:\s*true/)
  assert.doesNotMatch(principlesSkill, /[\u2013\u2014]/)
  assert.match(principlesSkill, /## Eval checklist/)
  assert.match(principlesSkill, /cite-check/)

  const principlesRef = await read('skills/principles/references/principles.md')
  assert.doesNotMatch(principlesRef, /[\u2013\u2014]/)
  assert.match(principlesRef, /no independent fresh-context evaluator/)
  assert.match(principlesRef, /stale past decision/)
  assert.match(principlesRef, /\/verification correct/)

  assert.match(await read('skills/principles/agents/openai.yaml'), /allow_implicit_invocation:\s*true/)
  assert.match(await read('skills/bstack-mode/SKILL.md'), /\| `\/principles` \| `model` \|/)

  const visionSkill = await read('skills/vision/SKILL.md')
  assert.doesNotMatch(visionSkill, /[\u2013\u2014]/)
  assert.doesNotMatch(visionSkill, /## Eval checklist/)
  assert.doesNotMatch(visionSkill, /references\/decision-eval\.md/)
  assert.match(visionSkill, /mission statement and scope fence/i)
  assert.match(visionSkill, /\/principles/)
  assert.match(visionSkill, /PRINCIPLES\.md/)

  assert.match(await read('skills/verification/SKILL.md'), /\/principles eval/)
  assert.match(await read('skills/verification/references/constraints.md'), /`PRINCIPLES\.md`/)
})

test('principles cite-check passes on fresh bytes, fails on stale bytes, and leaves target unchanged', async t => {
  const fixture = await emptyRepo(t)
  const docContent = '# Principles\n\n## P1: Keep core pure\n\nRule: Keep core modules side-effect free.\n'
  await writeFile(join(fixture.repo, 'PRINCIPLES.md'), docContent)
  const reportPath = join(fixture.directory, 'report.json')
  const digest = createHash('sha256').update(docContent).digest('hex')
  await writeFile(reportPath, JSON.stringify({
    schemaVersion: 1,
    mode: 'main-thread',
    host: 'test',
    capabilities: { subagents: false, web: false },
    briefs: [{
      id: 'documents',
      scope: ['PRINCIPLES.md'],
      findings: 'Documented P1 at PRINCIPLES.md:5.',
      limitations: [],
      files: [{ location: 'PRINCIPLES.md:5', state: { kind: 'sha256', value: digest } }],
      web: []
    }]
  }))

  const before = await snapshot(fixture.repo)
  const ok = spawnSync(process.execPath, [principlesEntry, 'cite-check', '--repo', fixture.repo, '--report', reportPath, '--json'], { encoding: 'utf8' })
  assert.equal(ok.stderr, '')
  assert.equal(ok.status, 0, ok.stdout)
  assert.deepEqual(await snapshot(fixture.repo), before)

  await writeFile(join(fixture.repo, 'PRINCIPLES.md'), '# Principles\n\nChanged text.\n')
  const stale = spawnSync(process.execPath, [principlesEntry, 'cite-check', '--repo', fixture.repo, '--report', reportPath, '--json'], { encoding: 'utf8' })
  assert.equal(stale.stderr, '')
  assert.equal(stale.status, 1)
  const payload = JSON.parse(stale.stdout) as { problems: Array<{ code: string }> }
  assert.ok(payload.problems.some(problem => problem.code === 'stale-citation'))
})

test('principles docs check and maintenance sweep validate registered id principles documents', async t => {
  const fixture = await emptyRepo(t)
  await mkdir(join(fixture.repo, '.bstack'))
  const contract = {
    schemaVersion: 1,
    documents: [{ id: 'principles', path: 'PRINCIPLES.md' }],
    scopes: [],
    rules: [],
    checks: [],
    generators: [],
    acceptanceSources: []
  }
  await writeFile(join(fixture.repo, '.bstack/project.json'), JSON.stringify(contract, null, 2))
  await writeFile(join(fixture.repo, 'README.md'), '# Demo\n')
  await writeFile(join(fixture.repo, 'PRINCIPLES.md'), '# Principles\n\nSee [README](README.md).\n')

  const env = {
    ...process.env,
    HOME: fixture.directory,
    USERPROFILE: fixture.directory,
    XDG_CACHE_HOME: join(fixture.directory, 'cache'),
    LOCALAPPDATA: join(fixture.directory, 'cache')
  }

  const valid = spawnSync(process.execPath, [principlesEntry, 'docs', 'check', '--repo', fixture.repo, '--json'], { encoding: 'utf8', env, maxBuffer: Infinity })
  assert.equal(valid.stderr, '')
  assert.equal(valid.status, 0, valid.stdout)

  await writeFile(join(fixture.repo, 'PRINCIPLES.md'), '# Principles\n\nSee [missing note](docs/principles/missing.md).\n')
  const brokenDocs = spawnSync(process.execPath, [principlesEntry, 'docs', 'check', '--repo', fixture.repo, '--json'], { encoding: 'utf8', env, maxBuffer: Infinity })
  assert.equal(brokenDocs.stderr, '')
  assert.equal(brokenDocs.status, 1)
  const brokenDocsPayload = JSON.parse(brokenDocs.stdout) as { problems: Array<{ code: string; path?: string }> }
  assert.ok(brokenDocsPayload.problems.some(problem => problem.code === 'broken-local-link' && problem.path === 'PRINCIPLES.md'))

  const sweep = spawnSync(process.execPath, [maintenanceEntry, 'sweep', '--repo', fixture.repo, '--json'], { encoding: 'utf8', env, maxBuffer: Infinity })
  assert.equal(sweep.stderr, '')
  assert.equal(sweep.status, 1)
  const sweepPayload = JSON.parse(sweep.stdout) as { problems: Array<{ code: string; path?: string; fix?: string }> }
  const broken = sweepPayload.problems.find(problem => problem.code === 'broken-local-link' && problem.path === 'PRINCIPLES.md')
  assert.ok(broken, `expected broken-local-link for PRINCIPLES.md, got ${JSON.stringify(sweepPayload.problems)}`)
  assert.equal(broken.fix, 'Run /principles maintain.')
})
