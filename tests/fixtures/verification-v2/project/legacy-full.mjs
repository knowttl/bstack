import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))
const checks = ['lint', 'core', 'alpha', 'beta', 'integration']
const executed = []
const failed = []

for (const name of checks) {
  const res = spawnSync(process.execPath, [join(root, 'tests', `${name}.mjs`)], {
    cwd: root,
    encoding: 'utf8',
    env: process.env
  })
  executed.push(name)
  if (res.status !== 0) {
    failed.push(name)
    if (res.stderr) process.stderr.write(res.stderr)
  }
}

console.log(JSON.stringify({ executed, failed, result: failed.length === 0 ? 'passed' : 'failed' }))
process.exitCode = failed.length === 0 ? 0 : 1
