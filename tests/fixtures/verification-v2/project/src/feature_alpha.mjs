import { computeTotal } from './shared.mjs'

export function alphaQuote(price) {
  return computeTotal(price, 0.1)
}
