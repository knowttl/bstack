import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { hashBytes } from './fingerprint.ts'
import { isMiseCandidate, miseInputNames } from './mise.ts'
import { resolveFilePath } from './paths.ts'
import { CommandError } from './result.ts'

async function names(root: string, directory: string) {
  const entries = await readdir(join(root, directory), { withFileTypes: true }).catch(error => ['ENOENT', 'ENOTDIR'].includes(error.code) ? [] : Promise.reject(error))
  return entries.map(entry => entry.name)
}

export async function readMiseFiles(root: string) {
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

export async function requireUnchangedMiseFiles(root: string, before: Map<string, Buffer>) {
  const first = digests(before)
  const second = digests(await readMiseFiles(root))
  const changed = [...new Set([...first.keys(), ...second.keys()])].filter(path => first.get(path) !== second.get(path)).sort()
  if (changed.length) {
    throw new CommandError('blocked', changed.map(path => ({ code: 'changed-input', path, message: `${path} changed while it was being read.`, fix: 'Stop the process that edits the repo and rerun the command.' })))
  }
}
