import { readdirSync, readFileSync } from 'node:fs'

export function externalRunnable(rootPid: number): number | null {
  let names: string[]
  try {
    names = readdirSync('/proc')
  } catch {
    return null
  }
  const parents = new Map<number, number>()
  const running: number[] = []
  for (const name of names) {
    if (!/^\d+$/.test(name)) continue
    let stat: string
    try {
      stat = readFileSync(`/proc/${name}/stat`, 'utf8')
    } catch {
      continue
    }
    const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ')
    parents.set(Number(name), Number(fields[1]))
    if (fields[0] === 'R') running.push(Number(name))
  }
  const inSuite = (pid: number) => {
    for (let hops = 0, current = pid; current > 1 && hops < 64; hops++, current = parents.get(current) ?? 0) {
      if (current === rootPid) return true
    }
    return false
  }
  return running.filter(pid => !inSuite(pid)).length
}
