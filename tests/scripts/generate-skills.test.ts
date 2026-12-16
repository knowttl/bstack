import test from 'node:test'
import assert from 'node:assert/strict'
import { cp, mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

const registry = `export const commands = {
  alpha: { module: './commands/alpha.ts', options: [], help: 'Report the shared schema.\\nUsage: {entry} alpha --json' },
  beta: { module: './commands/beta.ts', options: [], help: 'Report beta.\\nUsage: {entry} beta --json' }
}
`
const skills = {
  one: { commands: ['alpha'], schemas: ['plan.json'], assets: [] },
  two: { commands: ['alpha', 'beta'], schemas: ['plan.json'], assets: ['pic.txt'], references: ['guide.md'] }
}

async function sandbox(t: import('node:test').TestContext, files = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'bstack skills é '))
  t.after(() => rm(directory, { recursive: true, force: true }))
  await mkdir(join(directory, 'scripts/lib'), { recursive: true })
  for (const file of ['scripts/generate-skills.ts', 'scripts/lib/bundle.ts']) await cp(join(root, file), join(directory, file))
  await symlink(join(root, 'node_modules'), join(directory, 'node_modules'), 'junction')
  const runtime = {
    'scripts/commands.ts': registry,
    'scripts/commands/alpha.ts': "import { readFile } from 'node:fs/promises'\nexport async function run() { return { data: { schema: await readFile(new URL('../../schemas/plan.json', import.meta.url), 'utf8') } } }\n",
    'scripts/commands/beta.ts': "export async function run() { return { data: { beta: true } } }\n",
    'schemas/plan.json': '{"title":"plan"}\n',
    'assets/pic.txt': 'picture\n',
    'references/guide.md': '# Guide\n',
    'skills.json': JSON.stringify(skills),
    ...files
  }
  for (const file of ['scripts/dispatch.ts', 'scripts/lib/args.ts', 'scripts/lib/result.ts']) {
    await mkdir(dirname(join(directory, 'runtime', file)), { recursive: true })
    await cp(join(root, 'runtime', file), join(directory, 'runtime', file))
  }
  for (const [file, text] of Object.entries(runtime)) {
    await mkdir(dirname(join(directory, 'runtime', file)), { recursive: true })
    await writeFile(join(directory, 'runtime', file), text)
  }
  return directory
}

function generate(directory: string, ...args: readonly string[]) {
  return spawnSync(process.execPath, [join(directory, 'scripts', 'generate-skills.ts'), ...args], { encoding: 'utf8', cwd: tmpdir() })
}

function entry(directory: string, skill: string, ...args: readonly string[]) {
  return spawnSync(process.execPath, [join(directory, 'skills', skill, 'scripts', `${skill}.mjs`), ...args], { encoding: 'utf8', cwd: tmpdir() })
}

test('a generated skill folder runs its commands from wherever it is installed', async t => {
  const directory = await sandbox(t)
  assert.equal(generate(directory).status, 0)
  const installed = join(directory, 'elsewhere')
  await mkdir(installed)
  await rename(join(directory, 'skills/two'), join(installed, 'two'))
  const result = spawnSync(process.execPath, [join(installed, 'two/scripts/two.mjs'), 'alpha', '--repo', directory, '--json'], { encoding: 'utf8', cwd: tmpdir() })
  assert.equal(result.status, 0, result.stderr)
  assert.equal(JSON.parse(result.stdout).data.schema, '{"title":"plan"}\n')
  assert.equal(await readFile(join(installed, 'two/assets/pic.txt'), 'utf8'), 'picture\n')
})

test('a skill ships only its own commands', async t => {
  const directory = await sandbox(t)
  assert.equal(generate(directory).status, 0)
  assert.equal(entry(directory, 'two', 'beta', '--repo', directory, '--json').status, 0)
  const missing = entry(directory, 'one', 'beta', '--repo', directory, '--json')
  assert.equal(missing.status, 3)
  assert.match(missing.stdout, /Unknown or not implemented yet: beta/)
})

test('help names the skill entry file', async t => {
  const directory = await sandbox(t)
  assert.equal(generate(directory).status, 0)
  assert.match(entry(directory, 'one', 'alpha', '--help').stdout, /Usage: one\.mjs alpha --json/)
  assert.match(entry(directory, 'two', '--help').stdout, /node skills\/two\/scripts\/two\.mjs <command>[\s\S]*alpha\n {2}beta/)
})

test('check passes after generation and writes nothing', async t => {
  const directory = await sandbox(t)
  assert.equal(generate(directory, '--check').status, 1)
  assert.equal(await readdir(join(directory, 'skills')).catch(error => error.code), 'ENOENT')
  assert.equal(generate(directory).status, 0)
  const checked = generate(directory, '--check')
  assert.equal(checked.status, 0, checked.stderr)
  assert.match(checked.stdout, /Checked 6 files in 2 skills/)
})

for (const [name, mutate, message] of [
  ['edited entry file', (directory: string) => writeFile(join(directory, 'skills/one/scripts/one.mjs'), 'local edit'), /skills\/one\/scripts\/one\.mjs is stale/],
  ['removed schema copy', (directory: string) => rm(join(directory, 'skills/two/schemas/plan.json')), /skills\/two\/schemas\/plan\.json is missing/],
  ['edited asset copy', (directory: string) => writeFile(join(directory, 'skills/two/assets/pic.txt'), 'local edit'), /skills\/two\/assets\/pic\.txt is stale/],
  ['edited reference copy', (directory: string) => writeFile(join(directory, 'skills/two/references/guide.md'), 'local edit'), /skills\/two\/references\/guide\.md is stale/],
  ['leftover schema', (directory: string) => writeFile(join(directory, 'skills/one/schemas/old.json'), '{}'), /skills\/one\/schemas\/old\.json is not listed for one/],
  ['leftover asset', (directory: string) => writeFile(join(directory, 'skills/two/assets/old.txt'), 'old'), /skills\/two\/assets\/old\.txt is not listed for two/]
] satisfies [unknown, unknown, unknown][]) {
  test(`check fails for ${name} and a regeneration repairs it`, async t => {
    const directory = await sandbox(t)
    assert.equal(generate(directory).status, 0)
    await mutate(directory)
    const result = generate(directory, '--check')
    assert.equal(result.status, 1)
    assert.match(result.stderr, message)
    assert.equal(generate(directory).status, 0)
    assert.equal(generate(directory, '--check').status, 0)
  })
}

test('a skill keeps its own authored references beside the shared copies', async t => {
  const directory = await sandbox(t)
  assert.equal(generate(directory).status, 0)
  await writeFile(join(directory, 'skills/two/references/own.md'), '# Own\n')
  assert.equal(generate(directory, '--check').status, 0)
  assert.equal(generate(directory).status, 0)
  assert.equal(await readFile(join(directory, 'skills/two/references/own.md'), 'utf8'), '# Own\n')
})

test('declared subfolder references are copied and removed when unlisted', async t => {
  const leaf = 'references/principles/measure.md'
  const bytes = Buffer.from('# Choose a measure\n\nName the deciding observation.\n')
  const directory = await sandbox(t, {
    [leaf]: bytes,
    'skills.json': JSON.stringify({ ...skills, two: { ...skills.two, references: [...skills.two.references, 'principles/measure.md'] } })
  })
  const copied = join(directory, 'skills/two', leaf)
  const ownReference = join(directory, 'skills/two/references/own.md')
  const authored = '# Skill-owned reference\n'

  const initial = generate(directory)
  assert.equal(initial.status, 0, initial.stdout + initial.stderr)
  assert.deepEqual(await readFile(copied), bytes)
  await writeFile(ownReference, authored)

  await writeFile(join(directory, 'runtime/skills.json'), JSON.stringify(skills))
  const check = generate(directory, '--check')
  assert.equal(check.status, 1, check.stdout + check.stderr)
  assert.match(check.stderr, /skills\/two\/references\/principles\/measure\.md is not listed for two/)
  assert.deepEqual(await readFile(copied), bytes)

  const regenerated = generate(directory)
  assert.equal(regenerated.status, 0, regenerated.stdout + regenerated.stderr)
  await assert.rejects(readFile(copied), { code: 'ENOENT' })
  assert.equal(await readFile(ownReference, 'utf8'), authored)
  const clean = generate(directory, '--check')
  assert.equal(clean.status, 0, clean.stdout + clean.stderr)
})

test('editing one command makes only the skills that ship it stale', async t => {
  const directory = await sandbox(t)
  assert.equal(generate(directory).status, 0)
  await writeFile(join(directory, 'runtime/scripts/commands/beta.ts'), 'export async function run() { return { data: { beta: false } } }\n')
  const result = generate(directory, '--check')
  assert.match(result.stderr, /skills\/two\/scripts\/two\.mjs is stale/)
  assert.doesNotMatch(result.stderr, /skills\/one\//)
})

for (const [name, files, message] of [
  ['a command the registry lacks', { 'skills.json': JSON.stringify({ one: { ...skills.one, commands: ['gamma'] } }) }, /one lists commands missing from runtime\/scripts\/commands\.ts: gamma/],
  ['a schema runtime lacks', { 'skills.json': JSON.stringify({ one: { ...skills.one, schemas: ['gone.json'] } }) }, /one lists schemas\/gone\.json, which is missing from runtime\/schemas/],
  ['an import outside runtime', { '../outside.mjs': 'export const value = 1\n', 'scripts/commands/beta.ts': "import { value } from '../../../outside.mjs'\nexport async function run() { return { data: { value } } }\n" }, /two bundles files outside runtime\/: outside\.mjs/],
  ['a resource URL in another shape', { 'scripts/commands/beta.ts': "export async function run() { return { data: { here: import.meta.url } } }\n" }, /runtime\/scripts\/commands\/beta\.ts must use import\.meta only as new URL/]
] satisfies [unknown, unknown, unknown][]) {
  for (const args of [[], ['--check']]) {
    test(`${args.length ? 'check' : 'generation'} refuses ${name} before writing`, async t => {
      const directory = await sandbox(t, files)
      const result = generate(directory, ...args)
      assert.equal(result.status, 1)
      assert.match(result.stderr, message)
      assert.equal(await readdir(join(directory, 'skills')).catch(error => error.code), 'ENOENT')
    })
  }
}

test('committed skill files match the shared runtime source', () => {
  const result = spawnSync(process.execPath, [join(root, 'scripts', 'generate-skills.ts'), '--check'], { encoding: 'utf8', cwd: tmpdir() })
  assert.equal(result.status, 0, result.stderr)
})

test('bundled YAML passes package policy and preserves alias serialization', async t => {
  const directory = await sandbox(t, {
    'scripts/commands/alpha.ts': "import { stringify } from 'yaml'\nexport async function run() { const shared = { value: 1 }; return { data: { yaml: stringify({ first: shared, second: shared }) } } }\n"
  })
  await rm(join(directory, 'node_modules'))
  await mkdir(join(directory, 'node_modules'))
  await symlink(join(root, 'node_modules/esbuild'), join(directory, 'node_modules/esbuild'), 'junction')
  await cp(join(root, 'node_modules/yaml'), join(directory, 'node_modules/yaml'), { recursive: true })
  const generated = generate(directory)
  assert.equal(generated.status, 0, generated.stdout + generated.stderr)
  await cp(join(root, 'tests/package-check/valid'), join(directory, 'skills/one'), { recursive: true })
  const checked = spawnSync(process.execPath, [join(root, 'scripts/check-package.mjs'), '--skill', join(directory, 'skills/one')], { encoding: 'utf8' })
  assert.equal(checked.status, 0, checked.stdout + checked.stderr)
  const result = entry(directory, 'one', 'alpha', '--repo', directory, '--json')
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.equal(JSON.parse(result.stdout).data.yaml, 'first: &a1\n  value: 1\nsecond: *a1\n')
})

test('bundled smol-toml parses a config and any other node_modules import is rejected', async t => {
  const directory = await sandbox(t, {
    'scripts/commands/alpha.ts': "import { parse } from 'smol-toml'\nexport async function run() { return { data: { toml: parse('[tools]\\nnode = \"24.14.0\"\\n') } } }\n"
  })
  await rm(join(directory, 'node_modules'))
  await mkdir(join(directory, 'node_modules'))
  await symlink(join(root, 'node_modules/esbuild'), join(directory, 'node_modules/esbuild'), 'junction')
  await cp(join(root, 'node_modules/smol-toml'), join(directory, 'node_modules/smol-toml'), { recursive: true })
  const generated = generate(directory)
  assert.equal(generated.status, 0, generated.stdout + generated.stderr)
  const result = entry(directory, 'one', 'alpha', '--repo', directory, '--json')
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.deepEqual(JSON.parse(result.stdout).data.toml, { tools: { node: '24.14.0' } })
  await cp(join(root, 'node_modules/acorn'), join(directory, 'node_modules/acorn'), { recursive: true })
  await writeFile(join(directory, 'runtime/scripts/commands/alpha.ts'), "import { parse } from 'acorn'\nexport async function run() { return { data: { parse: typeof parse } } }\n")
  const rejected = generate(directory)
  assert.equal(rejected.status, 1)
  assert.match(rejected.stderr, /one bundles files outside runtime\/: node_modules\/acorn\//)
})
