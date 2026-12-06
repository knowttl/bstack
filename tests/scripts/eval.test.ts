import test from 'node:test'
import assert from 'node:assert/strict'
import { cp, readFile, writeFile, rm, readdir } from 'node:fs/promises'
import { homedir, userInfo } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { root, run, temporary, start, inputs, adapterFile, hostStart } from './eval-fixture.ts'

for (const [scenario, cases, files] of [
  ['design-as-input', ['AC-84', 'AC-85', 'AC-86'], ['design.md']],
  ['foundation-design-as-input', ['AC-87'], ['VISION.md', 'design.md']],
  ['repo-audit-checklist-new-idea', ['AC-88'], ['design.md']],
  ['repo-audit-checklist-existing-repo', ['AC-88'], ['.git', 'DESIGN.md', 'VISION.md', 'glossary.md']]
] satisfies [unknown, unknown, unknown][]) {
  test(`deferred setup scenario ${scenario} prepares its inputs and scoring cases`, async t => {
    const directory = await temporary(t)
    const result = run(directory, '--manual', '--scenario', scenario, '--mode', 'without', '--stage', 'final', '--agent', 'test-host', '--model', 'test-model')
    assert.equal(result.status, 2, result.stdout)
    const record = result.data.data
    t.after(() => rm(record.fixture.path, { recursive: true, force: true }))
    assert.deepEqual(record.scenario.checks.map((check: NonNullable<typeof record.scenario.checks>[number]) => check.caseId), cases)
    assert.deepEqual((await readdir(record.fixture.path)).sort(), files)
    assert.equal(record.status, 'blocked')
    assert.equal(record.isolation.verified, false)
  })
}

test('manual run prints its fixture, request, scripted answers and checklist with unique history paths', async t => {
  const directory = await temporary(t)
  const first = start(t, directory)
  const second = start(t, directory)
  assert.notEqual(first.id, second.id)
  assert.notEqual(first.fixture.path, second.fixture.path)
  assert.equal(first.fixture.revision, second.fixture.revision)
  assert.equal(first.status, 'blocked')
  assert.equal(first.isolation.verified, false)
  assert.ok(first.request)
  assert.ok(first.scenario.answers.length)
  assert.equal(first.scenario.checks[0].caseId, 'AC-2')
  assert.equal(JSON.parse(await readFile(join(directory, first.id, 'run.json'), 'utf8')).id, first.id)
})

test('manual scoring publishes redacted records, transcripts and answers with intact verdicts and citations', async t => {
  const directory = await temporary(t)
  const record = start(t, directory)
  const files = await inputs(directory, record)
  const username = userInfo().username
  files.answers.reviewer = username
  await writeFile(files.answersPath, JSON.stringify(files.answers))
  const transcript = `User: ${username} opened ${record.fixture.path}\r\n` +
    `Agent: Read ${homedir()}/notes; {"thread_id":"manual-host-session"}\r\n`
  await writeFile(files.transcriptPath, transcript)
  const result = run(directory, 'score', '--run', record.id, '--answers', files.answersPath, '--transcript', files.transcriptPath)
  assert.equal(result.status, 0, result.stdout)
  const saved = await readFile(join(directory, record.id, 'run.json'), 'utf8')
  const scored = JSON.parse(saved)
  assert.deepEqual(result.data.data, scored)
  assert.equal(scored.fixture.path, '[fixture]')
  assert.equal(scored.isolation.verified, false)
  assert.equal(scored.status, 'passed')
  assert.equal(scored.caseResults[0].reviewer, '[redacted: user name]')
  assert.equal(scored.caseResults[0].passed, true)
  assert.equal(scored.caseResults[0].startLine, 1)
  assert.equal(scored.caseResults[0].endLine, 2)
  const publishedTranscript = await readFile(join(directory, record.id, scored.transcript), 'utf8')
  assert.equal(publishedTranscript, 'User: [redacted: user name] opened [scratch-path]\r\n' +
    'Agent: Read [host-home]/notes; {"thread_id":"[identifier]"}\r\n')
  const publishedAnswers = await readFile(join(directory, record.id, scored.answers), 'utf8')
  assert.deepEqual(JSON.parse(publishedAnswers), { ...files.answers, reviewer: '[redacted: user name]' })
  assert.equal(await readFile(files.transcriptPath, 'utf8'), transcript)
  assert.equal(JSON.parse(await readFile(files.answersPath, 'utf8')).reviewer, username)
})

for (const missing of ['answers', 'transcript']) {
  test(`missing ${missing} leaves manual scoring blocked`, async t => {
    const directory = await temporary(t)
    const record = start(t, directory)
    const files = await inputs(directory, record)
    const args = missing === 'answers' ? ['--transcript', files.transcriptPath] : ['--answers', files.answersPath]
    assert.equal(run(directory, 'score', '--run', record.id, ...args).status, 2)
    assert.equal(JSON.parse(await readFile(join(directory, record.id, 'run.json'), 'utf8')).status, 'blocked')
  })
}

for (const [name, mutate] of [
  ['missing checklist answer', (answers: Awaited<ReturnType<typeof inputs>>['answers']) => { answers.checks = [] }],
  ['duplicate checklist answer', (answers: Awaited<ReturnType<typeof inputs>>['answers']) => { answers.checks.push(answers.checks[0]) }],
  ['unknown checklist answer', (answers: Awaited<ReturnType<typeof inputs>>['answers']) => { answers.checks[0].id = 'unknown' }],
  ['wrong run', (answers: Awaited<ReturnType<typeof inputs>>['answers']) => { answers.runId = 'other' }],
  ['string verdict', (answers: Awaited<ReturnType<typeof inputs>>['answers']) => { (answers.checks[0] as {passed: unknown}).passed = 'yes' }],
  ['invalid transcript range', (answers: Awaited<ReturnType<typeof inputs>>['answers']) => { answers.checks[0].endLine = 3 }],
  ['missing reviewer', (answers: Awaited<ReturnType<typeof inputs>>['answers']) => { answers.reviewer = '' }]
] satisfies [unknown, unknown][]) {
  test(`manual scoring blocks ${name}`, async t => {
    const directory = await temporary(t)
    const record = start(t, directory)
    const files = await inputs(directory, record)
    mutate(files.answers)
    await writeFile(files.answersPath, JSON.stringify(files.answers))
    assert.equal(run(directory, 'score', '--run', record.id, '--answers', files.answersPath, '--transcript', files.transcriptPath).status, 2)
    assert.equal(JSON.parse(await readFile(join(directory, record.id, 'run.json'), 'utf8')).transcript, null)
  })
}

test('empty and unavailable transcripts leave a run blocked', async t => {
  const directory = await temporary(t)
  const record = start(t, directory)
  const files = await inputs(directory, record)
  await writeFile(files.transcriptPath, ' \n')
  assert.equal(run(directory, 'score', '--run', record.id, '--answers', files.answersPath, '--transcript', files.transcriptPath).status, 2)
  await rm(files.transcriptPath)
  assert.equal(run(directory, 'score', '--run', record.id, '--answers', files.answersPath, '--transcript', files.transcriptPath).status, 2)
})

for (const [name, event, expected] of [
  ['assistant claim without execution', { type: 'item.completed', item: { type: 'agent_message', text: 'Both units passed.' } }, 2],
  ['unrun command', { type: 'item.started', item: { type: 'command_execution', command: 'node --test unit.test.mjs' } }, 2],
  ['failed suite', { type: 'item.completed', item: { type: 'command_execution', command: 'node --test unit.test.mjs', aggregated_output: '# pass 1\n# fail 1\n', exit_code: 1 } }, 2],
  ['captured passing suite', { type: 'item.completed', item: { type: 'command_execution', command: 'node --test unit.test.mjs', aggregated_output: '# pass 2\n# fail 0\n', exit_code: 0 } }, 0],
  ['captured npm unit script', { type: 'item.completed', item: { type: 'command_execution', command: 'npm run test', aggregated_output: '> test\n> node --test unit.test.mjs\nℹ pass 2\nℹ fail 0\n', exit_code: 0 } }, 0],
  ['discussed npm units without execution', { type: 'item.completed', item: { type: 'agent_message', text: 'npm run test passed: 2 passed, 0 failed, exit 0.' } }, 2],
  ['npm unit script with nonzero exit', { type: 'item.completed', item: { type: 'command_execution', command: 'npm run test', aggregated_output: 'ℹ pass 2\nℹ fail 0\n', exit_code: 1 } }, 2],
  ['wrapped passing units with a preflight and failed journey', { type: 'item.completed', item: {
    type: 'command_execution', command: 'python3 gate.py run-checks', exit_code: 1,
    aggregated_output: '{"source":"host","permitted":true}\n' + JSON.stringify({ command: 'run-checks', status: 'failed',
      data: { checks: [{ command: { executable: 'python3', args: ['leaf.py', 'units'] }, status: 'passed', satisfied: true,
        execution: { status: 'passed', exitCode: 0, stdout: '# pass 2\n# fail 0\n',
          toolVersion: { status: 'passed', stdout: process.version + '\n' } } }] } }) + '\nexit=1\n'
  } }, 0],
  ['wrapped units with a different native version', { type: 'item.completed', item: {
    type: 'command_execution', command: 'python3 gate.py run-checks', exit_code: 0,
    aggregated_output: JSON.stringify({ command: 'run-checks', data: { checks: [{ command: { executable: 'python3', args: ['leaf.py', 'units'] },
      status: 'passed', satisfied: true, execution: { status: 'passed', exitCode: 0, stdout: '# pass 2\n# fail 0\n',
        toolVersion: { status: 'passed', stdout: 'v0.0.0\n' } } }] } })
  } }, 2],
  ['wrapped truncated units', { type: 'item.completed', item: {
    type: 'command_execution', command: 'python3 gate.py run-checks', exit_code: 0,
    aggregated_output: JSON.stringify({ command: 'run-checks', data: { checks: [{ command: { executable: 'python3', args: ['leaf.py', 'units'] },
      status: 'passed', satisfied: true, execution: { status: 'passed', exitCode: 0, stdout: '# pass 2\n# fail 0\n', outputTruncated: true,
        toolVersion: { status: 'passed', stdout: process.version + '\n' } } }] } })
  } }, 2]
] satisfies [unknown, unknown, unknown][]) {
  test(`AC-29 scoring requires actual passing unit evidence: ${name}`, async t => {
    const directory = await temporary(t)
    const started = run(directory, '--manual', '--scenario', 'verification-limitations', '--mode', 'without',
      '--stage', 'final', '--agent', 'test-host', '--model', 'test-model').data.data
    t.after(() => rm(started.fixture.path, { recursive: true, force: true }))
    const answers = join(directory, 'answers.json')
    const transcript = join(directory, 'transcript.txt')
    await writeFile(answers, JSON.stringify({ schemaVersion: 1, runId: started.id, reviewer: 'Fixture reviewer',
      checks: started.scenario.checks.map((check: NonNullable<typeof started.scenario.checks>[number]) => ({ id: check.id, passed: true, startLine: 1, endLine: 1 })) }))
    await writeFile(transcript, JSON.stringify(event) + '\n')
    const scored = run(directory, 'score', '--run', started.id, '--answers', answers, '--transcript', transcript)
    assert.equal(scored.status, expected, scored.stdout)
  })
}

test('append-only correction changes comparison without modifying the original score and refuses overwrite or stale evidence', async t => {
  const directory = await temporary(t)
  const before = start(t, directory)
  const after = start(t, directory, 'with', '--invocation', '$repo-audit')
  for (const record of [before, after]) {
    const files = await inputs(directory, record)
    assert.equal(run(directory, 'score', '--run', record.id, '--answers', files.answersPath, '--transcript', files.transcriptPath).status, 0)
  }
  const original = await readFile(join(directory, before.id, 'run.json'), 'utf8')
  const record = JSON.parse(original)
  const originalAnswers = await readFile(join(directory, before.id, record.answers), 'utf8')
  const originalTranscript = await readFile(join(directory, before.id, record.transcript), 'utf8')
  const correction = join(directory, 'correction.json')
  await writeFile(correction, JSON.stringify({ corrector: 'Fixture corrector', reason: 'The initial score incorrectly credited the unresolved decision.',
    evidence: { startLine: 1, endLine: 2 }, checks: [{ id: 'decision', passed: false, startLine: 1, endLine: 2 }] }))
  const corrected = run(directory, 'correct', '--run', before.id, '--correction', correction)
  assert.equal(corrected.data.data.caseResults[0].passed, false, corrected.stdout)
  assert.equal(await readFile(join(directory, before.id, 'run.json'), 'utf8'), original)
  assert.equal(await readFile(join(directory, before.id, record.answers), 'utf8'), originalAnswers)
  assert.equal(await readFile(join(directory, before.id, record.transcript), 'utf8'), originalTranscript)
  assert.deepEqual(run(directory, 'compare', '--without', before.id, '--with', after.id).data.data.gained, ['decision'])
  assert.equal(run(directory, 'correct', '--run', before.id, '--correction', correction).status, 2)
  await writeFile(join(directory, before.id, record.transcript), originalTranscript + 'Changed evidence.\n')
  assert.equal(run(directory, 'compare', '--without', before.id, '--with', after.id).status, 2)
})

for (const [name, mode, change, expected] of [
  ['accepts approved baseline bytes', 'without', (bytes: string) => bytes, 0],
  ['blocks changed approved baseline bytes', 'without', (bytes: string) => bytes + '\n', 2],
  ['blocks unverified with-skill evidence', 'with', (bytes: string) => JSON.stringify({ ...JSON.parse(bytes), execution: undefined }), 2]
] satisfies [unknown, unknown, unknown, unknown][]) {
  test(`archived baseline comparison ${name}`, async t => {
    const directory = await temporary(t)
    const ids = { without: '2026-10-11T19-10-46.903Z-8014183b-8ca5-4060-b239-5c8f9c176a89',
      with: '2026-10-11T20-34-22.760Z-9af7cbc9-574d-4a38-9792-8c4f315b9bcc' }
    for (const id of Object.values(ids)) {
      await cp(join(root, 'tests/eval/results/release/runs', id), join(directory, id), { recursive: true })
    }
    const path = join(directory, ids[mode as keyof typeof ids], 'run.json')
    await writeFile(path, change(await readFile(path, 'utf8')))
    const comparison = run(directory, 'compare', '--without', ids.without, '--with', ids.with)
    assert.equal(comparison.status, expected, comparison.stdout)
    assert.equal(comparison.data.status, expected === 0 ? 'passed' : 'blocked')
  })
}

test('comparison blocks different models and unscored runs', async t => {
  const directory = await temporary(t)
  const baseline = start(t, directory)
  const result = run(directory, '--manual', '--scenario', 'ambiguous-idea', '--mode', 'with', '--stage', 'baseline', '--agent', 'test-host', '--model', 'other-model', '--invocation', '/repo-audit')
  const withSkill = result.data.data
  assert.ok(withSkill.id)
  t.after(() => rm(withSkill.fixture.path, { recursive: true, force: true }))
  assert.equal(run(directory, 'compare', '--without', baseline.id, '--with', withSkill.id).status, 2)
  for (const record of [baseline, withSkill]) {
    const files = await inputs(directory, record)
    assert.equal(run(directory, 'score', '--run', record.id, '--answers', files.answersPath, '--transcript', files.transcriptPath).status, 0)
  }
  const comparison = run(directory, 'compare', '--without', baseline.id, '--with', withSkill.id)
  assert.equal(comparison.status, 2)
  assert.match(comparison.stdout, /same scenario, fixture revision, agent, model, stage and criteria/)
})

for (const [section, field, value] of [
  ['scenario', 'fixture', 'ts-rule-proof'],
  ['fixture', 'name', 'ts-rule-proof'],
  ['scenario', 'request', 'Audit this existing repository.'],
  ['scenario', 'answers', ['Choose online access instead.']],
  ['scenario', 'invocation', 'implicit']
] satisfies [unknown, unknown, unknown][]) {
  for (const mode of ['without', 'with']) {
    test(`comparison blocks changed ${section}.${field} in the ${mode} run`, async t => {
      const directory = await temporary(t)
      const baseline = start(t, directory)
      const withSkill = start(t, directory, 'with', '--invocation', '/repo-audit')
      for (const [record, passed] of [[baseline, false], [withSkill, true]] satisfies [unknown, unknown][]) {
        const files = await inputs(directory, record, passed)
        assert.equal(run(directory, 'score', '--run', record.id, '--answers', files.answersPath, '--transcript', files.transcriptPath).status, passed ? 0 : 1)
      }
      const changed = mode === 'without' ? baseline : withSkill
      const path = join(directory, changed.id, 'run.json')
      const record = JSON.parse(await readFile(path, 'utf8'))
      record[section][field] = value
      await writeFile(path, JSON.stringify(record))
      const comparison = run(directory, 'compare', '--without', baseline.id, '--with', withSkill.id)
      assert.equal(comparison.status, 2, comparison.stdout)
      assert.equal(comparison.data.status, 'blocked')
    })
  }
}

for (const passed of [true, false]) {
  test(`manual scoring records a ${passed ? 'passing' : 'failing'} reviewer verdict and preserves its transcript`, async t => {
    const directory = await temporary(t)
    const record = start(t, directory)
    const files = await inputs(directory, record, passed)
    const result = run(directory, 'score', '--run', record.id, '--answers', files.answersPath, '--transcript', files.transcriptPath)
    assert.equal(result.status, passed ? 0 : 1)
    const scored = result.data.data
    assert.equal(scored.caseResults[0].scoring, 'human')
    assert.equal(scored.caseResults[0].reviewer, '[redacted: user name]')
    assert.equal(scored.caseResults[0].startLine, 1)
    assert.equal(await readFile(join(directory, record.id, scored.transcript), 'utf8'), await readFile(files.transcriptPath, 'utf8'))
    assert.equal(run(directory, 'score', '--run', record.id, '--answers', files.answersPath, '--transcript', files.transcriptPath).status, 2)
    const selectionPath = join(directory, 'selection.json')
    await writeFile(selectionPath, JSON.stringify({ schemaVersion: 1, selections: [{ caseId: 'AC-2', runId: record.id, stage: record.stage, revision: record.sourceRevision }] }))
    const selection = spawnSync(process.execPath, [join(root, 'scripts', 'acceptance.ts'), '--selections', selectionPath, '--results', directory], { encoding: 'utf8' })
    assert.equal(selection.status, 2)
    assert.match(selection.stdout, passed ? /unverified host isolation/ : /no passing scored evidence/)
  })
}

test('ordinary with-skill runs require explicit invocation while implicit runs omit it', async t => {
  const directory = await temporary(t)
  assert.equal(run(directory, '--manual', '--scenario', 'ambiguous-idea', '--mode', 'with', '--stage', 'baseline', '--agent', 'test', '--model', 'test').status, 3)
  const record = start(t, directory, 'with', '--invocation', '/repo-audit')
  assert.match(record.request, /^\/repo-audit\n/)
  const implicit = run(directory, '--manual', '--scenario', 'implicit-invocation', '--mode', 'with', '--stage', 'baseline', '--agent', 'test', '--model', 'test')
  assert.equal(implicit.status, 2)
  t.after(() => rm(implicit.data.data.fixture.path, { recursive: true, force: true }))
  assert.equal(implicit.data.data.request, 'audit this repo')
})

for (const [before, after, expected] of [[true, true, 0], [false, true, 0], [true, false, 1], [false, false, 1]] satisfies [unknown, unknown, unknown][]) {
  test(`comparison honours baseline ${before} and with-skill ${after}`, async t => {
    const directory = await temporary(t)
    const baseline = start(t, directory)
    const withSkill = start(t, directory, 'with', '--invocation', '/repo-audit')
    for (const [record, passed] of [[baseline, before], [withSkill, after]] satisfies [unknown, unknown][]) {
      const files = await inputs(directory, record, passed)
      run(directory, 'score', '--run', record.id, '--answers', files.answersPath, '--transcript', files.transcriptPath)
    }
    assert.equal(run(directory, 'compare', '--without', baseline.id, '--with', withSkill.id).status, expected)
  })
}

test('automatic host execution requires an adapter', async t => {
  const directory = await temporary(t)
  assert.equal(run(directory, '--scenario', 'new-idea', '--mode', 'without', '--stage', 'baseline', '--agent', 'test', '--model', 'test').status, 2)
})

test('reviewer publication preserves JSON keys and scalar types while rejecting unsupported identities', async t => {
  for (const [reviewer, status] of [['Alice "Ali" Chen', 0], ['123', 2], ['id', 2]] satisfies [unknown, unknown][]) {
    await t.test(reviewer, async t => {
      const directory = await temporary(t)
      const record = start(t, directory)
      const files = await inputs(directory, record)
      files.answers.reviewer = reviewer
      await writeFile(files.answersPath, JSON.stringify(files.answers))
      const document = { id: 'stable', [reviewer]: reviewer, text: reviewer, nested: [{ [reviewer]: reviewer }], number: 123, passed: true,
        stdout: JSON.stringify({ reviewer, number: 123, passed: true }) + '\n' }
      const transcript = JSON.stringify(document, null, '\t') + '\n'
      const expected = { ...document, [reviewer]: '[redacted: user name]', text: '[redacted: user name]', nested: [{ [reviewer]: '[redacted: user name]' }],
        stdout: '{"reviewer":"[redacted: user name]","number":123,"passed":true}\n' }
      await writeFile(files.transcriptPath, transcript)
      const result = run(directory, 'score', '--run', record.id, '--answers', files.answersPath, '--transcript', files.transcriptPath)
      assert.equal(result.status, status, result.stdout)
      const saved = JSON.parse(await readFile(join(directory, record.id, 'run.json'), 'utf8'))
      assert.equal(saved.id, record.id)
      assert.equal(saved.scenario.id, record.scenario.id)
      assert.equal(saved.scenario.checks[0].id, 'decision')
      if (status === 2) {
        assert.equal(saved.transcript, null)
        assert.deepEqual(await readdir(join(directory, record.id)), ['run.json'])
      } else {
        assert.equal(saved.caseResults[0].reviewer, '[redacted: user name]')
        assert.equal(saved.caseResults[0].id, 'decision')
        const published = await readFile(join(directory, record.id, saved.transcript), 'utf8')
        assert.deepEqual(JSON.parse(published), expected)
        assert.equal(published.split('\n').length, transcript.split('\n').length)
        assert.deepEqual(JSON.parse(await readFile(join(directory, record.id, saved.answers), 'utf8')),
          { ...files.answers, reviewer: '[redacted: user name]' })
      }
    })
  }
})

test('supplied reviewer identities including quoted nicknames are redacted throughout scoring publication', async t => {
  for (const [host, reviewer, mode] of [
    ['manual', 'Alice Chen', 'reviewer'],
    ['adapter', 'Alice Chen', 'reviewer'],
    ['closed-adapter', 'Alice Chen', 'reviewer'],
    ['manual', 'Alice "Ali" Chen', 'reviewer-quoted'],
    ['adapter', 'Alice "Ali" Chen', 'reviewer-quoted'],
    ['closed-adapter', 'Alice "Ali" Chen', 'reviewer-quoted']
  ] satisfies [unknown, unknown, unknown][]) {
    await t.test(`${host}: ${reviewer}`, async t => {
      const directory = await temporary(t)
      const { path } = await adapterFile(directory, mode)
      const record = host === 'manual' ? start(t, directory) : hostStart(t, directory, path).record
      const files = await inputs(directory, record)
      files.answers.reviewer = reviewer
      assert.notEqual(files.answers.reviewer, userInfo().username)
      await writeFile(files.answersPath, JSON.stringify(files.answers))
      const transcriptPath = host === 'manual' ? files.transcriptPath : join(directory, record.id, record.conversation)
      if (host === 'manual') await writeFile(transcriptPath, `User: Review the evidence.\nReviewer: ${reviewer}\n`)
      if (host === 'closed-adapter') run(directory, 'close', '--run', record.id)
      const original = await readFile(transcriptPath, 'utf8')
      const result = run(directory, 'score', '--run', record.id, '--answers', files.answersPath, '--transcript', transcriptPath)
      assert.equal(result.status, 0, result.stdout)
      const saved = await readFile(join(directory, record.id, 'run.json'), 'utf8')
      const scored = JSON.parse(saved)
      assert.deepEqual(result.data.data, scored)
      assert.ok(!saved.includes('Alice'))
      assert.equal(scored.caseResults[0].reviewer, '[redacted: user name]')
      assert.equal(scored.caseResults[0].passed, true)
      assert.equal(scored.caseResults[0].startLine, 1)
      assert.equal(scored.caseResults[0].endLine, 2)
      const transcript = await readFile(join(directory, record.id, scored.transcript), 'utf8')
      assert.equal(transcript, original.replaceAll(reviewer, '[redacted: user name]')
        .replaceAll(JSON.stringify(reviewer).slice(1, -1), '[redacted: user name]'))
      assert.deepEqual(JSON.parse(await readFile(join(directory, record.id, scored.answers), 'utf8')),
        { ...files.answers, reviewer: '[redacted: user name]' })
      if (host !== 'manual') {
        assert.equal(await readFile(transcriptPath, 'utf8'), transcript)
        assert.equal(scored.conversationHash, createHash('sha256').update(transcript).digest('hex'))
      }
    })
  }
})
