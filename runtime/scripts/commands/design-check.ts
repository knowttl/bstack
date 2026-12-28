import { readFile, realpath, stat } from 'node:fs/promises'
import { relative, resolve, sep } from 'node:path'
import { resolveTarget } from '../lib/repo.ts'
import { isInside, resolvePath } from '../lib/paths.ts'
import { locationPatterns } from '../lib/privacy.ts'
import { CommandError } from '../lib/result.ts'
import type { Options } from '../lib/args.ts'
import type { CommandReturn, Problem } from '../lib/result.ts'

type Line = { text: string; number: number }
type Section = { lines: Line[]; subsections: Map<string, Line[]> }

const required: [string, string[]][] = [['Summary', ['Open decisions']], ['Story map', []], ['Non-functional requirements', []],
  ['How it works', ['Parts', 'When it fails']], ['Build stages', []], ['Left to the builder', []], ['Out of scope', []]]
const blank = (cell: string | undefined) => !cell || /^(?:none|tbd|-)?\.?$/i.test(cell.trim())
const isFile = (path: string) => stat(path).then(entry => entry.isFile(), () => false)
const posix = (path: string) => path.split(sep).join('/')

function table(lines: Line[]) {
  const rows = lines.filter(line => line.text.trim().startsWith('|') && !/^[\s|:-]+$/.test(line.text))
    .map(line => ({ number: line.number, cells: line.text.trim().replace(/^\||\|$/g, '').split('|').map(cell => cell.trim()) }))
  const [header, ...body] = rows
  const column = (pattern: RegExp) => header ? header.cells.findIndex(cell => pattern.test(cell)) : -1
  return { column, rows: body }
}

async function resolvePrinciples(root: string, option: string | undefined) {
  const environment = process.env.BSTACK_DESIGN_PRINCIPLES
  const [source, input] = option ? ['option', option] : environment ? ['environment', environment] : []
  if (source && input) {
    if (input.split(/[\\/]/).includes('..')) {
      throw new CommandError('usage-error', [{ code: 'unsafe-path', message: `The ${source} principles path contains parent traversal.`, fix: 'Name the principles file without .. components.', path: input }])
    }
    if (!(await isFile(resolve(input)))) {
      throw new CommandError('blocked', [{ code: 'principles-unavailable', message: `The ${source} principles file is missing or unreadable.`, fix: 'Restore the file or stop naming it.', path: input }])
    }
    const path = await realpath(resolve(input))
    return isInside(root, path) ? { source, path: posix(relative(root, path)) } : { source }
  }
  for (const name of ['PRINCIPLES.md', 'CODING_STANDARDS.md', 'AGENTS.md']) if (await isFile(resolve(root, name))) return { source: 'target', path: name }
  return { source: 'built-in' }
}

export async function run(options: Options<'design' | 'principles' | 'require-approved'>) {
  if (!options.design) throw new CommandError('usage-error', [{ code: 'missing-design', message: '--design is required.', fix: 'Supply --design <target-relative-file>.' }])
  const target = await resolveTarget(options, { draftOnly: true })
  const file = await resolvePath(target.root, options.design)
  const principles = await resolvePrinciples(target.root, options.principles)
  let text
  try { text = await readFile(file, 'utf8') } catch {
    throw new CommandError('blocked', [{ code: 'design-unavailable', message: 'The design file is missing or unreadable.', fix: 'Select an existing design file inside the target.', path: options.design }])
  }
  const problems: Problem[] = []
  const add = (code: string, message: string, fix: string, line?: number) => problems.push({ code, message, fix, ...(line ? { path: `${options.design}:${line}` } : { path: options.design }) })
  const raw = text.split(/\r\n|\r|\n/)
  let fenced = false
  const lines: Line[] = raw.map((line, index) => {
    const fence = /^\s*(```|~~~)/.test(line)
    const prose = fenced || fence ? '' : line
    if (fence) fenced = !fenced
    return { text: prose, number: index + 1 }
  })

  for (const [index, line] of raw.entries()) {
    for (const { code, label, pattern } of locationPatterns) {
      if (pattern.test(line)) add(code, `The design contains a ${label}.`, 'Replace it with a generic or repo-relative example; CIDR ranges such as 10.0.0.0/8 are allowed.', index + 1)
    }
  }
  for (const line of lines) {
    if (/<(?!https?:\/\/)[A-Za-z][^<>\n]*>/.test(line.text.replace(/`[^`]*`/g, ''))) add('placeholder', 'A template placeholder remains outside code.', 'Replace the placeholder with the real content.', line.number)
  }

  const firstH2 = lines.findIndex(line => line.text.startsWith('## '))
  const header = lines.slice(0, firstH2 < 0 ? lines.length : firstH2)
  const field = (name: string) => header.find(line => new RegExp(`^\\s*(?:[-*]\\s+)?${name}:\\s*\\S`).test(line.text))
  const status = field('Status')
  if (!status) add('missing-status', 'The header has no Status: line.', 'Add Status: Draft or Status: Approved (YYYY-MM-DD) above the first section.')
  if (!field('Target')) add('missing-target', 'The header has no Target: line.', 'Add Target: with the repo or workspace name above the first section.')

  const sections = new Map<string, Section>()
  let section: Section | undefined
  let subsection: Line[] | undefined
  for (const line of lines.slice(firstH2 < 0 ? lines.length : firstH2)) {
    const h2 = /^## (.+)$/.exec(line.text)
    const h3 = /^### (.+)$/.exec(line.text)
    if (h2) sections.set(h2[1].trim().toLowerCase(), section = { lines: [], subsections: new Map() })
    else if (h3 && section) section.subsections.set(h3[1].trim().toLowerCase(), subsection = [])
    if (h2) subsection = undefined
    if (!h2 && !h3) {
      section?.lines.push(line)
      subsection?.push(line)
    }
  }
  for (const [name, subsections] of required) {
    const found = sections.get(name.toLowerCase())
    for (const missing of found ? subsections.filter(sub => !found.subsections.has(sub.toLowerCase())) : [name]) {
      add('missing-section', `The required section ${missing === name ? '' : `${name} > `}${missing} is missing.`, 'Add the section /plan reads; section order is not fixed.')
    }
  }

  const seen = new Set<string>()
  const define = (id: string, line: number) => {
    if (seen.has(id)) add('duplicate-id', `${id} is defined more than once.`, 'Give each story, acceptance case and NFR a unique ID.', line)
    seen.add(id)
  }
  const stories: { id: string; line: number; core: boolean; userFacing: boolean; cases: { id: string; line: number; check: string | null }[] }[] = []
  for (const line of sections.get('story map')?.lines ?? []) {
    const story = /^\*\*(US-\d+)\./.exec(line.text)
    const acceptance = /^\s*[-*]\s+\*\*(AC-\d+\.\d+)\.\*\*(.*)$/.exec(line.text)
    if (story) {
      define(story[1], line.number)
      stories.push({ id: story[1], line: line.number, core: false, userFacing: false, cases: [] })
    } else if (/^\s*(?:[-*]\s+)?Release:\s*Core\b/i.test(line.text) && stories.length) stories.at(-1)!.core = true
    else if (/^\s*(?:[-*]\s+)?User-facing:\s*(?:yes|no)\b/i.test(line.text) && stories.length) stories.at(-1)!.userFacing = true
    else if (acceptance && stories.length) {
      define(acceptance[1], line.number)
      const match = /\bCheck:\s*([A-Za-z-]+)/.exec(acceptance[2])
      stories.at(-1)!.cases.push({ id: acceptance[1], line: line.number, check: match ? match[1].toLowerCase() : null })
    }
  }
  const validChecks = new Set(['assert', 'ask', 'judge', 'manual'])
  if (sections.has('story map') && !stories.length) add('no-stories', 'The Story map section lists no US-N stories.', 'Add at least one Core story formatted as **US-1. Name.** with acceptance cases.')
  const coreStories = stories.filter(story => story.core)
  if (stories.length && !coreStories.length) add('no-core-stories', 'The Story map section has no Core stories.', 'Mark at least one story with Release: Core.')
  const coreCases = coreStories.flatMap(story => {
    if (!story.userFacing) add('story-no-user-facing', `Core story ${story.id} has no User-facing: yes or no line.`, 'Add User-facing: yes. or User-facing: no. under the story.', story.line)
    if (!story.cases.length) add('story-no-acceptance', `Core story ${story.id} has no acceptance case.`, 'Add at least one Given, when, then acceptance case under the story.', story.line)
    return story.cases
  })
  for (const acceptance of coreCases) {
    if (!acceptance.check) add('acceptance-no-check', `Core acceptance case ${acceptance.id} has no Check: line.`, 'End the case with Check: assert, ask, judge or manual.', acceptance.line)
    else if (!validChecks.has(acceptance.check)) add('invalid-check', `Core acceptance case ${acceptance.id} has unsupported Check: ${acceptance.check}.`, 'Use Check: assert, ask, judge or manual.', acceptance.line)
  }

  const hasContent = (sectionLines: Line[] | undefined) => (sectionLines ?? []).some(line => line.text.trim().length > 0)
  const how = sections.get('how it works')
  if (how?.subsections.has('parts') && !table(how.subsections.get('parts') ?? []).rows.length) {
    add('empty-section', 'How it works > Parts has no table rows.', 'List at least one part with its responsibility and interface.')
  }
  if (how?.subsections.has('when it fails') && !table(how.subsections.get('when it fails') ?? []).rows.length) {
    add('empty-section', 'How it works > When it fails has no table rows.', 'List at least one caller-visible failure and what happens next.')
  }
  for (const name of ['Left to the builder', 'Out of scope']) {
    if (sections.has(name.toLowerCase()) && !hasContent(sections.get(name.toLowerCase())?.lines)) {
      add('empty-section', `The ${name} section is empty.`, `Add at least one item or explicit boundary under ${name}.`)
    }
  }

  const nfrSection = sections.get('non-functional requirements')
  const nfr = table(nfrSection?.lines ?? [])
  const nfrRows = nfr.rows.filter(row => /^NFR-\d+$/.test(row.cells[0]))
  const constrainsCol = nfr.column(/constrains/i)
  for (const row of nfrRows) {
    define(row.cells[0], row.number)
    if (blank(row.cells[nfr.column(/target/i)]) || blank(row.cells[nfr.column(/check/i)]) || (constrainsCol >= 0 && blank(row.cells[constrainsCol]))) {
      add('nfr-incomplete', `${row.cells[0]} has an empty target, check or constrains cell.`, 'Give the NFR a measurable target, the check that measures it and what it constrains.', row.number)
    }
  }
  if (nfrSection && !nfrRows.length && !nfrSection.lines.some(line => /^None\b/i.test(line.text.trim()))) {
    add('nfr-incomplete', 'The Non-functional requirements section lists no NFR-N rows and does not say None.', 'Add measurable NFR-N rows or state None.')
  }

  const stages = table(sections.get('build stages')?.lines ?? [])
  if (sections.has('build stages')) {
    const first = stages.rows.find(row => /^1\b/.test(row.cells[0]))
    if (!first || blank(first.cells[stages.column(/live check/i)])) {
      add('stage-one-no-live-check', 'Stage 1 has no live check on the running system.', 'Make Stage 1 a thin end-to-end slice with a concrete live check.', first?.number)
    }
    for (const acceptance of coreCases) {
      const count = stages.rows.filter(row => new RegExp(`\\b${acceptance.id.replace('.', '\\.')}\\b`).test(row.cells[stages.column(/acceptance/i)] ?? '')).length
      if (count === 0) add('acceptance-unstaged', `Core acceptance case ${acceptance.id} is in no build stage.`, 'List the case in the first stage that makes it live.', acceptance.line)
      if (count > 1) add('acceptance-multi-staged', `Core acceptance case ${acceptance.id} is in ${count} build stages.`, 'List the case only in the first stage that makes it live.', acceptance.line)
    }
  }

  const approved = /^\s*(?:[-*]\s+)?Status:\s*Approved\b/i.test(status?.text ?? '')
  const open = sections.get('summary')?.subsections.get('open decisions')?.filter(line => /^\s*(?:\d+[.)]|[-*])\s+\S/.test(line.text)) ?? []
  if (approved && open.length) add('open-decisions', `${open.length} open decision(s) remain on a Status: Approved design.`, 'Resolve each open decision and write Nothing open, or set Status: Draft.', open[0].number)
  if (options['require-approved']) {
    if (!approved) add('not-approved', 'The design is not Status: Approved.', 'Get the owner\'s approval, then set Status: Approved (YYYY-MM-DD).', status?.number)
    if (!approved && open.length) add('open-decisions', `${open.length} open decision(s) remain.`, 'Resolve each open decision and write Nothing open.', open[0].number)
  }
  if (problems.length) throw new CommandError('failed', problems)
  return { inputs: { target, design: options.design }, data: { design: options.design, approved, stories: stories.length,
    acceptanceCases: stories.reduce((sum, story) => sum + story.cases.length, 0), nonFunctional: nfrRows.length, stages: stages.rows.length, principles } } satisfies CommandReturn
}
