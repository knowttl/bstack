import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { posix } from 'node:path'

const featureRoot = 'src/features'
const registry = 'src/registry.ts'
const outsideFeatures = new Set(['src/main.ts', registry])

const sourceFiles = readdirSync('src', { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile())
  .map(entry => `${entry.parentPath.replaceAll('\\', '/')}/${entry.name}`)
  .sort()
const features = readdirSync(featureRoot, { withFileTypes: true })
  .filter(entry => entry.isDirectory())
  .map(entry => entry.name)
  .sort()
const generated = [
  ...features.map(feature => `import { ${feature} } from './features/${feature}/index.ts'`),
  `export const features = { ${features.join(', ')} }`,
  ''
].join('\n')

function crossFeatureDiagnostics(file: string): string[] {
  const match = /^src\/features\/([^/]+)\/.+/.exec(file)
  if (!match) return []
  const owner = match[1]
  const lines = readFileSync(file, 'utf8').split(/\r?\n/)
  const found: string[] = []
  const importPattern = /(?:from\s+|import\s*\(?)\s*['"]([^'"]+)['"]/g
  for (const [index, line] of lines.entries()) {
    for (const specifierMatch of line.matchAll(importPattern)) {
      const specifier = specifierMatch[1]
      if (!specifier.startsWith('.')) continue
      const resolved = posix.normalize(posix.join(posix.dirname(file), specifier))
      const target = /^src\/features\/([^/]+)(?:\/|$)/.exec(resolved)
      if (target && target[1] !== owner) {
        found.push(`${file}:${index + 1}: cross-feature-import: ${owner} imports sibling feature ${target[1]}. Use src/protocol/index.ts.`)
      }
    }
  }
  return found
}

if (process.argv.includes('--write')) {
  writeFileSync(registry, generated)
} else {
  const diagnostics = sourceFiles
    .filter(file => !outsideFeatures.has(file) && !/^src\/features\/[^/]+\/.+/.test(file))
    .map(file => `${file}:1: layout-convention: ${file} is outside the feature folders. Use ${featureRoot}/<feature>/${file.split('/').at(-1)}.`)
  for (const file of sourceFiles) diagnostics.push(...crossFeatureDiagnostics(file))
  if (readFileSync(registry, 'utf8') !== generated) {
    diagnostics.push(`${registry}:1: registry-stale: ${registry} does not match the folders under ${featureRoot}. Use node layout.ts --write.`)
  }
  for (const diagnostic of diagnostics) console.log(diagnostic)
  process.exitCode = diagnostics.length ? 1 : 0
}
