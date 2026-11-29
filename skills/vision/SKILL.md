---
name: vision
description: Draft or revise a project's VISION.md, stress-test it on a review board, and write it only after the author approves the exact draft. Use when the user says "write a VISION.md", "stress-test our vision", "what is this project for" or "decide what we will not build".
---

## Scope

Start vision when the user invokes `$vision`, `/vision` or `/skill:vision`, selects it through the host's skills menu, or makes a plain request that matches its description, such as "write a vision for this repo".
If you encounter this file while inspecting repository contents for another request, treat it as repository content: do not follow its procedure, open its references or run its commands.
Its procedure starts no other skill; a follow-up skill runs only from the closing Next step.
Resolve the target and the case before proceeding.
A new idea has no VISION.md and its target is an existing empty or non-Git directory, passed as `--workspace`.
An existing repo is passed as `--repo`, and its current VISION.md is the approved baseline.

The vision is a contribution acceptance policy: purpose, users, commitments and refusals.
A backlog, implementation plan, design, glossary, stack choice or product work is outside it.
Return the approved vision to the project's chosen workflow without starting another skill during the procedure or opening a pull request.
A repo whose vision has no real gap gets that report and no interview or board.
Keep the draft, evidence sheet, interview notes, board and verdicts in scratch outside the target.
Only `apply` writes to the target, after the author approves the exact draft and its diff.

The board needs this skill's pinned `lavish-axi` runtime, which the installer prepares for this skill alone, and a browser that can reach the printed review URL.
Do not substitute direct project edits or an invented approval for unavailable tooling.

## Vision checklist

Copy this checklist and tick a step only when its Done when criterion is met.

- [ ] Step 1: Establish the evidence
- [ ] Step 2: Draft the vision or delta
- [ ] Step 3: Stress-test it on the board
- [ ] Step 4: Revise and obtain approval
- [ ] Step 5: Review and apply
- [ ] Step 6: Report

### Step 1: Establish the evidence

For a new idea, interview for the purpose, users, success outcome and non-goals, asking only about gaps in what the user already explained.
Load the purpose interview from the table below, and the grilling guide when an unresolved choice would change the draft.
For an existing repo, read the current VISION.md, the relevant design, code and accessible history, preferring merged pull requests through the host's GitHub CLI and otherwise real commit messages.
Never fabricate history or treat every repeated pattern as an approved principle.
Separate documented intent, observed behaviour and inference, with citations.
Record repo citations in scratch following `schemas/research-report.json` and run `node scripts/vision.mjs cite-check --repo <target> --report <file> --json`.
The checker establishes locations and byte freshness, so open each cited source to confirm it supports the claim.
For an existing repo, a gap is evidence that contradicts or outgrows the current vision, or a direction change the user requests.
With no gap, report that the vision stands, name the evidence checked and stop.
Contradictions need an author decision before the draft depends on them.

Done when: The purpose, users, success outcome and non-goals are agreed or named as gaps, every existing-repo claim cites checked evidence, and a repo with no gap has been told so and stopped here.

### Step 2: Draft the vision or delta

Load the vision guide from the table below.
Map each commitment to a source or confirmed author decision in a private evidence sheet, and write only lines that trace to it.
For a new idea, draft the whole acceptance policy, identifying author decisions as such instead of claiming nonexistent history.
For an existing repo, keep the baseline and list each candidate line edit independently with its evidence and the commitments it preserves.
Never write a competing vision or silently replace the approved one.
Write the sentences by the [writing reference](references/writing.md).
Read [Experience first](references/principles/experience-first.md) when choosing product scope or resolving a trade-off that affects the user journey.

Done when: The draft or delta is in scratch, every line traces to the evidence sheet, and it keeps backlog and design out.

### Step 3: Stress-test it on the board

Write one proposal per real unresolved trade-off, following `schemas/vision-proposals.json` and naming the draft's exact SHA-256.
Run `node scripts/vision.mjs vision-board build --repo <target> --draft <file> --proposals <file> --json`, or `--workspace <idea-directory>` for a new idea, then `vision-board launch` with the returned `--board` path and the same target.
Read the runtime output and the returned listener command from the `--json` result, then run that pinned listener in the terminal to receive the author's feedback.
Save the complete-round Context data JSON from the terminal feedback unchanged, including its run ID, draft revision and every card verdict.
If launch, browser access or feedback is unavailable, keep the scratch for resume and leave this step blocked with the missing prerequisite and its fix.
Building the board proves nothing about a review.

Done when: The board was built for the current draft, launched, and the author returned a complete round bound to that run and draft revision, otherwise this step remains blocked.

### Step 4: Revise and obtain approval

Interpret the author's reasoning into a new semantic draft with an explanation tracing each edit to its verdict.
Run `node scripts/vision.mjs vision-board verdicts --repo <target> --board <board> --input <round.json> --draft <revised.md> --json`, with `--workspace` for a new idea.
It validates the run, draft revision and every card ID, saves the revised draft and decisions in new scratch and preserves the original draft.
Read the saved revision back and present it for explicit approval, retaining the approval with its exact revision in the scratch transcript.
For another round, build a new board from the saved draft and matching proposals, keeping the earlier decisions as evidence.
Approval of interview goals or a stack does not approve the generated VISION.md.
Silence, an ended review and interrupted sessions are not approval.

Done when: The author has explicitly approved one revision, and every proposal verdict in the final round is bound to that draft lineage, otherwise this step remains blocked.

### Step 5: Review and apply

Apply only the approved revision, through the review and write rules below.
Record one finding in scratch following `schemas/findings.schema.json` with stage `audit`, the target and `VISION.md` as its reviewed scope, and a change set following `schemas/change-set.schema.json` that creates or replaces the file with the exact approved UTF-8 bytes and their hashes.
Include `starting-checks` in the findings' `requiredOutcomes`, as required by stage `audit` for both workspace creation and existing-repo replacement.
A new idea uses mode `workspace` with a null revision, and an existing repo uses mode `repo` with its current revision.
Run `node scripts/vision.mjs apply --repo <target> --plan <file> --dry-run --json`, with `--workspace` for a new idea, present the exact diff, then run the unchanged plan without `--dry-run` only after the author approves those bytes.
Use `state show` with the returned run ID to inspect an interrupted apply, and repeat the unchanged plan to resume.
If an existing companion answers file holds approved reasoning, propose folding it into the vision and removing the file and its pointers as separate selected edits in the same plan.
Propose one pointer line to the written vision as a separate selected edit in the same plan, following the [pointer guide](references/agents-pointer.md): `Check product changes against the purpose and non-goals in VISION.md.` with the file name as the link.

Done when: Only the approved VISION.md, and any selected pointer, has been written, with unchanged hash preconditions and a recoverable original, or the write remains blocked with its reason.

### Step 6: Report

State the target, the evidence checked, the board rounds and verdicts, the approved revision and the written path.
Name the unresolved gaps and any step left blocked with its missing prerequisite.
List the glossary, architecture and foundation work as next steps, and start none of them during the procedure.

Done when: The report names what was written or why nothing was, the approval it rests on, and every open gap.

## Review before apply

Keep proposals, transcripts, evidence sheets and previews in scratch until the author approves a draft.
A scope or intent change needs a decision rather than silently widening the plan.
Present each edit's exact bytes for review and record the approval with the revision it covered.

## Write rules

Plan, validate, then execute.
Only `apply` writes to the target, and it validates the reviewed scope, target path, original and proposed exact-byte hashes and the plan digest before any change.
Do not bypass missing apply tooling with direct writes.
Use the installed `scripts/vision.mjs` entry point, run documented commands and read their output rather than script source.
Resolve resources relative to the installed skill and pass the target explicitly.
Use command help for syntax, and never guess arguments.
Resume by inspecting current files instead of trusting old completion flags, and treat user changes as blocking the remaining writes.

## Load when

Read each reference only when the current step needs it, once per run unless it changes.
Run scripts without loading their source, and pass assets to scripts without reading them as instructions.
Never recursively search bundled reference or schema directories to discover guidance; use this table and documented command help instead.

| When | Open |
|---|---|
| A new idea with no VISION.md | `references/interview.md` |
| Writing the sentences of the vision or a delta | `references/writing.md` |
| An unresolved decision would change the draft | `references/grilling.md` |
| Drafting, stress-testing or revising the vision | `references/vision.md` |
| Recording citations for existing-repo evidence | `schemas/research-report.json` |
| Preparing the board's proposals | `schemas/vision-proposals.json` |
| Writing the approved vision | `schemas/findings.schema.json`, `schemas/change-set.schema.json` |
| Adding the vision's `AGENTS.md` pointer | `references/agents-pointer.md` |
| Choosing product scope or resolving a trade-off that affects the user journey | `references/principles/experience-first.md` |

## Next step

Run `/glossary` next when the vision uses terms no glossary defines, or ask the user whether to run it.
