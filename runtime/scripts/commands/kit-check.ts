import { spawnSync } from 'node:child_process'
import { cp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import { createScratch } from '../lib/scratch.ts'
import { resolveTarget } from '../lib/repo.ts'
import { resolveFilePath } from '../lib/paths.ts'
import { repoFiles } from '../lib/discovery.ts'
import { matchesPath, pathGlob } from '../lib/glob.ts'
import { CommandError } from '../lib/result.ts'
import { checkValidation } from '../lib/validation-conformance.ts'
import { agentsPointer, covers, kitDirectory, managedFiles, readKitPlan, selectTests } from '../lib/kit.ts'
import type { KitPlan } from '../lib/kit.ts'
import type { CommandSpec } from '../lib/render.ts'
import type { Options } from '../lib/args.ts'
import type { CommandReturn, Problem } from '../lib/result.ts'

const testTimeoutMs = 1800000

const repair = 'If the product changed, edit the kit plan and run kit scaffold --update; if the file was edited by hand, restore it the same way, then re-drive the feature with kit prove.'

async function readIfPresent(root: string, path: string) {
  return readFile(await resolveFilePath(root, path), 'utf8').catch(error => error.code === 'ENOENT' ? null : Promise.reject(error))
}

function firstDifference(expected: string, actual: string) {
  const wanted = expected.split('\n')
  const found = actual.split('\n')
  return wanted.findIndex((line, index) => line !== found[index]) + 1 || wanted.length + 1
}

function passes(root: string, commands: CommandSpec[]) {
  return commands.every(spec => spawnSync(spec.command[0], spec.command.slice(1), { cwd: resolve(root, spec.cwd ?? '.'), env: { ...process.env, NODE_TEST_CONTEXT: undefined, ...spec.env }, stdio: 'ignore', timeout: testTimeoutMs }).status === 0)
}

async function seededFault(root: string, selection: NonNullable<KitPlan['selection']>, problems: Problem[]) {
  const fault = selection.seededFault!
  const original = await readIfPresent(root, fault.path)
  const problem = (code: string, message: string, fix: string) => { problems.push({ code, path: fault.path, message, fix }); return code }
  if (!original?.includes(fault.find)) return problem('seeded-fault-invalid', `${fault.path} does not contain the seeded fault's find text.`, 'Point seededFault at text that exists in a mapped source file and run kit scaffold --update.')
  const { commands } = selectTests(selection, [fault.path])
  const directory = await createScratch({ root })
  const copy = join(directory, 'repo')
  try {
    await cp(root, copy, { recursive: true, verbatimSymlinks: true, filter: source => basename(source) !== '.git' })
    if (!passes(copy, commands)) return problem('seeded-fault-control-failed', `The tests selected for ${fault.path} fail on the unchanged repo, so the seeded fault proves nothing.`, 'Make the core suite and mapped tests pass on a clean copy, then rerun kit check.')
    await writeFile(join(copy, fault.path), original.replace(fault.find, fault.replace))
    if (passes(copy, commands)) return problem('seeded-fault-missed', `The tests selected for ${fault.path} still pass with ${JSON.stringify(fault.find)} replaced by ${JSON.stringify(fault.replace)}.`, 'Map the file to tests that exercise it, preferring the native dependency graph, and run kit scaffold --update.')
    return 'caught'
  } finally { await rm(directory, { recursive: true, force: true }) }
}

async function checkSelection(root: string, selection: NonNullable<KitPlan['selection']>, files: string[], problems: Problem[]) {
  if (!selection.map) return { mode: 'exempt' }
  const sources = files.filter(path => covers(selection.sources!, path))
  for (const path of sources.filter(path => !selection.map!.some(entry => covers(entry.sources, path)))) {
    problems.push({ code: 'map-gap', path, message: `${path} is a source file no map entry covers, so every change to it runs the full suite.`, fix: 'Map it to the tests that exercise it in the kit plan, run kit scaffold --update, then kit check.' })
  }
  return { mode: 'selective', sources: sources.length, seededFault: await seededFault(root, selection, problems) }
}

export async function run(options: Options<'app' | 'input'>) {
  if (!options.app) throw new CommandError('usage-error', [{ code: 'missing-option', message: '--app is required.', fix: 'Supply --app <name>.' }])
  const target = await resolveTarget(options)
  const plan = await readKitPlan(target.root, options.app)
  const kit = kitDirectory(plan.app)
  const problems: Problem[] = []
  const managed = managedFiles(plan)
  for (const file of managed) {
    const actual = await readIfPresent(target.root, file.path)
    if (actual === null) problems.push({ code: 'file-missing', path: file.path, message: `${file.path} is missing from the applied kit.`, fix: repair })
    else if (actual !== file.content) {
      problems.push({ code: 'file-drift', path: file.path, message: `${file.path} differs from what kit.json renders, first at line ${firstDifference(file.content, actual)}.`, fix: repair })
    }
  }
  const known = new Set(managed.map(file => file.path))
  const listed = await readdir(join(target.root, kit, 'features')).catch(error => error.code === 'ENOENT' ? [] : Promise.reject(error))
  for (const name of listed.sort()) {
    if (!known.has(`${kit}/features/${name}`)) problems.push({ code: 'orphan-feature-file', path: `${kit}/features/${name}`, message: `${kit}/features/${name} describes no feature in kit.json.`, fix: repair })
  }
  const agents = await readIfPresent(target.root, 'AGENTS.md')
  if (!agents?.split(/\r?\n/).includes(agentsPointer(plan))) {
    problems.push({ code: 'pointer-missing', path: 'AGENTS.md', message: 'AGENTS.md lacks the line pointing agents at the kit.', fix: repair })
  }
  const files = await repoFiles(target.root)
  for (const feature of plan.features) {
    for (const path of feature.sourcePaths) {
      const glob = pathGlob(path)
      const present = files.some(file => file.split('/').some((_, index, parts) => matchesPath(glob, parts.slice(0, index + 1).join('/'))))
      if (!present) {
        problems.push({ code: 'source-path-missing', path: `${kit}/features/${feature.id}.md`, message: `Source path ${path} of feature ${feature.id} matches no file in the repo.`,
          fix: 'Find where the feature moved and correct its source paths in the kit plan with kit scaffold --update, or remove the feature if it no longer exists.' })
      }
    }
  }
  const validation = await checkValidation(target.root, plan, files, options.input).catch(error => {
    if (!(error instanceof CommandError) || error.problems[0].code !== 'validation-required') throw error
    problems.push(...error.problems)
  })
  const selection = plan.selection && await checkSelection(target.root, plan.selection, files, problems)
  if (problems.length) throw new CommandError('failed', problems)
  return { inputs: { target, app: plan.app }, data: { app: plan.app, features: plan.features.map(feature => feature.id), files: managed.length, ...validation && { validation }, ...selection && { selection } } } satisfies CommandReturn
}
