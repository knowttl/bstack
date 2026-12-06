## Garden skill command

`node skills/garden/scripts/garden.mjs scan --repo <path> [--extra-signals <file>] [--json]` is the installed entry point of the garden skill, which ships only this command.
It needs only Git and Node, and it writes nothing.

`scan` mines the repo's own history and tracked files: revert commits as `commit:<sha>`, `TODO` comment markers as `todo`, `FIXME`, `HACK`, `XXX` and `WORKAROUND` markers as `workaround`, skipped tests in test files, code files over 500 lines as `god-file`, and code files that no test file names as `test-map-gap`.
Files whose first three lines say they are generated are skipped, and `test-map-gap` is not reported in a repo without test files.
`--extra-signals` reads a file that follows [garden-signals.json](../../schemas/garden-signals.json), such as a cross-task feed, and drops any finding whose class and ref were already found locally.
An unreadable file, an unknown class or a ref that is neither `path:line` nor `commit:<sha>` is a usage error with code `invalid-extra-signals`.

Each class seen twice or more becomes a cluster in `data.clusters`, ranked by count, with `class`, `count`, `route` (`/verification correct`, `/architecture` or `/maintenance sweep`), up to 10 `evidence` entries and a `prUnit` capped below 300 changed lines that requires a failing-first proof and owner approval.
Classes seen once are listed in `data.belowThreshold`, where reverts, landed exceptions and boundary violations carry `highSeverity: true`.
`data.status` is `no-action` when no class recurs and `action` otherwise; both exit 0.
PR review comments, flaky runs and boundary violations are not mined locally, which `data.limitations` states.
