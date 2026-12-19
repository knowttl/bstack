import { spawn } from 'node:child_process'
import { availableParallelism, cpus } from 'node:os'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadAffected } from './lib/affected.ts'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const commentTargets = [
  'install/*.mjs',
  'runtime/assets/*.mjs',
  'runtime/scripts/*.ts',
  'runtime/scripts/commands/*.ts',
  'runtime/scripts/lib/*.ts',
  'scripts/*.mjs',
  'scripts/*.ts',
  'scripts/lib/*.ts',
  'tests/eval/container/*.ts',
  'tests/fixtures/*.ts',
  'tests/inputs/*.ts',
  'tests/scripts/*.ts',
  'upstream/*.ts'
]

const checks: { name: string; args: string[] }[] = [
  { name: 'tsc', args: ['node_modules/typescript/bin/tsc', '--noEmit'] },
  { name: 'generate-skills', args: ['scripts/generate-skills.ts', '--check'] },
  { name: 'generate-readme', args: ['scripts/generate-readme.ts', '--check'] },
  { name: 'generate-contract', args: ['scripts/generate-contract.ts', '--check'] },
  { name: 'check-package', args: ['scripts/check-package.mjs'] },
  { name: 'generate-checker', args: ['scripts/generate-checker.ts', '--repo', '.', '--check'] },
  { name: 'eval-routing', args: ['scripts/eval-routing.ts', 'check'] },
  { name: 'oxlint', args: ['node_modules/oxlint/bin/oxlint', '-f', 'agent'] },
  { name: 'check-comments', args: ['scripts/check-comments.mjs', '--baseline', 'scripts/check-comments.baseline.json', ...commentTargets] },
  { name: 'test-budget', args: ['scripts/check-test-budget.ts'] }
]

type CheckResult = { status: number; stdout: string; stderr: string }

function runCheck(args: string[]) {
  return new Promise<CheckResult>((resolveResult, reject) => {
    const child = spawn(process.execPath, args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] })
    const out: Buffer[] = []
    const err: Buffer[] = []
    child.stdout.on('data', chunk => out.push(chunk))
    child.stderr.on('data', chunk => err.push(chunk))
    child.on('error', reject)
    child.on('close', code => resolveResult({
      status: code ?? 1,
      stdout: Buffer.concat(out).toString('utf8'),
      stderr: Buffer.concat(err).toString('utf8')
    }))
  })
}

try {
  await loadAffected(root)
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
  process.exitCode = 1
}

if (!process.exitCode) {
  const results = new Array<CheckResult>(checks.length)
  let cursor = 0
  const workers = Math.min(checks.length, Math.max(1, Math.min(availableParallelism(), Math.floor(cpus().length / 3))))
  await Promise.all(Array.from({ length: workers }, async () => {
    while (cursor < checks.length) {
      const index = cursor++
      results[index] = await runCheck(checks[index].args)
    }
  }))

  let exitCode = 0
  for (const result of results) {
    if (result.stdout) process.stdout.write(result.stdout)
    if (result.stderr) process.stderr.write(result.stderr)
    if (result.status !== 0 && exitCode === 0) exitCode = result.status
  }
  process.exitCode = exitCode
}
