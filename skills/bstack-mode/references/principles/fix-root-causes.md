# Fix root causes

Reproduce the failure through the affected entry point.
Trace inputs and state back to the first decision that violates the expected behaviour.
Measure the actual state when the cause is unclear.

If the triggering state is valid, handle it where the contract requires it.
If the state is invalid, fix what produced it before adding a guard, retry or fallback that could hide it.
Find other paths with the same fault and rerun the original reproduction after the fix.

Lock the fix in at the earliest cheap layer that can still catch it, so future regressions fail fast before expensive suites run.
When an edge case is easily prevented structurally, tighten the type, schema, boundary validation or static check first.
Otherwise add a fast offline regression test at the lowest public boundary that sees the failure (failing before the fix, passing after and citing the bug or edge case), reserving slow end-to-end tests for failures only the full stack can observe.
