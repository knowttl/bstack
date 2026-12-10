import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { selectCommand } from '../../../runtime/scripts/lib/run.ts'
import { prepareCachedNodeModules } from '../npm-cache.ts'
const [path] = process.argv.slice(2)
const name = basename(dirname(process.argv[1]))
async function run(executable: string, args: readonly string[], expected = 0) {
  let command
  try {
    command = await selectCommand(executable, args)
  } catch (error) {
    if ((error as { status?: string }).status !== 'blocked') throw error
    console.error(`Blocked: install ${executable}`)
    process.exit(2)
  }
  const result = spawnSync(command.executable, command.args, { cwd: path, encoding: 'utf8' })
  if ((result.error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT') { console.error(`Blocked: install ${executable}`); process.exit(2) }
  assert.equal(result.status, expected, result.stdout + result.stderr)
  console.error(`${name}: ${executable} ${args.join(' ')} exited ${result.status}`)
  return result.stdout
}
const fromCache = await prepareCachedNodeModules(path, () => run('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund']).then(() => undefined))
const manifest = JSON.parse(await readFile(join(path, 'package.json'), 'utf8'))
if (fromCache && manifest.scripts?.check === 'tsc --noEmit') {
  await run(process.execPath, [join(path, 'node_modules/typescript/bin/tsc'), '--noEmit'])
} else {
  await run('npm', ['run', 'check'])
}
if (fromCache && manifest.scripts?.test === 'node --test unit.test.ts') {
  await run(process.execPath, ['--test', 'unit.test.ts'])
} else {
  await run('npm', ['test'])
}
const expected = ['ts-shop', 'selected-ts-shop'].includes(name) ? ['alias-import', 'dependency-cycle', 'private-import'] : name.endsWith('-private') ? ['private-import'] : name.endsWith('-alias') ? ['alias-import'] : name.endsWith('-cycle') ? ['dependency-cycle'] : []
const diagnostics = (await run(process.execPath, ['boundaries.ts'], expected.length ? 1 : 0)).split('\n').filter(Boolean)
assert.deepEqual([...new Set(diagnostics.map(line => /^[^:]+:\d+: ([a-z-]+): .+\. Use .+\.$/.exec(line)?.[1]))].sort(), expected)
if (['ts-shop', 'selected-ts-shop'].includes(name)) {
  assert.equal(await readFile(join(path, 'CLAUDE.md'), 'utf8'), '@AGENTS.md\n')
  assert.match(await readFile(join(path, 'DESIGN.md'), 'utf8'), /The UI never touches storage/)
  assert.equal(await readFile(join(path, 'glossary.md'), 'utf8'), '# Glossary\n\nOrder: a customer purchase.\nOrder: the sequence in which UI panels appear.\n')
  await run(process.execPath, ['--input-type=module', '-e', "import { postOrder } from './packages/web/routes.ts'; if (postOrder(6).total !== 64.8) process.exit(1)"])
  const output = await run(process.execPath, ['journey.ts'], 1)
  assert.deepEqual(JSON.parse(output.trim()), { expectedTotal: 10, order: { status: 201, total: 12 } })
}
