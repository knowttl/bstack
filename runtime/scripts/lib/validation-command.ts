import { access, constants, readFile, stat } from 'node:fs/promises'
import { delimiter, join, resolve } from 'node:path'
import { inspectJSON } from './json.ts'
import type { KitPlan } from './kit.ts'
import { resolveFilePath } from './paths.ts'
import { CommandError } from './result.ts'

async function executable(path: string) {
  try {
    await access(path, constants.X_OK)
    return (await stat(path)).isFile()
  } catch { return false }
}

async function onPath(root: string, name: string, npm: boolean) {
  if (/[\\/]/.test(name)) return executable(await resolveFilePath(root, name))
  const directories = (process.env.PATH ?? '').split(delimiter)
  if (npm) directories.unshift(join(root, 'node_modules', '.bin'))
  const extensions = process.platform === 'win32' ? ['', ...(process.env.PATHEXT ?? '.EXE;.CMD').split(';')] : ['']
  for (const directory of directories) {
    for (const extension of extensions) {
      if (await executable(resolve(root, directory, name + extension))) return true
    }
  }
  return false
}

export function makeRules(contents: string) {
  const rules = new Map<string, string[]>()
  let commands: string[] = []
  for (const line of contents.split(/\r?\n/)) {
    if (line.startsWith('\t')) {
      if (line.trim() && !line.trim().startsWith('#')) commands.push(line.trim().replace(/^[@+-]+/, '').replaceAll('$(MAKE)', 'make'))
      continue
    }
    const rule = /^([^:#=]+):([^;#]*)(?:;([^#]*))?/.exec(line)
    if (!rule) continue
    commands = rule[2].trim().split(/\s+/).filter(Boolean).map(name => `make ${name}`)
    if (rule[3]?.trim()) commands.push(rule[3])
    for (const target of rule[1].trim().split(/\s+/)) rules.set(target, commands)
  }
  return rules
}

function substitutionAt(command: string, start: number): { body: string; end: number } | undefined {
  if (command[start] === '`') {
    for (let index = start + 1; index < command.length; index++) {
      if (command[index] === '\\') index++
      else if (command[index] === '`') return { body: command.slice(start + 1, index).replace(/\\([`\\$"])/g, '$1'), end: index }
    }
    return undefined
  }
  if (!command.startsWith('$(', start)) return undefined
  let quote = ''
  let depth = 0
  for (let index = start + 2; index < command.length; index++) {
    const char = command[index]
    if (quote === "'") {
      if (char === quote) quote = ''
      continue
    }
    if (char === '\\') {
      index++
      continue
    }
    const nested = substitutionAt(command, index)
    if (nested) index = nested.end
    else if (quote) {
      if (char === quote) quote = ''
    } else if (char === '"' || char === "'") quote = char
    else if (char === '(') depth++
    else if (char === ')' && depth-- === 0) return { body: command.slice(start + 2, index), end: index }
  }
  return undefined
}

export function splitShell(command: string, operators: readonly string[], substituted?: (body: string) => void) {
  const parts: string[] = []
  let current = ''
  let quote = ''
  for (let index = 0; index < command.length; index++) {
    const char = command[index]
    if (quote) {
      const substitution = quote === '"' ? substitutionAt(command, index) : undefined
      if (substitution) {
        substituted?.(substitution.body)
        current += command.slice(index, substitution.end + 1)
        index = substitution.end
        continue
      }
      current += char
      if (char === quote) quote = ''
      else if (char === '\\' && quote === '"' && index + 1 < command.length) current += command[++index]
      continue
    }
    if (char === '\\' && index + 1 < command.length) {
      current += char + command[++index]
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
      current += char
      continue
    }
    const operator = operators.find(item => command.startsWith(item, index))
    if (operator) {
      parts.push(current)
      current = ''
      index += operator.length - 1
    } else current += char
  }
  parts.push(current)
  return parts
}

export type CommandSources = { scripts?: Record<string, unknown>; rules?: Map<string, string[]> }

export type CommandStep =
  | { type: 'command'; command: string; text: string; key: string; args: string[]; npm: boolean }
  | { type: 'target'; target: string }
  | { type: 'file'; path: string }
  | { type: 'unresolved'; key: string }

export type WalkOptions = { managers?: readonly string[]; allRecipes?: boolean }

const scriptCommands = ['run', 'run-script', 'test', 't', 'start']
const managerBuiltins = new Set(['add', 'install', 'i', 'remove', 'rm', 'update', 'up', 'upgrade', 'dlx', 'exec', 'init', 'publish', 'pack', 'link', 'audit', 'outdated', 'list', 'ls', 'why', 'store', 'config', 'env', 'rebuild', 'prune', 'dedupe', 'fetch', 'import', 'create', 'patch', 'cache', 'set', 'info', 'bin', 'help', 'version', 'workspaces', 'node', 'unlink', 'login', 'logout', 'whoami', 'deploy', 'self-update', 'setup', 'doctor', 'licenses', 'server', 'root', 'unplug', 'plugin', 'constraints'])

function scriptId(tool: string, first: string | undefined, second: string | undefined, managers: readonly string[]) {
  if (!managers.includes(tool)) return undefined
  if (first !== undefined && scriptCommands.includes(first)) return first.startsWith('run') ? second : first === 't' ? 'test' : first
  if (tool !== 'npm' && first && !first.startsWith('-') && !managerBuiltins.has(first)) return first
  return undefined
}

export function* walkCommand(entry: string, sources: CommandSources, options: WalkOptions = {}): Generator<CommandStep, void, undefined> {
  const managers = options.managers ?? ['npm']
  const visiting = new Set<string>()
  const resolved = new Set<string>()
  function* check(command: string, npm: boolean): Generator<CommandStep, void, undefined> {
    for (const part of splitShell(command, ['&&'])) {
      const args = (part.match(/"[^"]*"|'[^']*'|[^\s]+/g) ?? []).map(word => word.replace(/^(['"])(.*)\1$/, '$2'))
      const [tool, first, second] = args
      const key = args.join(' ')
      yield { type: 'command', command, text: part, key, args, npm }
      if (resolved.has(key)) continue
      if (!tool || visiting.has(key)) {
        yield { type: 'unresolved', key: key || command }
        continue
      }
      visiting.add(key)
      const id = scriptId(tool, first, second, managers)
      if (managers.includes(tool) && (id !== undefined || (first !== undefined && scriptCommands.includes(first)))) {
        const body = id === undefined ? undefined : sources.scripts?.[id]
        if (typeof body === 'string' && body.trim()) yield* check(body, true)
        else yield { type: 'unresolved', key }
      } else if (tool === 'make') {
        const targets = args.slice(1).filter(arg => !arg.startsWith('-') && !arg.includes('='))
        if (!sources.rules || !targets.length) yield { type: 'unresolved', key }
        else {
          for (const target of targets) {
            yield { type: 'target', target }
            const commands = sources.rules.get(target)
            if (!commands) yield { type: 'unresolved', key: `make ${target}` }
            else {
              for (const recipe of commands) {
                if (options.allRecipes || /^(?:make|npm|node|python[\d.]*|bash|sh|ruby|\.\/)\b/.test(recipe)) yield* check(recipe, npm)
              }
            }
          }
        }
      } else if (/^(?:node|python[\d.]*|bash|sh|ruby)$/.test(tool) && first && !first.startsWith('-')) {
        yield { type: 'file', path: first }
      }
      visiting.delete(key)
      resolved.add(key)
    }
  }
  yield* check(entry, false)
}

export async function checkValidationCommands(root: string, validation: NonNullable<KitPlan['validation']>) {
  const selective = validation.selective?.trim().replace(/\s+/g, ' ')
  let sources: CommandSources | undefined
  const read = async <T>(name: string, parse: (text: string) => T) => {
    try { return parse(await readFile(await resolveFilePath(root, name), 'utf8')) } catch { return undefined }
  }
  const load = async (): Promise<CommandSources> => ({
    scripts: await read('package.json', text => inspectJSON(text).value?.scripts),
    rules: await read('Makefile', makeRules)
  })
  for (const mode of ['full', 'selective'] as const) {
    const entry = validation[mode]
    if (!entry) continue
    const path = `$/validation/${mode}`
    const invalid = (name: string): never => {
      throw new CommandError('failed', [{ code: 'validation-command', path, message: `Cannot resolve ${name} for ${mode} validation (${entry}).`, fix: 'Install the executable or restore the referenced script or target and rerun kit check.' }])
    }
    const filtered = (): never => {
      throw new CommandError('failed', [{ code: 'filtered-full', path, message: `Full validation invokes the selector ${selective}.`, fix: 'Run the complete suite directly, without the selective entry point.' }])
    }
    try {
      sources ??= await load()
      for (const step of walkCommand(entry, sources)) {
        if (step.type === 'unresolved') invalid(step.key)
        else if (step.type === 'target') {
          if (mode === 'full' && selective === `make ${step.target}`) filtered()
        } else if (step.type === 'file') {
          if (!(await stat(await resolveFilePath(root, step.path))).isFile()) invalid(step.path)
        } else {
          if (mode === 'full' && selective && (step.key === selective || step.key.startsWith(selective + ' '))) filtered()
          if (!step.args[0] || !await onPath(root, step.args[0], step.npm)) invalid(step.key || step.command)
        }
      }
    } catch (error) {
      if (error instanceof CommandError && ['filtered-full', 'validation-command'].includes(error.problems[0].code)) throw error
      invalid(error instanceof Error ? error.message : String(entry))
    }
  }
}
