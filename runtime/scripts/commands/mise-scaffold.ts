import { readFile, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { resolveTarget } from '../lib/repo.ts'
import { resolveFilePath } from '../lib/paths.ts'
import { inspectJSON } from '../lib/json.ts'
import { createScratch } from '../lib/scratch.ts'
import { canonicalJSON, hashBytes } from '../lib/fingerprint.ts'
import { exactDiff } from '../lib/proposed-edit.ts'
import { CommandError } from '../lib/result.ts'
import { installerProblem, scaffoldMise } from '../lib/mise.ts'
import { libraryFiles, readWrapper, renderReadme, renderSetup, setupFile, wrapperFile } from '../lib/mise-setup.ts'
import { repoFiles } from '../lib/discovery.ts'
import { readMiseFiles, requireUnchangedMiseFiles } from '../lib/mise-files.ts'
import { validateData } from '../lib/schema.ts'
import schema from '../../schemas/mise-plan.json' with { type: 'json' }
import type { MisePlan } from '../lib/mise.ts'
import type { ToolSetup } from '../lib/mise-setup.ts'
import type { Options } from '../lib/args.ts'
import type { CommandReturn } from '../lib/result.ts'

const path = 'mise.toml'

async function readPlan(file: string): Promise<MisePlan> {
  let plan: MisePlan
  try { plan = inspectJSON(await readFile(file, 'utf8')).value } catch (error) {
    if (error instanceof CommandError) throw error
    throw new CommandError('failed', [{ code: 'invalid-input', message: 'The mise plan must be readable JSON.', path: file, fix: 'Supply a mise plan following schemas/mise-plan.json.' }])
  }
  validateData(schema, plan)
  return plan
}

async function scaffoldSetup(root: string, setup: ToolSetup) {
  const files = new Map<string, string>()
  for (const file of await repoFiles(root)) if ([...libraryFiles, 'Makefile'].includes(basename(file))) files.set(file, await readFile(await resolveFilePath(root, file), 'utf8'))
  const problem = installerProblem({ executable: 'sh', args: ['-c', setup.quickCheck], cwd: '.' }, files, '$/setup/quickCheck')
  if (problem) throw new CommandError('failed', [problem])
  return { readme: renderReadme(setup), files: [[setupFile, renderSetup(files, setup)], [wrapperFile, readWrapper()]].map(([path, content]) => ({ path, content, sha256: hashBytes(content) })) }
}

export async function run(options: Options<'plan'>) {
  if (!options.plan) throw new CommandError('usage-error', [{ code: 'missing-plan', message: '--plan is required.', fix: 'Supply a mise plan following schemas/mise-plan.json.' }])
  const target = await resolveTarget(options, { draftOnly: true })
  const plan = await readPlan(options.plan)
  if (plan.setup && target.mode !== 'workspace') {
    throw new CommandError('failed', [{ code: 'setup-workspace-only', path: '$/setup', message: 'The tool setup scripts are rendered only for a new project.', fix: 'Use --workspace on the scratch scaffold, or remove setup from the plan.' }])
  }
  const resolvedPath = await resolveFilePath(target.root, path)
  const files = await readMiseFiles(target.root)
  const { content, assessment, unchanged } = scaffoldMise(files, plan)
  await requireUnchangedMiseFiles(target.root, files)
  const setup = plan.setup ? { setup: await scaffoldSetup(target.root, plan.setup) } : {}
  const inputs = { target, plan: options.plan }
  const rendered = { content, sha256: hashBytes(content), assessment, ...setup }
  if (unchanged || target.mode === 'workspace') {
    return { inputs, data: { outcome: unchanged ? 'unchanged' : 'rendered', path: null, planDigest: null, files: [], diff: unchanged ? '' : exactDiff(path, null, content), ...rendered } } satisfies CommandReturn
  }
  const head = spawnSync('git', ['-C', target.root, 'rev-parse', '--verify', 'HEAD'], { encoding: 'utf8', env: { ...process.env, GIT_DIR: undefined, GIT_WORK_TREE: undefined, GIT_COMMON_DIR: undefined, GIT_INDEX_FILE: undefined } })
  const findings = {
    schemaVersion: 1, stage: 'audit', target: { mode: 'repo', root: target.root, revision: head.status === 0 ? head.stdout.trim() : null },
    nextChange: 'Add the optional mise.toml the owner asked for', reviewedScope: [path],
    sources: [{ id: 'mise-plan', pointer: `${path}:1`, intent: 'documented', summary: 'The owner asked for optional mise pins and tasks.' }],
    findings: [{
      id: 'F-001', problem: 'The repo has no mise.toml, so hosts that use mise cannot select its declared tool versions.',
      files: [path], command: null, principle: 'Native manifests stay authoritative and mise stays optional.',
      consequence: 'Hosts that use mise resolve tools from other configuration.', fix: 'Create mise.toml from the native declarations and existing native commands.', scope: [path],
      verification: 'Run mise check after the apply, then the native checks with mise absent.',
      blocksNextChange: false, category: 'missing-protection', status: 'selected', newPrinciple: false, resolved: false, sourceIds: ['mise-plan']
    }],
    selectedFindingIds: ['F-001'], requiredOutcomes: ['starting-checks', 'mise-check'], execution: [], limitations: assessment.limitations
  }
  const reviewed = { schemaVersion: 1, target: findings.target, findings: 'findings.json', findingsDigest: hashBytes(canonicalJSON(findings)),
    selectedFindingIds: ['F-001'], reviewedScope: [{ path, resolvedPath }],
    edits: [{ id: 'E-001', findingId: 'F-001', path, originalHash: null, proposedHash: rendered.sha256, operation: 'create', payload: { content }, proposedContent: content }] }
  const planDigest = hashBytes(canonicalJSON(reviewed))
  const directory = await createScratch(target)
  await writeFile(join(directory, 'findings.json'), `${JSON.stringify(findings, null, 2)}\n`)
  const changeSet = join(directory, 'change-set.json')
  await writeFile(changeSet, `${JSON.stringify({ ...reviewed, planDigest }, null, 2)}\n`)
  return { inputs, data: { outcome: 'proposed', path: changeSet, planDigest, files: [path], diff: exactDiff(path, null, content), ...rendered } } satisfies CommandReturn
}
