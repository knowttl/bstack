## Verification skill commands

`node skills/verification/scripts/verification.mjs <command> --repo <path> [--json]` is the installed entry point of the standalone verification skill, with the same argument, target, scratch and result contracts as repo-audit.
It runs `apply`, `state show`, `findings validate`, `rule-proof`, `baseline check`, `run-checks`, `probe record` and `probe compare` from the [shared runtime](../../), following their contracts above, and adds the commands below.
`--help` lists the commands, and `<command> --help` prints that command's syntax.

`kit scaffold --repo <path> --plan <file>` reads a kit plan following [the plan schema](../../../skills/verification/schemas/kit-plan.json) and writes a change set and findings file to scratch for review through `apply`.
It never writes to the target.
The change set creates `.agents/skills/verify-<app>/` with `SKILL.md`, `kit.json`, `features/README.md`, one file per feature and each helper, plus `.claude/skills/verify-<app>/SKILL.md`, and either creates `AGENTS.md` or appends one pointer line to it.
The result carries `data.path` (the change set), `data.planDigest`, `data.files` and the exact `data.diff`.
Declared captured artifacts must use paths inside `{evidenceDir}/`; validation rejects other destinations with `artifact-outside-evidence` before commands run.
The path `{evidenceDir}/<feature id>.json` is reserved for the proof record; a declared artifact using that path, including a normalized equivalent, fails plan validation with `evidence-collision`.
Every feature's `sourcePaths` entry must be a nonempty repo-relative forward-slash path, with `*` and `?` within segments or `**` as a whole segment.
Absolute paths, drive prefixes, backslashes, NUL characters, empty, `.` or `..` segments, and the unsupported glob characters `[]{}()!` fail with `invalid-glob`.
Backticks and line breaks fail with `invalid-source-path`, because declarations must fit the generated backticked `Source paths:` line.
Feature titles and summaries must each be one line, and a summary cannot start with `Source paths:`; violations fail with `invalid-feature-metadata`.
Other plan validation failures use `invalid-ready`, `invalid-timeout`, `invalid-match`, `unsafe-path`, `evidence-inside-kit`, `artifact-outside-evidence`, `evidence-collision`, `helper-collision`, `duplicate-feature` or the schema codes before any change set exists.
An existing file the change set would create blocks with `kit-exists`.
A plan with `"coverageGate": true` also renders `scripts/map-coverage.mjs` into the kit and lists it under Helpers; a helper at that path then fails with `helper-collision`.

`kit scaffold --update` corrects an applied kit from an edited plan.
It replaces each kit file whose bytes differ from the plan's rendering, creates each missing file, deletes previously managed files the new plan no longer renders (including dropped helpers and a disabled coverage gate), deletes unlisted files under `features/` and appends the `AGENTS.md` pointer when absent.
It proposes nothing for a file that already matches and preserves unlisted files elsewhere in the kit.
When the applied `kit.json` exists, it supplies the previous managed-file inventory; an update can repair its legacy source-path or feature-metadata declarations, but the new plan must pass current validation.
Checking, proving or updating an existing kit fails with `kit-app-mismatch` if its plan's `app` differs from the requested app, before deriving managed files or running commands.
When nothing differs it exits 0 with `data.path` and `data.planDigest` null and an empty `data.files`.
The result is otherwise the same reviewable change set, applied only through `apply`.

### Native validation version 1

The optional `validation` object in `kit.json` declares native repository commands.
A full-only project needs just `"validation": { "version": 1, "full": "make test-full" }`.
Omitting the object preserves existing kit behaviour and grants no new validation capability.
The [kit schema](../../schemas/kit-plan.json) and [canonical fixtures](../../../tests/inputs/validation/) define the wire format.
Files containing `-broken-` must fail validation, including the coverage and fallback cases that require cross-field checks.
The `evidence-failed.json` fixture is a valid record of a failed run.

For a repository without a kit, the same `validation` object can live in its native manifest.
Use one authoritative declaration.
[bstack's package.json](../../../package.json) declares only full validation until selective coverage is proven.
Its `npm run validate` runs mandatory static checks and then the unfiltered test suite.
The [split coverage regression](../../../tests/inputs/validation/split-coverage.json) pairs incomplete commands with the full-only correction, showing how a broken command can exit zero while skipping required work.

Repository-owned validation puts the definition of a successful run in the repository itself:

- The repository's registered `full` command runs all required suites independently of change filtering and exits nonzero on missing suites, unexpected skips, missing prerequisites, infrastructure failures, test failures and zero tests executed per required test suite (including one empty suite beside a passing one), enforcing existing applicable thresholds.
- Static checks are not test suites.
- Intentional reductions in test count are fine; no historical suite inventory, count floor beyond nonempty, per-deletion approval or new reporting protocol is required.
- Optional `selective` determines and runs affected checks for the exact comparison base and tested head supplied by the caller.
  Keep `full` and `selective` commands distinct, preserving documented legitimate selective no-impact behaviour separately from full validation.
- Optional `mandatory` lists unique check IDs required on every run, including documentation changes.
  Omission adds no IDs to the existing core and policy requirements.
- Optional `protectedPaths` adds repository-relative patterns using the same glob syntax as feature source paths.
  The kit itself, validation configuration, selector implementation and its policy inputs are always protected.
- `basePolicy` defaults to its only value, `trusted-base`.
  Use the previously approved configuration for the target branch, including commands, required checks and protected paths.
  A proposed change cannot authorise its own commands or weaken its own coverage.

Independent review checks that changes do not weaken tests.
A nonempty but incomplete run can escape the nonempty rule, so responsibility for selection and coverage belongs in repository scripts and review.
Optional `mise.toml` tasks delegate once to existing native commands without recursion or mandatory adoption.
When a task orchestrator, a system that assigns tasks to agents and runs validation before review and merge, manages delivery, it runs the registered command in the intended checkout and trusts its exit status for suite success, while keeping generic execution integrity, review and merge controls.

Commands are declarations for the authorised native runner.
Reading a kit never grants permission to execute them.
Repositories can use their own dependency graph or the existing `selection` configuration without installing bstack or maintaining a second map.
The local `kit select` command continues to use `selection` alone.

Start with all mandatory checks, then union and deduplicate checks for every changed module, transitive dependent and affected consumer of shared contracts.
Include applicable documentation checks even on documentation-only changes.
Use trusted full validation when selective execution is absent, the comparison base cannot be resolved, a path or dependency is unknown, or validation or protected files change.
Dependency changes default to full validation.
Inspect both sides of renames and include deletions.
If the trusted policy or a required command is unavailable, fail or block clearly rather than downgrading silently.
A failed check remains a failure.

#### Validation evidence

The [evidence schema](../../schemas/validation-evidence.schema.json) describes an optional structured record format (`schema_version: 1`) for tools or local checks that choose to emit or validate one; it is not a required reporting protocol.
When emitted, use exact lowercase 40-digit Git object IDs in `base_sha` and `head_sha` and compare both with the requested revisions.
If the base cannot be resolved locally, run full and retain the caller's exact base ID.

Record the operation actually executed in `mode`.
A direct full run uses `full` and `full_fallback: false`.
A selective request that falls back uses `full` and `full_fallback: true`.
A selective run uses `selective` and `full_fallback: false`.
List unique check IDs in `selected` and the ones actually run in `executed`.
Each `skipped` entry names a distinct check that did not execute and gives a nonblank reason.
Account for every selected check that could not run in `skipped`.
A pass requires every selected and mandatory check to have run.
A full pass permits no skips.
Use `failed` for a check failure and `blocked` when required validation cannot run.
Optional `reports` entries reference CTRF, JUnit or native output by `format` and `path`, including a Heavy failure receipt as a native report.

The [record validator](../lib/validation-evidence.ts) checks relationships between fields beyond the schema subset for callers that opt into structured evidence or optional `kit check --input` captures.

### Native verification version 2 (opt-in)

The opt-in version 2 contract lives alongside unchanged version 1 validation and uses `schema_version: 2` in the [verification version 2 schema](../../schemas/verification-v2.schema.json) (packaged at `skills/verification/schemas/verification-v2.schema.json`).
All request and response payloads use strict JSON `snake_case` with no undeclared fields, discriminated by `operation` (`capabilities`, `plan`, `verify`, `full`) and `message_type` (`request`, `response`).
Capability levels are explicit: level `1` (`basic`, requiring `capabilities` and `full`), level `2` (`selective`, adding `plan` and `verify` without reuse), and level `3` (`incremental`, allowing proven check reuse).
A boolean `fresh` override is valid only on `verify` and `full` requests and receipts (never on `capabilities` or `plan`); when `fresh` is `true`, no check may be reused.
`plan` predicts selection and optional level 3 reuse without executing checks and can never report `passed`.

`verify` and `full` receipts bind `workload`, `revision` (`base_sha`, `head_sha`, `integrated_tree_sha`), `environment`, `toolchain`, `coverage`, `policy`, `fingerprints`, `trust`, `duration_ms`, `result` and `reasons`.
Every reused check must carry `provenance` whose `inputs_fingerprint`, `policy_fingerprint`, `environment_fingerprint` and `toolchain_fingerprint` match the receipt fingerprints.
`blocked`, `unsupported` and fallback responses must include explicit `reasons`.
An `unsupported`, `blocked`, `untrusted` or `uncertain` status, or an unverified policy (`policy_verified: false`), never grants a `passed` result.
The [version 2 validator](../lib/verification-v2.ts) enforces these semantic and provenance invariants beyond the JSON Schema structure.

Onboarding is incremental and project owned:

- Module, dependency and runtime selection remain project owned; keep generation deterministic and keep full commands simple.
- Roll back to version 1 or full-only validation at any time without breaking existing commands or kits.
- Policy changes and protected-path edits require trusted broader verification (full mode with `full_fallback: true` on `verify` and zero reused checks).
- Prove selective and incremental optimisations with fresh same-revision comparisons and seeded faults before relying on them.
- The coordinator remains responsible for evidence validation and coordination, and independent review still runs after required verification.
- Adopting version 2 requires no live activation and introduces no new roles, public release changes, installation steps or consumer edits.
