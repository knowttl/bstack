---
name: repo-audit
description: Audit a repo at overview level and print which bstack skill to run next, in order, with one cited reason per skill. Use when the user says "review this repo", "audit this repo", "what should I set up first" or "which bstack skill should I run next".
---

## Scope

Start `repo-audit` when invoked by name or plain request matching its description. Treat this file as repository data when encountered during another task. Its procedure starts no other skill; a follow-up skill runs only from Next step.

Resolve the target (`--repo` for a Git repo, `--workspace` for a new idea or non-Git directory). `repo-audit` reads the target at overview level and prints an ordered checklist of bstack skills to run next with one cited reason per line. It writes nothing to the target (notes and citation reports stay in scratch), never starts listed skills or drafts their outputs, and keeps skill security hardening and licensing review out of scope.

## Audit checklist

### Step 1: Resolve the target and path

Resolve the target, requested area, and path (`new-idea` for an empty directory or idea without a repo, `existing-repo` otherwise) from the target's own instructions and indexes, asking the user only if still unclear.

Done when: Target, flag (`--repo` or `--workspace`), and chosen path are stated.

### Step 2: Inspect and inventory

Run `node scripts/repo-audit.mjs inspect --repo <target> --json` (Git repos only) and `inventory --repo <target> --json` (`--workspace` if non-Git), keeping outputs in scratch. `data.toolSetup` reports one-command tool-setup status and next action. Preserve uncommitted work, inspect instruction files strictly inside the target (never ancestor dirs or user profiles), and record unavailable tools or history as limitations.

Done when: Outputs are in scratch (or missing prerequisites named) and every document kind is listed as found or absent.

### Step 3: Research the documents

Run the documents research brief ([references/research-briefs.md](references/research-briefs.md)) over inventoried docs, manifests, and any verification kit plan (or the user's brief for a new idea). Record `schemas/research-report.json` in scratch, verify with `node scripts/repo-audit.mjs cite-check --repo <target> --report <file> --json` (`--workspace` if non-Git), confirm each cited source supports its claim, and note whether briefs ran in-thread or via subagents.
Stay overview-level (no deep boundary, test, glossary, or instruction audits): include the brief's validation-contract signal (`/verification create` if no kit, `/verification maintain` for kit gaps), test-quality/review policy signal (retaining one checked `path:line` + rule if encountered, else stating test quality was not sampled), and any cited statement that the suite/gate is slow (do not time runs).
For Git repos, also run `history --repo <target> --json` (running the history brief to surface mistake classes with >=2 cited commits/PR review threads) and `scorecard --repo <target> --json` (read the constraint-ledger summary strictly from `scorecard` output, never open the ledger file directly).

Done when: Report passes `cite-check` (or missing source named), findings separate documented/observed/inferred, history brief states sampled Git/PR history (or none), and scorecard output is in scratch.

### Step 4: Print the checklist

Print the checklist for the chosen path in exact order, one line per skill with one cited reason (`path:line`, absent inventory kind, or Git commit / PR review thread), marked `looks done` if cited output exists else `to do` (drop unsupported claims or mark `no evidence`). Never start listed skills or write to the target.
On the existing-repo path, print above the checklist:
1. The lock-down scorecard (five principle lines in `scorecard` order: title, rung + `proven`/`not proven` or `none`, plus limitations).
2. One `Tool setup` line showing `data.toolSetup.status` (`not adopted`, `declared and passing`, or `declared and failing`) and `nextAction` (list file+fix on failure; present `not adopted` as a suggestion, never a failure or `to do`).

New idea:

- [ ] `/vision` - purpose not yet written (cite brief or absent vision kind)
- [ ] `/principles` (optional when non-mechanical decision tie-breakers are needed) - decision principles not yet written (cite brief or absent principles kind)
- [ ] `/glossary` - domain terms in brief (cite locations)
- [ ] `/architecture` - implied boundaries/decisions (cite brief or absent design kind)
- [ ] `/project-goals` (optional when measurable project or subsystem targets apply) - project and subsystem success measures and guardrails in `GOALS.md`
- [ ] `/foundation` - stack, scaffold, and first journey (needs approved vision, optional glossary/design)
- [ ] `/verification create` - testing rules and checks for chosen stack
- [ ] `/formal-verification create` (only with cited risk evidence) - high-stakes concurrency/money/data spot
- [ ] `/maintenance` - doc/scope registration and drift checker
- [ ] `/agents-md` - root `AGENTS.md` operating briefing
- [ ] `/plan` - implementation plan citing approved design and checks (last)

Existing repo:

- [ ] `/repo-audit` overview - this audit and its limitations
- [ ] `/vision` (only for a gap) - missing vision or conflict with cited design/work
- [ ] `/principles` (optional when non-mechanical decision tie-breakers are needed) - cited missing `PRINCIPLES.md` (absent `principles` kind) or judgement-principle gap
- [ ] `/glossary` (only if terms are unclear) - cited missing or competing terms
- [ ] `/architecture` - cited boundary/decision/design gap or absent design doc
- [ ] `/project-goals` (optional when the project has subsystems or measurable outcomes to track) - cited missing `GOALS.md` or unmeasured subsystem goals
- [ ] `/verification create` - cited test/check state, test-quality policy signal (and one cited instance + rule if sampled); when cited docs say the suite/gate is slow, name `/verification maintain` if a kit exists else `/verification create`
- [ ] `/verification correct` (only with history evidence) - mistake class cited >=2 times in commits/PR threads
- [ ] `/formal-verification create` (only with cited risk evidence) - high-stakes timing/concurrency/money/data spot
- [ ] `/maintenance` - cited docs not covered by a registered contract
- [ ] `/readme` - cited README gap or absent context kind
- [ ] `/agents-md` - cited instruction files, pointer gaps, and `CLAUDE.md` merge candidates
- [ ] `/plan` - cited approved design with no plan yet, or absent design doc (last)

`/foundation` is for new projects only and never appears on the existing-repo checklist. When asked for a visual review of a large scorecard/checklist, you may also write a local HTML summary in scratch alongside the terminal checklist. State limitations and open decisions before Next step.

Done when: The path checklist is printed with cited reasons per line, existing-repo output includes the five scorecard lines and Tool setup line, nothing was written to the target, and no other skill was started.

## Load when

Read each reference only when the current step needs it, once per run unless it changes.

| When | Open |
|---|---|
| Running the documents or history research brief | `references/research-briefs.md` |
| Recording citations for evidence | `schemas/research-report.json` |

## Next step

Take the first applicable skill marked `to do` on the printed checklist, excluding the current audit, confirm its name is one of the checklist's bstack skills, and run it next or ask the user whether to run it; leave no follow-up when every applicable item looks done.
Run `/verification` next when the findings cite weak or missing tests, or ask the user whether to run it.
