import { readFile, writeFile, mkdir, readdir, lstat, realpath, chmod } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { resolveTarget } from '../lib/repo.ts'
import { resolveFilePath, resolvePath } from '../lib/paths.ts'
import { createScratch, scratchDirectory } from '../lib/scratch.ts'
import { canonicalJSON, hashBytes } from '../lib/fingerprint.ts'
import { inspectJSON } from '../lib/json.ts'
import { validateData, validateIds } from '../lib/schema.ts'
import { runCommand, selectCommand } from '../lib/run.ts'
import { applyWrites, fileBytes, inspectJournal, saveRecovery } from '../lib/protected-write.ts'
import { assessMise, findingProblem, installerProblem, nativeCommandReachesMise } from '../lib/mise.ts'
import { bootstrapFile, setupFile, setupFiles, setupProblems, wrapperFile } from '../lib/mise-setup.ts'
import { prepareChangeSet } from './apply.ts'
import { CommandError } from '../lib/result.ts'
import type { ToolSetup } from '../lib/mise-setup.ts'
import type { Target } from '../lib/repo.ts'
import type { Options } from '../lib/args.ts'
import type { CommandReturn } from '../lib/result.ts'

function block(code: string, message: string, path?: string): never {
  throw new CommandError('blocked', [{ code, message, path, fix: 'Inspect the retained scratch plan and project, resolve the conflict and resume the unchanged approved plan.' }])
}

async function exists(path: string) {
  try { return await lstat(path) } catch (error: any) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}

async function inventory(root: string, files: Set<string>, directories: Set<string>, gitAllowed = false, temporaries: (string | null | undefined)[] = []) {
  if (!await exists(root)) return
  async function visit(directory: string, prefix = '') {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = prefix + entry.name
      if (temporaries.includes(join(root, path)) && entry.isFile()) continue
      if (gitAllowed && path === '.git' && entry.isDirectory()) continue
      if (entry.isDirectory() && directories.has(path)) await visit(join(directory, entry.name), path + '/')
      else if (!entry.isFile() || !files.has(path)) block('destination-collision', 'Unrelated paths block project creation.', path)
    }
  }
  await visit(root)
}

type DeclaredCommand = { id: string; executable: string; args: string[]; cwd: string }

function assessScaffold(contents: Map<string, string>, commands: DeclaredCommand[]) {
  const assessment = assessMise(contents)
  const problems = assessment.findings.filter(finding => finding.severity === 'error').map(findingProblem)
  for (const command of commands) {
    if (nativeCommandReachesMise(command, contents)) {
      problems.push({ code: 'native-requires-mise', path: `$/commands/${command.id}`, message: `Command ${command.id} calls mise, so the project would not run without it.`, fix: 'Declare the native command that the mise task wraps.' })
    }
  }
  if (problems.length) throw new CommandError('blocked', problems)
  return assessment
}

function assessToolSetup(contents: Map<string, string>, commands: DeclaredCommand[], setup: ToolSetup | undefined) {
  if (!setup) {
    const missing = setupFiles.filter(path => !contents.has(path))
    throw new CommandError('blocked', [{ code: 'tool-setup-missing', path: '$/toolSetup', message: `The creation plan neither describes the tool setup nor declines it${missing.length ? `, and its change set lacks ${missing.join(', ')}` : ''}.`,
      fix: 'Add toolSetup with prerequisites, libraries and quickCheck and the files mise scaffold returns, or set toolSetup to "declined" when the owner declines it.' }])
  }
  const assessment = assessMise(contents, {})
  const problems = assessment.findings.filter(finding => finding.severity === 'error').map(findingProblem)
  problems.push(...setupProblems(contents, setup))
  for (const command of [...commands, { id: 'quickCheck', executable: 'sh', args: ['-c', setup.quickCheck], cwd: '.' }]) {
    const problem = installerProblem(command, contents, command.id === 'quickCheck' ? '$/toolSetup/quickCheck' : `$/commands/${command.id}`)
    if (problem) problems.push(problem)
  }
  if (problems.length) throw new CommandError('blocked', problems)
  return assessment
}

async function makeExecutable(root: string) {
  for (const path of [bootstrapFile, setupFile, wrapperFile]) await chmod(await resolveFilePath(root, path), 0o755)
}

export async function run(options: Options<'plan' | 'dry-run'>) {
  if (!options.workspace || !options.plan) throw new CommandError('usage-error', [{ code: 'missing-project-input', message: 'project create requires --workspace and --plan.', fix: 'Select the existing idea workspace and reviewed creation plan.' }])
  const workspace = await resolveTarget(options, { draftOnly: true })
  const plan = inspectJSON(await readFile(options.plan, 'utf8')).value
  validateData(JSON.parse(await readFile(new URL('../../schemas/project-create.json', import.meta.url), 'utf8')), plan)
  const { planDigest, ...reviewed } = plan
  if (hashBytes(canonicalJSON(reviewed)) !== planDigest || plan.workspace !== workspace.root) block('changed-plan', 'Creation plan digest or workspace identity differs from review.')
  const destination = await resolvePath(workspace.root, plan.destination.path, plan.destination.resolvedPath)
  if (destination === workspace.root) block('destination-collision', 'Select a new destination inside the idea workspace.')
  const parent = await realpath(dirname(destination))
  if (parent !== dirname(destination)) block('changed-parent', 'The reviewed parent resolution changed.')
  const target: Target = { mode: 'workspace', root: destination }
  const changeSetPath = resolve(dirname(resolve(options.plan)), plan.changeSet)
  const prepared = await prepareChangeSet({ plan: changeSetPath, 'dry-run': options['dry-run'] }, target)
  const { plan: changeSet, staged, journal, findings } = prepared
  if (journal) {
    const state = await inspectJournal(journal)
    if (state.conflicting.length) block('user-change', 'A user change blocks project creation.', state.conflicting[0])
  }
  if (changeSet.planDigest !== plan.changeSetDigest || findings.stage !== 'foundation' || staged.some(edit => edit.originalHash !== null || edit.proposedContent === null || changeSet.edits.find(item => item.id === edit.id)!.operation !== 'create')) {
    block('invalid-scaffold', 'Creation requires the reviewed foundation findings and complete create-only file payloads.')
  }
  for (const path of [plan.visionPath, plan.glossaryPath].filter(Boolean)) {
    if (!staged.some(edit => edit.path === path && edit.proposedContent!.trim())) block('missing-approved-document', 'The approved vision and any confirmed glossary must be in the same change set.', path)
  }
  const files = new Set(staged.map(edit => edit.path))
  const directories = new Set<string>()
  for (const path of files) {
    if (path.split(/[\\/]/).includes('.git')) block('invalid-scaffold', 'Git metadata is created only by git init.', path)
    if (path !== path.split('/').filter(part => part && part !== '.').join('/') || path.includes('\\')) block('unsupported-path', 'Scaffold paths require canonical forward-slash names.', path)
    for (let directory = dirname(path); directory !== '.'; directory = dirname(directory)) directories.add(directory)
  }
  if ([...files].some(path => directories.has(path))) block('invalid-scaffold', 'A scaffold file cannot also be a parent directory.')
  validateIds([...plan.prerequisites, ...plan.setupCommands, plan.journeyCommand], '$/commands')
  if ([...plan.prerequisites, ...plan.setupCommands, plan.journeyCommand].some(command => !Number.isSafeInteger(command.timeoutMs) || command.timeoutMs <= 0)) block('invalid-command', 'Commands require positive safe-integer timeouts.')
  for (const command of [...plan.setupCommands, plan.journeyCommand]) {
    const cwd = await resolvePath(destination, command.cwd)
    if (cwd !== destination && !directories.has(command.cwd)) block('invalid-command-directory', 'Command directory must belong to the reviewed scaffold.', command.cwd)
    await selectCommand(command.executable, command.args)
  }
  const contents = new Map(staged.map(edit => [edit.path, edit.proposedContent!]))
  const declared = [...plan.setupCommands, plan.journeyCommand]
  const toolSetup = plan.toolSetup !== 'declined'
  if (!toolSetup && files.has(bootstrapFile)) block('tool-setup-conflict', 'A plan that declines the tool setup cannot include its bootstrap.', bootstrapFile)
  const mise = toolSetup ? { mise: assessToolSetup(contents, declared, plan.toolSetup) } : files.has('mise.toml') ? { mise: assessScaffold(contents, declared) } : {}
  const directory = await scratchDirectory(target, planDigest)
  const recoveryPath = join(directory, 'creation.json')
  const bytes = await fileBytes(recoveryPath)
  const previous = bytes === null ? null : inspectJSON(bytes.toString('utf8')).value
  if (previous) validateData({ type: 'object', additionalProperties: false,
    required: ['schemaVersion', 'planDigest', 'destination', 'directories', 'gitStarted', 'gitComplete', 'commandsStarted', 'commands'],
    properties: { schemaVersion: { const: 1 }, planDigest: { const: planDigest }, destination: { const: destination },
      directories: { const: ['', ...directories].sort((a, b) => a.split('/').length - b.split('/').length) },
      gitStarted: { type: 'boolean' }, gitComplete: { type: 'boolean' }, commandsStarted: { type: 'boolean' }, gitVersion: { type: 'string' },
      commands: { type: 'array', items: { type: 'object', required: ['id', 'status'], properties: { id: { type: 'string' }, status: { enum: ['passed', 'failed', 'unverified', 'blocked'] } } } } } }, previous)
  const current = await exists(destination)
  if (current && (!current.isDirectory() || current.isSymbolicLink())) block('destination-collision', 'Destination must be an absent or explicitly selected empty directory.')
  if (!previous && current && (!plan.destination.allowEmpty || (await readdir(destination)).length)) block('destination-collision', 'Destination was not selected as empty or contains existing files.')
  const env = { ...process.env, GIT_DIR: undefined, GIT_WORK_TREE: undefined, GIT_COMMON_DIR: undefined, GIT_INDEX_FILE: undefined }
  const git = (args: string[], root = destination) =>spawnSync('git', ['-C', root, ...args], { encoding: 'utf8', env })
  const gitVersion = git(['--version'], parent)
  if (gitVersion.error || gitVersion.status !== 0) block('git-unavailable', 'Git is required before creating the destination.')
  const temporaries = journal?.edits.map(edit => edit.temporary).filter(Boolean) ?? []
  if (!previous?.commandsStarted) await inventory(destination, files, directories, previous?.gitStarted, temporaries)
  if (previous?.gitComplete && !await exists(join(destination, '.git'))) block('git-collision', 'Previously initialised Git metadata is missing. Review its removal before continuing.')
  if (await exists(join(destination, '.git'))) {
    const head = git(['rev-parse', '--show-toplevel'])
    if (!previous?.gitStarted || (previous.gitComplete && (head.status !== 0 || await realpath(head.stdout.trim()) !== destination))) block('git-collision', 'Existing Git metadata does not identify this reviewed creation.')
  }
  const prerequisiteResults = []
  for (const command of plan.prerequisites) {
    const result = await runCommand({ root: parent }, command)
    prerequisiteResults.push({ id: command.id, ...result })
    if (result.status !== 'passed') return { status: 'blocked', problems: [{ code: 'missing-prerequisite', message: 'A declared prerequisite failed.', fix: 'Restore the prerequisite and repeat the unchanged plan.' }], data: { prerequisiteResults } } satisfies CommandReturn
  }
  const scratch = await createScratch(workspace)
  for (const edit of staged) {
    const path = await resolveFilePath(scratch, edit.path)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, edit.proposedContent!, { flag: 'wx' })
  }
  if (toolSetup) await makeExecutable(scratch)
  const diff = staged.map(edit => edit.diff).join('')
  const inputs = { workspace, plan: options.plan }
  if (options['dry-run']) return { inputs, data: { dryRun: true, planDigest, destination, scratch, diff, prerequisiteResults, setupCommands: plan.setupCommands, journeyCommand: plan.journeyCommand, ...mise } } satisfies CommandReturn
  const recovery = previous ?? { schemaVersion: 1, planDigest, destination, directories: ['', ...directories].sort((a, b) => a.split('/').length - b.split('/').length), gitStarted: false, gitComplete: false, commandsStarted: false, commands: [] }
  const save = () => saveRecovery(recoveryPath, recovery)
  try {
    await save()
    for (const path of recovery.directories) {
      const resolved = await resolvePath(destination, path || '.')
      if (resolved !== join(destination, path)) block('changed-directory', 'Creation directory resolution changed.', path)
      try { await mkdir(resolved) } catch (error: any) {
        if (error.code !== 'EEXIST' || !(await lstat(resolved)).isDirectory()) throw error
      }
    }
    const applied = await applyWrites(target, changeSet, staged, prepared.directory!, journal, findings.requiredOutcomes,
      recovery.commandsStarted ? undefined : temporary => inventory(destination, files, directories, recovery.gitStarted, [...temporaries, temporary]))
    if (applied.status) return { inputs, ...applied, data: { ...applied.data, recovery: recoveryPath } } satisfies CommandReturn
    if (toolSetup) await makeExecutable(destination)
    if (!recovery.gitComplete) {
      await inventory(destination, files, directories, recovery.gitStarted)
      recovery.gitStarted = true
      await save()
      const initialized = git(['init', '--', destination], parent)
      if (initialized.error || initialized.status !== 0) block('git-init-failed', 'Git initialisation failed. The project remains available for recovery.')
      const head = git(['rev-parse', '--show-toplevel'])
      if (head.status !== 0 || await realpath(head.stdout.trim()) !== destination) block('git-init-failed', 'Initialised Git root differs from the reviewed destination.')
      recovery.gitComplete = true
      recovery.gitVersion = gitVersion.stdout.trim()
      await save()
    }
    recovery.commandsStarted = true
    await save()
    for (const command of [...plan.setupCommands, plan.journeyCommand]) {
      const recorded = recovery.commands.find((record: { id: string }) => record.id === command.id)
      if (recorded?.status === 'passed') continue
      if (recorded) break
      const record = { id: command.id, status: 'unverified', reason: 'Execution interrupted before a result was saved.' }
      recovery.commands.push(record)
      await save()
      const result = await runCommand(target, command)
      recovery.commands[recovery.commands.length - 1] = { id: command.id, ...result }
      await save()
      if (result.status !== 'passed') break
    }
    const verified = recovery.commands.length === plan.setupCommands.length + 1 && recovery.commands.every((record: { status: string }) => record.status === 'passed')
    return { inputs, status: verified ? 'passed' : 'blocked', problems: verified ? [] : [{ code: 'creation-unverified', message: 'Setup or the first journey failed or was interrupted. The project is retained.', fix: 'Inspect captured results and verify the affected native commands before claiming readiness.' }],
      data: { planDigest, destination, diff, scratch, recovery: recoveryPath, fileJournal: applied.journal, directories: recovery.directories,
        gitComplete: recovery.gitComplete, prerequisiteResults, commands: recovery.commands, verified, pending: ['maintained enforcement (T3.4)', 'portable maintenance (Phase 3a)'], ...mise } } satisfies CommandReturn
  } catch (error) {
    return { inputs, status: 'blocked', problems: error instanceof CommandError ? error.problems : [{ code: 'creation-io-failure', message: (error as Error).message, fix: 'Restore access and resume the unchanged plan.' }], data: { recovery: recoveryPath, destination } } satisfies CommandReturn
  }
}
