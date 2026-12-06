import { resolveTarget } from '../lib/repo.ts'
import { readGit } from '../lib/discovery.ts'
import { CommandError } from '../lib/result.ts'
import { kitDirectory, readKitPlan, selectTests } from '../lib/kit.ts'
import type { Options } from '../lib/args.ts'
import type { CommandReturn } from '../lib/result.ts'

function git(root: string, args: string[]) {
  const result = readGit(root, args)
  if (result.status !== 0) throw new CommandError('blocked', [{ code: 'git-unavailable', message: `git ${args[0]} failed: ${result.stderr.trim()}`, fix: 'Run against a Git checkout and pass a --base ref that exists.' }])
  return result.stdout.split('\0')
}

export async function run(options: Options<'app' | 'base'>) {
  if (!options.app || !options.base) throw new CommandError('usage-error', [{ code: 'missing-option', message: '--app and --base are required.', fix: 'Supply --app <name> --base <ref>.' }])
  const target = await resolveTarget(options)
  const plan = await readKitPlan(target.root, options.app)
  if (!plan.selection) throw new CommandError('failed', [{ code: 'selection-missing', path: `${kitDirectory(plan.app)}/kit.json`, message: 'The kit plan declares no selection.', fix: 'Add a selection to the kit plan and run kit scaffold --update.' }])
  const mergeBase = git(target.root, ['merge-base', options.base, 'HEAD'])[0].trim()
  const changed = [...new Set([...git(target.root, ['diff', '--name-only', '--no-renames', '-z', mergeBase]), ...git(target.root, ['ls-files', '--others', '--exclude-standard', '-z'])])].filter(Boolean).sort()
  return { inputs: { target, app: plan.app, base: options.base }, data: selectTests(plan.selection, changed) } satisfies CommandReturn
}
