import { basename, dirname, posix } from 'node:path'

export type UnitFinding = { class: string; ref: string; note?: string }
export type GardenUnit = {
  id: string
  class: string
  route: string
  scope: string
  files: string[]
  findings: UnitFinding[]
  proof: { before: string; after: string }
  keepList: string[]
  blockers: { file: string; reason: string }[]
}
type Group = { class: string; route: string; findings: UnitFinding[] }

const unitFileLimit = 8
const barrel = /^index\.[^.]+$/
const testStem = (path: string) => basename(path).replace(/\.[^.]+$/, '').replace(/[._-](?:test|spec)$|^test_/, '')
const fileOf = (ref: string) => /^commit:/.test(ref) ? undefined : ref.replace(/:\d+$/, '')

const proofs: Record<string, { before: string; after: string }> = {
  'god-file': { before: 'Record the public exports, the line count and the passing result of every test that names these files.', after: 'The same exports and passing tests remain, and no file in scope is over the god-file limit when the scan is rerun.' },
  'patch-churn': { before: 'Record the repeated patch commits touching these files, their shared root cause and the passing behaviour tests that pin their public contracts.', after: 'The structural boundary, type or invariant prevents the whole patch class, its proof check fails on the old mistake and passes on clean code, and the pinned tests still pass.' },
  'skipped-test': { before: 'Record each skipped test and the reason it was skipped.', after: 'Each skip is either removed with the test passing or deleted with its reason recorded, and the scan no longer lists it.' },
  'test-map-gap': { before: 'Record that no test file names each file in scope.', after: 'A behaviour test names each file and fails when the behaviour changes, and the scan no longer lists the gap.' },
  todo: { before: 'Record each marker and the behaviour it defers.', after: 'Each marker is resolved or tracked outside the code, and the scan no longer lists it.' },
  workaround: { before: 'Record the behaviour each marker works around and a failing case when one exists.', after: 'The root cause is fixed or encoded as a check, the case passes, and the scan no longer lists the marker.' }
}
const fallbackProof = { before: 'Record the flagged behaviour and the passing result of the tests that cover the files in scope.', after: 'The flagged finding no longer appears when the scan is rerun and the same tests still pass.' }

function manifestEntries(manifest: string | undefined) {
  const entries = new Set<string>()
  if (!manifest) return entries
  let parsed: any
  try { parsed = JSON.parse(manifest) } catch { return entries }
  const walk = (value: unknown) => {
    if (typeof value === 'string') entries.add(posix.normalize(value))
    else if (Array.isArray(value)) value.forEach(walk)
    else if (value && typeof value === 'object') Object.values(value).forEach(walk)
  }
  for (const key of ['main', 'module', 'types', 'bin', 'exports']) walk(parsed?.[key])
  return entries
}

export function buildUnits(groups: Group[], tracked: string[], manifest: string | undefined, imports: Map<string, Set<string>>): GardenUnit[] {
  const entries = manifestEntries(manifest)
  const tests = tracked.filter(path => /(?:^|\/)(?:tests?|__tests__|spec)\/|[._-](?:test|spec)\.[^/]+$|(?:^|\/)test_[^/]+\.py$/.test(path))
  const claimed = new Set<string>()
  const units: GardenUnit[] = []
  for (const group of groups) {
    const byDirectory = new Map<string, Map<string, UnitFinding[]>>()
    for (const finding of group.findings) {
      const file = fileOf(finding.ref)
      if (!file || claimed.has(file)) continue
      const files = byDirectory.get(dirname(file)) ?? new Map<string, UnitFinding[]>()
      files.set(file, [...files.get(file) ?? [], finding])
      byDirectory.set(dirname(file), files)
    }
    for (const [scope, files] of [...byDirectory].sort(([a], [b]) => a.localeCompare(b))) {
      const names = [...files.keys()].sort()
      for (let start = 0; start < names.length; start += unitFileLimit) {
        const chunk = names.slice(start, start + unitFileLimit)
        chunk.forEach(file => claimed.add(file))
        const stems = new Set(chunk.map(testStem))
        units.push({
          id: `unit-${units.length + 1}`,
          class: group.class,
          route: group.route,
          scope,
          files: chunk,
          findings: chunk.flatMap(file => files.get(file)!),
          proof: proofs[group.class] ?? fallbackProof,
          keepList: tests.filter(path => !chunk.includes(path) && (stems.has(testStem(path)) || chunk.some(file => imports.get(path)?.has(file)))).sort(),
          blockers: chunk.flatMap(file => {
            const reasons = []
            if (entries.has(file)) reasons.push('Named as an entry point in package.json, so its exports are a public contract.')
            if (barrel.test(basename(file))) reasons.push('Barrel file: callers import it by directory, so its exports must stay.')
            return reasons.map(reason => ({ file, reason }))
          })
        })
      }
    }
  }
  return units
}
