import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { loadAffected } from './affected.ts'
import { hash, inputs } from './test-evidence.ts'

type Passes = Record<string, string>

export async function suiteKeys(root: string, suites: readonly string[], precomputedInputs?: Awaited<ReturnType<typeof inputs>>) {
  const affected = await loadAffected(root)
  const all = (precomputedInputs ?? await inputs(root)).files
  const shared = []
  const byTask = new Map<string, { path: string }[]>()
  for (const file of all) {
    let tasks
    try {
      tasks = affected.select(file.path).tasks
    } catch {
      shared.push(file)
      continue
    }
    for (const id of tasks) byTask.set(id, [...byTask.get(id) ?? [], file])
  }
  const keys = new Map<string, string>()
  for (const suite of suites) {
    const owners = Object.keys(affected.registry).filter(id => affected.registry[id].includes(suite))
    const reads = owners.filter(id => affected.always.includes(id)).flatMap(id => affected.reads[id]).map(pattern => new RegExp(pattern))
    const files = [...new Set([...owners.flatMap(id => byTask.get(id) ?? []), ...all.filter(file => reads.some(pattern => pattern.test(file.path)))])]
      .sort((a, b) => a.path < b.path ? -1 : 1)
    keys.set(suite, hash(JSON.stringify({ node: process.version, suite, shared, files })))
  }
  return keys
}

export async function readPasses(path: string): Promise<Passes> {
  try {
    const passes = JSON.parse(await readFile(path, 'utf8'))
    if (passes && typeof passes === 'object' && !Array.isArray(passes) &&
      Object.values(passes).every(key => typeof key === 'string')) return passes
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error
  }
  return {}
}

export async function recordPasses(path: string, keys: ReadonlyMap<string, string>) {
  const passes = { ...await readPasses(path), ...Object.fromEntries(keys) }
  await mkdir(dirname(path), { recursive: true })
  const temporary = join(dirname(path), `.suite-passes-${process.pid}.json`)
  await writeFile(temporary, JSON.stringify(passes, null, 2) + '\n')
  await rename(temporary, path)
}
