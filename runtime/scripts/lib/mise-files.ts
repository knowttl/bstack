import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { hashBytes } from './fingerprint.ts'
import { assessMise, findingProblem, isMiseCandidate, isMiseConfig, miseInputNames } from './mise.ts'
import { bootstrapFile, isBootstrap, usageFiles } from './mise-setup.ts'
import { readGit } from './discovery.ts'
import type { Adoption } from './mise.ts'
import type { Problem } from './result.ts'
import { resolveFilePath } from './paths.ts'
import { CommandError } from './result.ts'

async function names(root: string, directory: string) {
  const entries = await readdir(join(root, directory), { withFileTypes: true }).catch(error => ['ENOENT', 'ENOTDIR'].includes(error.code) ? [] : Promise.reject(error))
  return entries.map(entry => entry.name)
}

export function readAdoption(root: string, required = false): Adoption | undefined {
  const index = readGit(root, ['ls-files', '--stage', '-z'])
  const entries = index.status === 0 ? index.stdout.split('\0').filter(Boolean).map(line => /^(\d+) \S+ \d+\t([\s\S]*)$/.exec(line)!) : []
  const tracked = new Set(entries.map(entry => entry[2]).filter(isMiseConfig))
  const committed = entries.some(entry => entry[2] === bootstrapFile && entry[1].startsWith('100')) && isBootstrap(readGit(root, ['cat-file', 'blob', `:${bootstrapFile}`]).stdout)
  return required || committed ? { tracked } : undefined
}

export async function readMiseFiles(root: string, declared = false) {
  const candidates = new Set([...miseInputNames, ...(declared ? [bootstrapFile, ...usageFiles] : [])])
  for (const name of await names(root, '.')) candidates.add(name)
  for (const name of await names(root, '.config/mise/conf.d')) candidates.add(`.config/mise/conf.d/${name}`)
  for (const name of await names(root, '.agents/skills')) if (name.startsWith('verify-')) candidates.add(`.agents/skills/${name}/kit.json`)
  const files = new Map<string, Buffer>()
  for (const path of [...candidates].filter(path => isMiseCandidate(path, declared)).sort()) {
    try { files.set(path, await readFile(await resolveFilePath(root, path))) } catch (error) {
      if (!(error as NodeJS.ErrnoException).code || !['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code!)) throw error
    }
  }
  return files
}

const digests = (files: Map<string, Buffer>) => new Map([...files].map(([path, bytes]) => [path, hashBytes(bytes)]))

export async function requireUnchangedMiseFiles(root: string, before: Map<string, Buffer>, declared = false) {
  const first = digests(before)
  const second = digests(await readMiseFiles(root, declared))
  const changed = [...new Set([...first.keys(), ...second.keys()])].filter(path => first.get(path) !== second.get(path)).sort()
  if (changed.length) {
    throw new CommandError('blocked', changed.map(path => ({ code: 'changed-input', path, message: `${path} changed while it was being read.`, fix: 'Stop the process that edits the repo and rerun the command.' })))
  }
}

export async function toolSetupStatus(root: string) {
  const adoption = readAdoption(root)
  if (!adoption) return { status: 'not adopted', nextAction: 'Suggestion: ask the owner whether this project should adopt the one-command tool setup. Nothing fails without it.', problems: [] }
  let problems: Problem[]
  try {
    const files = await readMiseFiles(root, true)
    problems = assessMise(files, adoption).findings.filter(finding => finding.severity === 'error').map(findingProblem)
    await requireUnchangedMiseFiles(root, files, true)
  } catch (error) {
    if (!(error instanceof CommandError)) throw error
    problems = error.problems
  }
  return problems.length ? { status: 'declared and failing', nextAction: `${problems[0].path ? `${problems[0].path}: ` : ''}${problems[0].fix}`, problems }
    : { status: 'declared and passing', nextAction: 'None. Keep mise check in the project checks.', problems }
}
