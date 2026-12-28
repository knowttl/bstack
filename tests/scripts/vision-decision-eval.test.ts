import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (path: string) => readFile(join(root, path), 'utf8')

test('vision and verification pass package check with decision-eval registered', async () => {
  for (const skill of ['skills/vision', 'skills/verification']) {
    const checked = spawnSync(process.execPath, [join(root, 'scripts/check-package.mjs'), '--skill', join(root, skill)], { encoding: 'utf8' })
    assert.equal(checked.status, 0, checked.stdout + checked.stderr)
  }

  const vision = await read('skills/vision/SKILL.md')
  assert.match(vision, /## Eval checklist/)
  assert.match(vision, /references\/decision-eval\.md/)
  assert.match(vision, /no independent fresh-context evaluator/)
  assert.match(vision, /cite-check/)
  assert.doesNotMatch(vision, /[\u2013\u2014]/)

  const evalRef = await read('skills/vision/references/decision-eval.md')
  assert.match(evalRef, /stale past decision/)
  assert.match(evalRef, /\/verification correct/)
  assert.doesNotMatch(evalRef, /[\u2013\u2014]/)

  const verification = await read('skills/verification/SKILL.md')
  assert.match(verification, /\/vision eval/)
})
