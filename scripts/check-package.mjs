import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { readdir, readFile, stat } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isBuiltin } from 'node:module'
import { createHash, randomUUID } from 'node:crypto'
import { lexer, marked } from 'marked'
import { parse as parseYaml } from 'yaml'
import { emitResult } from '../runtime/scripts/lib/result.ts'

const skillsRoot = fileURLToPath(new URL('../skills/', import.meta.url))
const languageToolReferences = [
  { skill: 'verification', file: 'references/slop-baseline.md' },
  { skill: 'foundation', file: 'references/foundation.md' }
]
const unauthoredDirectories = new Set(['node_modules', '.git', '.cache', 'scratch'])
const lintFiles = /^(?:\.eslintrc(?:\.(?:json|ya?ml|[cm]?js))?|eslint\.config\.[cm]?js|\.prettierrc(?:\.(?:json|ya?ml|[cm]?js))?|prettier\.config\.[cm]?js|\.?ruff\.toml|\.pylintrc|mypy\.ini|\.flake8|biome\.jsonc?)$/i
const lintTools = /\b(?:eslint|prettier|ruff|pylint|mypy|flake8|biome)\b|\beslint-config-[\w-]+\b/gi
const implementationRouting = /\b(?:follow|use|run|load|invoke|start|select)\s+(?:(?:the|a|an|bstack(?:['’]s)?)\s+)*(?:(?:general|development|implementation|tdd)\s+)+(?:playbook|workflow|dispatcher)\b/i
const descriptionNonCapabilityOpeners = /^(?:use|when|this|a|an|the)\b/i
const descriptionMaxLength = 1024

const scriptAstCache = new Map()
let acornParse = null

async function analyzeScript(isCjs, text) {
  const hash = createHash('sha256').update(text).digest('hex')
  const key = `${isCjs ? 'c' : 'm'}:${hash}`
  const cached = scriptAstCache.get(key)
  if (cached) return cached
  const seedRoot = process.env.BSTACK_SEED_DIR
  const cacheFile = seedRoot ? join(seedRoot, 'ast-cache', `${isCjs ? 'c' : 'm'}-${hash}.json`) : null
  if (cacheFile) {
    try {
      const parsed = JSON.parse(readFileSync(cacheFile, 'utf8'))
      scriptAstCache.set(key, parsed)
      return parsed
    } catch {}
  }
  if (!acornParse) acornParse = (await import('acorn')).parse
  let program
  try {
    program = acornParse(text, { ecmaVersion: 'latest', sourceType: isCjs ? 'script' : 'module', allowReturnOutsideFunction: isCjs, locations: true })
  } catch (error) {
    const entry = { syntaxError: error.message, imports: [] }
    scriptAstCache.set(key, entry)
    return entry
  }
  const imports = []
  function visit(node) {
    if (!node || typeof node !== 'object') return
    const type = node.type
    let source
    if (type === 'ImportDeclaration' || type === 'ExportNamedDeclaration' || type === 'ExportAllDeclaration' || type === 'ImportExpression') source = node.source
    else if (type === 'CallExpression' && node.callee.type === 'Identifier' && node.callee.name === 'require') source = node.arguments[0] ?? { type: 'Missing' }
    if (source) {
      const specifier = source.type === 'Literal' && typeof source.value === 'string' ? source.value : null
      if (specifier !== null && !/^(?:\.\.?\/)/.test(specifier) && !isBuiltin(specifier)) {
        const packageName = specifier.startsWith('@') ? specifier.split('/').slice(0, 2).join('/') : specifier.split('/')[0]
        imports.push({ line: node.loc.start.line, specifier, packageName })
      }
    }
    for (const key in node) {
      if (key === 'loc' || key === 'start' || key === 'end' || key === 'type' || key === 'raw' || key === 'value' || key === 'name') continue
      const value = node[key]
      if (!value || typeof value !== 'object') continue
      if (Array.isArray(value)) {
        for (let i = 0; i < value.length; i++) visit(value[i])
      } else if (value.type) visit(value)
    }
  }
  visit(program)
  const entry = { syntaxError: null, imports }
  scriptAstCache.set(key, entry)
  if (cacheFile) {
    try {
      mkdirSync(dirname(cacheFile), { recursive: true })
      const tempFile = `${cacheFile}.${process.pid}.${randomUUID()}.tmp`
      writeFileSync(tempFile, JSON.stringify(entry))
      renameSync(tempFile, cacheFile)
    } catch {}
  }
  return entry
}

async function scriptProblems(file, text, dependencies, add) {
  const analyzed = await analyzeScript(file.endsWith('.cjs'), text)
  if (analyzed.syntaxError !== null) {
    add('script-syntax', file, analyzed.syntaxError, 'Use valid JavaScript supported by the package checker.')
    return
  }
  for (const item of analyzed.imports) {
    if (!dependencies.has(item.packageName)) {
      add('script-import', file, `Unapproved import at line ${item.line}: ${item.specifier}`, 'Use a Node built-in, a local literal path or a declared runtime dependency.')
    }
  }
}

function lines(text) {
  return text.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n').length
}

function paths(text, markdown) {
  const found = new Set()
  for (const match of markdown ? text.matchAll(/!?\[[^\]\n]*\]\(\s*(<[^>\n]+>|[^\s)]+)|^\s*\[[^\]\n]+\]:\s*(<[^>\n]+>|\S+)/gm) : []) {
    found.add((match[1] ?? match[2]).replace(/^<|>$/g, ''))
  }
  for (const match of text.matchAll(/([`"'])([^`"'\r\n]+)\1/g)) {
    if (/^(?:\.\.?\/|references\/|scripts\/|schemas\/|assets\/|agents\/)/.test(match[2])) found.add(match[2])
  }
  return [...found].filter(path => {
    let destination = path
    try { destination = decodeURIComponent(path.split(/[?#]/)[0]) } catch {}
    return !/^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(destination.replace(/(\.[^/:?#]+):\d+(?::\d+)?$/, '$1'))
  })
}

export async function checkPackage(skill, { sourcePreflight = false } = {}) {
  const problems = []
  const files = new Map()
  const add = (code, path, message, fix) => problems.push({ code, path, message: `${path}: ${message}`, fix })
  async function walk(directory) {
    let entries
    try { entries = await readdir(directory, { withFileTypes: true }) } catch (error) {
      add('package-unreadable', relative(skill, directory) || '.', error.message, 'Supply a readable skill folder.')
      return
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (unauthoredDirectories.has(entry.name)) continue
      const path = join(directory, entry.name)
      if (entry.isDirectory()) await walk(path)
      else {
        try {
          if (!(await stat(path)).isFile()) continue
          const bytes = await readFile(path)
          files.set(relative(skill, path).split(sep).join('/'), bytes.includes(0) ? null : bytes.toString('utf8'))
        } catch (error) {
          add('package-unreadable', relative(skill, path), error.message, 'Restore the readable authored file.')
        }
      }
    }
  }
  await walk(skill)
  const document = files.get('SKILL.md') ?? ''
  const frontmatter = document.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)
  const body = frontmatter ? document.slice(frontmatter[0].length) : document
  const skillName = frontmatter?.[1].match(/^name:\s*(\S+)\s*$/m)?.[1]
  const vendorPrefix = 'scripts/statechart/'
  if (skillName === 'formal-verification') {
    const sources = JSON.parse(await readFile(new URL('../upstream/sources.json', import.meta.url), 'utf8'))
    const source = sources.find(item => item.name === 'pstack-statechart')
    const prefix = 'pstack/skills/statechart/scripts/'
    const expected = new Map(source.files.filter(file => file.startsWith(prefix)).map(file => [vendorPrefix + file.slice(prefix.length), source.sha256[file]]))
    expected.set(`${vendorPrefix}LICENSE`, source.sha256['pstack/LICENSE'])
    for (const [file, hash] of expected) {
      const bytes = await readFile(join(skill, file)).catch(error => error.code === 'ENOENT' ? null : Promise.reject(error))
      if (bytes === null || createHash('sha256').update(bytes).digest('hex') !== hash) add('vendor-bytes', file, 'Vendored compiler differs from its pin.', 'Run node scripts/generate-skills.ts to restore the unchanged copy.')
    }
    for (const file of files.keys()) {
      if (!file.startsWith(vendorPrefix)) continue
      if (!expected.has(file)) add('vendor-extra', file, 'Unlisted file in vendored compiler.', 'Remove the unlisted file or review an upstream re-sync.')
      files.delete(file)
    }
  }
  const dependencies = new Set()
  if (files.has('package.json')) {
    try {
      const manifest = JSON.parse(files.get('package.json'))
      if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) throw new Error('Expected a package manifest object.')
      for (const field of ['dependencies', 'optionalDependencies']) {
        if (manifest[field] !== undefined && (!manifest[field] || typeof manifest[field] !== 'object' || Array.isArray(manifest[field]) || Object.values(manifest[field]).some(value => typeof value !== 'string' || !value))) throw new Error(`Invalid ${field}.`)
        Object.keys(manifest[field] ?? {}).forEach(name => dependencies.add(name))
      }
    } catch (error) {
      add('package-manifest', 'package.json', error.message, 'Supply a valid JSON manifest with runtime dependency maps.')
    }
  }
  const tokens = lexer(body)
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index]
    if (token.type !== 'heading' || token.depth !== 3 || !/^Step(?:\s|$)/.test(token.text) || !/^ {0,3}###\s/.test(token.raw)) continue
    const section = []
    for (let next = index + 1; next < tokens.length && tokens[next].type !== 'heading'; next++) section.push(tokens[next])
    if (!section.some(part => part.type === 'paragraph' && /^Done when:/m.test(part.raw))) {
      add('step-done', 'SKILL.md', `${token.text} has no Done when: line before the next heading.`, 'Add a paragraph line starting Done when: within this step.')
    }
  }
  let proved = false
  for (const token of tokens) {
    if (token.type === 'heading' && token.depth <= 2) proved = false
    if (token.type === 'code') continue
    const proof = token.raw.search(/\brule-proof\b/)
    const documentation = token.raw.search(/\bconstraint documentation\b/i)
    if (documentation >= 0 && !proved && (proof < 0 || proof > documentation)) {
      add('constraint-order', 'SKILL.md', 'Constraint documentation is edited before a passing rule-proof in the same checklist.', 'Write the rule or test first, prove it fails with rule-proof, then edit the constraint documentation.')
    }
    if (proof >= 0) proved = true
  }
  let metadata
  try { metadata = parseYaml(frontmatter?.[1] ?? '', { logLevel: 'error' }) } catch {}
  const description = metadata?.description
  if (typeof description !== 'string' || !description.trim()) {
    add('host-metadata', 'SKILL.md', 'Frontmatter has no description.', 'Add a description that starts with the capability and has a Use when clause.')
  } else {
    if (descriptionNonCapabilityOpeners.test(description.trim())) add('host-metadata', 'SKILL.md', 'Description does not start with the capability.', 'Start the description with a verb that states what the skill does.')
    const [, requestText] = description.split(/\bUse when\b/, 2)
    const request = requestText?.split(/[.!?](?:\s|$)|;/, 1)[0]
    if (!request || (request.match(/[\p{L}\p{N}]+/gu) ?? []).length < 4) add('host-metadata', 'SKILL.md', 'Description has no Use when clause with at least four words.', 'Add a Use when clause describing a request in plain words.')
    if (description.length > descriptionMaxLength) add('host-metadata', 'SKILL.md', `Description is ${description.length} characters, over ${descriptionMaxLength}.`, `Shorten the description to at most ${descriptionMaxLength} characters.`)
  }
  const bstackSkills = new Set(Object.keys(JSON.parse(await readFile(new URL('../runtime/skills.json', import.meta.url), 'utf8'))))
  const suggested = []
  let lastProse = tokens.findLast(token => !['space', 'code'].includes(token.type))
  while (lastProse?.type === 'list') lastProse = lastProse.items.at(-1)?.tokens.findLast(token => !['space', 'code'].includes(token.type))
  if (lastProse && ['paragraph', 'text'].includes(lastProse.type)) marked.walkTokens([lastProse], token => {
    if (!['paragraph', 'text'].includes(token.type) || !token.tokens) return
    let prose = ''
    marked.walkTokens(token.tokens, part => {
      if (part.type === 'text' && !part.tokens) prose += part.text
      if (part.type === 'codespan' && /^\/?[a-zA-Z][a-zA-Z0-9_-]*$/.test(part.text)) prose += `\`${part.text}\``
    })
    prose = prose.replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s<>()]+/gi, url => url.match(/[.!?;]+$/)?.[0] ?? '').replace(/\r?\n/g, ' ')
    for (const line of prose.split(/[.!?](?=\s|$)|;/).filter(part => part.trim()).slice(-1)) {
      if (/\b(?:example|e\.g)\b/i.test(line)) continue
      const directive = /\b(?:suggest|recommend|try|use|see|run|check)\b/i.exec(line)
      const target = directive && /^\s+(?:the\s+)?`?\/?([a-zA-Z][a-zA-Z0-9_-]*)(?=\s+(?:skill|next)\b|[^\w\s-]|\s*$)/i.exec(line.slice(directive.index + directive[0].length))
      if (target && !/\b(?:do not|never|no|without|excluding)\b/i.test(line.slice(0, directive.index))) suggested.push(target[1])
    }
  })
  if (!suggested.length) add('next-step', 'SKILL.md', 'Final prose has no skill suggestion.', 'End with a suggestion naming a registered skill such as /how.')
  for (const name of new Set(suggested)) {
    if (!bstackSkills.has(name)) add('next-step', 'SKILL.md', `Next step names /${name}, which is not a bstack skill.`, 'Suggest a skill registered in runtime/skills.json.')
  }
  if (lines(body) > 500) add('skill-too-long', 'SKILL.md', 'SKILL.md body exceeds 500 lines.', 'Keep the body at most 500 lines.')
  if (skillName === 'bstack-mode') {
    const routingSection = body.match(/^## Route to the right skill\s*\r?\n([\s\S]*?)(?=^## |$(?![\s\S]))/m)?.[1] ?? ''
    const tableLines = routingSection.split('\n').filter(line => /^\s*\|.*\|\s*$/.test(line)).join('\n')
    const routed = new Set([...tableLines.matchAll(/`\/([a-z][a-z0-9-]*)(?:\s+[^`]+)?`/g)].map(match => match[1]))
    for (const name of [...routed].sort()) {
      if (!bstackSkills.has(name)) add('bstack-mode-unknown-skill', 'SKILL.md', `Routing table names /${name}, which is not in runtime/skills.json.`, 'Remove the unknown skill or register it in runtime/skills.json.')
    }
    for (const name of [...bstackSkills].sort()) {
      if (name !== 'bstack-mode' && !routed.has(name)) add('bstack-mode-missing-skill', 'SKILL.md', `Routing table is missing registered skill /${name}.`, 'Add a routing row for this skill in skills/bstack-mode/SKILL.md.')
    }
  }
  const loadSection = body.match(/^#{1,6} Load when\s*\r?\n([\s\S]*?)(?=^#{1,6} |$(?![\s\S]))/m)?.[1] ?? ''
  const listed = new Set(paths(loadSection.split('\n').filter(line => /^\s*\|.*\|\s*$/.test(line)).join('\n'), true))
  for (const [file, text] of files) {
    if (lintFiles.test(file.split('/').at(-1))) add('language-policy', file, 'Bundled lint configuration is prohibited.', 'Remove bundled language policy and select tools through project research.')
    const reference = file.startsWith('references/')
    if (reference && !listed.has(file)) add('reference-unlisted', file, 'Reference is absent from the Load when table.', 'List this file in a table row under Load when.')
    if (text === null) continue
    if (implementationRouting.test(text)) add('implementation-routing', file, 'Package resource directs work into an implementation playbook.', 'Remove general development routing and keep instructions within the bounded audit.')
    const tools = languageToolReferences.some(reference => skillName === reference.skill && file === reference.file) ? [] : [...new Set([...text.matchAll(lintTools)].map(match => match[0].toLowerCase()))]
    if (tools.length) add('language-policy', file, `Bundled language tool or preset names: ${tools.join(', ')}`, 'Remove bundled tool names and select tools through project research.')
    if (/\.(?:mjs|cjs|js)$/.test(file)) await scriptProblems(file, text, dependencies, add)
    if (reference && lines(text) > 100 && !/^#{1,6} (?:Table of contents|Contents|TOC)\s*$/im.test(text.split(/\r?\n/).slice(0, 20).join('\n'))) {
      add('reference-toc', file, 'Reference exceeds 100 lines without an early contents heading.', 'Add a contents heading in its first 20 lines.')
    }
    for (const raw of paths(text, file.endsWith('.md'))) {
      let path
      try { path = decodeURIComponent(raw.split(/[?#]/)[0]).replace(/:\d+(?::\d+)?$/, '') } catch {
        add('local-path-missing', file, `Invalid encoded local path: ${raw}`, 'Use a valid local path.')
        continue
      }
      if (!path) continue
      const target = resolve(/^(?:references|scripts|schemas|assets|agents)\//.test(path) ? skill : dirname(join(skill, file)), path)
      const targetName = relative(skill, target).split(sep).join('/')
      const runtimeResource = targetName.startsWith('node_modules/') && dependencies.has(targetName.slice('node_modules/'.length).split('/').slice(0, targetName.startsWith('node_modules/@') ? 2 : 1).join('/'))
      if (runtimeResource && sourcePreflight) continue
      if (targetName === '..' || targetName.startsWith('../') || isAbsolute(targetName) || (!runtimeResource && targetName.split('/').some(part => unauthoredDirectories.has(part)))) {
        add('package-closure', file, `Local resource is outside the authored package: ${raw}`, 'Bundle the resource inside the skill folder and reference its authored path.')
        continue
      }
      if (reference && targetName.startsWith('references/')) {
        add('reference-nested', file, `Reference points to another reference: ${raw}`, 'Link each reference directly from SKILL.md instead.')
      }
      try { await stat(target) } catch {
        add('local-path-missing', file, `Local path does not exist: ${raw}`, runtimeResource ? 'Run npm run prepare-skills from the bstack checkout root to install every skill runtime.' : 'Restore the resource or correct the path.')
      }
    }
  }
  return problems
}

export async function main(args = process.argv.slice(2)) {
  if (args.length === 1 && args[0] === '--help') {
    console.log('Usage: node scripts/check-package.mjs [--skill <folder>]\nChecks authored skill metadata, resources, imports, steps and language policy.\nDefault: every skill folder under skills/ in this checkout.\nExample: node scripts/check-package.mjs --skill tests/package-check/valid')
  } else if (args.length && (args.length !== 2 || args[0] !== '--skill' || !args[1] || args[1].startsWith('--'))) {
    emitResult({ command: 'check-package', status: 'usage-error', problems: [{ code: 'invalid-arguments', message: 'Expected only --skill <folder>.', fix: 'Run node scripts/check-package.mjs --help.' }] }, false)
  } else {
    const skills = args.length ? [resolve(args[1])]
      : (await readdir(skillsRoot, { withFileTypes: true })).filter(entry => entry.isDirectory()).map(entry => join(skillsRoot, entry.name)).sort()
    const perSkill = await Promise.all(skills.map(async skill => {
      const label = args.length ? '' : `${basename(skill)}/`
      return (await checkPackage(skill)).map(problem => ({ ...problem, path: label + problem.path, message: label + problem.message }))
    }))
    const problems = perSkill.flat()
    emitResult({ command: 'check-package', status: problems.length ? 'failed' : 'passed', problems, inputs: { skills } }, false)
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
