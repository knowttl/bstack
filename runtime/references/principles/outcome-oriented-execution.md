# Outcome-oriented execution

For an approved private rewrite or migration, work backward from the intended end state when writing the plan.
Mark the exact phase boundaries and name the internal state that may temporarily break, for how long, and how to recover.
Keep that breakage inside the approved private work.

End every planned unit in a state that a named check can verify.
Choose focused checks for each intermediate boundary and require full static and runtime verification at completion.
Use one migration unit when all internal callers can move together.
