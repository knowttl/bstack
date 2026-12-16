export type RangeSyntax = 'semver' | 'pep440' | 'prefix' | 'minimum'

export type RangeResult = 'satisfied' | 'unsatisfied' | 'unsupported'

type Triple = [number, number, number]
type Comparator = { op: '>=' | '<' | '='; version: Triple }

export const completeVersion = /^\d+\.\d+\.\d+$/

export function parseTriple(text: string): Triple | null {
  return completeVersion.test(text) ? text.split('.').map(Number) as Triple : null
}

function compare(left: readonly number[], right: readonly number[]) {
  for (let index = 0; index < Math.max(left.length, right.length); index++) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0)
    if (difference) return difference
  }
  return 0
}

function partial(text: string): { numbers: number[]; wildcard: boolean } | null {
  const parts = text.split('.')
  if (parts.length > 3 || !parts[0]) return null
  const numbers: number[] = []
  let wildcard = false
  for (const part of parts) {
    if (/^[xX*]$/.test(part)) wildcard = true
    else if (wildcard || !/^\d+$/.test(part)) return null
    else numbers.push(Number(part))
  }
  return numbers.length || wildcard ? { numbers, wildcard } : null
}

const lower = (numbers: number[]): Triple => [numbers[0] ?? 0, numbers[1] ?? 0, numbers[2] ?? 0]

function bump(numbers: number[], index: number): Triple {
  const result: Triple = lower(numbers)
  result[index]++
  for (let rest = index + 1; rest < 3; rest++) result[rest] = 0
  return result
}

function semverToken(token: string): Comparator[] | null {
  const match = /^(>=|<=|>|<|=|\^|~)?v?(.*)$/.exec(token)
  if (!match) return null
  const [, op = '', body] = match
  if (body === '' || /^[xX*]$/.test(body)) return ['', '=', '>=', '^', '~'].includes(op) ? [{ op: '>=', version: [0, 0, 0] }] : null
  const parsed = partial(body)
  if (!parsed) return null
  const { numbers } = parsed
  const depth = numbers.length
  if (op === '' || op === '=') {
    if (depth === 3) return [{ op: '>=', version: lower(numbers) }, { op: '<', version: bump(numbers, 2) }]
    return [{ op: '>=', version: lower(numbers) }, { op: '<', version: bump(numbers, Math.max(depth - 1, 0)) }]
  }
  if (op === '>=') return [{ op: '>=', version: lower(numbers) }]
  if (op === '>') return [{ op: '>=', version: depth === 3 ? bump(numbers, 2) : bump(numbers, Math.max(depth - 1, 0)) }]
  if (op === '<') return [{ op: '<', version: lower(numbers) }]
  if (op === '<=') return [{ op: '<', version: depth === 3 ? bump(numbers, 2) : bump(numbers, Math.max(depth - 1, 0)) }]
  if (op === '~') return [{ op: '>=', version: lower(numbers) }, { op: '<', version: depth >= 2 ? bump(numbers, 1) : bump(numbers, 0) }]
  if (op === '^') {
    const first = numbers.findIndex(value => value !== 0)
    const index = first === -1 ? depth - 1 : first
    return [{ op: '>=', version: lower(numbers) }, { op: '<', version: bump(numbers, Math.min(index, 2)) }]
  }
  return null
}

function semverSets(range: string): Comparator[][] | null {
  const sets: Comparator[][] = []
  for (const alternative of range.split('||')) {
    const text = alternative.trim().replace(/(>=|<=|>|<|=|\^|~)\s+/g, '$1')
    const hyphen = /^(\S+)\s+-\s+(\S+)$/.exec(text)
    const comparators: Comparator[] = []
    if (hyphen) {
      const low = partial(hyphen[1].replace(/^v/, ''))
      const high = partial(hyphen[2].replace(/^v/, ''))
      if (!low || !high || low.wildcard || high.wildcard) return null
      comparators.push({ op: '>=', version: lower(low.numbers) }, { op: '<', version: high.numbers.length === 3 ? bump(high.numbers, 2) : bump(high.numbers, high.numbers.length - 1) })
    } else {
      for (const token of text.split(/\s+/).filter(Boolean)) {
        const parsed = semverToken(token)
        if (!parsed) return null
        comparators.push(...parsed)
      }
      if (!comparators.length) comparators.push({ op: '>=', version: [0, 0, 0] })
    }
    sets.push(comparators)
  }
  return sets
}

function satisfiesSemver(version: Triple, range: string): RangeResult {
  const sets = semverSets(range)
  if (!sets) return 'unsupported'
  return sets.some(set => set.every(({ op, version: bound }) => op === '>=' ? compare(version, bound) >= 0 : compare(version, bound) < 0)) ? 'satisfied' : 'unsatisfied'
}

function satisfiesPep440(version: Triple, range: string): RangeResult {
  let result: RangeResult = 'satisfied'
  for (const raw of range.split(',')) {
    const match = /^\s*(~=|==|!=|<=|>=|<|>)\s*(\d+(?:\.\d+)*)(\.\*)?\s*$/.exec(raw)
    if (!match) return 'unsupported'
    const [, op, text, star] = match
    const numbers = text.split('.').map(Number)
    if (star && op !== '==' && op !== '!=') return 'unsupported'
    let holds: boolean
    if (op === '~=') {
      if (numbers.length < 2) return 'unsupported'
      const prefix = numbers.slice(0, -1)
      holds = compare(version, numbers) >= 0 && compare(version.slice(0, prefix.length), prefix) === 0
    } else if (op === '==' || op === '!=') {
      const equal = star ? compare(version.slice(0, numbers.length), numbers) === 0 : compare(version, numbers) === 0
      holds = op === '==' ? equal : !equal
    } else {
      const order = compare(version, numbers)
      holds = op === '>=' ? order >= 0 : op === '>' ? order > 0 : op === '<=' ? order <= 0 : order < 0
    }
    if (!holds) result = 'unsatisfied'
  }
  return result
}

export function satisfies(version: string, range: string, syntax: RangeSyntax): RangeResult {
  const triple = parseTriple(version)
  if (!triple) return 'unsupported'
  if (syntax === 'prefix' || syntax === 'minimum') {
    const text = range.trim()
    if (!/^\d+(\.\d+){0,2}$/.test(text)) return 'unsupported'
    const numbers = text.split('.').map(Number)
    return (syntax === 'minimum' ? compare(triple, lower(numbers)) >= 0 : compare(triple.slice(0, numbers.length), numbers) === 0) ? 'satisfied' : 'unsatisfied'
  }
  return syntax === 'semver' ? satisfiesSemver(triple, range) : satisfiesPep440(triple, range)
}
