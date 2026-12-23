import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { emptyRepo, git, runGarden, snapshot } from './discovery-fixture.ts'
import signalsSchema from '../../runtime/schemas/garden-signals.json' with { type: 'json' }

type Cluster = { class: string; count: number; route: string; evidence: { ref: string }[]; prUnit: Record<string, unknown> & { requires: string[] } }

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
    assert.equal(Object.hasOwn(cluster.prUnit, 'maxChangedLines'), false)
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

async function scanClasses(t: import('node:test').TestContext, files: Record<string, string>) {
  const { repo } = await emptyRepo(t)
  await commit(repo, files, 'feat: add modules')
  const result = runGarden('scan', repo)
  const all = [...result.data.clusters, ...result.data.belowThreshold] as Cluster[]
  return (name: string) => all.find(entry => entry.class === name)?.evidence.map(entry => entry.ref) ?? []
}

const goSource = (name: string) => `package tool\n\nfunc ${name}() int { return 1 }\n`
const goTest = (name: string) => `package tool\n\nimport "testing"\n\nfunc Test${name}(t *testing.T) { _ = ${name}() }\n`

test('test-map-gap counts a Go file as tested by any test in its package directory and skips agent skill helpers', async t => {
  const refs = await scanClasses(t, {
    'cmd/tool/alpha.go': goSource('Alpha'),
    'cmd/tool/beta.go': goSource('Beta'),
    'cmd/tool/main_test.go': goTest('Alpha'),
    'cmd/other/gamma.go': goSource('Gamma'),
    'cmd/other/delta.go': goSource('Delta'),
    '.agents/skills/verify/helper.mjs': 'export const helper = 1\n',
    '.agents/skills/verify/other.mjs': 'export const other = 1\n'
  })
  assert.deepEqual(refs('test-map-gap').sort(), ['cmd/other/delta.go:1', 'cmd/other/gamma.go:1'])
})

test('test-map-gap skips go:embed stubs, test helper files, cross-module-tested modules and scripts gate tools', async t => {
  const refs = await scanClasses(t, {
    'src/tested.test.ts': "import { shared } from './shared.ts'\nimport helper from '../lib/helper'\nconst loaded = require('./loaded.cjs')\nexport { shared, helper, loaded }\n",
    'src/shared.ts': 'export const shared = 1\n',
    'lib/helper.ts': 'export default 1\n',
    'src/loaded.cjs': 'module.exports = 1\n',
    'src/orphan.ts': 'export const orphan = 1\n',
    'web/assets.go': 'package web\n\nimport "embed"\n\n//go:embed static/*\nvar Static embed.FS\n',
    'web/real.go': 'package web\n\nfunc Real() int { return 1 }\n',
    'web/embed_func.go': 'package web\n\nimport "embed"\n\n//go:embed note.txt\nvar note string\n\nfunc Note() string { return note }\n',
    'pkg/store_testhelpers.go': goSource('Fixture'),
    'pkg/testutil/builders.go': goSource('Builder'),
    'pkg/testdata/sample.go': goSource('Sample'),
    'pkg/plain.go': goSource('Plain'),
    'scripts/gate-coverage.ts': 'export const gate = 1\n',
    'scripts/check-links.mjs': 'export const check = 1\n',
    'scripts/deploy.ts': 'export const deploy = 1\n'
  })
  assert.deepEqual(refs('test-map-gap').sort(), ['pkg/plain.go:1', 'scripts/deploy.ts:1', 'src/orphan.ts:1', 'web/embed_func.go:1', 'web/real.go:1'])
})

const gardenContract = (garden: object) => JSON.stringify({ schemaVersion: 1, documents: [], scopes: [], rules: [], checks: [], generators: [], acceptanceSources: [], garden })

test('test-map-gap skips paths declared under garden.testHelpers and garden.gateTools in the project contract', async t => {
  const refs = await scanClasses(t, {
    '.bstack/project.json': gardenContract({ testHelpers: ['support/**'], gateTools: ['tooling/*.ts'] }),
    'src/tested.test.ts': "import { shared } from './shared.ts'\nexport { shared }\n",
    'src/shared.ts': 'export const shared = 1\n',
    'support/builders/cart.ts': 'export const cart = 1\n',
    'tooling/audit-links.ts': 'export const audit = 1\n',
    'tooling/nested/audit.ts': 'export const nested = 1\n',
    'src/orphan.ts': 'export const orphan = 1\n'
  })
  assert.deepEqual(refs('test-map-gap').sort(), ['src/orphan.ts:1', 'tooling/nested/audit.ts:1'])
})

test('test-map-gap reports undeclared paths when the project contract has no garden keys', async t => {
  const refs = await scanClasses(t, {
    'src/tested.test.ts': "import { shared } from './shared.ts'\nexport { shared }\n",
    'src/shared.ts': 'export const shared = 1\n',
    'support/builders/cart.ts': 'export const cart = 1\n',
    'tooling/audit-links.ts': 'export const audit = 1\n'
  })
  assert.deepEqual(refs('test-map-gap').sort(), ['support/builders/cart.ts:1', 'tooling/audit-links.ts:1'])
})

test('skipped-test treats a conditional skip in a Go helper function as a helper but keeps unconditional skips in Test functions', async t => {
  const refs = await scanClasses(t, {
    'pkg/helper_test.go': [
      'package pkg', '', 'import "testing"', '',
      'func requireLedger(t testing.TB, ready bool) {',
      '	t.Helper()',
      '	if !ready {',
      '		t.Skip("ledger not ready")',
      '	}',
      '}', '',
      'func requireShelf(t *testing.T, ready bool) {',
      '	if !ready {',
      '		t.Skipf("shelf %s", "missing")',
      '	}',
      '}', '',
      'func (s *suite) needCrate(t *testing.T, ready bool) {',
      '	if !ready { t.Skip("crate") }',
      '}', '',
      'func TestCart(t *testing.T) {',
      '	t.Skip("broken cart")',
      '}', '',
      'func TestShelf(t *testing.T) {',
      '	t.Skipf("broken %s", "shelf")',
      '}', ''
    ].join('\n')
  })
  assert.deepEqual(refs('skipped-test'), ['pkg/helper_test.go:23', 'pkg/helper_test.go:27'])
})

test('skipped-test treats a Go helper skip as conditional when statements sit between the condition and the skip', async t => {
  const refs = await scanClasses(t, {
    'pkg/parcel_test.go': [
      'package pkg', '', 'import "testing"', '',
      'func requireParcel(t testing.TB, ready bool) {',
      '	if !ready {',
      '		t.Helper()',
      '		t.Log("parcel unavailable")',
      '		t.Skip("parcel unavailable")',
      '	}',
      '}', '',
      'func requireSort(t *testing.T, mode string) {',
      '	switch mode {',
      '	case "slow":',
      '		t.Log("slow")',
      '		t.Skipf("mode %s", mode)',
      '	}',
      '}', '',
      'func requireAlways(t testing.TB) {',
      '	t.Helper()',
      '	t.Skip("always")',
      '}', '',
      'func TestParcel(t *testing.T) {',
      '	t.Skip("broken parcel")',
      '}', ''
    ].join('\n')
  })
  assert.deepEqual(refs('skipped-test'), ['pkg/parcel_test.go:23', 'pkg/parcel_test.go:27'])
})

test('skipped-test treats a Go helper skip as conditional when the condition spans several lines', async t => {
  const refs = await scanClasses(t, {
    'orchard_test.go': [
      'package orchard', '', 'import "testing"', '',
      'func requireOrchard(t testing.TB, ready, available bool) {',
      '	if !ready ||',
      '		!available {',
      '		t.Log("orchard unavailable")',
      '		t.Skip("orchard unavailable")',
      '	}',
      '}', '',
      'func requireBasket(t *testing.T, mode string, ready bool) {',
      '	switch {',
      '	case mode == "slow" &&',
      '		ready:',
      '		t.Skip("no")',
      '	}',
      '	if ready &&',
      '		mode != "" {',
      '		t.Log("x")',
      '	}',
      '	t.Skip("always")',
      '}', '',
      'func TestOrchard(t *testing.T) {',
      '	t.Skip("broken orchard")',
      '}', ''
    ].join('\n')
  })
  assert.deepEqual(refs('skipped-test'), ['orchard_test.go:23', 'orchard_test.go:27'])
})

test('test-map-gap resolves relative directory imports to index files', async t => {
  const refs = await scanClasses(t, {
    'tests/widgets.test.ts': "import { cart } from '../src/cart'\nconst ledger = require('../src/ledger')\nimport { shelf } from '../src/shelf/'\nimport { crate } from '../src/crate.ts'\nexport { cart, ledger, shelf, crate }\n",
    'src/cart/index.ts': 'export const cart = 1\n',
    'src/ledger/index.cjs': 'module.exports = 1\n',
    'src/shelf/index.mjs': 'export const shelf = 1\n',
    'src/crate.ts': 'export const crate = 1\n',
    'src/unused/index.js': 'export const unused = 1\n',
    'src/other/index.ts': 'export const other = 1\n'
  })
  assert.deepEqual(refs('test-map-gap').sort(), ['src/other/index.ts:1', 'src/unused/index.js:1'])
})

test('test-map-gap resolves a trailing slash import to the directory index even when a sibling file exists', async t => {
  const refs = await scanClasses(t, {
    'tests/widgets.test.cjs': "const cart = require('../src/cart/')\nmodule.exports = cart\n",
    'src/cart.js': 'module.exports = 1\n',
    'src/cart/index.js': 'module.exports = 2\n',
    'src/other/index.js': 'module.exports = 3\n'
  })
  assert.deepEqual(refs('test-map-gap').sort(), ['src/other/index.js:1'])
})

test('god-file excludes tests and vendored or minified files and cites the largest file first', async t => {
  const lines = (count: number, name: string) => Array.from({ length: count }, (_, index) => `export const ${name}${index} = ${index}\n`).join('')
  const files: Record<string, string> = {
    'src/zeta.ts': lines(520, 'zeta'),
    'src/mid.ts': lines(600, 'mid'),
    'src/top.ts': lines(900, 'top'),
    'src/top.test.ts': lines(2000, 'spec'),
    'tests/bulk.ts': lines(2000, 'bulk'),
    'assets/lib-1.2.min.js': lines(3000, 'lib'),
    'vendor/dep/index.js': lines(3000, 'dep')
  }
  for (let index = 0; index < 12; index++) files[`src/a${index}.ts`] = lines(501, `a${index}`)
  const refs = await scanClasses(t, files)
  assert.equal(refs('god-file')[0], 'src/top.ts:1')
  assert.equal(refs('god-file')[1], 'src/mid.ts:1')
  assert.ok(refs('god-file').every(ref => ref.startsWith('src/') && !ref.includes('.test.')))
})

test('skipped-test ignores environment and executable guards but keeps unconditional skips', async t => {
  const refs = await scanClasses(t, {
    'pkg/guard_test.go': [
      'package pkg', '', 'import ("os"; "os/exec"; "testing")', '',
      'func TestBrowser(t *testing.T) {',
      '\tif _, err := exec.LookPath("chromium"); err != nil {',
      '\t\tt.Skip("browser is required")',
      '\t}',
      '}', '',
      'func TestEnv(t *testing.T) {',
      '\tif os.Getenv("OPT_IN") == "" {',
      '\t\tt.Skip("opt in")',
      '\t}',
      '}', '',
      'func TestBroken(t *testing.T) {',
      '\tt.Skip("broken")',
      '}', ''
    ].join('\n'),
    'tests/guard.test.ts': [
      "import test from 'node:test'",
      "test('needs token', { skip: !process.env.TOKEN }, () => {})",
      "if (!process.env.OPT_IN) test.skip('opt in', () => {})",
      "test.skip('broken', () => {})", ''
    ].join('\n')
  })
  assert.deepEqual(refs('skipped-test').sort(), ['pkg/guard_test.go:18', 'tests/guard.test.ts:4'])
})

test('skipped-test ignores a Go skip behind a two-line environment or executable guard', async t => {
  const refs = await scanClasses(t, {
    'pkg/guard_test.go': [
      'package pkg', '', 'import ("os"; "os/exec"; "testing")', '',
      'func TestBrowser(t *testing.T) {',
      '\t_, err := exec.LookPath("chromium")',
      '\tif err != nil {',
      '\t\tt.Skip("browser is required")',
      '\t}',
      '}', '',
      'func TestEnv(t *testing.T) {',
      '\topt := os.Getenv("OPT_IN")',
      '\tif opt == "" {',
      '\t\tt.Skip("opt in")',
      '\t}',
      '}', '',
      'func TestBroken(t *testing.T) {',
      '\tready := true',
      '\tif ready {',
      '\t\tt.Skip("broken")',
      '\t}',
      '}', ''
    ].join('\n')
  })
  assert.deepEqual(refs('skipped-test'), ['pkg/guard_test.go:22'])
})

test('skipped-test ignores skip calls inside raw strings and quoted strings', async t => {
  const refs = await scanClasses(t, {
    'pkg/fixture_test.go': [
      'package pkg', '', 'import "testing"', '',
      'func TestFixture(t *testing.T) {',
      '\tsource := `package fixture',
      '',
      'func TestInner(t *testing.T) {',
      '\tt.Skip("skipped after the fix")',
      '}`',
      '\t_ = source',
      '\tquoted := "t.Skip(\\"x\\")"',
      '\t_ = quoted',
      '\tt.Skip("real")',
      '}', ''
    ].join('\n'),
    'tests/fixture.test.ts': [
      "import test from 'node:test'",
      'const body = `',
      "test.skip('inner', () => {})",
      '`',
      "test.skip('real', () => {})", ''
    ].join('\n')
  })
  assert.deepEqual(refs('skipped-test').sort(), ['pkg/fixture_test.go:14', 'tests/fixture.test.ts:5'])
})

test('todo and workaround markers are not mined from Markdown prose', async t => {
  const refs = await scanClasses(t, {
    'README.md': '# Tool\n\n<!-- TODO: expand this -->\n- # TODO list of the node runner\n',
    'docs/guide.md': '# Guide\n\n<!-- HACK: prose -->\n',
    'src/a.ts': '// TODO: real\nexport const a = 1\n',
    'src/b.ts': '// TODO: real too\nexport const b = 1\n'
  })
  assert.deepEqual(refs('todo').sort(), ['src/a.ts:1', 'src/b.ts:1'])
  assert.deepEqual(refs('workaround'), [])
})

test('extra signals accept the review-limit, retired-check, head-mismatch and merge-conflict classes with their routes', async t => {
  const { directory, repo } = await emptyRepo(t)
  await commit(repo, { 'src/a.ts': 'export const a = 1\n' }, 'feat: add module')
  const extra = join(directory, 'signals.json')
  const expected: Record<string, string> = {
    'review-limit-hold': '/verification correct',
    'retired-local-check-failure': '/maintenance sweep',
    'pr-head-mismatch-race': '/verification correct',
    'merge-conflict': '/verification correct'
  }
  await writeFile(extra, JSON.stringify({ findings: Object.keys(expected).flatMap(name => [
    { class: name, ref: 'src/a.ts:1', note: 'synthetic' },
    { class: name, ref: 'src/a.ts:2', note: 'synthetic' }
  ]) }))
  const result = runGarden('scan', repo, process.env, ['--extra-signals', extra])
  assert.equal(result.exit, 0)
  assert.deepEqual(Object.fromEntries(result.data.clusters.map((cluster: Cluster) => [cluster.class, [cluster.count, cluster.route]])),
    Object.fromEntries(Object.entries(expected).map(([name, route]) => [name, [2, route]])))
})

test('skipped-test ignores Python decorators inside triple-quoted strings but keeps real ones', async t => {
  for (const quote of ['"""', "'''"]) {
    const refs = await scanClasses(t, {
      'tests/test_fixture.py': [
        `source = ${quote}`,
        '@pytest.mark.skip(reason="example one")',
        'def test_inner_one(): pass',
        '@pytest.mark.skip(reason="example two")',
        'def test_inner_two(): pass',
        quote,
        '@pytest.mark.skip(reason="real")',
        'def test_outer():',
        '    assert source', ''
      ].join('\n')
    })
    assert.deepEqual(refs('skipped-test'), ['tests/test_fixture.py:7'])
  }
})

test('skipped-test ignores triple quotes inside Python comments', async t => {
  const refs = await scanClasses(t, {
    'tests/test_fixture.py': [
      '# docs use """ for examples',
      'source = """',
      '@pytest.mark.skip(reason="example one")',
      'def test_inner_one(): pass',
      '@pytest.mark.skip(reason="example two")',
      'def test_inner_two(): pass',
      '"""', ''
    ].join('\n')
  })
  assert.deepEqual(refs('skipped-test'), [])
})

test('skipped-test ignores triple quotes inside ordinary Python strings', async t => {
  for (const delimiter of [`'"""'`, `"'''"`, `r'"""'`, `'a\\'"""'`]) {
    const refs = await scanClasses(t, {
      'tests/test_fixture.py': [
        `delimiter = ${delimiter}`,
        '@pytest.mark.skip(reason="real one")',
        'def test_one(): pass',
        '@pytest.mark.skip(reason="real two")',
        'def test_two(): pass', ''
      ].join('\n')
    })
    assert.deepEqual(refs('skipped-test'), ['tests/test_fixture.py:2', 'tests/test_fixture.py:4'])
  }
})

type Unit = { id: string; class: string; route: string; files: string[]; findings: { class: string; ref: string }[]
  proof: { before: string; after: string }; keepList: string[]; blockers: { file: string; reason: string }[] }

async function unitFixture(t: import('node:test').TestContext) {
  const { repo } = await emptyRepo(t)
  const many = Object.fromEntries(Array.from({ length: 10 }, (_, index) => [`src/wide/m${index}.ts`, `// HACK: shim ${index}\nexport const m${index} = ${index}\n`]))
  await commit(repo, {
    'package.json': JSON.stringify({ name: 'fixture', main: 'src/api/entry.ts' }),
    'src/api/entry.ts': '// HACK: keep the old shape\nexport const entry = 1\n',
    'src/api/index.ts': '// WORKAROUND: re-export for callers\nexport * from "./entry.ts"\n',
    'src/big.ts': godFile('big'),
    'src/other/huge.ts': godFile('huge'),
    'tests/big.test.ts': "import test from 'node:test'\ntest.skip('big flakes', () => {})\n",
    'tests/huge.test.ts': "import test from 'node:test'\ntest.skip('huge flakes', () => {})\n",
    ...many
  }, 'feat: add modules')
  return { repo, result: runGarden('scan', repo) }
}

test('clusters are also grouped into bounded units whose file scopes never overlap', async t => {
  const { result } = await unitFixture(t)
  assert.equal(result.exit, 0)
  const units: Unit[] = result.data.units
  assert.ok(units.length >= 4)
  const owned = units.flatMap(unit => unit.files)
  assert.equal(new Set(owned).size, owned.length)
  for (const unit of units) {
    assert.ok(unit.files.length >= 1 && unit.files.length <= 8, `${unit.id} holds ${unit.files.length} files`)
    assert.ok(unit.findings.length >= 1)
    for (const finding of unit.findings) assert.ok(unit.files.includes(finding.ref.replace(/:\d+$/, '')), `${finding.ref} lies outside ${unit.id}`)
    assert.equal(typeof unit.proof.before, 'string')
    assert.equal(typeof unit.proof.after, 'string')
    assert.ok(unit.proof.before.length > 0 && unit.proof.after.length > 0)
    assert.ok(Array.isArray(unit.keepList) && Array.isArray(unit.blockers))
  }
  const wide = units.filter(unit => unit.files.some(file => file.startsWith('src/wide/')))
  assert.equal(wide.flatMap(unit => unit.files).filter(file => file.startsWith('src/wide/')).length, 10)
  assert.ok(wide.length >= 2)
})

test('a unit lists the tests to keep and flags public entry points as compatibility blockers', async t => {
  const { result } = await unitFixture(t)
  const units: Unit[] = result.data.units
  const api = units.find(unit => unit.files.includes('src/api/entry.ts'))!
  assert.deepEqual(api.blockers.map(blocker => blocker.file).sort(), ['src/api/entry.ts', 'src/api/index.ts'].filter(file => api.files.includes(file)))
  assert.ok(api.blockers.some(blocker => blocker.file === 'src/api/entry.ts' && /package\.json/.test(blocker.reason)))
  const skipUnit = units.find(unit => unit.class === 'skipped-test')!
  assert.deepEqual(skipUnit.blockers, [])
  const god = units.find(unit => unit.files.includes('src/big.ts'))!
  assert.ok(god.keepList.includes('tests/big.test.ts'))
  assert.equal(god.keepList.includes('tests/huge.test.ts'), false)
})

test('default scan clusters stay a valid garden-signals.json feed and the setting maxChangedLines is gone', async t => {
  const { repo, directory } = await (async () => { const fixture = await emptyRepo(t); return { ...fixture } })()
  await commit(repo, {
    'src/a.ts': '// HACK: one\nexport const a = 1\n',
    'src/b.ts': '// HACK: two\nexport const b = 1\n'
  }, 'feat: add modules')
  const result = runGarden('scan', repo)
  const feed = { findings: result.data.clusters.flatMap((cluster: Cluster) => cluster.evidence) }
  assert.ok(feed.findings.length >= 2)
  const finding = signalsSchema.properties.findings.items
  for (const entry of feed.findings) {
    for (const key of finding.required) assert.ok(Object.hasOwn(entry, key), `missing ${key}`)
    assert.ok(finding.properties.class.enum.includes(entry.class))
    assert.match(entry.ref, new RegExp(finding.properties.ref.pattern))
  }
  const file = join(directory, 'feed.json')
  await writeFile(file, JSON.stringify(feed))
  const replay = runGarden('scan', repo, process.env, ['--extra-signals', file])
  assert.equal(replay.exit, 0)
  assert.deepEqual(replay.data.clusters.map((cluster: Cluster) => [cluster.class, cluster.count]), result.data.clusters.map((cluster: Cluster) => [cluster.class, cluster.count]))
  assert.equal(JSON.stringify(result.data).includes('maxChangedLines'), false)
  for (const source of ['runtime/scripts/commands/garden-scan.ts', 'runtime/scripts/commands/garden-scan.contract.md', 'skills/garden/scripts/garden.mjs', 'skills/garden/SKILL.md']) {
    assert.equal((await readFile(source, 'utf8')).includes('maxChangedLines'), false, source)
  }
})

test('the three lenses load only through the garden Load when table and bstack-mode routes improvement requests to garden', async () => {
  const skill = await readFile('skills/garden/SKILL.md', 'utf8')
  const table = skill.slice(skill.indexOf('## Load when'), skill.indexOf('## Write rules'))
  for (const lens of ['dead-code', 'simplify', 'polish']) {
    assert.ok(table.includes(`\`references/${lens}.md\``), lens)
    assert.equal(skill.replace(table, '').includes(`references/${lens}.md`), false, lens)
    assert.match(await readFile(`skills/garden/references/${lens}.md`, 'utf8'), /sorrycc/)
  }
  const router = await readFile('skills/bstack-mode/SKILL.md', 'utf8')
  assert.match(router, /prune dead code, simplify[^|]*\| `\/garden` \|/)
})

test('the sorrycc skills are attributed under the MIT licence and pinned with hashes', async () => {
  const notice = await readFile('NOTICE', 'utf8')
  assert.match(notice, /github\.com\/sorrycc\/skills \| [0-9a-f]{40} \|/)
  assert.match(notice, /MIT licence, copyright \(c\) 2026 sorrycc/)
  assert.match(await readFile('upstream/sorrycc-skills/LICENSE', 'utf8'), /^MIT License/)
  const sources = JSON.parse(await readFile('upstream/sources.json', 'utf8')) as { name: string; files: string[]; sha256: Record<string, string> }[]
  const source = sources.find(entry => entry.name === 'sorrycc-skills')!
  for (const file of ['LICENSE', 'skills/prune-dead/SKILL.md', 'skills/prune-complexity/SKILL.md', 'skills/go-better/SKILL.md']) {
    assert.match(source.sha256[file], /^[0-9a-f]{64}$/, file)
    assert.ok(source.files.includes(file), file)
  }
})

test('a unit keeps every test that imports a file in its scope under any name', async t => {
  const { repo } = await emptyRepo(t)
  await commit(repo, {
    'src/alpha.ts': godFile('alpha'),
    'src/beta.ts': godFile('beta'),
    'tests/public-api.test.ts': "import test from 'node:test'\nimport { alpha0 } from '../src/alpha.ts'\nimport { beta0 } from '../src/beta.ts'\ntest('api', () => { alpha0 + beta0 })\n",
    'tests/unrelated.test.ts': "import test from 'node:test'\ntest('other', () => {})\n"
  }, 'feat: add modules')
  const units: Unit[] = runGarden('scan', repo).data.units
  const unit = units.find(entry => entry.class === 'god-file')!
  assert.deepEqual(unit.files, ['src/alpha.ts', 'src/beta.ts'])
  assert.deepEqual(unit.keepList, ['tests/public-api.test.ts'])
})

async function datedCommit(repo: string, files: Record<string, string>, subject: string, date: string) {
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(repo, path)), { recursive: true })
    await writeFile(join(repo, path), text)
  }
  git(repo, 'add', '.')
  const env = { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date }
  const { spawnSync } = await import('node:child_process')
  const result = spawnSync('git', ['-C', repo, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-qm', subject], { encoding: 'utf8', env })
  assert.equal(result.status, 0, result.stderr)
}

test('patch-churn clusters repeatedly patched code files, routes them to architecture and respects --since', async t => {
  const { repo } = await emptyRepo(t)
  const oldDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()
  const recentOne = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString()
  const recentTwo = new Date(Date.now() - 1 * 24 * 60 * 60 * 1000).toISOString()
  await datedCommit(repo, {
    'src/old.ts': 'export const old = 1\n',
    'src/billing/a.ts': 'export const a = 1\n',
    'src/billing/b.ts': 'export const b = 1\n',
    'src/billing/generated.mjs': '// Generated by scripts/build.ts. Do not edit.\nexport const gen = 1\n',
    'tests/a.test.ts': "import { a } from '../src/billing/a.ts'\nexport { a }\n",
    'tests/b.test.ts': "import { b } from '../src/billing/b.ts'\nexport { b }\n",
    'tests/old.test.ts': "import { old } from '../src/old.ts'\nexport { old }\n"
  }, 'feat: seed modules', oldDate)
  await datedCommit(repo, { 'src/old.ts': 'export const old = 2\n' }, 'fix: old patch one', oldDate)
  await datedCommit(repo, { 'src/old.ts': 'export const old = 3\n' }, 'fix: old patch two', oldDate)
  await datedCommit(repo, { 'src/billing/a.ts': 'export const a = 2\n', 'src/billing/generated.mjs': '// Generated by scripts/build.ts. Do not edit.\nexport const gen = 2\n' }, 'fix(billing): first patch on a', recentOne)
  await datedCommit(repo, { 'src/billing/a.ts': 'export const a = 3\n', 'src/billing/generated.mjs': '// Generated by scripts/build.ts. Do not edit.\nexport const gen = 3\n' }, 'fix(billing): second patch on a', recentTwo)

  const single = runGarden('scan', repo, process.env, ['--since', '7d'])
  assert.equal(single.exit, 0, JSON.stringify(single))
  assert.equal(single.data.status, 'no-action')
  const below = single.data.belowThreshold.find((entry: { class: string }) => entry.class === 'patch-churn')
  assert.ok(below, JSON.stringify(single.data.belowThreshold))
  assert.equal(below.highSeverity, true)
  assert.equal(below.route, '/architecture')
  assert.deepEqual(below.evidence.map((entry: { ref: string }) => entry.ref), ['src/billing/a.ts:1'])

  await datedCommit(repo, { 'src/billing/b.ts': 'export const b = 2\n' }, 'hotfix: first patch on b', recentOne)
  await datedCommit(repo, { 'src/billing/b.ts': 'export const b = 3\n' }, 'patch: second patch on b', recentTwo)

  const clustered = runGarden('scan', repo, process.env, ['--since', '7d'])
  assert.equal(clustered.exit, 0, JSON.stringify(clustered))
  assert.equal(clustered.data.status, 'action')
  const cluster = clustered.data.clusters.find((entry: Cluster) => entry.class === 'patch-churn')
  assert.ok(cluster, JSON.stringify(clustered.data.clusters))
  assert.equal(cluster.route, '/architecture')
  assert.deepEqual(cluster.evidence.map((entry: { ref: string }) => entry.ref).sort(), ['src/billing/a.ts:1', 'src/billing/b.ts:1'])
  const unit = clustered.data.units.find((entry: Unit) => entry.class === 'patch-churn')
  assert.ok(unit, JSON.stringify(clustered.data.units))
  assert.deepEqual(unit.files, ['src/billing/a.ts', 'src/billing/b.ts'])
  assert.deepEqual(unit.keepList, ['tests/a.test.ts', 'tests/b.test.ts'])

  const fullHistory = runGarden('scan', repo)
  assert.equal(fullHistory.exit, 0)
  const fullCluster = fullHistory.data.clusters.find((entry: Cluster) => entry.class === 'patch-churn')
  assert.equal(fullCluster.count, 3)

  const invalid = runGarden('scan', repo, process.env, ['--since', '0d'])
  assert.equal(invalid.exit, 3)
  assert.equal(invalid.problems[0].code, 'invalid-since')
})
