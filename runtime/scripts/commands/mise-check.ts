import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { hashBytes } from '../lib/fingerprint.ts'
import { assessMise, isMiseCandidate, miseInputNames } from '../lib/mise.ts'
import { resolveFilePath } from '../lib/paths.ts'
import { resolveTarget } from '../lib/repo.ts'
import { CommandError } from '../lib/result.ts'
import type { Options } from '../lib/args.ts'
import type { CommandReturn, Problem } from '../lib/result.ts'

async function names(root: string, directory: string) {
  const entries = await readdir(join(root, directory), { withFileTypes: true }).catch(error => ['ENOENT', 'ENOTDIR'].includes(error.code) ? [] : Promise.reject(error))
  return entries.map(entry => entry.name)
}

async function snapshot(root: string) {
  const candidates = new Set(miseInputNames)
  for (const name of await names(root, '.')) candidates.add(name)
  for (const name of await names(root, '.config/mise/conf.d')) candidates.add(`.config/mise/conf.d/${name}`)
  for (const name of await names(root, '.agents/skills')) if (name.startsWith('verify-')) candidates.add(`.agents/skills/${name}/kit.json`)
  const files = new Map<string, Buffer>()
  for (const path of [...candidates].filter(isMiseCandidate).sort()) {
    try { files.set(path, await readFile(await resolveFilePath(root, path))) } catch (error) {
      if (!(error as NodeJS.ErrnoException).code || !['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code!)) throw error
    }
  }
  return files
}

const digests = (files: Map<string, Buffer>) => new Map([...files].map(([path, bytes]) => [path, hashBytes(bytes)]))

export async function run(options: Options) {
  const target = await resolveTarget(options)
  const inputs = { repo: target.root }
  const before = await snapshot(target.root)
  const assessment = assessMise(before)
  const first = digests(before)
  const second = digests(await snapshot(target.root))
  const changed = [...new Set([...first.keys(), ...second.keys()])].filter(path => first.get(path) !== second.get(path)).sort()
  if (changed.length) {
    throw new CommandError('blocked', changed.map(path => ({ code: 'changed-input', path, message: `${path} changed while it was being read.`, fix: 'Stop the process that edits the repo and rerun mise check.' })))
  }
  const problems: Problem[] = assessment.findings.filter(finding => finding.severity === 'error').map(({ code, path, pointer, message, fix }) => ({
    code, message: pointer ? `${message} (${pointer})` : message, fix, ...(path ? { path } : {})
  }))
  return { status: problems.length ? 'failed' : 'passed', problems, data: assessment, inputs } satisfies CommandReturn
}
