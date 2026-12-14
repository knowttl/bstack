# Boundary and type discipline

Parse and validate external input where it enters the system.
Convert raw values to domain types at the boundary and keep transport and framework details in the thin adapter shell.
Keep business logic in a pure core that trusts its domain types; do not re-validate or add redundant nil checks inside the core.

Use distinct types for values with different meanings and explicit variants for mutually exclusive states.
Derive types from the authoritative schema where practical and check that all variants are handled.
Choose a state machine, discriminated union, or registry when it removes invalid states or repeated assumptions across files.
Keep a simple local representation when it already expresses the rules clearly.
