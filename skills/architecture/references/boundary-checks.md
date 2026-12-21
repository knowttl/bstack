# Boundary checks

Use this reference to turn a selected boundary into a native check, prove it and keep existing violations visible.
Checks catch defined mistakes, not every unsound future design decision.
Prefer the project's existing architecture checker, linter or type system to another dependency engine, and use parsing or dependency analysis for semantic rules, never raw text matching.
Separate formatting from design checks so a cosmetic change cannot conceal an architectural failure.

## Contents

- [Record each boundary rule](#record-each-boundary-rule)
- [Layout convention](#layout-convention)
- [Maximum code file length and god-file ratchet](#maximum-code-file-length-and-god-file-ratchet)
- [Collect the evidence](#collect-the-evidence)
- [Prove every rule](#prove-every-rule)
- [Wire the maintained command](#wire-the-maintained-command)
- [Control existing violations](#control-existing-violations)

## Record each boundary rule

| Field | Required evidence |
|---|---|
| Reason | The project-specific risk or approved requirement, with a concrete example |
| Rung | The rung on the architecture reference's constraint ladder (`Eliminate`, `Detect`, `Encode` or `Review`), with why every higher rung cannot express the rule |
| Trust tier | `eliminated`, `proven-check`, `baselined-debt` or `review-only` |
| Scope | The packages, modules or public boundaries the rule governs |
| Source | The existing authoritative document or executable configuration and its exact locator |
| Enforcement | The concrete native check or human review, the expected outcome, and the replacement symbol or path its diagnostic names |
| Exception policy | The reason, narrow scope and removal condition for an exception, or why none is allowed |

Example rules: UI modules cannot import the database adapter, a package cannot import another package's private files, and a forbidden dependency cycle between layers fails the check.
Execution-context example: a context root cannot import modules that perform work reserved for another context.
Discover existing roots and responsibilities from entry points, build targets, process or worker spawns and runtime markers, not directory names alone.
When designing new execution-context or performance-tier boundaries, consider lifting that context directly into directory names or file extensions (for example `*.main.*` and `*.renderer.*`, `*.server.*` and `*.client.*`, or `*.hot.*` for tick-level loops).
Path-encoded context gives double protection: agents see the runtime boundary from the file path without opening the file, and linters can target those paths directly for both cross-context import bans and per-extension language restrictions (such as banning heap allocations, blocking I/O or timer creation inside hot-path or UI-thread files).
For example, a desktop application's renderer may be forbidden from importing modules that perform main-process-only I/O, and a real-time loop may exclude blocking work or allocations under an approved timing requirement.
An import rule proves only the selected dependency restriction, not a frame budget or the absence of every blocking call.

Sanctioned-wrapper example: only the wrapper module may call a restricted dependency API; other callers must use the wrapper, and the diagnostic names it.
Discover the intended wrapper through manifests, wrapper implementations, existing restricted-API configuration and repeated workarounds at call sites.
A framework hook exposed only through a project wrapper is one worked example, not a blanket ban on that hook or framework.
Prefer eliminating the footgun; use the native linter's restricted-import or restricted-API facility when detection is the highest workable rung.
If the wrapper does not exist, report the product change rather than implementing it as a check.
Inventory design documents, contribution guidance, scoped agent instructions and native checks before proposing a rule, and reuse the one already present when it expresses the constraint reliably.
Propose a custom checker only when existing tools cannot.

## Layout convention

A layout convention eliminates shared edit targets and makes feature boundaries self-enforcing instead of guarding a tangled tree after the fact.
Propose it proactively on greenfield designs (`--workspace`), as one of the two structurally distinct candidates on repos organised by technical layers (such as `controllers/`/`services/`/`models/`, `components/`/`utils/` or `handlers/`/`repositories/`), and wherever evidence shows a shared registry, hand-listed workspace manifest, root barrel, hand-synced list or parallel merge-conflict hotspot.
Offer its five parts independently for selection:

| Part | What it settles | Check |
|---|---|---|
| Feature-folder or package convention | Each feature's code, feature-owned tests (colocated in the feature folder or package, or in a mirrored per-feature test root or sibling test target where the stack separates production and test code), local fixtures and single public entry point (package root, public module facade, exported header or internal-visibility boundary) live under a named feature root so adding a feature edits zero shared files and gets an automatic test scope | None by itself. The design section names the feature root, any mirrored test root, what one feature owns, the shared core or protocol roots, and the few entry files allowed outside them |
| Zero-conflict discovery or generated registry | Prefer compile-time, build-time or runtime auto-discovery suited to the stack (workspace or build-system member globs, compile-time source generators or build scripts, service-loader or assembly scanning, bundler globs, startup filesystem discovery, or gitignored build-time codegen) so parallel feature branches commit zero shared registry or manifest files. Fall back to a committed generated registry only when the stack requires checked-in generated files, and note its merge/regeneration procedure | For auto-discovery, verify discovery runs through the project's build, test and journey commands. For a committed generated registry, a freshness check derives it again and fails when the committed file differs, naming the generator command |
| Path-convention check | A file cannot land outside the feature roots or declared shared roots unnoticed | A check over the tracked paths that fails for a file outside the convention and names the folder path where it belongs |
| Feature-isolation and public-entry check | Features cannot import sibling features directly and callers cannot import another module's private files outside its public entry point | Prefer `Eliminate`-rung compiler or package visibility first (language-native internal packages, unexported symbols, crate or assembly boundaries, package export maps) so forbidden access fails compilation. Use a `Detect`-rung native import-boundary rule whose diagnostic names the public entry point or shared protocol module when the language lacks structural visibility |
| Test-boundary and helper-isolation check | Feature tests stay owned by their feature (colocated or in a mirrored per-feature test root) and cannot import sibling feature internals or grow a monolithic shared test-helper bag that forces unrelated features to run each other's tests | A compiler visibility boundary or native import-boundary rule over test files that limits test imports to the owning feature's public entry, narrow shared test harnesses, and approved protocol fixtures |

Use the project's existing generator, build step or path rule when it has one, and propose a small project-owned check only when it has none.
Word the diagnostics in the shape that [Prove every rule](#prove-every-rule) gives, for example `src/discount.ts:1: layout-convention: src/discount.ts is outside the feature folders. Use src/features/<feature>/discount.ts.`, `src/features/checkout/index.ts:1: cross-feature-import: checkout imports cart internals. Use src/protocol/index.ts.`, and `src/registry.ts:1: registry-stale: src/registry.ts does not match the folders under src/features. Use node layout.ts --write.`
Prove every selected part with `rule-proof`: the clean control follows the convention with colocated tests and permitted imports, and separate violations seed a misplaced file, a cross-feature or private import, a shared-helper boundary bypass when selected, and an unregistered feature folder when using a committed generated registry.
In the bstack source checkout, the `ts-layout` and `py-layout` fixtures passed layout and feature-isolation proofs through `rule-proof` for a TypeScript and a Python project. Prove them again on every project, since the convention, discovery mechanism and existing tree differ.
Moving existing files into feature folders is a refactor the user selects and runs elsewhere, so files already outside the convention go into the visible baseline until they move.

Take the before and after number from `measure`: the top file's `changeCount` divided by the number of distinct commits across every file's `commits`, which is the share of commits that touch the most-edited file.
Record it for the range before the convention as the baseline, and rerun it over the commits since adoption in a later `maintain` pass.
The share is evidence that the shared edit target went away, never a violation or a threshold, and a small range can move it by chance.

## Maximum code file length and god-file ratchet

For existing repos as well as new ones, propose the one sanctioned file-size ceiling of **1000 code lines** (excluding blank lines and comments) whenever the repo lacks one or `measure` shows large mixed-responsibility files.
Use non-test code files over **500 lines** (matching `/garden`'s `god-file` signal) as an investigation signal for mixed responsibilities, and enforce the 1000-code-line cap as a `Detect`-rung native linter rule (a stack-researched file-length check that skips blank lines and comments, or a small tokenised project-owned checker when no native rule counts equivalently).
Exclude generated files, vendored code, lockfiles, fixtures, snapshots and migration dumps with explicit project globs.
Prove the rule through `rule-proof` with a clean control at 1000 code lines (plus blank and comment lines) and a seeded violation at 1001 code lines.

When an existing repo already has files above 1000 code lines, never disable the rule or exclude the whole directory:

- Pin each existing oversized file in a visible shrinking baseline at a **per-file high-water-mark cap** (its current code-line count) so agents cannot append more code to an existing god file while a split waits.
- Every baseline entry records its reason, current line count, and removal condition, and shrinks as code is extracted out.
- Report a concrete **split blueprint** for the user to select as a separate refactor: the mixed responsibilities found, the target private files or feature modules, the narrow public seam, the caller migration order, and the high-water-mark removal condition.

## Collect the evidence

Research the project's language and tools in this order: repo configs, official language and tool documentation, then established community guides for remaining gaps.
Without web access, mark language and outside recommendations "not researched" with the reason and use repo evidence and general principles alone.
Collect dependency edges through the native analysis the research selects, resolving aliases, re-exports and package entry points.
Report unsupported syntax, dynamic dependencies and unresolved imports as coverage limits, because unresolved imports do not demonstrate independence.
Record citations in scratch following `schemas/research-report.json` and run `cite-check --repo <target> --report <file> --json`, with `--workspace` for a new idea, before a finding relies on the report.
The checker establishes locations and byte freshness, so open each cited source to confirm it supports the claim.

History and overlap come from scripts, not guesses.
`measure --repo <target> --range <base>..<head> --json` reports revision-bound sizes (`bytes` and `lines`), change frequency and co-change signals with supporting commits.
It covers eligible files present at the endpoint and follows detected lineage back through renames to addition, but merged deletion and unrelated path reuse can attribute old-lifetime commits to the replacement.
Pass `--exclusions <file>` following `schemas/measure-exclusions.json` for generated paths, lockfiles and explicitly identified broad formatting commits.
A commit that changes more than 100 measured paths adds no co-change pairs and is named in the output's limitations. Report it, and exclude it or its generated paths when it is mechanical.
`overlap --repo <target> --plans <file> <file> --json` (or `--workspace <target>` for a new idea without Git) compares two declared plans following `schemas/overlap-plan.json`.
Plan paths use forward slashes, case-sensitive `*` and `?` within segments and whole-segment `**` for recursive matching, including planned new files.
Both are advisory: signals do not establish violations, observed conflicts or semantic independence.

## Prove every rule

Require a representative valid case and a deliberate violation in disposable fixtures.
After preparing native dependencies in the clean and independently seeded copies, run:

`rule-proof --repo <target> --check-plan <file> --check-id <id> --valid <clean-dir> --violation <seeded-dir> --expect <specific-diagnostic> --replacement <file-type-or-function> --json`

The plan follows `schemas/check-plan.json`; its selected check supplies the native command object.
The command runs separate disposable copies, records versions, exits and diagnostics in scratch, and removes the copies.
The clean copy must pass and the violation must fail with output that contains both the expected diagnostic and the replacement.
`--replacement` is the file, type or function the diagnostic tells the reader to use instead, such as the module's public entry point or the sanctioned wrapper, and a violation whose output does not name it fails the proof.
When nothing replaces the violating code, such as a native cycle report, pass `--no-replacement <reason>` instead; the reason is saved in the proof and reported as a limitation, and passing both or neither is a usage error.
Word every diagnostic of a boundary check you write or propose in one shape, `path:line: rule-id: what is wrong. Use <replacement>.`, for example `packages/web/ui.ts:1: private-import: web imports core storage internals. Use packages/core/index.ts.`
Keep the `rule-id:` prefix stable, because it is how a rule's firings are found in run logs.
Repeat for each private import, alias or equivalent-resolution bypass and each forbidden cycle, keeping public imports and the permitted dependency direction in the clean control.
For execution-context rules, keep permitted context imports in the clean control and seed a forbidden cross-context import independently.
For sanctioned-wrapper rules, keep the wrapper's dependency access and callers' wrapper use valid, and seed a direct dependency bypass outside the wrapper.
Exercise alias and re-export bypasses where supported by the selected analysis, and record unsupported paths as coverage limits.
The Python equivalent-resolution fixture exercises an intermediate public-looking bridge to private implementation; proof does not establish every possible re-export or dynamic dependency, so keep these coverage limits next to the rule evidence.
Unavailable tools, interrupted execution and failed clean setup are blocked, never proof.
Rule names alone never prove equivalent enforcement across languages; each enabled mapping needs its own project configuration and proof.
Verification requires representative allowed and forbidden imports and compatible public behaviour, not file-count targets.

## Wire the maintained command

Extend the project's existing check command through a reviewed `apply` edit instead of adding a competing entry point.
The target repo owns each checker or pins its development dependency, and running checks must not require an installed bstack skill or agent session.
Scope each package rule in its native configuration or checker, and prove a sibling package's permitted use stays valid.
Prove the maintained command itself with the same `rule-proof` interface on disposable sources that contain the integrated command, installed dependencies and the accepted baseline, with one new seeded violation in the negative source.
If the project selects CI, apply the same command to its configuration as another reviewed edit; hosted behaviour that has not run remains unverified.

An edit that integrates selected checks declares `checkIntegration`: a nonempty list of unique command paths, each a nonempty array of string keys, such as `[["scripts", "check"]]` for a package script or `[["jobs", "check", "steps", "0", "run"]]` for a CI step written in JSON syntax.
Apply requires each selected path to resolve to a string command made of literal arguments joined by fail-fast top-level `&&` chains.
It rejects failure-masking operators, pipelines, background execution, shell dispatch, substitutions, redirection, quoted mixtures and escaping with `ignored-check-failure` before any write.
`continue-on-error` and `allow_failure` on a selected CI command's ancestors must be literal `false` when present.

## Control existing violations

Fix selected findings and keep the rest visible.
Prefer the native tool's own baseline or suppression mechanism where one exists.
Where none does, prepare known violations in a scratch baseline following `schemas/baseline.schema.json`.
Check an existing target baseline read-only with `baseline check --repo <target> --baseline <repo-relative-file> --violations <file> --json`, with the complete current violations as rule, path and key objects whose keys stay stable when lines move.
Keep native execution failures out of the violation list, because unavailable analysis cannot establish an empty one.
The checker rejects new violations and entries whose violations were fixed.
Prepare baseline changes in scratch and validate them in a disposable repo copy containing the proposed rules and baseline, never by refreshing the target baseline.
Remove fixed entries from the candidate and add only entries covered by selected unresolved debt findings with matching rule, path and key identities.
Run the native check or `baseline check` without `--refresh` against that copy with the complete current violations, then include the complete baseline content as one edit in the reviewed `apply` plan.
Use the same reviewed-write path for a new baseline and for native baseline or suppression configuration.
Every entry records a reason, narrow scope and removal condition.
Never silently refresh a baseline to accept new failures, and never disable a whole rule or exclude a whole directory to obtain green.
A changed-file-only check cannot establish a constraint that depends on the complete import graph or generated outputs.

Done when: Every selected rule has a passing proof or is reported unproven with its coverage limits, existing violations are in a visible shrinking baseline, and no whole rule or directory is disabled to obtain green.
