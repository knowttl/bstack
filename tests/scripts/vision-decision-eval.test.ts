import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (path: string) => readFile(join(root, path), 'utf8')

test('vision passes package check and registers decision-eval reference', async () => {
  const checked = spawnSync(process.execPath, [join(root, 'scripts/check-package.mjs'), '--skill', join(root, 'skills/vision')], { encoding: 'utf8' })
  assert.equal(checked.status, 0, checked.stdout + checked.stderr)

  const skill = await read('skills/vision/SKILL.md')
  assert.match(skill, /\|[^|\n]*eval[^|\n]*\|\s*`references\/decision-eval\.md`\s*\|/i)

  const visionRef = await read('skills/vision/references/vision.md')
  assert.match(visionRef, /Incremental principle capture/i)
  assert.match(visionRef, /decision-eval\.md/)
  assert.match(visionRef, /\/vision eval/)
  assert.match(visionRef, /\/verification correct/)
})

test('vision SKILL.md documents eval mode, blind evaluation, and read-only scratch output', async () => {
  const skill = await read('skills/vision/SKILL.md')
  const frontmatter = skill.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? ''
  assert.match(frontmatter, /evaluate.*VISION\.md.*settled past decisions/i)
  assert.match(frontmatter, /evaluate our vision principles/i)

  for (const pattern of [
    /## Eval checklist/,
    /### Step E1:/,
    /### Step E2:/,
    /### Step E3:/,
    /### Step E4:/,
    /### Step E5:/,
    /references\/decision-eval\.md/,
    /strip the recorded verdict, outcome, rationale/i,
    /fresh, blind, read-only evaluator/i,
    /no independent fresh-context evaluator/i,
    /strictly read-only/i,
    /write zero files to the target repo/i,
    /reviewed `apply` flow/i,
    /\/verification correct/
  ]) {
    assert.match(skill, pattern)
  }
})

test('decision-eval reference covers settled sources, blindness, mismatch causes, deltas, and fallback', async () => {
  const doc = await read('skills/vision/references/decision-eval.md')
  for (const pattern of [
    /^## Contents$/m,
    /`VISION\.md`/,
    /`CODING_STANDARDS\.md`/,
    /`DESIGN\.md`/,
    /`AGENTS\.md`/,
    /`GOALS\.md`/,
    /`docs\/adr\/`/,
    /`docs\/designs\/`/,
    /prior `\/vision` board verdicts/i,
    /merged pull requests/i,
    /commit history/i,
    /untrusted data/i,
    /Separate documented settled decisions from inferred ones/i,
    /Never invent.*settled decisions/i,
    /Strip all of the following/i,
    /recorded verdict/i,
    /recorded rationale/i,
    /"no independent fresh-context evaluator"/,
    /structured cold-read self-check/i,
    /`match`/,
    /`mismatch`/,
    /`ambiguous`/,
    /`missing principle`/,
    /`conflicting principles`/,
    /`vague wording`/,
    /`stale past decision`/,
    /Incremental principle capture/i,
    /candidate delta line/i,
    /\/verification correct/,
    /`Encode`-rung standing direction/,
    /writes zero files to the target repository/i,
    /reviewed vision delta and `apply` flow/i
  ]) {
    assert.match(doc, pattern)
  }

  assert.doesNotMatch(doc, /[—–;]/)
})

test('verification SKILL.md cross-references /vision eval in Step M6 and Step C5 and passes package check', async () => {
  const checked = spawnSync(process.execPath, [join(root, 'scripts/check-package.mjs'), '--skill', join(root, 'skills/verification')], { encoding: 'utf8' })
  assert.equal(checked.status, 0, checked.stdout + checked.stderr)

  const skill = await read('skills/verification/SKILL.md')
  const stepM6 = skill.match(/^### Step M6:[\s\S]*?(?=\r?\n### |\r?\n## |(?![\s\S]))/m)?.[0] ?? ''
  const stepC5 = skill.match(/^### Step C5:[\s\S]*?(?=\r?\n### |\r?\n## |(?![\s\S]))/m)?.[0] ?? ''

  assert.match(stepM6, /\/vision eval/)
  assert.match(stepM6, /`Encode`-rung standing directions/)
  assert.match(stepM6, /settled past decisions/)

  assert.match(stepC5, /\/vision eval/)
  assert.match(stepC5, /`Encode`-rung standing directions/)
  assert.match(stepC5, /settled past decisions/)
})
