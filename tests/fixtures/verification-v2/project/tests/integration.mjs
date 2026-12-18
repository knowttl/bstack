import assert from 'node:assert/strict'
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { alphaQuote } from '../src/feature_alpha.mjs'
import { betaInvoice } from '../src/feature_beta.mjs'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
if (process.env.VERIFY_EXEC_LOG) {
  appendFileSync(process.env.VERIFY_EXEC_LOG, JSON.stringify({ check: 'integration', pid: process.pid }) + '\n')
}

assert.equal(alphaQuote(100), 110)
const pricing = JSON.parse(readFileSync(join(root, 'fixtures', 'pricing.json'), 'utf8'))
assert.equal(betaInvoice(), pricing.expected_label)
const configFile = join(root, 'config', 'unknown.cfg')
if (existsSync(configFile) && readFileSync(configFile, 'utf8').includes('BREAK_INTEGRATION')) {
  console.error('integration: config/unknown.cfg triggered BREAK_INTEGRATION')
  process.exit(1)
}
console.log('integration: ok')
