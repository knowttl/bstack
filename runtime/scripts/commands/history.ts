import { resolveTarget } from '../lib/repo.ts'
import { readGit } from '../lib/discovery.ts'
import type { Options } from '../lib/args.ts'
import type { CommandReturn } from '../lib/result.ts'

export async function run(options: Options) {
  const target = await resolveTarget(options)
  const inputs = { repo: target.root }
  const limitations: string[] = []
  const log = readGit(target.root, ['log', '--format=%H%x1f%s'])
  const entries = log.status === 0 ? log.stdout.split('\n').filter(Boolean).map(line => {
    const [sha, ...rest] = line.split('\x1f')
    return { sha, subject: rest.join('\x1f') }
  }) : null
  if (!entries) limitations.push('Git history is unreadable, so fix and revert counts are unavailable.')
  const isFixOrRevert = (subject: string) => /^fix(\([^)]*\))?!?:/i.test(subject) || /^revert\b/i.test(subject)
  const recentFixes = entries ? entries.filter(item => isFixOrRevert(item.subject)).slice(0, 20).map(item => {
    const diff = readGit(target.root, ['diff-tree', '--no-commit-id', '--name-only', '-r', item.sha])
    return { sha: item.sha, subject: item.subject, files: diff.status === 0 ? diff.stdout.split('\n').filter(Boolean) : [] }
  }) : []
  const git = entries && {
    commits: entries.length,
    fixes: entries.filter(item => /^fix(\([^)]*\))?!?:/i.test(item.subject)).length,
    reverts: entries.filter(item => /^revert\b/i.test(item.subject)).length,
    recentFixes
  }
  return { data: { root: target.root, git, limitations }, inputs } satisfies CommandReturn
}
