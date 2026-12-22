import { assessMise, findingProblem } from '../lib/mise.ts'
import { readAdoption, readMiseFiles, requireUnchangedMiseFiles } from '../lib/mise-files.ts'
import { resolveTarget } from '../lib/repo.ts'
import type { Options } from '../lib/args.ts'
import type { CommandReturn } from '../lib/result.ts'

export async function run(options: Options<'declared'>) {
  const target = await resolveTarget(options)
  const adoption = readAdoption(target.root, options.declared)
  const files = await readMiseFiles(target.root, adoption !== undefined)
  const assessment = assessMise(files, adoption)
  await requireUnchangedMiseFiles(target.root, files, adoption !== undefined)
  const problems = assessment.findings.filter(finding => finding.severity === 'error').map(findingProblem)
  return { status: problems.length ? 'failed' : 'passed', problems, data: assessment, inputs: { repo: target.root } } satisfies CommandReturn
}
