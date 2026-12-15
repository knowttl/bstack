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

function makeRules(contents: string) {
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

export async function checkValidationCommands(root: string, validation: NonNullable<KitPlan['validation']>) {
  const selective = validation.selective?.trim().replace(/\s+/g, ' ')
  let rules: ReturnType<typeof makeRules> | undefined
  let scripts: Record<string, unknown> | undefined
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
    const visiting = new Set<string>()
    const resolved = new Set<string>()
    async function check(command: string, npm = false) {
      for (const part of command.split('&&')) {
        const args = (part.match(/"[^"]*"|'[^']*'|[^\s]+/g) ?? []).map(word => word.replace(/^(['"])(.*)\1$/, '$2'))
        const [tool, first, second] = args
        const key = args.join(' ')
        if (mode === 'full' && selective && (key === selective || key.startsWith(selective + ' '))) filtered()
        if (resolved.has(key)) continue
        if (!tool || visiting.has(key) || !await onPath(root, tool, npm)) invalid(key || command)
        visiting.add(key)
        if (tool === 'npm' && ['run', 'run-script', 'test', 't', 'start'].includes(first)) {
          const id = first.startsWith('run') ? second : first === 't' ? 'test' : first
          scripts ??= inspectJSON(await readFile(await resolveFilePath(root, 'package.json'), 'utf8')).value?.scripts
          const body = scripts?.[id]
          if (typeof body === 'string' && body.trim()) await check(body, true)
          else invalid(key)
        } else if (tool === 'make') {
          rules ??= makeRules(await readFile(await resolveFilePath(root, 'Makefile'), 'utf8'))
          const targets = args.slice(1).filter(arg => !arg.startsWith('-') && !arg.includes('='))
          if (!targets.length) invalid(key)
          for (const target of targets) {
            if (mode === 'full' && selective === `make ${target}`) filtered()
            const commands = rules.get(target) ?? invalid(`make ${target}`)
            for (const recipe of commands) {
              if (/^(?:make|npm|node|python[\d.]*|bash|sh|ruby|\.\/)\b/.test(recipe)) await check(recipe, npm)
            }
          }
        } else if (/^(?:node|python[\d.]*|bash|sh|ruby)$/.test(tool) && first && !first.startsWith('-')) {
          if (!(await stat(await resolveFilePath(root, first))).isFile()) invalid(first)
        }
        visiting.delete(key)
        resolved.add(key)
      }
    }
    try { await check(entry) } catch (error) {
      if (error instanceof CommandError && ['filtered-full', 'validation-command'].includes(error.problems[0].code)) throw error
      invalid(error instanceof Error ? error.message : String(entry))
    }
  }
}
