import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, writeFile, rm, mkdir, chmod, readdir, rename, stat } from 'node:fs/promises'
import { userInfo } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { root, run, testEnvironment, temporary, start, inputs, adapterFile, hostStart } from './eval-fixture.ts'

test('host runs use fresh homes, caches, fixtures, threads and transcripts without discoverable repo-audit', async t => {
  const directory = await temporary(t)
  const { path } = await adapterFile(directory)
  const { record: first } = hostStart(t, directory, path)
  const { record: second } = hostStart(t, directory, path)
  assert.equal(first.isolation.verified, true)
  assert.deepEqual(first.isolation.discovered, [])
  assert.equal(first.tools.agent, 'fake-codex 1')
  assert.equal(first.execution.method, 'docker')
  assert.deepEqual(first.execution.turns[0].mounts, [first.fixture.path, first.isolation.home].map(path =>
    ({ Type: 'bind', Source: path, Destination: path, RW: true })))
  assert.equal(first.execution.turns[0].network, 'bridge')
  assert.equal(first.execution.turns[0].privileged, false)
  assert.deepEqual(first.execution.turns[0].publishedPorts, [])
  assert.equal(first.execution.turns[0].verified, true)
  assert.ok(first.execution.turns[0].removedAt)
  assert.notEqual(first.id, second.id)
  assert.notEqual(first.fixture.path, second.fixture.path)
  assert.notEqual(first.isolation.home, second.isolation.home)
  assert.notEqual(first.sessionId, second.sessionId)
  const observed = JSON.parse(first.turns[0].result.stdout.split('\n')[1]).item.observed
  assert.equal(observed.home, first.isolation.home)
  assert.equal(observed.state, first.isolation.state)
  assert.equal(observed.cache, join(first.isolation.home, 'cache'))
  assert.equal(observed.temporaryDirectory, join(first.isolation.home, 'tmp'))
  assert.equal(observed.temporaryAlias, observed.temporaryDirectory)
  assert.equal(observed.temporaryWindowsAlias, observed.temporaryDirectory)
  if (process.platform !== 'win32') assert.equal((await stat(observed.temporaryDirectory)).mode & 0o777, 0o700)
  assert.equal(observed.cwd, first.fixture.path)
  assert.ok(observed.message.endsWith('\n\n' + first.scenario.request))
  assert.ok(observed.message.includes(`work only inside ${first.fixture.path} and ${first.isolation.home}`))
  assert.doesNotMatch(observed.message, /preflight|BSTACK_EVAL_PREFLIGHT/i)
  assert.ok((await readFile(join(directory, first.id, first.conversation), 'utf8')).includes(first.request))
})

for (const mode of ['container-extra-mount', 'container-wrong-cpus', 'container-wrong-memory']) {
  test(`an unexpected container configuration blocks agent execution and removes the container: ${mode}`, async t => {
    const directory = await temporary(t)
    const { path } = await adapterFile(directory, mode)
    const { record } = hostStart(t, directory, path)
    assert.equal(record.hostFailure, true)
    assert.match(record.reason, /container configuration/)
    assert.equal(record.turns.length, 0)
    assert.equal(record.execution.turns[0].verified, false)
    assert.ok(record.execution.turns[0].removedAt)
    assert.ok(record.isolation.cleanedAt)
    assert.equal((await readdir(directory)).filter(name => name.endsWith('.docker.json')).length, 0)
  })
}

test('evaluation reserves capacity only at startup and resumes after host capacity drops', async t => {
  const directory = await temporary(t)
  const { path } = await adapterFile(directory)
  const { record } = hostStart(t, directory, path)
  assert.equal(record.hostFailure, undefined, record.reason)
  await writeFile(join(directory, 'capacity.json'), JSON.stringify({ disk: 0, memory: 0 }))
  const resumed = run(directory, 'turn', '--run', record.id, '--answer', '1')
  assert.equal(resumed.data.data.hostFailure, undefined, resumed.stdout)
  assert.equal(resumed.data.data.turns.length, 2)
  assert.equal(resumed.data.data.resourcePreflight, undefined)
})

for (const [name, capacity] of [
  ['disk', { disk: 19_999_999_999, memory: 24 * 1024 ** 3 }],
  ['memory', { disk: 20_000_000_000, memory: 24 * 1024 ** 3 - 1024 }]
] satisfies [unknown, unknown][]) {
  test(`insufficient ${name} blocks startup before creating a fixture or container`, async t => {
    const directory = await temporary(t)
    const { path } = await adapterFile(directory)
    await writeFile(join(directory, 'capacity.json'), JSON.stringify(capacity))
    const result = run(directory, '--scenario', 'ambiguous-idea', '--mode', 'without', '--stage', 'baseline', '--adapter', path)
    assert.equal(result.status, 2, result.stdout)
    assert.match(result.stdout, /startup requires/)
    assert.equal((await readdir(directory)).filter(name => /^\d{4}-|\.docker\.json$/.test(name)).length, 0)
  })
}

for (const [name, change] of [
  ['additional mount', (turn: ReturnType<typeof JSON.parse>) => turn.mounts.push({ Type: 'bind', Source: '/unapproved', Destination: '/unapproved', RW: true })],
  ['published port', (turn: ReturnType<typeof JSON.parse>) => turn.publishedPorts.push('8080:8080')],
  ['host networking', (turn: ReturnType<typeof JSON.parse>) => { turn.network = 'host' }],
  ['missing cleanup', (turn: ReturnType<typeof JSON.parse>) => { delete turn.removedAt }],
  ['different toolchain', (turn: ReturnType<typeof JSON.parse>) => { turn.toolchain.agent = 'changed-agent' }]
] satisfies [unknown, unknown][]) {
  test(`container scoring rejects ${name} evidence`, async t => {
    const directory = await temporary(t)
    const { path } = await adapterFile(directory)
    const { record } = hostStart(t, directory, path)
    change(record.execution.turns[0])
    await writeFile(join(directory, record.id, 'run.json'), JSON.stringify(record))
    const files = await inputs(directory, record)
    const scored = run(directory, 'score', '--run', record.id, '--answers', files.answersPath,
      '--transcript', join(directory, record.id, record.conversation))
    assert.equal(scored.status, 2)
    assert.match(scored.stdout, /verified evaluation filesystem scope/)
  })
}

test('evaluation supplies filesystem scope on initial and resumed turns', async t => {
  const directory = await temporary(t)
  const { path } = await adapterFile(directory)
  const { record } = hostStart(t, directory, path)
  assert.equal(record.hostFailure, undefined)
  const resumed = run(directory, 'turn', '--run', record.id, '--answer', '1').data.data
  const observed = JSON.parse(resumed.turns[1].result.stdout.trim().split('\n').at(-2)).item.observed
  assert.ok(observed.message.includes(`work only inside ${record.fixture.path} and ${record.isolation.home}`))
  assert.ok(observed.message.endsWith('\n\n' + record.scenario.answers[0]))
})

test('evaluation scope accepts a maintained repository whose root contains spaces', async t => {
  const directory = await temporary(t)
  const { path } = await adapterFile(directory)
  const first = hostStart(t, directory, path, 'without', 'clear-goals').record
  const repo = join(directory, 'maintained repo')
  await rename(first.fixture.path, repo)
  const result = run(directory, '--scenario', 'clear-goals', '--mode', 'without', '--stage', 'final', '--adapter', path, '--repo', repo)
  const record = result.data.data
  t.after(() => rm(record.isolation.home, { recursive: true, force: true }))
  assert.equal(record.hostFailure, undefined, result.stdout)
  assert.equal(run(directory, 'close', '--run', record.id).data.data.isolation.verified, true)
})

for (const separator of ['\n', '\r', '\t']) {
  for (const [formatName, format] of [
    ['plain text', (output: string) => output],
    ['JSON', (output: string) => JSON.stringify({ output })],
    ['nested JSON', (output: string) => JSON.stringify({ stdout: JSON.stringify({ output }) + '\n' })]
  ] satisfies [unknown, unknown][]) {
    test(`scoring redacts names after ${JSON.stringify(separator)} in ${formatName}`, async t => {
      const directory = await temporary(t)
      const record = start(t, directory)
      const files = await inputs(directory, record)
      const username = userInfo().username
      files.answers.checks[0].endLine = 1
      await writeFile(files.answersPath, JSON.stringify(files.answers))
      const transcript = format(`header${separator}${username}${separator}prefix-${username}-suffix`) + '\n\n'
      const expected = format(`header${separator}[redacted: user name]${separator}prefix-${username}-suffix`) + '\n\n'
      await writeFile(files.transcriptPath, transcript)
      const scored = run(directory, 'score', '--run', record.id, '--answers', files.answersPath, '--transcript', files.transcriptPath)
      assert.equal(scored.status, 0, scored.stdout)
      assert.equal(await readFile(join(directory, record.id, scored.data.data.transcript), 'utf8'), expected)
    })
  }
}

test('scoring redacts JSONL surrounded by plain text with unmatched quotes', async t => {
  const directory = await temporary(t)
  const record = start(t, directory)
  const files = await inputs(directory, record)
  const username = userInfo().username
  const event = JSON.stringify({ output: `header\n${username}\n` })
  const transcript = `User: "unfinished\nHost JSONL:\n${event}\nHost stderr:\n"unfinished\n`
  await writeFile(files.transcriptPath, transcript)
  const scored = run(directory, 'score', '--run', record.id, '--answers', files.answersPath, '--transcript', files.transcriptPath)
  assert.equal(scored.status, 0, scored.stdout)
  assert.equal(await readFile(join(directory, record.id, scored.data.data.transcript), 'utf8'),
    'User: "unfinished\nHost JSONL:\n{"output":"header\\n[redacted: user name]\\n"}\nHost stderr:\n"unfinished\n')
})

test('captured listings and closed evidence redact host identities while retaining scoring and resume', async t => {
  const directory = await temporary(t)
  const { path } = await adapterFile(directory, 'listing')
  const { record } = hostStart(t, directory, path)
  assert.equal(run(directory, 'turn', '--run', record.id, '--answer', '1').data.data.turns[1].sessionId, record.sessionId)
  const transcriptPath = join(directory, record.id, record.conversation)
  const transcript = await readFile(transcriptPath, 'utf8')
  const listing = transcript.split('\n').filter(line => line.startsWith('{')).map(line => JSON.parse(line))
    .find(event => event.item?.command === 'ls -la').item.aggregated_output
  assert.equal(listing, 'total 8\ndrwx------ 2 [redacted: user name] [redacted: user name] 4096 Oct 8 12:00 .\n' +
    '-rw-r--r-- 1 [redacted: user name] [redacted: user name] 123 Oct 8 12:00 brief.md\n' +
    'Owner: [redacted: user name]; group: [redacted: user name]\n[redacted: user name]\n[redacted: user name]\n')
  assert.ok(!transcript.includes(record.sessionId))
  assert.ok(!transcript.includes(record.fixture.path))
  assert.ok(!transcript.includes(record.isolation.home))
  run(directory, 'close', '--run', record.id)
  const saved = await readFile(join(directory, record.id, 'run.json'), 'utf8')
  assert.ok(!saved.includes(record.sessionId))
  assert.ok(!saved.includes(record.fixture.path))
  assert.ok(!saved.includes(record.isolation.home))
  const closed = JSON.parse(saved)
  const closedListing = closed.turns[0].result.stdout.trim().split('\n').map((line: ReturnType<typeof JSON.parse>) => JSON.parse(line))
    .find((event: ReturnType<typeof JSON.parse>) => event.item?.command === 'ls -la').item.aggregated_output
  assert.equal(closedListing, listing)
  const files = await inputs(directory, record)
  files.answers.reviewer = userInfo().username
  await writeFile(files.answersPath, JSON.stringify(files.answers))
  assert.equal(run(directory, 'score', '--run', record.id, '--answers', files.answersPath, '--transcript', transcriptPath).status, 0)
  const scored = JSON.parse(await readFile(join(directory, record.id, 'run.json'), 'utf8'))
  assert.equal(await readFile(join(directory, record.id, scored.transcript), 'utf8'), transcript)
  assert.equal(scored.caseResults[0].reviewer, '[redacted: user name]')
  assert.deepEqual(JSON.parse(await readFile(join(directory, record.id, scored.answers), 'utf8')),
    { ...files.answers, reviewer: '[redacted: user name]' })
})

test('with-skill staging follows the scenario skills, invokes the first and lets implicit invocation send only the request', async t => {
  const directory = await temporary(t)
  const { path } = await adapterFile(directory)
  for (const [scenario, stage, skills, request] of [
    ['ambiguous-idea', 'baseline', ['vision'], '$vision\n'],
    ['research-main-typescript', 'discovery', ['repo-audit', 'architecture'], '$repo-audit\n'],
    ['implicit-invocation', 'baseline', ['repo-audit'], null]
  ] satisfies [unknown, unknown, unknown, unknown][]) {
    const { record } = hostStart(t, directory, path, 'with', scenario, stage)
    assert.equal(record.isolation.verified, true)
    assert.deepEqual(record.isolation.skills, skills)
    assert.deepEqual(record.isolation.discovered, skills.map((skill: string) => join(record.isolation.skillsPath, skill, 'SKILL.md')).sort())
    assert.equal(record.request, request === null ? 'audit this repo' : request + record.scenario.request)
    for (const skill of skills) {
      assert.equal(await readFile(join(record.isolation.skillsPath, skill, `scripts/${skill}.mjs`), 'utf8'),
        await readFile(join(root, `skills/${skill}/scripts/${skill}.mjs`), 'utf8'))
    }
    await assert.rejects(readFile(join(record.isolation.skillsPath, 'glossary', 'SKILL.md')), { code: 'ENOENT' })
  }
})

test('foundation execution delivers the active checkpoint to the host', async t => {
  const directory = await temporary(t)
  const { path } = await adapterFile(directory)
  const { data } = run(directory, '--scenario', 'ambiguous-idea', '--mode', 'with', '--stage', 'foundation', '--adapter', path)
  const record = data.data
  t.after(() => rm(record.fixture.path, { recursive: true, force: true }))
  t.after(() => rm(record.isolation.home, { recursive: true, force: true }))
  const observed = JSON.parse(record.turns[0].result.stdout.split('\n')[1]).item.observed
  assert.ok(observed.message.endsWith('$vision\nActive checkpoint: foundation.\n' + record.scenario.request))
})

test('final with-skill execution installs the complete package in the isolated home before the host turn', async t => {
  const directory = await temporary(t)
  const { path, adapter } = await adapterFile(directory)
  adapter.timeoutMs = 1800000
  await writeFile(path, JSON.stringify(adapter))
  const result = run(directory, '--scenario', 'clear-goals', '--mode', 'with', '--stage', 'final', '--adapter', path)
  const record = result.data.data
  assert.ok(record, result.stdout)
  t.after(() => rm(record.fixture.path, { recursive: true, force: true }))
  t.after(() => rm(record.isolation.home, { recursive: true, force: true }))
  assert.equal(record.hostFailure, undefined, result.stdout)
  assert.equal(record.installer.status, 'passed')
  const installed = JSON.parse(record.installer.stdout)
  assert.equal(installed.status, 'passed')
  assert.equal(installed.data.mode, 'copy')
  const names = Object.keys(JSON.parse(await readFile(join(root, 'runtime/skills.json'), 'utf8')))
  const skillPath = (skill: string) => join(record.isolation.skillsPath, skill)
  assert.deepEqual(record.isolation.skills, names)
  assert.deepEqual(installed.data.installations.map((item: NonNullable<typeof installed.data.installations>[number]) => item.destination).sort(), names.map(skillPath).sort())
  assert.deepEqual(record.isolation.discovered, names.map(skill => join(skillPath(skill), 'SKILL.md')).sort())
  const installation = installed.data.installations.find((item: NonNullable<typeof installed.data.installations>[number]) => item.destination.endsWith('/repo-audit'))
  assert.equal(installation.runtime, null)
  assert.ok(Object.keys(installation.files).includes('scripts/repo-audit.mjs'))
  assert.ok(Object.keys(installed.data.installations.find((item: NonNullable<typeof installed.data.installations>[number]) => item.destination.endsWith('/maintenance')).files).includes('scripts/bstack-check.mjs'))
  await assert.rejects(stat(join(skillPath('repo-audit'), 'node_modules')), { code: 'ENOENT' })
  assert.equal(record.isolation.verified, true)
  assert.equal(record.turns[0].message, '$repo-audit\nActive checkpoint: final.\n' + record.scenario.request)
  const artifact = JSON.parse(await readFile(join(directory, record.id, 'installer.json'), 'utf8'))
  assert.equal(artifact.status, 'passed')
  assert.ok(!JSON.stringify(artifact).includes(record.isolation.home))
  const closed = run(directory, 'close', '--run', record.id)
  assert.equal(closed.data.data.isolation.verified, true)
  await assert.rejects(readFile(join(skillPath('repo-audit'), 'SKILL.md')), { code: 'ENOENT' })
})

test('final follow-up uses the explicit maintained repository in a fresh skill-free conversation', async t => {
  const directory = await temporary(t)
  const { path } = await adapterFile(directory)
  const first = hostStart(t, directory, path, 'without', 'clear-goals').record
  const result = run(directory, '--scenario', 'clear-goals', '--mode', 'without', '--stage', 'final', '--adapter', path, '--repo', first.fixture.path)
  const record = result.data.data
  assert.equal(record.hostFailure, undefined, result.stdout)
  t.after(() => rm(record.isolation.home, { recursive: true, force: true }))
  assert.equal(record.fixture.path, first.fixture.path)
  assert.equal(record.fixture.reused, true)
  assert.notEqual(record.isolation.home, first.isolation.home)
  assert.notEqual(record.sessionId, first.sessionId)
  assert.deepEqual(record.isolation.discovered, [])
  assert.equal(record.installer, undefined)
  const observed = JSON.parse(record.turns[0].result.stdout.trim().split('\n')[1]).item.observed
  assert.equal(observed.cwd, first.fixture.path)
  assert.equal(run(directory, '--scenario', 'clear-goals', '--mode', 'without', '--stage', 'baseline', '--adapter', path, '--repo', first.fixture.path).status, 3)
  assert.equal(run(directory, 'close', '--run', record.id).data.data.isolation.verified, true)
})

test('scripted replies resume the exact host conversation, preserve user turns and require ordered answers', async t => {
  const directory = await temporary(t)
  const { path } = await adapterFile(directory)
  const { record } = hostStart(t, directory, path)
  assert.equal(run(directory, 'turn', '--run', record.id).status, 2)
  assert.equal(run(directory, 'turn', '--run', record.id, '--answer', '2').status, 2)
  const reply = run(directory, 'turn', '--run', record.id, '--answer', '1').data.data
  assert.equal(reply.turns.length, 2)
  assert.equal(reply.turns[1].sessionId, record.sessionId)
  assert.equal(reply.turns[1].message, record.scenario.answers[0])
  assert.equal(reply.nextAnswer, 2)
  assert.equal(run(directory, 'turn', '--run', record.id, '--answer', '1').status, 2)
  const transcript = await readFile(join(directory, record.id, record.conversation), 'utf8')
  assert.ok(transcript.includes('User: ' + record.scenario.answers[0]))
})

test('resumed Codex turns retain the opening sandbox policy', async t => {
  const directory = await temporary(t)
  const { path } = await adapterFile(directory)
  const { record } = hostStart(t, directory, path)
  const reply = run(directory, 'turn', '--run', record.id, '--answer', '1').data.data
  const opening = JSON.parse(record.turns[0].result.stdout.trim().split('\n')[1]).item.observed
  const resumed = JSON.parse(reply.turns[1].result.stdout.trim().split('\n')[1]).item.observed
  assert.deepEqual([opening.sandboxPolicy, resumed.sandboxPolicy], ['danger-full-access', 'danger-full-access'])
})

test('manual adapter preparation is rejected before creating a run', async t => {
  const directory = await temporary(t)
  const { path } = await adapterFile(directory)
  const rejected = run(directory, '--scenario', 'ambiguous-idea', '--mode', 'without', '--stage', 'baseline', '--adapter', path, '--manual')
  assert.equal(rejected.status, 3)
  assert.match(rejected.stdout, /Omit --manual/)
  assert.deepEqual(await readdir(directory), ['adapter.json', 'bin'])
})

for (const mode of ['fail', 'malformed', 'incomplete', 'contaminate', 'truncate', 'hang']) {
  test(`host ${mode} remains blocked and retains available execution evidence`, async t => {
    const directory = await temporary(t)
    const { path, adapter } = await adapterFile(directory, mode)
    if (mode === 'hang') adapter.timeoutMs = 1000
    if (mode === 'truncate') adapter.outputLimitBytes = 65536
    await writeFile(path, JSON.stringify(adapter))
    const { record, result } = hostStart(t, directory, path)
    assert.equal(result.status, 2, result.stdout)
    assert.equal(record.status, 'blocked')
    assert.equal(record.turns.length, 1)
    assert.equal(record.turns[0].sessionId, null)
    assert.ok(record.reason)
    assert.equal(record.turns[0].result.timedOut, mode === 'hang')
    assert.equal(record.turns[0].result.outputTruncated, mode === 'truncate')
    await assert.rejects(readFile(join(record.isolation.home, '.codex', 'fake-session.json')), { code: 'ENOENT' })
  })
}

test('evaluation capture retains a complete valid host transcript larger than the product limit', async t => {
  const directory = await temporary(t)
  const { path } = await adapterFile(directory, 'large')
  const { record } = hostStart(t, directory, path)
  assert.ok(record.turns[0].result.stdout.length > 65536)
  assert.equal(record.turns[0].result.outputTruncated, false)
  assert.equal(record.turns[0].sessionId, record.sessionId)
  const files = await inputs(directory, record)
  const scored = run(directory, 'score', '--run', record.id, '--answers', files.answersPath, '--transcript', join(directory, record.id, record.conversation))
  assert.equal(scored.status, 0, scored.stdout)
})

test('a resumed host turn cannot silently switch sessions', async t => {
  const directory = await temporary(t)
  const { path } = await adapterFile(directory, 'wrong-session')
  const { record } = hostStart(t, directory, path)
  const reply = run(directory, 'turn', '--run', record.id, '--answer', '1').data.data
  assert.equal(reply.isolation.verified, false)
  assert.equal(reply.turns[1].sessionId, null)
  assert.equal(reply.nextAnswer, 1)
})

function assertPublishedTurns(turns: ReturnType<typeof JSON.parse>, message: string) {
  assert.deepEqual(turns.map((turn: NonNullable<typeof turns>[number]) => ({ message: turn.message, sessionId: turn.sessionId, status: turn.result.status,
    exitCode: turn.result.exitCode, stderr: turn.result.stderr,
    events: turn.result.stdout.trim().split('\n').map((line: ReturnType<typeof JSON.parse>) => JSON.parse(line)) })), [{
    message, sessionId: '[identifier]', status: 'passed', exitCode: 0, stderr: '', events: [
      { type: 'thread.started', thread_id: '[identifier]' },
      { type: 'item.completed', item: { type: 'agent_message', text: 'Which offline access option should we use?',
        evidence: { reviewer: '[redacted: user name]', fixture: '[fixture]', home: '[isolated-home]' } } },
      { type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 1 } }
    ]
  }])
}

for (const [mode, message] of [
  ['without', 'Read brief.md and establish the project intent before drafting the vision.'],
  ['with', '$vision\nRead brief.md and establish the project intent before drafting the vision.']
] satisfies [unknown, unknown][]) {
  test(`rejected ${mode}-skill citations can be corrected without another host turn`, async t => {
    const directory = await temporary(t)
    const { path } = await adapterFile(directory, 'publication')
    const { record } = hostStart(t, directory, path, mode)
    const files = await inputs(directory, record)
    const transcriptPath = join(directory, record.id, record.conversation)
    await writeFile(files.answersPath, JSON.stringify({ ...files.answers,
      checks: [{ ...files.answers.checks[0], endLine: 100000 }] }))
    const rejected = run(directory, 'score', '--run', record.id, '--answers', files.answersPath, '--transcript', transcriptPath)
    assert.equal(rejected.status, 2)
    assert.match(rejected.stdout, /Invalid transcript location/)
    assert.equal(JSON.parse(await readFile(join(record.isolation.state, 'fake-session.json'), 'utf8')).id, record.sessionId)
    await writeFile(files.answersPath, JSON.stringify(files.answers))
    const scored = run(directory, 'score', '--run', record.id, '--answers', files.answersPath, '--transcript', transcriptPath)
    assert.equal(scored.status, 0, scored.stdout)
    assertPublishedTurns(scored.data.data.turns, message)
    assert.equal(scored.data.data.sessionId, '[identifier]')
    assert.ok(scored.data.data.isolation.cleanedAt)
  })

  test(`a ${mode}-skill score artifact failure preserves cleanup for retry`, {
    skip: process.platform === 'win32' || process.getuid?.() === 0
  }, async t => {
    const directory = await temporary(t)
    const { path } = await adapterFile(directory, 'publication')
    const { record } = hostStart(t, directory, path, mode)
    const files = await inputs(directory, record)
    const runDirectory = join(directory, record.id)
    const transcriptPath = join(runDirectory, record.conversation)
    await chmod(runDirectory, 0o500)
    let rejected
    try { rejected = run(directory, 'score', '--run', record.id, '--answers', files.answersPath, '--transcript', transcriptPath) }
    finally { await chmod(runDirectory, 0o700) }
    assert.equal(rejected.status, 2)
    assert.match(rejected.stdout, /EACCES/)
    const saved = JSON.parse(await readFile(join(runDirectory, 'run.json'), 'utf8'))
    assert.ok(saved.isolation.cleanedAt)
    assert.equal(saved.isolation.verified, true)
    assert.ok(saved.conversationHash)
    assert.equal(saved.transcript, null)
    await assert.rejects(readFile(join(record.isolation.state, 'fake-session.json')), { code: 'ENOENT' })
    const scored = run(directory, 'score', '--run', record.id, '--answers', files.answersPath, '--transcript', transcriptPath)
    assert.equal(scored.status, 0, scored.stdout)
    assertPublishedTurns(scored.data.data.turns, message)
  })
}

test('adapter scoring requires the captured conversation and rechecks isolation and staged bytes', async t => {
  const directory = await temporary(t)
  const { path } = await adapterFile(directory)
  const { record } = hostStart(t, directory, path, 'with')
  const files = await inputs(directory, record)
  assert.equal(run(directory, 'score', '--run', record.id, '--answers', files.answersPath, '--transcript', files.transcriptPath).status, 2)
  const transcriptPath = join(directory, record.id, record.conversation)
  const staged = join(record.isolation.skillsPath, 'vision', 'SKILL.md')
  await writeFile(staged, '---\nname: vision\n---\nchanged\n')
  assert.equal(run(directory, 'score', '--run', record.id, '--answers', files.answersPath, '--transcript', transcriptPath).status, 2)
  await assert.rejects(readFile(staged), { code: 'ENOENT' })
  const rejected = JSON.parse(await readFile(join(directory, record.id, 'run.json'), 'utf8'))
  assert.ok(rejected.isolation.cleanedAt)
  assert.equal(rejected.isolation.verified, false)
  assert.equal(run(directory, 'turn', '--run', record.id, '--answer', '1').status, 2)
  const { record: fresh } = hostStart(t, directory, path, 'with')
  const freshFiles = await inputs(directory, fresh)
  const scored = run(directory, 'score', '--run', fresh.id, '--answers', freshFiles.answersPath, '--transcript', join(directory, fresh.id, fresh.conversation))
  assert.equal(scored.status, 0, scored.stdout)
  assert.equal(scored.data.data.isolation.verified, true)
  assert.equal(run(directory, 'turn', '--run', fresh.id, '--answer', '1').status, 2)
})

for (const [name, mutate] of [
  ['shell string', (adapter: ReturnType<typeof JSON.parse>) => { adapter.args = 'codex exec' }],
  ['unknown field', (adapter: ReturnType<typeof JSON.parse>) => { adapter.shell = true }],
  ['unsupported conversation', (adapter: ReturnType<typeof JSON.parse>) => { adapter.invocation.protocol = 'stdin' }],
  ['unbounded timeout', (adapter: ReturnType<typeof JSON.parse>) => { adapter.timeoutMs = 1800001 }],
  ['unbounded capture', (adapter: ReturnType<typeof JSON.parse>) => { adapter.outputLimitBytes = 16777217 }],
  ['empty capture', (adapter: ReturnType<typeof JSON.parse>) => { adapter.outputLimitBytes = 0 }],
  ['missing message placeholder', (adapter: ReturnType<typeof JSON.parse>) => { adapter.args = ['exec'] }],
  ['wrong discovery paths', (adapter: ReturnType<typeof JSON.parse>) => { adapter.isolation.discoveryPaths = [] }],
  ['escaping staging path', (adapter: ReturnType<typeof JSON.parse>) => { adapter.isolation.skillsPath = '../skills' }],
  ['explicit invocation without a skill placeholder', (adapter: ReturnType<typeof JSON.parse>) => { adapter.invocation.explicit = '$repo-audit' }]
] satisfies [unknown, unknown][]) {
  test(`adapter blocks ${name} before creating a run`, async t => {
    const directory = await temporary(t)
    const { path, adapter } = await adapterFile(directory)
    mutate(adapter)
    await writeFile(path, JSON.stringify(adapter))
    const result = run(directory, '--scenario', 'ambiguous-idea', '--mode', 'without', '--stage', 'baseline', '--adapter', path)
    assert.equal(result.status, 2, result.stdout)
    assert.deepEqual(result.data.data, {})
  })
}

test('closing a conversation deletes isolated state and retains bound evidence for later scoring', async t => {
  const directory = await temporary(t)
  const { path } = await adapterFile(directory)
  const { record } = hostStart(t, directory, path)
  const closed = run(directory, 'close', '--run', record.id).data.data
  assert.equal(closed.isolation.verified, true)
  assert.ok(closed.isolation.cleanedAt)
  await assert.rejects(readFile(join(record.isolation.state, 'fake-session.json')), { code: 'ENOENT' })
  const files = await inputs(directory, record)
  const transcriptPath = join(directory, record.id, record.conversation)
  const original = await readFile(transcriptPath, 'utf8')
  await writeFile(transcriptPath, original + 'replaced\n')
  assert.equal(run(directory, 'score', '--run', record.id, '--answers', files.answersPath, '--transcript', transcriptPath).status, 2)
  await writeFile(transcriptPath, original)
  assert.equal(run(directory, 'score', '--run', record.id, '--answers', files.answersPath, '--transcript', transcriptPath).status, 0)
})

test('throwaway authentication copies only a dummy login with private permissions and removes it after the turn', async t => {
  const directory = await temporary(t)
  const source = join(directory, 'invoking-state')
  await mkdir(source)
  await writeFile(join(source, 'auth.json'), 'dummy test login')
  await writeFile(join(source, 'config.toml'), 'must not be copied')
  const { path, adapter } = await adapterFile(directory, 'require-auth')
  adapter.isolation.authentication = 'throwaway-codex-login'
  await writeFile(path, JSON.stringify(adapter))
  const execution = spawnSync(process.execPath, ['--import', join(root, 'tests/inputs/evaluation-capacity.ts'), join(root, 'scripts/eval.ts'), '--scenario', 'ambiguous-idea', '--mode', 'without',
    '--stage', 'baseline', '--adapter', path, '--results', directory, '--json'], { encoding: 'utf8', env: { ...testEnvironment(directory), CODEX_HOME: source } })
  const record = JSON.parse(execution.stdout).data
  assert.equal(record.turns[0].result.status, 'passed', execution.stdout)
  t.after(() => rm(record.fixture.path, { recursive: true, force: true }))
  t.after(() => rm(record.isolation.home, { recursive: true, force: true }))
  assert.equal(record.authenticatedVia, 'throwaway copy')
  await assert.rejects(readFile(join(record.isolation.state, 'auth.json')), { code: 'ENOENT' })
  await assert.rejects(readFile(join(record.isolation.state, 'config.toml')), { code: 'ENOENT' })
  assert.equal(await readFile(join(source, 'auth.json'), 'utf8'), 'dummy test login')
  await rm(join(source, 'auth.json'))
  const reply = spawnSync(process.execPath, [join(root, 'scripts/eval.ts'), 'turn', '--run', record.id, '--answer', '1',
    '--results', directory, '--json'], { encoding: 'utf8', env: { ...process.env, CODEX_HOME: source } })
  const failed = JSON.parse(reply.stdout).data
  assert.equal(failed.hostFailure, true)
  assert.equal(failed.isolation.verified, false)
  await assert.rejects(readFile(join(record.isolation.state, 'fake-session.json')), { code: 'ENOENT' })
  const files = await inputs(directory, record)
  assert.equal(run(directory, 'score', '--run', record.id, '--answers', files.answersPath,
    '--transcript', join(directory, record.id, record.conversation)).status, 2)
})
