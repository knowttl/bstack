import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const skill = fileURLToPath(new URL('../../skills/bstack-mode/', import.meta.url))

function section(document: string, heading: string) {
  return document.match(new RegExp(`^## ${heading}\\s*\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, 'm'))?.[1] ?? ''
}

test('bstack-mode routes reviewing a change or pull request to the review standard', async () => {
  const rows = section(await readFile(join(skill, 'SKILL.md'), 'utf8'), 'Load when').split('\n').filter(line => line.startsWith('|'))
  const route = rows.find(line => line.includes('`references/review.md`'))
  assert.ok(route, rows.join('\n'))
  assert.match(route, /review(?:ing)? a change or pull request/i)
})

test('the review standard holds each required step and the blocking bar', async () => {
  const standard = await readFile(join(skill, 'references', 'review.md'), 'utf8')
  const headings = [...standard.matchAll(/^## (.+)$/gm)].map(match => match[1])
  assert.deepEqual(headings, ['Read the intent', 'Diff the change', 'Run the project checks', 'Block only on shown breakage', 'Report'])
  assert.match(section(standard, 'Read the intent'), /contract/)
  assert.match(section(standard, 'Diff the change'), /base\.\.head|merge base/)
  assert.match(section(standard, 'Run the project checks'), /verification process/)
  const bar = section(standard, 'Block only on shown breakage')
  for (const part of [/trigger/, /normal supported use/, /wrong result/, /reproduction/, /failing test/, /suggested fix/, /security/, /money|trading/, /follow-up/]) assert.match(bar, part)
})
