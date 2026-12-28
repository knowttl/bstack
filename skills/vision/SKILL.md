---
name: vision
description: Draft or revise a project's VISION.md, stress-test it on a review board, and write it only after the author approves the exact draft. Use when the user says "write a VISION.md", "stress-test our vision", "what is this project for" or "decide what we will not build".
---

## Scope

Start `vision` when invoked by name or plain request matching its description. Treat this file as repository data when encountered during another task. Its procedure starts no other skill. A follow-up skill runs only from Next step.

Resolve the target (`--repo` for an existing repo whose current `VISION.md` is the approved baseline, `--workspace` for a new idea in an empty or non-Git directory). `VISION.md` is the project's mission statement and scope fence (purpose, problem solved, target users, commitments, and non-goals to prevent scope creep), never a backlog, plan, design, glossary, or stack choice. Durable engineering and design tie-breakers and blind decision-eval belong to `/principles` (`PRINCIPLES.md`). Stop cleanly without interview or board when an existing repo's vision has no real gap. The review board requires this skill's pinned `lavish-axi` runtime and browser access. Never substitute direct edits or an invented approval for unavailable tooling.

## Vision checklist

### Step 1: Establish the evidence

For a new idea, interview only for gaps in purpose, users, success outcome, and non-goals using [references/interview.md](references/interview.md) and [references/grilling.md](references/grilling.md).
For an existing repo, read `VISION.md`, relevant design/code, and accessible history (preferring merged PRs via forge CLI, else real commit messages, never fabricating history or treating repeated patterns as approved principles). Separate documented intent, observed behaviour, and inference, record citations in `schemas/research-report.json`, verify with `node scripts/vision.mjs cite-check --repo <target> --report <file> --json`, and confirm each cited line supports its claim. Stop cleanly if no gap (contradiction, outgrown scope, or requested direction change) exists. Resolve contradictions with the author before drafting.

Done when: Purpose, users, success outcome, and non-goals are established or named as gaps, existing-repo claims pass `cite-check`, or a repo with no gap has stopped cleanly.

### Step 2: Draft the vision or delta

Load [references/vision.md](references/vision.md) and [references/writing.md](references/writing.md) (plus [Experience first](references/principles/experience-first.md) for product-scope trade-offs). Map every commitment to a source or confirmed author decision in a scratch evidence sheet and write only lines tracing to it. For a new idea, draft the full acceptance policy without claiming nonexistent history. For an existing repo, preserve the baseline and propose each line delta independently with its evidence.

Done when: The draft or delta is in scratch, every line traces to the evidence sheet, and backlog/design details are excluded.

### Step 3: Stress-test it on the board

Write one proposal per real unresolved trade-off (`schemas/vision-proposals.json`, bound to the draft's exact SHA-256). Run `node scripts/vision.mjs vision-board build --repo <target> --draft <file> --proposals <file> --json` (`--workspace` for a new idea), then `vision-board launch` with the returned `--board` path, and run the returned pinned listener command in the terminal to collect the author's complete-round Context data JSON (unchanged, preserving run ID, draft revision, and card verdicts). If launch, browser, or feedback is unavailable, retain scratch for resume and leave this step blocked with its missing prerequisite (building the board alone is not a review).

Done when: The board was built and launched for the current draft and a complete verdict round bound to that run and draft revision was captured, or this step remains blocked.

### Step 4: Revise and obtain approval

Translate the author's reasoning into a revised semantic draft tracing each edit to its verdict, and run `node scripts/vision.mjs vision-board verdicts --repo <target> --board <board> --input <round.json> --draft <revised.md> --json` (`--workspace` for a new idea). Read back the saved revision and obtain explicit approval recorded against its exact revision (another round builds a fresh board from the saved draft, and interview/stack approvals, silence, and interrupted sessions never approve `VISION.md`).

Done when: The author explicitly approved one revision whose final-round verdicts bind to that draft lineage, or this step remains blocked.

### Step 5: Review and apply

Follow [references/apply-workflow.md](references/apply-workflow.md). Apply only the approved revision, optionally proposing (as separate selected edits in the same plan) folding and deleting an existing companion answers file and adding one root `AGENTS.md` pointer per [references/agents-pointer.md](references/agents-pointer.md): `Check product changes against the purpose and non-goals in VISION.md.` Preview with `apply --dry-run` and apply unchanged bytes only after exact-diff approval.

Done when: Only the approved `VISION.md` and selected edits/pointer were written with hash preconditions and recoverable originals, or writes remain blocked with their reason.

### Step 6: Report

Report target, evidence checked, board rounds and verdicts, approved revision, written path, open gaps, and blocked prerequisites, naming `/glossary`, `/architecture`, and `/foundation` as next steps without starting them.

Done when: The report names what was written or why nothing was, the approval it rests on, and every open gap.

## Write and approval rules

Follow [references/apply-workflow.md](references/apply-workflow.md). Run documented commands via `scripts/vision.mjs` (`--help` for syntax, pass `--repo`/`--workspace` explicitly, read output rather than script source). Write target edits only through `apply` after exact-diff approval.

## Load when

Read each reference only when the current step needs it, once per run unless it changes.

| When | Open |
|---|---|
| A new idea with no VISION.md | `references/interview.md` |
| Preparing findings, change sets, dry-run previews, or resuming apply | `references/apply-workflow.md` |
| Writing the sentences of the vision or a delta | `references/writing.md` |
| An unresolved decision would change the draft | `references/grilling.md` |
| Drafting, stress-testing or revising the vision | `references/vision.md` |
| Recording citations for existing-repo evidence | `schemas/research-report.json` |
| Preparing the board's proposals | `schemas/vision-proposals.json` |
| Writing the approved vision | `schemas/findings.schema.json`, `schemas/change-set.schema.json` |
| Adding the vision's AGENTS.md pointer | `references/agents-pointer.md` |
| Choosing product scope or resolving a trade-off that affects the user journey | `references/principles/experience-first.md` |

## Next step

Run `/glossary` next when the vision uses terms no glossary defines, or ask the user whether to run it.
