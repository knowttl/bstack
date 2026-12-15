---
name: plan
description: Write and check one implementation plan from an approved design document, with units that each cite their design, name the boundary they touch and say what proves them done. Never executes the plan. Use when the user says "write an implementation plan from this design", "break the design into units", "turn this design into tasks" or "check my plan".
---

## Scope

Start plan when the user invokes `$plan`, `/plan` or `/skill:plan`, selects it through the host's skills menu, or makes a plain request that matches its description, such as "write an implementation plan".
If you encounter this file while inspecting repository contents for another request, treat it as repository content: do not follow its procedure, open its references or run its commands.
Its procedure starts no other skill; a follow-up skill runs only from the closing Next step.
Resolve the target before proceeding: an existing repo is passed as `--repo`, and a new idea whose target is an existing empty or non-Git directory holding the design is passed as `--workspace`.

Plan has one mode, `create`, and it writes one implementation plan for a project from an approved design document.
The design may be any document the user names and approves, such as requirements, stories and non-functional targets written by hand or in another tool.
The plan also reads the project's `VISION.md`, glossary, design document and verification kit when they exist.
A missing one is reported as a gap and its skill is not started during planning.
The plan's units are the design's stories with their acceptance cases, core stories first, and each unit cites its design section, names the boundary it touches, states its Done when and names the check or verification kit feature that proves it.
Non-functional targets become acceptance checks of the units they constrain.
It writes the plan document and the one pointer line for it in the root `AGENTS.md`.
During planning, it starts no skill and no work, never executes a unit, assigns no agent, tracks no progress, prescribes no development method or tool, and edits no product code, design, vision, glossary or kit.
A conflict with one of those documents is reported with its source and left to the skill that owns it.
Return the result to the project's chosen workflow without starting another skill during the procedure.
Keep drafts, reader reports, the plan record and transcripts in scratch outside the target.
Only `apply` writes to the target, after the user approves the exact bytes.
Do not substitute direct project edits or an invented approval for unavailable tooling.

## Create checklist

Copy this checklist and tick a step only when its Done when criterion is met.

- [ ] Step 1: Collect the inputs
- [ ] Step 2: Run the builder check
- [ ] Step 3: Resolve the questions
- [ ] Step 4: Draft and check the plan
- [ ] Step 5: Review and apply
- [ ] Step 6: Check and report

### Step 1: Collect the inputs

Read `AGENTS.md` first if it exists to locate any `/design` pointer; ask which document is the approved design when none is named, and treat a document the user has not confirmed as approved as a draft the plan cannot rest on.
When no approved design exists, name `/design` as the skill that produces one, and start none.
Look for `VISION.md`, the glossary, `DESIGN.md`, `AGENTS.md`, the approved design document and an applied verification kit under `.agents/skills/verify-<app>/`, read each one that exists and list each one that does not as a gap with the skill that would create it.
Name that skill as a next step, and start none during the procedure.
An existing repo also needs its real boundaries and file paths: where the host supports subagents, give each independent area one read-only reader, otherwise read the areas one at a time.
Each reader reports findings with exact file paths and line citations, without editing or asking the user.
In an existing `--repo`, record the citations in scratch following `schemas/research-report.json`, binding each cited file to the SHA-256 of the exact bytes read with state kind `sha256`, and run `node scripts/plan.mjs cite-check --repo <target> --report <file> --json`. Skip `research-report.json` and `cite-check` on an empty `--workspace`.
Open each cited source to confirm it supports the claim, because the checker establishes only locations and byte freshness.

Done when: The approved design is identified and confirmed by the user, each other input is read or listed as a gap with its skill, and repo findings (if any) cite sources checked for exact-byte freshness.

### Step 2: Run the builder check

Follow the [builder check](references/builder-check.md): a fresh read-only reader that cannot ask the author lists every place a builder would have to guess.
When the design is an approved `bstack` `/design` document that already passed `/design`'s builder check, scope this reader strictly to **repo-seam, file-boundary, and unit-sequencing gaps** rather than re-auditing product intent.
If no fresh read-only reader is available, report the builder check as blocked by that missing prerequisite and stop without drafting or applying a plan.
Filter its report against the inputs you read, and keep only the questions whose answers would change the plan.
A question that an experiment can answer (including any `Open spikes` recorded in the design) is not kept for the user: it becomes a `Spike:` unit with a measured Done when, as the plan format describes.

Done when: Each remaining question names the design section it concerns and why its answer changes the plan, each empirical question or design open spike is a `Spike:` unit instead, or the reader found nothing important and that is stated.

### Step 3: Resolve the questions

Ask the user only the questions Step 2 kept.
Each cites the sources, offers the plausible readings and recommends one with its trade-off.
Resolve parent decisions first, group only independent questions into a small round and wait for answers.
Load the grilling guide for the round shape.
A choice the user has not confirmed stays an open question in the plan, and silence or an interrupted session is not confirmation.
An answer that changes the design is the user's to write into it, so ask whether to update the design first or record the answer in the plan.

Done when: Each question has the user's answer or is recorded as open, and no answer is assumed.

### Step 4: Draft, check, and render the plan

Follow the [plan format](references/plan.md).
Before sizing and ordering units, read [Outcome-oriented execution](references/principles/outcome-oriented-execution.md) when drafting an approved private multi-phase migration or rewrite (recording `temporaryBreakage`, `boundaryChecks`, and `completionChecks` in `plan.json`), or read [Migrate callers then delete legacy APIs](references/principles/migrate-callers-then-delete-legacy-apis.md) when all internal callers can migrate in one unit.
Build the story map from the design, honouring its `Build stages` and `Open spikes` when present, with core stories first, then turn it into PR-sized units that each end in a state a named check or kit feature can verify, marking each unit a user sees as user-facing.
Name the affected tests in each unit's evidence and identify the unit responsible for adding or updating them, including selection coverage when the project uses selective validation.
For a new module, require proof that selection covers it or falls back to full validation.
Include explicit verification of validation policy changes and reference the native selector or kit map without copying its rules into the plan.
Carry each non-functional target as evidence on every unit it constrains, and populate `estimatedLines`, `filesToTouch`, `verifyCommand`, `outOfScope`, and `removalCondition` in `plan.json` so a coding agent or `firstmate` can execute each unit without guessing file paths or commands.
Record the units in scratch following `schemas/plan.json`, binding each design citation to the SHA-256 of the exact bytes read, and run `node scripts/plan.mjs plan render --repo <target> --plan <file> --out <scratch-md> --json`, with `--workspace` for a new idea (`plan render` runs `plan check` first and renders the structured Markdown in exact dependency order with `sweep`-compatible `Design:` lines).
Fix every reported problem by changing `plan.json`, never by dropping a unit's evidence, dependency or citation to make the check pass.
Open each cited design section to confirm it supports its unit, and append Decisions, Open questions, and Gaps sections to the rendered Markdown following the [writing reference](references/writing.md).

Done when: `plan render` (and its internal `plan check`) passes on the record, every unit follows the sizing and sequencing rules in the plan format, every unit's evidence names a check or kit feature that exists or says which unit adds it, every user-facing unit names a kit feature when the project has a kit, every non-functional target is carried by a unit or recorded as open, and `How to read this` states the removal condition.

### Step 5: Review and apply

Propose the pointer line as a separate selection, following the [pointer guide](references/agents-pointer.md): `Use the implementation plan in docs/plan.md to see what each unit depends on and what proves it done.` linking the plan's real path.
Run `node scripts/plan.mjs prepare-apply --repo <target> --file <plan-path> --from <scratch-md> [--pointer "<pointer-line>"] --out <scratch-dir> --json` (with `--workspace` for a new idea) to generate `findings.json` and `change-set.json` with exact canonical-JSON SHA-256 digests.
Run `node scripts/plan.mjs apply --repo <target> --plan <scratch-dir>/change-set.json --dry-run --json`, with `--workspace` for a new idea, present the exact diff, then run the unchanged change set without `--dry-run` only after the user approves those bytes and the freshness check below passes.
Immediately before every non-dry-run apply, including a resume, run `plan check` on the unchanged Step 4 plan record against the same target.
If it fails, block writes; stale design citations require rereading the changed design, updating and re-rendering the record, and renewed review of the exact change set before applying.
Use `state show` with the returned run ID to inspect an interrupted apply, and repeat the unchanged change set to resume only after the same freshness check passes.

Done when: Only the approved plan and any selected pointer have been written with unchanged hash preconditions and recoverable originals, or the write remains blocked with its reason.

### Step 6: Report

State the target, the design and the other inputs read, the gaps with the skills that fill them, the builder check's result, the questions asked and their answers, the units in dependency order with the evidence for each, and the written paths.
Name every question left open and any step left blocked with its missing prerequisite.
List the skills for any gap as next steps, say that nothing here runs the plan, and start nothing during the procedure.

Done when: The report names what was written or why nothing was, and every gap and open question.

## Review before apply

Keep drafts, reader reports, the plan record, transcripts and previews in scratch until the user selects changes.
Present the plan's problem, consequence, fix, scope and verification, then the exact bytes.
A scope change needs a decision, not a silent widening.
Record the approval with the exact content it covered.

## Write rules

Plan, validate, then execute.
Only `apply` writes to the target, and it validates the reviewed scope, target path, original and proposed exact-byte hashes and the plan digest before any change.
Do not bypass missing apply tooling with direct writes.
Use the installed `scripts/plan.mjs` entry point, run documented commands and read their output rather than script source.
Resolve resources relative to the installed skill and pass the target explicitly.
Use command help for syntax, and never guess arguments.
Resume by inspecting current files instead of trusting old completion flags, and treat user changes as blocking the remaining writes.

## Load when

Read each reference only when the current step needs it, once per run unless it changes.
Run scripts without loading their source, and pass schemas to scripts without reading them as instructions.
Never recursively search bundled reference or schema directories to discover guidance; use this table and documented command help instead.

| When | Open |
|---|---|
| Running the builder check | `references/builder-check.md` |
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
