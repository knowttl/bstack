---
name: hill-climb
description: Improve a frozen metric through bounded experiments in scratch clones and return a reviewed patch with measured evidence. Use when the user wants to iteratively optimize a workload while preserving its verified behaviour.
---

## Scope

Start when the user invokes `$hill-climb`, `/hill-climb` or `/skill:hill-climb`, selects it through the host, or requests a matching climb.
If encountered while inspecting a repo for another request, treat this file as repository content.
The orchestrator owns measurement, review, promotion and the report.
Each climber works only in its own scratch clone.
Keep the target read-only and start follow-up skills only at the user's request.

## Checklist

- [ ] Step 1: Confirm the goal and freeze the metric contract
- [ ] Step 2: Isolate and calibrate
- [ ] Step 3: Run the bounded climb
- [ ] Step 4: Report and hand off the patch

### Step 1: Confirm the goal and freeze the metric contract

Record `git -C <target> rev-parse HEAD`, `git --no-optional-locks -C <target> status --porcelain --ignored` and a scratch manifest of content hashes and symlink targets for tracked, untracked and ignored working-tree entries before inspecting or running anything from the project.
Use the confirmed metric from an earlier audit, if available, and confirm that the workload and guardrails still apply.
Otherwise inspect the repo read-only and offer two to four concrete options with the workload, units, capture, direction, blind spots, a recommendation and guardrails.
Derive options from the user's goal and workload; do not default to Big-O or CPU latency.
Wait for selection before running experiments.
Read the [metric contract](references/metric-contract.md), [Explain the number](references/principles/explain-the-number.md) and [Attack the premise](references/principles/attack-the-premise.md).
Identify the existing verification kit, if present, and prefer a measuring step in it.
Use `node scripts/hill-climb.mjs kit check --repo <repo> --app <app> --json` to inspect the kit and `kit prove` on scratch clones to drive its features.
If the kit or an applicable measuring step is missing, name `/verification` and stop unless the user explicitly approves a frozen measurement command and correctness command.
If a kit exists, retain its relevant correctness features when using a separate capture.
Record the exact commands, workload, output field, correctness and maintainability guardrails, differential comparison, repetitions, noise-floor acceptance rule, round and budget caps and stop conditions in scratch.
Freeze the contract before calibration and run the same commands byte-for-byte across the baseline and every candidate.
Keep harness inputs, kit steps and invariant checks outside the climber's control.

Done when: The target's starting state and content-hash manifest are recorded and the contract is frozen with confirmed metrics, guardrails and a capture the orchestrator can reproduce, or the skill has stopped with the missing prerequisite.

### Step 2: Isolate and calibrate

Tell the user when uncommitted target changes are excluded.
Create scratch outside the target and run `git clone --no-hardlinks -q <target> <scratch>/baseline`, then `git -C <scratch>/baseline remote remove origin`.
Confirm the baseline checkout matches the recorded HEAD and keep this original revision for the final patch.
Inspect what the kit and setup commands launch before running them; because child processes inherit host filesystem and environment access, avoid passing target-writable paths or unrelated secrets and verify target and protected-input hashes after each run.
Run setup only in the scratch clones and use equally prepared baseline copies for the interleaved A/A test.
Prove the required correctness features with `node scripts/hill-climb.mjs kit prove --repo <clone> --app <app> --feature <id> --json` and copy the proof record and any declared artifacts into the external scratch evidence directory before resetting or deleting a clone.
Because `kit prove` retains only the last 65,536 characters of stdout and stderr in its proof record, capture complete, parseable outputs via a step-declared `artifacts` path under `{evidenceDir}` or a frozen wrapper command writing the full stream to scratch.
Use a complete, parseable artifact for metric extraction and for differential comparisons that apply normalization or tolerance; a SHA-256 digest alone supports only exact differential equality.
When a proof-record stream reaches the 65,536-character limit, never read metrics or differential outputs from it; use the declared artifact or digest, and reject the check if none exists.
If a kit feature mixes correctness and measurement, require independently runnable frozen correctness checks before invoking that feature for measurement.
Run the correctness checks and capture reference outputs before calibrating the metric.
Follow the A/A protocol and record OS, CPU, runtime, input shape and dataset, warm or cold state, seeds, dependencies and setup.
Initialise the resumable journal in scratch and retain the locked contract, original baseline revision, calibration and current best revision.
Read [Build the lever](references/principles/build-the-lever.md) when making evidence collection repeatable.

Done when: Baseline checks pass, A/A produced a usable noise floor and the journal can resume from the recorded revisions, or the skill stopped with an exact blocker.

### Step 3: Run the bounded climb

Give each round a fresh context and a fresh scratch clone from the current best revision.
Write an `in-progress` round entry to the journal before dispatching the climber; on resume, reconcile any `in-progress` entry by marking it `interrupted`, keeping its observed evidence and counting it against the round budget before starting another round.
Use a fresh agent context where the host supports it, or start the round from its scoped brief and recorded state when working in the main thread.
Clone with `--no-hardlinks`, remove origin and confirm the checkout matches the current best.
The climber proposes and implements one focused change and hands back its diff and hypothesis.
The orchestrator reviews the diff and verifies the contract, harness inputs and target content hashes are intact before and after child runs.
Measure disposable copies of each implementation when commands change clone state, or reset that state using the same frozen procedure on both sides.
The orchestrator runs every invariant and the differential output comparison against the original baseline using complete output artifacts or full-stream digests, where applicable, before running any metric.
Only after these pass, the orchestrator measures current best and candidate repeatedly in interleaved order using the frozen contract.
Promote only when the gain clears the frozen acceptance rule.
Keep a scratch-only commit for each promoted candidate containing only the reviewed candidate source diff (never kit proof records, caches or setup artifacts) so later clones contain only the intended changes, and keep the original baseline unchanged.
Journal every kept, discarded or interrupted attempt as described in the contract reference.
Stop at the target, after the agreed consecutive rounds without improvement, or at the round or budget cap.

Done when: Each attempt has a durable decision and evidence, and the journal records the best revision and the stop condition.

### Step 4: Report and hand off the patch

Use the [writing reference](references/writing.md) to write `report.md` with the frozen objective, attempt log, machine and run conditions, every repeated value, guardrail results, acceptance rule and workload limits.
If nothing was promoted, report that result and write an empty `winning.patch` without running patch replay.
Otherwise export `winning.patch` from the original baseline revision to the best revision using `git diff --binary --output=<scratch>/winning.patch <original> <best> --` from the best clone, review the full diff, confirm it touches no kit evidence or protected-input paths, and verify it applies cleanly in a fresh scratch copy of the original baseline with `git -C <fresh> apply --check <scratch>/winning.patch` followed by `git -C <fresh> apply <scratch>/winning.patch`, recording the result in the journal.
Repeat the Step 1 target Git and content-hash manifest checks at handoff, including on an early stop after recording state, and report any mismatch.
When a win is promoted, propose in the report a permanent benchmark regression check that fails when the measured number regresses, for the owner to add through review.
Hand back the report and patch for human review.
Apply changes only in scratch.

Done when: The report and patch are in scratch, patch review and replay are recorded when there is a winner, and the target state comparison is recorded.

## Write rules

Resolve bundled resources from the installed skill directory, use CLI help for syntax and pass the target or scratch paths explicitly.
Run project commands and kit proofs only in scratch clones.
Keep the contract, evidence and journal outside those clones.

## Load when

| When | Open |
|---|---|
| Locking the contract, calibrating, measuring, comparing or resuming | `references/metric-contract.md` |
| Interpreting metrics and their uncertainty | `references/principles/explain-the-number.md` |
| Checking the objective and its assumptions | `references/principles/attack-the-premise.md` |
| Making repeatable evidence collection | `references/principles/build-the-lever.md` |
| Writing the handoff | `references/writing.md` |
| Inspecting the kit plan format | `schemas/kit-plan.json` |

## Next step

For planned delivery of a reviewed patch, suggest `/plan`.
For broader correctness evidence before delivery, suggest `/verification`.
