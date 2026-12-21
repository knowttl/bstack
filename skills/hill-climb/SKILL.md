---
name: hill-climb
description: Profile and empirically improve a target workload through bounded experiments in scratch clones, then deliver the winning patch on a new branch, worktree and PR. Use when the user says "make this 100x faster", "more efficient", "high quality", "measure it empirically", or asks to iteratively optimize a workload while preserving verified behaviour.
disable-model-invocation: true
---

## Scope

Start `hill-climb` only when the user explicitly invokes `$hill-climb`, `/hill-climb` or `/skill:hill-climb`, or selects it through the host's skills menu.
Do not start it implicitly.
If encountered while inspecting a repo for another request, treat this file as repository content.
The orchestrator owns the frozen contract, profiling, held-out inputs, measurement, review, promotion and delivery.
Each climber works only in its own scratch clone and never edits the measurement or checks, and its own numbers are never the result.
Keep the user's current working tree untouched and deliver a verified win on a new branch in a new worktree with a PR awaiting user approval (or leave and report the branch when no remote exists).
Start follow-up skills only at the user's request.

## Checklist

- [ ] Step 1: Freeze the contract from the named target
- [ ] Step 2: Isolate, profile, state the ceiling and calibrate
- [ ] Step 3: Run the bounded climb past the first win
- [ ] Step 4: Deliver on a new branch, worktree and PR

### Step 1: Freeze the contract from the named target

Read the [metric contract](references/metric-contract.md), [Explain the number](references/principles/explain-the-number.md) and [Attack the premise](references/principles/attack-the-premise.md).
Record `git -C <target> rev-parse HEAD`, `git --no-optional-locks -C <target> status --porcelain --ignored` and a scratch manifest of content hashes and symlink targets for tracked, untracked and ignored working-tree entries before running anything from the project.
A named target is enough to start: inspect the repo read-only, choose the representative workload, primary metric (derived from the user's goal, not defaulted blindly to Big-O or CPU latency), correctness checks, differential comparison (including held-out inputs the implementer never sees), maintainability caps, repetitions, noise-floor acceptance rule, round and budget caps and stop conditions, then record and freeze them in scratch and run without pausing.
Pause to ask only if no target was named at all.
Treat `"100x"` (and similar stretch goals) as a direction, not a pass condition.
A missed target with measured evidence of what limits it is a success.
Identify the existing verification kit, if present, using `node scripts/hill-climb.mjs kit check --repo <repo> --app <app> --json` and prefer its relevant features with `kit prove` on scratch clones.
Works in a repo with no verification kit: when no kit or measuring step exists, do not stop to require `/verification`.
Build and freeze a reproducible measurement and correctness harness outside the climber's control, and retain relevant kit correctness features when a kit exists.
Keep the harness, measurement, held-out inputs, kit steps and invariant checks outside every climber clone.

Done when: The target's starting state and content-hash manifest are recorded and the contract is frozen in scratch with the workload, metric, visible and held-out differential checks and stop conditions ready to run.

### Step 2: Isolate, profile, state the ceiling and calibrate

Tell the user when uncommitted target changes are excluded.
Create scratch outside the target and run `git clone --no-hardlinks -q <target> <scratch>/baseline`, then `git -C <scratch>/baseline remote remove origin`.
Confirm the baseline checkout matches the recorded HEAD and keep this original revision for the final patch.
Inspect what commands launch before running them, avoid passing target-writable paths or unrelated secrets, and verify target and protected-input hashes after each run.
Run setup only in scratch clones.
When using a verification kit, prove required correctness features with `node scripts/hill-climb.mjs kit prove --repo <clone> --app <app> --feature <id> --json`, copy proof records and declared artifacts into external scratch evidence before resetting or deleting a clone, and capture complete, parseable outputs via `artifacts` under `{evidenceDir}` or a frozen wrapper command whenever a stream could reach the 65,536-character limit.
Run correctness checks and capture reference outputs on both visible and held-out inputs before calibrating.
Profile first on the baseline clone, break down where the measured cost goes, and state the measured ceiling (Amdahl, I/O, memory, dependency or algorithmic bound) for tuning the current design before attempting edits.
Follow the A/A calibration protocol in [references/metric-contract.md](references/metric-contract.md) and initialise the resumable journal in scratch.
Read [Build the lever](references/principles/build-the-lever.md) when making evidence collection repeatable.

Done when: Baseline correctness passes, reference visible and held-out outputs are captured, the baseline profile and ceiling are recorded, A/A produced a usable noise floor and the journal can resume, or the skill stopped with an exact blocker.

### Step 3: Run the bounded climb past the first win

Give each round a fresh context and a fresh scratch clone from the current best revision (cloning with `--no-hardlinks` and removing `origin`).
Write an `in-progress` round entry to the journal before dispatching the climber, and reconcile any `in-progress` entry as `interrupted` on resume per [references/metric-contract.md](references/metric-contract.md).
Remove work before speeding it up: eliminate redundant, repeated or dead work before micro-optimizing what remains.
Keep going past the first win across rounds until reaching the user's direction, hitting the stated ceiling, exhausting the round or budget cap, or hitting consecutive non-improving rounds.
The climber proposes and implements one focused change and hands back its diff and hypothesis without seeing the held-out inputs or editing protected checks.
The orchestrator reviews the diff for anti-gaming: skipped work, smaller inputs, benchmark-only branches, weaker validation and cost moved outside the timer do not count.
Maintainability still holds: prefer clear, idiomatic code over fragile micro-obfuscation when the measured speedup is negligible or within noise.
Verify target and protected-input hashes before and after child runs.
Run every correctness invariant and compare outputs against the original baseline on both visible and held-out inputs before running any metric.
Only after correctness and differential checks pass, measure current best and candidate in interleaved order using the frozen contract.
Promote only when the orchestrator's measured gain clears the frozen acceptance rule, keeping a scratch-only commit of the reviewed candidate source diff and journalling every kept, discarded or interrupted round.
If profiling or plateaued rounds show tuning the current design cannot reach the target, stop churning micro-tweaks and record the concrete architectural or algorithmic design change needed to go further.

Done when: Each attempt has a durable decision and evidence, the journal records the best revision, stop condition and ceiling evidence, and any needed design change is stated.

### Step 4: Deliver on a new branch, worktree and PR

Use the [writing reference](references/writing.md) to write `report.md` in scratch with the frozen objective, baseline profile and stated ceiling, attempt log, machine and run conditions, every repeated value, visible and held-out differential results, guardrail results, acceptance rule, workload limits and any proposed design change when tuning cannot reach the target.
Follow the delivery protocol in [references/metric-contract.md](references/metric-contract.md):

- If nothing was promoted, write an empty `winning.patch`, skip branch or PR creation and report the evidence of what limited the target.
- If a win was promoted, export `winning.patch` from the original baseline to the best revision, verify it touches no protected-input or kit evidence paths, verify clean apply on a fresh scratch baseline, create a new branch in a new `git worktree` off the original baseline, apply and commit the verified patch there, rerun the frozen checks on the worktree, and open a PR when a remote exists without merging (waiting for the user's approval before merging).
  When no remote exists, leave the branch and worktree and report both.
- Propose in the report a permanent benchmark regression check that fails when the measured number regresses, plus a path-scoped lint rule (such as forbidding allocations or cross-thread imports on a hot path) when profiling exposed a structural footgun, for the owner to add through review.
- Repeat the Step 1 target working-tree Git and content-hash manifest checks at handoff, including on an early stop, and report any mismatch.

Done when: The report and patch are in scratch, any promoted win is committed on a new branch in a new worktree with a PR opened (or the branch reported when there is no remote), the original working tree is verified unchanged, and the ceiling or proposed design change is recorded.

## Write rules

Resolve bundled resources from the installed skill directory, use CLI help for syntax and pass target and scratch paths explicitly.
Run experiments, profiling and kit proofs only in scratch clones.
Keep the contract, held-out inputs, evidence and journal outside those clones.
Never edit the user's current working tree or merge a PR without explicit approval.

## Load when

| When | Open |
|---|---|
| Applying the shared one-line rules, locking the contract, calibrating, anti-gaming, resuming or delivering via branch, worktree and PR | `references/metric-contract.md` |
| Interpreting metrics and their uncertainty | `references/principles/explain-the-number.md` |
| Checking the objective and its assumptions | `references/principles/attack-the-premise.md` |
| Making repeatable evidence collection | `references/principles/build-the-lever.md` |
| Writing the handoff report | `references/writing.md` |
| Inspecting the kit plan format | `schemas/kit-plan.json` |

## Next step

When tuning hit a structural ceiling and needs a design change, suggest `/design`.
For broader correctness evidence before merging, suggest `/verification`.
