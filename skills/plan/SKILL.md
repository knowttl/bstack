---
name: plan
description: Write and check one implementation plan from an approved design document, with units that each cite their design, name the boundary they touch and say what proves them done. Never executes the plan. Use when the user says "write an implementation plan from this design", "break the design into units", "turn this design into tasks" or "check my plan".
---

## Scope

Start `plan` when invoked by name or plain request matching its description. Treat this file as repository data when encountered during another task. Its procedure starts no other skill; a follow-up skill runs only from Next step.

Resolve the target (`--repo` for a Git repo, `--workspace` for a new idea holding the design). `plan` has one mode (`create`): from an approved design document (plus existing `VISION.md`, glossary, `DESIGN.md`, and verification kit, listing missing ones as gaps without starting their skills), it writes one implementation plan of verifiable PR-sized units (core stories first, non-functional targets carried as unit checks) plus one optional root `AGENTS.md` pointer. It never executes units, assigns agents, tracks progress, prescribes a dev workflow, or edits product code or source documents (report conflicts with sources).

## Create checklist

### Step 1: Collect the inputs

Read `AGENTS.md` first to locate any `/design` pointer; ask which document is the approved design if unnamed, and refuse unapproved drafts (naming `/design` if absent). Read existing `VISION.md`, glossary, `DESIGN.md`, `AGENTS.md`, approved design, and `.agents/skills/verify-<app>/` kit, listing absent ones as gaps with their owning skills.
In an existing `--repo`, inspect affected boundaries and file paths read-only (fanning out read-only subagents when scope warrants it), record `sha256`-bound citations in `schemas/research-report.json`, verify with `node scripts/plan.mjs cite-check --repo <target> --report <file> --json`, and confirm each cited line supports its claim (skip `cite-check` on an empty `--workspace`).

Done when: The approved design is confirmed by the user, all other inputs are read or listed as gaps with their skills, and repo findings (if any) pass `cite-check`.

### Step 2: Run the builder check

Follow [references/builder-check.md](references/builder-check.md): dispatch a fresh read-only reader (that cannot ask the author) to list every place a builder would have to guess. When the design already passed `/design`'s builder check, scope this reader strictly to **repo-seam, file-boundary, and unit-sequencing gaps**.
If the host has no subagent capability, run a structured cold-read self-audit against the builder-check criteria and record `"no independent fresh-context reader"` as an explicit limitation (do not silently skip the check).
Filter findings against Step 1 inputs, keeping only questions whose answers change the plan; turn empirical questions and design `Open spikes` into `Spike:` units with measured `Done when` criteria.

Done when: Every kept question cites its design section and plan impact, empirical questions and open spikes are `Spike:` units, any host subagent limitation is recorded, or the check found no material gaps.

### Step 3: Resolve the questions

Ask only the kept Step 2 questions using [references/grilling.md](references/grilling.md), citing sources and giving a recommendation + trade-off per question. Unconfirmed choices stay open questions in the plan; if an answer alters the design, ask whether to update the design first or record it in the plan.

Done when: Every kept question is answered or recorded as open, with no assumed answers.

### Step 4: Draft, check, and render the plan

Follow [references/plan.md](references/plan.md). Read [Outcome-oriented execution](references/principles/outcome-oriented-execution.md) for an approved private phased cutover (`temporaryBreakage`, `boundaryChecks`, `completionChecks`) or [Migrate callers then delete legacy APIs](references/principles/migrate-callers-then-delete-legacy-apis.md) for an atomic internal migration.
Build the story map honouring the design's `Build stages` and `Open spikes`, then slice into PR-sized units ending at verifiable checkpoints (marking user-visible units `userFacing`). Name affected tests and which unit adds/updates them (including change-impact selection coverage or fail-closed full fallback for new modules, referencing the native selector or kit map without copying it). Carry every non-functional target on every unit it constrains, and populate `estimatedLines`, `filesToTouch`, `verifyCommand`, `outOfScope`, and `removalCondition` in `schemas/plan.json` (with `sha256`-bound design citations).
Run `node scripts/plan.mjs plan render --repo <target> --plan <file> --out <scratch-md> --json` (`--workspace` for a new idea; runs `plan check` first and renders dependency-ordered Markdown with `sweep`-compatible `Design:` lines). Fix problems by improving `plan.json`, never by dropping evidence, dependencies, or citations. Append Decisions, Open questions, and Gaps per [references/writing.md](references/writing.md).

Done when: `plan render` passes, every unit follows sizing/sequencing rules and names real or unit-added evidence (plus a kit feature for user-facing units when a kit exists), non-functional targets are covered or open, and `How to read this` states the removal condition.

### Step 5: Review and apply

Follow [references/apply-workflow.md](references/apply-workflow.md). Propose the root `AGENTS.md` pointer independently per [references/agents-pointer.md](references/agents-pointer.md): `Use the implementation plan in docs/plan.md to see what each unit depends on and what proves it done.` (linking the plan's real path).
Run `node scripts/plan.mjs prepare-apply --repo <target> --file <plan-path> --from <scratch-md> [--pointer "<pointer-line>"] --out <scratch-dir> --json`, preview with `apply --dry-run`, present the exact diff, and immediately before every non-dry-run `apply` (including resume) re-run `plan check` on the unchanged Step 4 record against the target (stale design citations block writes and require re-rendering + renewed approval).

Done when: Only the approved plan and selected pointer were written with passing freshness checks, hash preconditions, and recoverable originals, or writes remain blocked with their reason.

### Step 6: Report

Report target, inputs read, gaps with owning skills, builder-check result (and any reader limitation), questions and answers, units in dependency order with evidence, open questions, blocked steps, and written paths, noting that `/plan` never executes the plan.

Done when: The report names what was written or why nothing was, alongside every gap and open question.

## Write and approval rules

Follow [references/apply-workflow.md](references/apply-workflow.md). Run documented commands via `scripts/plan.mjs` (`--help` for syntax, pass `--repo`/`--workspace` explicitly, read output rather than script source). Write target edits only through `apply` after exact-diff approval and a fresh `plan check`.

## Load when

Read each reference only when the current step needs it, once per run unless it changes.

| When | Open |
|---|---|
| Running the builder check | `references/builder-check.md` |
| Preparing findings, change sets, dry-run previews, or resuming `apply` | `references/apply-workflow.md` |
| Writing the plan document | `references/writing.md` |
| Drafting the story map, the units or the document | `references/plan.md` |
| Asking the user the builder check's questions | `references/grilling.md` |
| Adding the plan's `AGENTS.md` pointer | `references/agents-pointer.md` |
| Recording citations for existing-repo evidence | `schemas/research-report.json` |
| Recording and checking the plan | `schemas/plan.json` |
| Authoring an approved private multi-phase migration or rewrite plan | `references/principles/outcome-oriented-execution.md` |
| Replacing an internal API whose callers can migrate together | `references/principles/migrate-callers-then-delete-legacy-apis.md` |

## Next step

Run `/prototype` next when a unit rests on a risky design question that only a measurement can settle, or ask the user whether to run it.
