# Boundary and type discipline

Parse and validate external input where it enters the system.
Convert raw values to domain types there and keep transport and framework details in the adapter.
Let the core assume the invariants its types and constructors establish.

Use distinct types for values with different meanings and explicit variants for mutually exclusive states.
Derive types from the authoritative schema where practical and check that all variants are handled.
Choose a model when it removes invalid states or repeated assumptions.
Keep a simple local representation when it already expresses the rules clearly.
