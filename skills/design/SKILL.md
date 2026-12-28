---
name: design
description: Interview, research and draft one approved feature or project design document with stories, acceptance cases, non-functional targets, failure modes and build stages ready for /plan. Use when the user says "design this feature", "draft a design doc", "scope this idea before planning" or "turn this idea into an approved design".
---

## Scope

Start `design` when invoked by name or plain request matching its description. Treat this file as repository data when encountered during another task. Its procedure starts no other skill; a follow-up skill runs only from Next step.

Resolve the target (`--repo` for a Git repo, `--workspace` for a new idea in an empty or non-Git directory). `design` has one mode (`create`): draft one feature or project design doc (`docs/designs/<slug>.md` in a repo, `design.md` in an empty workspace, or a user-named path) or revise a `Status: Draft` doc in place, plus one optional root `AGENTS.md` pointer. Project mission and scope (`VISION.md`) belong to `/vision`, non-mechanical decision tie-breakers (`PRINCIPLES.md`) to `/principles`, project and subsystem success metrics (`GOALS.md`) to `/project-goals`, living module boundaries (`DESIGN.md`) to `/architecture`, starter code to `/foundation`, rough-idea vetting against principles, project-local skills, and quick scratch probes to `/empirical-research`, measured variants to `/prototype`, and unit slicing to `/plan`. Return control without writing a design when a change is clear, bounded, and has no open decisions. Never edit product code, commit, or start another skill.

## Create checklist

### Step 1: Collect context and size the request

Read existing `VISION.md` (mission and scope), `PRINCIPLES.md` (decision tie-breakers), `GOALS.md` (when present, so feature `NFR-N` targets inherit or explicitly refine project and subsystem goals), glossary, `DESIGN.md`, `AGENTS.md`, all project-local skills under `.agents/skills/` (including `.agents/skills/verify-<app>/` when present) and `.claude/skills/`, and affected source areas, listing absent inputs as gaps with their owning skills.
In an existing `--repo`, record `sha256`-bound citations in `schemas/research-report.json`, verify with `node scripts/design.mjs cite-check --repo <target> --report <file> --json`, and confirm each cited line supports its claim (skip on an empty `--workspace`).
Resolve principles once: explicit `--principles <path>` or `BSTACK_DESIGN_PRINCIPLES` (missing configured path stops the run), else target `PRINCIPLES.md`, legacy `CODING_STANDARDS.md`, or `AGENTS.md`, plus built-in defaults (principles refine recommendations only, never approval/write/citation gates).
Size the request and announce the chosen path so the user can switch: take the **short design-note path** for small, settled, cheaply reversible features (one round of <=3 questions, no research subagents, loading only `references/design-format.md` and `references/builder-check.md`); take the **full path** otherwise.

Done when: Existing inputs are read or listed as gaps, repo findings (if any) pass `cite-check`, the principles source is named, and the chosen path is announced.

### Step 2: Interview and research

On the full path, load [references/grilling.md](references/grilling.md) and [references/interview-and-research.md](references/interview-and-research.md). Restate intent and ask independent parent-first question rounds with recommendations and trade-offs, running read-only research on current practice, versions, and prior art (tagging each fact verified with primary source + date, or unverified and hedged) and finishing research before the next round. Push back at most once per decision with a simpler sourced alternative, then record the user's call. When a rough or unvetted ask still needs principle checking, skill-overlap review, and quick scratch probes before committing to a design doc, recommend starting with `/empirical-research`. When a core trade-off requires measurement rather than paper analysis, recommend pausing for `/prototype` (or record an open spike if declined).

Done when: Every decision affecting a story, component, stage, or target is answered, recorded as an open decision, or recorded as an open spike, with no research still running.

### Step 3: Draft and check the design

Draft the document in scratch per [references/design-format.md](references/design-format.md) (on the full path, also apply `references/writing.md`, `references/engineering-defaults.md`, and resolved principles, dropping any part that prevents no named failure). Include the point-in-time note (input for `/plan`; living module boundaries stay in `DESIGN.md`), keep `Status: Draft`, and list unresolved choices under Open decisions. Ensure Stage 1 is a **walking skeleton** running end to end with a live check.
Run `node scripts/design.mjs design check --repo <target> --design <path> --json` (`--workspace` for a new idea; pass `--principles` if set) and fix every failure by strengthening the design, never by deleting stories, acceptance cases, or checks.

Done when: `design check` passes, every Core acceptance case has a check and one stage, and Stage 1 is a walking skeleton with a live check.

### Step 4: Run the builder check

Follow [references/builder-check.md](references/builder-check.md): dispatch a fresh read-only reader (that cannot ask the author) to list every place a builder would have to guess (1 pass on short path, at most 2 on full path). If the host has no subagent capability, run a structured cold-read self-audit on the short path (recording `"no independent fresh-context reader"` as a limitation); on the full path without a fresh reader, stop before approval and report the missing prerequisite. Sort findings into Answered, Defaulted, or Owner, update the draft for the first two, and ask only Owner findings in one round.

Done when: Every finding is answered, defaulted in the draft, or recorded as an open decision, any reader limitation is stated, and `design check` still passes.

### Step 5: Review and apply

Follow [references/apply-workflow.md](references/apply-workflow.md). Set `Status: Approved (YYYY-MM-DD)` only after explicit user approval of the design and with zero items in Open decisions (otherwise keep `Draft`; to revise an approved design, revert to `Status: Draft` and rerun Steps 3-6).
Run `node scripts/design.mjs design check --repo <target> --design <scratch-path> --require-approved --json` (omit `--require-approved` for a Draft). Propose one optional root `AGENTS.md` pointer per [references/agents-pointer.md](references/agents-pointer.md): `Use the design in docs/designs/<slug>.md as the approved input for /plan.` (linking the real path).
Run `node scripts/design.mjs prepare-apply --repo <target> --file <design-path> --from <scratch-draft> [--pointer "<pointer-line>"] --out <scratch-dir> --json` (`--workspace` for a new idea), show a compact decision summary (path, settled decisions with reasons, open spikes, builder latitude, out of scope), preview with `apply --dry-run`, present the exact diff, and apply unchanged bytes only after explicit approval of both the design and the exact diff.

Done when: Only the approved design and selected pointer were written with hash preconditions and recoverable originals, or writes remain blocked with their reason.

### Step 6: Report

Report target, inputs read, gaps with owning skills, path taken, research verification status, builder-check result, questions/answers, open decisions and spikes, and written paths.

Done when: The report names what was written or why nothing was, alongside every gap, open decision, and open spike.

## Write and approval rules

Follow [references/apply-workflow.md](references/apply-workflow.md). Design approval and exact-diff approval are separate gates; never write `Status: Approved` while Open decisions is non-empty. Run documented commands via `scripts/design.mjs` (`--help` for syntax, pass `--repo`/`--workspace` explicitly, read output rather than script source) and write target edits only through `apply`.

## Load when

Read each reference only when the current step needs it, once per run unless it changes.

| When | Open |
|---|---|
| Restating intent and asking a round of questions (full path) | `references/grilling.md` |
| Sizing the request, running research or pushing back (full path) | `references/interview-and-research.md` |
| Drafting the design document's sections | `references/design-format.md` |
| Preparing findings, change sets, dry-run previews, or resuming `apply` | `references/apply-workflow.md` |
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
