import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const script = join(root, 'scripts', 'privacy-check.ts')

type Report = { status: string; data: { scanned: number }; problems: { code: string; path: string }[] }

function runGuard(target: string) {
  const result = spawnSync(process.execPath, [script, '--root', target, '--json'], { encoding: 'utf8' })
  return { exit: result.status, report: JSON.parse(result.stdout) as Report }
}

async function seeded(t: import('node:test').TestContext, files: Record<string, string>) {
  const directory = await mkdtemp(join(tmpdir(), 'bstack design privacy '))
  t.after(() => rm(directory, { recursive: true, force: true }))
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(directory, path)), { recursive: true })
    await writeFile(join(directory, path), text)
  }
  return directory
}

test('the repository passes the guard and paths that do not exist yet are tolerated', async t => {
  const repo = runGuard(root)
  assert.equal(repo.exit, 0, JSON.stringify(repo.report.problems))
  assert.equal(repo.report.status, 'passed')
  assert.ok(repo.report.data.scanned > 0)

  const empty = runGuard(await seeded(t, {}))
  assert.equal(empty.exit, 0)
  assert.equal(empty.report.data.scanned, 0)
})

const leaks: { code: string; path: string; text: string }[] = [
  { code: 'home-path', path: 'skills/design/SKILL.md', text: 'Read /home/fixture-user/notes.md first.\n' },
  { code: 'home-path', path: 'skills/design/references/format.md', text: 'Saved under C:\\Users\\fixture-user\\design.md.\n' },
  { code: 'internal-host', path: 'runtime/scripts/commands/design-check.ts', text: "const host = 'buildbox.fixture-net.ts.net'\n" },
  { code: 'private-ip', path: 'tests/fixtures/design-leaky/design.md', text: 'The worker listens on 192.168.4.20:8080.\n' },
  { code: 'private-ip', path: 'tests/fixtures/design-leaky/notes.md', text: 'Fallback host 10.20.30.40.\n' },
  { code: 'denied-term', path: 'tests/eval/routing/items.jsonl', text: '{"request":"Ask Jordan Leakwell for the webhook spec"}\n' },
  { code: 'denied-term', path: 'tests/eval/routing/blind-labels.json', text: '{"labeller":"Leakwell Industries"}\n' },
  { code: 'denied-term', path: 'skills/design/agents/openai.yaml', text: 'note: Internal use only.\n' },
  { code: 'private-tool', path: 'tests/eval/routing/suite.yaml', text: 'tool: leakwell-cli\n' }
]

for (const leak of leaks) {
  test(`a seeded ${leak.code} leak in ${leak.path} fails the guard`, async t => {
    const directory = await seeded(t, { [leak.path]: leak.text })
    const { exit, report } = runGuard(directory)
    assert.equal(exit, 1)
    assert.equal(report.status, 'failed')
    assert.deepEqual(report.problems.map(problem => [problem.code, problem.path]), [[leak.code, `${leak.path}:1`]])
  })
}

test('files outside the scanned paths are not read', async t => {
  const directory = await seeded(t, { 'docs/notes.md': 'Read /home/fixture-user/notes.md first.\n' })
  const { exit, report } = runGuard(directory)
  assert.equal(exit, 0)
  assert.equal(report.data.scanned, 0)
})

test('RFC1918 CIDR ranges and clean design text pass the guard', async t => {
  const directory = await seeded(t, {
    'skills/design/references/security.md': [
      'Reject webhook targets in 10.0.0.0/8, 172.16.0.0/12 and 192.168.0.0/16.',
      'Example hosts use example.com and 203.0.113.7.',
      'Never commit paths like /home/<user> or hosts on a private tailnet.',
      ''
    ].join('\n'),
    'tests/fixtures/design-clean/design.md': '# Outbound webhooks\n\nStatus: Draft\n'
  })
  const { exit, report } = runGuard(directory)
  assert.equal(exit, 0, JSON.stringify(report.problems))
  assert.equal(report.data.scanned, 2)
})
