import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { access, cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { emptyRepo, snapshot } from './discovery-fixture.ts'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const fixture = join(root, 'tests', 'fixtures', 'design-valid')
const full = 'docs/designs/link-preview.md'
const note = 'docs/designs/word-count.md'
const commandsUrl = pathToFileURL(join(root, 'runtime', 'scripts', 'commands.ts')).href
const entry = `const { commands } = await import(${JSON.stringify(commandsUrl)})
const { dispatch } = await import(new URL('./dispatch.ts', ${JSON.stringify(commandsUrl)}).href)
const { run } = await import(new URL(commands['design check'].module, ${JSON.stringify(commandsUrl)}).href)
await dispatch(process.argv.slice(1), 'design', { 'design check': { ...commands['design check'], run } })`

function designCheck(flag: string, target: string, extra: readonly string[] = [], env: NodeJS.ProcessEnv = {}) {
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', entry, 'design', 'check', flag, target, '--json', ...extra],
    { encoding: 'utf8', cwd: target, env: { ...process.env, BSTACK_DESIGN_PRINCIPLES: undefined, ...env } })
  assert.equal(result.stderr, '')
  return { exit: result.status, ...JSON.parse(result.stdout) }
}

async function workspace(t: import('node:test').TestContext, edits: Record<string, string> = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'bstack design ü & '))
  t.after(() => rm(directory, { recursive: true, force: true }))
  await cp(fixture, directory, { recursive: true })
  for (const [path, text] of Object.entries(edits)) {
    await mkdir(dirname(join(directory, path)), { recursive: true })
    await writeFile(join(directory, path), text)
  }
  return directory
}

async function mutated(t: import('node:test').TestContext, path: string, from: string | RegExp, to: string) {
  const text = await readFile(join(fixture, path), 'utf8')
  const next = text.replace(from, to)
  assert.notEqual(next, text, `mutation of ${String(from)} must change ${path}`)
  return workspace(t, { [path]: next })
}

const codes = (result: { problems: { code: string }[] }) => result.problems.map(problem => problem.code)

for (const mode of ['--repo', '--workspace']) {
  for (const [path, counts] of [
    [full, { stories: 3, acceptanceCases: 3, nonFunctional: 2, stages: 2 }],
    [note, { stories: 1, acceptanceCases: 1, nonFunctional: 0, stages: 1 }]
  ] as const) {
    test(`design check passes ${path} in ${mode} and leaves the target byte-identical`, async t => {
      let target = await workspace(t)
      if (mode === '--repo') {
        const { repo } = await emptyRepo(t)
        await cp(target, repo, { recursive: true })
        target = repo
      }
      const before = await snapshot(target)
      const result = designCheck(mode, target, ['--design', path])
      assert.equal(result.exit, 0, JSON.stringify(result.problems))
      assert.equal(result.status, 'passed')
      assert.deepEqual({ stories: result.data.stories, acceptanceCases: result.data.acceptanceCases, nonFunctional: result.data.nonFunctional, stages: result.data.stages }, counts)
      assert.deepEqual(await snapshot(target), before)
    })
  }
}

const rejections: [string, string, string | RegExp, string, string, string[]?][] = [
  ['a leftover placeholder', full, '**Show a title', '**Show <what> a title', 'placeholder'],
  ['a missing Status line', full, '- Status: Approved (2026-01-05)\n', '', 'missing-status'],
  ['a missing Target line', full, '- Target: notes-app\n', '', 'missing-target'],
  ['a missing required section', full, /## Left to the builder\n\n[^#]*/, '', 'missing-section'],
  ['a missing required subsection', note, /### When it fails\n\n[^#]*/, '', 'missing-section'],
  ['a missing Open decisions subsection', note, '### Open decisions\n\nNothing open.\n\n', '', 'missing-section'],
  ['a Core story with no acceptance case', full, /- \*\*AC-2\.1\.\*\*.*\n/, '', 'story-no-acceptance'],
  ['a Core acceptance case without Check', full, 'shows the bare host name. Check: assert.', 'shows the bare host name.', 'acceptance-no-check'],
  ['a duplicate story ID', full, '**US-3.', '**US-2.', 'duplicate-id'],
  ['a duplicate acceptance case ID', full, '**AC-1.2.**', '**AC-1.1.**', 'duplicate-id'],
  ['a duplicate NFR ID', full, '| NFR-2 |', '| NFR-1 |', 'duplicate-id'],
  ['an NFR row with an empty target', full, '| 2 seconds at the 95th percentile |', '|  |', 'nfr-incomplete'],
  ['an NFR row with an empty check', full, '| Resolver unit test with every range |', '| - |', 'nfr-incomplete'],
  ['an NFR section with neither rows nor None', note, '\nNone.\n', '\nTo be decided later.\n', 'nfr-incomplete'],
  ['an empty Stage 1 live check', full, '| Paste the test page link and see its title |', '|  |', 'stage-one-no-live-check'],
  ['a Stage 1 live check of none', note, '| Type three words and see 3 in the footer |', '| none |', 'stage-one-no-live-check'],
  ['a Core acceptance case in no stage', full, '| AC-1.1, AC-1.2 |', '| AC-1.1 |', 'acceptance-unstaged'],
  ['a Core acceptance case in two stages', full, '| AC-2.1 |', '| AC-2.1, AC-1.2 |', 'acceptance-multi-staged'],
  ['a draft under --require-approved', note, 'Status: Draft', 'Status: Draft', 'not-approved', ['--require-approved']],
  ['open decisions under --require-approved', full, '\nNothing open.\n', '\n1. Choose a cache lifetime.\n', 'open-decisions', ['--require-approved']],
  ['a home path', full, 'Nothing open.', 'Nothing open, see /home/fixture-user/notes.md.', 'home-path'],
  ['a tailnet host', full, 'Nothing open.', 'Nothing open, see buildbox.fixture-net.ts.net.', 'internal-host'],
  ['a concrete private host IP', full, 'Nothing open.', 'Nothing open, the test page runs on 192.168.4.20.', 'private-ip']
]

for (const [name, path, from, to, code, extra = []] of rejections) {
  test(`design check rejects ${name} with ${code}`, async t => {
    const target = from === to ? await workspace(t) : await mutated(t, path, from, to)
    const before = await snapshot(target)
    const result = designCheck('--workspace', target, ['--design', path, ...extra])
    assert.equal(result.exit, 1, JSON.stringify(result))
    assert.deepEqual(codes(result), [code])
    assert.deepEqual(await snapshot(target), before)
  })
}

test('open decisions pass on a Draft without --require-approved, fail on Status: Approved, and pass when resolved', async t => {
  const openDraft = await mutated(t, note, '\nNothing open.\n', '\n1. Choose a cache lifetime.\n')
  assert.equal(designCheck('--workspace', openDraft, ['--design', note]).exit, 0)
  const openApproved = await mutated(t, full, '\nNothing open.\n', '\n1. Choose a cache lifetime.\n')
  const rejected = designCheck('--workspace', openApproved, ['--design', full])
  assert.deepEqual([rejected.exit, codes(rejected)], [1, ['open-decisions']])
  const approved = designCheck('--workspace', await workspace(t), ['--design', full, '--require-approved'])
  assert.equal(approved.exit, 0, JSON.stringify(approved.problems))
  assert.equal(approved.data.approved, true)
})

test('design check rejects empty stories, missing User-facing, invalid Check enum and empty sections', async t => {
  const noStories = await mutated(t, note, '**US-1. Count words.** As a note writer, I want a word count, so that I know the note\'s length.\nRelease: Core.\nUser-facing: yes.\n- **AC-1.1.** Given a note with three words, when it is open, then the footer shows 3. Check: assert.\n', '')
  assert.deepEqual(codes(designCheck('--workspace', noStories, ['--design', note])), ['no-stories'])
  const noUserFacing = await mutated(t, note, 'User-facing: yes.\n', '')
  assert.deepEqual(codes(designCheck('--workspace', noUserFacing, ['--design', note])), ['story-no-user-facing'])
  const badCheck = await mutated(t, note, 'Check: assert.', 'Check: tbd.')
  assert.deepEqual(codes(designCheck('--workspace', badCheck, ['--design', note])), ['invalid-check'])
  const emptyParts = await mutated(t, note, '| Footer | Show the count | `renderCount(n)` | Editor | editor |\n', '')
  assert.deepEqual(codes(designCheck('--workspace', emptyParts, ['--design', note])), ['empty-section'])
})

test('prepare-apply generates a change-set that apply --dry-run and apply accept without hand-hashing', async t => {
  const target = await workspace(t)
  const scratch = await mkdtemp(join(tmpdir(), 'bstack design prepare '))
  t.after(() => rm(scratch, { recursive: true, force: true }))
  const draft = join(scratch, 'draft.md')
  await writeFile(draft, await readFile(join(target, note)))
  const designEntry = join(root, 'skills/design/scripts/design.mjs')
  const env = { ...process.env, HOME: scratch, USERPROFILE: scratch, XDG_CACHE_HOME: join(scratch, 'cache'), LOCALAPPDATA: join(scratch, 'cache') }
  const prepared = spawnSync(process.execPath, [designEntry, 'prepare-apply', '--workspace', target, '--file', 'docs/designs/new-note.md', '--from', draft, '--pointer', 'Use the design in docs/designs/new-note.md as the approved input for /plan.', '--out', scratch, '--json'], { encoding: 'utf8', env })
  assert.equal(prepared.status, 0, prepared.stderr + prepared.stdout)
  const { data } = JSON.parse(prepared.stdout)
  const dryRun = spawnSync(process.execPath, [designEntry, 'apply', '--workspace', target, '--plan', data.changeSet, '--dry-run', '--json'], { encoding: 'utf8', env })
  assert.equal(dryRun.status, 0, dryRun.stderr + dryRun.stdout)
  const applied = spawnSync(process.execPath, [designEntry, 'apply', '--workspace', target, '--plan', data.changeSet, '--json'], { encoding: 'utf8', env })
  assert.equal(applied.status, 0, applied.stderr + applied.stdout)
  assert.equal(await readFile(join(target, 'docs/designs/new-note.md'), 'utf8'), await readFile(draft, 'utf8'))
  assert.match(await readFile(join(target, 'AGENTS.md'), 'utf8'), /docs\/designs\/new-note\.md/)
})

test('design check refuses a missing --design, a traversing design path and an absent design file', async t => {
  const target = await workspace(t)
  const missing = designCheck('--workspace', target)
  assert.deepEqual([missing.exit, codes(missing)], [3, ['missing-design']])
  const traversing = designCheck('--workspace', target, ['--design', '../outside.md'])
  assert.deepEqual([traversing.exit, codes(traversing)], [3, ['unsafe-path']])
  const absent = designCheck('--workspace', target, ['--design', 'docs/designs/absent.md'])
  assert.deepEqual([absent.exit, codes(absent)], [2, ['design-unavailable']])
})

const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')

test('an approved design that passes design check passes plan check when units cite its US and NFR lines', async t => {
  const target = await workspace(t)
  assert.equal(designCheck('--workspace', target, ['--design', full, '--require-approved']).exit, 0)
  const bytes = await readFile(join(target, full))
  const lines = bytes.toString('utf8').split('\n')
  const cite = (needle: string) => ({ location: `${full}:${lines.findIndex(line => line.startsWith(needle)) + 1}`, state: { kind: 'sha256', value: sha256(bytes) } })
  const plan = { schemaVersion: 1, title: 'Link preview plan', units: [
    { id: 'U1', title: 'See a preview', core: true, userFacing: false, dependsOn: [], design: [cite('**US-1.'), cite('| NFR-1 |')], boundary: 'server',
      doneWhen: ['A pasted public link shows its title'], evidence: [{ kind: 'check', ref: 'preview test', nonFunctionalTarget: '2 seconds at the 95th percentile' }] },
    { id: 'U2', title: 'Refuse private targets', core: true, userFacing: false, dependsOn: ['U1'], design: [cite('**US-2.'), cite('| NFR-2 |')], boundary: 'server',
      doneWhen: ['No request reaches a private range'], evidence: [{ kind: 'check', ref: 'resolver test' }] }
  ] }
  const scratch = await mkdtemp(join(tmpdir(), 'bstack design plan '))
  t.after(() => rm(scratch, { recursive: true, force: true }))
  await writeFile(join(scratch, 'plan.json'), JSON.stringify(plan))
  const result = spawnSync(process.execPath, [join(root, 'skills/plan/scripts/plan.mjs'), 'plan', 'check', '--workspace', target, '--plan', join(scratch, 'plan.json'), '--json'],
    { encoding: 'utf8', env: { ...process.env, HOME: scratch, XDG_CACHE_HOME: join(scratch, 'cache') } })
  assert.equal(result.status, 0, result.stdout)
  assert.deepEqual(JSON.parse(result.stdout).data.order, ['U1', 'U2'])
})

test('principles resolve from --principles, then BSTACK_DESIGN_PRINCIPLES, then PRINCIPLES.md, CODING_STANDARDS.md or AGENTS.md, then built-in defaults', async t => {
  const target = await workspace(t, { '.bstack/design.json': '{"principles":["docs/team.md"]}\n', 'docs/team.md': '# Team principles\n', 'docs/env.md': '# Env principles\n' })
  const principles = (extra: readonly string[] = [], env: NodeJS.ProcessEnv = {}) => {
    const result = designCheck('--workspace', target, ['--design', full, ...extra], env)
    assert.equal(result.exit, 0, JSON.stringify(result.problems))
    return result.data.principles
  }
  assert.deepEqual(principles(), { source: 'built-in' })
  await writeFile(join(target, 'AGENTS.md'), '# Agents\n')
  assert.deepEqual(principles(), { source: 'target', path: 'AGENTS.md' })
  await writeFile(join(target, 'CODING_STANDARDS.md'), '# Standards\n')
  assert.deepEqual(principles(), { source: 'target', path: 'CODING_STANDARDS.md' })
  await writeFile(join(target, 'PRINCIPLES.md'), '# Principles\n')
  assert.deepEqual(principles(), { source: 'target', path: 'PRINCIPLES.md' })
  assert.deepEqual(principles([], { BSTACK_DESIGN_PRINCIPLES: join(target, 'docs/env.md') }), { source: 'environment', path: 'docs/env.md' })
  assert.deepEqual(principles(['--principles', 'docs/team.md'], { BSTACK_DESIGN_PRINCIPLES: join(target, 'docs/env.md') }), { source: 'option', path: 'docs/team.md' })
  await assert.rejects(access(join(root, 'runtime/schemas/design-config.schema.json')))
})

for (const [name, extra, env, exit, code] of [
  ['a missing --principles path', ['--principles', 'docs/missing.md'], {}, 2, 'principles-unavailable'],
  ['a missing BSTACK_DESIGN_PRINCIPLES path', [], { BSTACK_DESIGN_PRINCIPLES: 'docs/missing.md' }, 2, 'principles-unavailable'],
  ['a traversing --principles path', ['--principles', '../principles.md'], {}, 3, 'unsafe-path'],
  ['a traversing BSTACK_DESIGN_PRINCIPLES path', [], { BSTACK_DESIGN_PRINCIPLES: 'docs/../../principles.md' }, 3, 'unsafe-path']
] as const) {
  test(`design check fails visibly on ${name}`, async t => {
    const result = designCheck('--workspace', await workspace(t), ['--design', full, ...extra], env)
    assert.deepEqual([result.exit, codes(result)], [exit, [code]])
  })
}
