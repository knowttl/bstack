import { readFile } from 'node:fs/promises'
import { join, posix } from 'node:path'
import { pathToFileURL } from 'node:url'
import { spawnSync } from 'node:child_process'
import { evaluatedSkills, fail } from './evaluation.ts'
import { commandModule, type SkillBundle } from './bundle.ts'
import type { Scenario } from './evaluation-types.ts'

function skillHeadings(source: string, skill: string) {
  return [...source.matchAll(/^#{2,3} (.+)$/gm)].map(match => ({
    line: source.slice(0, match.index).split('\n').length,
    key: `${skill}/SKILL.md#${match[1].toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s/g, '-')}`
  }))
}

function coversKey(covers: readonly string[], key: string) {
  return covers.some((cover) => cover === key || (cover.endsWith('/') && key.startsWith(cover)))
}

const inPackage = (path: string) => !path.endsWith('.contract.md') && (path.startsWith('skills/') || path.startsWith('install/') || path.startsWith('runtime/') ||
  ['scripts/generate-skills.ts', 'scripts/lib/bundle.ts'].includes(path))

const bundleFiles = (bundle: SkillBundle) => [...bundle.schemas.map((name) => `schemas/${name}`), ...bundle.assets.map((name) => `assets/${name}`),
  ...(bundle.references ?? []).map((name) => `references/${name}`)]

function generatedFiles(skills: Record<string, SkillBundle>) {
  return new Set(Object.entries(skills).flatMap(([skill, bundle]) =>
    [`scripts/${skill}.mjs`, ...bundleFiles(bundle)].map(file => `skills/${skill}/${file}`)))
}

async function bundledSources(repo: string, entries: readonly string[], fileCache: Map<string, Promise<string>>) {
  const sources = new Set<string>()
  async function visit(file: string) {
    if (sources.has(file)) return
    sources.add(file)
    let pending = fileCache.get(file)
    if (!pending) {
      pending = readFile(join(repo, 'runtime', file), 'utf8')
      fileCache.set(file, pending)
    }
    const source = await pending
    for (const [, specifier] of source.matchAll(/(?:from|import\()\s*['"](\.[^'"]+)['"]/g)) await visit(posix.join(posix.dirname(file), specifier))
  }
  for (const entry of entries) await visit(entry)
  return [...sources]
}

async function scenarioCovers(repo: string, definition: Scenario, skills: Record<string, SkillBundle>, commands: Record<string, { module: string }>, skillCoverCache: Map<string, Promise<string[]>>, fileCache: Map<string, Promise<string>>) {
  if (definition.mode === 'without') return []
  const covers = ['install/']
  for (const skill of await evaluatedSkills(definition, definition.checkpoints.at(-1)!)) {
    let cached = skillCoverCache.get(skill)
    if (!cached) {
      cached = (async () => {
        const modules = skills[skill].commands.map((name) => posix.join('scripts', commandModule(skills[skill], commands as never, name)))
        return [`${skill}/`, ...bundleFiles(skills[skill]), ...await bundledSources(repo, ['scripts/dispatch.ts', ...modules], fileCache)]
      })()
      skillCoverCache.set(skill, cached)
    }
    covers.push(...await cached)
  }
  return covers
}

export async function affectedScenarios(repo: string, base: string, definitions: Scenario[], packageOnly = false) {
  function git(...args: readonly string[]) {
    const result = spawnSync('git', args, { cwd: repo, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
    if (result.status !== 0) fail('Cannot resolve impact base or read changed inputs. Supply an accessible commit with --base.')
    return result.stdout
  }
  if (!base || base.startsWith('-')) fail('Supply --base <commit> for impact selection.', 'usage-error')
  const revision = git('rev-parse', '--verify', `${base}^{commit}`).trim()
  const paths = [...new Set((git('diff', '--name-only', '-z', '--no-renames', revision, '--') +
    git('ls-files', '--others', '--exclude-standard', '-z')).split('\0').filter(Boolean))].sort()
    .filter(path => !packageOnly || inPackage(path))
  const skills: Record<string, SkillBundle> = JSON.parse(await readFile(join(repo, 'runtime/skills.json'), 'utf8'))
  const { commands } = await import(pathToFileURL(join(repo, 'runtime/scripts/commands.ts')).href)
  const skillCoverCache = new Map<string, Promise<string[]>>()
  const fileCache = new Map<string, Promise<string>>()
  const generated = generatedFiles(skills)
  const covers = new Map<string, string[]>(await Promise.all(definitions.map(async (item) => [item.id, await scenarioCovers(repo, item, skills, commands, skillCoverCache, fileCache)] as const)))
  const keys = []
  for (const path of paths) {
    if (generated.has(path)) continue
    const skillPath = /^skills\/([^/]+)\/(.+)$/.exec(path)
    if (path.startsWith('runtime/') && inPackage(path)) keys.push(path.slice('runtime/'.length))
    else if (!skillPath) keys.push(path)
    else if (skillPath[2] !== 'SKILL.md') keys.push(`${skillPath[1]}/${skillPath[2]}`)
    else {
      const skill = skillPath[1]
      const previous = spawnSync('git', ['show', `${revision}:${path}`], { cwd: repo, encoding: 'utf8' })
      let current
      try { current = await readFile(join(repo, path), 'utf8') } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      }
      if (previous.status !== 0 || current === undefined) { keys.push(`${skill}/SKILL.md`); continue }
      const versions = [skillHeadings(previous.stdout, skill), skillHeadings(current, skill)]
      const diff = git('diff', '--unified=0', '--no-ext-diff', '--no-textconv', revision, '--', path)
      for (const hunk of diff.matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm)) {
        for (const [index, headings] of versions.entries()) {
          const count = Number(hunk[index * 2 + 2] ?? 1)
          const start = Number(hunk[index * 2 + 1]) + (count ? 0 : 1)
          keys.push(headings.findLast(heading => heading.line <= start)?.key ?? `${skill}/SKILL.md`)
          keys.push(...headings.filter(heading => heading.line > start && heading.line < start + count).map(heading => heading.key))
        }
      }
      if (!diff.includes('@@')) keys.push(`${skill}/SKILL.md`)
    }
  }
  const changedKeys = [...new Set(keys)].sort()
  const unmapped = [...new Set([
    ...paths.filter(path => !inPackage(path)),
    ...changedKeys.filter(key => ![...covers.values()].some(items => coversKey(items, key)))
  ])].sort()
  return { status: 'passed', base: revision, paths, keys: changedKeys, unmapped,
    scenarios: definitions.filter((item) => unmapped.length || changedKeys.some(key => coversKey(covers.get(item.id)!, key))).map(item => item.id) }
}
