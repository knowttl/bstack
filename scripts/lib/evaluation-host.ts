import type { Adapter, AdapterRecord, EvaluationRecord, Execution, HostedRecord, Isolation } from './evaluation-types.ts'
import { chmod, copyFile, cp, mkdir, mkdtemp, readdir, readFile, realpath, rm } from 'node:fs/promises'
import { constants } from 'node:fs'
import { dirname, join, sep } from 'node:path'
import { homedir, tmpdir, userInfo } from 'node:os'
import { execFileSync } from 'node:child_process'
import { root, text, object, array, readJSON, fail, skillNames, evaluatedSkills } from './evaluation.ts'
import { validateData } from '../../runtime/scripts/lib/schema.ts'
import { resolvePath } from '../../runtime/scripts/lib/paths.ts'
import { hashBytes, canonicalJSON } from '../../runtime/scripts/lib/fingerprint.ts'
import { runCommand } from '../../runtime/scripts/lib/run.ts'
import { scopeMessage } from './evaluation-scope.ts'
import { containerTurn } from './evaluation-container.ts'

type RedactionContext = Partial<Pick<EvaluationRecord, 'sessionId' | 'caseResults'>> & {
  fixture?: Partial<EvaluationRecord['fixture']>; isolation?: Partial<Isolation>
}

const cachedUsername = userInfo().username
const cachedGroup = process.platform === 'win32' ? cachedUsername : execFileSync('id', ['-gn'], { encoding: 'utf8' }).trim()
const skillHashCache = new Map<string, string>()

export function redactEvidence(content: string, record?: RedactionContext) {
  const username = cachedUsername
  const group = cachedGroup
  const replacements = ([
    [record?.fixture?.path, '[fixture]'],
    [record?.isolation?.home, '[isolated-home]'],
    [homedir(), '[host-home]'],
    [record?.sessionId, '[identifier]'],
    ...[...content.matchAll(/(?:thread_id|sessionId)\\?":\s*\\?"([^"\\]+)/g)].map(match => [match[1], '[identifier]']),
    ...(record?.caseResults ?? []).filter(check => !check.reviewer.startsWith('judge:')).map(check => [check.reviewer.trim(), '[redacted: user name]']),
    [username, '[redacted: user name]'],
    [group, '[redacted: user name]']
  ] as [string | null | undefined, string][]).filter((entry): entry is [string, string] => {
    const [value, placeholder] = entry
    return Boolean(value && (placeholder === '[redacted: user name]' ? value !== placeholder : !/^[\[<]/.test(value)))
  })
  const names = replacements.sort((a, b) => b[0].length - a[0].length)
  const scratch = tmpdir().replace(/[\\/]$/, '')
  function redact(value: string, decoded = false): string {
    let serialized
    try { serialized = JSON.parse(value) } catch {}
    if ((serialized !== null && typeof serialized === 'object') || (!decoded && typeof serialized === 'string')) {
      const strings = new Map<string, string>()
      function walk(node: unknown) {
        if (typeof node === 'string') strings.set(node, redact(node, true))
        else if (node !== null && typeof node === 'object') Object.values(node).forEach(walk)
      }
      walk(serialized)
      return value.replace(/"(?:[^"\\\x00-\x1f]|\\.)*"/g, (part, offset) => {
        if (/^\s*:/.test(value.slice(offset + part.length))) return part
        const original = JSON.parse(part)
        const replacement = strings.get(original)
        return replacement === undefined || replacement === original ? part : JSON.stringify(replacement)
      })
    }
    if (/[\r\n]/.test(value)) return value.split(/(\r\n|\r|\n)/).map((part, index) => index % 2 ? part : redact(part, decoded)).join('')
    for (const [name, placeholder] of names) {
      value = value.replace(new RegExp(`(?<![\\p{L}\\p{N}_-])${RegExp.escape(name)}(?![\\p{L}\\p{N}_-])`, 'gu'), () => placeholder)
    }
    value = value.replace(new RegExp(`${RegExp.escape(scratch)}[/\\\\]+[^\\s"'\\\\;<>]+`, 'g'), '[scratch-path]')
      .replace(/(?:\/private)?\/tmp\/[^\s"'\\;<>]+/g, '[scratch-path]')
      .replace(/\/(?:home|Users)\/[^\s/"'\\;<>]+/g, '[host-home]')
    return value.replace(/"(?:[^"\\\x00-\x1f]|\\.)*"/g, part => {
      let original
      try { original = JSON.parse(part) } catch { return part }
      const replacement = redact(original, true)
      return replacement === original ? part : JSON.stringify(replacement)
    })
  }
  return redact(content)
}

export async function readAdapter(path: string, scenarioId: string) {
  const adapter: Adapter = await readJSON(path)
  const schema = object({ schemaVersion: { const: 1 }, tier: { const: 'full' }, executable: text, args: array(text), cwd: { const: '.' },
    versionArgs: array(text), timeoutMs: { type: 'integer' }, outputLimitBytes: { type: 'integer' },
    invocation: object({ agent: text, model: text, explicit: text, protocol: { const: 'codex-exec-jsonl' }, resumeArgs: array(text) }),
    isolation: object({ stateDirectory: { const: '.codex' }, discoveryPaths: array(text), systemDiscoveryPaths: array(text), skillsPath: text,
      authentication: { enum: ['none', 'throwaway-codex-login'] } })
  })
  schema.required = schema.required.filter(key => key !== 'tier')
  validateData(schema, adapter)
  if (adapter.timeoutMs < 1 || adapter.timeoutMs > 1800000) fail('Adapter timeoutMs must be between 1 and 1800000.')
  if (adapter.outputLimitBytes < 1 || adapter.outputLimitBytes > 16777216) fail('Adapter outputLimitBytes must be between 1 and 16777216.')
  if (!adapter.args.includes('{message}') || !adapter.invocation.resumeArgs.includes('{message}') ||
      !adapter.invocation.resumeArgs.includes('{sessionId}')) fail('Adapter requires message and resume session placeholders.')
  for (const args of [adapter.args, adapter.invocation.resumeArgs]) {
    if (!args.includes('--json') || args[args.indexOf('--model') + 1] !== adapter.invocation.model ||
        !args.includes('--ignore-user-config') || !args.includes('--no-daemon')) fail('Codex turns require JSONL, the declared model, ignored user config and a separate process.')
  }
  if (adapter.args.some((arg) => ['resume', '--last', '--ephemeral'].includes(arg))) fail('Opening turns must create a fresh resumable thread.')
  if (canonicalJSON(adapter.isolation.discoveryPaths) !== canonicalJSON(['.agents/skills', '.codex/skills']) ||
      canonicalJSON(adapter.isolation.systemDiscoveryPaths) !== canonicalJSON(['/etc/codex/skills']) ||
      adapter.isolation.skillsPath !== '.agents/skills') fail('Use the documented Codex discovery paths and staging destination.')
  if (!adapter.invocation.explicit.includes('{skill}')) fail('Adapter explicit invocation requires the skill placeholder.')
  if (['research-main-typescript', 'research-main-python'].includes(scenarioId)) {
    const disableSubagents = (args: readonly string[]) => {
      const index = args.findIndex(arg => ['{sessionId}', '{message}'].includes(arg))
      return [...args.slice(0, index), '--disable', 'multi_agent', '--disable', 'multi_agent_v2',
        '--disable', 'multi_agent_v2_dynamic_tools', '-c', 'agents.enabled=false', ...args.slice(index)]
    }
    adapter.args = disableSubagents(adapter.args)
    adapter.invocation.resumeArgs = disableSubagents(adapter.invocation.resumeArgs)
  }
  return adapter
}

async function files(directory: string): Promise<string[]> {
  let entries
  try { entries = await readdir(directory, { withFileTypes: true }) } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
  const result = []
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name === 'node_modules') continue
    const path = join(directory, entry.name)
    if (entry.isSymbolicLink()) fail(`Cannot verify discovery through a symbolic link: ${path}. Use the manual procedure.`)
    if (entry.isDirectory()) result.push(...await files(path))
    else if (entry.isFile()) result.push(path)
  }
  return result
}

async function snapshot(directory: string) {
  return hashBytes(canonicalJSON(await Promise.all((await files(directory)).map(async (path) =>
    [path.slice(directory.length), hashBytes(await readFile(path))]))))
}

async function stagedHash(isolation: Isolation) {
  return hashBytes(canonicalJSON(await Promise.all(isolation.skills.map(async (skill) =>
    [skill, await snapshot(join(isolation.skillsPath, skill))]))))
}

export function candidateSkillHash(revision: string, skills: readonly string[]) {
  return hashBytes(canonicalJSON(skills.map((skill) => [skill, committedSkillHash(revision, skill)])))
}

function committedSkillHash(revision: string, skill: string) {
  const cacheKey = `${revision}:${skill}`
  const cached = skillHashCache.get(cacheKey)
  if (cached) return cached
  const prefix = `skills/${skill}`
  const paths = execFileSync('git', ['ls-tree', '-r', '--name-only', '-z', revision, '--', prefix], { cwd: root, encoding: 'utf8' })
    .split('\0').filter(path => path && !path.split('/').includes('node_modules'))
  paths.sort((left, right) => {
    const a = left.split('/'), b = right.split('/')
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      const order = a[i].localeCompare(b[i])
      if (order) return order
    }
    return a.length - b.length
  })
  const entries: [string, string][] = []
  if (paths.length) {
    const input = paths.map(path => `${revision}:${path}\n`).join('')
    const output = execFileSync('git', ['cat-file', '--batch'], { cwd: root, input, maxBuffer: 64 * 1024 * 1024 })
    let offset = 0
    for (const path of paths) {
      const newline = output.indexOf(10, offset)
      const header = output.subarray(offset, newline).toString('utf8')
      const size = Number(header.split(' ').at(-1))
      const start = newline + 1
      const bytes = output.subarray(start, start + size)
      entries.push([path.slice(prefix.length).replaceAll('/', sep), hashBytes(bytes)])
      offset = start + size + 1
    }
  }
  const digest = hashBytes(canonicalJSON(entries))
  skillHashCache.set(cacheKey, digest)
  return digest
}

function isolatedEnvironment(isolation: Isolation) {
  const inherited = Object.fromEntries(['PATH', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'TMPDIR', 'LANG', 'LC_ALL', 'TERM']
    .filter(name => process.env[name] !== undefined).map(name => [name, process.env[name]]))
  const home = isolation.home
  return { ...inherited, HOME: home, USERPROFILE: home, CODEX_HOME: isolation.state,
    XDG_CONFIG_HOME: join(home, 'config'), XDG_CACHE_HOME: join(home, 'cache'), LOCALAPPDATA: join(home, 'cache'),
    TMPDIR: join(home, 'tmp'), TMP: join(home, 'tmp'), TEMP: join(home, 'tmp') }
}

export async function isolate(record: AdapterRecord, expectedSkillHash?: string | null) {
  const { adapter, fixture, mode } = record
  const home = await realpath(await mkdtemp(join(tmpdir(), 'bstack-agent-')))
  await chmod(home, 0o700)
  await mkdir(join(home, adapter.isolation.stateDirectory), { mode: 0o700 })
  await mkdir(join(home, 'cache'))
  await mkdir(join(home, 'tmp'), { mode: 0o700 })
  const discoveryPaths = adapter.isolation.discoveryPaths.map((path) => join(home, path))
  // Non-Git idea fixtures may cause host discovery to walk to the filesystem root.
  let parent = await realpath(fixture.path)
  for (;;) {
    discoveryPaths.push(join(parent, '.agents', 'skills'), join(parent, '.codex', 'skills'))
    if (dirname(parent) === parent) break
    parent = dirname(parent)
  }
  discoveryPaths.push(...adapter.isolation.systemDiscoveryPaths)
  const skillsPath = await resolvePath(home, adapter.isolation.skillsPath)
  const isolation: Isolation = record.isolation = { home, state: join(home, adapter.isolation.stateDirectory), discoveryPaths: [...new Set(discoveryPaths)],
    skillsPath, skills: mode === 'with' ? await evaluatedSkills(record.scenario, record.stage) : [], skillHash: null, verified: false,
    method: 'Fresh HOME, CODEX_HOME and cache, fresh exec thread and discovery inventory.' }
  await verifyIsolation(isolation, 'without')
  if (mode === 'with') {
    if (record.stage === 'final') {
      const installEnv: NodeJS.ProcessEnv = {
        ...isolatedEnvironment(isolation),
        ...(process.env.BSTACK_SEED_DIR ? { BSTACK_SEED_DIR: process.env.BSTACK_SEED_DIR } : {}),
        ...(process.env.NODE_COMPILE_CACHE ? { NODE_COMPILE_CACHE: process.env.NODE_COMPILE_CACHE } : {})
      }
      const result = await runCommand({ root }, { executable: process.execPath,
        args: ['install/install.mjs', '--scope', 'user', '--host', 'agents', '--json'], cwd: '.',
        versionArgs: ['--version'], timeoutMs: 120000 }, { env: installEnv, outputLimitBytes: 16777216 })
      record.installer = result
      if (result.status !== 'passed' || result.outputTruncated) fail('Final evaluation requires a completed release installer run.')
    } else for (const skill of isolation.skills) await cp(join(root, 'skills', skill), join(skillsPath, skill), { recursive: true, dereference: true })
    isolation.skillHash = await stagedHash(isolation)
    if (expectedSkillHash && isolation.skillHash !== expectedSkillHash) fail('Staged skill does not match the committed batch candidate.')
  }
  await verifyIsolation(isolation, mode)
}

export async function verifyIsolation(isolation: Isolation, mode: string) {
  isolation.verified = false
  const discovered = []
  const names = await skillNames()
  for (const directory of isolation.discoveryPaths) {
    for (const path of await files(directory)) {
      if (!path.endsWith('SKILL.md')) continue
      const name = /^name:\s*["']?([^"'\s]+)["']?\s*$/m.exec(await readFile(path, 'utf8'))?.[1]
      if (names.includes(name!)) discovered.push(path)
    }
  }
  isolation.discovered = [...new Set(discovered)]
  const expected = mode === 'with' ? isolation.skills.map((skill) => join(isolation.skillsPath, skill, 'SKILL.md')) : []
  if (canonicalJSON(isolation.discovered.sort()) !== canonicalJSON(expected.sort()) ||
      (mode === 'with' && await stagedHash(isolation) !== isolation.skillHash)) fail('Host isolation changed or bstack skill discovery does not match the run mode. Restore the isolated fixture and skills before scoring.')
  isolation.verified = true
  isolation.checkedAt = new Date().toISOString()
}

export async function hostTurn(record: HostedRecord, message: string) {
  if (record.isolation.cleanedAt) fail('This conversation is closed. Create a fresh run.')
  await verifyIsolation(record.isolation, record.mode)
  const env = isolatedEnvironment(record.isolation)
  const template = record.sessionId ? record.adapter.invocation.resumeArgs : record.adapter.args
  const args = template.map((arg) => arg === '{message}' ? scopeMessage(record, message) : arg === '{sessionId}' ? record.sessionId! : arg)
  const login = join(record.isolation.state, 'auth.json')
  try {
    if (record.adapter.isolation.authentication === 'throwaway-codex-login') {
      await copyFile(join(process.env.CODEX_HOME ?? join(homedir(), '.codex'), 'auth.json'), login, constants.COPYFILE_EXCL)
      await chmod(login, 0o600)
      record.authenticatedVia = 'throwaway copy'
    }
    await containerTurn(record, args, env, async result => {
      record.tools.agent = result.toolVersion.stdout.trim()
      const turn: { message: string; result: Execution; sessionId: string | null } = { message, result, sessionId: null }
      record.turns.push(turn)
      if (result.status !== 'passed' || result.outputTruncated) fail(`Host turn unavailable or incomplete (${result.error ?? result.exitCode}). Follow the manual procedure.`, 'blocked')
      let events
      try { events = result.stdout.trim().split(/\r?\n/).map(line => JSON.parse(line)) }
      catch { fail('Host did not complete a turn in the expected conversation. Follow the manual procedure.') }
      const sessions = events.filter((event: NonNullable<typeof events>[number]) => event.type === 'thread.started').map(event => event.thread_id)
      if (sessions.length !== 1 || typeof sessions[0] !== 'string' || !sessions[0] ||
          (record.sessionId && sessions[0] !== record.sessionId) || !events.some((event: NonNullable<typeof events>[number]) => event.type === 'turn.completed') ||
          events.some((event: NonNullable<typeof events>[number]) => ['turn.failed', 'error'].includes(event.type))) fail('Host did not complete a turn in the expected conversation. Follow the manual procedure.')
      await verifyIsolation(record.isolation, record.mode)
      record.sessionId = sessions[0]
      turn.sessionId = record.sessionId
    })
  } finally {
    if (record.adapter.isolation.authentication === 'throwaway-codex-login') await rm(login, { force: true })
  }
}

export async function closeHost(record: HostedRecord, directory: string) {
  if (record.isolation.cleanedAt) return
  try {
    record.isolation.verified = false
    await verifyIsolation(record.isolation, record.mode)
    if (!record.hostFailure && record.turns.length && record.turns.every((turn) => turn.sessionId)) {
      record.conversationHash = hashBytes(await readFile(join(directory, record.conversation)))
    } else record.isolation.verified = false
  } finally {
    await rm(record.isolation.home, { recursive: true, force: true })
    record.isolation.cleanedAt = new Date().toISOString()
  }
}
