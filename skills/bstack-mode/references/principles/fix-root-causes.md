# Fix root causes

Reproduce the failure through the affected entry point.
Trace inputs and state back to the first decision that violates the expected behaviour.
Measure the actual state when the cause is unclear.

If the triggering state is valid, handle it where the contract requires it.
If the state is invalid, fix what produced it before adding a guard, retry or fallback that could hide it.
Find other paths with the same fault and rerun the original reproduction after the fix.
