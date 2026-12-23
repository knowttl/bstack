# Fast feedback

Use this reference to measure where a project's feedback time goes, to propose the layers, commands and settings that shorten it, and to split a slow suite into sections.
Every command here is a stack's own public tool and runs on any host for any user; nothing depends on bstack, a hosted runner or a particular machine.
Everything here is a selected change that goes through the exact-diff review and apply boundary; measuring is read-only.

## Contents

- [When to apply](#when-to-apply)
- [The four layers](#the-four-layers)
- [Measure first](#measure-first)
- [Agent loop contract](#agent-loop-contract)
- [Change-scoped selection](#change-scoped-selection)
- [Workers and shared hosts](#workers-and-shared-hosts)
- [Reusing setup safely](#reusing-setup-safely)
- [Timeouts](#timeouts)
- [Tool choice](#tool-choice)
- [Splitting the suite into sections](#splitting-the-suite-into-sections)
- [Sources](#sources)

## When to apply

Skip the speed work when the suite is already fast for the project's size: a change that saves seconds on a suite that runs in seconds is not worth a diff.
The layers, their recorded times and the [timeouts](#timeouts) always apply, because they cost little and a hung test costs a whole run.
Judge "fast for the project's size" against the project's own history and the cheap wins the [measurements](#measure-first) show, not against a fixed number; projects differ too much for one target.

## The four layers

Each layer has one command and one recorded time, measured on the project rather than estimated.

| Layer | Question it answers | Typical command |
|---|---|---|
| Pre-push check | Is this change well-formed? | The maintained check command: format, lint and type check, ideally on changed files only |
| Iterate | Did my last edits break the tests they touch? | The stack's [affected command](#agent-loop-contract) |
| Full validation | Do all mandatory checks and tests pass? | The full offline command when required by project policy or fallback |
| Slow tier | Does the selector still agree with the full suite, and do slow journeys still pass? | A scheduled full run, nightly or per release batch, plus any live or end-to-end tier |

Aim for each layer to be as fast as practical for the project; there is no fixed target.
A slowdown against the project's own recorded history, or a large cheap win found by the measurements, triggers maintenance work.
A layer's time is recorded and compared, never asserted: a time on its own is not a check that fails.

## Measure first

Do not propose a speed change before measuring.
Time these separately, because the fix for each differs:

- **Queueing / contention wait:** time before any test starts because the host is busy, a queue is full, or a lock is held. Report shared-infrastructure wait and leave scheduling to the host owner.
- **Fixture & build setup:** dependency install, compile, fixture, and container startup.
- **Execution time:** the tests themselves.

Measure each of them warm (caches primed by an immediately preceding run) and cold (caches cleared by the stack's own clean command or a fresh clone), because a fix that helps only a cold run does nothing for the daily loop.
List the slowest tests with the runner's own report: `vitest run --reporter=verbose`, `pytest --durations=20`, `cargo nextest run` with its per-test timings, `go test -v` with its per-test times.
Repeat the measurement at least three times and keep the spread; a single run on a shared host is noise.
Count how many times the full suite ran per change; a suite that runs three or four times per change costs that much more than its single-run time suggests.
Label a saving observed when it was measured and estimated when it was inferred, and rank proposals by saving.

## Agent loop contract

Keep one validation declaration in the verification kit or, for a project without a kit, its native manifest.
Point to that declaration from `AGENTS.md`.
Each suite has one native implementation; optional `mise.toml` task aliases delegate once to existing native commands without recursion or mandatory adoption.
Use one full command covering every mandatory check and test, keeping full and selective commands distinct and preserving existing documented legitimate selective no-impact behaviour (for example, skipping unaffected code suites on a docs-only change while running applicable doc checks) separately from full validation.
The registered full command must run all required suites and exit nonzero on missing suites, unexpected skips, missing prerequisites, infrastructure failures, test failures and zero tests executed per required test suite (including one empty suite beside a passing one), enforcing existing applicable thresholds.
Static checks (format, lint, type check) are not test suites.
Prove normal success and an actual empty run that would otherwise exit 0, including one empty suite beside a passing one.
An intentional reduction in test count is fine; no historical inventory, count floor beyond nonempty, per-deletion approvals or new reporting protocol is required.
Reuse the project's native selector or the kit map without maintaining a second map.

A task orchestrator is a system that assigns tasks to agents and runs validation before review and merge.
When one manages delivery, the agent doing a task updates tests and selection coverage, runs targeted tests and cheap formatting, lint and static checks, and fixes failures before hand-in.
After review fixes, run the relevant regressions.
Diagnose failures before retrying expensive checks.
The orchestrator owns authoritative validation, runs the registered command in the intended checkout and trusts its exit status for suite success, while keeping generic execution integrity, timeout, cancellation, scheduling, exact revision, command identity, clean checkout, stale-result safeguards, review, merge controls and failure diagnostics.
It needs no mise-specific wrapping, approval storage, tool parsing, trust grants, diagnostic scripts or new fallback, and a missing required command fails clearly.
Independent review checks that the change does not weaken tests; a nonempty but incomplete run can escape the nonempty rule, so responsibility for selection and coverage belongs in repository scripts and review.
Local results never waive mandatory checks or independent review.
Without an orchestrator, follow the project delivery policy and run the maintained check and full suite when required.

Rejecting false-green empty runs in native runners:

| Runner | Guarding each required test suite against zero tests executed |
|---|---|
| Node (`node:test`) | Parse TAP or JSON reporter output in a small repository script (or check executed test counts per required suite) so an empty test file or one empty suite beside a passing suite exits nonzero instead of 0. |
| Vitest | Keep `passWithNoTests` disabled (`false`, the default) and run each required suite or project with an explicit nonzero check so one empty required suite beside a passing suite fails the full run. |
| pytest | Rely on pytest's exit code 5 when 0 tests are collected (never map exit 5 to 0 in full validation), and invoke each required suite separately when an empty suite must fail alongside a passing one. |
| Go (`go test`) | Wrap `go test -json` per required package set and exit nonzero when a required suite reports `[no test files]` or zero executed tests, rather than trusting exit 0 on an empty package beside a passing one. |

Affected commands by stack:

| Stack | Affected command | Note |
|---|---|---|
| Node/TypeScript with Vitest | `vitest run --since-last-run` | Compares each loaded file with the time of that test's last run, so it still selects tests right after a commit; `vitest run --changed` compares with a Git reference and is empty right after a commit. The first run is a full run, and `vitest run --clearCache` resets the record. |
| Python with pytest | `pytest --testmon` | Selects by recorded dependencies; the first run is a full run. |
| Go | `go test <affected-packages>` for the changed packages and their transitive reverse dependents | Pass every selected package explicitly; Go caches successful package results. |
| Rust | `cargo nextest run -p <crate>`, repeating `-p` for every changed crate and transitive reverse dependent; after success, run `cargo test --doc -p <library-crate>` for applicable libraries in that set | Nextest does not run documentation tests; use the library-only scope described under [Tool choice](#tool-choice). |

Derive the affected set using the [change-scoped selection](#change-scoped-selection) contract, including transitive reverse dependents and a full run when paths or dependencies are unknown.
Only proven selectors may narrow authoritative validation under the approved policy.
Verify policy changes explicitly with full validation under the previously approved requirements.

## Change-scoped selection

When full validation is slow, or when vertical-slice conventions allow fast scoped iteration, propose **change-impact analysis (CIA) / affected-test selection** using the module roots, feature conventions, and protocol boundaries declared in the project's existing design document, with a **fail-closed full fallback** on any unmapped or dynamic edge.
Reuse an existing selector, native package or import-graph tool, and `{feature}` convention templates (supporting both colocated folders and mirrored source/test trees) before adding a hand-maintained per-feature map, so adding a new feature scopes to its feature-owned tests automatically without editing a shared file.
Keep one full offline validation command alongside it.
This is a selected configuration change, not permission to narrow the suite silently.
The selector runs locally and needs no hosted CI.

1. Resolve the merge base of `HEAD` and `origin/<default-branch>`.
   Include committed, staged, unstaged, deleted and untracked paths, retaining both sides of renames.
2. Map every changed path to the architecture's declared source paths and collect touched modules plus their reverse dependents.
   Include affected test and fixture paths; unresolved dependency edges do not prove independence.
3. Combine and deduplicate affected build, lint and test commands with all mandatory checks, including applicable documentation checks on documentation-only changes.
   Run them through the maintained runner and propagate any failure.
   Keep required repository-wide checks in the maintained check command; scoped validation does not silently weaken them.
4. When a protocol module changes, include every declared dependent's tests, following reverse dependencies transitively.
   A shared schema, message, API or fixture contract change can affect callers without touching their source paths.
5. Fall back to full offline validation on any unmapped path, unresolvable base, incomplete dependency map, or validation policy, selector, dependency, build or test-infrastructure change, while preserving documented legitimate selective no-impact behaviour separately from full validation.
   Failure of the selected command is a failure, not a reason to retry a smaller set.

Print the resolved base, changed paths, selected modules and commands, and the reason for any full fallback.
When a project also records structured local capture, it may follow the optional [validation evidence schema](../schemas/validation-evidence.schema.json) for version 1 records; this schema is optional and is not a mandatory reporting protocol.
When capturing such a record, bind `base_sha` and `head_sha` to the exact requested revisions, record the actual `mode` (`full_fallback` only when a selective request runs full), report `result` as `passed` only when every selected and mandatory check ran successfully with no missing required suite, and use `failed` for a check failure or `blocked` when required validation cannot run.
Projects that opt into structured capability discovery, planning and receipt exchange may instead adopt the version 2 contract in the [verification version 2 schema](../schemas/verification-v2.schema.json) alongside unchanged version 1 behaviour.
Under version 2, module, dependency and runtime selection remain project owned, full commands stay simple, rollback to version 1 or full-only stays available, policy changes trigger trusted broader verification, and fresh same-revision comparisons with seeded faults prove selection and reuse before optimisations are trusted.
The coordinator still owns evidence validation and coordination, independent review still follows required verification, and opting in requires no live activation.
The full fallback is an explicit exception to the targeted-command preference; it must run the complete baseline rather than report a false success.

For a large cohesive module, research the stack's native related-test tooling before recommending within-module selection.
Confirm its handling of imports, dynamic loading, shared fixtures and configuration changes for this project; do not assume file proximity establishes coverage.
Keep the full module suite when the related-test tool cannot establish the affected set.
Selection saves time only when it keeps detecting real failures, so measure it rather than promising savings from source inspection.

When the suite is split into sections, map each module to the section that tests it and let the selector run the sections of the touched modules and their reverse dependents.
The per-stack section mechanisms, such as Vitest projects, pytest directories or markers, Go packages and Rust crates or nextest filters, are in [Splitting the suite into sections](#splitting-the-suite-into-sections).
A module with no section, or a path that maps to none, takes the full fallback.

Prove the selector through its public command in disposable fixtures with a clean control and independent seeded changes: a module bug, a protocol change affecting a dependent, and each full-fallback condition.
Show that each selected set includes the test that fails for the seeded bug, and that a selected failure reaches the command's exit status.
Use the project's existing fixtures and runner; do not add source-string tests that merely recognize the selector's implementation.
Record the selection, failure and fallback evidence beside the selected configuration.
During `/verification maintain`, compare selected and full results for the same revision, reusing existing evidence and recording timings and fallback reasons.
Check that a confirmed miss automatically restores full validation for the repository and flag missing enforcement.
A scheduled full run, nightly or per release batch, is the default companion to the selector and the standing miss check; a project that already runs one only reports its result here.
Each miss needs a mapping or dependency fix and a regression case through the selector's real interface.
Keep the fallback until the corrected selection is proven, and tune the map as protocols and modules evolve.

An existing project's worked example pairs a Python script named test-selection.py in its scripts directory with a validation-runner.md contract in its architecture documentation.
Its selector owns the path-to-segment map, follows reverse static imports with a documented depth limit, maps shared fixture contracts to dependent suites, and uses full validation for unknown paths or uncertain scope.
Its frontend uses native related-test selection, and periodic full local runs expose misses for mapping fixes.
These are observed design choices from that example, not a portable dependency-depth guarantee or a requirement to use its tools.
The source is private; this anonymized example supplies the pattern, and project-specific research and seeded proof remain required.

## Workers and shared hosts

Use the cores the host gives you, through the tool's own worker setting, so the host owner can cap it without editing the project.
Default to physical cores rather than logical threads, and expose the setting as an environment variable or a flag the host can override.
When several agents or lanes share one host, the cap keeps one suite from starving the rest; a fixed worker count written into the config does not.

| Stack | Setting |
|---|---|
| Vitest | `VITEST_MAX_WORKERS` or `--maxWorkers` |
| pytest with pytest-xdist | `-n auto`, capped by `PYTEST_XDIST_AUTO_NUM_WORKERS` |
| Go | `go test -p <packages>` for packages in parallel, `-parallel <tests>` within a package |
| Rust with nextest | `--test-threads <n>` or `test-threads` in the nextest config |

The check command stays a sequential fail-fast `&&` chain; parallelism lives inside each tool, not in background jobs or pipelines in the chain.
Measure before and after: more workers than the host has cores, or than the tests can use without contention for a database or port, make a suite slower.

## Reusing setup safely

Expensive setup repeated per test file, such as a browser, a database, a compiled binary or a large fixture, can often be paid once per worker.
Reuse it only when the tests prove they clean up after themselves; shared state that leaks between tests produces failures that depend on order.

Proof of cleanup:

1. Run the suite with the setup shared and again in a different order or with random ordering where the runner offers it.
2. Run each test file alone and compare its result with its result inside the whole suite.
3. Keep a leak found by either run as a failing case until the test cleans up.

| Stack | Reuse |
|---|---|
| Vitest | `isolate: false` (or `--no-isolate`) shares the environment and module state per worker; `vitest doctor` measures alternative configurations on the real suite instead of estimating them. |
| pytest | Session- or module-scoped fixtures. |
| Go | `TestMain` for package-level setup. |
| Rust with nextest | Keep nextest's process-per-test model, which isolates tests by design; move expensive setup into a cached build artifact instead. |

Cache deterministic work, such as a build keyed by its source inputs, in the stack's own cache.
Cache only results that cannot depend on the state of the machine.

## Timeouts

Every test gets a per-test timeout and the whole suite gets a ceiling, so a hang fails loudly instead of holding a run until someone notices.
Size the per-test timeout from the slowest legitimate test in the [measurements](#measure-first), and set the suite ceiling to about twice the suite's recent measured time.
Revisit both when the measured time moves; a ceiling that never fails is too loose, and one that fails on a healthy run is too tight.

| Stack | Per-test timeout |
|---|---|
| Vitest | `testTimeout` |
| pytest | `pytest-timeout`: `--timeout <seconds>` or `timeout` in the config |
| Go | `go test -timeout <duration>`, which applies to the whole package run, so also guard individual tests with a context deadline |
| Rust with nextest | `slow-timeout` with `terminate-after` |

The suite ceiling is the project's test command wrapped in the platform's own timeout mechanism; a timeout is a failure, not a retry.

## Tool choice

Prefer the fastest maintained tool that gives the same answers.
Swap an existing tool only with an equivalence proof and a measured saving:

1. Seed the same violations in a disposable copy: a type error, a lint violation and a formatting error for each rule the project enforces.
2. Run the old and the new tool through their public commands and show that both flag the same seeded violations and both pass the clean control.
3. For a test-runner swap, compare the selected tests under the same scope and configuration, including documentation tests and other test kinds the old command runs.
   Seed an independent failure in each test kind and show that both commands run it and exit nonzero; both must also pass the clean control.
4. Record the measured time of each complete command, warm and cold, and propose the swap only when the saving is worth the diff.

A tool still in beta stays a candidate; do not swap it into the check command until it is stable.
Check that no script imports an API the faster tool does not ship; for example TypeScript 7 provides no compiler API, so a script that imports the `typescript` package needs a compatible TypeScript version installed beside it.

| Check | Faster maintained candidates |
|---|---|
| Type check, Node/TypeScript | TypeScript 7 (`tsc`) |
| Lint, Node/TypeScript | Oxlint |
| Lint and format, Python | Astral's Rust-based linter and formatter; its type checker `ty` is a candidate while it is in beta |
| Lint, Go | golangci-lint with its cache |
| Test runner, Rust | `cargo nextest run`, followed after success by `cargo test --doc -p <library-crate>` only for applicable libraries in the original scope |

For Rust, preserve the old command's package, feature and compilation-target scope in nextest, and retain documentation tests only for library targets whose doctests the old command would run.
Repeat `-p <library-crate>` for those packages in the documentation-test command, preserving their feature and compilation-target settings; skip that command when none qualify, including binary-only scopes.
Propagate failure from either command; `--doc` cannot be combined with other target-selection flags such as `--bins`.

## Splitting the suite into sections

A suite split into named sections lets the iterate layer run one section instead of the whole suite.
Split along boundaries that already exist, not new ones: the module declarations in the project's design document, and then the stack's own units.
Keep one command that runs every section; the full suite is the sections together, never a different list.

| Stack | Section mechanism |
|---|---|
| Vitest | `test.projects` in the config, run with `vitest run --project <name>` |
| pytest | Directories (`pytest tests/<section>`) or markers (`pytest -m <marker>`, with markers registered in the config) |
| Go | Packages (`go test ./<section>/...`) |
| Rust | Crates (`cargo nextest run -p <crate>`); nextest filter expressions narrow only its tests, so retain applicable library documentation tests in the section using the [Tool choice](#tool-choice) scope rule, skipping the documentation-test command when none qualify |

Name each section after the module it covers, and map each module's source paths to its section so the [change-scoped selector](#change-scoped-selection) and the iterate layer use one map.
Both select the sections for touched modules and all transitive reverse dependents, with the same full fallback when paths, sections or dependencies are unknown.
Put slow, live or end-to-end tests in their own section so the daily loop skips them and the [slow tier](#the-four-layers) runs them.
After a split, run the sections together against the old full suite and confirm they report the same tests; a test that belongs to no section is silently lost.

## Sources

- Vitest, [improving performance](https://vitest.dev/guide/improving-performance) and [affected tests](https://main.vitest.dev/guide/recipes/affected-tests).
- [pytest-testmon](https://www.testmon.org/), [pytest-xdist distribution](https://pytest-xdist.readthedocs.io/en/stable/distribution.html) and [pytest-timeout](https://github.com/pytest-dev/pytest-timeout).
- Go, [the `go` command](https://pkg.go.dev/cmd/go) for test caching, `-p`, `-parallel` and `-timeout`.
- cargo-nextest: [running tests and the documentation-test limitation](https://nexte.st/docs/running/), [benchmarks](https://nexte.st/docs/benchmarks/), [why process-per-test](https://nexte.st/docs/design/why-process-per-test/) and [slow tests](https://nexte.st/docs/features/slow-tests/).
- Cargo: [`cargo test` target selection](https://doc.rust-lang.org/cargo/commands/cargo-test.html#target-selection).
- [Announcing TypeScript 7.0](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/), [Oxlint](https://oxc.rs/docs/guide/usage/linter), [Astral Python tools](https://docs.astral.sh/) and [ty](https://docs.astral.sh/ty/).
- Martin Fowler, [Continuous Integration](https://martinfowler.com/articles/continuousIntegration.html).
- Meta, [Predictive Test Selection](https://arxiv.org/abs/1810.05286).
