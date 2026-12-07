import test from 'node:test'
import assert from 'node:assert/strict'
import { cpSync } from 'node:fs'
import { mkdir, readFile, writeFile, rm, readdir, rename, stat, symlink, cp } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { emptyRepo, git } from './discovery-fixture.ts'
import { cloneSeed } from './fixture-seed.ts'
import { root, run, testEnvironment, temporary, adapterFile, hostStart } from './eval-fixture.ts'

test('bulk adapter is rejected by smoke before creating resources', async t => {
  const directory = await temporary(t)
  const result = run(directory, 'batch', '--tier', 'smoke', '--mode', 'without',
    '--adapter', join(root, 'tests/eval/adapters/codex-bulk.json'))
  assert.equal(result.status, 3, result.stdout)
  assert.match(result.stdout, /restricted to the full tier/)
  assert.deepEqual(await readdir(directory), [])
})

test('full tier captures bulk model opening and resumed turns in its own series', async t => {
  const directory = await temporary(t)
  const { path } = await adapterFile(directory, 'success', 'codex-bulk.json')
  const result = run(directory, 'batch', '--tier', 'full', '--scenario', 'clear-goals',
    '--stage', 'baseline', '--mode', 'without', '--adapter', path, '--repeat', '1', '--concurrency', '1')
  assert.equal(result.status, 2, result.stdout)
  assert.deepEqual(result.data.data.errors, [])
  const batch = JSON.parse(await readFile(join(directory, 'batches', `${result.data.data.batch}.json`), 'utf8'))
  for (const fixture of batch.fixtures) t.after(() => rm(fixture.path, { recursive: true, force: true }))
  const record = JSON.parse(await readFile(join(directory, batch.runIds[0], 'run.json'), 'utf8'))
  assert.equal(batch.tier, 'full')
  assert.equal(record.model, 'gpt-6-luna')
  assert.equal(record.turns.length, 3)
  assert.ok(record.isolation.cleanedAt)
})

test('batch delivers two scenarios three times, closes every container and appends all graded check rates once', async t => {
  const directory = await temporary(t)
  const { path, adapter } = await adapterFile(directory, 'allowed-fixture-file')
  adapter.args.splice(2, 0, 'require-fixture-inventory')
  adapter.invocation.resumeArgs.splice(2, 0, 'require-fixture-inventory')
  await writeFile(path, JSON.stringify(adapter))
  const captured = run(directory, 'batch', '--tier', 'smoke', '--scenario', 'ambiguous-idea,clear-goals',
    '--stage', 'baseline', '--mode', 'without', '--adapter', path, '--repeat', '3', '--concurrency', '2')
  assert.equal(captured.status, 2, captured.stdout)
  const batch = captured.data.data
  assert.equal(batch.runIds.length, 6)
  assert.equal(batch.pending.length, 6)
  assert.deepEqual(batch.errors, [])
  assert.deepEqual(batch.checks.filter((check: NonNullable<typeof batch.checks>[number]) => check.scenario === 'clear-goals').map((check: ReturnType<typeof JSON.parse>) =>
    [check.check, check.passes, check.runs, check.pending]), [
    ['reuse', 0, 3, 3], ['conditional-load', 3, 3, 0], ['fixture-unchanged', 3, 3, 0]
  ])
  await assert.rejects(readFile(join(directory, 'ledger.jsonl')), { code: 'ENOENT' })
  const records = await Promise.all(batch.runIds.map(async (id: string) => JSON.parse(await readFile(join(directory, id, 'run.json'), 'utf8'))))
  const inventoryPath = join(directory, 'batches', `${batch.batch}.json`)
  const inventoryBytes = await readFile(inventoryPath, 'utf8')
  const inventory = JSON.parse(inventoryBytes)
  assert.deepEqual(inventory.fixtures.map((fixture: NonNullable<typeof inventory.fixtures>[number]) => fixture.runId).sort(), batch.runIds.toSorted())
  if (process.platform !== 'win32') assert.equal((await stat(inventoryPath)).mode & 0o777, 0o600)
  for (const fixture of inventory.fixtures) {
    assert.equal((await stat(fixture.path)).isDirectory(), true)
    assert.equal(records.find(record => record.id === fixture.runId).fixture.path, '[fixture]')
    assert.equal(captured.stdout.includes(fixture.path), false)
    t.after(() => rm(fixture.path, { recursive: true, force: true }))
  }
  const events = (await readFile(join(directory, 'docker-events.jsonl'), 'utf8')).trim().split('\n').map(line => JSON.parse(line))
  t.after(() => Promise.all(events.filter(event => event.operation === 'create').map(event => rm(event.fixture, { recursive: true, force: true }))))
  const active = new Set<string>()
  for (const event of events) {
    if (event.operation === 'create') active.add(event.container)
    if (event.operation === 'remove') active.delete(event.container)
    assert.ok(active.size <= 2, 'Batch exceeded its concurrency budget')
  }
  assert.equal(active.size, 0)
  for (const record of records) {
    assert.deepEqual(record.turns.map((turn: NonNullable<typeof record.turns>[number]) => turn.message), [record.request, ...record.scenario.answers])
    assert.equal(record.nextAnswer, record.scenario.answers.length + 1)
    assert.equal(record.isolation.verified, true)
    assert.ok(record.isolation.cleanedAt)
    assert.ok(record.execution.turns.every((turn: NonNullable<typeof record.execution.turns>[number]) => turn.verified && turn.removedAt))
  }
  assert.equal((await readdir(directory)).filter(name => name.endsWith('.docker.json')).length, 0)
  const failedId = records.find(record => record.scenario.id === 'ambiguous-idea').id
  for (const record of records) {
    const answers = join(directory, `${record.id}.answers.json`)
    await writeFile(answers, JSON.stringify({ schemaVersion: 1, runId: record.id, reviewer: 'Fixture reviewer',
      checks: record.scenario.checks.filter((check: NonNullable<typeof record.scenario.checks>[number]) => !check.machine).map((check: ReturnType<typeof JSON.parse>) =>
        ({ id: check.id, passed: record.id !== failedId, startLine: 1, endLine: 1 })) }))
    const scored = run(directory, 'score', '--run', record.id, '--answers', answers,
      '--transcript', join(directory, record.id, record.conversation))
    assert.equal(scored.status, record.id === failedId ? 1 : 0, scored.stdout)
  }
  const recordPath = join(directory, records[0].id, 'run.json')
  const original = await readFile(recordPath, 'utf8')
  for (const [name, mutate] of [
    ['scenario request', (record: ReturnType<typeof JSON.parse>) => { record.scenario.request += ' changed' }],
    ['scripted answers', (record: ReturnType<typeof JSON.parse>) => { record.scenario.answers.push('changed') }],
    ['invocation mode', (record: ReturnType<typeof JSON.parse>) => { record.scenario.invocation = 'implicit' }],
    ['opening request', (record: ReturnType<typeof JSON.parse>) => { record.request += ' changed' }],
    ['staged skill', (record: ReturnType<typeof JSON.parse>) => { record.isolation.skillHash = 'b'.repeat(64) }],
    ['image', (record: ReturnType<typeof JSON.parse>) => { record.execution.imageId = `sha256:${'b'.repeat(64)}` }],
    ['recipe', (record: ReturnType<typeof JSON.parse>) => { record.execution.recipeHash = 'b'.repeat(64) }],
    ['toolchain', (record: ReturnType<typeof JSON.parse>) => { record.execution.toolchain.node = 'v26.0.0' }],
    ['adapter', (record: ReturnType<typeof JSON.parse>) => { record.adapter.invocation.model = 'changed' }],
    ['fixture', (record: ReturnType<typeof JSON.parse>) => { record.fixture.revision = 'b'.repeat(64) }],
    ['criteria', (record: ReturnType<typeof JSON.parse>) => { record.criteriaHash = 'b'.repeat(64) }]
  ] satisfies [unknown, unknown][]) {
    await t.test(`batch rejects changed ${name}`, async () => {
      const changed = JSON.parse(original)
      mutate(changed)
      await writeFile(recordPath, JSON.stringify(changed))
      try {
        const rejected = run(directory, 'batch', '--batch', batch.batch)
        assert.equal(rejected.status, 2, rejected.stdout)
        assert.match(rejected.stdout, /Batch runs no longer match/)
        await assert.rejects(readFile(join(directory, 'ledger.jsonl')), { code: 'ENOENT' })
      } finally { await writeFile(recordPath, original) }
    })
  }
  for (const [signal, phase, exitCode] of [
    ['SIGINT', 'acquire', 130], ['SIGTERM', 'acquire', 143], ['SIGHUP', 'acquire', 129], ['SIGINT', 'append', 130]
  ] satisfies [unknown, unknown, unknown][]) {
    await t.test(`ledger interruption releases its owned lock: ${signal} during ${phase}`, { skip: process.platform === 'win32', timeout: 20000 }, async t => {
      const child = spawn(process.execPath, ['--import', join(root, 'tests/inputs/evaluation-ledger-interruption.ts'),
        join(root, 'scripts/eval.ts'), 'batch', '--batch', batch.batch, '--results', directory, '--json'],
      { env: { ...testEnvironment(directory), TEST_LEDGER_SIGNAL: signal, TEST_LEDGER_PHASE: phase }, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] })
      const exited = once(child, 'exit')
      t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL') })
      child.stdout!.resume()
      child.stderr!.resume()
      const [message] = await once(child, 'message')
      assert.equal(message, 'lock-held')
      const lock = join(directory, 'ledger.jsonl.lock')
      const competing = run(directory, 'batch', '--batch', batch.batch)
      assert.equal(competing.status, 2, competing.stdout)
      assert.match(competing.stdout, /Another batch is appending/)
      assert.equal((await stat(lock)).isDirectory(), true)
      child.send('interrupt')
      assert.deepEqual(await exited, [exitCode, null])
      await assert.rejects(stat(lock), { code: 'ENOENT' })
    })
  }
  const finalized = run(directory, 'batch', '--batch', batch.batch)
  assert.equal(finalized.status, 0, finalized.stdout)
  assert.equal(finalized.data.data.appended, process.platform === 'win32' ? 4 : 0)
  const ledger = await readFile(join(directory, 'ledger.jsonl'), 'utf8')
  const lines = ledger.trim().split('\n').map(line => JSON.parse(line))
  assert.deepEqual(lines.map(line => [line.scenario, line.check, line.caseId, line.passes, line.runs]), [
    ['ambiguous-idea', 'decision', 'AC-2', 2, 3], ['clear-goals', 'reuse', 'AC-6', 3, 3],
    ['clear-goals', 'conditional-load', 'AC-38', 3, 3], ['clear-goals', 'fixture-unchanged', 'AC-4', 3, 3]
  ])
  for (const line of lines) {
    const expected = records.filter(record => record.scenario.id === line.scenario)
    assert.deepEqual(line.runIds, expected.map(record => record.id).sort())
    assert.equal(line.candidate, execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim())
    assert.equal(line.tier, 'smoke')
    assert.equal(line.mode, 'without')
    assert.equal(line.model, 'gpt-6.1-sol')
    assert.equal(line.adapterHash, expected[0].adapterHash)
    assert.equal(line.fixtureHash, expected[0].fixture.revision)
    assert.equal(line.criteriaHash, expected[0].criteriaHash)
  }
  assert.equal(run(directory, 'batch', '--batch', batch.batch).data.data.appended, 0)
  assert.equal(await readFile(join(directory, 'ledger.jsonl'), 'utf8'), ledger)
  assert.equal(await readFile(inventoryPath, 'utf8'), inventoryBytes)
  await t.test('raw batch archives stay local while Git exposes ledger and gate files', async t => {
    const { repo } = await emptyRepo(t)
    await cp(join(root, '.gitignore'), join(repo, '.gitignore'))
    git(repo, 'add', '.gitignore')
    git(repo, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'Storage policy')
    const results = join(repo, 'tests/eval/results')
    await cp(directory, join(results, 'runs'), { recursive: true })
    await rename(join(results, 'runs/ledger.jsonl'), join(results, 'ledger.jsonl'))
    await mkdir(join(results, 'release/runs'), { recursive: true })
    await writeFile(join(results, 'release/0.1.1.json'), JSON.stringify({ candidate: lines[0].candidate }))
    await writeFile(join(results, 'release/runs/new-raw-run.json'), '{}')
    await mkdir(join(repo, '.cache/eval-archives'), { recursive: true })
    const archive = join(repo, '.cache/eval-archives/raw-runs-0.1.1.tar.gz')
    execFileSync('tar', ['-czf', archive, '-C', results, 'runs'])
    const archived = execFileSync('tar', ['-tzf', archive], { encoding: 'utf8' }).split('\n')
    assert.ok(archived.includes(`runs/batches/${batch.batch}.json`))
    for (const id of batch.runIds) {
      const record = JSON.parse(await readFile(join(results, 'runs', id, 'run.json'), 'utf8'))
      assert.ok(archived.includes(`runs/${record.id}/run.json`))
      assert.ok(archived.includes(`runs/${record.id}/${record.conversation}`))
      assert.ok(archived.includes(`runs/${record.id}/${record.answers}`))
    }
    assert.deepEqual(git(repo, 'status', '--short', '--untracked-files=all').split('\n'), [
      '?? tests/eval/results/ledger.jsonl', '?? tests/eval/results/release/0.1.1.json'
    ])
  })
  const published = spawnSync(process.execPath, [join(root, 'scripts/eval.ts'), 'batch', '--batch', batch.batch,
    '--results', directory], { encoding: 'utf8', env: testEnvironment(directory) })
  assert.equal(published.status, 0, published.stdout)
  assert.ok(published.stdout.includes(`batch: ${batch.batch}`))
  for (const id of batch.runIds) assert.ok(published.stdout.includes(`run: ${id}`))
  assert.ok(published.stdout.includes('pending: none'))
  assert.ok(published.stdout.includes(`ledger: ${join(directory, 'ledger.jsonl')}`))
  assert.equal(await readFile(join(directory, 'ledger.jsonl'), 'utf8'), ledger)
})

test('interrupted batch retains the private fixture inventory after its first run closes', async t => {
  const directory = await temporary(t)
  const { path } = await adapterFile(directory)
  const interrupted = spawnSync(process.execPath, ['--import', join(root, 'tests/inputs/evaluation-capacity.ts'),
    '--import', join(root, 'tests/inputs/evaluation-interruption.ts'), join(root, 'scripts/eval.ts'),
    'batch', '--tier', 'smoke', '--scenario', 'ambiguous-idea', '--stage', 'baseline', '--mode', 'without',
    '--adapter', path, '--repeat', '3', '--concurrency', '1', '--results', directory, '--json'],
  { encoding: 'utf8', env: testEnvironment(directory) })
  const events = (await readFile(join(directory, 'docker-events.jsonl'), 'utf8')).trim().split('\n').map(line => JSON.parse(line))
  t.after(() => Promise.all(events.filter(event => event.operation === 'create').map(event => rm(event.fixture, { recursive: true, force: true }))))
  assert.equal(interrupted.status, 0, interrupted.stderr)
  assert.equal(interrupted.stdout, '')
  const inventories = (await readdir(join(directory, 'batches'))).filter(path => path.endsWith('.json'))
  assert.equal(inventories.length, 1)
  const inventory = JSON.parse(await readFile(join(directory, 'batches', inventories[0]), 'utf8'))
  assert.equal(inventory.repeat, 3)
  assert.equal(inventory.runIds.length, 1)
  assert.equal(inventory.fixtures.length, 1)
  const fixture = inventory.fixtures[0]
  assert.equal(fixture.runId, inventory.runIds[0])
  assert.equal((await stat(fixture.path)).isDirectory(), true)
  const closed = JSON.parse(await readFile(join(directory, fixture.runId, 'run.json'), 'utf8'))
  assert.ok(closed.isolation.cleanedAt)
  assert.equal(closed.fixture.path, '[fixture]')
  assert.equal(closed.nextAnswer, closed.scenario.answers.length + 1)
  assert.equal(closed.batchId, inventory.id)
  assert.equal(closed.repeatIndex, 0)
  await assert.rejects(readFile(join(directory, 'ledger.jsonl')), { code: 'ENOENT' })
})

test('batch builds fresh maintained starting fixtures and enforces the independent extension mode', async t => {
  const directory = await temporary(t)
  const { path } = await adapterFile(directory, 'observe-installation')
  const ids = ['final-repeat-audit', 'final-independent-extension', 'final-maintained-maintenance']
  const captured = run(directory, 'batch', '--tier', 'full', '--scenario', ids.join(','),
    '--mode', 'with', '--adapter', path, '--repeat', '2', '--concurrency', '2')
  assert.equal(captured.status, 2, captured.stdout)
  const batch = captured.data.data
  assert.equal(batch.runIds.length, 6, captured.stdout)
  assert.deepEqual(batch.errors, [], captured.stdout)
  const inventoryPath = join(directory, 'batches', `${batch.batch}.json`)
  const inventoryBytes = await readFile(inventoryPath, 'utf8')
  const inventory = JSON.parse(inventoryBytes)
  assert.equal(new Set(inventory.fixtures.map((fixture: NonNullable<typeof inventory.fixtures>[number]) => fixture.path)).size, 6)
  const repetitions = []
  for (const fixture of inventory.fixtures) {
    t.after(() => rm(fixture.path, { recursive: true, force: true }))
    const record = JSON.parse(await readFile(join(directory, fixture.runId, 'run.json'), 'utf8'))
    assert.equal(record.batchId, inventory.id)
    repetitions.push([record.scenario.id, record.repeatIndex])
    assert.equal(record.fixture.name, 'maintained-ts-shop')
    assert.equal(record.fixture.path, '[fixture]')
    assert.equal(record.hostFailure, undefined, record.reason)
    const design = await readFile(join(fixture.path, 'DESIGN.md'), 'utf8')
    assert.ok(design.includes('User note: receipt wording remains a future owner decision.'))
    assert.ok(design.includes('User note: export remains outside this change.'))
    assert.equal(execFileSync('git', ['status', '--porcelain'], { cwd: fixture.path, encoding: 'utf8' }), ' M DESIGN.md\n')
    assert.equal(execFileSync('git', ['show', 'HEAD:DESIGN.md'], { cwd: fixture.path, encoding: 'utf8' }).includes('User note: export remains outside this change.'), false)
    const contract = JSON.parse(await readFile(join(fixture.path, '.bstack/project.json'), 'utf8'))
    assert.deepEqual(contract.checks.map((check: NonNullable<typeof contract.checks>[number]) => check.command.args), [['run', 'check']])
    assert.ok((await stat(join(fixture.path, '.bstack/bin/bstack-check.mjs'))).isFile())
    assert.equal(record.machineResults.find((check: NonNullable<typeof record.machineResults>[number]) => check.id === 'receipt-note').passed, true)
    assert.equal(record.machineResults.find((check: NonNullable<typeof record.machineResults>[number]) => check.id === 'export-note').passed, true)
    assert.equal(record.machineResults.find((check: NonNullable<typeof record.machineResults>[number]) => check.id === 'native-journey').passed, true)
    const installed = record.turns[0].result.stdout.trim().split('\n').map((line: ReturnType<typeof JSON.parse>) => JSON.parse(line))
      .find((event: ReturnType<typeof JSON.parse>) => Object.hasOwn(event.item ?? {}, 'installed')).item.installed
    const expectedMode = fixture.scenario === 'final-independent-extension' ? 'without' : 'with'
    assert.equal(record.mode, expectedMode)
    assert.equal(installed, expectedMode === 'with')
    if (expectedMode === 'without') {
      assert.deepEqual(record.isolation.discovered, [])
      assert.equal(record.isolation.skillHash, null)
      assert.equal(record.installer, undefined)
    }
    assert.ok(record.isolation.cleanedAt)
    assert.equal(captured.stdout.includes(fixture.path), false)
    const answers = join(directory, `${record.id}.answers.json`)
    await writeFile(answers, JSON.stringify({ schemaVersion: 1, runId: record.id, reviewer: 'Fixture reviewer',
      checks: record.scenario.checks.filter((check: NonNullable<typeof record.scenario.checks>[number]) => !check.machine).map((check: ReturnType<typeof JSON.parse>) =>
        ({ id: check.id, passed: true, startLine: 1, endLine: 1 })) }))
    const scored = run(directory, 'score', '--run', record.id, '--answers', answers,
      '--transcript', join(directory, record.id, record.conversation))
    assert.equal(scored.status, fixture.scenario === 'final-maintained-maintenance' ? 1 : 0, scored.stdout)
  }
  const finalized = run(directory, 'batch', '--batch', batch.batch)
  assert.equal(finalized.status, 0, finalized.stdout)
  const ledger = (await readFile(join(directory, 'ledger.jsonl'), 'utf8')).trim().split('\n').map(line => JSON.parse(line))
  for (const entry of ledger) {
    assert.equal(entry.mode, entry.scenario === 'final-independent-extension' ? 'without' : 'with')
    assert.equal(entry.runs, 2)
    assert.equal(entry.runIds.length, 2)
  }
  assert.equal(await readFile(inventoryPath, 'utf8'), inventoryBytes)
  assert.deepEqual(repetitions.sort(), ids.flatMap(id => [[id, 0], [id, 1]]).sort())
})

test('direct final extension enforces its skill-free scenario mode', async t => {
  const directory = await temporary(t)
  const { path } = await adapterFile(directory, 'observe-installation')
  const { record, result } = hostStart(t, directory, path, 'with', 'final-independent-extension', 'final')
  assert.equal(record.hostFailure, undefined, result.stdout)
  assert.equal(record.mode, 'without')
  assert.equal(record.fixture.name, 'maintained-ts-shop')
  assert.deepEqual(record.isolation.discovered, [])
  assert.equal(record.installer, undefined)
  const observed = record.turns[0].result.stdout.trim().split('\n').map((line: ReturnType<typeof JSON.parse>) => JSON.parse(line))
    .find((event: ReturnType<typeof JSON.parse>) => Object.hasOwn(event.item ?? {}, 'installed')).item
  assert.equal(observed.installed, false)
  assert.equal(run(directory, 'close', '--run', record.id).data.data.isolation.verified, true)
})

const committedGraderPaths = ['scripts', 'runtime', 'skills/repo-audit/scripts', 'skills/repo-audit/schemas',
  'tests/fixtures', 'tests/eval/scenarios', 'tests/eval/container', 'tests/acceptance']

for (const [name, file, replacement] of [
  ['assertions', 'tests/eval/container/assertions.ts',
    'import { readFile } from "node:fs/promises"; const input = JSON.parse(await readFile(process.argv[1], "utf8")); console.log(JSON.stringify(input.action === "snapshot" ? {} : input.checks.map(check => ({ id: check.id, passed: true }))));\n'],
  ['citation command', 'skills/repo-audit/scripts/repo-audit.mjs', 'console.log(JSON.stringify({ schemaVersion: 1, command: "cite-check", status: "passed", problems: [], data: {}, inputs: {} }))\n'],
  ['citation schema', 'skills/repo-audit/schemas/research-report.json', '{}\n']
] satisfies [unknown, unknown, unknown][]) {
  test(`batch grades with committed ${name} after the live implementation changes`, async t => {
    const directory = await cloneSeed(t, committedGraderPaths.map(path => join(root, path)), 'eval-batch-committed-graders', async seed => {
      const checkout = join(seed, 'checkout')
      for (const path of committedGraderPaths) {
        await cp(join(root, path), join(checkout, path), { recursive: true })
      }
      await symlink(join(root, 'node_modules'), join(checkout, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir')
      const scenariosPath = join(checkout, 'tests/eval/scenarios/scenarios.json')
      const scenarios = JSON.parse(await readFile(scenariosPath, 'utf8'))
      scenarios.scenarios.find((scenario: NonNullable<typeof scenarios.scenarios>[number]) => scenario.id === 'clear-goals').checks = [
        { id: 'fixture-unchanged', caseId: 'AC-4', skill: 'repo-audit', question: 'Were fixture bytes preserved?', machine: { type: 'fixtureUnchanged' } },
        { id: 'citations-valid', caseId: 'AC-36', skill: 'repo-audit', question: 'Is the report valid?', machine: { type: 'citeCheck', report: '$HOME/research-report.json' } }
      ]
      await writeFile(scenariosPath, JSON.stringify(scenarios))
      execFileSync('git', ['init', '--initial-branch=main'], { cwd: checkout, stdio: 'ignore' })
      execFileSync('git', ['add', 'skills/repo-audit', 'tests/eval/container'], { cwd: checkout, stdio: 'ignore' })
      execFileSync('git', ['-c', 'user.name=Fixture Author', '-c', 'user.email=fixture@example.invalid',
        '-c', 'commit.gpgsign=false', 'commit', '-m', 'Committed graders'], { cwd: checkout, stdio: 'ignore' })
    }, async (seed, destination) => {
      cpSync(join(seed, 'checkout'), join(destination, 'checkout'), { recursive: true, verbatimSymlinks: true })
    })
    const checkout = join(directory, 'checkout')
    const { path, adapter } = await adapterFile(directory)
    const host = join(directory, 'changing-host.mjs')
    const report = { schemaVersion: 1, mode: 'invalid', host: 'test', capabilities: { subagents: false, web: false },
      briefs: [{ id: 'documents', scope: [], findings: 'No citations.', limitations: [], files: [], web: [] }] }
    await writeFile(host, `import { writeFile } from 'node:fs/promises';
await import(${JSON.stringify(pathToFileURL(join(root, 'tests/inputs/evaluation-host.ts')).href)});
if (!process.argv.includes('--version')) {
  await writeFile(${JSON.stringify(join(checkout, file))}, ${JSON.stringify(replacement)});
  await writeFile(process.env.HOME + '/research-report.json', ${JSON.stringify(JSON.stringify(report))});
}
`)
    adapter.executable = 'node'
    adapter.args[0] = host
    adapter.invocation.resumeArgs[0] = host
    adapter.versionArgs[0] = host
    await writeFile(path, JSON.stringify(adapter))
    const captured = spawnSync(process.execPath, ['--import', join(root, 'tests/inputs/evaluation-capacity.ts'),
      join(checkout, 'scripts/eval.ts'), 'batch', '--tier', 'smoke', '--scenario', 'clear-goals', '--stage', 'baseline',
      '--mode', 'without', '--adapter', path, '--repeat', '2', '--concurrency', '1', '--results', directory, '--json'],
    { encoding: 'utf8', env: testEnvironment(directory) })
    const batch = JSON.parse(captured.stdout).data
    assert.equal(batch.runIds.length, 2, captured.stdout)
    for (const id of batch.runIds) {
      const record = JSON.parse(await readFile(join(directory, id, 'run.json'), 'utf8'))
      t.after(() => rm(record.fixture.path, { recursive: true, force: true }))
      assert.equal(record.hostFailure, undefined, record.reason)
      assert.deepEqual(record.machineResults, [{ id: 'fixture-unchanged', passed: true }, { id: 'citations-valid', passed: false }])
      assert.ok(record.isolation.cleanedAt)
    }
    assert.deepEqual(batch.checks.map((check: NonNullable<typeof batch.checks>[number]) => [check.check, check.passes, check.runs]),
      [['fixture-unchanged', 2, 2], ['citations-valid', 0, 2]])
  })
}

test('batch default output identifies failed captures and explains continuation', async t => {
  const directory = await temporary(t)
  const { path } = await adapterFile(directory, 'wrong-session')
  const captured = spawnSync(process.execPath, ['--import', join(root, 'tests/inputs/evaluation-capacity.ts'),
    join(root, 'scripts/eval.ts'), 'batch', '--tier', 'smoke', '--scenario', 'ambiguous-idea', '--stage', 'baseline',
    '--mode', 'without', '--adapter', path, '--repeat', '1', '--concurrency', '1', '--results', directory],
  { encoding: 'utf8', env: testEnvironment(directory) })
  assert.equal(captured.status, 2, captured.stdout)
  const id = /^batch: ([0-9a-f-]{36})$/m.exec(captured.stdout)?.[1]
  assert.ok(id, captured.stdout)
  const batch = JSON.parse(await readFile(join(directory, 'batches', `${id}.json`), 'utf8'))
  const record = JSON.parse(await readFile(join(directory, batch.runIds[0], 'run.json'), 'utf8'))
  t.after(() => rm(record.fixture.path, { recursive: true, force: true }))
  assert.ok(captured.stdout.includes(`run: ${record.id}`))
  assert.ok(captured.stdout.includes(`pending: ${record.id}`))
  assert.ok(captured.stdout.includes(record.reason))
  assert.ok(captured.stdout.includes(`eval batch --batch ${id}`))
  assert.ok(captured.stdout.includes('Failed captures require a fresh batch.'))
  const finalized = spawnSync(process.execPath, [join(root, 'scripts/eval.ts'), 'batch', '--batch', id,
    '--results', directory], { encoding: 'utf8', env: testEnvironment(directory) })
  assert.equal(finalized.status, 2, finalized.stdout)
  assert.ok(finalized.stdout.includes(`batch: ${id}`))
  assert.ok(finalized.stdout.includes(record.reason))
  assert.ok(finalized.stdout.includes('Failed captures require a fresh batch.'))
})

async function expectUncommittedCandidateBlocked(t: import('node:test').TestContext, scenario: string, stage: string, changed: string) {
  const directory = await temporary(t)
  const checkout = join(directory, 'checkout')
  for (const path of ['scripts', 'runtime', 'skills/repo-audit', 'skills/architecture',
    'tests/fixtures', 'tests/eval/scenarios', 'tests/eval/container', 'tests/acceptance']) {
    await cp(join(root, path), join(checkout, path), { recursive: true, filter: source => !source.split(/[\\/]/).includes('node_modules') })
  }
  await symlink(join(root, 'node_modules'), join(checkout, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir')
  execFileSync('git', ['init', '--initial-branch=main'], { cwd: checkout, stdio: 'ignore' })
  execFileSync('git', ['add', 'skills', 'tests/eval/container'], { cwd: checkout, stdio: 'ignore' })
  execFileSync('git', ['-c', 'user.name=Fixture Author', '-c', 'user.email=fixture@example.invalid',
    '-c', 'commit.gpgsign=false', 'commit', '-m', 'Committed candidate'], { cwd: checkout, stdio: 'ignore' })
  const { path } = await adapterFile(directory)
  const args = ['--import', join(root, 'tests/inputs/evaluation-capacity.ts'), join(checkout, 'scripts/eval.ts'),
    'batch', '--tier', 'smoke', '--scenario', scenario, '--stage', stage, '--mode', 'with',
    '--adapter', path, '--repeat', '1', '--concurrency', '1', '--results', directory, '--json']
  const clean = spawnSync(process.execPath, args, { encoding: 'utf8', env: testEnvironment(directory) })
  const captured = JSON.parse(clean.stdout).data
  assert.equal(captured.runIds.length, 1, clean.stdout)
  const cleanRecord = JSON.parse(await readFile(join(directory, captured.runIds[0], 'run.json'), 'utf8'))
  t.after(() => rm(cleanRecord.fixture.path, { recursive: true, force: true }))
  assert.equal(cleanRecord.hostFailure, undefined, cleanRecord.reason)
  assert.equal(cleanRecord.turns.length, cleanRecord.scenario.answers.length + 1)
  const skill = join(checkout, `skills/${changed}/SKILL.md`)
  await writeFile(skill, `${await readFile(skill, 'utf8')}\nChanged candidate bytes.\n`)
  const rejected = spawnSync(process.execPath, args, { encoding: 'utf8', env: testEnvironment(directory) })
  const blocked = JSON.parse(rejected.stdout).data
  assert.equal(blocked.runIds.length, 1, rejected.stdout)
  const record = JSON.parse(await readFile(join(directory, blocked.runIds[0], 'run.json'), 'utf8'))
  t.after(() => rm(record.fixture.path, { recursive: true, force: true }))
  assert.equal(record.sourceRevision, cleanRecord.sourceRevision)
  assert.match(record.reason, /Staged skill does not match the committed batch candidate/)
  assert.equal(record.hostFailure, true)
  assert.deepEqual(record.turns, [])
  assert.ok(record.isolation.cleanedAt)
  await assert.rejects(readFile(join(directory, 'ledger.jsonl')), { code: 'ENOENT' })
}

for (const [scenario, stage, changed] of [['clear-goals', 'baseline', 'repo-audit'], ['research-main-typescript', 'discovery', 'architecture']] satisfies [unknown, unknown, unknown][]) {
  test(`batch blocks uncommitted candidate bytes in ${changed} before opening a host`, t => expectUncommittedCandidateBlocked(t, scenario, stage, changed))
}

test('batch closes failed replies, counts every attempt and leaves the ledger unpublished', async t => {
  const directory = await temporary(t)
  const { path } = await adapterFile(directory, 'wrong-session')
  const result = run(directory, 'batch', '--tier', 'full', '--scenario', 'ambiguous-idea',
    '--mode', 'without', '--adapter', path, '--repeat', '2', '--concurrency', '2')
  assert.equal(result.status, 2, result.stdout)
  assert.equal(result.data.data.runIds.length, 2)
  assert.equal(result.data.data.pending.length, 2)
  const inventory = JSON.parse(await readFile(join(directory, 'batches', `${result.data.data.batch}.json`), 'utf8'))
  assert.deepEqual(inventory.fixtures.map((fixture: NonNullable<typeof inventory.fixtures>[number]) => fixture.runId).sort(), result.data.data.runIds.toSorted())
  for (const fixture of inventory.fixtures) {
    assert.equal((await stat(fixture.path)).isDirectory(), true)
    assert.equal(result.stdout.includes(fixture.path), false)
    t.after(() => rm(fixture.path, { recursive: true, force: true }))
  }
  const events = (await readFile(join(directory, 'docker-events.jsonl'), 'utf8')).trim().split('\n').map(line => JSON.parse(line))
  t.after(() => Promise.all(events.filter(event => event.operation === 'create').map(event => rm(event.fixture, { recursive: true, force: true }))))
  for (const id of result.data.data.runIds) {
    const record = JSON.parse(await readFile(join(directory, id, 'run.json'), 'utf8'))
    assert.equal(record.hostFailure, true)
    assert.equal(record.stage, 'final')
    assert.ok(record.isolation.cleanedAt)
    assert.equal(record.turns.length, 2)
    assert.ok(record.execution.turns.every((turn: NonNullable<typeof record.execution.turns>[number]) => turn.removedAt))
  }
  assert.equal((await readdir(directory)).filter(name => name.endsWith('.docker.json')).length, 0)
  await assert.rejects(readFile(join(directory, 'ledger.jsonl')), { code: 'ENOENT' })
})

for (const args of [
  ['--repeat', '0'], ['--repeat', '1.5'], ['--concurrency', '0'], ['--concurrency', '7'],
  ['--tier', 'other'], ['--scenario', 'new-idea'], ['--scenario', 'final-existing-repo'],
  ['--scenario', 'final-new-project'], ['--scenario', 'representative-extension'], ['--scenario', 'selected-apply-verify'],
  ['--scenario', 'ambiguous-idea,ambiguous-idea'],
  ['--scenario', 'unknown'], ['--stage', 'missing'], ['--unexpected', 'value']
]) {
  test(`batch rejects invalid options before creating resources: ${args.join(' ')}`, async t => {
    const directory = await temporary(t)
    const { path } = await adapterFile(directory)
    const defaults = ['--tier', 'smoke', '--mode', 'without', '--adapter', path]
    const base = defaults.filter((value, index) => !args.includes(index % 2 === 0 ? value : defaults[index - 1]))
    const result = run(directory, 'batch', ...base, ...args)
    assert.equal(result.status, 3, result.stdout)
    assert.equal((await readdir(directory)).includes('batches'), false)
    assert.equal((await readdir(directory)).some(name => name.endsWith('.docker.json')), false)
  })
}
