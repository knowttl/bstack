import type { Adapter, EvaluationRecord, MachineCheck, Scenario } from './evaluation-types.ts'
import { readFile, readdir, stat } from 'node:fs/promises'
import { availableParallelism, cpus } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { parse } from 'acorn'
import { validateData, validateIds } from '../../runtime/scripts/lib/schema.ts'
import type { Schema } from '../../runtime/scripts/lib/schema.ts'
import { CommandError } from '../../runtime/scripts/lib/result.ts'
import type { Status } from '../../runtime/scripts/lib/result.ts'
import { canonicalJSON, hashBytes } from '../../runtime/scripts/lib/fingerprint.ts'

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
export const text = { type: 'string', minLength: 1 }

export function object(properties: Record<string, Schema>) {
  return { type: 'object', additionalProperties: false, required: Object.keys(properties), properties }
}

export function array(items: Schema) { return { type: 'array', items } }
export function fail(message: string, status: Status = 'blocked'): never {
  throw new CommandError(status, [{ code: 'invalid-evidence', message, fix: 'Use the format and prerequisites in docs/evaluation.md.' }])
}
export async function readJSON(path: string) { return JSON.parse(await readFile(path, 'utf8')) }

function validateMachine(machine: MachineCheck) {
  const text = { type: 'string', minLength: 1 }
  const fields: Record<string, Record<string, unknown>> = {
    fixtureUnchanged: {}, installerPassed: {},
    opened: { patterns: { type: 'array', minItems: 1, items: text } },
    notOpened: { patterns: { type: 'array', minItems: 1, items: text } },
    command: { executable: text, args: { type: 'array', items: { type: 'string' } } },
    citeCheck: { report: text }, filesEqual: { paths: { type: 'array', minItems: 2, items: text } },
    contains: { path: text, text }
  }
  const properties = { type: { enum: Object.keys(fields) }, ...fields[machine.type] }
  validateData({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties }, machine)
}

export async function fixtureHash(name: string) {
  const directory = join(root, 'tests', 'fixtures')
  const fixtures = await readJSON(join(directory, 'fixtures.json'))
  const fixture = { ...fixtures[fixtures[name].base], ...fixtures[name] }
  const inputs: [string, string][] = []
  async function collect(path: string, key: string) {
    if ((await stat(path)).isDirectory()) {
      for (const entry of (await readdir(path)).sort()) await collect(join(path, entry), `${key}/${entry}`)
    } else inputs.push([key, hashBytes(await readFile(path))])
  }
  const source = fixture.source ?? fixture.base ?? name
  for (const file of fixture.files) await collect(join(directory, source, file), `${source}/${file}`)
  if (fixture.overlay) await collect(join(directory, name, fixture.overlay), `${name}/${fixture.overlay}`)
  if (fixture.kitPlan) await collect(join(directory, name, fixture.kitPlan), `${name}/${fixture.kitPlan}`)
  await collect(join(directory, name, 'sanity.ts'), `${name}/sanity.ts`)
  if (source !== name) {
    const sanitySource = await readFile(join(directory, name, 'sanity.ts'), 'utf8')
    if (sanitySource.includes('sanity.ts')) {
      const transformed = (await (await import('esbuild')).transform(sanitySource, { loader: 'ts', format: 'esm', target: 'node24' })).code
      if (parse(transformed, { ecmaVersion: 'latest', sourceType: 'module' }).body.some(node => node.type === 'ImportDeclaration' &&
          resolve(directory, name, node.source.value as string) === join(directory, source, 'sanity.ts'))) {
        await collect(join(directory, source, 'sanity.ts'), `${source}/sanity.ts`)
      }
    }
  }
  await collect(join(directory, 'build.ts'), 'build.ts')
  return hashBytes(canonicalJSON({ fixture, inputs }))
}

export function isApprovedBaseline(record: EvaluationRecord, recordBytes: Buffer | string) {
  return record.id === '2026-10-11T19-10-46.903Z-8014183b-8ca5-4060-b239-5c8f9c176a89' &&
    hashBytes(recordBytes) === '4930d2928e98e6d162fbb8052d2884be0d7d40c5994a453b17b6b60cc42a732a'
}

export function verifiedExecution(record: EvaluationRecord) {
  const execution = record.execution
  if (!execution) return false
  const mounts = [record.fixture.path, record.isolation.home].map(path => ({ Type: 'bind', Source: path, Destination: path, RW: true }))
  return execution.method === 'docker' && /^sha256:[a-f0-9]{64}$/.test(execution.imageId) &&
    /^[a-f0-9]{64}$/.test(execution.recipeHash) && execution.turns?.length === record.turns?.length && execution.turns.length > 0 &&
    execution.turns.every((turn) => turn.verified && turn.removedAt && turn.imageId === execution.imageId &&
      /^\d+:\d+$/.test(turn.user) && turn.network === 'bridge' && turn.privileged === false &&
      canonicalJSON(turn.publishedPorts) === '[]' && canonicalJSON(turn.mounts) === canonicalJSON(mounts) &&
      canonicalJSON(turn.toolchain) === canonicalJSON(execution.toolchain) &&
      ['node', 'git', 'npm', 'agent'].every(key => typeof turn.toolchain?.[key] === 'string' && (!record.tools[key] || record.tools[key] === turn.toolchain[key])))
}

export function options<Value extends string, Flag extends string = never>(args: readonly string[], values: Value[], flags: Flag[] = []) {
  const result: Record<string, string | boolean> = {}
  for (let i = 0; i < args.length; i++) {
    const name = args[i].startsWith('--') ? args[i].slice(2) : ''
    if (![...values, ...flags, 'json'].includes(name) || Object.hasOwn(result, name)) fail(`Unknown or repeated argument: ${args[i]}. Allowed: ${[...values, ...flags, 'json'].map(name => `--${name}`).join(', ')}`, 'usage-error')
    if ((flags as readonly string[]).includes(name) || name === 'json') result[name] = true
    else if (!args[i + 1] || args[i + 1].startsWith('--')) fail(`Missing value for ${args[i]}`, 'usage-error')
    else result[name] = args[++i]
  }
  return result as Partial<Record<Value, string> & Record<Flag | 'json', boolean>>
}

export async function skillNames() { return Object.keys(await readJSON(join(root, 'runtime', 'skills.json'))) }

export async function evaluatedSkills(definition: Scenario, stage: string) { return stage === 'final' ? await skillNames() : definition.skills }

export const explicitInvocation = (adapter: Adapter, definition: Scenario) => adapter.invocation.explicit.replace('{skill}', definition.skills[0])

const sharedOwner = 'shared'

export async function scenario(id: string) {
  const scenarios: { scenarios: Scenario[] } = await readJSON(join(root, 'tests', 'eval', 'scenarios', 'scenarios.json'))
  const schema = object({ schemaVersion: { const: 1 }, scenarios: array({ ...object({
    id: text, tier: { enum: ['smoke', 'full'] }, fixture: text, skills: { ...array(text), minItems: 1 }, request: text, answers: array(text), checkpoints: array(text),
    mode: { enum: ['without', 'with'] },
    invocation: { enum: ['explicit', 'implicit'] }, checks: array({ ...object({ id: text, caseId: text, skill: text, question: text,
      machine: { type: 'object' } }), required: ['id', 'caseId', 'skill', 'question'] })
  }), required: ['id', 'tier', 'fixture', 'skills', 'request', 'answers', 'checkpoints', 'invocation', 'checks'] }) })
  validateData(schema, scenarios)
  validateIds(scenarios.scenarios, '$/scenarios')
  const fixtures = await readJSON(join(root, 'tests', 'fixtures', 'fixtures.json'))
  const registry = await readJSON(join(root, 'tests', 'acceptance', 'cases.json'))
  const names = await skillNames()
  for (const item of scenarios.scenarios) {
    validateIds(item.checks, '$/checks')
    if (!Object.hasOwn(fixtures, item.fixture) || !item.checks.length || !item.checkpoints.length || new Set(item.checkpoints).size !== item.checkpoints.length) fail(`Invalid scenario: ${item.id}`)
    if (new Set(item.skills).size !== item.skills.length || item.skills.some((skill) => !names.includes(skill))) fail(`Invalid scenario skills: ${item.id}`)
    for (const check of item.checks) {
      const owner = registry.cases.find((entry: NonNullable<typeof registry.cases>[number]) => entry.id === check.caseId)
      if (!owner) fail(`Unknown acceptance ID: ${check.caseId}`)
      if (!item.skills.includes(check.skill)) fail(`Check ${check.id} tests ${check.skill}, which scenario ${item.id} does not stage.`)
      if (owner.skill !== check.skill) fail(`Check ${check.id} tests ${check.skill}, but ${check.caseId} belongs to ${owner.skill}.`)
      if (check.machine) validateMachine(check.machine)
    }
  }
  const selected = scenarios.scenarios.find((item) => item.id === id)
  if (!selected) fail(`Unknown scenario: ${id}`, 'usage-error')
  return selected
}

export async function checkRegistry(path: string) {
  const registry = await readJSON(path)
  validateData(object({ schemaVersion: { const: 1 }, cases: array(object({
    id: text, skill: text, ownerTask: { ...array(text), minItems: 1 }, criterionSource: text, evidenceType: { enum: ['automated', 'agent', 'manual'] },
    procedure: { type: 'object' }
  })) }), registry)
  validateIds(registry.cases, '$/cases')
  const names = await skillNames()
  for (const item of registry.cases) if (item.skill !== sharedOwner && !names.includes(item.skill)) fail(`Unknown skill for ${item.id}: ${item.skill}`)
  const design = await readFile(join(root, 'docs', 'design.md'), 'utf8')
  const section = design.split('### Acceptance cases\n')[1].split('## Evidence and limitations')[0]
  const ids = [...section.matchAll(/^(\d+)\. /gm)].map(match => `AC-${match[1]}`)
  if (registry.cases.length !== ids.length || ids.some(id => !registry.cases.some((item: NonNullable<typeof registry.cases>[number]) => item.id === id))) fail('Registry must register every design acceptance ID exactly once.')
  const plan = await readFile(join(root, 'docs', 'implementation-plan.md'), 'utf8')
  const assignments = new Map<string, string[]>()
  for (const row of plan.split('## Acceptance case coverage\n')[1].matchAll(/^\| (T[\da.]+) \| ([^|]+) \|/gm)) {
    for (const id of row[2].match(/AC-\d+/g)!) assignments.set(id, [...(assignments.get(id) ?? []), row[1]])
  }
  const suites = Object.values(await readJSON(join(root, 'tests', 'tasks.json'))).flat()
  const automated = new Map<string, Set<string>>()
  for (const item of registry.cases) {
    if (JSON.stringify([...item.ownerTask].sort()) !== JSON.stringify(assignments.get(item.id)?.sort())) fail(`Owner tasks must match the implementation plan for ${item.id}`)
    if (item.criterionSource !== `docs/design.md#${item.id}`) fail(`Invalid criterion source for ${item.id}`)
    const procedure = item.procedure
    if (procedure.status === 'planned') {
      validateData(object({ status: { const: 'planned' }, description: text }), procedure)
      if (!procedure.description.trim()) fail(`Empty procedure for ${item.id}`)
    } else {
      validateData(object({ status: { const: 'completed' }, path: text, name: text, artifacts: { ...array(text), minItems: 1 } }), procedure)
      if (item.evidenceType === 'automated') {
        if (!suites.includes(procedure.path)) fail(`Unregistered test: ${procedure.path}`)
        if (!automated.has(procedure.path)) automated.set(procedure.path, new Set())
        automated.get(procedure.path)!.add(procedure.name)
      } else {
        if (procedure.path !== 'tests/eval/scenarios/scenarios.json') fail('Agent and manual procedures must name a scenario.')
        if (item.id !== 'AC-46' || procedure.name !== 'all-scenario-comparisons') {
          const definition = await scenario(procedure.name)
          if (!definition.checks.some((check) => check.caseId === item.id)) fail(`Scenario ${procedure.name} does not check ${item.id}`)
        }
      }
      for (const file of [procedure.path, ...procedure.artifacts]) {
        if (!(await stat(resolve(root, file))).isFile() || !(await readFile(resolve(root, file))).length) fail(`Evidence is missing or empty: ${file}`)
      }
    }
  }
  const entries = [...automated.entries()]
  const limit = Math.max(1, Math.min(availableParallelism(), Math.floor(cpus().length / 3)))
  const workerCount = Math.min(limit, entries.length)
  const batches: [string, Set<string>][][] = Array.from({ length: workerCount }, () => [])
  entries.forEach((entry, index) => batches[index % workerCount].push(entry))
  const executedByPath = new Map<string, string[]>()
  const runnerScript = `
    const { run } = require('node:test')
    const { resolve } = require('node:path')
    const spec = JSON.parse(process.argv[2])
    const files = spec.map(([file]) => file)
    const allNames = [...new Set(spec.flatMap(([, names]) => names))]
    const passed = new Map()
    const failed = new Map()
    ;(async () => {
      for await (const event of run({ files, isolation: 'none', concurrency: 1, testNamePatterns: allNames.map(name => new RegExp('^' + RegExp.escape(name) + '$')) })) {
        const file = event.data.file ? resolve(event.data.file) : null
        if (!file) continue
        if (event.type === 'test:pass' && !event.data.skip && !event.data.todo) {
          let set = passed.get(file)
          if (!set) { set = new Set(); passed.set(file, set) }
          set.add(event.data.name)
        }
        if (event.type === 'test:fail') {
          let set = failed.get(file)
          if (!set) { set = new Set(); failed.set(file, set) }
          set.add(event.data.name)
        }
      }
      const out = {}
      for (const [file, names] of spec) {
        const p = passed.get(file)
        const f = failed.get(file)
        out[file] = names.filter(name => p?.has(name) && !f?.has(name))
      }
      console.log(JSON.stringify({ executed: out }))
    })()
  `
  const workerEnv = { ...process.env, NODE_TEST_CONTEXT: undefined }
  await Promise.all(batches.map(async batch => {
    const spec = batch.map(([suitePath, names]) => [resolve(root, suitePath), [...names]] as const)
    const result = await new Promise<{ status: number | null; stdout: string }>(done => {
      const proc = spawn(process.execPath, ['-', JSON.stringify(spec)], {
        cwd: root, env: workerEnv, stdio: ['pipe', 'pipe', 'ignore']
      })
      const chunks: Buffer[] = []
      proc.stdout.on('data', chunk => chunks.push(chunk))
      const timer = setTimeout(() => proc.kill('SIGKILL'), 120000)
      proc.on('close', code => { clearTimeout(timer); done({ status: code, stdout: Buffer.concat(chunks).toString('utf8') }) })
      proc.stdin.end(runnerScript)
    })
    const parsed = result.status === 0 ? JSON.parse(result.stdout).executed as Record<string, string[]> : {}
    for (const [suitePath] of batch) {
      executedByPath.set(suitePath, parsed[resolve(root, suitePath)] ?? [])
    }
  }))
  for (const [suitePath, names] of entries) {
    const executed = executedByPath.get(suitePath) ?? []
    for (const name of names) if (!executed.includes(name)) fail(`Completed procedure must name a successfully executed test: ${name}`)
  }
  return { registered: registry.cases.length, planned: registry.cases.filter((item: NonNullable<typeof registry.cases>[number]) => item.procedure.status === 'planned').length, passed: 0 }
}
