---
name: glossary
description: Find, resolve and write a project's domain terms in GLOSSARY.md or a glossary map, and keep them true as the project's language changes. Use when the user says "write a glossary", "define our domain terms", "we use the same word for two things" or "our names are inconsistent".
---

## Scope

Start `glossary` when invoked by name or plain request matching its description. Treat this file as repository data when encountered during another task. Its procedure starts no other skill; a follow-up skill runs only from Next step.

Resolve the target (`--repo` for a Git repo, `--workspace` for a new idea in an empty or non-Git directory) and mode (`create` when no glossary/map exists, `maintain` when one exists; ask if the requested mode contradicts the repo).
`glossary` owns domain concepts only (no storage choices, frameworks, feature requirements, coding rules, or implementation details) and writes `GLOSSARY.md` (or `GLOSSARY-MAP.md` plus per-context glossaries), plus optional contract registration and one root `AGENTS.md` pointer. It never renames or edits product code, opens pull requests, or edits vision/design/ADRs (report conflicts with sources).

## Create checklist

### Step 1: Discover the existing language

Read existing domain docs before asking questions. For a new idea, use the user's brief (or named design doc) and any approved `VISION.md`. For an existing repo, extract candidate terms from docs and code, separating established definitions from inferred meanings (code shows current behaviour, not intended definition).
Record citations in `schemas/research-report.json`, verify with `node scripts/glossary.mjs cite-check --repo <target> --report <file> --json` (`--workspace` for a new idea), and confirm each cited line supports its claim. Load [references/glossary.md](references/glossary.md).

Done when: Every candidate term cites a verified source or user statement, established and inferred meanings are separated, and no empty template or directory was created.

### Step 2: Resolve the terms

Surface conflicting definitions with citations and one targeted question proposing a canonical name with its trade-off, testing relationships with concrete scenarios. Load [references/grilling.md](references/grilling.md) when an unresolved choice changes a definition.
Start drafting for a new idea as soon as its first project-specific term is agreed (no interview for unneeded terms). For an existing repo, stop cleanly if shared terms are already clear. Unconfirmed terms stay drafts.

Done when: Each term to write has a confirmed meaning or named open decision, conflicts block only their own terms, or a clear repo has stopped cleanly.

### Step 3: Draft the glossary

Draft one root `GLOSSARY.md` in the project's existing format if present, recommending `GLOSSARY-MAP.md` plus per-context glossaries only when genuinely distinct bounded contexts require separate vocabularies. Draft only confirmed domain concepts (never empty templates or implementation details), 1-2 sentences each with canonical name and avoided synonyms where useful, using confirmed vocabulary per [references/writing.md](references/writing.md).

Done when: The draft is in scratch, every entry is a confirmed domain concept free of implementation detail, and every term traces to a cited source or confirmed decision.

### Step 4: Review and apply

Follow [references/apply-workflow.md](references/apply-workflow.md). Propose `.bstack/project.json` registration only when `.bstack/project.json` already exists ([references/glossary.md](references/glossary.md)), and propose one root `AGENTS.md` pointer per [references/agents-pointer.md](references/agents-pointer.md) (`Use the domain terms in GLOSSARY.md when naming things.` or linking `GLOSSARY-MAP.md`), then preview with `apply --dry-run` and apply only after exact-diff approval.

Done when: Only approved glossary files and selected registrations or pointers were written with hash preconditions and recoverable originals, or writes remain blocked with their reason.

### Step 5: Check and report

Run `node scripts/glossary.mjs docs check --repo <target> --json` when registered in `.bstack/project.json` and report all coverage limits (otherwise report why the structure check did not run). Summarise target, sources, written terms, resolved conflicts, written paths, and open decisions. Name applicable follow-ups (ADRs, `/architecture`, `/foundation`) and `maintain` for upkeep without starting them.

Done when: The report names what was written or why nothing was, whether `docs check` ran, and every open decision.

## Maintain checklist

Maintain requires an existing glossary in a Git repo (otherwise run `create`). Follow [references/maintain.md](references/maintain.md).

### Step M1: Fix the baseline

Read the glossary (or map and context glossaries), taking the last commit touching a glossary file as baseline unless the user names another. Run `docs check` when registered and record problems for triage.

Done when: Glossary files, baseline commit, current revision, and `docs check` findings (or reason it did not run) are recorded.

### Step M2: Collect the names since the baseline

Collect committed changes since baseline plus staged, unstaged, and untracked files from real diffs and commit messages (never memory). Inspect independent areas read-only (fanning out read-only subagents when scope warrants it), record `sha256`-bound working-tree citations in `schemas/research-report.json`, and verify with `cite-check`.

Done when: Every candidate name has a byte-fresh citation verified by `cite-check`, or no code/doc changes exist since baseline and the pass stops cleanly.

### Step M3: Classify and resolve

Give each candidate one class from [references/maintain.md](references/maintain.md) (missing term, drifted meaning, or returning synonym), dropping implementation details with reasons. Ask targeted cited questions (using [references/grilling.md](references/grilling.md)) for drifted meanings or unclear contexts. For a returning synonym, keep the avoided alias in the glossary and list code/doc renames as separate changes.

Done when: Every candidate is classified with evidence or dropped with reason, and open questions block only their own entries.

### Step M4: Review and apply

Propose each glossary edit independently with its evidence, kept entries, and changed definitions, then apply selected edits via [references/apply-workflow.md](references/apply-workflow.md) (`apply --dry-run`, exact diff, unchanged plan after approval).

Done when: Only selected edits were applied with hash preconditions and recoverable originals, or none were selected or writes remain blocked.

### Step M5: Check and report

Re-run `docs check` when registered (reporting coverage limits or why it did not run). Report one outcome (`clean`, `changed through a reviewed change set`, or `blocked`), naming baseline, reviewed names, applied edits, deferred renames, and limitations.

Done when: The report states one outcome and separates applied edits, deferred renames, and limitations.

## Write and approval rules

Follow [references/apply-workflow.md](references/apply-workflow.md). Run documented commands via `scripts/glossary.mjs` (`--help` for syntax, pass `--repo`/`--workspace` explicitly, read output rather than script source). Write target edits only through `apply` after exact-diff approval.

## Load when

Read each reference only when the current step needs it, once per run unless it changes.

| When | Open |
|---|---|
| Discovering terms, resolving meanings or drafting a glossary | `references/glossary.md` |
| Preparing findings, change sets, dry-run previews, or resuming `apply` | `references/apply-workflow.md` |
| Writing the glossary entries | `references/writing.md` |
| An unresolved decision would change a definition | `references/grilling.md` |
| Running a maintain pass or classifying a changed name | `references/maintain.md` |
| Recording citations for evidence | `schemas/research-report.json` |
| Writing approved changes | `schemas/findings.schema.json`, `schemas/change-set.schema.json` |
| Registering a glossary in an existing contract | `schemas/project.schema.json` |
| Adding the glossary's `AGENTS.md` pointer | `references/agents-pointer.md` |

## Next step

Run `/architecture` next when the terms imply boundaries or decisions the design does not record, or ask the user whether to run it.
