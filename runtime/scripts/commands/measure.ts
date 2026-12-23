import { readFile } from 'node:fs/promises'
import { posix } from 'node:path'
import { resolveTarget } from '../lib/repo.ts'
import { excludedDirectories, readGit, readGitBuffer } from '../lib/discovery.ts'
import { validateData } from '../lib/schema.ts'
import { pathGlob, matchesPath } from '../lib/glob.ts'
import { isGeneratedHeader, isPatchSubject, resolveSince } from '../lib/history-window.ts'
import { CommandError } from '../lib/result.ts'
import type { Options } from '../lib/args.ts'
import type { CommandReturn } from '../lib/result.ts'

const lockfiles = ['package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock', 'bun.lockb', 'uv.lock', 'poetry.lock', 'Pipfile.lock', 'Cargo.lock', 'go.sum', 'Gemfile.lock', 'composer.lock']

const mechanicalCommitPathLimit = 100

type Change = { oldMode: string; newMode: string; status: string; path: string; originalPath?: string }

type GitRecord = { commit: string; parents: string[]; subject: string } | ({ commit?: undefined } & Change)

type CommitRecord = { commit: string; parents: string[]; subject: string; changes: Change[] }

function gitRecords(output: string) {
  const records: GitRecord[] = []
  const tokens = output.split('\0')
  for (let index = 0; index < tokens.length; index++) {
    const raw = tokens[index]
    const trimmed = raw.trim()
    if (!trimmed) continue
    const sep = raw.indexOf('\x1f')
    const header = (sep >= 0 ? raw.slice(0, sep) : raw).trim()
    if (/^[a-f0-9]{40,64}(?: [a-f0-9]{40,64})*$/u.test(header)) {
      const [commit, ...parents] = header.split(' ')
      const subject = sep >= 0 ? raw.slice(sep + 1).replace(/[\r\n]+/g, ' ').trim() : ''
      records.push({ commit, parents, subject })
      continue
    }
    const [oldMode, newMode, , , status] = trimmed.slice(1).split(' ')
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

function inspectBlobs(root: string, hashes: string[]): Map<string, { lines: number | null; generated: boolean }> {
  const details = new Map<string, { lines: number | null; generated: boolean }>()
  if (!hashes.length) return details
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
      details.set(expected, { lines: null, generated: false })
      continue
    }
    const size = Number(sizeText)
    const content = output.subarray(offset, offset + size)
    const lines = countLines(content)
    const generated = lines !== null && isGeneratedHeader(content.subarray(0, Math.min(content.length, 512)).toString('utf8'))
    details.set(expected, { lines, generated })
    offset += size + 1
  }
  return details
}

export async function run(options: Options<'range' | 'since' | 'exclusions'>) {
  if (!options.range && !options.since) throw new CommandError('usage-error', [{ code: 'missing-range', message: '--range or --since is required.', fix: 'Supply --range <base>..<head>, --range <head> or --since <duration-or-date>.' }])
  const sinceArg = options.since ? resolveSince(options.since) : null
  const requestedRange = options.range ?? 'HEAD'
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
  const parts = requestedRange.split('..')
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
  const blobInfo = inspectBlobs(target.root, [...blobHashes.values()])
  const generatedPaths = new Set<string>()
  for (const [path, hash] of blobHashes) {
    const info = blobInfo.get(hash)
    files.get(path).lines = info?.lines ?? null
    if (info?.generated) generatedPaths.add(path)
  }
  const log = git(['log', '--format=%x00%H %P%x1f%s%x00', '--raw', '-r', '-z', '--root', '--find-renames=50%', '--diff-merges=first-parent', '--topo-order', ...(sinceArg ? [`--since=${sinceArg}`] : []), range, '--'])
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
  const filePatches = new Map<string, { commit: string; subject: string }[]>()
  const areaPatches = new Map<string, { files: Set<string>; commits: Map<string, string> }>()
  for (const record of commits) {
    const names = lineage.get(record.commit) ?? headNames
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
    const isPatch = isPatchSubject(record.subject)
    for (const path of paths) {
      files.get(path).commits.push(record.commit)
      if (!isPatch || generatedPaths.has(path)) continue
      const list = filePatches.get(path) ?? []
      list.push({ commit: record.commit, subject: record.subject })
      filePatches.set(path, list)
      const area = posix.dirname(path)
      const bucket = areaPatches.get(area) ?? { files: new Set<string>(), commits: new Map<string, string>() }
      bucket.files.add(path)
      bucket.commits.set(record.commit, record.subject)
      areaPatches.set(area, bucket)
    }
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
  const patchHotspots = [...filePatches.entries()]
    .filter(([, list]) => list.length >= 2)
    .map(([path, list]) => ({ path, patchCount: list.length, changeCount: files.get(path).commits.length, commits: list }))
    .sort((a, b) => b.patchCount - a.patchCount || b.changeCount - a.changeCount || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  const patchAreas = [...areaPatches.entries()]
    .filter(([, bucket]) => bucket.commits.size >= 2)
    .map(([area, bucket]) => ({
      area,
      patchCount: bucket.commits.size,
      files: [...bucket.files].sort(),
      commits: [...bucket.commits.entries()].map(([sha, subject]) => ({ commit: sha, subject }))
    }))
    .sort((a, b) => b.patchCount - a.patchCount || (a.area < b.area ? -1 : a.area > b.area ? 1 : 0))
  return { inputs: { repo: target.root, range: requestedRange, ...(options.since ? { since: options.since } : {}), exclusions: options.exclusions ?? null }, data: {
    range: { requested: requestedRange, base, head, resolved: range, ...(options.since ? { since: options.since } : {}) },
    shallow,
    renameHandling: 'Git 50% similarity detection, endpoint files followed through commit ancestry within their current lifetime in the range', renames,
    exclusions: { rules: rules.map(({ reason, pattern }) => ({ reason, pattern })), files: [...excluded.values()].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0), formattingCommits: [...formatting].sort() },
    files: [...files.values()].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0).map(file => ({ ...file, changeCount: file.commits.length })),
    coChangePairs: [...pairs.values()].map(pair => ({ ...pair, changeCount: pair.commits.length })),
    patchHotspots,
    patchAreas,
    limitations: ['Only eligible blob files present at the resolved head are measured, with byte sizes and line counts (null for binary blobs) from that revision. Detected lineage follows renames and stops at addition or blob/gitlink type boundaries. Deleted paths do not create rows; working-tree edits are not measured.', 'History and co-change are advisory evidence, never violations, import analysis or observed merge conflicts. Formatting exclusions are explicitly declared, not inferred from commit messages.', 'Patch hotspots and patch areas classify commits by subject prefix (fix, hotfix, bugfix, patch, revert), skip files carrying a generated-file header in their first three lines, and list files or directories touched by at least two patch commits; patches without those prefixes are not counted automatically and should be checked directly in commit logs.', 'Merge signals use their first-parent diff; lineage follows every selected parent edge. Shared ancestry may support multiple surviving names, without inferring co-change from one historical path. Rename lineage is bounded by the selected range. Shallow history may omit ancestors.', 'If a path is deleted on one line of history and reused by an unrelated file, then merged with a branch that edited the old file, old-lifetime commits, rename evidence and co-change pairs can be attributed to the new file. This limitation does not change what counts as a file change.',
      ...(pairSkips.length ? [`Co-change pairs skip ${pairSkips.length} commits that each changed more than ${mechanicalCommitPathLimit} measured paths, which still count toward each file's change frequency: ${pairSkips.join(', ')}. Declare a mechanical one in formattingCommits, or its generated paths in generatedPaths, to exclude it entirely.`] : [])]
  } } satisfies CommandReturn
}
