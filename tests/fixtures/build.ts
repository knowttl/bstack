import { appendFile, cp, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { availableParallelism, cpus, devNull, tmpdir } from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { execFile as execFileCallback } from 'node:child_process'
import { promisify } from 'node:util'

const execFile = promisify(execFileCallback)
const sources = dirname(fileURLToPath(import.meta.url))

type HistoryStep = { write?: Record<string, string>; remove?: string[]; paths: string[]; date: string; message: string }
type FixtureFiles = { base?: string; source?: string; files: string[]; overlay?: string; kitPlan?: string; seed?: Record<string, string>;
  dirty?: Record<string, string>; dirtyAppend?: Record<string, string>; remove?: string[]; stage?: string[]; shallow?: boolean }
type Fixture = FixtureFiles & ({ kind: 'repo'; history: HistoryStep[] } | { kind: 'idea' })

async function buildOne(name: string, fixtures: Record<string, Partial<FixtureFiles & { kind: 'repo' | 'idea'; history: HistoryStep[] }>>) {
  const fixture = { ...fixtures[fixtures[name].base!], ...fixtures[name] } as Fixture
  const path = await mkdtemp(join(tmpdir(), `bstack-${name}-`))
  const source = fixture.source ?? fixture.base ?? name
  for (const file of fixture.files) await cp(join(sources, source, file), join(path, file), { recursive: true })
  if (fixture.overlay) await cp(join(sources, name, fixture.overlay), path, { recursive: true })
  for (const [file, content] of Object.entries(fixture.seed ?? {})) await writeFile(join(path, file), content)
  if (fixture.kind === 'repo') {
    const env: NodeJS.ProcessEnv = { ...process.env, GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_NOSYSTEM: '1',
      GIT_AUTHOR_NAME: 'Fixture Author', GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
      GIT_COMMITTER_NAME: 'Fixture Author', GIT_COMMITTER_EMAIL: 'fixture@example.invalid' }
    const git = (...args: readonly string[]) => execFile('git', args, { cwd: path, env, encoding: 'utf8' })
    await git('init', '--initial-branch=main', '--object-format=sha1', '--template=')
    await git('config', '--local', 'user.name', 'Fixture Author')
    await git('config', '--local', 'user.email', 'fixture@example.invalid')
    await git('config', '--local', 'commit.gpgsign', 'false')
    await git('config', '--local', 'core.autocrlf', 'false')
    if (fixture.kitPlan) {
      const cache = await mkdtemp(join(tmpdir(), 'bstack-kit-seed-'))
      const entry = join(sources, '../../skills/verification/scripts/verification.mjs')
      const options = { env: { ...env, XDG_CACHE_HOME: cache, LOCALAPPDATA: cache }, encoding: 'utf8' as const }
      try {
        const scaffold = JSON.parse((await execFile(process.execPath, [entry, 'kit', 'scaffold', '--repo', path, '--plan', join(sources, name, fixture.kitPlan), '--json'], options)).stdout)
        await execFile(process.execPath, [entry, 'apply', '--repo', path, '--plan', scaffold.data.path, '--json'], options)
      } finally {
        await rm(cache, { recursive: true, force: true })
      }
    }
    for (const step of fixture.history) {
      for (const [file, content] of Object.entries(step.write ?? {})) await writeFile(join(path, file), content)
      for (const file of step.remove ?? []) await rm(join(path, file))
      await git('add', '--', ...step.paths)
      env.GIT_AUTHOR_DATE = step.date
      env.GIT_COMMITTER_DATE = step.date
      await git('commit', '-m', step.message)
    }
    for (const [file, content] of Object.entries(fixture.dirty ?? {})) await writeFile(join(path, file), content)
    for (const [file, content] of Object.entries(fixture.dirtyAppend ?? {})) await appendFile(join(path, file), content)
    for (const file of fixture.remove ?? []) await rm(join(path, file))
    if (fixture.stage) await git('add', '--', ...fixture.stage)
    if (fixture.shallow) {
      const shallow = await mkdtemp(join(tmpdir(), `bstack-${name}-shallow-`))
      await git('clone', '--depth=1', '--no-local', pathToFileURL(path).href, shallow)
      await git('-C', shallow, 'config', '--local', 'user.name', 'Fixture Author')
      await git('-C', shallow, 'config', '--local', 'user.email', 'fixture@example.invalid')
      await git('-C', shallow, 'config', '--local', 'commit.gpgsign', 'false')
      await git('-C', shallow, 'config', '--local', 'core.autocrlf', 'false')
      await rm(path, { recursive: true, force: true })
      const sanity = await execFile(process.execPath, [join(sources, name, 'sanity.ts'), shallow], { encoding: 'utf8' })
      if (sanity.stderr) process.stderr.write(sanity.stderr)
      return JSON.stringify({ name, path: shallow, kind: fixture.kind })
    }
  }
  const sanity = await execFile(process.execPath, [join(sources, name, 'sanity.ts'), path], { encoding: 'utf8' })
  if (sanity.stderr) process.stderr.write(sanity.stderr)
  return JSON.stringify({ name, path, kind: fixture.kind })
}

try {
  const fixtures: Record<string, Partial<FixtureFiles & { kind: 'repo' | 'idea'; history: HistoryStep[] }>> = JSON.parse(await readFile(join(sources, 'fixtures.json'), 'utf8'))
  const args = process.argv.slice(2)
  if (args.length !== 1 || (args[0] !== '--all' && !Object.hasOwn(fixtures, args[0]))) {
    console.error(`Usage: node tests/fixtures/build.ts <${Object.keys(fixtures).join('|')}|--all>`)
    process.exitCode = 3
  } else {
    const names = args[0] === '--all' ? Object.keys(fixtures) : args
    const results = new Array<string>(names.length)
    let cursor = 0
    const workers = Math.min(names.length, Math.max(1, Math.min(availableParallelism(), Math.floor(cpus().length / 3))))
    await Promise.all(Array.from({ length: workers }, async () => {
      while (cursor < names.length) {
        const index = cursor++
        results[index] = await buildOne(names[index], fixtures)
      }
    }))
    for (const line of results) console.log(line)
  }
} catch (error) {
  const err = error as Error & { status?: number; code?: string | number; stderr?: string }
  if (err.stderr) process.stderr.write(err.stderr)
  console.error(err.message)
  process.exitCode = err.code === 'ENOENT' || err.status === 2 || err.code === 2 ? 2 : 1
}
