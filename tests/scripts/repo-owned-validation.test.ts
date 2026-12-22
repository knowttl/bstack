import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmod, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { emptyRepo, git, runVerification, snapshot } from './discovery-fixture.ts'
import selectivePlan from '../inputs/validation/kit-selective.json' with { type: 'json' }

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const runnerSourcePath = join(root, 'tests', 'inputs', 'validation', 'repo-owned-runner.mjs')

const canonical = (value: unknown): string => Array.isArray(value) ? `[${value.map(canonical).join(',')}]`
  : value && typeof value === 'object' ? `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`).join(',')}}` : JSON.stringify(value)!
const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')

const unitTwoTests = `import test from 'node:test'
import assert from 'node:assert/strict'
import { add } from '../../src/math.mjs'

test('adds positive numbers', () => {
  assert.equal(add(2, 3), 5)
})

test('adds zero', () => {
  assert.equal(add(4, 0), 4)
})
`

const unitOneTest = `import test from 'node:test'
import assert from 'node:assert/strict'
import { add } from '../../src/math.mjs'

test('adds positive numbers', () => {
  assert.equal(add(2, 3), 5)
})
`

const integrationPassingTest = `import test from 'node:test'
import assert from 'node:assert/strict'
import { quote } from '../../src/api.mjs'

test('computes order quote', () => {
  assert.equal(quote(2, 3), 5)
})
`

const validationConfig = {
  prerequisites: [],
  staticChecks: [
    { name: 'syntax', command: ['node', '--check', 'src/math.mjs', 'src/api.mjs'] }
  ],
  suites: [
    { name: 'unit', dir: 'tests/unit' },
    { name: 'integration', dir: 'tests/integration' }
  ],
  selective: {
    noImpactPaths: ['README.md', 'docs'],
    routes: [
      { prefix: 'src/math.mjs', suite: 'unit' },
      { prefix: 'tests/unit', suite: 'unit' },
      { prefix: 'src/api.mjs', suite: 'integration' },
      { prefix: 'tests/integration', suite: 'integration' }
    ]
  }
}

const portableMiseToml = `[tools]
node = "24.14.0"

[tasks.lint]
run = "npm run check"

[tasks.test]
run = "npm test"

[tasks.validate]
run = "npm run validate"
`

async function repoFiles(includeMise: boolean): Promise<Record<string, string>> {
  const runnerSource = await readFile(runnerSourcePath, 'utf8')
  const files: Record<string, string> = {
    '.nvmrc': '24.14.0\n',
    'package.json': `${JSON.stringify({
      name: 'shop-fixture',
      private: true,
      type: 'module',
      validation: {
        version: 1,
        full: 'npm run validate',
        selective: 'npm run test:selective'
      },
      scripts: {
        check: 'node scripts/validate.mjs static',
        test: 'node scripts/validate.mjs full',
        validate: 'node scripts/validate.mjs full',
        'test:selective': 'node scripts/validate.mjs selective'
      }
    }, null, 2)}\n`,
    'validation.config.json': `${JSON.stringify(validationConfig, null, 2)}\n`,
    'scripts/validate.mjs': runnerSource,
    'src/math.mjs': 'export function add(a, b) { return a + b }\n',
    'src/api.mjs': "import { add } from './math.mjs'\nexport function quote(a, b) { return add(a, b) }\n",
    'tests/unit/math.test.mjs': unitTwoTests,
    'tests/integration/api.test.mjs': integrationPassingTest,
    'README.md': '# Shop Fixture\n\nRun `npm run validate` for full validation.\n'
  }
  if (includeMise) files['mise.toml'] = portableMiseToml
  return files
}

async function populate(target: string, files: Record<string, string>) {
  for (const [relativePath, content] of Object.entries(files)) {
    await mkdir(dirname(join(target, relativePath)), { recursive: true })
    await writeFile(join(target, relativePath), content)
  }
}

async function makeTripwire(directory: string) {
  const binDir = join(directory, 'tripwire-bin')
  const logPath = join(directory, 'tripwire-mise.log')
  await mkdir(binDir, { recursive: true })
  await writeFile(join(binDir, 'mise'), `#!/bin/sh\necho called >> ${JSON.stringify(logPath)}\nexit 86\n`)
  await chmod(join(binDir, 'mise'), 0o755)
  return { binDir, logPath, env: { ...process.env, NODE_TEST_CONTEXT: undefined, PATH: `${binDir}:${process.env.PATH}` } }
}

async function makeStubMise(directory: string) {
  const binDir = join(directory, 'stub-mise-bin')
  const logPath = join(directory, 'stub-mise.log')
  const scriptPath = join(binDir, 'mise')
  await mkdir(binDir, { recursive: true })
  await writeFile(scriptPath, `#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { appendFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const [subcommand, taskName] = process.argv.slice(2)
appendFileSync(${JSON.stringify(logPath)}, \`\${subcommand} \${taskName ?? ''}\\n\`)
if (subcommand !== 'run' || !taskName) {
  process.stderr.write('stub mise supports only: mise run <task>\\n')
  process.exit(2)
}
const toml = readFileSync(join(process.cwd(), 'mise.toml'), 'utf8')
const section = new RegExp(\`\\\\[tasks\\\\.\${taskName}\\\\][\\\\s\\\\S]*?^run\\\\s*=\\\\s*"([^"]+)"\`, 'm').exec(toml)
if (!section) {
  process.stderr.write(\`unknown task: \${taskName}\\n\`)
  process.exit(1)
}
const result = spawnSync('sh', ['-c', section[1]], { cwd: process.cwd(), env: process.env, stdio: 'inherit' })
process.exit(result.status ?? 1)
`)
  await chmod(scriptPath, 0o755)
  return { binDir, logPath, env: { ...process.env, NODE_TEST_CONTEXT: undefined, PATH: `${binDir}:${process.env.PATH}` } }
}

function runNpm(repo: string, script: string, env: NodeJS.ProcessEnv) {
  const result = spawnSync('npm', ['run', '--silent', script], { cwd: repo, encoding: 'utf8', env: { ...env, NODE_TEST_CONTEXT: undefined } })
  assert.ifError(result.error)
  return result
}

async function readTrace(path: string) {
  const text = await readFile(path, 'utf8')
  return text.trim().split('\n').filter(Boolean)
}

async function scaffoldProject(t: import('node:test').TestContext, includeMise: boolean) {
  const directory = await mkdtemp(join(tmpdir(), 'bstack-repo-owned-create-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const workspace = join(directory, 'idea')
  const destination = join(workspace, 'shop')
  await mkdir(workspace)
  const files = await repoFiles(includeMise)
  const contents: Record<string, string> = {
    'VISION.md': '# Shop\nCompute order quotes reliably.\n',
    'AGENTS.md': '# Agent instructions\n\nFollow the setup and validation policy in [README.md](README.md).\n',
    ...files
  }
  const findings = JSON.parse(await readFile(join(root, 'tests/inputs/findings-foundation.json'), 'utf8'))
  findings.target = { mode: 'workspace', root: destination, revision: null }
  findings.reviewedScope = Object.keys(contents)
  Object.assign(findings.findings[0], { files: Object.keys(contents), scope: Object.keys(contents), category: 'missing-protection', resolved: true })
  const changeSet = {
    schemaVersion: 1,
    target: findings.target,
    findings: 'findings.json',
    findingsDigest: '',
    selectedFindingIds: ['F-001'],
    reviewedScope: Object.keys(contents).map(path => ({ path, resolvedPath: join(destination, path) })),
    edits: Object.entries(contents).map(([path, content], index) => ({
      id: `E-${index}`,
      findingId: 'F-001',
      path,
      originalHash: null,
      proposedHash: hash(content),
      operation: 'create',
      payload: { content },
      proposedContent: content
    })),
    planDigest: ''
  }
  const journeyCommand = { id: 'journey', executable: 'npm', args: ['run', 'validate'], versionArgs: ['--version'], cwd: '.', timeoutMs: 30000 }
  const plan = {
    schemaVersion: 1,
    workspace,
    destination: { path: 'shop', resolvedPath: destination, allowEmpty: false },
    toolSetup: 'declined',
    stack: 'Node built-in ESM',
    firstJourney: 'Validate order quote calculation natively',
    visionPath: 'VISION.md',
    glossaryPath: null,
    changeSet: 'changes.json',
    changeSetDigest: '',
    prerequisites: [],
    setupCommands: [],
    journeyCommand,
    planDigest: ''
  }
  changeSet.findingsDigest = hash(canonical(findings))
  const { planDigest: _c, ...changeBody } = changeSet
  changeSet.planDigest = hash(canonical(changeBody))
  plan.changeSetDigest = changeSet.planDigest
  const { planDigest: _p, ...planBody } = plan
  plan.planDigest = hash(canonical(planBody))
  await writeFile(join(directory, 'findings.json'), JSON.stringify(findings))
  await writeFile(join(directory, 'changes.json'), JSON.stringify(changeSet))
  const planFile = join(directory, 'create.json')
  await writeFile(planFile, JSON.stringify(plan))
  return { directory, workspace, destination, planFile }
}

test('repository-owned native runner enforces nonempty required suites, rejects skips and failures, allows intentional reduction and keeps selective no-impact distinct', async t => {
  const { directory, repo } = await emptyRepo(t)
  await populate(repo, await repoFiles(false))
  const traceFile = join(directory, 'trace.log')
  const baseEnv = { ...process.env, NODE_TEST_CONTEXT: undefined, VALIDATION_TRACE_FILE: traceFile }

  const normal = runNpm(repo, 'validate', baseEnv)
  assert.equal(normal.status, 0, normal.stderr)
  assert.deepEqual(JSON.parse(normal.stdout), {
    mode: 'full',
    suites: {
      unit: { executed: 2, failed: 0, skipped: 0, todo: 0 },
      integration: { executed: 1, failed: 0, skipped: 0, todo: 0 }
    }
  })
  assert.deepEqual(await readTrace(traceFile), ['static:syntax', 'suite:unit', 'suite:integration'])

  await writeFile(join(repo, 'tests/unit/math.test.mjs'), unitOneTest)
  const reduced = runNpm(repo, 'validate', baseEnv)
  assert.equal(reduced.status, 0, reduced.stderr)
  assert.equal(JSON.parse(reduced.stdout).suites.unit.executed, 1)

  await writeFile(join(repo, 'tests/integration/api.test.mjs'), 'export const placeholder = true\n')
  const rawFalseGreen = spawnSync(process.execPath, ['--test', 'tests/unit/math.test.mjs', 'tests/integration/api.test.mjs'], {
    cwd: repo, encoding: 'utf8', env: { ...process.env, NODE_TEST_CONTEXT: undefined }
  })
  assert.equal(rawFalseGreen.status, 0)
  const emptyBesidePassing = runNpm(repo, 'validate', baseEnv)
  assert.equal(emptyBesidePassing.status, 1)
  assert.match(emptyBesidePassing.stderr, /empty-suite:.*integration/)

  await writeFile(join(repo, 'tests/integration/api.test.mjs'), integrationPassingTest)
  const rawFilteredGreen = spawnSync(process.execPath, ['--test', '--test-name-pattern=^never-matches$', 'tests/unit/math.test.mjs'], {
    cwd: repo, encoding: 'utf8', env: { ...process.env, NODE_TEST_CONTEXT: undefined }
  })
  assert.equal(rawFilteredGreen.status, 0)
  const emptyFilter = runNpm(repo, 'validate', { ...baseEnv, VALIDATION_TEST_PATTERN: '^never-matches$' })
  assert.equal(emptyFilter.status, 1)
  assert.match(emptyFilter.stderr, /empty-suite:/)

  await rm(join(repo, 'tests/unit/math.test.mjs'))
  assert.equal(runNpm(repo, 'check', baseEnv).status, 0)
  const staticOnlyNotTests = runNpm(repo, 'validate', baseEnv)
  assert.equal(staticOnlyNotTests.status, 1)
  assert.match(staticOnlyNotTests.stderr, /empty-suite:.*unit/)
  await writeFile(join(repo, 'tests/unit/math.test.mjs'), unitTwoTests)

  await rm(join(repo, 'tests/integration'), { recursive: true, force: true })
  const missingSuite = runNpm(repo, 'validate', baseEnv)
  assert.equal(missingSuite.status, 1)
  assert.match(missingSuite.stderr, /missing-suite:.*integration/)
  await mkdir(join(repo, 'tests/integration'), { recursive: true })
  await writeFile(join(repo, 'tests/integration/api.test.mjs'), integrationPassingTest)

  await writeFile(join(repo, 'tests/unit/math.test.mjs'), `${unitOneTest}\ntest('skipped unexpectedly', { skip: true }, () => {})\n`)
  const unexpectedSkip = runNpm(repo, 'validate', baseEnv)
  assert.equal(unexpectedSkip.status, 1)
  assert.match(unexpectedSkip.stderr, /unexpected-skip:.*unit/)
  await writeFile(join(repo, 'tests/unit/math.test.mjs'), unitTwoTests)

  await writeFile(join(repo, 'validation.config.json'), JSON.stringify({ ...validationConfig, prerequisites: [{ env: 'REQUIRED_FIXTURE_TOKEN' }] }))
  const missingPrereq = runNpm(repo, 'validate', baseEnv)
  assert.equal(missingPrereq.status, 1)
  assert.match(missingPrereq.stderr, /missing-prerequisite:.*REQUIRED_FIXTURE_TOKEN/)
  await writeFile(join(repo, 'validation.config.json'), JSON.stringify(validationConfig))

  await writeFile(join(repo, 'tests/integration/api.test.mjs'), "import test from 'node:test'\nimport assert from 'node:assert/strict'\ntest('fails', () => { assert.equal(1, 2) })\n")
  const failedTest = runNpm(repo, 'validate', baseEnv)
  assert.equal(failedTest.status, 1)
  assert.match(failedTest.stderr, /test-failed:.*integration/)
  await writeFile(join(repo, 'tests/integration/api.test.mjs'), integrationPassingTest)

  const docOnlyTrace = join(directory, 'doc-only.log')
  const docOnly = runNpm(repo, 'test:selective', { ...baseEnv, CHANGED_FILES: 'README.md', VALIDATION_TRACE_FILE: docOnlyTrace })
  assert.equal(docOnly.status, 0, docOnly.stderr)
  assert.deepEqual(JSON.parse(docOnly.stdout), { mode: 'selective', pruned: true, suites: {} })
  assert.deepEqual(await readTrace(docOnlyTrace), ['static:syntax'])

  const scopedTrace = join(directory, 'scoped.log')
  const scoped = runNpm(repo, 'test:selective', { ...baseEnv, CHANGED_FILES: 'src/math.mjs', VALIDATION_TRACE_FILE: scopedTrace })
  assert.equal(scoped.status, 0, scoped.stderr)
  assert.deepEqual(await readTrace(scopedTrace), ['static:syntax', 'suite:unit'])

  const fallbackTrace = join(directory, 'fallback.log')
  const fallback = runNpm(repo, 'test:selective', { ...baseEnv, CHANGED_FILES: 'unknown.txt', VALIDATION_TRACE_FILE: fallbackTrace })
  assert.equal(fallback.status, 0, fallback.stderr)
  assert.deepEqual(await readTrace(fallbackTrace), ['static:syntax', 'suite:unit', 'suite:integration'])

  await writeFile(join(repo, 'tests/integration/api.test.mjs'), 'export const placeholder = true\n')
  const fullIgnoresSelective = runNpm(repo, 'validate', { ...baseEnv, CHANGED_FILES: 'README.md' })
  assert.equal(fullIgnoresSelective.status, 1)
  assert.match(fullIgnoresSelective.stderr, /empty-suite:.*integration/)
})

test('existing projects and scaffolds work with and without mise opt-in, execute each suite once without duplication and require no suite inventory contract', async t => {
  const { directory, repo } = await emptyRepo(t)
  await populate(repo, await repoFiles(false))
  const tripwire = await makeTripwire(directory)
  const stub = await makeStubMise(directory)
  const cacheEnv = { ...tripwire.env, XDG_CACHE_HOME: join(directory, 'cache'), LOCALAPPDATA: join(directory, 'cache') }

  const plan = {
    ...selectivePlan,
    validation: { version: 1, full: 'npm run validate', selective: 'npm run test:selective' },
    features: [{ ...selectivePlan.features[0], sourcePaths: ['src/**'] }]
  }
  const planPath = join(directory, 'kit-plan.json')
  await writeFile(planPath, JSON.stringify(plan))
  const scaffolded = runVerification('kit scaffold', repo, cacheEnv, ['--plan', planPath])
  assert.equal(scaffolded.exit, 0, JSON.stringify(scaffolded))
  assert.equal(runVerification('apply', repo, cacheEnv, ['--plan', scaffolded.data.path]).exit, 0)
  git(repo, 'add', '.')
  git(repo, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'Apply verification kit')

  const checkedWithoutMise = runVerification('kit check', repo, cacheEnv, ['--app', 'shop'])
  assert.equal(checkedWithoutMise.exit, 0, JSON.stringify(checkedWithoutMise))
  assert.deepEqual(checkedWithoutMise.data.validation, { mode: 'selective', full: 'npm run validate', selective: 'npm run test:selective' })

  const generatedGuide = await readFile(join(repo, '.agents/skills/verify-shop/SKILL.md'), 'utf8')
  assert.match(generatedGuide, /zero tests executed per required test suite/i)
  assert.match(generatedGuide, /no suite inventory contract/i)
  assert.doesNotMatch(generatedGuide, /\bArchon\b|\bCrewmates?\b/i)
  assert.match(generatedGuide, /optional `mise\.toml` tasks delegate once/i)

  const beforeAbsent = await snapshot(repo)
  const miseAbsent = runVerification('mise check', repo, cacheEnv)
  assert.equal(miseAbsent.exit, 0, JSON.stringify(miseAbsent))
  assert.equal(miseAbsent.data.state, 'absent')
  assert.deepEqual(await snapshot(repo), beforeAbsent)

  const nativeTrace = join(directory, 'existing-native.log')
  const nativeRun = runNpm(repo, 'validate', { ...tripwire.env, VALIDATION_TRACE_FILE: nativeTrace })
  assert.equal(nativeRun.status, 0, nativeRun.stderr)
  assert.deepEqual(await readTrace(nativeTrace), ['static:syntax', 'suite:unit', 'suite:integration'])
  await assert.rejects(stat(tripwire.logPath), { code: 'ENOENT' })

  await writeFile(join(repo, 'mise.toml'), portableMiseToml)
  const miseAssessed = runVerification('mise check', repo, cacheEnv)
  assert.equal(miseAssessed.exit, 0, JSON.stringify(miseAssessed))
  assert.equal(miseAssessed.data.state, 'assessed')
  assert.equal(miseAssessed.data.profile, 'portable')
  assert.deepEqual(miseAssessed.data.findings, [])

  const checkedWithMise = runVerification('kit check', repo, cacheEnv, ['--app', 'shop'])
  assert.equal(checkedWithMise.exit, 0, JSON.stringify(checkedWithMise))
  assert.deepEqual(checkedWithMise.data.validation, checkedWithoutMise.data.validation)

  const miseTrace = join(directory, 'existing-mise.log')
  const miseRun = spawnSync('mise', ['run', 'validate'], { cwd: repo, encoding: 'utf8', env: { ...stub.env, VALIDATION_TRACE_FILE: miseTrace } })
  assert.ifError(miseRun.error)
  assert.equal(miseRun.status, 0, miseRun.stderr)
  assert.deepEqual(await readTrace(miseTrace), ['static:syntax', 'suite:unit', 'suite:integration'])
  assert.deepEqual(await readTrace(stub.logPath), ['run validate'])

  await writeFile(join(repo, 'tests/integration/api.test.mjs'), 'export const placeholder = true\n')
  const miseEmptyFail = spawnSync('mise', ['run', 'validate'], { cwd: repo, encoding: 'utf8', env: stub.env })
  assert.equal(miseEmptyFail.status, 1)
  assert.match(miseEmptyFail.stderr, /empty-suite:.*integration/)
  await writeFile(join(repo, 'tests/integration/api.test.mjs'), integrationPassingTest)

  await rm(join(repo, 'mise.toml'))
  assert.equal(runNpm(repo, 'validate', tripwire.env).status, 0)
  assert.equal(runVerification('kit check', repo, cacheEnv, ['--app', 'shop']).exit, 0)
  await assert.rejects(stat(tripwire.logPath), { code: 'ENOENT' })

  for (const includeMise of [false, true]) {
    const project = await scaffoldProject(t, includeMise)
    const projectTripwire = await makeTripwire(project.directory)
    const env = {
      ...projectTripwire.env,
      HOME: project.directory,
      USERPROFILE: project.directory,
      XDG_CACHE_HOME: join(project.directory, 'cache'),
      LOCALAPPDATA: join(project.directory, 'cache')
    }
    const created = spawnSync(process.execPath, [
      join(root, 'skills/foundation/scripts/foundation.mjs'),
      'project', 'create', '--workspace', project.workspace, '--plan', project.planFile, '--json'
    ], { encoding: 'utf8', env })
    assert.ifError(created.error)
    assert.equal(created.status, 0, created.stdout + created.stderr)
    await assert.rejects(stat(projectTripwire.logPath), { code: 'ENOENT' })

    const assessment = runVerification('mise check', project.destination, env)
    assert.equal(assessment.exit, 0, JSON.stringify(assessment))
    assert.equal(assessment.data.state, includeMise ? 'assessed' : 'absent')
    if (includeMise) {
      assert.equal(assessment.data.profile, 'portable')
      assert.deepEqual(assessment.data.findings, [])
      const projectStub = await makeStubMise(project.directory)
      const stubTrace = join(project.directory, 'scaffold-mise.log')
      const viaMise = spawnSync('mise', ['run', 'validate'], { cwd: project.destination, encoding: 'utf8', env: { ...projectStub.env, VALIDATION_TRACE_FILE: stubTrace } })
      assert.equal(viaMise.status, 0, viaMise.stderr)
      assert.deepEqual(await readTrace(stubTrace), ['static:syntax', 'suite:unit', 'suite:integration'])
      assert.deepEqual(await readTrace(projectStub.logPath), ['run validate'])
    }

    const scaffoldTrace = join(project.directory, 'scaffold-native.log')
    const direct = runNpm(project.destination, 'validate', { ...projectTripwire.env, VALIDATION_TRACE_FILE: scaffoldTrace })
    assert.equal(direct.status, 0, direct.stderr)
    assert.deepEqual(await readTrace(scaffoldTrace), ['static:syntax', 'suite:unit', 'suite:integration'])

    await writeFile(join(project.destination, 'tests/integration/api.test.mjs'), 'export const placeholder = true\n')
    const emptyCheck = runNpm(project.destination, 'validate', projectTripwire.env)
    assert.equal(emptyCheck.status, 1)
    assert.match(emptyCheck.stderr, /empty-suite:.*integration/)
    await assert.rejects(stat(projectTripwire.logPath), { code: 'ENOENT' })
  }
})
