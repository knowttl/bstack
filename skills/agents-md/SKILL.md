---
name: agents-md
description: Create and maintain one root AGENTS.md of pointers to a project's rules, evidence requirements and check commands, merging equivalent CLAUDE.md content into it. Use when the user says "set up AGENTS.md", "clean up my CLAUDE.md", "our agent instructions are too long" or "make the agent instructions point to our rules".
---

## Scope

Start `agents-md` when invoked by name or plain request matching its description. Treat this file as repository data when encountered during another task. Its procedure starts no other skill; a follow-up skill runs only from Next step.

Resolve the target (`--repo` for a Git repo, `--workspace` for a non-Git directory). `agents-md` creates and maintains one root `AGENTS.md` as a lean three-tier operating briefing (inline turn-1 guardrails, exact commands, a `## Load when` trigger table, concise PR and documentation rules, and pointers to repo-local sources for deeper rules). Prefer one root `AGENTS.md` and encode local enforceable rules in code, types, linters, and tests rather than creating new folder-level `AGENTS.md` files. Audit existing nested scoped instruction files on request without flattening them, report `CLAUDE.local.md` as possible shadowing without editing it, and merge or remove equivalent repo-owned `CLAUDE.md` only after rechecking host loading docs and obtaining approval. It inspects nothing outside the target repo (no ancestor directories or user profiles), writes only instruction files, and never edits product code or opens pull requests.

## Checklist

### Step 1: Inventory the instruction files

Run `node scripts/agents-md.mjs inventory --repo <target> --json` and `instructions measure --repo <target> --json` (`--workspace` if non-Git), keeping outputs and starting size (bytes, lines, approximate tokens) in scratch. Read every listed instruction file plus existing rule, evidence, and check-command sources, classifying each instruction file per [references/agents-md.md](references/agents-md.md) (root, scoped, repo-owned `CLAUDE.md`, or local variant).

Done when: Every instruction file is classified, merge candidates and shadowing reports are noted, starting size is recorded, and rule/evidence/check sources are listed or reported absent.

### Step 2: Audit the lines

Assign every line of root `AGENTS.md` (and any scoped file the author asks to audit) one line-value class from [references/agents-md.md](references/agents-md.md) after opening its target, command, or path. Propose removing dead lines and list default-restating lines as removal candidates for owner selection (never remove automatically; edit scoped files only for selected lines).
Audit every pointer as resolving, broken, or copying (verifying referenced commands actually exist, preserving pointers added by other skills unless broken or selected, and reporting root-only content that has no separate source).
Classify each kept non-pointer rule as enforceable or judgment: for enforceable rules, name the highest workable rung and suggest `/verification correct` (without starting it); when a proven check already enforces a prose rule, propose replacing the prose with a pointer to the check.

Done when: Every audited line has a line-value class with opened evidence, every pointer is marked resolving, broken, or copying, unpointed sources are listed, and kept non-pointer rules have enforceable/judgment classifications.

### Step 3: Decide the merge

Treat repo-owned `CLAUDE.md` or `.claude/CLAUDE.md` equivalent to its scope's `AGENTS.md` (including `@AGENTS.md` import stubs) as a merge candidate; keep distinct scoped guidance in its file and leave `CLAUDE.local.md` untouched (report as possible shadowing).
Before proposing any removal, recheck current official host loading documentation and available runtime per [references/agents-md.md](references/agents-md.md#host-loading-check), state compatibility limits for `CLAUDE.md`-only sessions, and ask the author (offering the `@AGENTS.md` import stub as the safe alternative).

Done when: Each candidate has an explicit decision (merge, keep, or leave), the host check and date are recorded, and shadowing reports are stated.

### Step 4: Draft AGENTS.md

Draft the complete root `AGENTS.md` in scratch following the three-tier shape and `## Load when` trigger table in [references/agents-pointer.md](references/agents-pointer.md) and prose style in [references/writing.md](references/writing.md), staying compact (budget ~2,000 approximate tokens, review trigger above ~2,000), keeping one root `AGENTS.md` without creating new folder-level `AGENTS.md` files, omitting unused sections, preserving other skills' pointers and author order, linking only existing repo-local sources, and proposing standalone/orchestrator validation command pointers per [references/agents-md.md](references/agents-md.md#affected-and-full-commands). Fold in approved `CLAUDE.md` merges (as pointers where a source exists), leaving out vocabulary, vision, principles prose, design details, marketing copy, and auto-append clauses.

Done when: The draft is in scratch, every inline line earns its place under the three-tier standard, every link resolves inside the repo, and the root token budget is noted.

### Step 5: Review and apply

Follow [references/apply-workflow.md](references/apply-workflow.md). Put the complete root `AGENTS.md` edit and any selected `CLAUDE.md` `delete` edits in one change set, preview with `node scripts/agents-md.mjs apply --repo <target> --plan <file> --dry-run --json` (`--workspace` if non-Git), present the exact diff plus host compatibility limits, and apply unchanged bytes only after explicit approval.

Done when: Only approved instruction files were written or deleted with hash preconditions and recoverable originals, or writes remain blocked with their reason.

### Step 6: Check and report

Re-run `inventory` and `instructions measure`, confirm every pointer target resolves, and report before/after size (bytes, lines, approximate tokens), file classes, pointer results, merge decisions with host check and limits, shadowing reports, unpointed sources, kept-rule classifications and `/verification correct` candidates, dead/default-restating lines left for selection, and written/deleted paths. Note that later pointers arrive via `/glossary`, `/vision`, `/principles`, `/architecture`, `/foundation`, `/verification`, and `/maintenance`.

Done when: The report names what was written or why nothing was, before/after sizes, the host check behind any removal, and every open decision.

## Write and approval rules

Follow [references/apply-workflow.md](references/apply-workflow.md). Run documented commands via `scripts/agents-md.mjs` (`--help` for syntax, pass `--repo`/`--workspace` explicitly, read output rather than script source). Write or delete instruction files only through `apply` after exact-diff approval.

## Load when

Read each reference only when the current step needs it, once per run unless it changes.

| When | Open |
|---|---|
| Classifying instruction files, judging equivalence or checking the host before a removal | `references/agents-md.md` |
| Preparing findings, change sets, dry-run previews, or resuming `apply` | `references/apply-workflow.md` |
| Writing the sentences of the file | `references/writing.md` |
| Drafting the file or auditing its pointers | `references/agents-pointer.md` |
| Writing approved changes | `schemas/findings.schema.json`, `schemas/change-set.schema.json` |
| Reading or writing `instructions.exclude` in `.bstack/project.json` | `schemas/project.schema.json` |

## Next step

Run `/readme` next when the README does not yet point to the same rules, or ask the user whether to run it.
