import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'

const read = (path: string) => readFile(new URL(`../../${path}`, import.meta.url), 'utf8')

test('mutation-pruning reference is pointed to from Step M7, Load when and testing.md', async () => {
  const skill = await read('skills/verification/SKILL.md')
  const step = skill.slice(skill.indexOf('### Step M7'), skill.indexOf('### Step M8'))
  assert.match(step, /references\/mutation-pruning\.md/)
  assert.match(skill.slice(skill.indexOf('## Load when')), /\| `references\/mutation-pruning\.md` \|/)
  assert.match(await read('skills/verification/references/testing.md'), /mutation-pruning reference/)
  assert.ok(existsSync(new URL('../../skills/verification/references/mutation-pruning.md', import.meta.url)))
})

test('mutation-pruning is advisory and exempts security, auth and compliance tests', async () => {
  const text = await read('skills/verification/references/mutation-pruning.md')
  assert.match(text, /never deletes, rewrites or edits a test itself/)
  assert.match(text, /security, authentication, authorization and compliance test/)
})

test('optimize-audit metrics carry the USE checklist and hill-climb proposes a regression check', async () => {
  const metrics = await read('skills/optimize-audit/references/metric-options.md')
  for (const heading of ['## USE checklist', '## Worst-case user latency targets', '## Hard physical limits']) assert.ok(metrics.includes(heading), heading)
  for (const term of ['100 ms', 'Zero idle polling', 'backpressure', 'stale responses']) assert.ok(metrics.includes(term), term)
  const climb = await read('skills/hill-climb/SKILL.md')
  const step = climb.slice(climb.indexOf('### Step 4'))
  assert.match(step, /permanent benchmark regression check/)
})
