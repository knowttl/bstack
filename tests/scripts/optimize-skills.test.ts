import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, git, runVerification, snapshot } from './discovery-fixture.ts'

function entry(skill: string) {
  return fileURLToPath(new URL(`../../skills/${skill}/scripts/${skill}.mjs`, import.meta.url))
}

async function scratch(t: import('node:test').TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'bstack optimize '))
  t.after(() => rm(directory, { recursive: true, force: true }))
  return directory
}

async function targetState(repo: string) {
  const head = git(repo, 'rev-parse', 'HEAD')
  const status = git(repo, '--no-optional-locks', 'status', '--porcelain', '--ignored')
  return { head, status, files: await snapshot(repo) }
}

for (const [skill, commands] of [
  ['optimize-audit', ['cite-check']],
  ['hill-climb', ['kit check', 'kit prove']]
] as const) {
  test(`${skill} exposes only its documented commands`, () => {
    const help = spawnSync(process.execPath, [entry(skill), '--help'], { encoding: 'utf8' })
    assert.equal(help.status, 0, help.stderr)
    assert.deepEqual(help.stdout.match(/^ {2}\S.*$/gm)?.map(line => line.trim()), commands)
  })
}

test('optimize-audit checks a scratch report against the target without changing it', async t => {
  const repo = build(t, 'py-greeter')
  const directory = await scratch(t)
  const file = join(directory, 'report.json')
  const path = 'greeter/greeting.py'
  const sha256 = createHash('sha256').update(await readFile(join(repo, path))).digest('hex')
  const report = {
    schemaVersion: 1, mode: 'main-thread', host: 'fixture', capabilities: { subagents: false, web: false },
    briefs: [{
      id: 'architecture', scope: [path], findings: 'The greeter builds the response from the supplied name.', limitations: [],
      files: [{ location: `${path}:2`, state: { kind: 'sha256', value: sha256 } }], web: []
    }]
  }
  await writeFile(file, JSON.stringify(report))
  const before = await targetState(repo)
  const result = spawnSync(process.execPath, [entry('optimize-audit'), 'cite-check', '--repo', repo, '--report', file, '--json'],
    { cwd: directory, encoding: 'utf8' })
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.equal(JSON.parse(result.stdout).data.filesChecked, 1)
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), report)
  assert.deepEqual(await targetState(repo), before)
})

const request = 'import sys, urllib.request; print(urllib.request.urlopen(sys.argv[1], timeout=5).read().decode())'
const probe = `from greeter.greeting import greeting
class Name(str):
    normalizations = 0

    def strip(self):
        self.normalizations += 1
        return super().strip()

name = Name(" Ada ")
print(greeting(name))
print(f"normalizations={name.normalizations}")
`
const launch = {
  command: ['python3', '-m', 'greeter.server', '{port}'], ready: { url: 'http://127.0.0.1:{port}/health' },
  readiness: 'The health endpoint answers ok.', teardown: 'Stop the process the run started.'
}
const journey = {
  id: 'greeting', title: 'Named greeting', summary: 'The service returns a greeting for Ada.',
  sourcePaths: ['greeter/**'], subFeatures: [{ id: 'named', description: 'Returns the requested name.' }],
  entryPoints: ['GET /greet?name=Ada'], preconditions: ['The service is healthy.'],
  steps: [{
    label: 'Request a greeting', command: ['python3', '-c', request, 'http://127.0.0.1:{port}/greet?name=Ada'],
    expect: 'The body reads Hello, Ada!', match: '^Hello, Ada!\\s*$'
  }],
  gotchas: ['The process uses a dynamically assigned port.']
}
const measure = {
  ...journey, id: 'normalization', title: 'Name normalization', summary: 'Count normalizations for a padded name.',
  subFeatures: [{ id: 'padded-name', description: 'Normalizes and greets a padded name.' }],
  entryPoints: ['Call greeting(name) with a padded name.'],
  steps: [{
    label: 'Count normalizations', command: ['python3', '-c', probe],
    expect: 'The output includes the greeting and the number of name normalizations.', match: '^Hello, Ada!\\s+normalizations=[0-9]+\\s*$'
  }]
}
const plan = {
  schemaVersion: 1, app: 'greeter', description: 'Check greetings and capture deterministic normalization counts.',
  surface: 'a local HTTP API and its greeting function', isolation: 'Each run uses its own free port and run directory.',
  baseline: ['Python 3 is on PATH.'], launch,
  doctor: { command: ['python3', '-c', request, 'http://127.0.0.1:{port}/health'], asserts: 'The health endpoint answers ok.' },
  drive: { harness: 'Python HTTP request and normalization probe', conventions: ['Run from the clone root.'] },
  evidence: { directory: '.verification/greeter', standards: ['Capture the exact greeting and the operation count.'] },
  cleanup: { notes: ['Keep proof records.'] }, helpers: [], features: [journey, measure]
}

test('hill-climb proves the improved clone and rejects a broken clone while the target stays byte-identical', async t => {
  const repo = build(t, 'py-greeter')
  const directory = await scratch(t)
  const env = { ...process.env, XDG_CACHE_HOME: join(directory, 'cache'), LOCALAPPDATA: join(directory, 'cache') }
  const source = join('greeter', 'greeting.py')
  await writeFile(join(repo, source), 'def greeting(name: str) -> str:\n    name.strip()\n    return f"Hello, {name.strip()}!"\n')
  const planPath = join(directory, 'kit-plan.json')
  await writeFile(planPath, JSON.stringify(plan))
  const scaffold = runVerification('kit scaffold', repo, env, ['--plan', planPath])
  assert.equal(scaffold.exit, 0, JSON.stringify(scaffold))
  const applied = runVerification('apply', repo, env, ['--plan', scaffold.data.path])
  assert.equal(applied.exit, 0, JSON.stringify(applied))
  await writeFile(join(repo, '.gitignore'), 'ignored.txt\n')
  git(repo, 'add', '--all')
  git(repo, 'commit', '-qm', 'chore: add the verification kit')
  await writeFile(join(repo, source), 'def greeting(name: str) -> str:\n    return "Uncommitted target changes"\n')
  await writeFile(join(repo, 'ignored.txt'), 'Local ignored data\n')
  const before = await targetState(repo)

  const clone = (from: string, name: string) => {
    const path = join(directory, name)
    git(directory, 'clone', '--no-hardlinks', '-q', from, path)
    git(path, 'remote', 'remove', 'origin')
    return path
  }
  const run = (args: string[], path: string) => {
    const result = spawnSync(process.execPath, [entry('hill-climb'), ...args, '--repo', path, '--app', 'greeter', '--json'],
      { cwd: directory, env, encoding: 'utf8' })
    assert.equal(result.stderr, '')
    return { exit: result.status, ...JSON.parse(result.stdout) }
  }
  const prove = async (path: string, feature: string, expectedExit: number) => {
    const result = run(['kit', 'prove', '--feature', feature], path)
    assert.equal(result.exit, expectedExit, JSON.stringify(result))
    const record = JSON.parse(await readFile(join(path, result.data.evidenceDirectory, `${feature}.json`), 'utf8'))
    return { result, output: record.steps[0].stdout.trim() as string }
  }

  const baseline = clone(repo, 'baseline')
  const improved = clone(baseline, 'improved')
  const broken = clone(baseline, 'broken')
  await writeFile(join(improved, source), 'def greeting(name: str) -> str:\n    return f"Hello, {name.strip()}!"\n')
  await writeFile(join(broken, source), 'def greeting(name: str) -> str:\n    return f"Hi, {name}!"\n')
  for (const path of [repo, baseline, improved, broken]) {
    const check = run(['kit', 'check'], path)
    assert.equal(check.exit, 0, JSON.stringify(check))
    assert.deepEqual(check.data.features.toSorted(), ['greeting', 'normalization'])
  }
  assert.equal((await prove(baseline, 'greeting', 0)).output, 'Hello, Ada!')
  assert.equal((await prove(improved, 'greeting', 0)).output, 'Hello, Ada!')
  const rejected = await prove(broken, 'greeting', 1)
  assert.equal(rejected.result.problems[0].code, 'step-mismatch')
  assert.equal(rejected.output, 'Hi, Ada!')
  assert.equal((await prove(baseline, 'normalization', 0)).output, 'Hello, Ada!\nnormalizations=2')
  assert.equal((await prove(improved, 'normalization', 0)).output, 'Hello, Ada!\nnormalizations=1')

  assert.deepEqual(await targetState(repo), before)
})
