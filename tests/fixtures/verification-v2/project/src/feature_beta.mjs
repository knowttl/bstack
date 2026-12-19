import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { computeTotal, formatCurrency } from './shared.mjs'

const root = dirname(dirname(fileURLToPath(import.meta.url)))

export function betaInvoice() {
  const pricing = JSON.parse(readFileSync(join(root, 'fixtures', 'pricing.json'), 'utf8'))
  return formatCurrency(computeTotal(pricing.base_price, pricing.tax_rate))
}
