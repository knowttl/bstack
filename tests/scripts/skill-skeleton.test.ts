import test from 'node:test'
import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { parse } from 'yaml'

const skill = resolve(dirname(fileURLToPath(import.meta.url)), '../../skills/repo-audit')
const userOnlySkills = new Set([
  'bstack-mode',
  'formal-verification',
  'foundation',
  'halve',
  'hill-climb',
  'maintenance',
  'optimize-audit',
  'prune-tests'
])

test('every shipped skill matches the exact user-only versus model-invocable policy in SKILL.md and openai.yaml', async () => {
  const skillsRoot = resolve(skill, '..')
  const names = (await readdir(skillsRoot, { withFileTypes: true })).filter(entry => entry.isDirectory()).map(entry => entry.name).sort()
  assert.ok(names.length > 0)
  for (const expected of userOnlySkills) {
    assert.ok(names.includes(expected), `expected user-only skill folder skills/${expected}`)
  }
  const actualFrontmatterUserOnly: string[] = []
  const actualPolicyUserOnly: string[] = []
  for (const name of names) {
    const document = await readFile(join(skillsRoot, name, 'SKILL.md'), 'utf8')
    const frontmatter = parse(document.match(/^---\r?\n([\s\S]*?)\r?\n---/)![1])
    const policy = parse(await readFile(join(skillsRoot, name, 'agents', 'openai.yaml'), 'utf8'))
    const expectUserOnly = userOnlySkills.has(name)
    if (frontmatter['disable-model-invocation'] === true) actualFrontmatterUserOnly.push(name)
    if (policy.policy?.allow_implicit_invocation === false) actualPolicyUserOnly.push(name)
    if (expectUserOnly) {
      assert.equal(frontmatter['disable-model-invocation'], true, `${name} SKILL.md must set disable-model-invocation: true`)
      assert.equal(policy.policy?.allow_implicit_invocation, false, `${name} agents/openai.yaml must set allow_implicit_invocation: false`)
    } else {
      assert.notEqual(frontmatter['disable-model-invocation'], true, `${name} SKILL.md must not set disable-model-invocation: true`)
      assert.equal(policy.policy?.allow_implicit_invocation, true, `${name} agents/openai.yaml must set allow_implicit_invocation: true`)
    }
  }
  const expectedSorted = [...userOnlySkills].sort()
  assert.deepEqual(actualFrontmatterUserOnly.sort(), expectedSorted)
  assert.deepEqual(actualPolicyUserOnly.sort(), expectedSorted)
})

test('no arguments prints usage and returns exit 3', () => {
  const result = spawnSync(process.execPath, [join(skill, 'scripts', 'repo-audit.mjs')], { encoding: 'utf8' })
  assert.equal(result.status, 3, result.stderr)
  assert.match(result.stdout, /Usage:/)
})

test('explicit help succeeds', () => {
  const result = spawnSync(process.execPath, [join(skill, 'scripts', 'repo-audit.mjs'), '--help'], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /Available commands/)
})

test('an unimplemented command returns usage exit 3', () => {
  const result = spawnSync(process.execPath, [join(skill, 'scripts', 'repo-audit.mjs'), 'apply'], { encoding: 'utf8' })
  assert.equal(result.status, 3, result.stderr)
  assert.match(result.stdout, /not implemented yet/)
})

test('agent pointers and verification guidance defer delivery checks to project policy or a task orchestrator', async () => {
  for (const path of ['agents-md/references/agents-md.md', 'verification/references/fast-feedback.md']) {
    const guide = await readFile(join(skill, '..', path), 'utf8')
    assert.match(guide, /task orchestrator is a system that assigns tasks to agents/i, path)
    assert.match(guide, /orchestrator owns authoritative validation/i, path)
    assert.match(guide, /Without (a task|an) orchestrator.*project.*policy/i, path)
    assert.doesNotMatch(guide, /once before the gate|never replaces the full run|before every hand-in/i, path)
  }
})

test('shipped skills and their runtime sources name no private delivery workflow', async () => {
  const root = resolve(skill, '../..')
  const offenders: string[] = []
  for (const top of ['skills', 'runtime']) {
    for (const entry of await readdir(join(root, top), { recursive: true, withFileTypes: true })) {
      const path = join(entry.parentPath, entry.name)
      if (!entry.isFile() || path.includes(`${join('node_modules', '')}`)) continue
      if (/\b(?:Archon|Crewmates?)\b/i.test(await readFile(path, 'utf8'))) offenders.push(path.slice(root.length + 1))
    }
  }
  assert.deepEqual(offenders, [])
})

test('verification documents repository-owned validation and keeps external observations optional', async () => {
  const guide = await readFile(join(skill, '..', 'verification', 'SKILL.md'), 'utf8')
  assert.match(guide, /zero tests executed per required test suite/i)
  assert.match(guide, /without requiring a suite inventory contract or external observations file/i)
  assert.match(guide, /optional `--input <observations\.json>`/i)
  assert.match(guide, /independent.*outside the repo/)
})
