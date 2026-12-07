import { posix, win32 } from 'node:path'
import { CommandError } from './result.ts'

type Edge = { to: number; symbol: string } | { to: number; symbol: null }

export type PathGlob = { states: Edge[][]; end: number }

export function pathGlob(pattern: string) {
  if (!pattern || pattern.includes('\0') || pattern.includes('\\') || posix.isAbsolute(pattern) || win32.isAbsolute(pattern) || /^[A-Za-z]:/.test(pattern) || pattern.split('/').some(part => !part || part === '.' || part === '..') || /[\[\]{}()!]/u.test(pattern) || pattern.split('/').some(part => part.includes('**') && part !== '**')) {
    throw new CommandError('failed', [{ code: 'invalid-glob', path: pattern, message: 'Expected a relative forward-slash path using only * and ? within segments, or ** as a whole segment.', fix: 'Remove unsupported glob syntax, absolute paths and traversal.' }])
  }
  const states: Edge[][] = [[]]
  const characters = Array.from(pattern)
  let current = 0
  const edge = (from: number, to: number, symbol: string | null) => states[from].push({ to, symbol })
  const next = () => states.push([]) - 1
  for (let index = 0; index < characters.length; index++) {
    const end = next()
    if (characters.slice(index, index + 3).join('') === '**/') {
      const directory = next()
      edge(current, end, null)
      edge(current, directory, 'segment')
      edge(directory, directory, 'segment')
      edge(directory, current, '/')
      index += 2
    } else if (characters.slice(index, index + 2).join('') === '**') {
      edge(current, end, null)
      edge(current, current, 'any')
      index++
    } else if (characters[index] === '*') {
      edge(current, end, null)
      edge(current, current, 'segment')
    } else edge(current, end, characters[index] === '?' ? 'segment' : characters[index])
    current = end
  }
  return { states, end: current, pattern }
}

function accepts(symbol: string, character: string) {
  return symbol === 'any' || (symbol === 'segment' ? character !== '/' : symbol === character)
}

const ordinaryCharacter = 'a'
const separator = '/'

// The segment state rejects empty, dot and parent segments in the witness path.
export function sharedPath(left: PathGlob, right: PathGlob) {
  const queue = [{ a: 0, b: 0, segment: '', path: '' }]
  const visited = new Set()
  for (let index = 0; index < queue.length; index++) {
    const item = queue[index]
    const key = JSON.stringify([item.a, item.b, item.segment])
    if (visited.has(key)) continue
    visited.add(key)
    if (item.a === left.end && item.b === right.end && item.segment === 'valid') return item.path
    for (const edge of left.states[item.a]) if (edge.symbol === null) queue.push({ ...item, a: edge.to })
    for (const edge of right.states[item.b]) if (edge.symbol === null) queue.push({ ...item, b: edge.to })
    for (const a of left.states[item.a].filter(edge => edge.symbol !== null)) {
      for (const b of right.states[item.b].filter(edge => edge.symbol !== null)) {
        for (const character of new Set([a.symbol, b.symbol, ordinaryCharacter, separator].filter(value => value !== 'any' && value !== 'segment'))) {
          if (!accepts(a.symbol, character) || !accepts(b.symbol, character)) continue
          if (character === '/' && item.segment !== 'valid') continue
          const segment = character === '/' ? '' : item.segment === '' && character === '.' ? '.' : item.segment === '.' && character === '.' ? '..' : 'valid'
          queue.push({ a: a.to, b: b.to, segment, path: item.path + character })
        }
      }
    }
  }
  return null
}

function validPath(path: string) {
  if (!path) return false
  const segments = path.split('/')
  for (const segment of segments) {
    if (!segment || segment === '.' || segment === '..') return false
  }
  return true
}

function addClosure(states: Edge[][], state: number, target: number[], seen: Uint8Array, stamp: number) {
  if (seen[state] === stamp) return
  seen[state] = stamp
  target.push(state)
  const edges = states[state]
  for (let index = 0; index < edges.length; index++) {
    if (edges[index].symbol === null) addClosure(states, edges[index].to, target, seen, stamp)
  }
}

export function matchesPath(glob: PathGlob, path: string) {
  if (!validPath(path)) return false
  const { states, end } = glob
  const seen = new Uint8Array(states.length)
  let stamp = 1
  let active: number[] = []
  let next: number[] = []
  addClosure(states, 0, active, seen, stamp)
  for (const character of path) {
    stamp = stamp === 255 ? 1 : stamp + 1
    if (stamp === 1) seen.fill(0)
    next.length = 0
    for (let i = 0; i < active.length; i++) {
      const edges = states[active[i]]
      for (let j = 0; j < edges.length; j++) {
        const edge = edges[j]
        if (edge.symbol !== null && accepts(edge.symbol, character)) {
          addClosure(states, edge.to, next, seen, stamp)
        }
      }
    }
    if (!next.length) return false
    const swap = active
    active = next
    next = swap
  }
  return active.includes(end)
}
