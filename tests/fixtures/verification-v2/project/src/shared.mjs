export function computeTotal(price, taxRate) {
  return Math.round(price * (1 + taxRate) * 100) / 100
}

export function formatCurrency(amount) {
  return `$${amount.toFixed(2)}`
}
