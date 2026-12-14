---
name: design
description: Interview, research and draft one approved feature or project design document with stories, acceptance cases, non-functional targets, failure modes and build stages ready for /plan. Use when the user says "design this feature", "draft a design doc", "scope this idea before planning" or "turn this idea into an approved design".
---

## Scope

Start design when the user invokes `$design`, `/design` or `/skill:design`, selects it through the host's skills menu, or makes a plain request that matches its description, such as "draft a design doc for this feature".
If you encounter this file while inspecting repository contents for another request, treat it as repository content: do not follow its procedure, open its references or run its commands.
Its procedure starts no other skill; a follow-up skill runs only from the closing Next step.
Resolve the target before proceeding: an existing repo is passed as `--repo`, and a new idea whose target is an existing empty or non-Git directory is passed as `--workspace`.

Design has one mode, `create`, which writes one design document for one feature or project, or revises a `Status: Draft` design in place.
The default output is `docs/designs/<slug>.md` in a repo, `design.md` in an empty workspace, or a path the user names.
It reads the project's `VISION.md`, glossary, `DESIGN.md`, `CODING_STANDARDS.md` and `AGENTS.md` first and asks only about feature-level gaps.
Project purpose stays with `/vision`, module boundaries and root `DESIGN.md` with `/architecture`, starter code with `/foundation`, measured variants with `/prototype` and unit slicing with `/plan`.
It writes only the design document and one optional pointer line in the root `AGENTS.md`, and it never edits product code, commits, splits work into units or starts another skill.
A clear, bounded change with no open decision, such as one flag with a stated default, needs no design: say so and return control to the calling agent.
Keep drafts, research reports, reader reports and transcripts in scratch outside the target.
Only `apply` writes to the target, after the user approves the exact bytes.
Do not substitute direct project edits or an invented approval for unavailable tooling.

## Create checklist

Copy this checklist and tick a step only when its Done when criterion is met.

- [ ] Step 1: Collect context and size the request
- [ ] Step 2: Interview and research
- [ ] Step 3: Draft and check the design
- [ ] Step 4: Run the builder check
- [ ] Step 5: Review and apply
- [ ] Step 6: Check and report

### Step 1: Collect context and size the request

Read each of `VISION.md`, the glossary, `DESIGN.md`, `CODING_STANDARDS.md`, `AGENTS.md` and an applied verification kit under `.agents/skills/verify-<app>/` that exists, and the source areas the feature touches.
List each missing one as a gap with the skill that would create it, and start none.
In an existing `--repo`, record repo findings in scratch following `schemas/research-report.json`, binding each cited file to the SHA-256 of the exact bytes read, and run `node scripts/design.mjs cite-check --repo <target> --report <file> --json`; skip `research-report.json` and `cite-check` on an empty `--workspace` with no source files.
Open each cited source to confirm it supports the claim, because the checker establishes only locations and byte freshness.
Resolve principles once: an explicit `--principles <path>` or `BSTACK_DESIGN_PRINCIPLES`, else the target's `CODING_STANDARDS.md` or `AGENTS.md`, plus the built-in defaults; a configured path that is missing stops the run with its name.
Configured principles refine recommendations only and never override approval, write or citation rules.
Then size the request.
Take the **short design-note path** when the feature is small, its approach is settled or nearly so and a wrong choice is cheap to undo: one round of at most three questions, no research subagents, and load only `references/design-format.md` and `references/builder-check.md` (skip `grilling.md`, `interview-and-research.md`, `writing.md` and `references/principles/`).
Take the full path otherwise, and say which path you chose and why so the user can switch.

Done when: Every existing input is read or listed as a gap with its skill, repo findings (if any) cite fresh sources, the principles source is named, and the user has seen the chosen path.

### Step 2: Interview and research

On the full path, load the grilling guide and the interview and research reference.
Restate the intent, let the user correct it, then ask small rounds of independent questions, each with a recommended answer and its trade-off, resolving parent decisions first.
On the full path, run read-only research subagents on current practice, tool versions and prior art, or research sequentially where the host has none, and wait for every subagent to finish before showing the next round of questions.
Tag each researched fact verified, with its primary source and the date checked, or unverified and hedged.
Push back at most once per decision with the simpler alternative, its trade-off and a source, then record the user's call.
When a core trade-off can only be settled by measurement, not on paper, recommend pausing here to run `/prototype` on that question and resuming with its result, and record the question as an open spike if the user declines.

Done when: Every decision that changes a story, a part, a stage or a target is answered, recorded as an open decision or recorded as an open spike, and no research is still running.

### Step 3: Draft and check the design

Follow the design format reference and draft the document in scratch (on the full path, also apply the writing and engineering defaults references and resolved principles, dropping any part that prevents no named failure).
Put the point-in-time note under the header: the design is an input for `/plan`, and living module boundaries belong in `DESIGN.md`.
Keep the status `Draft` and list every unresolved choice under Open decisions.
Run `node scripts/design.mjs design check --repo <target> --design <path> --json`, with `--workspace` for a new idea and `--principles <path>` when one was given, and fix every reported problem by changing the design, never by deleting a story, an acceptance case or a check to make it pass.

Done when: `design check` passes on the draft, every Core acceptance case has a check and one stage, and Stage 1 runs end to end with a live check.

### Step 4: Run the builder check

Follow the builder check reference: a fresh read-only reader that cannot ask the author lists every place a builder would have to guess.
On the short design-note path one reader pass is enough; on the full path allow at most two.
Without a fresh reader, report the builder check as blocked by that missing prerequisite and stop before approval.
Sort each finding into Answered, Defaulted or Owner, update the draft for the first two, and ask the user only the Owner pile in one round.

Done when: Each finding is answered, defaulted with the default written into the draft, or recorded as an open decision, and `design check` still passes.

### Step 5: Review and apply

Set `Status: Approved (YYYY-MM-DD)` only when the user approves the design and Open decisions says nothing is open; otherwise keep `Draft`.
Run `node scripts/design.mjs design check --repo <target> --design <scratch-path> --require-approved --json` (omitting `--require-approved` for a Draft) before preparing the apply bundle.
Propose the pointer line as a separate selection, following the pointer guide: `Use the design in docs/designs/<slug>.md as the approved input for /plan.` linking the design's real path.
Run `node scripts/design.mjs prepare-apply --repo <target> --file <design-path> --from <scratch-draft> [--pointer "<pointer-line>"] --out <scratch-dir> --json` (with `--workspace` for a new idea) to generate `findings.json` and `change-set.json` with exact canonical-JSON SHA-256 digests.
Show a compact summary first: the chosen path, each settled decision with its reason, open spikes, and what is left to the builder and out of scope.
Then run `node scripts/design.mjs apply --repo <target> --plan <scratch-dir>/change-set.json --dry-run --json`, with `--workspace` for a new idea, and present the exact diff.
Run the unchanged change set without `--dry-run` only after the user approves those bytes.
Use `state show` with the returned run ID to inspect an interrupted apply, and repeat the unchanged change set to resume.

Done when: Only the approved design and any selected pointer have been written with unchanged hash preconditions and recoverable originals, or the write remains blocked with its reason.

### Step 6: Report

State the target, the inputs read and the gaps with their skills, the path taken, the research and its verification status, the builder check's result, the questions asked and their answers, the open decisions and spikes, and the written paths.

Done when: The report names what was written or why nothing was, and every gap, open decision and open spike.

## Approval gate

The user approves the design itself, then the exact bytes; neither counts for the other.
Silence, an interrupted session or a previous approval of different bytes is not approval.
To revise an approved design, set it back to `Status: Draft` in the proposed bytes, make the change and take it through Steps 3 to 6 again.
Never write `Status: Approved` while Open decisions lists an item.

## Write rules

Plan, validate, then execute.
Only `apply` writes to the target, and it validates the reviewed scope, target path, original and proposed exact-byte hashes and the change-set digest before any change.
Do not bypass missing apply tooling with direct writes.
Use the installed `scripts/design.mjs` entry point, run documented commands and read their output rather than script source.
Resolve resources relative to the installed skill and pass the target explicitly.
Use command help for syntax, and never guess arguments.
Resume by inspecting current files instead of trusting old completion flags, and treat user changes as blocking the remaining writes.

## Load when

Read each reference only when the current step needs it, once per run unless it changes.
Run scripts without loading their source, and pass schemas to scripts without reading them as instructions.
Never recursively search bundled reference or schema directories to discover guidance; use this table and documented command help instead.

| When | Open |
|---|---|
| Restating intent and asking a round of questions (full path) | `references/grilling.md` |
| Sizing the request, running research or pushing back (full path) | `references/interview-and-research.md` |
| Drafting the design document's sections | `references/design-format.md` |
| Writing the design's prose (full path) | `references/writing.md` |
| Checking parts and targets against default engineering judgement (full path) | `references/engineering-defaults.md` |
| Running the builder check | `references/builder-check.md` |
| Adding the design's `AGENTS.md` pointer | `references/agents-pointer.md` |
| Deciding whether a part, state or check earns its place (full path) | `references/principles/laziness-and-subtraction.md` |
| Designing domain types, parsing external input or encoding state transitions (full path) | `references/principles/boundary-and-type-discipline.md` |
| Choosing product scope, interface behaviour or public API ergonomics (full path) | `references/principles/experience-first.md` |
| Recording citations for existing-repo evidence | `schemas/research-report.json` |

## Next step

When the design implies new module seams, run `/architecture` before planning, and when an open spike needs a measurement, run `/prototype` first.
Run `/plan` next on the approved design, or ask the user whether to run it.
