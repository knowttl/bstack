import { CommandError } from './result.ts'

export function inspectJSON(text: string) {
  const value = JSON.parse(text, (key, value) => {
    if (typeof value === 'number' && !Number.isFinite(value)) throw new CommandError('failed', [{ code: 'nonfinite-number', message: 'JSON numbers must be finite.', fix: 'Supply finite numbers in every JSON value.' }])
    return value
  })
  const lexemes = [...text.matchAll(/"(?:[^"\\]|\\.)*"|[{}\[\],:]|[^\s{}\[\],:]+/g)]
  const entries = new Map<string, { start: number; end: number }>()
  let index = 0
  function consume(root = false) {
    const lexeme = lexemes[index++][0]
    if (lexeme !== '{' && lexeme !== '[') return
    const keys = new Set()
    const close = lexeme === '{' ? '}' : ']'
    while (lexemes[index][0] !== close) {
      let key
      if (lexeme === '{') {
        key = JSON.parse(lexemes[index++][0])
        if (keys.has(key)) throw new CommandError('failed', [{ code: 'duplicate-key', message: `Duplicate JSON key: ${key}`, fix: 'Supply JSON with unique member names in every object.' }])
        keys.add(key)
        index++
      }
      const start = lexemes[index].index
      consume()
      const last = lexemes[index - 1]
      if (root && lexeme === '{') entries.set(key, { start, end: last.index + last[0].length })
      if (lexemes[index][0] === ',') index++
    }
    index++
  }
  consume(true)
  return { value, entries, close: lexemes[index - 1].index }
}
