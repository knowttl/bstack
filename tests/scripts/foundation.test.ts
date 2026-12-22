import test from 'node:test'
import assert from 'node:assert/strict'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

function commands(skill: string) {
  const result = spawnSync(process.execPath, [join(root, 'skills', skill, 'scripts', `${skill}.mjs`), '--help'], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  return result.stdout.match(/^ {2}\S.*$/gm)!.map(line => line.trim())
}

test('the foundation skill ships only the commands its procedure and its mise reference run', () => {
  assert.deepEqual(commands('foundation').sort(), ['apply', 'mise check', 'mise scaffold', 'project create', 'rule-proof', 'run-checks'])
})

test('repo-audit no longer creates projects', () => {
  assert.ok(!commands('repo-audit').includes('project create'))
})

test('the foundation skill ships the mise reference, schema and parser licence its command needs', () => {
  for (const path of ['references/mise.md', 'schemas/mise-assessment.schema.json', 'schemas/mise-plan.json', 'assets/smol-toml-LICENSE.txt', 'assets/mise/setup.sh', 'assets/mise/with-tools.sh']) {
    assert.ok(readFileSync(join(root, 'skills', 'foundation', path), 'utf8').length > 0, path)
    assert.equal(readFileSync(join(root, 'skills', 'foundation', path), 'utf8'), readFileSync(join(root, 'skills', 'verification', path), 'utf8'), path)
  }
  assert.match(readFileSync(join(root, 'skills', 'foundation', 'SKILL.md'), 'utf8'), /`references\/mise\.md`/)
  assert.match(readFileSync(join(root, 'skills', 'verification', 'SKILL.md'), 'utf8'), /`references\/mise\.md`/)
})

test('the foundation skill includes the tool setup by default and keeps creation commands native', () => {
  const skill = readFileSync(join(root, 'skills', 'foundation', 'SKILL.md'), 'utf8')
  assert.match(skill, /It is the default: tell the owner it is included, and leave it out only when they decline/)
  assert.match(skill, /setup and journey commands natively, never through mise/)
})
