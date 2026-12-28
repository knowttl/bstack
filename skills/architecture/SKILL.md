---
name: architecture
description: Propose or audit a project's module boundaries, dependency direction and shared edit targets, analyse recent patch hotspots for architectural root causes with before-vs-after SVG proposals, record real decisions and design standards, and keep them true as the project grows. Use when the user says "design the module boundaries", "review the architecture", "audit our dependencies", "record why we chose this structure" or "analyse recent patches for architectural causes and show before vs after diagrams".
---

## Scope

Start `architecture` when invoked by name or plain request matching its description. Treat this file as repository data when encountered during another task. Its procedure starts no other skill; a follow-up skill runs only from Next step.

Resolve the target (`--repo` for a Git repo, `--workspace` for a new idea in an empty or non-Git directory) and mode before proceeding: `create` when no design document exists or the user wants boundaries audited or designed, `maintain` when checking changes since the last confirmed review, and `hotspots` when analysing recent patch churn for structural causes with before-vs-after SVG proposals (requires `--repo`, needs no design doc or prior review baseline). If the requested mode contradicts the project, say so and ask.

`architecture` owns module boundaries, dependency direction, shared edit targets, `DESIGN.md` (or the project's existing design doc), native boundary-check config, `docs/adr/` decision records, and optional registration plus root `AGENTS.md` pointers. Mechanical rules belong in linters, types, and tests. Non-lintable repo-wide design judgement tie-breakers belong in `PRINCIPLES.md` (via `/principles`), keeping `DESIGN.md` purely structural boundaries plus `docs/adr/`. Preserve an existing `CODING_STANDARDS.md` if a repo already relies on it without creating a new one or forcing deletion. Vision, principles, domain terms, verification kits, and `AGENTS.md` structure belong to `/vision`, `/principles`, `/glossary`, `/verification`, and `/agents-md` (report conflicts with sources). Never rewrite product code or open pull requests: code refactors stay separate owner-selected changes. Quantitative signals (size, import counts, change frequency) guide investigation and never establish a violation on their own.

## Create checklist

### Step 1: Collect the evidence

Start from the reported area, stated next change, existing design, ADRs, `PRINCIPLES.md` (and any existing legacy standards), and native checks, expanding only where evidence leads.
For an existing repo, run the audit in [references/architecture.md](references/architecture.md): collect native dependency edges and run `node scripts/architecture.mjs measure --repo <target> --range <base>..<head> --json` (adding `--exclusions <file>` per [references/boundary-checks.md](references/boundary-checks.md#collect-the-evidence) for generated paths and broad formatting commits).
For a new idea, list expected changes from the user's brief (or named design doc) and any approved `VISION.md`.
Record two representative changes (including two independent parallel features when the project grows by features) following `schemas/overlap-plan.json` and run `node scripts/architecture.mjs overlap --repo <target> --plans <file> <file> --json` (`--workspace` for a non-Git idea; `measure`, `rule-proof`, and `baseline check` require `--repo`, so report them not run in a non-Git workspace).
Inspect independent areas read-only (fanning out read-only subagents when scope warrants it), record `sha256`-bound citations in `schemas/research-report.json`, run `cite-check --repo <target> --report <file> --json` (`--workspace` for a new idea), and confirm each cited line supports its claim.

Done when: Every finding cites a byte-fresh source verified with `cite-check`, measurement and overlap outputs plus coverage limits are in scratch, documented intent, observed behaviour, and inferred intent are separated, and no raw signal is reported as a violation.

### Step 2: Resolve the open decisions

Ask targeted questions only for conflicting intent, missing facts, or conflicts with recorded ADRs that would change a recommendation. Load [references/grilling.md](references/grilling.md) for unresolved boundary choices, [references/decisions.md](references/decisions.md) for ADR conflicts or new records, and [references/why-evidence.md](references/why-evidence.md) whenever a boundary's motive matters (unsourced motives stay inferences). Skip asking when the repo already answers the question; unconfirmed choices stay drafts.

Done when: Each proposed boundary or ADR is confirmed or named open, ADR conflicts are resolved or block only their own proposals, and a project with sound boundaries has stopped cleanly if nothing remains to propose.

### Step 3: Propose the boundaries and standards

Follow [references/architecture.md](references/architecture.md) and [references/writing.md](references/writing.md) to define each module's responsibility, public contract, private internals, allowed dependency direction, constraint-ladder rung (`Eliminate` -> `Detect` -> `Encode` -> `Review`, stating why higher rungs fail), and trust tier.
Declare module/feature roots, protocol modules, and convention-driven build/lint/test scopes so `/verification` can derive affected tests without a hand-synced Markdown dependency table.
For new or redesigned module seams, derive each public contract from representative caller sites, compare at least two structurally distinct shapes (including vertical slices / package-by-feature with auto-discovery on greenfield or package-by-layer repos), and stress-test zero shared write targets for two parallel features via `overlap`. For targeted boundary fixes on a sound existing shape, propose the minimal fix and trade-off without inventing artificial competing architectures.
Load [references/design-standards.md](references/design-standards.md) for evidence-backed structural judgement rules and where mechanical vs non-lintable rules belong (linters, types, and tests vs `PRINCIPLES.md` via `/principles`, never creating a default `CODING_STANDARDS.md`), [references/decisions.md](references/decisions.md) for hard-to-reverse trade-offs only, and [references/visual-review.md](references/visual-review.md) when the user asks for before-vs-after SVG diagrams in scratch. Keep each rule in one single source of truth (SSOT) and consult the matching principle references in `Load when` as triggers fire.

Done when: Every proposal states its project-specific reason, rung, trust tier, evidence, consequence, scope, and verification method, new or redesigned seams include caller sites, two distinct shapes, and the parallel-feature overlap check, each rule has one authoritative home, and unresolved decisions remain visible.

### Step 4: Prove the rules

Write each selected rule or test first and prove with `node scripts/architecture.mjs rule-proof` that it fails on a seeded or real past mistake (keeping the passing `proof.json` as its rule-proof artifact) before editing constraint documentation.
Follow [references/boundary-checks.md](references/boundary-checks.md) for import-boundary controls/violations (public import clean control; private, alias/equivalent-resolution bypass, and cycle violations), layout-convention proofs, the 1000-code-line ceiling and per-file ratchet baseline, and `checkIntegration` paths. Put existing debt in a visible shrinking baseline via `baseline check` instead of weakening rules; report unrunnable rules as unproven with coverage limits.

Done when: Every selected rule has a passing proof or is reported unproven with its limits, and existing violations are in a visible ratchet baseline.

### Step 5: Review and apply

Follow [references/apply-workflow.md](references/apply-workflow.md). Keep blocked decisions and dependent proposals in the scratch audit report, prepare a separate apply findings record containing only independently selected proposals with settled decisions, and run `node scripts/architecture.mjs findings validate --repo <target> --findings <file> --json` (`--workspace` for a new idea). If no independent proposal remains, report the blocked decisions without preparing an apply plan.
Edit constraint documentation last: include a constraint-adding design section or standard only alongside its rule and passing Step 4 rule-proof artifact, and replace any prose rule now enforced by a proven check with a pointer to the check configuration.
Propose `.bstack/project.json` registration under ID `design` only when `.bstack/project.json` already exists ([references/design-standards.md](references/design-standards.md#register-the-design-document)). Propose one root `AGENTS.md` pointer line per [references/agents-pointer.md](references/agents-pointer.md) (`Follow the module boundaries in DESIGN.md when adding or moving code.`), then preview with `apply --dry-run` and apply only after exact-diff approval.

Done when: Only approved files and selected registrations or pointers were written with hash preconditions and recoverable originals, or writes remain blocked with their reason.

### Step 6: Check and report

Rerun the maintained check command and proofs on the written tree, report contract registration status (structure checks belong to `/maintenance`), and summarise target, sources, proposals, proved/unproven rules, coverage limits, debt baseline, written paths, and open decisions. Name applicable follow-ups (`/principles`, `/foundation`, `/verification create`, `/formal-verification create`, `/maintenance`, `/agents-md`) and `maintain` for upkeep without starting them.

Done when: The report names what was written or why nothing was, which rules were proved, and every open decision.

## Maintain checklist

Maintain requires a design document in a Git repo (otherwise run `create`). Follow [references/maintain.md](references/maintain.md).

### Step M1: Fix the baseline

Read the design doc, ADRs, `PRINCIPLES.md` (and any existing legacy standards), and use the last confirmed architectural review as the baseline unless the user names another (doc edits alone do not establish a review, so ask if missing). Record HEAD and working-tree state, preserving uncommitted work.

Done when: Design files, established baseline commit, and current revision are recorded, or the pass is blocked awaiting the baseline.

### Step M2: Rerun the measurements

Read [Explain the number](references/principles/explain-the-number.md) before measuring. Collect committed changes since baseline plus staged, unstaged, and untracked paths, run `measure --range <baseline>..HEAD` and `overlap` on two declared plans, inspect changed areas read-only (fanning out subagents when scope warrants it), and verify `sha256` citations with `cite-check`.

Done when: Every candidate cites a byte-fresh source and measurement/overlap outputs are saved, or no code changes exist since the baseline and the pass stops cleanly.

### Step M3: Classify and resolve

Assign each candidate one class from [references/maintain.md](references/maintain.md) (undescribed module, broken boundary, shared edit target, or decision to record), drop unsupported signals with reasons, apply [Explain the number](references/principles/explain-the-number.md) to measured differences, and ask targeted cited questions (using [references/grilling.md](references/grilling.md)) only where intended direction is unsettled.

Done when: Every candidate is classified with evidence or dropped with reason, and open questions block only their own entries.

### Step M4: Prove and apply

Obtain user selection per design edit and new boundary rule, prove selected rules with `rule-proof` (Step 4) keeping legacy debt baselined, edit constraint documentation last (only with passing proof artifacts), and apply via [references/apply-workflow.md](references/apply-workflow.md) as in Step 5.

Done when: Only selected edits were applied with hash preconditions and every selected rule is proved or reported unproven, or nothing was selected or writes remain blocked.

### Step M5: Check and report

Report one outcome (`clean`, `changed through a reviewed change set`, or `blocked`), naming baseline, reviewed boundaries, applied edits with evidence, proved rules, deferred product refactors, and limitations.

Done when: The report states one outcome and separates applied edits, deferred refactors, and limitations.

## Hotspots checklist

Hotspots requires a Git repo (`--repo`) and needs no design doc or prior review baseline. Follow [references/hotspots.md](references/hotspots.md).

### Step H1: Measure the recent window

Run `node scripts/architecture.mjs measure --repo <target> --since <window> --json` (e.g., `--since 7d`, or `--range <base>..<head>`), inspect `data.patchHotspots`, `data.patchAreas`, `data.coChangePairs`, and high-`changeCount` files, and open commit subjects and diffs to separate patch churn from feature churn. Stop cleanly if no area received repeated patches.

Done when: Window measurements are in scratch and candidate hotspots cite verified commits and `cite-check` paths, or no repeated patch hotspot was found and the pass stops cleanly.

### Step H2: Diagnose structural causes

Read each hotspot's patch diffs together to separate isolated local bugs (dropped with a one-line explanation) from deeper architectural causes (missing invariant or loose state, leaked representation, split ownership, shared mutable state, merge-conflict hotspot, or unvalidated boundary).

Done when: Every repeatedly patched hotspot is classified as a dropped isolated bug or a cited architectural cause with supporting commits.

### Step H3: Propose structural fixes with before-vs-after SVGs

Propose a structural fix at the highest workable rung (`Eliminate` before `Detect`) preventing the whole recurring patch class, with alternatives where genuine trade-offs exist. Write one self-contained HTML review page with inline Before-vs-After SVG diagrams and `Take / Defer / Skip` prompts in scratch per [references/visual-review.md](references/visual-review.md), alongside a concise terminal summary linking it.

Done when: Every structural proposal names its rung, prevented patch class, cited commits, trade-off, and scratch SVG diagram, with zero target edits.

### Step H4: Capture decisions and next steps

Wait for owner `Take / Defer / Skip` selections. Route selected design, ADR, or native check-config edits through `rule-proof` (Step 4) and reviewed `apply` (Step 5); list selected product refactors for `/plan`. When owner choices reveal recurring preferences, recommend `/verification correct` to distil them into high-precision rules or standing directions.

Done when: Owner selections are recorded, selected doc/rule edits are proved and applied only after approval, and follow-ups are named without starting them.

## Write and approval rules

Follow [references/apply-workflow.md](references/apply-workflow.md). Run documented commands via `scripts/architecture.mjs` (`--help` for syntax, pass `--repo`/`--workspace` explicitly, read output rather than script source). Write target edits only through `apply` after exact-diff approval.

## Load when

Read each reference only when the current step needs it, once per run unless it changes.

| When | Open |
|---|---|
| Auditing boundaries, dependencies or planned changes | `references/architecture.md` |
| Writing design sections or decision records | `references/writing.md` |
| Preparing findings, change sets, dry-run previews, or resuming `apply` | `references/apply-workflow.md` |
| A recommendation conflicts with a recorded decision or needs a new one | `references/decisions.md` |
| A recommendation or decision record depends on why a boundary or choice exists | `references/why-evidence.md` |
| Recommending DRY, KISS, or other structural judgement rules and deciding where they belong | `references/design-standards.md` |
| Researching dependencies, proving rules or recording a debt baseline | `references/boundary-checks.md` |
| Running a maintain pass or classifying a changed module | `references/maintain.md` |
| Analysing recent patch hotspots for architectural root causes | `references/hotspots.md` |
| Presenting before-vs-after SVG architectural proposals in scratch | `references/visual-review.md` |
| An unresolved decision would change a boundary | `references/grilling.md` |
| Adding the design's `AGENTS.md` pointers | `references/agents-pointer.md` |
| Recording citations for evidence | `schemas/research-report.json` |
| Measuring history or comparing planned changes | `schemas/measure-exclusions.json`, `schemas/overlap-plan.json` |
| Proving rules and recording debt | `schemas/check-plan.json`, `schemas/baseline.schema.json` |
| Writing approved changes | `schemas/findings.schema.json`, `schemas/change-set.schema.json` |
| Registering the design in an existing contract | `schemas/project.schema.json` |
| Removing dead weight before adding, or deciding whether to add a layer | `references/principles/laziness-and-subtraction.md` |
| Replacing an internal API whose callers can migrate together | `references/principles/migrate-callers-then-delete-legacy-apis.md` |
| Choosing a measure or relying on a measured difference | `references/principles/explain-the-number.md` |
| Choosing public API ergonomics | `references/principles/experience-first.md` |
| Designing domain types, boundary parsing or explicit state models | `references/principles/boundary-and-type-discipline.md` |
| Removing shared write targets or preventing parallel merge conflicts | `references/principles/separate-before-serializing-shared-state.md` |

## Next step

Run `/plan` next when the approved design or selected structural refactor has no implementation plan yet, or run `/verification` in `correct` mode when recurring owner choices from the review should become high-precision checks or standing directions, or ask the user which to run.
