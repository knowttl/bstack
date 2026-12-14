import test from 'node:test'
import assert from 'node:assert/strict'
import { checkout } from './index.ts'

test('checkout formats paid receipt', () => {
  assert.equal(checkout(24), 'Paid 24')
})
