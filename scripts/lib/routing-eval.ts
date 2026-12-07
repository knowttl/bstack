import { createHash } from 'node:crypto'
import { execFile, execFileSync, spawn } from 'node:child_process'
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'
import type { Problem } from '../../runtime/scripts/lib/result.ts'

const execFileAsync = promisify(execFile)

export type SplitName = 'train' | 'held-out'
export type TierName = 'standard' | 'hard'
export type ItemCategory = 'direct' | 'near-miss' | 'no-skill'
export type CatalogMode = 'with-descriptions' | 'router-only'

export type RoutingItem = {
  id: string
  tier: TierName
  request: string
  expected: string
  reason: string
  category: ItemCategory
  nearMiss?: string[]
}

export type AmbiguousItem = {
  id: string
  tier: TierName
  request: string
  candidates: string[]
  authorLabel: string
  blindLabel: string
  recommendation: string
  reason: string
}

export type RoutingSuite = {
  schemaVersion: number
  name: string
  version: string
  description: string
  authorModelFamily: string
  itemsFile: string
  splitFile: string
  blindLabelsFile: string
  tiers: TierName[]
  skills: string[]
  ambiguous: AmbiguousItem[]
}

export type RoutingSplit = {
  schemaVersion: number
  evalSetVersion: string
  seed: string
  heldOutRatio: number
  stratifiedBy: string[]
  train: string[]
  heldOut: string[]
  appended?: { evalSetVersion: string; items: string[] }[]
}

export type BlindLabelEntry = {
  id: string
  label: string
  reason: string
}

export type BlindResolution = {
  id: string
  authorLabel: string
  blindLabel: string
  finalLabel: string
  resolutionReason: string
}

export type BlindLabelAudit = {
  schemaVersion: number
  evalSetVersion: string
  labellerModel: string
  labellerModelFamily: string
  labels: BlindLabelEntry[]
  resolutions: BlindResolution[]
}

export type SkillCatalogEntry = {
  name: string
  description: string
}

export type RoutingPrediction = {
  id: string
  tier: TierName
  expected: string
  predicted: string
  correct: boolean
  reason: string
}

export type RoutingMisroute = {
  run: number
  id: string
  tier: TierName
  request: string
  expected: string
  predicted: string
  expectedReason: string
  predictedReason: string
}

export type AggregateStats = {
  totalPredictions: number
  totalCorrect: number
  accuracy: number
  runAccuracies: number[]
  minAccuracy: number
  maxAccuracy: number
  meanAccuracy: number
  stddevAccuracy: number
}

export type PerSkillMetric = {
  total: number
  correct: number
  accuracy: number
}

export type RoutingRunReport = {
  schemaVersion: number
  evalSetVersion: string
  evalSetHash: string
  commit: string
  dirty: boolean
  bstackModeHash: string
  descriptionsHash: string
  provider: string
  model: string
  effort: string
  catalogMode: CatalogMode
  toolVersion: string
  startedAt: string
  finishedAt: string
  split: 'all' | SplitName
  tier: 'all' | TierName
  repeat: number
  itemCount: number
  summary: AggregateStats
  byTier: Record<string, AggregateStats>
  perSkill: Record<string, PerSkillMetric>
  confusionMatrix: Record<string, Record<string, number>>
  misroutes: RoutingMisroute[]
  runs: {
    run: number
    total: number
    correct: number
    accuracy: number
    predictions: RoutingPrediction[]
  }[]
}

const privatePatterns: readonly { label: string; pattern: RegExp }[] = [
  { label: 'unix home path', pattern: /\/(?:home|Users)\/[a-zA-Z0-9._-]+/ },
  { label: 'windows user path', pattern: /[A-Za-z]:\\Users\\[a-zA-Z0-9._-]+/ },
  { label: 'email address', pattern: /\b[a-zA-Z0-9._%+-]+@(?!example\.(?:com|org|net|invalid)\b)[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/ },
  { label: 'tailscale host', pattern: /\b[a-zA-Z0-9-]+\.ts\.net\b/i },
  { label: 'private RFC1918 IP', pattern: /\b(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})\b/ }
]

export function sha256(text: string) {
  return createHash('sha256').update(text).digest('hex')
}

function normalizeRequest(text: string) {
  return text.trim().toLowerCase().replace(/\s+/g, ' ')
}

export function parseItemsJsonl(raw: string): RoutingItem[] {
  return raw
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .map(line => JSON.parse(line) as RoutingItem)
}

export function computeStratifiedSplit(
  items: readonly { id: string; tier: string; expected: string }[],
  seed: string,
  heldOutRatio: number,
  existing: { train: readonly string[]; heldOut: readonly string[] } = { train: [], heldOut: [] }
): { train: string[]; heldOut: string[] } {
  const train: string[] = []
  const heldOut: string[] = []
  const recordedTrain = new Set(existing.train)
  const recordedHeldOut = new Set(existing.heldOut)
  const groups = new Map<string, { id: string; tier: string; expected: string }[]>()
  for (const item of items) {
    const key = `${item.tier}:${item.expected}`
    const list = groups.get(key) ?? []
    list.push(item)
    groups.set(key, list)
  }
  for (const key of [...groups.keys()].sort()) {
    const group = groups.get(key)!
    let recordedHeldOutCount = 0
    for (const item of group) {
      if (recordedHeldOut.has(item.id)) {
        heldOut.push(item.id)
        recordedHeldOutCount++
      } else if (recordedTrain.has(item.id)) train.push(item.id)
    }
    const ordered = group
      .filter(item => !recordedTrain.has(item.id) && !recordedHeldOut.has(item.id))
      .sort((a, b) => {
        const ha = sha256(`${seed}:${a.id}`)
        const hb = sha256(`${seed}:${b.id}`)
        return ha.localeCompare(hb) || a.id.localeCompare(b.id)
      })
    const targetHeldOut = group.length < 2
      ? 0
      : Math.max(1, Math.min(group.length - 1, Math.round(group.length * heldOutRatio)))
    const heldOutCount = Math.max(0, Math.min(ordered.length, targetHeldOut - recordedHeldOutCount))
    ordered.forEach((item, index) => {
      if (index < heldOutCount) heldOut.push(item.id)
      else train.push(item.id)
    })
  }
  return { train: train.sort(), heldOut: heldOut.sort() }
}

function checkPrivateText(label: string, text: string, add: (code: string, message: string, fix: string) => void) {
  for (const entry of privatePatterns) {
    if (entry.pattern.test(text)) {
      add('private-data', `${label} contains disallowed ${entry.label}.`, 'Replace with generic public text.')
    }
  }
}

export async function loadSuiteFiles(suiteDir: string) {
  const suiteRaw = await readFile(join(suiteDir, 'suite.yaml'), 'utf8')
  const suite = parseYaml(suiteRaw) as RoutingSuite
  const itemsRaw = await readFile(join(suiteDir, suite.itemsFile ?? 'items.jsonl'), 'utf8')
  const items = parseItemsJsonl(itemsRaw)
  const splitRaw = await readFile(join(suiteDir, suite.splitFile ?? 'split.yaml'), 'utf8')
  const split = parseYaml(splitRaw) as RoutingSplit
  const blindRaw = await readFile(join(suiteDir, suite.blindLabelsFile ?? 'blind-labels.json'), 'utf8')
  const blind = JSON.parse(blindRaw) as BlindLabelAudit
  const evalSetHash = sha256(`${suiteRaw}\n---\n${itemsRaw}\n---\n${splitRaw}`)
  return { suite, items, split, blind, evalSetHash }
}

export async function writeFrozenSplit(suiteDir: string, seed: string, heldOutRatio: number) {
  const suiteRaw = await readFile(join(suiteDir, 'suite.yaml'), 'utf8')
  const suite = parseYaml(suiteRaw) as RoutingSuite
  const itemsRaw = await readFile(join(suiteDir, suite.itemsFile ?? 'items.jsonl'), 'utf8')
  const items = parseItemsJsonl(itemsRaw)
  const splitPath = join(suiteDir, suite.splitFile ?? 'split.yaml')
  let recorded: RoutingSplit | null = null
  try {
    recorded = parseYaml(await readFile(splitPath, 'utf8')) as RoutingSplit
  } catch {}
  const keep = recorded && recorded.seed === seed && recorded.heldOutRatio === heldOutRatio ? recorded : null
  const itemIds = new Set(items.map(item => item.id))
  const existing = {
    train: (keep?.train ?? []).filter(id => itemIds.has(id)),
    heldOut: (keep?.heldOut ?? []).filter(id => itemIds.has(id))
  }
  const { train, heldOut } = computeStratifiedSplit(items, seed, heldOutRatio, existing)
  const appended = [...(keep?.appended ?? [])]
  const recordedIds = new Set([...existing.train, ...existing.heldOut])
  const newIds = keep ? items.map(item => item.id).filter(id => !recordedIds.has(id)).sort() : []
  if (newIds.length) appended.push({ evalSetVersion: suite.version, items: newIds })
  const split: RoutingSplit = {
    schemaVersion: 1,
    evalSetVersion: suite.version,
    seed,
    heldOutRatio,
    stratifiedBy: ['tier', 'expected'],
    train,
    heldOut,
    ...(appended.length ? { appended } : {})
  }
  await writeFile(splitPath, stringifyYaml(split))
  return { splitPath, seed, heldOutRatio, trainCount: train.length, heldOutCount: heldOut.length }
}

export async function validateRoutingSuite(
  suiteDir: string,
  skillsFilePath: string
): Promise<{ problems: Problem[]; summary: Record<string, unknown> }> {
  const problems: Problem[] = []
  const add = (code: string, message: string, fix: string) => problems.push({ code, message, fix })

  let registeredSkills: string[] = []
  try {
    const rawSkills = JSON.parse(await readFile(skillsFilePath, 'utf8')) as Record<string, unknown>
    registeredSkills = Object.keys(rawSkills).filter(name => name !== 'bstack-mode').sort()
  } catch (error) {
    add('skills-unreadable', `Could not read skills registry: ${(error as Error).message}`, 'Supply a valid runtime/skills.json path.')
    return { problems, summary: {} }
  }
  const expectedLabels = [...registeredSkills, 'none']
  const expectedLabelSet = new Set(expectedLabels)

  try {
    await stat(join(suiteDir, 'CHANGELOG.md'))
  } catch {
    add('missing-changelog', 'CHANGELOG.md is missing from the routing suite directory.', 'Add CHANGELOG.md documenting eval set versions.')
  }

  let suite: RoutingSuite
  let items: RoutingItem[]
  let split: RoutingSplit
  let blind: BlindLabelAudit
  try {
    const loaded = await loadSuiteFiles(suiteDir)
    suite = loaded.suite
    items = loaded.items
    split = loaded.split
    blind = loaded.blind
  } catch (error) {
    add('suite-unreadable', `Could not read routing suite files: ${(error as Error).message}`, 'Ensure suite.yaml, items.jsonl, split.yaml and blind-labels.json exist and are valid.')
    return { problems, summary: {} }
  }

  if (suite.schemaVersion !== 1) add('schema-version', 'suite.schemaVersion must be 1.', 'Set schemaVersion to 1.')
  if (typeof suite.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(suite.version)) {
    add('version-format', 'suite.version must be a semantic version such as 1.0.0.', 'Use X.Y.Z semver.')
  }
  if (typeof suite.authorModelFamily !== 'string' || !suite.authorModelFamily.trim()) {
    add('missing-author-family', 'suite.authorModelFamily must be non-empty.', 'Record the author model family.')
  }

  const declaredSkills = Array.isArray(suite.skills) ? [...suite.skills].sort() : []
  if (JSON.stringify(declaredSkills) !== JSON.stringify([...expectedLabels].sort())) {
    add('skills-mismatch', 'suite.skills must match every standalone skill in runtime/skills.json plus none.', 'Align suite.skills with runtime/skills.json plus none.')
  }
  const declaredTiers = Array.isArray(suite.tiers) ? suite.tiers : []
  if (!declaredTiers.length || declaredTiers.some(t => !['standard', 'hard'].includes(t))) {
    add('invalid-tiers', 'suite.tiers must list standard and optionally hard.', 'Set valid tiers in suite.yaml.')
  }
  const tierSet = new Set(declaredTiers)

  if (split.schemaVersion !== 1) add('split-schema-version', 'split.schemaVersion must be 1.', 'Set split.schemaVersion to 1.')
  if (split.evalSetVersion !== suite.version) {
    add('split-version-mismatch', `split.evalSetVersion (${split.evalSetVersion}) does not match suite.version (${suite.version}).`, 'Keep split.yaml synced with suite.yaml version.')
  }
  if (typeof split.seed !== 'string' || !split.seed.trim() || split.seed === 'unfrozen') {
    add('missing-seed', 'split.seed must be a non-empty recorded seed.', 'Freeze splits with eval-routing freeze --seed <seed>.')
  }
  if (typeof split.heldOutRatio !== 'number' || !(split.heldOutRatio > 0 && split.heldOutRatio < 1)) {
    add('invalid-ratio', 'split.heldOutRatio must be strictly between 0 and 1.', 'Use a split ratio such as 0.35.')
  }

  if (items.length < 150) {
    add('min-items', `Suite has ${items.length} scored items; at least 150 are required.`, 'Add realistic requests until at least 150 scored items remain.')
  }

  const trainSet = new Set(Array.isArray(split.train) ? split.train : [])
  const heldOutSet = new Set(Array.isArray(split.heldOut) ? split.heldOut : [])
  for (const id of trainSet) {
    if (heldOutSet.has(id)) add('split-overlap', `Item ${id} appears in both train and heldOut.`, 'Keep train and heldOut disjoint.')
  }

  const seenIds = new Set<string>()
  const seenRequests = new Set<string>()
  const countsByLabel = new Map<string, { train: number; heldOut: number }>()
  const countsByTierLabel = new Map<string, { train: number; heldOut: number }>()
  for (const label of expectedLabels) countsByLabel.set(label, { train: 0, heldOut: 0 })

  let nearMissCount = 0
  let noSkillCount = 0
  const tierCounts: Record<string, number> = {}

  for (const item of items) {
    if (!item || typeof item.id !== 'string' || !item.id.trim()) {
      add('invalid-item', 'Item is missing a non-empty id.', 'Assign a unique id to every item.')
      continue
    }
    if (seenIds.has(item.id)) add('duplicate-id', `Duplicate item id: ${item.id}.`, 'Give each item a unique id.')
    seenIds.add(item.id)

    if (!tierSet.has(item.tier)) add('invalid-tier', `Item ${item.id} has undeclared tier ${String(item.tier)}.`, 'Use a tier declared in suite.yaml.')
    else tierCounts[item.tier] = (tierCounts[item.tier] ?? 0) + 1

    if (typeof item.request !== 'string' || !item.request.trim()) {
      add('empty-request', `Item ${item.id} has an empty request.`, 'Provide a realistic request string.')
    } else {
      const key = normalizeRequest(item.request)
      if (seenRequests.has(key)) add('duplicate-request', `Duplicate request text on ${item.id}.`, 'Make every request distinct.')
      seenRequests.add(key)
      checkPrivateText(`item ${item.id} request`, item.request, add)
    }

    if (typeof item.reason !== 'string' || !item.reason.trim() || /\r|\n/.test(item.reason)) {
      add('invalid-reason', `Item ${item.id} must have a single-line non-empty reason.`, 'Write a concise one-line reason.')
    } else {
      checkPrivateText(`item ${item.id} reason`, item.reason, add)
    }

    if (!expectedLabelSet.has(item.expected)) {
      add('unknown-skill', `Item ${item.id} expects unknown skill ${String(item.expected)}.`, 'Use a registered standalone bstack skill or none.')
    }
    if (!['direct', 'near-miss', 'no-skill'].includes(item.category)) {
      add('invalid-category', `Item ${item.id} has invalid category ${String(item.category)}.`, 'Use direct, near-miss or no-skill.')
    }
    if (item.category === 'near-miss') nearMissCount++
    if (item.expected === 'none') noSkillCount++
    if (item.nearMiss !== undefined) {
      if (!Array.isArray(item.nearMiss) || item.nearMiss.some(s => !expectedLabelSet.has(s))) {
        add('invalid-near-miss', `Item ${item.id} has invalid nearMiss entries.`, 'List only valid skill labels or none.')
      }
    }

    const inTrain = trainSet.has(item.id)
    const inHeldOut = heldOutSet.has(item.id)
    if (!inTrain && !inHeldOut) {
      add('split-missing-item', `Item ${item.id} is absent from split.yaml.`, 'Run eval-routing freeze to update split.yaml.')
    } else if (countsByLabel.has(item.expected)) {
      const bucket = countsByLabel.get(item.expected)!
      if (inTrain) bucket.train++
      else bucket.heldOut++
      const tlKey = `${item.tier}:${item.expected}`
      const tlBucket = countsByTierLabel.get(tlKey) ?? { train: 0, heldOut: 0 }
      if (inTrain) tlBucket.train++
      else tlBucket.heldOut++
      countsByTierLabel.set(tlKey, tlBucket)
    }
  }

  for (const id of [...trainSet, ...heldOutSet]) {
    if (!seenIds.has(id)) add('split-unknown-item', `split.yaml references unknown item id ${id}.`, 'Re-freeze split.yaml from items.jsonl.')
  }

  for (const label of expectedLabels) {
    const bucket = countsByLabel.get(label)!
    if (bucket.train + bucket.heldOut === 0) {
      add('missing-skill-coverage', `No scored items cover label ${label}.`, `Add scored items for ${label}.`)
    } else if (bucket.train === 0 || bucket.heldOut === 0) {
      add('unstratified-split', `Label ${label} must appear in both train (${bucket.train}) and heldOut (${bucket.heldOut}).`, 'Include at least two items per label and re-freeze split.yaml.')
    }
  }

  for (const [tlKey, bucket] of countsByTierLabel) {
    if (bucket.train + bucket.heldOut >= 2 && (bucket.train === 0 || bucket.heldOut === 0)) {
      add('unstratified-tier-split', `Tier/label ${tlKey} must appear in both train and heldOut.`, 'Re-freeze split.yaml stratified by tier and expected.')
    }
  }

  if (nearMissCount === 0) add('missing-near-miss', 'Suite has no near-miss items.', 'Add near-miss pairs between similar skills.')
  if (noSkillCount === 0) add('missing-no-skill', 'Suite has no requests routed to none.', 'Add realistic requests that should route to no skill.')

  if (typeof split.seed === 'string' && split.seed.trim() && split.seed !== 'unfrozen' && typeof split.heldOutRatio === 'number' && split.heldOutRatio > 0 && split.heldOutRatio < 1) {
    const batches = Array.isArray(split.appended) ? split.appended : []
    const appendedIds = new Set(batches.flatMap(batch => (Array.isArray(batch?.items) ? batch.items : [])))
    let expectedSplit = computeStratifiedSplit(items.filter(item => !appendedIds.has(item.id)), split.seed, split.heldOutRatio)
    const placed = new Set([...expectedSplit.train, ...expectedSplit.heldOut])
    for (const batch of batches) {
      for (const id of Array.isArray(batch?.items) ? batch.items : []) placed.add(id)
      expectedSplit = computeStratifiedSplit(items.filter(item => placed.has(item.id)), split.seed, split.heldOutRatio, expectedSplit)
    }
    const actualTrain = [...trainSet].sort()
    const actualHeldOut = [...heldOutSet].sort()
    if (JSON.stringify(actualTrain) !== JSON.stringify(expectedSplit.train) || JSON.stringify(actualHeldOut) !== JSON.stringify(expectedSplit.heldOut)) {
      add('split-mismatch', `split.yaml does not match the deterministic stratified split for seed ${split.seed}.`, 'Run eval-routing freeze to restore the deterministic split.')
    }
  }

  const ambiguous = Array.isArray(suite.ambiguous) ? suite.ambiguous : []
  const ambiguousIds = new Set<string>()
  for (const entry of ambiguous) {
    if (!entry || typeof entry.id !== 'string' || !entry.id.trim()) {
      add('invalid-ambiguous', 'Ambiguous entry is missing id.', 'Provide a unique id.')
      continue
    }
    if (seenIds.has(entry.id) || ambiguousIds.has(entry.id)) {
      add('ambiguous-id-collision', `Ambiguous item ${entry.id} collides with another id.`, 'Keep ambiguous items excluded from scored items.')
    }
    ambiguousIds.add(entry.id)
    if (typeof entry.request !== 'string' || !entry.request.trim()) {
      add('invalid-ambiguous', `Ambiguous item ${entry.id} has an empty request.`, 'Provide the request text.')
    } else {
      const key = normalizeRequest(entry.request)
      if (seenRequests.has(key)) add('duplicate-request', `Ambiguous item ${entry.id} duplicates another request.`, 'Remove duplicate request text.')
      seenRequests.add(key)
      checkPrivateText(`ambiguous ${entry.id} request`, entry.request, add)
    }
    if (!Array.isArray(entry.candidates) || entry.candidates.length < 2 || entry.candidates.some(c => !expectedLabelSet.has(c))) {
      add('invalid-ambiguous', `Ambiguous item ${entry.id} must list at least two valid candidate skills.`, 'Provide valid candidate skill names.')
    }
    if (!expectedLabelSet.has(entry.recommendation)) {
      add('invalid-ambiguous', `Ambiguous item ${entry.id} has invalid recommendation ${String(entry.recommendation)}.`, 'Recommend one valid skill or none.')
    }
    if (typeof entry.reason !== 'string' || !entry.reason.trim()) {
      add('invalid-ambiguous', `Ambiguous item ${entry.id} is missing a reason.`, 'Explain why the item stays ambiguous.')
    } else {
      checkPrivateText(`ambiguous ${entry.id} reason`, entry.reason, add)
    }
  }

  if (blind.schemaVersion !== 1) add('blind-schema-version', 'blind.schemaVersion must be 1.', 'Set schemaVersion to 1.')
  if (blind.evalSetVersion !== suite.version) {
    add('blind-version-mismatch', `blind.evalSetVersion (${blind.evalSetVersion}) does not match suite.version (${suite.version}).`, 'Keep blind audit synced with suite version.')
  }
  if (typeof blind.labellerModel !== 'string' || !blind.labellerModel.trim()) {
    add('blind-missing-model', 'blind.labellerModel must be non-empty.', 'Record the second labeller model.')
  }
  if (typeof blind.labellerModelFamily !== 'string' || !blind.labellerModelFamily.trim()) {
    add('blind-missing-family', 'blind.labellerModelFamily must be non-empty.', 'Record the second labeller model family.')
  } else if (
    typeof suite.authorModelFamily === 'string' &&
    blind.labellerModelFamily.trim().toLowerCase() === suite.authorModelFamily.trim().toLowerCase()
  ) {
    add('blind-same-family', `Second labeller family (${blind.labellerModelFamily}) must differ from author family (${suite.authorModelFamily}).`, 'Use a blind second labeller from a different model family.')
  }

  const blindMap = new Map<string, BlindLabelEntry>()
  for (const entry of Array.isArray(blind.labels) ? blind.labels : []) {
    if (!entry || typeof entry.id !== 'string') continue
    if (blindMap.has(entry.id)) add('blind-duplicate-id', `Duplicate blind label for ${entry.id}.`, 'Record one blind label per item.')
    if (!expectedLabelSet.has(entry.label)) add('blind-unknown-label', `Blind label for ${entry.id} is invalid: ${String(entry.label)}.`, 'Use a valid skill label or none.')
    if (typeof entry.reason !== 'string' || !entry.reason.trim()) add('blind-empty-reason', `Blind label for ${entry.id} is missing a reason.`, 'Provide a concise rationale.')
    else checkPrivateText(`blind ${entry.id} reason`, entry.reason, add)
    blindMap.set(entry.id, entry)
  }

  const resolutionMap = new Map<string, BlindResolution>()
  for (const res of Array.isArray(blind.resolutions) ? blind.resolutions : []) {
    if (!res || typeof res.id !== 'string') continue
    if (resolutionMap.has(res.id)) add('duplicate-resolution', `Duplicate disagreement resolution for ${res.id}.`, 'Record one resolution per disagreement.')
    if (typeof res.resolutionReason === 'string') checkPrivateText(`resolution ${res.id}`, res.resolutionReason, add)
    resolutionMap.set(res.id, res)
  }

  let blindAgreed = 0
  let blindDisagreed = 0
  for (const item of items) {
    const entry = blindMap.get(item.id)
    if (!entry) {
      add('missing-blind-label', `Item ${item.id} has no blind second label.`, 'Have the blind second labeller label every item.')
      continue
    }
    if (entry.label === item.expected) blindAgreed++
    else {
      blindDisagreed++
      const resolution = resolutionMap.get(item.id)
      if (!resolution || resolution.finalLabel !== item.expected || !resolution.resolutionReason?.trim()) {
        add('unresolved-disagreement', `Disagreement on ${item.id} (expected ${item.expected}, blind ${entry.label}) lacks a cited resolution.`, 'Resolve every disagreement with a cited reason or move the item to ambiguous.')
      }
    }
  }
  for (const entry of ambiguous) {
    if (!blindMap.has(entry.id)) add('missing-blind-label', `Ambiguous item ${entry.id} has no blind second label.`, 'Retain blind labels for ambiguous items too.')
  }

  return {
    problems,
    summary: {
      version: suite.version,
      seed: split.seed,
      scoredItems: items.length,
      trainItems: trainSet.size,
      heldOutItems: heldOutSet.size,
      ambiguousItems: ambiguous.length,
      nearMissItems: nearMissCount,
      noSkillItems: noSkillCount,
      tierCounts,
      blindAgreed,
      blindDisagreed
    }
  }
}

export async function loadSkillCatalog(skillsDir: string): Promise<{ bstackMode: string; catalog: SkillCatalogEntry[] }> {
  const bstackMode = await readFile(join(skillsDir, 'bstack-mode', 'SKILL.md'), 'utf8')
  const entries = (await readdir(skillsDir, { withFileTypes: true }))
    .filter(entry => entry.isDirectory() && entry.name !== 'bstack-mode')
    .sort((a, b) => a.name.localeCompare(b.name))
  const catalog: SkillCatalogEntry[] = []
  for (const entry of entries) {
    const doc = await readFile(join(skillsDir, entry.name, 'SKILL.md'), 'utf8')
    const frontmatter = doc.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? ''
    const name = frontmatter.match(/^name:\s*(\S+)\s*$/m)?.[1] ?? entry.name
    const description = frontmatter.match(/^description:\s*(.+?)\s*$/m)?.[1] ?? ''
    catalog.push({ name, description })
  }
  return { bstackMode, catalog }
}

export function buildRoutingSystemPrompt(
  bstackMode: string,
  catalog: readonly SkillCatalogEntry[],
  validSkills: readonly string[],
  catalogMode: CatalogMode
) {
  const sections = [
    'You are executing bstack-mode routing for a plain user request.',
    catalogMode === 'with-descriptions'
      ? 'Follow the bstack-mode router document below together with the installed skill descriptions to choose the single best standalone bstack skill, or "none" when no standalone skill matches and control should stay with the calling agent under bstack-mode principles.'
      : 'Follow the bstack-mode router document below to choose the single best standalone bstack skill, or "none" when no standalone skill matches and control should stay with the calling agent under bstack-mode principles.',
    '',
    '=== skills/bstack-mode/SKILL.md ===',
    bstackMode.trim(),
    ''
  ]
  if (catalogMode === 'with-descriptions') {
    const catalogLines = catalog.map(entry => `- ${entry.name}: ${entry.description}`).join('\n')
    sections.push('=== Installed bstack skill descriptions ===', catalogLines, '')
  }
  sections.push(
    '=== Routing output contract ===',
    `Valid values for "skill": ${validSkills.join(', ')}.`,
    'Choose exactly one value from the valid list. Do not invent skill names and do not return "bstack-mode".',
    'Return strictly a JSON object with keys "skill" and "reason" (one concise sentence).'
  )
  return sections.join('\n')
}

function gitMetadata(cwd: string): { commit: string; dirty: boolean } {
  try {
    const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8' }).trim()
    const status = execFileSync('git', ['status', '--porcelain'], { cwd, encoding: 'utf8' }).trim()
    return { commit, dirty: status.length > 0 }
  } catch {
    return { commit: 'unknown', dirty: true }
  }
}

async function detectToolVersion(provider: string): Promise<string> {
  if (provider === 'command') return 'custom-command'
  try {
    const executable = provider === 'codex' ? 'codex' : 'claude'
    const { stdout } = await execFileAsync(executable, ['--version'], { encoding: 'utf8', timeout: 15000 })
    return stdout.trim()
  } catch {
    return 'unknown'
  }
}

async function routeOneClaude(
  systemPrompt: string,
  request: string,
  model: string,
  effort: string,
  schemaJson: string
): Promise<{ skill: string; reason: string }> {
  const args = [
    '--print',
    '--model', model,
    '--effort', effort,
    '--output-format', 'json',
    '--tools', '',
    '--strict-mcp-config',
    '--mcp-config', '{"mcpServers":{}}',
    '--setting-sources', '',
    '--disable-slash-commands',
    '--no-session-persistence',
    '--system-prompt', systemPrompt,
    '--json-schema', schemaJson,
    `User request:\n${request}`
  ]
  const { stdout } = await execFileAsync('claude', args, { encoding: 'utf8', timeout: 120000, maxBuffer: 4 * 1024 * 1024 })
  const envelope = JSON.parse(stdout) as { is_error?: boolean; structured_output?: { skill?: string; reason?: string }; result?: string }
  if (envelope.is_error) throw new Error('Claude CLI returned is_error=true')
  const payload = envelope.structured_output ?? (envelope.result ? JSON.parse(envelope.result) : null)
  if (!payload || typeof payload.skill !== 'string') throw new Error('Claude CLI returned invalid routing payload')
  return { skill: payload.skill.trim(), reason: String(payload.reason ?? '').trim() }
}

async function routeOneCodex(
  systemPrompt: string,
  request: string,
  model: string,
  effort: string,
  schemaPath: string,
  workDir: string
): Promise<{ skill: string; reason: string }> {
  const prompt = `${systemPrompt}\n\nDo not invoke tools, inspect files or run shell commands. Decide solely from the prompt above.\n\nUser request:\n${request}`
  const args = [
    '--no-daemon',
    'exec',
    '--json',
    '--ignore-user-config',
    '--ignore-rules',
    '--skip-git-repo-check',
    '--sandbox', 'read-only',
    '--model', model,
    '-c', `model_reasoning_effort="${effort}"`,
    '--output-schema', schemaPath,
    prompt
  ]
  const { stdout } = await execFileAsync('codex', args, { cwd: workDir, encoding: 'utf8', timeout: 180000, maxBuffer: 4 * 1024 * 1024 })
  let lastText = ''
  for (const line of stdout.split(/\r?\n/)) {
    if (!line.trim().startsWith('{')) continue
    try {
      const event = JSON.parse(line) as { type?: string; item?: { type?: string; text?: string } }
      if (event.type === 'item.completed' && event.item?.type === 'agent_message' && typeof event.item.text === 'string') {
        lastText = event.item.text
      }
    } catch {}
  }
  const payload = JSON.parse(lastText) as { skill?: string; reason?: string }
  if (!payload || typeof payload.skill !== 'string') throw new Error('Codex CLI returned invalid routing payload')
  return { skill: payload.skill.trim(), reason: String(payload.reason ?? '').trim() }
}

async function routeOneCommand(
  executable: string,
  args: readonly string[],
  payload: { systemPrompt: string; request: string; id: string; validSkills: readonly string[] }
): Promise<{ skill: string; reason: string }> {
  if (!executable) throw new Error('--command requires an executable path.')
  const stdout = await new Promise<string>((resolvePromise, rejectPromise) => {
    const child = spawn(executable, [...args], { stdio: ['pipe', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', chunk => { out += chunk })
    child.stderr.on('data', chunk => { err += chunk })
    child.on('error', rejectPromise)
    child.on('close', code => {
      if (code !== 0) rejectPromise(new Error(`Command router exited with code ${code}: ${err}`))
      else resolvePromise(out)
    })
    child.stdin.end(JSON.stringify(payload))
  })
  const parsed = JSON.parse(stdout) as { skill?: string; reason?: string }
  if (!parsed || typeof parsed.skill !== 'string') throw new Error('Command router returned invalid JSON payload')
  return { skill: parsed.skill.trim(), reason: String(parsed.reason ?? '').trim() }
}

async function mapConcurrent<T, R>(items: readonly T[], concurrency: number, worker: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length)
  let next = 0
  async function loop() {
    while (true) {
      const current = next++
      if (current >= items.length) return
      results[current] = await worker(items[current], current)
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, items.length)) }, () => loop()))
  return results
}

function summarizeRuns(runSets: readonly (readonly RoutingPrediction[])[]): AggregateStats {
  const runAccuracies = runSets.map(preds => preds.length ? preds.filter(p => p.correct).length / preds.length : 0)
  const totalPredictions = runSets.reduce((sum, preds) => sum + preds.length, 0)
  const totalCorrect = runSets.reduce((sum, preds) => sum + preds.filter(p => p.correct).length, 0)
  const meanAccuracy = runAccuracies.length ? runAccuracies.reduce((a, b) => a + b, 0) / runAccuracies.length : 0
  const variance = runAccuracies.length
    ? runAccuracies.reduce((sum, acc) => sum + (acc - meanAccuracy) ** 2, 0) / runAccuracies.length
    : 0
  return {
    totalPredictions,
    totalCorrect,
    accuracy: totalPredictions ? totalCorrect / totalPredictions : 0,
    runAccuracies,
    minAccuracy: runAccuracies.length ? Math.min(...runAccuracies) : 0,
    maxAccuracy: runAccuracies.length ? Math.max(...runAccuracies) : 0,
    meanAccuracy,
    stddevAccuracy: Math.sqrt(variance)
  }
}

export type RunEvalOptions = {
  suiteDir: string
  skillsDir: string
  split: 'all' | SplitName
  tier: 'all' | TierName
  catalogMode: CatalogMode
  provider: 'claude' | 'codex' | 'command'
  model: string
  effort: string
  command?: string
  commandArgs?: readonly string[]
  repeat: number
  concurrency: number
  outputPath?: string
  cwd: string
}

export async function runRoutingEval(opts: RunEvalOptions): Promise<RoutingRunReport> {
  const { suite, items, split, evalSetHash } = await loadSuiteFiles(opts.suiteDir)
  const { bstackMode, catalog } = await loadSkillCatalog(opts.skillsDir)
  const validSkills = [...catalog.map(entry => entry.name), 'none']
  const validSet = new Set(validSkills)
  const systemPrompt = buildRoutingSystemPrompt(bstackMode, catalog, validSkills, opts.catalogMode)
  const trainSet = new Set(split.train)
  const heldOutSet = new Set(split.heldOut)
  const selectedItems = items.filter(item => {
    const splitMatch = opts.split === 'all' || (opts.split === 'train' ? trainSet.has(item.id) : heldOutSet.has(item.id))
    const tierMatch = opts.tier === 'all' || item.tier === opts.tier
    return splitMatch && tierMatch
  })
  const schemaJson = JSON.stringify({
    type: 'object',
    properties: {
      skill: { type: 'string', enum: validSkills },
      reason: { type: 'string' }
    },
    required: ['skill', 'reason'],
    additionalProperties: false
  })
  const startedAt = new Date().toISOString()
  const toolVersion = await detectToolVersion(opts.provider)
  const gitInfo = gitMetadata(opts.cwd)

  let tempDir: string | null = null
  let schemaPath = ''
  if (opts.provider === 'codex') {
    tempDir = await mkdtemp(join(tmpdir(), 'bstack-routing-'))
    schemaPath = join(tempDir, 'schema.json')
    await writeFile(schemaPath, schemaJson + '\n')
  }

  const runs: RoutingRunReport['runs'] = []
  const confusionMatrix: Record<string, Record<string, number>> = {}
  const perSkillCounts: Record<string, { total: number; correct: number }> = {}
  const misroutes: RoutingMisroute[] = []

  try {
    for (let runIndex = 1; runIndex <= opts.repeat; runIndex++) {
      const predictions = await mapConcurrent(selectedItems, opts.concurrency, async item => {
        let routed: { skill: string; reason: string }
        if (opts.provider === 'claude') {
          routed = await routeOneClaude(systemPrompt, item.request, opts.model, opts.effort, schemaJson)
        } else if (opts.provider === 'codex') {
          routed = await routeOneCodex(systemPrompt, item.request, opts.model, opts.effort, schemaPath, tempDir!)
        } else {
          routed = await routeOneCommand(opts.command ?? '', opts.commandArgs ?? [], {
            systemPrompt,
            request: item.request,
            id: item.id,
            validSkills
          })
        }
        const normalized = routed.skill.replace(/^\//, '').split(/\s+/)[0]
        const predicted = validSet.has(normalized) ? normalized : `invalid:${normalized}`
        return { id: item.id, tier: item.tier, expected: item.expected, predicted, correct: predicted === item.expected, reason: routed.reason }
      })

      let correctCount = 0
      predictions.forEach((prediction, idx) => {
        const item = selectedItems[idx]
        if (prediction.correct) correctCount++
        else {
          misroutes.push({
            run: runIndex,
            id: item.id,
            tier: item.tier,
            request: item.request,
            expected: item.expected,
            predicted: prediction.predicted,
            expectedReason: item.reason,
            predictedReason: prediction.reason
          })
        }
        perSkillCounts[item.expected] ??= { total: 0, correct: 0 }
        perSkillCounts[item.expected].total++
        if (prediction.correct) perSkillCounts[item.expected].correct++
        confusionMatrix[item.expected] ??= {}
        confusionMatrix[item.expected][prediction.predicted] = (confusionMatrix[item.expected][prediction.predicted] ?? 0) + 1
      })

      runs.push({
        run: runIndex,
        total: predictions.length,
        correct: correctCount,
        accuracy: predictions.length ? correctCount / predictions.length : 0,
        predictions
      })
    }
  } finally {
    if (tempDir) await rm(tempDir, { recursive: true, force: true })
  }

  const allRunPreds = runs.map(r => r.predictions)
  const summary = summarizeRuns(allRunPreds)
  const tiersPresent = [...new Set(selectedItems.map(item => item.tier))].sort()
  const byTier: Record<string, AggregateStats> = {}
  for (const tierName of tiersPresent) {
    byTier[tierName] = summarizeRuns(allRunPreds.map(preds => preds.filter(p => p.tier === tierName)))
  }

  const perSkill: Record<string, PerSkillMetric> = {}
  for (const label of Object.keys(perSkillCounts).sort()) {
    const { total, correct } = perSkillCounts[label]
    perSkill[label] = { total, correct, accuracy: total ? correct / total : 0 }
  }

  const report: RoutingRunReport = {
    schemaVersion: 1,
    evalSetVersion: suite.version,
    evalSetHash,
    commit: gitInfo.commit,
    dirty: gitInfo.dirty,
    bstackModeHash: sha256(bstackMode),
    descriptionsHash: sha256(JSON.stringify(catalog)),
    provider: opts.provider,
    model: opts.model,
    effort: opts.effort,
    catalogMode: opts.catalogMode,
    toolVersion,
    startedAt,
    finishedAt: new Date().toISOString(),
    split: opts.split,
    tier: opts.tier,
    repeat: opts.repeat,
    itemCount: selectedItems.length,
    summary,
    byTier,
    perSkill,
    confusionMatrix,
    misroutes,
    runs
  }

  if (opts.outputPath) {
    const resolved = resolve(opts.cwd, opts.outputPath)
    await mkdir(dirname(resolved), { recursive: true })
    await writeFile(resolved, JSON.stringify(report, null, 2) + '\n')
  }

  return report
}
