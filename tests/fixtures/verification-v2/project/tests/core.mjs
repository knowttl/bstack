import assert from 'node:assert/strict'
import { appendFileSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { computeTotal, formatCurrency } from '../src/shared.mjs'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
if (process.env.VERIFY_EXEC_LOG) {
  appendFileSync(process.env.VERIFY_EXEC_LOG, JSON.stringify({ check: 'core', pid: process.pid }) + '\n')
}

assert.equal(computeTotal(100, 0.1), 110)
assert.equal(formatCurrency(10.5), '$10.50')

if (process.env.VERIFY_ENV_PROFILE === 'strict') {
  const sharedText = readFileSync(join(root, 'src', 'shared.mjs'), 'utf8')
  if (sharedText.includes('STRICT_ENV_DEFECT')) {
    console.error('core: strict environment profile rejected STRICT_ENV_DEFECT')
    process.exit(1)
  }
}
console.log('core: ok')
