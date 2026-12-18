import { appendFileSync, readdirSync, readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
if (process.env.VERIFY_EXEC_LOG) {
  appendFileSync(process.env.VERIFY_EXEC_LOG, JSON.stringify({ check: 'lint', pid: process.pid }) + '\n')
}

for (const folder of ['src', 'tests']) {
  for (const name of readdirSync(join(root, folder)).sort()) {
    if (!name.endsWith('.mjs')) continue
    const file = join(root, folder, name)
    const syntax = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' })
    if (syntax.status !== 0) {
      console.error(`lint: syntax error in ${folder}/${name}: ${syntax.stderr.trim()}`)
      process.exit(1)
    }
    if (folder === 'src') {
      const text = readFileSync(file, 'utf8')
      if (text.includes('LINT_VIOLATION')) {
        console.error(`lint: forbidden marker in ${folder}/${name}`)
        process.exit(1)
      }
    }
  }
}
console.log('lint: ok')
