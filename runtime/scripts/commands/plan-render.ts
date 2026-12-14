import { writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { validatePlanRecord } from '../lib/plan-validation.ts'
import type { PlanRecord } from '../lib/plan-validation.ts'
import type { Options } from '../lib/args.ts'
import type { CommandReturn } from '../lib/result.ts'

function renderMarkdown(plan: PlanRecord, order: string[]) {
  const byId = new Map(plan.units.map(unit => [unit.id, unit]))
  const lines: string[] = [`# ${plan.title}`, '']
  if (plan.purpose) lines.push(plan.purpose.trim(), '')
  lines.push('## How to read this', '')
  lines.push('A unit is done only when its evidence exists and passes.')
  lines.push('This plan describes the work and its order; it is not an instruction to start.')
  if (plan.removalCondition) lines.push(`Remove this plan when \`${plan.removalCondition}\` exists.`)
  lines.push('', '## Build order', '')
  for (const id of order) {
    const unit = byId.get(id)!
    const deps = unit.dependsOn.length ? `depends on ${unit.dependsOn.join(', ')}` : 'no dependencies'
    lines.push(`1. **${unit.id} ${unit.title}** (${deps})`)
  }
  lines.push('', '## Units', '')
  for (const id of order) {
    const unit = byId.get(id)!
    lines.push(`### ${unit.id} ${unit.title}`, '')
    lines.push(`Depends on: ${unit.dependsOn.length ? unit.dependsOn.join(', ') : 'None.'}`)
    lines.push(`Design: ${unit.design.map(item => `\`${item.location}\``).join(', ')}`)
    lines.push(`Boundary: ${unit.boundary}`)
    if (typeof unit.estimatedLines === 'number') lines.push(`Estimated lines: ~${unit.estimatedLines} hand-written product lines`)
    if (unit.filesToTouch?.length) lines.push(`Files to touch: ${unit.filesToTouch.map(file => `\`${file}\``).join(', ')}`)
    if (unit.verifyCommand) lines.push(`Verify command: \`${unit.verifyCommand}\``)
    if (unit.outOfScope?.length) lines.push(`Out of scope: ${unit.outOfScope.join('; ')}`)
    lines.push('Done when:')
    for (const item of unit.doneWhen) lines.push(`- ${item}`)
    lines.push('Evidence:')
    for (const item of unit.evidence) {
      const nfr = item.nonFunctionalTarget ? ` (target: ${item.nonFunctionalTarget})` : ''
      lines.push(`- ${item.kind}: \`${item.ref}\`${nfr}`)
    }
    lines.push('')
  }
  if (plan.temporaryBreakage || plan.boundaryChecks?.length || plan.completionChecks?.length) {
    lines.push('## Migration boundaries', '')
    if (plan.temporaryBreakage) lines.push(`Temporary internal breakage: ${plan.temporaryBreakage}`)
    if (plan.boundaryChecks?.length) lines.push(`Boundary checks: ${plan.boundaryChecks.join(', ')}`)
    if (plan.completionChecks?.length) lines.push(`Completion checks: ${plan.completionChecks.join(', ')}`)
    lines.push('')
  }
  return `${lines.join('\n').trimEnd()}\n`
}

export async function run(options: Options<'plan' | 'out'>) {
  const { target, plan, order } = await validatePlanRecord(options)
  const markdown = renderMarkdown(plan, order)
  const out = options.out ? resolve(options.out) : null
  if (out) await writeFile(out, markdown, 'utf8')
  const lineCount = markdown.split('\n').length - 1
  return {
    inputs: { target, plan: options.plan, ...(out ? { out } : {}) },
    data: { units: order.length, order, bytes: Buffer.byteLength(markdown, 'utf8'), lines: lineCount, ...(out ? { path: out } : { markdown }) }
  } satisfies CommandReturn
}
