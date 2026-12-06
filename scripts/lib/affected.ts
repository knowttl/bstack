import { readFile, readdir } from 'node:fs/promises'
import { basename, resolve } from 'node:path'
import { commands } from '../../runtime/scripts/commands.ts'
import type { SkillBundle } from './bundle.ts'

type AffectedMap = {
  always: string[]; reads: Record<string, string[]>; full: string[]; commands: Record<string, { tasks: string[]; dependents: string[] }>;
  skills: Record<string, string[]>; schemas: Record<string, string[]>; paths: { pattern: string; tasks: string[] }[]
}
export type GeneratedArtifact = { skill: string; modules?: string[]; source?: string }
export type Selection = { tasks: Set<string>; modules: Set<string> }

export async function loadAffected(root: string) {
  const json = async (path: string) => JSON.parse(await readFile(resolve(root, path), 'utf8'))
  const map: AffectedMap = await json('tests/affected.json')
  const registry: Record<string, string[]> = await json('tests/tasks.json')
  const skills: Record<string, SkillBundle> = await json('runtime/skills.json')
  const requireTask = (id: string) => {
    if (!Array.isArray(registry[id])) throw new Error(`incomplete task map: ${id}`)
  }
  for (const [name, entry] of Object.entries(map.commands)) {
    if (entry.dependents.some((id) => !map.commands[id])) throw new Error(`incomplete dependency map: ${name}`)
  }
  const declaredTasks = [...map.always, ...Object.values(map.commands).flatMap(entry => entry.tasks),
    ...Object.values(map.skills).flat(), ...map.paths.flatMap((entry) => entry.tasks)]
  declaredTasks.forEach(requireTask)
  for (const id of map.always) if (!Array.isArray(map.reads?.[id])) throw new Error(`undeclared always inputs: ${id}`)
  for (const names of Object.values(map.schemas)) {
    for (const name of names) if (!map.commands[name]) throw new Error(`incomplete schema map: ${name}`)
  }
  const registered = new Set(Object.values(registry).flat())
  for (const folder of ['scripts', 'package-check']) {
    for (const path of await readdir(resolve(root, 'tests', folder), { recursive: true })) {
      if (path.endsWith('.test.ts') && !path.split('/').includes('node_modules') && !registered.has(`tests/${folder}/${path}`)) {
        throw new Error(`unregistered suite: tests/${folder}/${path}`)
      }
    }
  }
  for (const file of await readdir(resolve(root, 'runtime/scripts/commands'))) {
    if (!file.endsWith('.ts')) continue
    const name = basename(file, '.ts')
    if (!map.commands[name]) throw new Error(`unmapped command: ${name}`)
    const source = await readFile(resolve(root, 'runtime/scripts/commands', file), 'utf8')
    for (const [, dependency] of source.matchAll(/(?:from\s*|import\s*(?:\(\s*)?)['"]\.\/([^/'"]+)\.ts['"]/g)) {
      if (!map.commands[dependency]?.dependents.includes(name)) throw new Error(`undeclared dependency: ${dependency} -> ${name}`)
    }
  }
  const generated = new Map<string, GeneratedArtifact>()
  for (const [skill, bundle] of Object.entries(skills)) {
    if (!map.skills[skill]) throw new Error(`unmapped skill: ${skill}`)
    const inputs = bundle.commands.map((name) => {
      if (!commands[name]) throw new Error(`unmapped bundled command: ${name}`)
      return basename(commands[name].module, '.ts')
    })
    generated.set(`skills/${skill}/scripts/${skill}.mjs`, { skill, modules: inputs })
    for (const folder of ['schemas', 'assets', 'references'] as const) {
      for (const name of bundle[folder] ?? []) generated.set(`skills/${skill}/${folder}/${name}`, { skill, source: `runtime/${folder}/${name}` })
    }
  }

  function addModule(selection: Selection, name: string) {
    if (selection.modules.has(name)) return
    const entry = map.commands[name]
    if (!entry) throw new Error(`incomplete dependency map: ${name}`)
    selection.modules.add(name)
    for (const id of entry.tasks) selection.tasks.add(id)
    for (const dependent of entry.dependents) addModule(selection, dependent)
  }

  function select(path: string): Selection {
    const selection: Selection = { tasks: new Set(), modules: new Set() }
    const addTasks = (ids: readonly string[]) => ids.forEach(id => selection.tasks.add(id))
    if (map.full.some((pattern) => new RegExp(pattern).test(path))) throw new Error(`shared infrastructure: ${path}`)
    const artifact = generated.get(path)
    const command = /^runtime\/scripts\/commands\/([^/]+)\.ts$/.exec(path)
    const schema = /^runtime\/schemas\/([^/]+)$/.exec(path)
    const skill = /^skills\/([^/]+)\/(?:SKILL\.md|references\/.+\.md|agents\/openai\.yaml)$/.exec(path)
    if (artifact) addTasks(map.skills[artifact.skill])
    else if (command) addModule(selection, command[1])
    else if (schema && map.schemas[schema[1]]) for (const name of map.schemas[schema[1]]) addModule(selection, name)
    else if (skill && map.skills[skill[1]]) addTasks(map.skills[skill[1]])
    else if (path.startsWith('runtime/references/') && [...generated.values()].some(item => item.source === path)) {
      for (const item of generated.values()) if (item.source === path) addTasks(map.skills[item.skill])
    } else if (registered.has(path)) {
      addTasks(Object.keys(registry).filter(id => registry[id].includes(path)))
    } else {
      const rule = map.paths.find((item) => new RegExp(item.pattern).test(path))
      if (!rule) throw new Error(`shared infrastructure or unmapped path: ${path}`)
      addTasks(rule.tasks)
    }
    return selection
  }

  return { always: map.always, reads: map.reads, registry, generated, select }
}
