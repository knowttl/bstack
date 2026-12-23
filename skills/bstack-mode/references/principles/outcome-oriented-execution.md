# Outcome-oriented execution

For an approved private rewrite or **phased cutover**, work backward from the target architecture and converge on the end state without adding throwaway dual-write or compatibility shims.
Mark exact phase boundaries and state any internal invariant that temporarily breaks, for how long, and how to recover (strictly within approved private work).

End every planned unit at a verifiable checkpoint with focused intermediate checks and full static plus runtime verification at completion.
Reserve phased cutovers for rewrites that cannot land as a single **atomic internal migration**.
