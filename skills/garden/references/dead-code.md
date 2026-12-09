# Dead code lens

Adapted from sorrycc's prune-dead skill (MIT, see NOTICE).
Open this lens when the user asks to prune dead code, or when a unit's findings suggest code nothing reaches, such as an unreferenced export, an unused dependency or a flag that never changes.
It judges and bounds units read-only; the routed skill makes each change.

## What counts as dead

Code is dead when no live path leads to it from a real entry point: a package entry, a bin, a route, a scheduled job, a test the project runs or a documented public API.
Look for these classes:

- Unreferenced functions, types, exports and files.
- Dependencies no import or script uses.
- Flags and options that never change from one value.
- Duplicate helpers where one copy has no callers.
- Unused config keys, assets and strings.

## Prove it

Decide from whole-program reachability, as a linker would, not from a name search alone.
Trace each candidate from the entry points; check dynamic lookups, string-built names, reflection, generated code and files named in manifests or docs before calling it unreachable.
Record the test and output results before the first deletion and check they still match after each one.
Each unit's proof contract has the same shape: a before measurement (references found, tests passing, lines and files in scope) and an after measurement that matches it.

## Keep-list

Anything that looks dead but must stay goes on the unit's keep-list with the reason: a public API outside callers can use, a plugin or hook entry loaded by name, a fixture or migration, a documented extension point, a file a manifest names.
A compatibility blocker the scan reports is never dead until the owner says its callers are gone.

## Size

Size a unit by one coherent scope, such as one module or directory, whose deletions can be reviewed and reverted together.
Do not pad a unit to hit a number, and do not set a line target.
When a scope cannot be proven dead, report it with the reason instead of proposing it.
