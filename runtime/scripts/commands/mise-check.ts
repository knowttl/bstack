import { assessMise, findingProblem } from '../lib/mise.ts'
import { readMiseFiles, requireUnchangedMiseFiles } from '../lib/mise-files.ts'
import { resolveTarget } from '../lib/repo.ts'
import type { Options } from '../lib/args.ts'
import type { CommandReturn } from '../lib/result.ts'

export async function run(options: Options) {
  const target = await resolveTarget(options)
  const files = await readMiseFiles(target.root)
  const assessment = assessMise(files)
  await requireUnchangedMiseFiles(target.root, files)
  const problems = assessment.findings.filter(finding => finding.severity === 'error').map(findingProblem)
  return { status: problems.length ? 'failed' : 'passed', problems, data: assessment, inputs: { repo: target.root } } satisfies CommandReturn
}
