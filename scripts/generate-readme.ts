import { readdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const markers = ['<!-- skills-table:start -->', '<!-- skills-table:end -->']
const userOnlyPattern = /^(?:"disable-model-invocation"|'disable-model-invocation'|disable-model-invocation):\s*true(?:\s+#.*)?\s*$/m
const exampleInvocations: Record<string, string> = {
  'bstack-mode': '/bstack-mode Which bstack skill fits this task?',
  'formal-verification': '/formal-verification Prove the payment lock cannot double-charge',
  foundation: '/foundation Scaffold the first working version from VISION.md',
  halve: '/halve Delete half of the codebase while ensuring nothing breaks',
  'hill-climb': '/hill-climb Make the report exporter 100x faster and measure it empirically',
  maintenance: '/maintenance sweep',
  'optimize-audit': '/optimize-audit Find the largest bottlenecks in the nightly sync job',
  'prune-tests': '/prune-tests Delete low value tests and make the suite 100x faster'
}

function escapeCell(value: string) {
  return value.replaceAll('|', '\\|')
}

async function skillTables() {
  const modelRows: string[] = []
  const userOnlyRows: string[] = []
  const entries = (await readdir(join(root, 'skills'), { withFileTypes: true })).filter(entry => entry.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))
  for (const { name } of entries) {
    const document = await readFile(join(root, 'skills', name, 'SKILL.md'), 'utf8')
    const frontmatter = document.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? ''
    const declared = frontmatter.match(/^name:\s*(\S+)\s*$/m)?.[1]
    const description = frontmatter.match(/^description:\s*(.+?)\s*$/m)?.[1]
    if (declared !== name || !description) throw new Error(`skills/${name}/SKILL.md must declare name: ${name} and a one-line description in its frontmatter`)
    if (userOnlyPattern.test(frontmatter)) {
      const example = exampleInvocations[name] ?? `/${name}`
      userOnlyRows.push(`| [\`${name}\`](skills/${name}/SKILL.md) | ${escapeCell(description)} | \`${escapeCell(example)}\` |`)
    } else {
      modelRows.push(`| [\`${name}\`](skills/${name}/SKILL.md) | ${escapeCell(description)} |`)
    }
  }
  const sections: string[] = []
  if (modelRows.length) {
    sections.push([
      '### Model-invocable skills',
      '',
      'Start these by name or with a plain request matching their description.',
      '',
      '| Skill | What it does |',
      '|---|---|',
      ...modelRows
    ].join('\n'))
  }
  if (userOnlyRows.length) {
    sections.push([
      '### User-only skills',
      '',
      'Start these explicitly by name. The agent does not start them implicitly.',
      '',
      '| Skill | What it does | Example invocation |',
      '|---|---|---|',
      ...userOnlyRows
    ].join('\n'))
  }
  return sections.join('\n\n')
}

try {
  const args = process.argv.slice(2)
  if (args.length > 1 || (args.length === 1 && args[0] !== '--check')) throw new Error('Usage: node scripts/generate-readme.ts [--check]')
  const check = args[0] === '--check'
  const current = await readFile(join(root, 'README.md'), 'utf8')
  const [start, end] = markers.map(marker => current.indexOf(marker))
  if (start < 0 || end < start) throw new Error(`README.md must contain ${markers[0]} followed by ${markers[1]}`)
  const next = `${current.slice(0, start + markers[0].length)}\n${await skillTables()}\n${current.slice(end)}`
  if (next === current) console.log('README.md skills table is current')
  else if (check) throw new Error('README.md skills table is stale\nRun node scripts/generate-readme.ts')
  else {
    await writeFile(join(root, 'README.md'), next)
    console.log('Generated README.md skills table')
  }
} catch (error) {
  console.error((error as Error).message)
  process.exitCode = 1
}
