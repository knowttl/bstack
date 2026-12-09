# Simplify lens

Adapted from sorrycc's prune-complexity skill (MIT, see NOTICE).
Open this lens when the user asks to simplify or cut needless complexity, or when a unit's findings show a god file, layered indirection or speculative generality.
It judges and bounds units read-only; the routed skill makes each change.

## What counts as needless complexity

Every module, layer, interface, helper, option and code path has to earn its place.
Flag:

- Indirection that hides nothing, such as a wrapper that only forwards.
- Speculative generality: options, hooks and abstractions built for a need that never came.
- States modelled as loose booleans or optional fields where a discriminated union with exhaustive matching would make illegal states unrepresentable.
- Input validated in many places instead of parsed into a precise type once at the boundary.
- Escape hatches: `any`, casts, unchecked nulls.

## Behaviour first

Every change is a behaviour-preserving refactoring.
Before proposing a unit, name the characterization tests at the public boundary that pin current behaviour, or say that they are missing and that the first step of the unit is to add them.
Measure lines and cyclomatic complexity with a tool the project already has, before and after.
Each unit's proof contract is those pinned tests passing, the type checker and linter clean at the project's strictest setting, and the before and after numbers for the scope.

## Keep-list and blockers

Complexity that is essential stays: name what blocks further cuts, such as a public API whose callers depend on its shape, and show the smallest version that remains.
A compatibility blocker the scan reports caps the unit at changes its callers cannot observe.
Tests of internals that a unit deletes may go with them; tests at the public boundary stay.

## Size

Size a unit by one coherent scope, such as one module and its direct callers, that can be reviewed and reverted as one change.
Do not set a line target and do not combine scopes that share a file.
