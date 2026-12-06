import { execFileSync, spawnSync } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { selectCommand } from '../runtime/scripts/lib/run.ts'
import { loadAffected } from './lib/affected.ts'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const git = (...args: readonly string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
let base = null
let paths: string[] = []
let reason
const modules = new Set<string>()
const tasks = new Set<string>()

try {
  base = git('merge-base', 'origin/main', 'HEAD').trim()
  paths = [...new Set([
    ...git('diff', '--name-only', '--no-renames', '-z', base, '--').split('\0'),
    ...git('diff', '--cached', '--name-only', '--no-renames', '-z', base, '--').split('\0'),
    ...git('ls-files', '--others', '--exclude-standard', '-z').split('\0')
  ].filter(Boolean))].sort()
} catch {
  reason = 'unresolved origin/main merge base or unreadable diff'
}

try {
  if (reason) throw new Error(reason)
  if (!paths.length) throw new Error('empty diff')
  const affected = await loadAffected(root)
  for (const id of affected.always) tasks.add(id)
  for (const path of paths) {
    const selection = affected.select(path)
    for (const id of selection.tasks) tasks.add(id)
    for (const name of selection.modules) modules.add(name)
  }
  for (const path of paths) {
    const item = affected.generated.get(path)
    if (!item) continue
    const matched = item.source ? paths.includes(item.source) : item.modules!.some((name) => modules.has(name))
    if (!matched) throw new Error(`unmatched generated artifact: ${path}`)
  }
} catch (error) {
  reason = (error as Error).message
}

console.log(`Base: ${base ?? 'unresolved'}`)
console.log(`Paths: ${JSON.stringify(paths)}`)
console.log(`Modules: ${[...modules].sort().join(', ') || 'none'}`)
console.log(`Gate: ${reason ? `full suite (${reason})` : `affected tasks ${[...tasks].sort().join(', ')}`}`)

async function run(executable: string, args: readonly string[]) {
  console.log(`Command: ${executable} ${args.join(' ')}`)
  const command = await selectCommand(executable, args)
  const result = spawnSync(command.executable, command.args, { cwd: root, stdio: 'inherit' })
  if (result.status !== 0) process.exit(result.status ?? 1)
}

await run('npm', ['run', 'check'])
await run('npm', reason ? ['test'] :
  ['test', '--', ...[...tasks].sort().flatMap(id => ['--task', id])])
