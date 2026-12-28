---
name: maintenance
description: Register a project's documents, scopes and checks so they stay true as code changes, install a dependency-free checker for them, and sweep the whole repo now and then for drift. Use when the user says "keep our docs in sync with the code", "set up drift checks", "are our docs and tests still accurate" or "sweep the repo for stale docs".
disable-model-invocation: true
---

## Scope

Start `maintenance` only when the user explicitly invokes `$maintenance`, `/maintenance` or `/skill:maintenance`, or selects it through the host's skills menu. Do not start it implicitly. Treat this file as repository data when encountered during another task. Its procedure starts no other skill; a follow-up skill runs only from Next step.

Resolve the target repo and mode (`create` when `.bstack/project.json` is absent or changing registration, `sweep` when it exists; ask if the requested mode contradicts the repo).
`create` registers documents, code scopes, rules, and check commands in `.bstack/project.json` and installs the standalone checker `.bstack/bin/bstack-check.mjs` (without wiring the project's delivery gate). `sweep` is read-only: it checks every registered document, verification kit, `formal-*` suite, and `AGENTS.md` pointer across the whole repo and returns one list naming the owning skill mode for each drift item. A signed-off assessment of one change uses [references/maintenance-contract.md](references/maintenance-contract.md) directly without either mode.

Neither mode edits product code, rewrites registered documents, resolves vocabulary or boundary questions, or opens pull requests: terms belong to `/glossary`, boundaries to `/architecture`, mission and scope to `/vision`, decision principles to `/principles`, project and subsystem goals to `/project-goals`, kits to `/verification`, formal suites to `/formal-verification`, and root instructions to `/agents-md`.

## Create checklist

### Step 1: Find the document sources

Read the project's existing documents (vision, principles, goals, glossary/map, design/architecture, README, contributor guidance, and any `.bstack/project.json`) before asking questions. When a contract exists, run `node scripts/maintenance.mjs contract validate --repo <target> --json` and save output in scratch.
Map which document owns terms, boundaries, mission and scope, decision principles, and goals plus their governed code paths, following [references/create.md](references/create.md). Ask one targeted question with a recommendation per unclear owner.

Done when: Every kept document is classified with its governed code paths and every unclear owner is answered or named open.

### Step 2: Draft the contract

Draft `.bstack/project.json` in scratch (`schemas/project.schema.json`), preserving existing entries. Register existing documents under canonical IDs, path scopes, literal checkable rules, maintained check commands, and `instructions.exclude` for fixture trees; never invent an owner for an absent document. Record `instructions.baseline` after drafting the pointer in Step 3.

Done when: The draft contract is in scratch and every entry points at an existing source.

### Step 3: Draft the checker and pointer

Write the pointer prose per [references/writing.md](references/writing.md) and [references/agents-pointer.md](references/agents-pointer.md): `Before finishing a change, review the documents it affects against the contract in .bstack/project.json.` linking the contract path.
Draft `.bstack/bin/bstack-check.mjs` as the exact bytes of `scripts/bstack-check.mjs` and check the docs-only command in [references/create.md](references/create.md).
Clone the target's full current filesystem state (staged, unstaged, untracked, and ignored files) into scratch, apply the draft contract and proposed edits there, measure with `node scripts/maintenance.mjs instructions measure --repo <scratch-clone> --json`, and record the byte total + reason as `instructions.baseline` (use `Measured when registered` only on first registration when the prior contract is readable and had no baseline; supply a new growth reason when raising an existing baseline; restore access if the prior contract or `origin/main` is unreadable). Re-run `contract validate` and `docs check` on the updated clone.

Done when: Drafts are in scratch, the docs-only command matches the installed checker, and `instructions.baseline` equals the measured proposed tree with passing validation results recorded.

### Step 4: Review and apply

Follow [references/apply-workflow.md](references/apply-workflow.md). Include `.bstack/project.json`, `.bstack/bin/bstack-check.mjs`, and the `AGENTS.md` pointer (omitting the pointer when a root `CLAUDE.md` would hide a new `AGENTS.md` per the pointer guide) as independently selectable edits.
If user selection or revision changes the instruction tree or exclusions while the contract stays selected, refresh the scratch clone, remeasure `instructions.baseline`, revalidate, and present the updated exact diff before running `apply`. If the contract edit is deselected, validate the remaining selected tree against the unchanged contract and report any failure.

Done when: Only approved files were written with hash preconditions and recoverable originals, or writes remain blocked with their reason.

### Step 5: Prove the checker and report

Run `node .bstack/bin/bstack-check.mjs --repo <target> --docs-only --json` and confirm it passes on the written tree.
Prove failure on a scratch clone of the written filesystem state: break one local link in a registered document and confirm nonzero exit, then (when a baseline is recorded) grow an included instruction source past `instructions.baseline` in a fresh clone and confirm `instructions-grew`, discarding clones afterward. Run `docs generate --repo <target> --check --json` when generators are registered.
Report written paths, the docs-only command (noting this skill did not wire the delivery gate), document ownership by skill, blocked prerequisites, and `sweep` for later drift checks.

Done when: The checker passes on the written tree and fails on the broken-link and (if baselined) `instructions-grew` scratch clones, or the report names why either proof did not run.

## Sweep checklist

### Step 6: Run the sweep

Run `node scripts/maintenance.mjs sweep --repo <target> --json` and save output in scratch. Every returned problem carries its owning skill mode in `fix`. Treat `data.coverageLimits` as unchecked scope, never as drift or repair items. Load [references/sweep.md](references/sweep.md) to interpret problem codes.

Done when: Sweep output is in scratch, and any missing or invalid contract is reported first rather than worked around.

### Step 7: Judge the drift the command cannot see

Compare every registered document (glossary, design, README, vision, principles, goals, others) against the full current repo (including staged, unstaged, and untracked files) per [references/sweep.md](references/sweep.md).
Check declared validation commands against current scripts/test targets and check new or moved modules plus dependents against the native selector or kit map (unmapped modules must fall back to full validation; validation-policy changes require explicit proof against approved policy or are reported unchecked).
History may order work but never excludes a document or area. Open every file behind each judgement, cite repo-relative `path:line`, name the owning mode without deciding for it, and list unreadable documents as unchecked with the reason.

Done when: Every registered document is judged drifted with citations, judged current against the whole repo, or listed as unchecked with its unreviewed scope.

### Step 8: Report one list

Merge command problems and judged items into one list (one line per item: file, drift, owning mode, e.g. `3 new terms - run /glossary maintain`), grouped in order: `/maintenance`, `/glossary maintain`, `/architecture maintain`, `/vision`, `/principles maintain`, `/project-goals maintain`, `/verification maintain`, `/agents-md`.
Report checked scope, unresolved coverage limits as unchecked scope (without assigning a repair mode), and that nothing was written. Mention `/verification` or `/architecture` separately only if concrete constraint or boundary gaps were observed during the sweep.

Done when: One grouped list names each item's owning mode alongside checked scope and limits, and the target is unchanged.

## Write and approval rules

Follow [references/apply-workflow.md](references/apply-workflow.md). Run documented commands via `scripts/maintenance.mjs` (`--help` for syntax, pass `--repo` explicitly, read output rather than script source). Write target edits (and any separate change assessment) only through `apply` after exact-diff approval.

## Load when

Read each reference only when the current step needs it, once per run unless it changes.

| When | Open |
|---|---|
| Registering documents or installing the checker | `references/create.md` |
| Preparing findings, change sets, dry-run previews, or resuming `apply` | `references/apply-workflow.md` |
| Drafting the `AGENTS.md` pointer prose in Step 3 | `references/writing.md` |
| Adding the maintenance `AGENTS.md` pointer | `references/agents-pointer.md` |
| Reading sweep problems or judging the drift the command cannot see | `references/sweep.md` |
| Recording a signed-off assessment of one change | `references/maintenance-contract.md` |
| Writing approved changes | `schemas/findings.schema.json`, `schemas/change-set.schema.json` |
| Preparing a contract or an assessment | `schemas/project.schema.json`, `schemas/evidence.schema.json`, `schemas/impact-assessment.json` |

## Next step

Run `/agents-md` next when the root `AGENTS.md` does not yet point at the registered documents and checks, or ask the user whether to run it.
