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

### Native validation conformance

For a kit declaring [native validation](kit-scaffold.contract.md#native-validation-version-1), `kit check --repo <path> --app <name>` resolves the declared `validation.full` and any `validation.selective` entry points and exits 0 without requiring an Archon suite inventory contract or `--input <observations.json>`.
It reads executable locations, common interpreter paths, npm scripts and Makefile targets without launching native validation, rejects missing entry points (`validation-command`) and rejects a full command that invokes the selective command through direct or nested aliases (`filtered-full`).
Without `--input`, a pass reports `data.validation` with `mode` (`full` or `selective`), `full` and any `selective`.
Without either declaration or input, the command retains legacy behaviour.

Passing `--input <observations.json>` is optional when a caller chooses to check an external runner capture against the approved base declaration on a clean checkout.
When supplied, provide a JSON object from the authorised runner outside the target repository, even if the candidate removed `validation`.
The caller must authenticate this input and collect observations independently of repository evidence; a location outside the checkout alone cannot establish trust, and an input inside the checkout fails with `validation-required`.
Use these fields.

- `base_sha` and `head_sha` identify the trusted comparison and `validation` is the exact approved base declaration.
  A mismatch or removal fails with `validation-policy`.
- `suite` lists every check ID in the complete suite, `core` lists always-required IDs and `sources` lists source path patterns.
  Each list is nonempty and contains unique strings.
- `runs` contains the following probes against the comparison, using isolated copies for mutations.
  Each has a `kind`, the actual entry `command`, an ordered `trace` of nested commands, a `filtered` boolean indicating change filtering within the executed suite, the observed `executed` check IDs, integer `exit` status and the repository's version 1 `evidence` object.
  Record commands by their declared names and include the full invocation in fallback traces.
  Record `filtered: false` for every complete run, including fallback.

| Kind | Required observation |
|---|---|
| `full` | Direct clean full run covering the entire independent suite without filtering. |
| `source` | For each source in a selective project, supply its `path` and the independently resolved `affected` check IDs including transitive consumers. Native graph output such as `go list` can supply this closure without a second map. |
| `unknown`, `unresolved`, `protected` | For selective projects, exercise an unknown path, an unresolvable base and a protected change separately. Each must delegate to trusted full validation. |
| `fault` | Introduce a defect at a covered `path` after its clean control. Record the affected check ID in `failed`, a nonzero exit and failed evidence. Use the selective entry if declared. |

With `--input`, every selected check must actually execute and match the observed record.
The checker rejects missing probes, incomplete coverage, stale evidence, skipped selections, failed controls and faults that escape detection, and a pass reports `data.validation` with the observed head, source count and probe count.
The [CLI fixture](../../../tests/scripts/validation-kit.test.ts) exercises command resolution and optional capture conformance cases.
