import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { resolveTarget } from './repo.ts'
import { fileCitationProblems } from './citations.ts'
import { validateData, validateIds } from './schema.ts'
import { CommandError } from './result.ts'
import type { Options } from './args.ts'
import type { Problem } from './result.ts'

export type PlanUnit = {
  id: string; title: string; core: boolean; userFacing: boolean; dependsOn: string[];
  design: { location: string; state: { kind: 'sha256' | 'revision'; value: string } }[];
  boundary: string; estimatedLines?: number;
  filesToTouch?: string[]; verifyCommand?: string; outOfScope?: string[];
  doneWhen: string[]; evidence: { kind: string; ref: string; nonFunctionalTarget?: string }[]
}

export type PlanRecord = {
  schemaVersion: 1; title: string; purpose?: string; removalCondition?: string;
  temporaryBreakage?: string; boundaryChecks?: string[]; completionChecks?: string[];
  units: PlanUnit[]
}

export async function validatePlanRecord(options: Options<'plan'>) {
  if (!options.plan) throw new CommandError('usage-error', [{ code: 'missing-plan', message: '--plan is required.', fix: 'Supply --plan <plan.json>.' }])
  const target = await resolveTarget(options, { draftOnly: true })
  let plan: PlanRecord
  try { plan = JSON.parse(await readFile(options.plan, 'utf8')) as PlanRecord } catch {
    throw new CommandError('failed', [{ code: 'invalid-plan', message: 'Plan must be readable JSON.', path: options.plan, fix: 'Supply a readable plan record.' }])
  }
  validateData(JSON.parse(await readFile(new URL('../../schemas/plan.json', import.meta.url), 'utf8')), plan)
  validateIds(plan.units, '$/units')
  const units = new Map(plan.units.map(unit => [unit.id, unit]))
  const skills = await readdir(join(target.root, '.agents/skills'), { withFileTypes: true }).catch(error => error.code === 'ENOENT' ? [] : Promise.reject(error))
  const hasKit = skills.some(entry => entry.isDirectory() && entry.name.startsWith('verify-'))
  const problems: Problem[] = []
  let citationsChecked = 0
  for (const [index, unit] of plan.units.entries()) {
    const at = `$/units/${index}`
    if (/^Spike:/i.test(unit.title) && unit.userFacing) {
      problems.push({ code: 'spike-user-facing', message: `Spike unit ${unit.id} must set userFacing false.`, path: `${at}/userFacing`, fix: 'Set userFacing to false on every Spike: unit.' })
    }
    if (typeof unit.estimatedLines === 'number' && (unit.estimatedLines < 1 || unit.estimatedLines > 800)) {
      problems.push({ code: 'unit-too-large', message: `Unit ${unit.id} estimates ${unit.estimatedLines} hand-written lines, outside the 1 to 800 line range.`, path: `${at}/estimatedLines`, fix: 'Use a positive estimate and split units above 800 lines into smaller independently verifiable units.' })
    }
    if (!unit.evidence.length) problems.push({ code: 'unit-no-evidence', message: `Unit ${unit.id} names no check or kit feature that proves it.`, path: `${at}/evidence`, fix: 'Name the check or kit feature that proves the unit, or merge the unit into one that has evidence.' })
    if (hasKit && unit.userFacing && unit.evidence.length && !unit.evidence.some(entry => entry.kind === 'kit-feature')) {
      problems.push({ code: 'unit-no-kit-feature', message: `Unit ${unit.id} is user-facing and the project has a verification kit, but no evidence names a kit feature.`, path: `${at}/evidence`, fix: 'Add a kit-feature evidence entry for the feature whose run proves the unit, including a feature the unit adds. Mark a unit that no user sees userFacing false.' })
    }
    for (const dependency of unit.dependsOn) {
      const targetUnit = units.get(dependency)
      if (!targetUnit) {
        problems.push({ code: 'unknown-dependency', message: `Unit ${unit.id} depends on ${dependency}, which is not a unit.`, path: `${at}/dependsOn`, fix: 'Depend only on units in this plan.' })
      } else if (unit.core && !targetUnit.core) {
        problems.push({ code: 'core-depends-on-non-core', message: `Core unit ${unit.id} depends on non-core unit ${dependency}.`, path: `${at}/dependsOn`, fix: 'Make the dependency core or remove it so core units depend only on core units.' })
      }
    }
    for (const citation of unit.design) {
      problems.push(...(await fileCitationProblems(target.root, citation)).map(problem => ({ ...problem, path: `${at}/design: ${problem.path}` })))
      citationsChecked++
    }
  }
  const order: string[] = []
  const state = new Map<string, 'active' | 'done'>()
  const visit = (id: string, ancestors: string[]) => {
    if (state.get(id) === 'done') return
    if (state.get(id) === 'active') {
      problems.push({ code: 'dependency-cycle', message: `Dependency cycle: ${[...ancestors.slice(ancestors.indexOf(id)), id].join(' -> ')}`, path: '$/units', fix: 'Remove a dependency or split a unit so the order of work is acyclic.' })
      return
    }
    state.set(id, 'active')
    for (const dependency of units.get(id)!.dependsOn.filter(dependency => units.has(dependency))) visit(dependency, [...ancestors, id])
    state.set(id, 'done')
    order.push(id)
  }
  for (const id of units.keys()) visit(id, [])
  if (problems.length) throw new CommandError('failed', problems)
  return { target, plan, citationsChecked, order }
}
