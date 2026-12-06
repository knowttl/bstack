`kit select --repo <path> --app <name> --base <ref>` reads the kit plan's `selection` and the files changed since the merge base of `--base` and `HEAD`, including staged, unstaged and untracked files, without running tests or writing.
It returns `data.mode`, `data.reason`, the sorted `data.changed` paths, the `data.unmapped` source paths and the `data.commands` to run.
A selection under 5 minutes always returns the full suite with reason `exempt`.
Any changed file under the selection's `sources` that no `map` entry covers returns the full suite with reason `unmapped`.
Otherwise it returns mode `selective` with the core suite followed by the tests of each map entry covering a changed source file, without duplicates.
A kit plan without a selection fails with `selection-missing`, and a missing Git checkout or base ref blocks with `git-unavailable`.
