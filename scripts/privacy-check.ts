import { glob, readFile } from 'node:fs/promises'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { emitResult } from '../runtime/scripts/lib/result.ts'
import type { Problem } from '../runtime/scripts/lib/result.ts'
import { guardPatterns } from './lib/privacy.ts'

const scannedPaths = [
  'skills/design/**',
  'runtime/scripts/commands/design-check.*',
  'tests/fixtures/design-*',
  'tests/fixtures/design-*/**',
  'tests/eval/routing/**'
]

const help = [
  'Usage:',
  '  node scripts/privacy-check.ts [--root <dir>] [--json]',
  '',
  `Fails when a public design path holds a home path, internal host, private IP, email address, denied term or private tool name. Scans ${scannedPaths.join(', ')}; paths that do not exist are skipped.`
].join('\n')

const args = process.argv.slice(2)
const json = args.includes('--json')

try {
  if (args.includes('--help') || args.includes('-h')) {
    console.log(help)
    process.exit(0)
  }
  let root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--json') continue
    if (args[i] === '--root' && args[i + 1] && !args[i + 1].startsWith('--')) root = resolve(args[++i])
    else throw new Error(`Unknown argument: ${args[i]}`)
  }
  const files = new Set<string>()
  for await (const entry of glob(scannedPaths, { cwd: root, withFileTypes: true })) {
    if (entry.isFile()) files.add(join(entry.parentPath, entry.name))
  }
  const problems: Problem[] = []
  for (const file of [...files].sort()) {
    const path = relative(root, file).split(sep).join('/')
    const lines = (await readFile(file, 'utf8')).split(/\r?\n/)
    lines.forEach((line, index) => {
      for (const { code, label, pattern } of guardPatterns) {
        if (pattern.test(line)) {
          problems.push({ code, path: `${path}:${index + 1}`, message: `${path}:${index + 1} contains a ${label}.`, fix: 'Replace it with generic public text or the declared synthetic fixture set.' })
        }
      }
    })
  }
  emitResult({ command: 'privacy-check', status: problems.length ? 'failed' : 'passed', data: { scanned: files.size }, problems }, json)
} catch (error) {
  emitResult({ command: 'privacy-check', status: 'usage-error', problems: [{ code: 'privacy-check-error', message: (error as Error).message, fix: 'Run node scripts/privacy-check.ts --help.' }] }, json)
}
