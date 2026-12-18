import assert from 'node:assert/strict'
import { appendFileSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { betaInvoice } from '../src/feature_beta.mjs'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
if (process.env.VERIFY_EXEC_LOG) {
  appendFileSync(process.env.VERIFY_EXEC_LOG, JSON.stringify({ check: 'beta', pid: process.pid }) + '\n')
}

const pricing = JSON.parse(readFileSync(join(root, 'fixtures', 'pricing.json'), 'utf8'))
assert.equal(betaInvoice(), pricing.expected_label)
console.log('beta: ok')
