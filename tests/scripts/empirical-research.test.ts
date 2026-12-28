import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (path: string) => readFile(join(root, path), 'utf8')

test('empirical-research passes package check and bundles writing and principle references', async () => {
  const checked = spawnSync(
    process.execPath,
    [join(root, 'scripts/check-package.mjs'), '--skill', join(root, 'skills/empirical-research')],
    { encoding: 'utf8' }
  )
  assert.equal(checked.status, 0, checked.stdout + checked.stderr)

  const [explainSkill, explainRuntime, attackSkill, attackRuntime] = await Promise.all([
    read('skills/empirical-research/references/principles/explain-the-number.md'),
    read('runtime/references/principles/explain-the-number.md'),
    read('skills/empirical-research/references/principles/attack-the-premise.md'),
    read('runtime/references/principles/attack-the-premise.md')
  ])
  assert.equal(explainSkill, explainRuntime)
  assert.equal(attackSkill, attackRuntime)
})

test('empirical-research is model-invocable, strictly read-only, checks local skills and principles, and runs kit-free scratch probes', async () => {
  const skill = await read('skills/empirical-research/SKILL.md')
  assert.doesNotMatch(skill, /disable-model-invocation:\s*true/)
  assert.match(skill, /strictly read-only to the target repo/i)
  assert.match(skill, /git -C <target> rev-parse HEAD/)
  assert.match(skill, /git -C <target> status --porcelain --ignored/)
  assert.match(skill, /\.agents\/skills\//)
  assert.match(skill, /\.claude\/skills\//)
  assert.match(skill, /VISION\.md/)
  assert.match(skill, /CODING_STANDARDS\.md/)
  assert.match(skill, /without requiring an applied `verify-<app>` kit|An applied `verify-<app>` kit is not required/i)
  assert.match(skill, /references\/empirical-research\.md/)
  assert.match(skill, /references\/principles\/explain-the-number\.md/)
  assert.match(skill, /references\/principles\/attack-the-premise\.md/)
  assert.match(skill, /`aligns`.*`aligns with changes`.*`conflicts`.*`unproven`/)

  const policy = await read('skills/empirical-research/agents/openai.yaml')
  assert.match(policy, /allow_implicit_invocation:\s*true/)
})

test('bstack-mode, review-blocking, and design integrate empirical-research and project-local skills', async () => {
  const [router, blocking, designSkill, designInterview] = await Promise.all([
    read('skills/bstack-mode/SKILL.md'),
    read('docs/review-blocking.md'),
    read('skills/design/SKILL.md'),
    read('skills/design/references/interview-and-research.md')
  ])

  assert.match(router, /\| `\/empirical-research` \| `model` \|/)
  assert.match(blocking, /Strictly read-only skills \([^)]*`empirical-research`[^)]*\)/)
  assert.match(designSkill, /project-local skills under `\.agents\/skills\/`/)
  assert.match(designSkill, /`\/empirical-research`/)
  assert.match(designInterview, /`\.agents\/skills\/`/)
  assert.match(designInterview, /`\/empirical-research`/)
})
