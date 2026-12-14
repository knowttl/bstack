`kit check --repo <path> --app <name>` reads the applied kit without running the product or writing.
It fails with exit 1 and one problem per finding, each carrying the affected `path`: `file-drift` when a kit file differs from what `kit.json` renders (the message names the first differing line), `file-missing`, `orphan-feature-file` for a file under `features/` that `kit.json` does not list, `pointer-missing` when `AGENTS.md` lacks the kit's pointer line, and `source-path-missing` when a feature's declared source path matches no file in the working tree.
A source path matches a file that equals it, lies under it or matches its `*`, `?` or `**` glob.
A passing check returns `data.app`, `data.features` and the number of files compared.
An unreadable kit blocks with `kit-unavailable`.
It compares the kit with its own plan and the repo; source reading and live proof establish whether a feature file is true.
A plan `selection` with a map (required when `fullSuiteMinutes` is 5 or more, optional below) also gets two map self-checks, and passing data carries `data.selection` with the mode, the number of source files and the seeded-fault outcome.
Each repo file under the selection's `sources` that no `map` entry covers (including `{feature}` segment templates) fails with `map-gap`.
The core suite and the tests mapped to `seededFault.path` (with any `{feature}` placeholder expanded) run without a shell in a scratch copy of the repo without `.git`: they must pass on the unchanged copy (`seeded-fault-control-failed`) and fail once the first `find` text in that file is replaced (`seeded-fault-missed`). A file without the `find` text fails with `seeded-fault-invalid`.
A selection under 5 minutes without an opt-in map is exempt and reports `data.selection.mode` `exempt`.
