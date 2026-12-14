import test from 'node:test'
import assert from 'node:assert/strict'
import { cart } from './index.ts'

test('cart totals quantity by unit price', () => {
  assert.equal(cart(2), 24)
})
