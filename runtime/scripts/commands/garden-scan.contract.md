## Garden skill command

`node skills/garden/scripts/garden.mjs scan --repo <path> [--since <duration-or-date>] [--extra-signals <file>] [--json]` is the installed entry point of the garden skill, which ships only this command.
It needs only Git and Node, and it writes nothing.

`scan` mines the repo's own history and tracked files: revert commits as `commit:<sha>`, tracked non-test code files touched by at least two patch commits (subjects starting with `fix`, `hotfix`, `bugfix`, `patch` or `revert`) as `patch-churn`, `TODO` comment markers as `todo`, `FIXME`, `HACK`, `XXX` and `WORKAROUND` markers as `workaround`, skipped tests in test files, code files over 500 lines as `god-file`, and code files that no test file names as `test-map-gap`.
When `--since` is supplied (such as `7d`, `2w` or `2026-12-16`), Git history mining for `revert` and `patch-churn` is restricted to commits since that time.
`patch-churn` routes to `/architecture` and carries `highSeverity: true` when a single file appears in `belowThreshold`.
A Go file counts as named when any `*_test.go` file shares its directory, and helper scripts under `.agents/skills/` are not checked.
A JS or TS file that a test file imports by relative path counts as named, including a directory import that resolves to an `index` file with a `.ts`, `.tsx`, `.js`, `.jsx`, `.mjs`, `.cjs`, `.mts` or `.cts` extension, which is resolved against the importing test's directory.
`test-map-gap` also skips Go files that only hold `//go:embed` declarations, test helper files and directories such as `*_testhelpers.go` and `testutil/`, and gate or check tools under `scripts/`.
A repo declares helper packages and gate or check scripts that no name reveals as path globs under `garden.testHelpers` and `garden.gateTools` in `.bstack/project.json`, and `test-map-gap` skips every file that matches either list.
Globs follow the project contract's path glob rules, and the file is read only when it exists and is checked against the [project schema](../../schemas/project.schema.json).
`god-file` skips test files and vendored or minified files and cites the largest files first.
`skipped-test` ignores a conditional `t.Skip` or `t.Skipf` inside a Go helper function that is not a `Test` function and takes `testing.TB` or `*testing.T`, and ignores skips guarded by an environment variable or executable lookup on the same line or either of the two lines before it, and skip calls inside string or raw-string literals.
Markdown files are not mined for `TODO` or other comment markers.
Files whose first three lines say they are generated are skipped, and `test-map-gap` is not reported in a repo without test files.
`--extra-signals` reads a file that follows [garden-signals.json](../../schemas/garden-signals.json), such as a cross-task feed, and drops any finding whose class and ref were already found locally.
`--extra-signals` also accepts `review-limit-hold`, `retired-local-check-failure`, `pr-head-mismatch-race` and `merge-conflict` findings.
An unreadable file, an unknown class or a ref that is neither `path:line` nor `commit:<sha>` is a usage error with code `invalid-extra-signals`.

Each class seen twice or more becomes a cluster in `data.clusters`, ranked by count, with `class`, `count`, `route` (`/verification correct`, `/architecture` or `/maintenance sweep`), up to 10 `evidence` entries and a `prUnit` that requires a failing-first proof and owner approval.
`data.units` groups the findings of those clusters into units sized by coherent scope, one directory at a time with at most 8 files each, so no file appears in two units and a file cited by several classes belongs to the unit of the highest-ranked cluster.
Each unit has `id`, `class`, `route`, `scope`, `files`, `findings`, a `proof` contract with `before` and `after`, a `keepList` of tests that name its files or import them by relative path and `blockers`, which flag package entry points and barrel files as compatibility blockers.
Findings without a file, such as reverts, are not in any unit.
Classes seen once are listed in `data.belowThreshold`, where reverts, `patch-churn`, landed exceptions and boundary violations carry `highSeverity: true`.
`data.status` is `no-action` when no class recurs and `action` otherwise; both exit 0.
PR review comments, flaky runs and boundary violations are not mined locally, which `data.limitations` states.
