import { validatePlanRecord } from '../lib/plan-validation.ts'
import type { Options } from '../lib/args.ts'
import type { CommandReturn } from '../lib/result.ts'

export async function run(options: Options<'plan'>) {
  const { target, citationsChecked, order } = await validatePlanRecord(options)
  return { inputs: { target, plan: options.plan }, data: { units: order.length, citationsChecked, order } } satisfies CommandReturn
}
