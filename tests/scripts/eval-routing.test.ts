import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'
import { emptyRepo, git } from './discovery-fixture.ts'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const script = join(root, 'scripts', 'eval-routing.ts')
const skillsFile = join(root, 'runtime', 'skills.json')
const registeredSkills = Object.keys(JSON.parse(await readFile(skillsFile, 'utf8')))
  .filter(name => name !== 'bstack-mode')
  .sort()
const validLabels = [...registeredSkills, 'none']

type FixtureItem = {
  id: string
  tier: 'standard' | 'hard'
  request: string
  expected: string
  reason: string
  category: 'direct' | 'near-miss' | 'no-skill'
  nearMiss?: string[]
}

type FixtureSuite = {
  schemaVersion: number
  name: string
  version: string
  description: string
  authorModelFamily: string
  itemsFile: string
  splitFile: string
  blindLabelsFile: string
  tiers: ('standard' | 'hard')[]
  skills: string[]
  ambiguous: {
    id: string
    tier: 'standard' | 'hard'
    request: string
    candidates: string[]
    authorLabel: string
    blindLabel: string
    recommendation: string
    reason: string
  }[]
}

type FixtureSplit = {
  schemaVersion: number
  evalSetVersion: string
  seed: string
  heldOutRatio: number
  stratifiedBy: string[]
  train: string[]
  heldOut: string[]
}

type FixtureBlind = {
  schemaVersion: number
  evalSetVersion: string
  labellerModel: string
  labellerModelFamily: string
  labels: { id: string; label: string; reason: string }[]
  resolutions: {
    id: string
    authorLabel: string
    blindLabel: string
    finalLabel: string
    resolutionReason: string
  }[]
}

function splitFor(items: { id: string; tier: string; expected: string }[], seed: string, ratio: number) {
  const train: string[] = []
  const heldOut: string[] = []
  const groups = new Map<string, { id: string; tier: string; expected: string }[]>()
  for (const item of items) {
    const key = `${item.tier}:${item.expected}`
    const list = groups.get(key) ?? []
    list.push(item)
    groups.set(key, list)
  }
  for (const key of [...groups.keys()].sort()) {
    const ordered = [...groups.get(key)!].sort((a, b) => {
      const ha = createHash('sha256').update(`${seed}:${a.id}`).digest('hex')
      const hb = createHash('sha256').update(`${seed}:${b.id}`).digest('hex')
      return ha.localeCompare(hb) || a.id.localeCompare(b.id)
    })
    const heldOutCount = Math.max(1, Math.min(ordered.length - 1, Math.round(ordered.length * ratio)))
    ordered.forEach((item, index) => {
      if (index < heldOutCount) heldOut.push(item.id)
      else train.push(item.id)
    })
  }
  return { train: train.sort(), heldOut: heldOut.sort() }
}

function buildValidFixture(seed = 'fixture-seed-2026', ratio = 0.35): {
  suite: FixtureSuite
  items: FixtureItem[]
  split: FixtureSplit
  blind: FixtureBlind
} {
  const items: FixtureItem[] = []
  let counter = 1
  for (const skill of registeredSkills) {
    for (let i = 0; i < 6; i++) {
      const id = `fx-${String(counter++).padStart(3, '0')}`
      const isNearMiss = i >= 4
      const other = registeredSkills[(registeredSkills.indexOf(skill) + 1) % registeredSkills.length]
      items.push({
        id,
        tier: 'standard',
        request: `Generic fixture request ${id} targeting ${skill} variant ${i}`,
        expected: skill,
        reason: `Matches ${skill} boundary in standard fixture case ${i}.`,
        category: isNearMiss ? 'near-miss' : 'direct',
        ...(isNearMiss ? { nearMiss: [other] } : {})
      })
    }
    for (let i = 0; i < 2; i++) {
      const id = `fxh-${String(counter++).padStart(3, '0')}`
      const other = registeredSkills[(registeredSkills.indexOf(skill) + 2) % registeredSkills.length]
      items.push({
        id,
        tier: 'hard',
        request: `Indirect hard fixture request ${id} targeting ${skill} variant ${i}`,
        expected: skill,
        reason: `Matches ${skill} boundary in hard fixture case ${i}.`,
        category: 'near-miss',
        nearMiss: [other]
      })
    }
  }
  for (let i = 0; i < 10; i++) {
    const id = `fx-${String(counter++).padStart(3, '0')}`
    items.push({
      id,
      tier: 'standard',
      request: `Direct standard coding task ${id} with no standalone skill needed`,
      expected: 'none',
      reason: 'Direct implementation request stays on calling agent.',
      category: 'no-skill',
      nearMiss: [registeredSkills[i % registeredSkills.length]]
    })
  }
  for (let i = 0; i < 6; i++) {
    const id = `fxh-${String(counter++).padStart(3, '0')}`
    items.push({
      id,
      tier: 'hard',
      request: `Direct hard keyword-trap task ${id} with no standalone skill needed`,
      expected: 'none',
      reason: 'Keyword-trap direct task stays on calling agent.',
      category: 'no-skill',
      nearMiss: [registeredSkills[i % registeredSkills.length]]
    })
  }
  const { train, heldOut } = splitFor(items, seed, ratio)
  const ambiguous = [
    {
      id: 'fx-amb-001',
      tier: 'standard' as const,
      request: 'Ambiguous request between two skills in fixture',
      candidates: ['how', 'teach'],
      authorLabel: 'how',
      blindLabel: 'teach',
      recommendation: 'how',
      reason: 'Could ask for mechanics alone or mechanics plus motive.'
    }
  ]
  const labels = items.map((item, index) => ({
    id: item.id,
    label: index === 0 ? 'none' : item.expected,
    reason: `Blind labeller rationale for ${item.id}.`
  }))
  labels.push({ id: ambiguous[0].id, label: ambiguous[0].blindLabel, reason: 'Blind labeller picked teach.' })
  const resolutions = [
    {
      id: items[0].id,
      authorLabel: items[0].expected,
      blindLabel: 'none',
      finalLabel: items[0].expected,
      resolutionReason: `Cited skills/${items[0].expected}/SKILL.md scope confirming this request matches ${items[0].expected}.`
    }
  ]
  return {
    suite: {
      schemaVersion: 1,
      name: 'bstack-routing',
      version: '1.0.0',
      description: 'Fixture routing eval suite.',
      authorModelFamily: 'gemini',
      itemsFile: 'items.jsonl',
      splitFile: 'split.yaml',
      blindLabelsFile: 'blind-labels.json',
      tiers: ['standard', 'hard'],
      skills: validLabels,
      ambiguous
    },
    items,
    split: {
      schemaVersion: 1,
      evalSetVersion: '1.0.0',
      seed,
      heldOutRatio: ratio,
      stratifiedBy: ['tier', 'expected'],
      train,
      heldOut
    },
    blind: {
      schemaVersion: 1,
      evalSetVersion: '1.0.0',
      labellerModel: 'gpt-6.1-sol',
      labellerModelFamily: 'openai',
      labels,
      resolutions
    }
  }
}

async function writeSuite(
  repo: string,
  fixture: ReturnType<typeof buildValidFixture>
) {
  const dir = join(repo, 'suite')
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'suite.yaml'), stringifyYaml(fixture.suite))
  await writeFile(join(dir, 'items.jsonl'), fixture.items.map(item => JSON.stringify(item)).join('\n') + '\n')
  await writeFile(join(dir, 'split.yaml'), stringifyYaml(fixture.split))
  await writeFile(join(dir, 'blind-labels.json'), JSON.stringify(fixture.blind, null, 2) + '\n')
  await writeFile(join(dir, 'CHANGELOG.md'), '# Changelog\n\n## 1.0.0\n\nInitial fixture suite.\n')
  return dir
}

function invoke(args: readonly string[], cwd = root) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
  let parsed: Record<string, unknown> | null = null
  try {
    parsed = JSON.parse(result.stdout)
  } catch {}
  return { status: result.status, stdout: result.stdout, stderr: result.stderr, parsed }
}

test('check passes on a valid suite.yaml, items.jsonl, split.yaml and blind-labels.json', async t => {
  const { repo } = await emptyRepo(t)
  const dir = await writeSuite(repo, buildValidFixture())
  const result = invoke(['check', '--suite-dir', dir, '--skills-file', skillsFile, '--json'])
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.equal(result.parsed?.status, 'passed')
  assert.deepEqual(result.parsed?.problems, [])
})

test('check rejects fewer than 150 items, missing skill, tampered split, same-family blind labels and private data', async t => {
  const { repo } = await emptyRepo(t)
  const fixture = buildValidFixture()
  fixture.items = fixture.items.slice(0, 140)
  const moved = fixture.split.train[0]
  fixture.split.train = fixture.split.train.slice(1)
  fixture.split.heldOut = [...fixture.split.heldOut, moved].sort()
  fixture.items[1].request = 'Audit /home/alice/private-repo and email alice@corp.internal'
  fixture.blind.labellerModelFamily = fixture.suite.authorModelFamily
  fixture.blind.resolutions = []
  const dir = await writeSuite(repo, fixture)
  const result = invoke(['check', '--suite-dir', dir, '--skills-file', skillsFile, '--json'])
  assert.equal(result.status, 1)
  const codes = new Set((result.parsed?.problems as { code: string }[]).map(p => p.code))
  assert.ok(codes.has('min-items'))
  assert.ok(codes.has('split-mismatch'))
  assert.ok(codes.has('private-data'))
  assert.ok(codes.has('blind-same-family'))
  assert.ok(codes.has('unresolved-disagreement'))
})

test('freeze deterministically writes split.yaml stratified by tier and label and passes check', async t => {
  const { repo } = await emptyRepo(t)
  const fixture = buildValidFixture('seed-alpha', 0.35)
  fixture.split.train = fixture.items.map(i => i.id)
  fixture.split.heldOut = []
  const dir = await writeSuite(repo, fixture)
  const frozen = invoke(['freeze', '--suite-dir', dir, '--seed', 'seed-beta', '--held-out-ratio', '0.35', '--json'])
  assert.equal(frozen.status, 0, frozen.stdout + frozen.stderr)
  const checked = invoke(['check', '--suite-dir', dir, '--skills-file', skillsFile, '--json'])
  assert.equal(checked.status, 0, checked.stdout + checked.stderr)
  const updatedSplit = parseYaml(await readFile(join(dir, 'split.yaml'), 'utf8')) as FixtureSplit
  assert.equal(updatedSplit.seed, 'seed-beta')
  const heldOutSet = new Set(updatedSplit.heldOut)
  for (const tier of ['standard', 'hard'] as const) {
    for (const label of validLabels) {
      const group = fixture.items.filter(item => item.tier === tier && item.expected === label)
      assert.ok(group.some(item => !heldOutSet.has(item.id)), `train missing ${tier}:${label}`)
      assert.ok(group.some(item => heldOutSet.has(item.id)), `heldOut missing ${tier}:${label}`)
    }
  }
})

test('freeze keeps every recorded split assignment and places only new items by the seeded hash within their stratum', async t => {
  const suiteDir = join(root, 'tests', 'eval', 'routing')
  const appendedIds = ['rt-209', 'rt-210', 'hd-070']
  const added: FixtureItem[] = [
    { id: 'rt-209', tier: 'standard', request: 'Appended architecture request.', expected: 'architecture', reason: 'Appended architecture item.', category: 'near-miss', nearMiss: ['repo-audit', 'none'] },
    { id: 'rt-210', tier: 'standard', request: 'Appended no-skill request.', expected: 'none', reason: 'Appended no-skill item.', category: 'no-skill', nearMiss: ['architecture'] },
    { id: 'hd-070', tier: 'hard', request: 'Appended optimize-audit request.', expected: 'optimize-audit', reason: 'Appended optimize-audit item.', category: 'near-miss', nearMiss: ['none'] }
  ]
  const suiteRaw = await readFile(join(suiteDir, 'suite.yaml'), 'utf8')
  const baseItems = (await readFile(join(suiteDir, 'items.jsonl'), 'utf8'))
    .split('\n')
    .filter(Boolean)
    .map(line => JSON.parse(line) as FixtureItem)
    .filter(item => !appendedIds.includes(item.id))
  const recorded = parseYaml(await readFile(join(suiteDir, 'split.yaml'), 'utf8')) as FixtureSplit
  const baseSplit: FixtureSplit = {
    schemaVersion: 1,
    evalSetVersion: recorded.evalSetVersion,
    seed: recorded.seed,
    heldOutRatio: recorded.heldOutRatio,
    stratifiedBy: recorded.stratifiedBy,
    train: recorded.train.filter(id => !appendedIds.includes(id)),
    heldOut: recorded.heldOut.filter(id => !appendedIds.includes(id))
  }
  assert.ok(baseSplit.train.includes('rt-015'))
  assert.ok(baseSplit.heldOut.includes('rt-168'))

  const frozenSplits: FixtureSplit[] = []
  for (const name of ['first', 'second']) {
    const { repo } = await emptyRepo(t)
    const dir = join(repo, name)
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'suite.yaml'), suiteRaw)
    await writeFile(join(dir, 'items.jsonl'), [...baseItems, ...added].map(item => JSON.stringify(item)).join('\n') + '\n')
    await writeFile(join(dir, 'split.yaml'), stringifyYaml(baseSplit))
    const frozen = invoke(['freeze', '--suite-dir', dir, '--seed', baseSplit.seed, '--held-out-ratio', String(baseSplit.heldOutRatio), '--json'])
    assert.equal(frozen.status, 0, frozen.stdout + frozen.stderr)
    frozenSplits.push(parseYaml(await readFile(join(dir, 'split.yaml'), 'utf8')) as FixtureSplit)
  }
  const [frozen, again] = frozenSplits
  assert.deepEqual(again, frozen)

  const trainSet = new Set(frozen.train)
  const heldOutSet = new Set(frozen.heldOut)
  assert.ok(trainSet.has('rt-015'), 'rt-015 must stay in train')
  assert.ok(heldOutSet.has('rt-168'), 'rt-168 must stay in heldOut')
  for (const id of baseSplit.train) assert.ok(trainSet.has(id), `${id} moved out of train`)
  for (const id of baseSplit.heldOut) assert.ok(heldOutSet.has(id), `${id} moved out of heldOut`)

  const baseHeldOut = new Set(baseSplit.heldOut)
  for (const item of added) {
    const stratum = baseItems.filter(other => other.tier === item.tier && other.expected === item.expected)
    const newcomers = added
      .filter(other => other.tier === item.tier && other.expected === item.expected)
      .sort((a, b) => createHash('sha256').update(`${baseSplit.seed}:${a.id}`).digest('hex').localeCompare(createHash('sha256').update(`${baseSplit.seed}:${b.id}`).digest('hex')))
    const total = stratum.length + newcomers.length
    const target = total < 2 ? 0 : Math.max(1, Math.min(total - 1, Math.round(total * baseSplit.heldOutRatio)))
    const room = Math.max(0, Math.min(newcomers.length, target - stratum.filter(other => baseHeldOut.has(other.id)).length))
    const expectHeldOut = newcomers.findIndex(other => other.id === item.id) < room
    assert.equal(heldOutSet.has(item.id), expectHeldOut, `${item.id} placement`)
    assert.equal(trainSet.has(item.id), !expectHeldOut, `${item.id} placement`)
  }
})

test('check rejects a moved recorded item and a moved appended item', async t => {
  const suiteDir = join(root, 'tests', 'eval', 'routing')
  for (const [id, from, to] of [['rt-015', 'train', 'heldOut'], ['rt-209', 'heldOut', 'train']] as const) {
    const { repo } = await emptyRepo(t)
    const dir = join(repo, id)
    await mkdir(dir, { recursive: true })
    for (const file of ['suite.yaml', 'items.jsonl', 'blind-labels.json']) {
      await writeFile(join(dir, file), await readFile(join(suiteDir, file), 'utf8'))
    }
    const split = parseYaml(await readFile(join(suiteDir, 'split.yaml'), 'utf8')) as FixtureSplit
    assert.ok(split[from].includes(id))
    split[from] = split[from].filter(other => other !== id)
    split[to] = [...split[to], id].sort()
    await writeFile(join(dir, 'split.yaml'), stringifyYaml(split))
    const result = invoke(['check', '--suite-dir', dir, '--skills-file', skillsFile, '--json'])
    assert.equal(result.status, 1, result.stdout + result.stderr)
    const codes = new Set((result.parsed?.problems as { code: string }[]).map(p => p.code))
    assert.ok(codes.has('split-mismatch'), `${id} move must be flagged`)
  }
})

test('run executes routing across repeats and reports overall, byTier, perSkill, confusionMatrix and misroutes', async t => {
  const { repo } = await emptyRepo(t)
  const fixture = buildValidFixture('run-seed', 0.35)
  const dir = await writeSuite(repo, fixture)
  git(repo, 'add', '.')
  git(repo, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'base')
  const heldOutSet = new Set(fixture.split.heldOut)
  const heldOut = fixture.items.filter(item => heldOutSet.has(item.id))
  const misroutedItem = heldOut.find(item => item.tier === 'hard')!
  const routerPath = join(repo, 'fake-router.mjs')
  await writeFile(routerPath, [
    "import { readFileSync } from 'node:fs'",
    "const payload = JSON.parse(readFileSync(0, 'utf8'))",
    "if (!payload.systemPrompt.includes('Route to the right skill')) process.exit(2)",
    "if ('expected' in payload) process.exit(4)",
    `const wrongId = ${JSON.stringify(misroutedItem.id)}`,
    `const wrongTarget = ${JSON.stringify(misroutedItem.expected === 'none' ? 'repo-audit' : 'none')}`,
    "const matched = payload.request.match(/targeting ([a-z-]+) variant/)?.[1] ?? 'none'",
    "const skill = payload.id === wrongId ? wrongTarget : matched",
    "process.stdout.write(JSON.stringify({ skill, reason: 'fixture router decision' }))"
  ].join('\n') + '\n')
  const outputPath = join(repo, 'baselines', 'fixture-run', 'summary.json')
  const result = invoke([
    'run',
    '--suite-dir', dir,
    '--skills-dir', join(root, 'skills'),
    '--split', 'held-out',
    '--provider', 'command',
    '--command', process.execPath,
    '--command-arg', routerPath,
    '--model', 'fixture-model',
    '--repeat', '2',
    '--concurrency', '2',
    '--output', outputPath,
    '--json'
  ], repo)
  assert.equal(result.status, 0, result.stdout + result.stderr)
  const report = JSON.parse(await readFile(outputPath, 'utf8'))
  assert.equal(report.schemaVersion, 1)
  assert.equal(report.evalSetVersion, '1.0.0')
  assert.equal(report.model, 'fixture-model')
  assert.equal(report.split, 'held-out')
  assert.equal(report.repeat, 2)
  assert.match(report.commit, /^[0-9a-f]{40}$/)
  assert.equal(report.summary.totalPredictions, heldOut.length * 2)
  assert.equal(report.summary.totalCorrect, (heldOut.length - 1) * 2)
  assert.equal(report.byTier.standard.accuracy, 1)
  assert.ok(report.byTier.hard.accuracy < 1)
  assert.equal(report.misroutes.length, 2)
  assert.equal(report.misroutes[0].id, misroutedItem.id)
  assert.equal(report.confusionMatrix[misroutedItem.expected][report.misroutes[0].predicted], 2)
})

test('checked-in routing eval suite passes format, split and blind-label validation', () => {
  const result = invoke(['check', '--suite-dir', join(root, 'tests', 'eval', 'routing'), '--skills-file', skillsFile, '--json'])
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.equal(result.parsed?.status, 'passed')
  assert.deepEqual(result.parsed?.problems, [])
  const data = result.parsed?.data as { scoredItems: number; trainItems: number; heldOutItems: number }
  assert.ok(data.scoredItems >= 150)
  assert.ok(data.trainItems > 0 && data.heldOutItems > 0)
})
