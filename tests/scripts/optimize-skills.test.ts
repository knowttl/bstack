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

test('optimize-audit checks a multi-offender scratch report with web citations against the target without changing it', async t => {
  const repo = build(t, 'py-greeter')
  const directory = await scratch(t)
  const file = join(directory, 'report.json')
  const greetingPath = 'greeter/greeting.py'
  const serverPath = 'greeter/server.py'
  const greetingSha = createHash('sha256').update(await readFile(join(repo, greetingPath))).digest('hex')
  const serverSha = createHash('sha256').update(await readFile(join(repo, serverPath))).digest('hex')
  const report = {
    schemaVersion: 1, mode: 'subagents', host: 'fixture', capabilities: { subagents: true, web: true },
    briefs: [
      {
        id: 'architecture',
        scope: [greetingPath, serverPath],
        findings: 'Offender 1 (greeting normalization) strips the name twice; Offender 2 (HTTP handler) parses query parameters per request.',
        limitations: [],
        files: [
          { location: `${greetingPath}:2`, state: { kind: 'sha256', value: greetingSha } },
          { location: `${serverPath}:1`, state: { kind: 'sha256', value: serverSha } }
        ],
        web: []
      },
      {
        id: 'outside',
        scope: ['SOTA string normalization and HTTP query parsing'],
        findings: 'Single-pass normalization eliminates duplicate string allocation.',
        limitations: [],
        files: [],
        web: [{ url: 'https://docs.python.org/3/library/stdtypes.html', readDate: '2026-11-29', verification: 'verified' }]
      }
    ]
  }
  await writeFile(file, JSON.stringify(report))
  const before = await targetState(repo)
  const result = spawnSync(process.execPath, [entry('optimize-audit'), 'cite-check', '--repo', repo, '--report', file, '--json'],
    { cwd: directory, encoding: 'utf8' })
  assert.equal(result.status, 0, result.stdout + result.stderr)
  const parsed = JSON.parse(result.stdout)
  assert.equal(parsed.data.filesChecked, 2)
  assert.equal(parsed.data.webRecorded, 1)
  assert.equal(parsed.data.webVerifiedByChecker, false)
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), report)
  const duplicateFile = join(directory, 'duplicate.json')
  await writeFile(duplicateFile, JSON.stringify({ ...report, briefs: [report.briefs[0], report.briefs[0]] }))
  const duplicate = spawnSync(process.execPath, [entry('optimize-audit'), 'cite-check', '--repo', repo, '--report', duplicateFile, '--json'],
    { cwd: directory, encoding: 'utf8' })
  assert.notEqual(duplicate.status, 0)
  assert.equal(JSON.parse(duplicate.stdout).problems[0].code, 'duplicate-id')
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
const longOutputProbe = `import pathlib, sys
from greeter.greeting import greeting
payload = greeting("Ada") + "\\nmetric=42\\n" + ("x" * 70000) + "\\n"
pathlib.Path(sys.argv[1]).write_text(payload, encoding="utf-8")
sys.stdout.write(payload)
`
const longOutput = {
  ...journey, id: 'long-output', title: 'Long output stream', summary: 'Emit more than 65,536 characters and save the full stream as an artifact.',
  subFeatures: [{ id: 'full-artifact', description: 'Persists full output beyond the proof-record tail limit.' }],
  entryPoints: ['Write the full greeting stream to an artifact under {evidenceDir}.'],
  steps: [{
    label: 'Capture full output stream', command: ['python3', '-c', longOutputProbe, '{evidenceDir}/stream.txt'],
    expect: 'The stream ends with the shared suffix and writes stream.txt.', match: 'x{100}\\s*$',
    artifacts: ['{evidenceDir}/stream.txt']
  }]
}
const plan = {
  schemaVersion: 1, app: 'greeter', description: 'Check greetings and capture deterministic normalization counts.',
  surface: 'a local HTTP API and its greeting function', isolation: 'Each run uses its own free port and run directory.',
  baseline: ['Python 3 is on PATH.'], launch,
  doctor: { command: ['python3', '-c', request, 'http://127.0.0.1:{port}/health'], asserts: 'The health endpoint answers ok.' },
  drive: { harness: 'Python HTTP request and normalization probe', conventions: ['Run from the clone root.'] },
  evidence: { directory: '.verification/greeter', standards: ['Capture the exact greeting and the operation count.'] },
  cleanup: { notes: ['Keep proof records.'] }, helpers: [], features: [journey, measure, longOutput]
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
    assert.deepEqual(check.data.features.toSorted(), ['greeting', 'long-output', 'normalization'])
  }
  assert.equal((await prove(baseline, 'greeting', 0)).output, 'Hello, Ada!')
  assert.equal((await prove(improved, 'greeting', 0)).output, 'Hello, Ada!')
  const rejected = await prove(broken, 'greeting', 1)
  assert.equal(rejected.result.problems[0].code, 'step-mismatch')
  assert.equal(rejected.output, 'Hi, Ada!')
  assert.equal((await prove(baseline, 'normalization', 0)).output, 'Hello, Ada!\nnormalizations=2')
  assert.equal((await prove(improved, 'normalization', 0)).output, 'Hello, Ada!\nnormalizations=1')

  const baseLong = await prove(baseline, 'long-output', 0)
  const brokenLong = await prove(broken, 'long-output', 0)
  const baseRecord = JSON.parse(await readFile(join(baseline, baseLong.result.data.evidenceDirectory, 'long-output.json'), 'utf8'))
  const brokenRecord = JSON.parse(await readFile(join(broken, brokenLong.result.data.evidenceDirectory, 'long-output.json'), 'utf8'))
  assert.equal(baseRecord.steps[0].stdout.length, 65536)
  assert.equal(brokenRecord.steps[0].stdout.length, 65536)
  assert.equal(baseRecord.steps[0].stdout, brokenRecord.steps[0].stdout)
  const baseArtifact = await readFile(join(baseline, baseLong.result.data.evidenceDirectory, 'stream.txt'), 'utf8')
  const brokenArtifact = await readFile(join(broken, brokenLong.result.data.evidenceDirectory, 'stream.txt'), 'utf8')
  assert.ok(baseArtifact.length > 65536)
  assert.ok(baseArtifact.endsWith(baseRecord.steps[0].stdout))
  assert.ok(!baseRecord.steps[0].stdout.includes('metric=42'))
  assert.ok(baseArtifact.includes('metric=42'))
  const streamDigest = (res: { data: { evidence: { path: string; sha256: string }[] } }) =>
    res.data.evidence.find(item => item.path === 'stream.txt' || item.path.endsWith('/stream.txt') || item.path.endsWith('\\stream.txt'))?.sha256
  assert.ok(streamDigest(baseLong.result))
  assert.notEqual(streamDigest(baseLong.result), streamDigest(brokenLong.result))
  assert.notEqual(createHash('sha256').update(baseArtifact).digest('hex'), createHash('sha256').update(brokenArtifact).digest('hex'))

  assert.deepEqual(await targetState(repo), before)
})
