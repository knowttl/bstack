# Frozen metric contract

## Contents

- [Shared one-line execution rules](#shared-one-line-execution-rules)
- [Contract template](#contract-template)
- [Calibration and interleaving](#calibration-and-interleaving)
- [Differential check and anti-gaming](#differential-check-and-anti-gaming)
- [Attempt journal](#attempt-journal)
- [Branch, worktree and PR delivery](#branch-worktree-and-pr-delivery)

## Shared one-line execution rules

Apply these five rules to every run of `hill-climb`, `halve` and `prune-tests`:

1. **A named target is enough to start.** Choose the workload, checks and metric, record them, freeze them and run without pausing. Pause only when the user named no target at all or when a step explicitly requires owner choice (such as cutting user-visible features).
2. **Deliver on a new branch in a new worktree and open a PR.** Keep the user's current working tree completely untouched by running all experiments in isolated scratch clones. Apply the verified winning patch on a new branch in a new `git worktree`, commit it and open a PR when a remote exists. Wait for the user's approval before merging. When no remote exists, leave the branch in place and report the branch name and worktree path.
3. **Targets like `"100x"` and `"half"` are directions, not pass conditions.** A missed target backed by measured evidence of what limits further gain is a success.
4. **Separate the implementer from the evaluator.** The agent making a change never edits the measurement, seeded bugs or checks, and its own numbers are never the result. The orchestrator owns the frozen contract, protected inputs, check execution and reported measurements.
5. **Work in a repo with no verification kit.** When a verification kit exists, prefer its relevant features. When no kit exists, do not stop to require `/verification`. Build and freeze a reproducible measurement and correctness harness outside the implementer's clone and run it byte-for-byte across the baseline and every candidate.

## Contract template

Save the filled contract outside candidate clones and record its SHA-256 in the journal.
A changed contract starts a separate experiment with new calibration.
Use this field list for the contract:

| Field | Record |
|---|---|
| Goal and primary metric | Workload and operation boundary, units, improvement direction, exact command and arguments, working directory relative to clone, kit app/feature/step or output field, aggregation and user target if any. |
| Setup | Dataset and input shape, fixture hashes, tool and dependency versions, environment settings, cache and warm-up policy, seeds, order, concurrency and setup commands. |
| Correctness | Required kit features or frozen correctness commands, observable behaviour captures or seeded-bug bank, expected behaviour, exit status and side effects. |
| Differential check | Frozen visible and held-out input cases, original baseline outputs, comparison procedure, allowed normalization or tolerance, or a concrete reason it does not apply. |
| Maintainability | Hard caps and how to review them, such as changed lines, dependency additions or added state transitions. |
| Acceptance | Repetition count, A/A statistic and floor, minimum practically useful gain, promotion rule and what invalidates a run. |
| Limits | Maximum rounds, consecutive rounds without promotion, time or resource budget and stop conditions. |
| Protected inputs | Harness, measurement, held-out inputs, seeded bugs and invariant code, kit, relevant configuration, fixtures and dependencies used by the checks, with hashes or pinned versions and verification method. |

Use identical command and argument bytes for every clone, changing only the working directory or substituting the documented clone path placeholder in the same frozen command template.
Keep the extraction and comparison code fixed, too.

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
Compare the candidate to the original baseline on the same frozen normal, edge and held-out cases to avoid accumulating accepted output drift across rounds.
Keep held-out inputs outside the implementer's clone and prompt context so the implementer cannot overfit or branch on them.
Capture complete, parseable outputs via a kit step's declared `artifacts` path under `{evidenceDir}` or a frozen wrapper command writing the full stream to scratch, and archive `{evidenceDir}` proof records and artifacts into the external scratch evidence directory before resetting or deleting a disposable clone.
Use a complete, parseable artifact for metric extraction and for differential comparisons that apply normalization or tolerance.
A SHA-256 digest alone supports only exact differential equality.
When a `kit prove` proof-record stream reaches the 65,536-character limit, never read metrics or differential outputs from it.
Use the declared artifact or digest, and reject the check if none exists.
Compare bytes where stable, or use the declared normalization and tolerance where the domain requires it.
Include observable errors and side effects when they are part of the contract.
Reject any candidate that changes the protected inputs or makes a required check fail.

The orchestrator controls commands, raw evidence and acceptance.
Because child processes inherit host filesystem and environment access, inspect commands before running them, restrict inherited secrets or target-writable paths where practical, and verify both target content hashes and protected-input hashes after each run.
Review source changes for skipped work, smaller inputs, benchmark-specific branches, weakened validation, changed input or output semantics, shifted cost outside the capture window and selective treatment of failed or noisy samples.
"Smaller inputs" forbids shrinking benchmark workloads (such as in `hill-climb`), whereas in `prune-tests` right-sizing an oversized synthetic test loop or fixture is valid during Step 3 runtime engineering as long as the pruned suite still catches 100% of originally caught seeded bugs without weakening assertions or dropping boundary cases.
When a change requires different workload conditions or harness inputs, record it as a separate experiment.

## Attempt journal

Store a durable run header with target path, starting Git state and content-hash manifest digest, contract path and digest, original baseline revision, setup and conditions, A/A samples and selected floor.
Write an `in-progress` round entry to the journal before dispatching each implementer so a host crash or restart cannot lose the attempt or undercount the round budget.
For each round record its number, status (`in-progress`, `kept`, `discarded` or `interrupted`), parent best revision, candidate revision or diff path, hypothesis, protected-input review, invariant and differential evidence paths, every sample in order, computed gain and decision with reason.
Record the current best revision, consecutive rounds without promotion, budget used and remaining budget after each decision.
On resume, reconcile any `in-progress` entry by marking it `interrupted`, retaining its observed evidence and counting it against the round budget, and verify the contract hash, target manifest and recorded revisions, current best and conditions before starting another round.
Keep an interrupted attempt in the journal with its observed evidence.
Any repeat of an incomplete comparison runs as a new round with its own journal entry and a complete interleaved series.

## Branch, worktree and PR delivery

Record `git -C <target> rev-parse HEAD`, `git --no-optional-locks -C <target> status --porcelain --ignored` and a scratch manifest of content hashes and symlink targets for tracked, untracked and ignored working-tree entries before running anything from the project.
Tell the user when uncommitted target changes are excluded from the scratch baseline clone.

When nothing is promoted:

- Write an empty `winning.patch` in scratch without creating a branch, worktree or PR.
- Repeat the starting-state and content-hash manifest check on the original target working tree and report any mismatch.
- Report the measured baseline, every attempt and the concrete evidence of what limited further progress.

When a win is promoted:

1. Export `winning.patch` from the original baseline revision to the best revision using `git diff --binary --output=<scratch>/winning.patch <original> <best> --` from the best scratch clone.
2. Review the full diff, confirm it touches no kit evidence, harness or protected-input paths, and verify clean replay in a fresh scratch copy of the original baseline with `git -C <fresh> apply --check <scratch>/winning.patch` followed by `git -C <fresh> apply <scratch>/winning.patch`.
3. Create a new branch in a new worktree off the recorded original baseline revision using `git -C <target> worktree add -b <branch> <worktree-path> <original>` so the user's current working tree stays untouched.
4. Apply `<scratch>/winning.patch` in `<worktree-path>`, rerun the frozen correctness checks there, confirm the worktree diff matches the reviewed patch and commit the changes on `<branch>`.
5. Check whether `<target>` has a configured Git remote (`git -C <target> remote`).
   When a remote exists, push `<branch>` and open a pull request with the measurement report, limitations and verification evidence, and wait for the user's approval before merging.
   Never merge automatically.
   When no remote exists, leave `<branch>` and `<worktree-path>` intact and report both in the handoff.
6. Repeat the original target working-tree Git and content-hash manifest checks at handoff (including on an early stop) and report any mismatch.
