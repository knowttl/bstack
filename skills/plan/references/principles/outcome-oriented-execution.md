# Outcome-oriented execution

For an approved private rewrite or migration, converge on the intended end state instead of adding temporary compatibility code only to keep intermediate states smooth.
Work backward from the target architecture when writing the plan, mark the exact phase boundaries, and name any internal state that may temporarily break, for how long, and how to recover.
Keep that breakage strictly inside the approved private work.

End every planned unit in a state that a named check can verify.
Choose focused checks for each intermediate boundary and require full static and runtime verification at completion.
Unlike a single-wave internal API replacement (which migrates all callers and deletes the old API together), use phased boundaries only when the rewrite cannot land in one wave.
