import { posix } from 'node:path'
import { parse as parseToml } from 'smol-toml'
import { canonicalJSON, hashBytes } from './fingerprint.ts'
import { makeRules, splitShell, walkCommand } from './validation-command.ts'
import type { CommandSources } from './validation-command.ts'
import { completeVersion, satisfies } from './version-range.ts'
import { bootstrapFile, isBootstrap, lockChecksums, minimumMise, setupFile, usageFiles, usedTools, wrapperFile } from './mise-setup.ts'
import { CommandError } from './result.ts'
import type { Problem } from './result.ts'
import type { ToolSetup } from './mise-setup.ts'
import type { RangeSyntax } from './version-range.ts'

export type MiseFiles = ReadonlyMap<string, string | Uint8Array>

export type Severity = 'error' | 'notice'
export type Finding = { code: string; severity: Severity; path: string | null; pointer: string | null; message: string; fix: string }
type Source = { path: string; pointer: string; value: string }
type ToolStatus = 'matched' | 'missing' | 'drift' | 'incompatible' | 'conflict' | 'unsourced' | 'unreadable'
type TaskStatus = 'matched' | 'drift' | 'missing-native'
type ToolRecord = { name: string; pin: string | null; status: ToolStatus; exact: Source[]; constraints: Source[] }
type TaskRecord = { name: string; run: string | null; status: TaskStatus }

export type MiseAssessment = {
  schema_version: 1
  adoption?: 'declared'
  state: 'absent' | 'assessed'
  profile: 'portable' | 'extended' | null
  config_digest: string
  inputs: { path: string; sha256: string }[]
  tools: ToolRecord[]
  tasks: TaskRecord[]
  findings: Finding[]
  limitations: string[]
}

type Constraint = Source & { syntax: RangeSyntax | null }

const configFile = 'mise.toml'
const lockFile = 'mise.lock'
const reservedTasks = ['lint', 'test', 'validate']
const profileKeys = ['tools', 'tasks', 'min_version']
const taskKeys = ['run', 'description']
const lockCommand = `MISE_SAFE=1 ${bootstrapFile} lock`
const manifestFiles = ['.nvmrc', '.node-version', 'package.json', 'go.work', 'go.mod', '.go-version', '.python-version', 'pyproject.toml', '.tool-versions', 'Makefile']
const nodeFamily = ['node', 'npm', 'pnpm', 'yarn']
const aliases: Record<string, string> = { nodejs: 'node', golang: 'go' }
const kitPattern = /^\.agents\/skills\/verify-[^/]+\/kit\.json$/
const confDirectory = /^\.config\/mise\/conf\.d\/[^/]+\.toml$/
const limitations = [
  'Only the repository root is assessed, so nested mise files and package-level pins are not read.',
  'Parent directory, user, system and environment-selected mise configuration is not read and can change the tools mise selects.',
  'mise is never started, so installed tool versions and trust state are not observed.'
]

export const miseConfigPaths = [
  'mise.toml', '.mise.toml', 'mise.local.toml', '.mise.local.toml', '.mise/config.toml', 'mise/config.toml', '.config/mise.toml',
  '.config/mise/config.toml', '.config/mise/config.local.toml', '.miserc.toml', 'mise.lock'
]

export const miseInputNames = [...miseConfigPaths, ...manifestFiles]

export function isMiseCandidate(path: string, declared = false) {
  return (declared && (path === bootstrapFile || usageFiles.includes(path))) || miseInputNames.includes(path) || kitPattern.test(path) || /^\.?mise\.[^/.]+\.toml$/.test(path) || confDirectory.test(path)
}

export type Adoption = { tracked?: ReadonlySet<string> }

export function isMiseConfig(path: string) {
  return miseConfigPaths.includes(path) || /^\.?mise\.[^/.]+\.toml$/.test(path) || confDirectory.test(path)
}

function compare(left: string, right: string) {
  return left < right ? -1 : left > right ? 1 : 0
}

function text(value: string | Uint8Array) {
  return typeof value === 'string' ? value : new TextDecoder().decode(value)
}

function isTable(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function escapePointer(segment: string) {
  return segment.replaceAll('~', '~0').replaceAll('/', '~1')
}

type Wrapper = { valued: readonly string[]; positional?: number }

const wrappers: Record<string, Wrapper> = {
  sudo: { valued: ['-u', '-g', '-h', '-p', '-C', '-D', '-R', '-T', '-U', '-r', '-t'] },
  doas: { valued: ['-u', '-C'] },
  env: { valued: ['-u', '-C', '-S', '--unset', '--chdir', '--split-string'] },
  nice: { valued: ['-n', '--adjustment'] },
  ionice: { valued: ['-c', '-n', '-p', '-t', '--class', '--classdata'] },
  time: { valued: ['-f', '-o', '--format', '--output'] },
  timeout: { valued: ['-s', '-k', '--signal', '--kill-after'], positional: 1 },
  xargs: { valued: ['-n', '-I', '-P', '-L', '-d', '-E', '-s', '-a', '-l', '--max-args', '--max-procs', '--max-lines', '--delimiter', '--arg-file'] },
  flock: { valued: ['-w', '-E', '--timeout', '--conflict-exit-code'], positional: 1 },
  stdbuf: { valued: ['-i', '-o', '-e'] },
  exec: { valued: ['-a'] },
  command: { valued: [] },
  builtin: { valued: [] },
  nohup: { valued: [] },
  setsid: { valued: [] },
  chronic: { valued: [] }
}
const shells = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'ash'])
const leaders = new Set(['{', '!', 'if', 'then', 'else', 'elif', 'do', 'while', 'until'])
const programName = (word: string) => word.replace(/^.*\//, '').replace(/\.exe$/i, '')

type Search = { finds: (word: string, cwd: string) => boolean; scripts: boolean }

const assignment = /^[A-Za-z_][A-Za-z0-9_]*=/
const isMise = (word: string) => /\/mise\/(?:shims|installs)\/|\.local\/share\/mise\b/.test(word) || programName(word) === 'mise'
const miseProgram: Search = { finds: isMise, scripts: false }
const miseAnywhere: Search = { finds: isMise, scripts: true }
const setupScript: Search = { finds: (word, cwd) => isProjectFile(word, cwd, setupFile), scripts: true }

function isProjectFile(word: string, cwd: string, file: string) {
  const path = posix.isAbsolute(word) || word.startsWith('$') || word.startsWith('`') ? posix.normalize(word) : posix.join(cwd, word)
  return path === file || (/^(?:\/|\.\.\/|[$`])/.test(path) && path.endsWith(`/${file}`))
}

function shellReaches(words: readonly string[], search: Search, cwd: string): boolean {
  for (let index = 0; index < words.length; index++) {
    const item = words[index]
    if (/^-[A-Za-z]*c[A-Za-z]*$/.test(item)) return words[index + 1] !== undefined && reaches(words[index + 1], search, cwd)
    if (/^(?:[-+][A-Za-z]*[oO]|--rcfile|--init-file)$/.test(item)) index++
    else if (/^\d*<$/.test(item) || (/^[-+]./.test(item) && item !== '--')) continue
    else {
      const script = item === '--' || item === '-' ? words[index + 1] : item.replace(/^\d*<(?=[^<(])/, '')
      return script !== undefined && search.finds(script, cwd)
    }
  }
  return false
}

function invokes(words: readonly string[], search: Search, cwd = '.'): boolean {
  let index = 0
  while (index < words.length && (assignment.test(words[index]) || leaders.has(words[index]))) index++
  const word = words[index]
  if (!word) return false
  if (search.finds(word, cwd)) return true
  const program = programName(word)
  if (shells.has(program)) {
    if (search.scripts) return shellReaches(words.slice(index + 1), search, cwd)
    const flag = words.findIndex((item, at) => at > index && /^-[A-Za-z]*c[A-Za-z]*$/.test(item))
    return flag !== -1 && words[flag + 1] !== undefined && reaches(words[flag + 1], search, cwd)
  }
  if (program === 'eval') return reaches(words.slice(index + 1).join(' '), search, cwd)
  if (search.scripts && (word === '.' || word === 'source')) return words[index + 1] !== undefined && search.finds(words[index + 1], cwd)
  const wrapper = Object.hasOwn(wrappers, program) ? wrappers[program] : search.scripts && isProjectFile(word, cwd, wrapperFile) ? { valued: [] } : undefined
  if (!wrapper) return false
  let next = index + 1
  let positional = wrapper.positional ?? 0
  let directory = cwd
  while (next < words.length) {
    const item = words[next]
    if (item === '--') { next++; break }
    if (search.scripts && program === 'env') {
      const split = /^(?:-S|--split-string=)(.+)$/s.exec(item)?.[1]
      if (split !== undefined) return reaches([split, ...words.slice(next + 1)].join(' '), search, directory)
      if (item === '-S' || item === '--split-string') return reaches(words.slice(next + 1).join(' '), search, directory)
      const changed = item === '-C' || item === '--chdir' ? words[next + 1] : /^(?:-C|--chdir=)(.+)$/.exec(item)?.[1]
      if (changed !== undefined) directory = changeDirectory(directory, changed)
    }
    if (item.startsWith('-')) next += wrapper.valued.includes(item) ? 2 : 1
    else if (assignment.test(item)) next++
    else if (positional > 0) { positional--; next++ } else break
  }
  return invokes(words.slice(next), search, directory)
}

function changeDirectory(cwd: string, target: string) {
  return posix.isAbsolute(target) || /^[$`~]/.test(target) ? target : posix.join(cwd, target)
}

function tokenizeWords(segment: string): string[] {
  const words: string[] = []
  let current = ''
  let inWord = false
  let index = 0
  while (index < segment.length) {
    const char = segment[index]
    if (/\s/.test(char)) {
      if (inWord) {
        words.push(current)
        current = ''
        inWord = false
      }
      index++
      continue
    }
    inWord = true
    if (char === "'") {
      index++
      while (index < segment.length && segment[index] !== "'") {
        current += segment[index]
        index++
      }
      if (index < segment.length) index++
    } else if (char === '"') {
      index++
      while (index < segment.length && segment[index] !== '"') {
        if (segment[index] === '\\' && index + 1 < segment.length && '"\\$`'.includes(segment[index + 1])) {
          current += segment[index + 1]
          index += 2
        } else {
          current += segment[index]
          index++
        }
      }
      if (index < segment.length) index++
    } else if (char === '\\' && index + 1 < segment.length) {
      current += segment[index + 1]
      index += 2
    } else {
      current += char
      index++
    }
  }
  if (inWord) words.push(current)
  return words
}

function reaches(commandText: string, search: Search, cwd = '.'): boolean {
  const substitutions: string[] = []
  const segments = splitShell(commandText, [';', '&&', '||', '|', '&', '(', ')', '`', '\n'], body => substitutions.push(body))
  let directory = cwd
  return substitutions.some(body => reaches(body, search, cwd)) || segments.some(segment => {
    const words = tokenizeWords(segment)
    if (search.scripts && words[0] === 'cd' && words[1] !== undefined) directory = changeDirectory(directory, words[1])
    return invokes(words, search, directory)
  })
}

export function assessMise(files: MiseFiles, adoption?: Adoption): MiseAssessment {
  const declaredProject = adoption !== undefined
  const findings: Finding[] = []
  const add = (code: string, severity: Severity, path: string | null, pointer: string | null, message: string, fix: string) => {
    if (!findings.some(item => item.code === code && item.path === path && item.pointer === pointer && item.message === message)) {
      findings.push({ code, severity, path, pointer, message, fix })
    }
  }
  const present = (path: string) => files.has(path)
  const read = (path: string) => text(files.get(path)!)
  const configs = [...files.keys()].filter(isMiseConfig).sort()
  const has = present(configFile)
  const used = new Set<string>(configs)

  const finish = (state: 'absent' | 'assessed', profile: MiseAssessment['profile'], tools: ToolRecord[], tasks: TaskRecord[]): MiseAssessment => {
    const inputs = [...used].filter(present).sort().map(path => ({ path, sha256: hashBytes(files.get(path)!) }))
    const order = (left: Finding, right: Finding) => (left.severity === right.severity ? 0 : left.severity === 'error' ? -1 : 1) ||
      compare(left.path ?? '', right.path ?? '') || compare(left.pointer ?? '', right.pointer ?? '') || compare(left.code, right.code)
    return {
      schema_version: 1, ...(declaredProject ? { adoption: 'declared' as const } : {}), state, profile, config_digest: hashBytes(canonicalJSON(inputs)), inputs,
      tools: tools.sort((left, right) => compare(left.name, right.name)), tasks: tasks.sort((left, right) => compare(left.name, right.name)),
      findings: findings.sort(order), limitations: [...limitations]
    }
  }

  for (const path of configs) {
    if (path === configFile || path === lockFile) continue
    if (declaredProject && (adoption.tracked?.has(path) ?? true)) {
      add('additional-config', 'error', path, null, `${path} is committed and can change the tools or tasks mise selects.`, `Move its exact pins into ${configFile}, then run git rm --cached ${path}.`)
    } else add('additional-config', 'notice', path, null, `${path} can change the tools or tasks mise selects.`, `Review ${path} by hand. bstack does not assess it.`)
  }
  if (declaredProject) {
    used.add(bootstrapFile)
    const generate = `Run MISE_SAFE=1 mise generate install-script --version ${minimumMise} --write ${bootstrapFile}, then commit ${bootstrapFile}.`
    if (!present(bootstrapFile)) add('bootstrap-missing', 'error', bootstrapFile, null, `A declared project has no ${bootstrapFile}, so a fresh clone cannot install its tools.`, generate)
    else if (!isBootstrap(files.get(bootstrapFile)!)) add('bootstrap-invalid', 'error', bootstrapFile, null, `${bootstrapFile} is not the script that mise generate install-script writes.`, generate)
    if (!present(lockFile)) add('lock-missing', 'error', lockFile, null, `A declared project has no ${lockFile}, so its downloads are not pinned by checksum.`, `Run ${lockCommand}, then commit ${lockFile}.`)
    if (!has) {
      add('config-missing', 'error', configFile, null, `A declared project has no ${configFile}, so its tool versions are not declared.`, `Restore ${configFile} with an exact version for each tool the project uses, then commit it.`)
      return finish('assessed', null, [], [])
    }
  }
  if (!has) return finish('absent', null, [], [])

  const jsonCache = new Map<string, Record<string, any> | null>()
  const tomlCache = new Map<string, Record<string, any> | null>()
  const need = (path: string) => { used.add(path) }
  const json = (path: string) => {
    need(path)
    if (!present(path)) return null
    if (jsonCache.has(path)) return jsonCache.get(path)!
    let value: Record<string, any> | null = null
    try {
      const parsed = JSON.parse(read(path))
      if (!isTable(parsed)) throw new Error('Not an object.')
      value = parsed
    } catch (error) {
      add('config-unreadable', 'error', path, null, `${path} cannot be parsed: ${(error as Error).message}`, `Restore a valid ${path} so its declarations can be checked.`)
    }
    jsonCache.set(path, value)
    return value
  }
  const toml = (path: string) => {
    need(path)
    if (!present(path)) return null
    if (tomlCache.has(path)) return tomlCache.get(path)!
    let value: Record<string, any> | null = null
    try { value = parseToml(read(path)) } catch (error) {
      add('config-unreadable', 'error', path, null, `${path} cannot be parsed: ${(error as Error).message}`, `Restore a valid ${path}.`)
    }
    tomlCache.set(path, value)
    return value
  }

  let config: Record<string, any> | null = null
  try { config = parseToml(read(configFile)) } catch (error) {
    add('config-unreadable', 'error', configFile, null, `${configFile} cannot be parsed: ${(error as Error).message}`, `Restore a valid ${configFile}.`)
  }
  if (present(lockFile)) used.add(lockFile)
  if (!config) return finish('assessed', 'extended', [], [])

  let outside = false
  const note = (pointer: string, message: string) => {
    outside = true
    if (declaredProject) add('outside-profile', 'error', configFile, pointer, message, pointer.startsWith('/tools/') ? `Write ${pointer.slice('/tools/'.length)} as one plain "X.Y.Z" string in [tools].` : `Remove ${pointer} from ${configFile} and keep only exact versions and tasks with a plain run string.`)
    else add('outside-profile', 'notice', configFile, pointer, message, `Keep ${configFile} within the portable profile or review ${pointer} by hand.`)
  }
  for (const key of Object.keys(config)) {
    if (!profileKeys.includes(key)) note(`/${escapePointer(key)}`, `${configFile} uses [${key}], which is outside the portable profile.`)
  }
  if (Object.hasOwn(config, 'min_version') && typeof config.min_version !== 'string' && !isTable(config.min_version)) note('/min_version', 'min_version has an unsupported shape.')

  const tools: ToolRecord[] = []
  const toolsTable = config.tools
  const pinned = new Map<string, string>()
  if (Object.hasOwn(config, 'tools') && !isTable(toolsTable)) note('/tools', '[tools] must be a table of plain version strings.')
  const exactDeclarations = new Map<string, Source[]>()
  const constraintDeclarations = new Map<string, Constraint[]>()
  const unreadableFamilies = new Set<string>()

  const record = (list: Source[], constraints: Constraint[], path: string, pointer: string, raw: unknown) => {
    if (typeof raw !== 'string') return
    const value = raw.trim()
    if (completeVersion.test(value)) list.push({ path, pointer, value })
    else if (/^\d+(\.\d+)?$/.test(value)) constraints.push({ path, pointer, value, syntax: 'prefix' })
    else if (value) constraints.push({ path, pointer, value, syntax: 'semver' })
  }

  const collect = (tool: string) => {
    const exact: Source[] = []
    const constraints: Constraint[] = []
    const lineOf = (path: string, pattern: RegExp) => {
      const lines = read(path).split(/\r?\n/)
      const index = lines.findIndex(line => pattern.test(line))
      return index === -1 ? null : { number: index + 1, match: pattern.exec(lines[index])! }
    }
    const toolVersions = () => {
      if (!present('.tool-versions')) return
      need('.tool-versions')
      read('.tool-versions').split(/\r?\n/).forEach((line, index) => {
        const [name, version] = line.replace(/#.*/, '').trim().split(/\s+/)
        if (!name || !version || (aliases[name] ?? name) !== tool) return
        const bare = version.replace(/^v/, '')
        const pointer = `line ${index + 1}`
        if (completeVersion.test(bare)) exact.push({ path: '.tool-versions', pointer, value: bare })
        else if (/^\d+(\.\d+)?$/.test(bare)) constraints.push({ path: '.tool-versions', pointer, value: bare, syntax: 'prefix' })
        else constraints.push({ path: '.tool-versions', pointer, value: version, syntax: null })
      })
    }
    const idiomatic = (path: string, strip?: RegExp) => {
      if (!present(path)) return
      need(path)
      const lines = read(path).split(/\r?\n/)
      const index = lines.findIndex(line => line.trim() && !line.trim().startsWith('#'))
      if (index === -1) return
      const raw = strip ? lines[index].trim().replace(strip, '') : lines[index].trim()
      const pointer = `line ${index + 1}`
      if (completeVersion.test(raw)) exact.push({ path, pointer, value: raw })
      else if (/^\d+(\.\d+)?$/.test(raw)) constraints.push({ path, pointer, value: raw, syntax: 'prefix' })
      else constraints.push({ path, pointer, value: lines[index].trim(), syntax: null })
    }
    const devEngine = (manifest: Record<string, any>, section: 'runtime' | 'packageManager', name: string) => {
      const value = manifest.devEngines?.[section]
      const entries: [string, unknown][] = Array.isArray(value) ? value.map((item, index) => [`/devEngines/${section}/${index}`, item]) : isTable(value) ? [[`/devEngines/${section}`, value]] : []
      for (const [pointer, item] of entries) {
        if (isTable(item) && item.name === name) record(exact, constraints, 'package.json', `${pointer}/version`, item.version)
      }
    }
    if (tool === 'node') {
      idiomatic('.nvmrc', /^v/)
      idiomatic('.node-version', /^v/)
      const manifest = json('package.json')
      if (manifest) {
        devEngine(manifest, 'runtime', 'node')
        if (typeof manifest.engines?.node === 'string') constraints.push({ path: 'package.json', pointer: '/engines/node', value: manifest.engines.node, syntax: 'semver' })
      } else if (present('package.json')) unreadableFamilies.add(tool)
    } else if (['npm', 'pnpm', 'yarn'].includes(tool)) {
      const manifest = json('package.json')
      if (manifest) {
        const declared = typeof manifest.packageManager === 'string' ? /^([^@]+)@([^+]+)(?:\+.*)?$/.exec(manifest.packageManager) : null
        if (declared?.[1] === tool) record(exact, constraints, 'package.json', '/packageManager', declared[2])
        devEngine(manifest, 'packageManager', tool)
        if (typeof manifest.engines?.[tool] === 'string') constraints.push({ path: 'package.json', pointer: `/engines/${tool}`, value: manifest.engines[tool], syntax: 'semver' })
      } else if (present('package.json')) unreadableFamilies.add(tool)
    } else if (tool === 'go') {
      const module = present('go.work') ? 'go.work' : present('go.mod') ? 'go.mod' : null
      if (module) {
        need(module)
        const toolchain = lineOf(module, /^\s*toolchain\s+go(\d+\.\d+\.\d+)\s*(?:\/\/.*)?$/)
        const directive = lineOf(module, /^\s*go\s+(\d+\.\d+(?:\.\d+)?)\s*(?:\/\/.*)?$/)
        if (toolchain) exact.push({ path: module, pointer: `line ${toolchain.number}`, value: toolchain.match[1] })
        if (directive) {
          const pointer = `line ${directive.number}`
          if (completeVersion.test(directive.match[1]) && !toolchain) exact.push({ path: module, pointer, value: directive.match[1] })
          constraints.push({ path: module, pointer, value: directive.match[1], syntax: 'minimum' })
        }
      }
      idiomatic('.go-version', /^go/)
    } else if (tool === 'python') {
      idiomatic('.python-version')
      const manifest = toml('pyproject.toml')
      if (manifest && typeof manifest.project?.['requires-python'] === 'string') constraints.push({ path: 'pyproject.toml', pointer: '/project/requires-python', value: manifest.project['requires-python'], syntax: 'pep440' })
      else if (present('pyproject.toml') && !manifest) unreadableFamilies.add(tool)
    } else if (tool === 'uv') {
      const manifest = toml('pyproject.toml')
      if (manifest && typeof manifest.tool?.uv?.['required-version'] === 'string') constraints.push({ path: 'pyproject.toml', pointer: '/tool/uv/required-version', value: manifest.tool.uv['required-version'], syntax: 'pep440' })
      else if (present('pyproject.toml') && !manifest) unreadableFamilies.add(tool)
    }
    if (['node', 'npm', 'pnpm', 'yarn', 'go', 'python', 'uv'].includes(tool)) toolVersions()
    exactDeclarations.set(tool, exact)
    constraintDeclarations.set(tool, constraints)
  }

  const priority: ToolStatus[] = ['unreadable', 'conflict', 'drift', 'incompatible', 'missing', 'unsourced', 'matched']
  const known = new Set(['node', 'npm', 'pnpm', 'yarn', 'go', 'python', 'uv'])
  if (isTable(toolsTable)) {
    for (const [name, raw] of Object.entries(toolsTable)) {
      const pointer = `/tools/${escapePointer(name)}`
      const canonical = aliases[name] ?? name
      let status: ToolStatus = 'matched'
      const raise = (next: ToolStatus) => { if (priority.indexOf(next) < priority.indexOf(status)) status = next }
      let pin: string | null = null
      if (typeof raw !== 'string' || /^(?:path|ref|rev|branch|tag|prefix):/.test(raw)) {
        note(pointer, `${name} uses a version form outside the portable profile.`)
        tools.push({ name, pin: null, status: 'unreadable', exact: [], constraints: [] })
        continue
      }
      pin = raw
      if (!completeVersion.test(raw)) {
        add('pin-inexact', 'error', configFile, pointer, `${name} is pinned to "${raw}", which is not a complete X.Y.Z version.`, `Pin ${name} to an exact version such as the one its native manifest declares.`)
        raise('unreadable')
      }
      pinned.set(canonical, raw)
      if (known.has(canonical)) collect(canonical)
      const exact = exactDeclarations.get(canonical) ?? []
      const constraints = constraintDeclarations.get(canonical) ?? []
      if (unreadableFamilies.has(canonical)) raise('unreadable')
      const values = [...new Set(exact.map(item => item.value))]
      if (values.length > 1) {
        add('manifest-conflict', 'error', exact[0].path, exact[0].pointer, `Native sources name different ${canonical} versions: ${exact.map(item => `${item.path} ${item.pointer} is ${item.value}`).join('; ')}.`, 'Make every native declaration agree. bstack never picks one.')
        raise('conflict')
      } else if (values.length === 1 && completeVersion.test(raw) && values[0] !== raw) {
        add('pin-drift', 'error', configFile, pointer, `${name} is pinned to ${raw} but ${exact[0].path} ${exact[0].pointer} declares ${values[0]}.`, `Set ${name} to ${values[0]} or update the native declaration.`)
        raise('drift')
      }
      if (completeVersion.test(raw)) {
        for (const constraint of constraints) {
          const result = constraint.syntax ? satisfies(raw, constraint.value, constraint.syntax) : 'unsupported'
          if (result === 'unsatisfied') {
            add('pin-incompatible', 'error', configFile, pointer, `${name} is pinned to ${raw}, which fails ${constraint.path} ${constraint.pointer} (${constraint.value}).`, `Pin a version that satisfies ${constraint.value} or change the constraint.`)
            raise('incompatible')
          } else if (result === 'unsupported') {
            add('constraint-unreadable', 'notice', constraint.path, constraint.pointer, `The range "${constraint.value}" uses syntax bstack cannot evaluate, so compatibility is unverified.`, 'Use a simpler range or review compatibility by hand.')
          }
        }
      }
      if (!completeVersion.test(raw)) {
        tools.push({ name, pin, status, exact: [], constraints: [] })
        continue
      }
      if (unreadableFamilies.has(canonical)) {
        tools.push({ name, pin, status, exact: [], constraints: [] })
        continue
      }
      if (!exact.length && !constraints.length) {
        add('unsourced-pin', 'notice', configFile, pointer, `${name} has no recognised native declaration, so bstack cannot check it for drift.`, `Declare ${name} in a native manifest or review the pin by hand.`)
        raise('unsourced')
      } else if (!exact.length) {
        add('declaration-missing', 'notice', configFile, pointer, `${name} is pinned but no native source declares an exact version.`, `Declare ${raw} in the native manifest so drift can be checked.`)
        raise('missing')
      }
      tools.push({ name, pin, status, exact: exact.map(({ path, pointer: at, value }) => ({ path, pointer: at, value })),
        constraints: constraints.map(({ path, pointer: at, value }) => ({ path, pointer: at, value })) })
    }
  }

  if (declaredProject) {
    const named = new Set(Object.keys(isTable(toolsTable) ? toolsTable : {}).map(name => aliases[name] ?? name))
    for (const [tool, path] of usedTools(files, json('package.json'), toml('pyproject.toml'), name => aliases[name] ?? name)) {
      need(path)
      if (!named.has(tool)) add('tool-undeclared', 'error', configFile, `/tools/${escapePointer(tool)}`, `${path} uses ${tool}, but [tools] in ${configFile} does not pin it.`, `Add ${tool} = "X.Y.Z" with the exact version to [tools], then run ${lockCommand}.`)
    }
  }

  if (present(lockFile)) {
    let lock: Record<string, any> | null = null
    try { lock = parseToml(read(lockFile)) } catch (error) {
      add('config-unreadable', 'error', lockFile, null, `${lockFile} cannot be parsed: ${(error as Error).message}`, `Restore a valid ${lockFile}.`)
    }
    if (lock) {
      const entries = isTable(lock.tools) ? lock.tools : {}
      const entriesOf = (name: string): any[] => Array.isArray(entries[name]) ? entries[name] : isTable(entries[name]) ? [entries[name]] : []
      const versionsOf = (name: string) => entriesOf(name).map(item => item?.version)
      const relock = declaredProject ? `Run ${lockCommand}, then commit ${lockFile}.` : 'Regenerate mise.lock with mise lock, outside bstack, after updating the pin.'
      const locks = (item: any, pin: string) => item?.version === pin || (declaredProject && String(item?.version).startsWith(`${pin}+`) && Array.isArray(item.specifiers) && item.specifiers.includes(pin))
      const pins = new Map(tools.filter(tool => tool.pin && completeVersion.test(tool.pin)).map(tool => [tool.name, tool.pin!]))
      const named = new Set(tools.map(tool => tool.name))
      for (const [name, pin] of pins) {
        const versions = versionsOf(name)
        if (!versions.length || entriesOf(name).some(item => !locks(item, pin))) {
          add('lock-drift', 'error', lockFile, `/tools/${escapePointer(name)}`, `${lockFile} records ${versions.length ? [...new Set(versions)].join(', ') : 'no version'} for ${name} but ${configFile} pins ${pin}.`, relock)
        } else if (declaredProject) {
          for (const { status, missing } of entriesOf(name).map(lockChecksums)) {
            const where = `/tools/${escapePointer(name)}`
            if (status === 'missing') add('lock-checksum-missing', 'error', lockFile, where, `${lockFile} has no checksum for ${name} ${pin}${missing.length ? ` on ${missing.join(', ')}` : ''}.`, relock)
            else if (status === 'unavailable') add('lock-checksum-unavailable', 'notice', lockFile, where, `mise does not record a checksum for ${name} ${pin} from this backend.`, 'No action is needed. Prefer a backend with checksums when mise offers one.')
          }
        }
      }
      for (const name of Object.keys(entries)) {
        if (!named.has(name)) add('lock-drift', 'error', lockFile, `/tools/${escapePointer(name)}`, `${lockFile} records ${name}, which ${configFile} does not pin.`, declaredProject ? relock : 'Regenerate mise.lock with mise lock, outside bstack, or restore the pin.')
      }
    }
  }

  const kits = [...files.keys()].filter(path => kitPattern.test(path)).sort()
  const declared: { path: string; pointer: string; value: string; mode: 'full' | 'selective' }[] = []
  for (const path of kits) {
    need(path)
    try {
      const kit = JSON.parse(read(path))
      for (const mode of ['full', 'selective'] as const) if (typeof kit?.validation?.[mode] === 'string') declared.push({ path, pointer: `/validation/${mode}`, value: kit.validation[mode], mode })
    } catch {
      add('config-unreadable', 'error', path, null, `${path} cannot be parsed.`, `Restore a valid ${path}.`)
    }
  }
  const manifest = present('package.json') ? json('package.json') : null
  if (!declared.length) {
    for (const mode of ['full', 'selective'] as const) {
      if (typeof manifest?.validation?.[mode] === 'string') declared.push({ path: 'package.json', pointer: `/validation/${mode}`, value: manifest.validation[mode], mode })
    }
  }
  const sources: CommandSources = { scripts: isTable(manifest?.scripts) ? manifest!.scripts : undefined }
  if (present('Makefile')) {
    need('Makefile')
    sources.rules = makeRules(read('Makefile'))
  }
  const walk = (entry: string) => [...walkCommand(entry, sources, { managers: ['npm', 'pnpm', 'yarn'], allRecipes: true })]
  for (const item of declared) {
    for (const step of walk(item.value)) {
      if (step.type === 'command' && reaches(step.command, declaredProject ? miseAnywhere : miseProgram)) {
        add('native-requires-mise', 'error', item.path, item.pointer, `The declared ${item.mode} validation command reaches mise through "${step.command.trim()}".`, 'Replace it with the native command so validation runs without mise.')
        break
      }
    }
  }

  const tasks: TaskRecord[] = []
  const taskTable = config.tasks
  if (Object.hasOwn(config, 'tasks') && !isTable(taskTable)) note('/tasks', '[tasks] must be a table of task tables.')
  const declaredFull = declared.find(item => item.mode === 'full')?.value
  const runOf = (name: string) => isTable(taskTable) && isTable(taskTable[name]) ? taskTable[name].run : undefined
  const operations = /^(.+) capabilities$/.exec(String(runOf('capabilities') ?? ''))?.[1]
  const verificationV2 = declaredProject && operations !== undefined && runOf('validate') === `${operations} full`
  if (isTable(taskTable)) {
    for (const [name, raw] of Object.entries(taskTable)) {
      const pointer = `/tasks/${escapePointer(name)}`
      if (!declaredProject && !reservedTasks.includes(name)) {
        note(pointer, `Task ${name} is outside the portable profile, which reserves lint, test and validate.`)
        continue
      }
      if (!isTable(raw) || typeof raw.run !== 'string') {
        note(pointer, `Task ${name} must be a table with one run string.`)
        continue
      }
      for (const key of taskKeys) if (typeof raw[key] === 'string' && /\{[{%#]/.test(raw[key])) note(`${pointer}/${key}`, `Task ${name} uses template syntax in ${key}, which mise expands and the portable profile excludes.`)
      for (const key of Object.keys(raw)) if (!taskKeys.includes(key)) note(`${pointer}/${escapePointer(key)}`, `Task ${name} uses ${key}, which is outside the portable profile.`)
      let status: TaskStatus = 'matched'
      let missing = !raw.run.trim()
      if (!missing) {
        for (const step of walk(raw.run)) {
          if (step.type === 'unresolved') missing = true
          else if (step.type === 'command' && reaches(step.command, declaredProject ? miseAnywhere : miseProgram)) {
            add('native-requires-mise', 'error', configFile, `${pointer}/run`, `Task ${name} reaches mise through "${step.command.trim()}".`, 'Wrap an existing native command instead.')
          }
        }
      }
      if (missing) {
        add('task-native-missing', 'error', configFile, `${pointer}/run`, `Task ${name} has no existing native entry point for "${raw.run}".`, 'Point the task at an existing script, target or command, or remove it.')
        status = 'missing-native'
      } else if (name === 'validate' && declaredFull !== undefined && raw.run !== declaredFull && !verificationV2) {
        add('task-drift', 'error', configFile, `${pointer}/run`, `Task validate runs "${raw.run}" but the declared full validation command is "${declaredFull}".`, `Set the validate task to exactly "${declaredFull}".`)
        status = 'drift'
      }
      tasks.push({ name, run: raw.run, status })
    }
  }

  return finish('assessed', outside ? 'extended' : 'portable', tools, tasks)
}

export type MisePlan = {
  schemaVersion: 1
  tools: { name: string; version?: string }[]
  tasks: { name: 'lint' | 'test' | 'validate'; run: string; description?: string }[]
  setup?: ToolSetup
}

const scaffoldBlockingNotices = ['outside-profile', 'additional-config', 'constraint-unreadable']

export function findingProblem({ code, path, pointer, message, fix }: Finding): Problem {
  return { code, message: pointer ? `${message} (${pointer})` : message, fix, ...(path ? { path } : {}) }
}

function renderMise(tools: { name: string; version: string }[], tasks: MisePlan['tasks']) {
  const key = (name: string) => /^[A-Za-z0-9_-]+$/.test(name) ? name : JSON.stringify(name)
  const pins = tools.toSorted((left, right) => compare(left.name, right.name)).map(tool => `${key(tool.name)} = ${JSON.stringify(tool.version)}`)
  const sections = tasks.toSorted((left, right) => compare(left.name, right.name)).map(task => [`[tasks.${task.name}]`,
    ...(task.description === undefined ? [] : [`description = ${JSON.stringify(task.description)}`]), `run = ${JSON.stringify(task.run)}`])
  return `${[...(pins.length ? [['[tools]', ...pins]] : []), ...sections].map(lines => lines.join('\n')).join('\n\n')}\n`
}

function declaredPins(files: MiseFiles, tools: MisePlan['tools']) {
  const pending = tools.filter(tool => tool.version === undefined)
  const probe = assessMise(new Map([...files, [configFile, renderMise(pending.map(({ name }) => ({ name, version: '0.0.0' })), [])]]))
  const unreadable = probe.findings.filter(finding => ['config-unreadable', 'manifest-conflict'].includes(finding.code))
  if (unreadable.length) throw new CommandError('failed', unreadable.map(findingProblem))
  const undeclared = probe.tools.filter(tool => !tool.exact.length)
  if (undeclared.length) {
    throw new CommandError('failed', undeclared.map(({ name, constraints }) => ({ code: 'version-required', path: `$/tools/${name}`,
      message: constraints.length ? `${name} has only constraints: ${constraints.map(item => `${item.path} ${item.value}`).join('; ')}.` : `${name} has no exact native declaration.`,
      fix: `Ask the owner for an exact ${name} version and add it to the plan.` })))
  }
  return new Map(probe.tools.map(tool => [tool.name, tool.exact[0].value]))
}

export function scaffoldMise(files: MiseFiles, plan: MisePlan) {
  if (!plan.tools.length && !plan.tasks.length) {
    throw new CommandError('failed', [{ code: 'empty-plan', message: 'The mise plan names no tool and no task.', fix: 'Name at least one tool or native task command.' }])
  }
  for (const names of [plan.tools.map(tool => aliases[tool.name] ?? tool.name), plan.tasks.map(task => task.name)]) {
    const repeated = names.find((name, index) => names.indexOf(name) !== index)
    if (repeated) throw new CommandError('failed', [{ code: 'duplicate-entry', message: `The mise plan names ${repeated} more than once.`, fix: 'Keep one entry per tool and per task.' }])
  }
  const exists = (path: string): never => {
    throw new CommandError('blocked', [{ code: 'mise-config-exists', path, message: `${path} already exists and scaffolding is create-only.`, fix: 'Run mise check for findings and edit the existing configuration by hand.' }])
  }
  const other = [...files.keys()].filter(path => isMiseConfig(path) && path !== configFile && path !== lockFile).sort()[0]
  if (other) exists(other)
  const pins = declaredPins(files, plan.tools)
  const content = renderMise(plan.tools.map(({ name, version }) => ({ name, version: version ?? pins.get(name)! })), plan.tasks)
  const current = files.get(configFile)
  if (current !== undefined && hashBytes(current) !== hashBytes(content)) exists(configFile)
  const assessment = assessMise(new Map([...files, [configFile, content]]))
  const blocking = assessment.findings.filter(finding => finding.severity === 'error' || scaffoldBlockingNotices.includes(finding.code))
  if (blocking.length) throw new CommandError('failed', blocking.map(findingProblem))
  return { content, assessment, unchanged: current !== undefined }
}

type NativeCommand = { executable: string; args: readonly string[]; cwd: string }

function* nativeSteps({ executable, args, cwd }: NativeCommand, files: MiseFiles) {
  const words = [executable, ...args]
  const flag = shells.has(programName(executable)) ? args.findIndex(item => /^-[A-Za-z]*c[A-Za-z]*$/.test(item)) : -1
  const entry = flag === -1 ? words.map(word => /^[\w@%+=:,./-]+$/.test(word) ? word : JSON.stringify(word)).join(' ') : args[flag + 1] ?? ''
  let scripts: Record<string, unknown> | undefined
  try { scripts = JSON.parse(text(files.get(posix.join(cwd, 'package.json')) ?? '{}')).scripts } catch { scripts = undefined }
  const makefile = files.get(posix.join(cwd, 'Makefile'))
  const sources: CommandSources = { scripts, rules: makefile === undefined ? undefined : makeRules(text(makefile)) }
  for (const step of walkCommand(entry, sources, { managers: ['npm', 'pnpm', 'yarn'], allRecipes: true })) if (step.type === 'command') yield { ...step, entry }
}

function nativeCommandReaches(command: NativeCommand, files: MiseFiles, search: Search) {
  if (invokes([command.executable, ...command.args], search, command.cwd)) return true
  return [...nativeSteps(command, files)].some(step => step.command !== step.entry && reaches(step.command, search, command.cwd))
}

export function nativeCommandReachesMise(command: NativeCommand, files: MiseFiles) {
  return nativeCommandReaches(command, files, miseProgram)
}

export function installerProblem(command: NativeCommand, files: MiseFiles, path: string): Problem | null {
  const reason = nativeCommandReaches(command, files, miseAnywhere) ? 'calls mise' : nativeCommandReaches(command, files, setupScript) ? `runs ${setupFile}, which installs tools through mise` : null
  return reason === null ? null : { code: 'native-requires-mise', path, message: `The command ${reason}.`, fix: 'Declare the native command, such as the locked library install or the project check.' }
}
