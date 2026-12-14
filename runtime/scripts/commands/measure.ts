import { readFile } from 'node:fs/promises'
import { resolveTarget } from '../lib/repo.ts'
import { excludedDirectories, readGit, readGitBuffer } from '../lib/discovery.ts'
import { validateData } from '../lib/schema.ts'
import { pathGlob, matchesPath } from '../lib/glob.ts'
import { CommandError } from '../lib/result.ts'
import type { Options } from '../lib/args.ts'
import type { CommandReturn } from '../lib/result.ts'

const lockfiles = ['package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock', 'bun.lockb', 'uv.lock', 'poetry.lock', 'Pipfile.lock', 'Cargo.lock', 'go.sum', 'Gemfile.lock', 'composer.lock']

const mechanicalCommitPathLimit = 100

type Change = { oldMode: string; newMode: string; status: string; path: string; originalPath?: string }

type GitRecord = { commit: string; parents: string[] } | ({ commit?: undefined } & Change)

type CommitRecord = { commit: string; parents: string[]; changes: Change[] }

function gitRecords(output: string) {
  const records: GitRecord[] = []
  const tokens = output.split('\0')
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index].trim()
    if (!token) continue
    if (/^[a-f0-9]{40,64}(?: [a-f0-9]{40,64})*$/u.test(token)) {
      const [commit, ...parents] = token.split(' ')
      records.push({ commit, parents })
      continue
    }
    const [oldMode, newMode, , , status] = token.slice(1).split(' ')
    const originalPath = tokens[++index]
    const renamed = status.startsWith('R')
    const path = renamed ? tokens[++index] : originalPath
    records.push({ oldMode, newMode, status: status[0], path, ...(renamed ? { originalPath } : {}) })
  }
  return records
}

function blobMode(mode: string) {
  return mode.startsWith('100') || mode === '120000'
}

function countLines(content: Buffer): number | null {
  if (content.length === 0) return 0
  if (content.includes(0)) return null
  let newlines = 0
  for (let index = 0; index < content.length; index++) {
    if (content[index] === 0x0a) newlines++
  }
  return content[content.length - 1] === 0x0a ? newlines : newlines + 1
}

function blobLineCounts(root: string, hashes: string[]): Map<string, number | null> {
  const counts = new Map<string, number | null>()
  if (!hashes.length) return counts
  const unique = [...new Set(hashes)]
  const result = readGitBuffer(root, ['cat-file', '--batch'], `${unique.join('\n')}\n`)
  if (result.error || result.status !== 0) {
    throw new CommandError('blocked', [{ code: 'history-unreadable', message: 'Requested Git blob objects could not be read.', fix: 'Supply locally available commit revisions and complete history.' }])
  }
  const output = result.stdout
  let offset = 0
  for (const expected of unique) {
    const lineEnd = output.indexOf(0x0a, offset)
    if (lineEnd === -1) break
    const header = output.subarray(offset, lineEnd).toString('utf8')
    const [, type, sizeText] = header.split(' ')
    offset = lineEnd + 1
    if (type === 'missing') {
      counts.set(expected, null)
      continue
    }
    const size = Number(sizeText)
    counts.set(expected, countLines(output.subarray(offset, offset + size)))
    offset += size + 1
  }
  return counts
}

export async function run(options: Options<'range' | 'exclusions'>) {
  if (!options.range) throw new CommandError('usage-error', [{ code: 'missing-range', message: '--range is required.', fix: 'Supply --range <base>..<head> or --range <head> for all reachable history.' }])
  const target = await resolveTarget(options)
  function git(args: string[]) {
    const result = readGit(target.root, args)
    if (result.error || result.status !== 0) throw new CommandError('blocked', [{ code: 'history-unreadable', message: 'Requested Git history or objects could not be read.', fix: 'Supply locally available commit revisions and complete history.' }])
    return result.stdout
  }
  function commit(value: string | undefined) {
    if (!value || value.startsWith('-') || value.includes('..') || value.includes('\0')) throw new CommandError('usage-error', [{ code: 'invalid-range', message: 'Expected a commit or a two-dot commit range.', fix: 'Use --range <base>..<head> or --range <head>.' }])
    return git(['rev-parse', '--verify', '--end-of-options', `${value}^{commit}`]).trim()
  }
  const parts = options.range.split('..')
  if (parts.length > 2 || parts.some(part => !part || part.startsWith('.') || part.startsWith('-'))) throw new CommandError('usage-error', [{ code: 'invalid-range', message: 'Only single revisions and two-dot ranges are supported.', fix: 'Use --range <base>..<head> or --range <head>.' }])
  const base = parts.length === 2 ? commit(parts[0]) : null
  const head = commit(parts.at(-1))
  const range = base ? `${base}..${head}` : head
  let policy: { schemaVersion: number; generatedPaths: string[]; formattingCommits: string[] } = { schemaVersion: 1, generatedPaths: [], formattingCommits: [] }
  if (options.exclusions) {
    try { policy = JSON.parse(await readFile(options.exclusions, 'utf8')) } catch {
      throw new CommandError('failed', [{ code: 'invalid-exclusions', path: options.exclusions, message: 'Exclusions must be readable JSON.', fix: 'Supply data matching schemas/measure-exclusions.json.' }])
    }
    validateData(JSON.parse(await readFile(new URL('../../schemas/measure-exclusions.json', import.meta.url), 'utf8')), policy)
  }
  const rules = [
    ...lockfiles.map(name => ({ reason: 'lockfile', pattern: `**/${name}` })),
    ...[...[...excludedDirectories].map(name => `**/${name}/**`), ...policy.generatedPaths].map(pattern => ({ reason: 'generated', pattern }))
  ].map(rule => ({ ...rule, glob: pathGlob(rule.pattern) }))
  const formatting = new Set(policy.formattingCommits.map(commit))
  const excluded = new Map()
  function exclusion(path: string) {
    const rule = rules.find(rule => matchesPath(rule.glob, path))
    if (rule) excluded.set(path, { path, reason: rule.reason, pattern: rule.pattern })
    return Boolean(rule)
  }
  const files = new Map()
  const blobHashes = new Map<string, string>()
  const headNames = new Map()
  const shallow = git(['rev-parse', '--is-shallow-repository']).trim() === 'true'
  for (const entry of git(['ls-tree', '-r', '-z', '-l', head]).split('\0').filter(Boolean)) {
    const tab = entry.indexOf('\t')
    const [, type, hash, size] = entry.slice(0, tab).trim().split(/\s+/u)
    const path = entry.slice(tab + 1)
    if (exclusion(path)) continue
    if (type !== 'blob') { excluded.set(path, { path, reason: 'non-blob' }); continue }
    files.set(path, { path, bytes: Number(size), lines: null as number | null, commits: [] })
    blobHashes.set(path, hash)
    headNames.set(path, new Set([path]))
  }
  const lineCounts = blobLineCounts(target.root, [...blobHashes.values()])
  for (const [path, hash] of blobHashes) files.get(path).lines = lineCounts.get(hash) ?? null
  const log = git(['log', '--format=%x00%H %P%x00', '--raw', '-r', '-z', '--root', '--find-renames=50%', '--diff-merges=first-parent', '--topo-order', range, '--'])
  const commits: CommitRecord[] = []
  let record: CommitRecord | undefined
  for (const entry of gitRecords(log)) {
    if (entry.commit) { record = { ...entry, changes: [] }; commits.push(record) }
    else record!.changes.push(entry as Change)
  }
  if ([...formatting].some(value => !commits.some(record => record.commit === value))) throw new CommandError('failed', [{ code: 'exclusion-outside-range', message: 'Every formatting commit must belong to the selected range.', fix: 'Remove out-of-range exclusions or change the range.' }])
  const selected = new Set(commits.map(record => record.commit))
  const lineage = new Map([[head, headNames]])
  const pairs = new Map()
  const renames = []
  const pairSkips = []
  for (const record of commits) {
    const names = lineage.get(record.commit)!
    const touched = new Map()
    for (const change of record.changes) {
      const canonicalPaths = [...(names.get(change.path) ?? [])].sort()
      const nonBlob = [change.oldMode, change.newMode].some(mode => mode !== '000000' && !blobMode(mode))
      if (nonBlob) excluded.set(change.path, { path: change.path, reason: 'non-blob' })
      const omitted = nonBlob || exclusion(change.path) || (change.originalPath ? exclusion(change.originalPath) : false)
      for (const path of canonicalPaths) {
        if (change.originalPath && !omitted) renames.push({ commit: record.commit, path: change.path, originalPath: change.originalPath, canonicalPath: path })
        if (formatting.has(record.commit) || omitted) continue
        if (!touched.has(path)) touched.set(path, new Set())
        touched.get(path).add(change.path)
      }
    }
    const paths = [...touched.keys()].sort()
    for (const path of paths) files.get(path).commits.push(record.commit)
    if (paths.length > mechanicalCommitPathLimit) pairSkips.push(`${record.commit} (${paths.length} paths)`)
    else for (let a = 0; a < paths.length; a++) for (let b = a + 1; b < paths.length; b++) {
      const sources = touched.get(paths[b])
      if (![...touched.get(paths[a])].some(source => sources.size > 1 || !sources.has(source))) continue
      const key = JSON.stringify([paths[a], paths[b]])
      if (!pairs.has(key)) pairs.set(key, { paths: [paths[a], paths[b]], commits: [] })
      pairs.get(key).commits.push(record.commit)
    }
    for (const parent of record.parents.filter(parent => selected.has(parent))) {
      const changes = parent === record.parents[0] ? record.changes : gitRecords(git(['diff-tree', '-r', '--raw', '--no-commit-id', '-z', '--find-renames=50%', parent, record.commit, '--'])) as Change[]
      const parentNames = new Map(names)
      for (const change of changes) {
        if (['A', 'D', 'R'].includes(change.status) || blobMode(change.oldMode) !== blobMode(change.newMode)) parentNames.delete(change.path)
      }
      for (const change of changes) {
        if (change.originalPath && blobMode(change.oldMode) && names.has(change.path)) parentNames.set(change.originalPath, names.get(change.path))
      }
      const existing = lineage.get(parent)
      if (!existing) lineage.set(parent, parentNames)
      else for (const [path, canonicalPaths] of parentNames) existing.set(path, new Set([...(existing.get(path) ?? []), ...canonicalPaths]))
    }
    lineage.delete(record.commit)
  }
  return { inputs: { repo: target.root, range: options.range, exclusions: options.exclusions ?? null }, data: {
    range: { requested: options.range, base, head, resolved: range },
    shallow,
    renameHandling: 'Git 50% similarity detection, endpoint files followed through commit ancestry within their current lifetime in the range', renames,
    exclusions: { rules: rules.map(({ reason, pattern }) => ({ reason, pattern })), files: [...excluded.values()].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0), formattingCommits: [...formatting].sort() },
    files: [...files.values()].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0).map(file => ({ ...file, changeCount: file.commits.length })),
    coChangePairs: [...pairs.values()].map(pair => ({ ...pair, changeCount: pair.commits.length })),
    limitations: ['Only eligible blob files present at the resolved head are measured, with byte sizes and line counts (null for binary blobs) from that revision. Detected lineage follows renames and stops at addition or blob/gitlink type boundaries. Deleted paths do not create rows; working-tree edits are not measured.', 'History and co-change are advisory evidence, never violations, import analysis or observed merge conflicts. Formatting exclusions are explicitly declared, not inferred from commit messages.', 'Merge signals use their first-parent diff; lineage follows every selected parent edge. Shared ancestry may support multiple surviving names, without inferring co-change from one historical path. Rename lineage is bounded by the selected range. Shallow history may omit ancestors.', 'If a path is deleted on one line of history and reused by an unrelated file, then merged with a branch that edited the old file, old-lifetime commits, rename evidence and co-change pairs can be attributed to the new file. This limitation does not change what counts as a file change.',
      ...(pairSkips.length ? [`Co-change pairs skip ${pairSkips.length} commits that each changed more than ${mechanicalCommitPathLimit} measured paths, which still count toward each file's change frequency: ${pairSkips.join(', ')}. Declare a mechanical one in formattingCommits, or its generated paths in generatedPaths, to exclude it entirely.`] : [])]
  } } satisfies CommandReturn
}
