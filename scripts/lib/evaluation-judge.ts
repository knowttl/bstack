import type { Answers, EvaluationRecord } from './evaluation-types.ts'
import { chmod, copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { constants } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { performance } from 'node:perf_hooks'
import { randomUUID } from 'node:crypto'
import { root, text, object, array, readJSON, fail } from './evaluation.ts'
import { scoreChecks, validateScore, correctedScore } from './evaluation-scoring.ts'
import { createContainer, image } from './evaluation-container.ts'
import { validateData } from '../../runtime/scripts/lib/schema.ts'
import { hashBytes, canonicalJSON } from '../../runtime/scripts/lib/fingerprint.ts'
import { runCommand } from '../../runtime/scripts/lib/run.ts'

type JudgeConfig = { schemaVersion: number; model: string; host: string; executable: string; args: string[];
  versionArgs: string[]; timeoutMs: number; outputLimitBytes: number }
type CorpusEntry = { record: EvaluationRecord; transcript?: string }
type JudgeOptions = { directory?: string; corpus?: CorpusEntry[]; human?: Pick<Answers, 'checks'> }

const invoke = `const {readFileSync}=require('node:fs');const {spawnSync}=require('node:child_process');
const [input,configPath]=process.argv.slice(1);const config=JSON.parse(readFileSync(configPath));
const version=spawnSync(config.executable,config.versionArgs,{encoding:'utf8',timeout:config.timeoutMs,maxBuffer:config.outputLimitBytes});
if(version.status!==0||version.error)process.exit(1);
const result=spawnSync(config.executable,config.args,{input:readFileSync(input),encoding:'utf8',timeout:config.timeoutMs,maxBuffer:config.outputLimitBytes});
if(result.status!==0||result.error)process.exit(1);
process.stdout.write(JSON.stringify({output:result.stdout,toolVersion:version.stdout.trim()}));`

const processVersionCache = new Map<string, string>()

function spawnCaptured(executable: string, args: readonly string[], cwd: string, timeoutMs: number, outputLimitBytes: number, input?: string) {
  return new Promise<{ status: number | null; stdout: string; truncated: boolean; error: Error | null; durationMs: number }>(done => {
    const started = performance.now()
    let stdout = Buffer.alloc(0)
    let truncated = false
    let error: Error | null = null
    const proc = spawn(executable, args, { cwd, shell: false, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'ignore'] })
    proc.stdout!.on('data', chunk => {
      truncated ||= stdout.length + chunk.length > outputLimitBytes
      stdout = Buffer.concat([stdout, chunk]).subarray(-outputLimitBytes)
    })
    proc.on('error', failure => { error = failure })
    const timer = setTimeout(() => { error ??= new Error('timeout'); proc.kill('SIGKILL') }, timeoutMs)
    proc.on('close', code => {
      clearTimeout(timer)
      done({ status: code, stdout: stdout.toString('utf8'), truncated, error, durationMs: performance.now() - started })
    })
    if (input !== undefined) proc.stdin!.end(input)
  })
}

async function executeJudge(config: JudgeConfig, directory: string, input: string) {
  const home = join(directory, 'home')
  const work = join(directory, 'work')
  await mkdir(home, { mode: 0o700 })
  await mkdir(work)
  const resolvedArgs = config.args.map((arg) => arg.replaceAll('{model}', config.model))
  if (config.host === 'process') {
    const versionKey = canonicalJSON([config.executable, config.versionArgs])
    let toolVersion = processVersionCache.get(versionKey)
    if (toolVersion === undefined) {
      const version = await spawnCaptured(config.executable, config.versionArgs, directory, config.timeoutMs, config.outputLimitBytes)
      if (version.status !== 0 || version.error || version.truncated) fail('Judge execution failed or output was truncated. Inspect the private provider session before any retry.')
      toolVersion = version.stdout.trim()
      processVersionCache.set(versionKey, toolVersion)
    }
    const result = await spawnCaptured(config.executable, resolvedArgs, directory, config.timeoutMs, config.outputLimitBytes, input)
    if (result.status !== 0 || result.error || result.truncated) fail('Judge execution failed or output was truncated. Inspect the private provider session before any retry.')
    return { output: result.stdout, toolVersion, durationMs: result.durationMs }
  }
  const inputPath = join(home, 'input.json')
  const configPath = join(home, 'command.json')
  await writeFile(inputPath, input, { mode: 0o600 })
  await writeFile(configPath, JSON.stringify({ ...config, args: resolvedArgs }), { mode: 0o600 })
  async function child(executable: string, args: readonly string[]) {
    const result = await runCommand({ root: directory }, { executable, args, cwd: '.',
      versionArgs: ['--version'], timeoutMs: config.timeoutMs }, { outputLimitBytes: config.outputLimitBytes, exactOutput: true })
    if (result.status !== 'passed' || result.outputTruncated) fail('Judge execution failed or output was truncated. Inspect the private provider session before any retry.')
    return result
  }
  const name = `bstack-judge-${randomUUID()}`
  const login = join(home, '.claude', '.credentials.json')
  await mkdir(join(home, '.claude'), { mode: 0o700 })
  try {
    await copyFile(join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude'), '.credentials.json'), login, constants.COPYFILE_EXCL)
    await chmod(login, 0o600)
    await writeFile(join(home, '.claude.json'), JSON.stringify({ hasCompletedOnboarding: true }), { mode: 0o600 })
    const inspected = JSON.parse((await child('docker', ['image', 'inspect', image])).stdout)[0]
    if (!/^sha256:[a-f0-9]{64}$/.test(inspected.Id)) fail('Judge container requires an immutable image ID.')
    await createContainer(name, inspected.Id, [home, work], work,
      { HOME: home, CLAUDE_CONFIG_DIR: join(home, '.claude'), DISABLE_AUTOUPDATER: '1' })
    await child('docker', ['start', name])
    const result = await child('docker', ['exec', name, 'node', '-e', invoke, inputPath, configPath])
    return { ...JSON.parse(result.stdout), durationMs: result.durationMs, imageId: inspected.Id,
      recipeHash: hashBytes(await readFile(join(root, 'tests/eval/container/Dockerfile'))) }
  } finally {
    try {
      const removal = await runCommand({ root: directory }, { executable: 'docker', args: ['rm', '--force', name],
        cwd: '.', versionArgs: ['--version'], timeoutMs: 120000 })
      if (removal.status !== 'passed' && !/No such container/.test(removal.stderr)) fail('Judge container cleanup failed.')
    } finally { await rm(login, { force: true }) }
  }
}

export async function readJudge(path: string) {
  const config: JudgeConfig = await readJSON(path)
  validateData(object({ schemaVersion: { const: 1 }, model: text, host: { enum: ['process', 'claude-container'] }, executable: text, args: array({ type: 'string' }),
    versionArgs: array(text), timeoutMs: { type: 'integer' }, outputLimitBytes: { type: 'integer' } }), config)
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._:/-]*$/.test(config.model) ||
      !config.args.includes('{model}') || !config.versionArgs.length || config.timeoutMs < 1 || config.timeoutMs > 1800000 ||
      config.outputLimitBytes < 1 || config.outputLimitBytes > 16777216) fail('Judge requires a model, a {model} argument, timeoutMs 1..1800000 and outputLimitBytes 1..16777216.')
  if (config.host === 'claude-container' && (config.executable !== 'claude' ||
      canonicalJSON(config.versionArgs) !== canonicalJSON(['--version']) ||
      new Set(config.args.filter((arg) => arg.startsWith('--'))).size !== config.args.filter((arg) => arg.startsWith('--')).length ||
      !['--print', '--no-session-persistence', '--strict-mcp-config', '--disable-slash-commands', '--safe-mode'].every(arg => config.args.includes(arg)) ||
      config.args[config.args.indexOf('--tools') + 1] !== '' ||
      config.args[config.args.indexOf('--mcp-config') + 1] !== '{}' ||
      config.args[config.args.indexOf('--setting-sources') + 1] !== '' ||
      config.args[config.args.indexOf('--output-format') + 1] !== 'json' ||
      config.args[config.args.indexOf('--model') + 1] !== '{model}')) fail('Claude judge requires print JSON, the configured model, disabled tools, safe mode and no session persistence.')
  return config
}

export async function judgeInput(record: EvaluationRecord, transcript: string, { directory, corpus, human }: JudgeOptions = {}) {
  if (!transcript.trim()) fail('Judge requires a nonempty captured transcript.')
  const rubric = await readFile(join(root, 'tests/eval/judge/rubric.md'), 'utf8')
  let checks = record.scenario.checks.filter((check) => !check.machine)
  if (!checks.length) fail('This run has no conversation judgements. Use captured machine results.')
  const comparisons = checks.flatMap((check) => {
    const scenario = /Compare with the ([a-z0-9-]+) transcript\./.exec(check.question)?.[1]
    return scenario ? [{ checkId: check.id, scenario }] : []
  })
  const companions = []
  const pending: { checkId: string; scenario: string }[] = []
  if (comparisons.length) {
    let candidates = corpus
    if (!candidates) {
      candidates = []
      for (const entry of (await readdir(directory!, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
        if (!entry.isDirectory() || !/^[\dTZ.-]+-[0-9a-f-]{36}$/.test(entry.name)) continue
        let other: EvaluationRecord
        try { other = await readJSON(join(directory!, entry.name, 'run.json')) }
        catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT' || error instanceof SyntaxError) continue; throw error }
        if (other.id !== entry.name) fail('Companion run ID does not match its directory.')
        candidates.push({ record: other })
      }
      let batches: string[] = []
      try { batches = await readdir(join(directory!, 'batches')) }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error }
      for (const file of batches.filter(file => file.endsWith('.json')).sort()) {
        let batch
        try { batch = await readJSON(join(directory!, 'batches', file)) }
        catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT' || error instanceof SyntaxError) continue; throw error }
        for (const run of [{ record }, ...candidates]) {
          if (!batch.runIds.includes(run.record.id)) continue
          run.record.batchId = batch.id
        }
      }
    }
    for (const comparison of comparisons) {
      const cited = human?.checks.find(check => check.id === comparison.checkId)?.companionRunId
      let eligible = candidates.filter((run) => run.record.scenario.id === comparison.scenario &&
        (cited ? run.record.id === cited : record.sourceRevision && run.record.sourceRevision === record.sourceRevision && run.record.mode === record.mode &&
          (corpus || (record.batchId && run.record.batchId === record.batchId))))
        .sort((a, b) => a.record.id.localeCompare(b.record.id))
      if (!corpus) {
        const available = []
        for (const run of eligible) {
          try {
            const other = run.record.transcript ? await correctedScore(join(directory!, run.record.id), run.record) : run.record
            const path = other.transcript ?? other.conversation
            if (!path) continue
            available.push({ record: other, transcript: await readFile(join(directory!, other.id, path), 'utf8') })
          } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error }
        }
        eligible = available
      }
      eligible = eligible.filter((run) => run.transcript!.trim())
      const companion = cited || corpus ? eligible[0] :
        eligible.find((run) => Number.isInteger(record.repeatIndex) && run.record.repeatIndex === record.repeatIndex) ??
        eligible.find((run) => run.record.status === 'passed')
      if (!companion) { pending.push(comparison); continue }
      companions.push({ ...comparison, runId: companion.record.id, transcriptHash: hashBytes(companion.transcript!),
        transcript: companion.transcript!.trimEnd().split(/\r?\n/).map((text, index) => ({ line: index + 1, text })) })
    }
    checks = checks.filter((check) => !pending.some(item => item.checkId === check.id))
  }
  const input = { schemaVersion: 1, runId: record.id, rubric, checks,
    transcript: transcript.trimEnd().split(/\r?\n/).map((text, index) => ({ line: index + 1, text })), companions }
  return { input, pending, companions: companions.map(({ transcript, ...binding }) => binding),
    companionsHash: hashBytes(canonicalJSON(companions)), rubricHash: hashBytes(rubric), inputHash: hashBytes(canonicalJSON(input)),
    transcriptHash: hashBytes(transcript), criteriaHash: hashBytes(canonicalJSON(checks)) }
}

export async function judgeAnswers(config: JudgeConfig, record: EvaluationRecord, transcript: string, prepared: Awaited<ReturnType<typeof judgeInput>>) {
  const evidence = { model: config.model, configHash: hashBytes(canonicalJSON(config)), rubricHash: prepared.rubricHash,
    inputHash: prepared.inputHash, transcriptHash: prepared.transcriptHash, criteriaHash: prepared.criteriaHash,
    companions: prepared.companions, companionsHash: prepared.companionsHash, pending: prepared.pending }
  if (!prepared.input.checks.length) return { answers: { schemaVersion: 1, runId: record.id, reviewer: `judge:${config.model}`, checks: [] },
    evidence }
  const directory = await mkdtemp(join(tmpdir(), 'bstack-judge-'))
  try {
    const result = await executeJudge(config, directory, JSON.stringify({ ...prepared.input, reviewer: `judge:${config.model}` }) + '\n')
    let answers: Answers
    try {
      const response = JSON.parse(result.output)
      if (config.host === 'claude-container') {
        if (response.type !== 'result' || response.subtype !== 'success' || response.is_error) fail('Claude judge did not complete successfully.')
        answers = JSON.parse(response.result)
      } else answers = response
    } catch { fail('Judge did not return one JSON answers object.') }
    validateData(object({ schemaVersion: { const: 1 }, runId: text, reviewer: text, checks: scoreChecks }), answers)
    if (answers.checks.some((check) => Object.hasOwn(check, 'companionRunId'))) fail('Companion selection belongs to the retained human score, not judge output.')
    if (answers.reviewer !== `judge:${config.model}`) fail('Judge output names a different model.')
    const semantic = { ...record, scenario: { ...record.scenario, checks: prepared.input.checks } }
    validateScore(semantic, answers, transcript)
    return { answers, evidence: { ...evidence, toolVersion: result.toolVersion, durationMs: result.durationMs,
      ...(result.imageId ? { imageId: result.imageId, recipeHash: result.recipeHash } : {}) } }
  } finally { await rm(directory, { recursive: true, force: true }) }
}
