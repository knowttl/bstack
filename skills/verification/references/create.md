# Create a verification kit

Use this reference to interview a repo, write the kit plan and prove the generated kit.
The kit is written for the next agent, which reads it cold, mid-task, without having seen the product.

## Contents

- [Interview the repo](#interview-the-repo)
- [Record high-damage operations](#record-high-damage-operations)
- [Write the kit plan](#write-the-kit-plan)
- [Scoped test selection](#scoped-test-selection)
- [Feature files](#feature-files)
- [Helpers](#helpers)
- [What scaffold generates](#what-scaffold-generates)
- [The coverage gate](#the-coverage-gate)
- [Prove the kit](#prove-the-kit)
- [Host discovery](#host-discovery)

## Interview the repo

Answer each question from the codebase and ask the user only what the repo cannot show.

| Question | Where to look |
|---|---|
| Surface: what does a user touch? A web UI, a command line, a desktop app, an API, a library? | Entry points, README quickstart, routes, commands, menus |
| Run: how does the product start locally? | The repo's documented dev command, package scripts, Makefile, container files; note ports, environment, seed data and authentication |
| Drive: how can an agent interact with it programmatically? | Existing harnesses first, such as browser specs, expect scripts, terminal helpers, HTTP endpoints or a debug port; only then a generic recipe |
| Observe: what evidence can be captured? | Screenshots, terminal transcripts, response bodies, logs, exit codes, stored state |
| Isolate: can two instances run side by side? | Ports, data directories, profiles; if not, say so in the kit, because refusing to double-drive a shared instance beats corrupting the user's session |
| Damage: which operations can destroy or corrupt something that is not the run's own? | Scripts, cleanup and deploy code, signal and process handling, configuration, absolute paths and origins, file deletion, Git commands, contributor guidance, the repo's incident or review history, and user confirmation |

If the checkout does not build or start as it is, report the blocker precisely.
A kit written against a broken base teaches wrong steps.
When an irrelevant missing asset blocks startup, such as a static directory the service never serves, the kit may create it as clearly marked verification scaffolding and remove it in cleanup.

## Record high-damage operations

Record an operation only when the repo's code, scripts, history or contributor guidance show it, or the user confirms it, never a generic list.
Each entry names the operation, how it fails, the safe alternative and its source, distinguishing contributor guidance or user confirmation from code evidence.

| Class | Operation to look for | Safe alternative to propose |
|---|---|---|
| Process kills | Killing by name, pattern or port, or stopping a process the run did not start | Stop only what the run started, by the identifier it recorded |
| Live-state writes | Writing to a user, shared, production or developer-home location, or a service the run does not own | Write into a disposable directory or instance the run created; use a read-only or dry-run mode and observe what it actually skips |
| Hardcoded environments | Absolute paths, hostnames, origins, ports or account names | Take the value from configuration, the working directory or the run's own parameters |
| Destructive file or Git operations | Recursive delete, overwrite, force push, hard reset, branch or stash changes on a shared checkout | Delete only paths the run created, work in a disposable copy or worktree, and never rewrite shared history |

Propose the entries as a short safety section in the repo's existing contributor or design document, one line per entry.
Propose one `AGENTS.md` pointer to that section as its own selection, following the pointer guide, and write no entry into `AGENTS.md` itself.
If the repo has no such document, propose a new one only as a separate selection.
Leave a class out when no instance is shown by the repo or confirmed by the user.

## Write the kit plan

The plan follows `schemas/kit-plan.json` and is the single source for the generated files.
Every command is an argument array run without a shell, so quote nothing and expand nothing.
In any command, `{port}` is replaced by a free port, `{runDir}` by a disposable directory and `{evidenceDir}` by the evidence subdirectory for the run.

| Field | What it holds |
|---|---|
| `launch` | The command that reaches a usable state from an empty data directory, including migrations and seed data, or from a pruned snapshot copied into `{runDir}`. Ready means usable, not merely that a process answers; declare exactly one of `ready.url` or `ready.output`. A short-lived command-line tool has no server: launch builds or installs once and each drive starts its own isolated session |
| `isolation` | How two instances run side by side and what each run keeps to itself; also each side effect the kit stubs, such as jobs, webhooks and email, with how it is stubbed |
| `doctor` | One read-only command that answers whether this instance is worth driving: process up, right build, port owned by this run, authentication valid. Exit 0 means yes |
| `drive` | The harness name and the conventions that apply to every feature, such as preferring stable handles over coordinates |
| `evidence` | The directory outside the kit where proof lands, and the proof standards |
| `cleanup` | An optional command and notes. Cleanup removes what the run started, never the evidence |
| `helpers` | Scripts the kit ships, with the invocation shown |
| `coverageGate` | Optional `true` renders the feature-map [coverage gate](#the-coverage-gate) into the kit's scripts; omit it when the user does not want the gate |
| `validation` | Optional native validation declaration with `version: 1`, a `full` command and an optional proven `selective` command. |
| `selection` | Optional scoped test kit: the `fullSuite` command, its measured `fullSuiteMinutes` and the `fullSuiteRuns` (`post-merge`, `nightly`, `pre-release`) that still run it in full. Within this block, a map is required at 5 minutes or more and optional below that threshold. A mapped block also holds `sources` globs, a small always-run `core` suite, a `map` from source globs or `{feature}` templates to tests, and a `seededFault` in a mapped file. See [Scoped test selection](#scoped-test-selection) |
| `features` | One entry per user-facing feature |

A snapshot seed is optional.
Copy a pruned subset into `{runDir}`, never a symlink or the live data.

Evidence standards to state: exercise the real user path, not internal setters or test-only endpoints; capture the action and the resulting state, not only the final screen; verify side effects such as files written, rows inserted or messages sent; use mocks only where a production boundary already isolates the external system.
When the safe path is a dry run or test mode, observe what it actually skips instead of trusting its name.
Never kill by process name; stop what the run started.

## Scoped test selection

Use the installed kit schema for the validation contract.
The repository owns its validation contract with one native suite implementation: declare the project's native full command so it runs all required suites and exits nonzero on missing suites, unexpected skips, missing prerequisites, infrastructure failures, test failures and zero tests executed per required test suite (including one empty suite beside a passing one), enforcing existing applicable thresholds while keeping static checks distinct from test suites.
Intentional test-count reductions are fine, with no historical inventory, count floor beyond nonempty, per-deletion approvals or new reporting protocol required.
Keep full and selective commands distinct, adding selective validation only when its coverage and fallback are proven and preserving documented legitimate selective no-impact behaviour separately from full validation.
Independent review checks that changes do not weaken tests, and optional `mise.toml` task aliases delegate once to existing native commands without recursion.
When moving an existing declaration from a native manifest into the kit, keep one authoritative copy.
When a task orchestrator, a system that assigns tasks to agents and runs validation before review and merge, manages delivery, it runs the registered command in the intended checkout and trusts its exit status for suite success (no new reporting protocol is required; [validation evidence](../schemas/validation-evidence.schema.json) is optional for local structured capture only).
Projects that opt into structured capability, plan and receipt messages alongside unchanged version 1 may follow the [verification version 2 schema](../schemas/verification-v2.schema.json): onboarding keeps module, dependency and runtime selection project owned, preserves simple full commands and rollback to version 1 or full-only, enforces trusted broader verification on policy changes, requires fresh same-revision comparisons and seeded faults before optimisations, leaves evidence and coordination with the coordinator, keeps independent review after required verification, and requires no live activation.
The optional `selection` block below serves local `kit select`.
Omit it for full-only validation or when a native selector already owns the mapping.
Never copy the native map into the kit.

Within `selection`, a full suite under 5 minutes may declare only `fullSuite`, `fullSuiteMinutes` and `fullSuiteRuns` (keeping no test map), or opt into a complete selective map (`sources`, `core`, `map`, `seededFault`) when scoping feature iteration saves real time.
At 5 minutes or more, declaring this block requires a selective map.
Map every source file to the tests that exercise it, preferring convention-driven `{feature}` templates (such as `src/features/{feature}/**`, `crates/{feature}/**`, or paired mirrored trees like `src/main/{feature}/**` and `src/test/{feature}/**`) and native dependency-graph commands over hand-picked lists so adding a new feature scopes to its feature-owned tests automatically without editing `kit.json`.
Put the checks that must never be skipped, such as safety paths, in `core`.
`kit select` returns the core suite plus the mapped tests for a change (expanding `{feature}` per touched feature), or the full suite when any changed source file is unmapped.
`kit check` fails on each unmapped source file and proves the map by replacing `seededFault.find` with `seededFault.replace` in a scratch copy, where the selected tests must pass before the fault and fail after it.
The rendered kit skill holds the map-gap task template to file when a full run catches a failure the selected run missed.

## Feature files

Aim for the top three to five features to start, found from routes, commands, menus or docs.
Each feature declares:

- `sourcePaths`: the repo paths that implement it, as paths or `**` globs. Change-impact checks read this line, so keep it narrow and true.
- `subFeatures`: short IDs with one line each.
- `entryPoints`: every way a user reaches it.
- `preconditions` and `steps`: each step pairs one user action with an exact command, a human `expect` sentence and a machine `match` pattern tested against the command's stdout. Add `artifacts` the step must write inside `{evidenceDir}/`, avoiding the reserved `<feature id>.json` proof record.
- `gotchas`: traps that waste or invalidate a run.

Prefer stable handles, such as accessible names, data attributes, prompt strings and route paths, over coordinates and tab order.
If seed data lacks a precondition a journey needs, the journey reports a failure and the reason goes in that feature's gotchas.
Never weaken a step to make it pass.
The map is the maintained verification source: a proof that drives one convenient entry point is incomplete when the map lists others.
Keep implementation details out of the map; name user paths, handles, required state, commands and observable proof.

## Helpers

Every script the kit ships is documented with its invocation in the generated skill; a helper the reader must reverse-engineer is not a helper.
Helpers live inside the kit directory, so they are subject to the project's own lint, format and comment constraints.
Write them in the project's own language where it has one, so the kit needs no extra runtime.

## What scaffold generates

`kit scaffold` renders one change set, never overwriting an existing file:

| Path | Content |
|---|---|
| `.agents/skills/verify-<app>/SKILL.md` | Launch, Doctor, Drive, Evidence, Cleanup and Helpers sections rendered from the plan |
| `.agents/skills/verify-<app>/kit.json` | The plan, as the machine form that `kit prove` runs |
| `.agents/skills/verify-<app>/features/README.md` | The index, baseline preconditions, driving conventions and the feature entry contract |
| `.agents/skills/verify-<app>/features/<id>.md` | One file per feature with a title, summary, `Source paths:` line and four sections |
| `.agents/skills/verify-<app>/<helper path>` | Each helper |
| `.agents/skills/verify-<app>/scripts/map-coverage.mjs` | The coverage gate, only when the plan sets `coverageGate`; the helper path is reserved then |
| `.claude/skills/verify-<app>/SKILL.md` | A thin pointer to the kit |
| `AGENTS.md` | A one-line pointer, appended to an existing file or creating it |

Before applying, edit the plan and scaffold again to refresh the proposed files.
After applying, scaffold refuses existing kit files; correct the kit with `kit scaffold --update` and a plan edited from the applied `kit.json`, which keeps `kit.json` and its rendered documents consistent, and review its change set through `apply` as usual.

## The coverage gate

Render the gate with the kit by setting `coverageGate` to `true` in the kit plan; `kit scaffold` writes it into the kit's `scripts` folder and `kit check` keeps it identical to the source.
It is one dependency-free file that needs only Node and Git, runs without bstack, and contains no comments.
This skill renders it and does not wire it; the project's own check command or delivery gate runs it.

`node <kit>/scripts/map-coverage.mjs --base <ref>` finds the merge base of `<ref>` and `HEAD`, collects every file changed since it, committed or not, and reads each feature file's `Source paths:` line.
For each feature whose source paths match a changed file outside the kit, it requires one of:

- the feature file itself changed in the same range;
- a commit message in the range with a line `No-map-impact: <feature-id>: <reason>` and a non-empty reason, one line for each affected feature.

It exits 0 when every feature is covered, 1 with one line per uncovered feature naming the feature file and the first changed path, and 2 for an unusable base, kit or feature file.
A path matches a declared source path when it equals it, lies under it, or matches its `*`, `?` or `**` glob.

Limits to state when proposing it:

- It checks that the map was touched, not that it is right; any edit to the feature file satisfies it, so review and the live pass judge the content.
- It cannot find a new user-facing feature that has no feature file yet; `maintain` and review catch that.
- The trailer lives in commit messages because a gate cannot read a pull request description.
- A branch can edit the gate and the kit it is checked with, so review must read changes under the kit directory; to remove that, run a copy outside the repo.

## Prove the kit

`kit prove --app <app> --feature <id>` runs the applied kit once: launch, wait for readiness, doctor, every step of one feature, evidence capture, cleanup, and a check that the evidence is byte-identical afterwards.
One feature is enough; the map exists so later runs can cover the rest.
A failed attempt still stops the process it started, runs the cleanup command and keeps its evidence.
Failure codes name the stage: `launch-exited`, `launch-not-ready`, `doctor-failed`, `step-failed`, `step-mismatch`, `artifact-missing`, `cleanup-failed` and `evidence-lost`.
Fix harness failures through another reviewed change set.
A kit that was never executed is a draft.

If the proof ran in a stand-in for the real target, such as a container in place of a fresh machine or a local stack in place of a remote one, list every setup step the stand-in did that the target will not.
Those steps stay unverified until a run on the real target covers them.

## Host discovery

Claude Code documents project skills only under `.claude/skills/`, so the thin pointer is required for that host to find the kit; other hosts read `.agents/skills/` and the `AGENTS.md` line.
The documentation lists no `.agents/skills/` location, but discovery was not exercised in a live session, so treat it as documented behaviour rather than observed behaviour.
