# Separate before serializing shared state

When several actors can write the same file, branch, key or object, establish what each actor owns.
If their outputs are independent, give them independent write targets and combine the results at the read boundary.
Two actors editing different fields in a file can still overwrite each other's updates.

If an invariant requires one shared write target, enforce the ordering in the system with a single writer, a lock or a conditional update.
Check what conflicting actors can observe and how recovery works if a writer stops mid-update.
