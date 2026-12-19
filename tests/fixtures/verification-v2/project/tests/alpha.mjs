import assert from 'node:assert/strict'
import { appendFileSync } from 'node:fs'
import { alphaQuote } from '../src/feature_alpha.mjs'

if (process.env.VERIFY_EXEC_LOG) {
  appendFileSync(process.env.VERIFY_EXEC_LOG, JSON.stringify({ check: 'alpha', pid: process.pid }) + '\n')
}

assert.equal(alphaQuote(200), 220)
console.log('alpha: ok')
