import { posix, win32 } from 'node:path'
import { readGit } from './discovery.ts'
import { inspectJSON } from './json.ts'
import { validateData, validateIds } from './schema.ts'
import { pathGlob, matchesPath } from './glob.ts'
import { CommandError } from './result.ts'
import { resolvePath } from './paths.ts'
import schema from '../../schemas/project.schema.json' with { type: 'json' }
import type { ChildCommand } from './run.ts'

export type ComparisonBase = { kind: 'empty-tree' | 'commit'; objectId: string }

type Change = { status: string; path: string; oldPath?: string }

export type Inventory = { changes: Change[]; paths: string[] }

export type CoveragePolicy = {
  schemaVersion: number
  documents: { id: string; path: string; glossary?: { context: string; format: string } }[]
  scopes: { id: string; paths: string[]; documentIds: string[]; ruleIds: string[] }[]
  rules: { id: string; path: string; pointer: string; checkIds: string[] }[]
  checks: { id: string; command: ChildCommand; inputScopes: string[] }[]
  generators: { id: string; command: ChildCommand; inputScopes: string[]; outputPaths: string[] }[]
  instructions?: { exclude?: string[]; baseline?: { bytes: number; reason: string } }
  acceptanceSources: { id: string; path: string; pointer: string }[]
}

export type BaseCache = {
  texts: Map<string, string>
  entries?: Map<string, { mode: string; kind: string }>
}

export function baseText(root: string, base: ComparisonBase, path: string, cache?: BaseCache) {
  if (base.kind === 'empty-tree') return ''
  if (cache?.texts.has(path)) return cache.texts.get(path)!
  function unavailable(message: string): never {
    throw new CommandError('blocked', [{ code: 'previous-source-unavailable', path,
      message, fix: 'Restore an internal, acyclic source and its blobs in the comparison tree before validating evidence.' }])
  }
  const pending = path.split('/')
  const parts = []
  const links = new Set()
  if (posix.isAbsolute(path) || win32.isAbsolute(path)) unavailable('The comparison source escapes the repository.')
  while (pending.length) {
    const part = pending.shift()
    if (!part || part === '.') continue
    if (part === '..') {
      if (!parts.length) unavailable('The comparison source escapes the repository.')
      parts.pop()
      continue
    }
    parts.push(part)
    const current = parts.join('/')
    let mode: string
    let kind: string
    if (cache?.entries) {
      const entry = cache.entries.get(current)
      if (!entry) {
        if (links.size) unavailable('The comparison link target is missing.')
        cache.texts.set(path, '')
        return ''
      }
      mode = entry.mode
      kind = entry.kind
    } else {
      const tree = readGit(root, ['--literal-pathspecs', 'ls-tree', '-z', base.objectId, '--', current])
      if (tree.status !== 0) unavailable('The comparison tree cannot be read.')
      if (!tree.stdout) {
        if (links.size) unavailable('The comparison link target is missing.')
        cache?.texts.set(path, '')
        return ''
      }
      ;[mode, kind] = tree.stdout.split(' ')
    }
    if (kind === 'tree') continue
    if (kind !== 'blob') {
      cache?.texts.set(path, '')
      return ''
    }
    const result = readGit(root, ['show', `${base.objectId}:${current}`])
    if (result.status !== 0) unavailable('The comparison source cannot be read.')
    if (mode === '120000') {
      if (links.has(current)) unavailable('The comparison source contains a link cycle.')
      links.add(current)
      if (posix.isAbsolute(result.stdout) || win32.isAbsolute(result.stdout)) unavailable('The comparison link escapes the repository.')
      parts.pop()
      pending.unshift(...result.stdout.split('/'))
    } else {
      const value = pending.length ? '' : result.stdout
      cache?.texts.set(path, value)
      return value
    }
  }
  cache?.texts.set(path, '')
  return ''
}

export async function previousPolicy(root: string, base: ComparisonBase, contractPath: string, inventory: Inventory, priorPath?: string, cache?: BaseCache) {
  if (base.kind === 'empty-tree') return null
  const tree = readGit(root, ['ls-tree', '-r', '-t', '-z', base.objectId])
  if (tree.status !== 0) throw new CommandError('blocked', [{ code: 'previous-contract-unavailable',
    message: 'Previous policy tree is unavailable.', fix: 'Restore the comparison tree and previous contract objects.' }])
  const candidates = []
  const paths: string[] = []
  const entries = cache ? new Map<string, { mode: string; kind: string }>() : undefined
  for (const raw of tree.stdout.split('\0')) {
    if (!raw) continue
    const tab = raw.indexOf('\t')
    if (tab < 0) continue
    const [mode, kind] = raw.slice(0, tab).split(' ')
    const name = raw.slice(tab + 1)
    entries?.set(name, { mode, kind })
    if (kind !== 'tree') paths.push(name)
  }
  if (cache && entries) cache.entries = entries
  const removed = new Set(inventory.changes.filter(change => change.status === 'D' || change.status.startsWith('R')).map(change => change.oldPath ?? change.path))
  const relocated = new Set(inventory.changes.filter(change => change.status.startsWith('R') && change.path === contractPath).map(change => change.oldPath))
  if (priorPath) await resolvePath(root, priorPath, undefined, true)
  const selected = [...new Set([...(paths.includes('.bstack/project.json') ? ['.bstack/project.json'] : []), ...(priorPath ? [priorPath] : [])])]
  if (!selected.length) {
    if (paths.includes(contractPath) || relocated.size) throw new CommandError('blocked', [{ code: 'previous-contract-reconciliation-required', path: contractPath,
      message: 'The existing selected contract needs explicit prior-authority reconciliation.',
      fix: 'Reconcile prior authority and supply --previous-contract <repo-relative-file> from the comparison base.' }])
    return null
  }
  for (const path of selected) {
    if (!paths.includes(path)) throw new CommandError('blocked', [{ code: 'previous-contract-unavailable', path,
      message: 'The selected previous contract is absent from the comparison base.', fix: 'Select the authoritative contract path at the comparison base.' }])
    const text = baseText(root, base, path, cache)
    let value: CoveragePolicy
    try { value = inspectJSON(text).value } catch (error) {
      throw new CommandError('blocked', [{ code: 'previous-contract-unavailable', path,
        message: 'Previous contract is not readable JSON.', fix: 'Restore or explicitly migrate the previous policy before validating.' }])
    }
    if (value?.schemaVersion !== 1) throw new CommandError('blocked', [{ code: 'previous-contract-version', path,
      message: 'Previous contract version is unsupported.', fix: 'Provide a reviewed migration for the previous contract version.' }])
    try {
      validateData(schema, value)
      for (const key of ['documents', 'scopes', 'rules', 'checks', 'generators', 'acceptanceSources'] as const) validateIds(value[key], key)
      for (const scope of value.scopes) {
        scope.paths.forEach(pathGlob)
        if (scope.documentIds.some(id => !value.documents.some(doc => doc.id === id)) || scope.ruleIds.some(id => !value.rules.some(rule => rule.id === id))) throw new Error('Unknown scope reference')
      }
      for (const rule of value.rules) if (rule.checkIds.some(id => !value.checks.some(check => check.id === id))) throw new Error('Unknown check reference')
    } catch {
      throw new CommandError('blocked', [{ code: 'previous-contract-invalid', path,
        message: 'Previous coverage policy is invalid.', fix: 'Restore or review a migration of the previous policy; proposed coverage cannot replace it.' }])
    }
    if (removed.has(path) && !relocated.has(path)) throw new CommandError('blocked', [{ code: 'previous-contract-reconciliation-required', path,
      message: 'A possible prior contract was deleted without a clear rename to the proposed location.',
      fix: 'Explicitly reconcile the deleted policy and its obligations; restore its prior location or record a clear Git rename before validating.' }])
    candidates.push({ path, contract: value })
  }
  if (candidates.length > 1) throw new CommandError('blocked', [{ code: 'ambiguous-previous-contract',
    message: 'Multiple prior maintenance contracts exist.', fix: 'Select and reconcile the authoritative previous policy before validating.' }])
  return candidates[0]
}

export function mapInventory(inventory: Inventory, contracts: CoveragePolicy[]) {
  const mappings = inventory.paths.map(path => {
    const scopes = contracts.flatMap(contract => contract.scopes.filter(scope => scope.paths.some(pattern => matchesPath(pathGlob(pattern), path))))
    return { path, scopeIds: [...new Set(scopes.map(scope => scope.id))],
      documentIds: [...new Set(scopes.flatMap(scope => scope.documentIds))], ruleIds: [...new Set(scopes.flatMap(scope => scope.ruleIds))] }
  })
  const candidateDocuments = contracts.flatMap(contract => contract.documents).map(({ id, path }) => ({ id, path })).filter((document, i, all) =>
    all.findIndex(item => item.id === document.id && item.path === document.path) === i &&
    mappings.some(mapping => mapping.documentIds.includes(document.id) || mapping.path === document.path))
  return { mappings, candidateDocuments, unmappedPaths: mappings.filter(mapping => !mapping.documentIds.length).map(mapping => mapping.path) }
}
