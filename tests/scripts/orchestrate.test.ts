import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (path: string) => readFile(join(root, path), 'utf8')

test('orchestrate passes package check and bundles review standard and principles', async () => {
  const checked = spawnSync(process.execPath, [join(root, 'scripts/check-package.mjs'), '--skill', join(root, 'skills/orchestrate')], { encoding: 'utf8' })
  assert.equal(checked.status, 0, checked.stdout + checked.stderr)

  const reviewStandard = await read('skills/orchestrate/references/review.md')
  const runtimeReview = await read('runtime/references/review.md')
  assert.equal(reviewStandard, runtimeReview)

  const skill = await read('skills/orchestrate/SKILL.md')
  assert.match(skill, /references\/review\.md/)
  assert.match(skill, /references\/principles\/boundary-and-type-discipline\.md/)
  assert.match(skill, /references\/principles\/fix-root-causes\.md/)
})

test('orchestrate is model-invocable, ships no hardcoded model defaults, and routes from bstack-mode', async () => {
  const skill = await read('skills/orchestrate/SKILL.md')
  assert.doesNotMatch(skill, /disable-model-invocation:\s*true/)
  assert.match(skill, /no hardcoded default models/i)
  assert.doesNotMatch(skill, /\b(?:gpt-6\.3-astra|claude-opus-5-6|gemini-helium)\b/i)
  assert.match(skill, /isolation:\s*"worktree"/)
  assert.match(skill, /Live E2E verification/)
  assert.match(skill, /t3_thread_launch/)

  const policy = await read('skills/orchestrate/agents/openai.yaml')
  assert.match(policy, /allow_implicit_invocation:\s*true/)

  const router = await read('skills/bstack-mode/SKILL.md')
  assert.match(router, /\| `\/orchestrate` \| `model` \|/)
})
