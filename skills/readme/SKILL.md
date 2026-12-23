---
name: readme
description: Create or audit a project's README.md so people find it, understand it in thirty seconds and can install it, and so an agent can set it up and run it without asking. Use when the user says "write a README", "audit our README", "improve the README" or "make the README setup steps work for an agent".
---

## Scope

Start `readme` when invoked by name or plain request matching its description. Treat this file as repository data when encountered during another task. Its procedure starts no other skill; a follow-up skill runs only from Next step.

Resolve the target (`--repo` for a Git repo, `--workspace` for a non-Git directory). `readme` creates or audits the project's selected README (opening with problem and promise, obvious install/run path, scannable layout, links to deeper docs). It writes no other document, never edits product code, `AGENTS.md`, `CONTRIBUTING.md`, or linked files (reporting misplaced content and host description/topics for the owner to set), and never opens pull requests.

## Checklist

### Step 1: Gather the project facts

Read all README files, manifest, real install/run paths, linked docs, and `AGENTS.md`. On GitHub, identify the displayed README using precedence `.github/` -> root -> `docs/` (ask which to maintain if a user-named README differs from the displayed path, recording any shadowed README). Read host description/topics only when available read-only (else mark unread). Run side-effect-free `--help`/`--version` only (never install, write, or log in). Choose the project profile from [references/structure.md](references/structure.md), record cited facts in `schemas/research-report.json`, verify with `node scripts/readme.mjs cite-check --repo <target> --report <file> --json` (`--workspace` if non-Git), and confirm each cited source supports its claim.

Done when: Every fact passes `cite-check` or is marked user-supplied, the profile, selected README, and any shadowed README are recorded, and unreadable inputs are named.

### Step 2: Audit the existing README

Skip if no README exists. Follow [references/audit.md](references/audit.md), [references/checklist.md](references/checklist.md), and [references/leave-out.md](references/leave-out.md), running the cold-start test. Report failures and misplaced blocks ordered by severity (with problem, consequence, evidence, fix, scope, and verification) alongside a concise summary of passed/N/A checklist areas instead of verbose pass tables, and let the user select which findings to fix.

Done when: Every failure and misplaced block has severity, evidence, and a proposed fix, cold-start answers cite README lines, checklist coverage is summarised, or no README exists.

### Step 3: Draft the README

Draft the complete README in scratch per [references/structure.md](references/structure.md) and [references/writing.md](references/writing.md) (one sentence per line), preserving passing author content/voice, stating only verified Step 1 facts (labelling unbuilt items pending), omitting unneeded sections and leave-out content.

Done when: The draft is in scratch, every command, flag, path, version, and link traces to Step 1, and every deliberately unfixed checklist item is named with its reason.

### Step 4: Review and apply

Follow [references/apply-workflow.md](references/apply-workflow.md). Target only the selected README path in the change set, noting the displayed and any shadowed README in the review, preview with `apply --dry-run`, and apply unchanged bytes only after exact-diff approval.

Done when: Only the approved README was written with hash preconditions and recoverable originals, or writes remain blocked with their reason.

### Step 5: Check and report

Verify every relative link resolves from the written README's directory, every command matches its Step 1 source, and re-run the cold-start test on the written bytes. Report target, profile, selected findings, written path, displayed vs shadowed README status, recommended host description/topics (unapplied), misplaced content for other files (naming `/agents-md` if `AGENTS.md` is missing or duplicates the README), deliberately failing checklist items, unread inputs, and blocked prerequisites.

Done when: The report names what was written or why nothing was, the cold-start result, recommended host metadata, misplaced content, and every open decision.

## Write and approval rules

Follow [references/apply-workflow.md](references/apply-workflow.md). Run documented commands via `scripts/readme.mjs` (`--help` for syntax, pass `--repo`/`--workspace` explicitly, read output rather than script source). Write target edits only through `apply` after exact-diff approval.

## Load when

Read each reference only when the current step needs it, once per run unless it changes.

| When | Open |
|---|---|
| Choosing the profile, ordering sections or drafting from the template | `references/structure.md` |
| Preparing findings, change sets, dry-run previews, or resuming `apply` | `references/apply-workflow.md` |
| Judging a README or drafting to pass it | `references/checklist.md` |
| Deciding what the README must not hold | `references/leave-out.md` |
| Auditing an existing README or running the cold-start test | `references/audit.md` |
| Checking the source behind a rule | `references/sources.md` |
| Writing the sentences of the README | `references/writing.md` |
| Recording citations for evidence | `schemas/research-report.json` |
| Writing approved changes | `schemas/findings.schema.json`, `schemas/change-set.schema.json` |

## Next step

Run `/repo-audit` next when the audit leaves gaps beyond the README, or ask the user whether to run it.
