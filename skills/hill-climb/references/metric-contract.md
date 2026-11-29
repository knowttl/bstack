# Frozen metric contract

## Contract template

Save the filled contract outside candidate clones and record its SHA-256 in the journal.
A changed contract starts a separate experiment with new calibration.
Use this field list for the contract:

| Field | Record |
|---|---|
| Goal and primary metric | Workload and operation boundary, units, improvement direction, exact command and arguments, working directory relative to clone, kit app/feature/step or output field, aggregation and user target if any. |
| Setup | Dataset and input shape, fixture hashes, tool and dependency versions, environment settings, cache and warm-up policy, seeds, order, concurrency and setup commands. |
| Correctness | Required kit features and additional exact commands, expected behaviour, exit status and side effects. |
| Differential check | Frozen input cases, original baseline outputs, comparison procedure, allowed normalization or tolerance, or a concrete reason it does not apply. |
| Maintainability | Hard caps and how to review them, such as changed lines, dependency additions or added state transitions. |
| Acceptance | Repetition count, A/A statistic and floor, minimum practically useful gain, promotion rule and what invalidates a run. |
| Limits | Maximum rounds, consecutive rounds without promotion, time or resource budget, and stop conditions. |
| Protected inputs | Harness, measurement and invariant code, kit, relevant configuration, fixtures and dependencies used by the checks, with hashes or pinned versions and verification method. |

Use identical command and argument bytes for every clone, changing only the working directory or substituting the documented clone path placeholder in the same frozen command template.
Keep the extraction and comparison code fixed, too.
When a separate measurement command is required, record the user's explicit approval of it and the correctness command.

## Calibration and interleaving

Before candidate work, run identical baseline code in two equally prepared clones, labelled A1 and A2.
Take paired samples in alternating order, A1/A2 then A2/A1.
Use at least three pairs for a noisy metric and the same repetition count in candidate comparisons.
A deterministic capture can use fewer pairs after checking that its metric is repeatable.
Run serially, apply the same cache or reset policy on each side, and keep all samples, including failed runs.
Wait for comparable machine conditions and record any drift.
If calibration shows persistent order bias or instability, repair the run setup and recalibrate before attempting candidates.

Choose the statistic and promotion rule before seeing any candidate results.
One conservative rule is to take the largest absolute paired A/A difference as the noise floor and require the median directional paired gain to strictly exceed both that floor and the stated minimum useful gain.
Keep the measured floor, units and underlying samples in the journal.
Alternate best/candidate and candidate/best with the same reset and sampling procedure.
If conditions drift outside the contract, mark the affected series invalid and stop or recalibrate before comparing new results.
Retain every value and label any failed or repeated capture with the reason.

## Differential check and anti-gaming

Run the correctness commands before measurement.
Compare the candidate to the original baseline on the same frozen normal and edge cases to avoid accumulating accepted output drift across rounds.
Capture complete, parseable outputs via a kit step's declared `artifacts` path under `{evidenceDir}` or a frozen wrapper command writing the full stream to scratch, and archive `{evidenceDir}` proof records and artifacts into the external scratch evidence directory before resetting or deleting a disposable clone.
Use a complete, parseable artifact for metric extraction and for differential comparisons that apply normalization or tolerance; a SHA-256 digest alone supports only exact differential equality.
When a `kit prove` proof-record stream reaches the 65,536-character limit, never read metrics or differential outputs from it; use the declared artifact or digest, and reject the check if none exists.
Compare bytes where stable, or use the declared normalization and tolerance where the domain requires it.
Include observable errors and side effects when they are part of the contract.
Reject any candidate that changes the protected inputs or makes a required check fail.

The orchestrator controls commands, raw evidence and acceptance.
Because child processes inherit host filesystem and environment access, inspect commands before running them, restrict inherited secrets or target-writable paths where practical, and verify both target content hashes and protected-input hashes after each run.
Review source changes for skipped work, benchmark-specific branches, weakened validation, changed input or output semantics, shifted cost outside the capture window, and selective treatment of failed or noisy samples.
When a change requires different workload conditions or harness inputs, record it as a separate experiment.

## Attempt journal

Store a durable run header with target path, starting Git state and content-hash manifest digest, contract path and digest, original baseline revision, setup and conditions, A/A samples and selected floor.
Write an `in-progress` round entry to the journal before dispatching each climber so a host crash or restart cannot lose the attempt or undercount the round budget.
For each round record its number, status (`in-progress`, `kept`, `discarded` or `interrupted`), parent best revision, candidate revision or diff path, hypothesis, protected-input review, invariant and differential evidence paths, every sample in order, computed gain, and decision with reason.
Record the current best revision, consecutive rounds without promotion, budget used, and remaining budget after each decision.
On resume, reconcile any `in-progress` entry by marking it `interrupted`, retaining its observed evidence and counting it against the round budget, and verify the contract hash, target manifest and recorded revisions, current best and conditions before starting another round.
Keep an interrupted attempt in the journal with its observed evidence; any repeat of an incomplete comparison runs as a new round with its own journal entry and a complete interleaved series.
