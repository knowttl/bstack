import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { resolveTarget } from '../lib/repo.ts'
import { resolvePath } from '../lib/paths.ts'
import { canonicalJSON, hashBytes } from '../lib/fingerprint.ts'
import { CommandError } from '../lib/result.ts'
import type { Options } from '../lib/args.ts'
import type { CommandReturn } from '../lib/result.ts'

async function readExisting(path: string) {
  try { return await readFile(path, 'utf8') } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

function currentRevision(root: string, mode: 'repo' | 'workspace') {
  if (mode === 'workspace') return null
  const env = { ...process.env, GIT_DIR: undefined, GIT_WORK_TREE: undefined, GIT_COMMON_DIR: undefined, GIT_INDEX_FILE: undefined }
  const head = spawnSync('git', ['-C', root, 'rev-parse', '--verify', 'HEAD'], { encoding: 'utf8', env })
  return !head.error && head.status === 0 ? head.stdout.trim() : null
}

export async function run(options: Options<'file' | 'from' | 'pointer' | 'out'>) {
  if (!options.file) throw new CommandError('usage-error', [{ code: 'missing-file', message: '--file is required.', fix: 'Supply --file <target-relative-path>.' }])
  if (!options.from) throw new CommandError('usage-error', [{ code: 'missing-from', message: '--from is required.', fix: 'Supply --from <scratch-file>.' }])
  if (!options.out) throw new CommandError('usage-error', [{ code: 'missing-out', message: '--out is required.', fix: 'Supply --out <scratch-directory>.' }])
  const target = await resolveTarget(options, { draftOnly: true })
  const destination = await resolvePath(target.root, options.file)
  let proposed: string
  try { proposed = await readFile(resolve(options.from), 'utf8') } catch {
    throw new CommandError('blocked', [{ code: 'source-unavailable', message: 'The scratch draft file is missing or unreadable.', path: options.from, fix: 'Write the draft file in scratch before running prepare-apply.' }])
  }
  const original = await readExisting(destination)
  const revision = currentRevision(target.root, target.mode)
  const targetRef = { mode: target.mode, root: target.root, revision }
  const scopePaths = [options.file]
  const reviewedScope = [{ path: options.file, resolvedPath: destination }]
  const findingsList: Record<string, unknown>[] = [{
    id: 'F-001',
    problem: `Write reviewed document ${options.file}.`,
    files: [options.file],
    command: null,
    principle: 'Reviewed document writes require exact-byte approval.',
    consequence: 'Unreviewed edits risk drifting from owner intent.',
    fix: original === null ? `Create ${options.file} with the approved bytes.` : `Replace ${options.file} with the approved bytes.`,
    scope: [options.file],
    verification: 'Verify the written document with its skill checker.',
    blocksNextChange: false,
    category: 'missing-protection',
    status: 'selected',
    newPrinciple: false,
    resolved: true,
    sourceIds: ['S-001']
  }]
  const edits: Record<string, unknown>[] = [{
    id: 'E-001',
    findingId: 'F-001',
    path: options.file,
    originalHash: original === null ? null : hashBytes(original),
    proposedHash: hashBytes(proposed),
    operation: original === null ? 'create' : 'replace-file',
    payload: { content: proposed },
    proposedContent: proposed
  }]

  if (options.pointer) {
    const agentsPath = await resolvePath(target.root, 'AGENTS.md')
    const agentsOriginal = await readExisting(agentsPath)
    const pointerLine = options.pointer.trim()
    const base = agentsOriginal ?? '# AGENTS\n'
    const next = base.includes(pointerLine) ? base : `${base.endsWith('\n') ? base : `${base}\n`}${pointerLine}\n`
    scopePaths.push('AGENTS.md')
    reviewedScope.push({ path: 'AGENTS.md', resolvedPath: agentsPath })
    findingsList.push({
      id: 'F-002',
      problem: 'Add approved document pointer to AGENTS.md.',
      files: ['AGENTS.md'],
      command: null,
      principle: 'Root AGENTS.md links active design and plan documents.',
      consequence: 'Later sessions may miss the active document.',
      fix: 'Add the pointer line to AGENTS.md.',
      scope: ['AGENTS.md'],
      verification: 'Confirm the pointer line resolves to the written document.',
      blocksNextChange: false,
      category: 'missing-protection',
      status: 'selected',
      newPrinciple: false,
      resolved: true,
      sourceIds: ['S-001']
    })
    edits.push({
      id: 'E-002',
      findingId: 'F-002',
      path: 'AGENTS.md',
      originalHash: agentsOriginal === null ? null : hashBytes(agentsOriginal),
      proposedHash: hashBytes(next),
      operation: agentsOriginal === null ? 'create' : 'append-line-once',
      payload: agentsOriginal === null ? { content: next } : { line: pointerLine },
      proposedContent: next
    })
  }

  const selectedFindingIds = findingsList.map(item => item.id as string)
  const findings = {
    schemaVersion: 1,
    stage: 'audit',
    target: targetRef,
    nextChange: `Apply reviewed document ${options.file}`,
    reviewedScope: scopePaths,
    sources: [{ id: 'S-001', pointer: options.file, intent: 'documented', summary: 'Reviewed scratch draft prepared for apply.' }],
    findings: findingsList,
    selectedFindingIds,
    requiredOutcomes: ['starting-checks'],
    execution: [],
    limitations: []
  }
  const findingsDigest = hashBytes(canonicalJSON(findings))
  const unsignedPlan = {
    schemaVersion: 1,
    target: targetRef,
    findings: 'findings.json',
    findingsDigest,
    selectedFindingIds,
    reviewedScope,
    edits
  }
  const planDigest = hashBytes(canonicalJSON(unsignedPlan))
  const changeSet = { ...unsignedPlan, planDigest }

  const outDir = resolve(options.out)
  await mkdir(outDir, { recursive: true })
  const findingsPath = join(outDir, 'findings.json')
  const changeSetPath = join(outDir, 'change-set.json')
  await writeFile(findingsPath, `${JSON.stringify(findings, null, 2)}\n`, 'utf8')
  await writeFile(changeSetPath, `${JSON.stringify(changeSet, null, 2)}\n`, 'utf8')
  return {
    inputs: { target, file: options.file, from: options.from, out: outDir },
    data: { findings: findingsPath, changeSet: changeSetPath, planDigest, files: scopePaths }
  } satisfies CommandReturn
}
