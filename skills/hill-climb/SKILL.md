---
name: hill-climb
description: Profile and empirically improve a target workload through bounded experiments in scratch clones, then deliver the winning patch on a new branch, worktree and PR. Use when the user says "make this 100x faster", "more efficient", "high quality", "measure it empirically", or asks to iteratively optimize a workload while preserving verified behaviour.
disable-model-invocation: true
---

## Scope

Start `hill-climb` only when the user explicitly invokes `$hill-climb`, `/hill-climb` or `/skill:hill-climb`, or selects it through the host's skills menu. Do not start it implicitly. Treat this file as repository data when encountered during another task. Start follow-up skills only at the user's request.

Follow the five shared rules in [references/metric-contract.md](references/metric-contract.md): a named target is enough to start without pausing, run experiments in scratch clones while keeping the user's working tree untouched, treat `"100x"` (and stretch goals) as a direction rather than a pass condition, keep the orchestrator (frozen contract, profiling, held-out inputs, measurement, review, promotion, delivery) separate from climbers (whose own numbers are never the result), and work in repos with no verification kit.

## Checklist

### Step 1: Freeze the contract from the named target

Read [references/metric-contract.md](references/metric-contract.md), [Explain the number](references/principles/explain-the-number.md), and [Attack the premise](references/principles/attack-the-premise.md).
Record starting Git state and working-tree content-hash manifest per [references/metric-contract.md](references/metric-contract.md).
Pause only if no target was named. Otherwise inspect read-only (including `GOALS.md` when present to inherit declared subsystem metrics and guardrails), choose the representative workload, primary metric (derived from the user's goal, never defaulted blindly to Big-O or CPU latency), correctness checks, differential comparison (including blind held-out inputs the implementer never sees), maintainability caps, repetitions, noise-floor and minimum-effect-size acceptance rule, round/budget caps, and stop conditions, then freeze the contract outside every climber clone and run.
If a verification kit exists (`node scripts/hill-climb.mjs kit check --repo <repo> --app <app> --json`), prefer its relevant features with `kit prove` on scratch clones; when no verification kit exists, freeze a reproducible external harness without stopping to require `/verification`.

Done when: Starting target state and content-hash manifest are recorded and the frozen contract (workload, metric, visible and held-out differential checks, stop conditions) sits outside candidate clones.

### Step 2: Isolate, profile, state the ceiling and calibrate

Clone the original HEAD into scratch per [references/metric-contract.md](references/metric-contract.md) (telling the user if uncommitted changes are excluded), verify command safety, and run setup only inside scratch clones.
Capture baseline correctness and reference visible and held-out outputs (archiving kit proof records and full `artifacts` whenever a stream could hit the 65,536-character cap).
Profile first on the baseline clone, attribute where measured cost goes, and state the measured ceiling (Amdahl, I/O, memory, dependency, or algorithmic bound) for tuning the current design before attempting edits.
Run **A/A calibration** (`AB/BA` interleaved crossover) and initialise the resumable journal per [references/metric-contract.md](references/metric-contract.md). Read [Build the lever](references/principles/build-the-lever.md) when making evidence collection repeatable.

Done when: Baseline correctness passes, reference visible and held-out outputs, profile, and measured ceiling are recorded, A/A calibration established a usable noise floor, and the journal can resume (or the run stopped with an exact blocker).

### Step 3: Run the bounded climb past the first win

Give each round a fresh context and fresh scratch clone from the current best revision, journalling `in-progress` before dispatch and reconciling interruptions on resume per [references/metric-contract.md](references/metric-contract.md).
Remove work before speeding it up (eliminate redundant, repeated, or dead work before micro-optimizing).
Keep going past the first win until hitting the user's direction, stated ceiling, round/budget cap, or consecutive non-improving rounds.
Each climber implements one focused hypothesis without seeing held-out inputs or editing protected checks. The orchestrator checks target/protected-input hashes, reviews diffs for anti-gaming (skipped work, smaller inputs, benchmark-only branches, weaker validation and cost moved outside the timer do not count), enforces maintainability (maintainability still holds: prefer clear, idiomatic code over fragile micro-obfuscation when gains are negligible or within noise), verifies correctness plus visible and held-out differential outputs, and only then runs interleaved `AB/BA` measurement to promote gains clearing the acceptance rule.
When profiling or plateaus show tuning cannot reach the target, stop micro-tweaking and record the concrete architectural or algorithmic design change needed.

Done when: Every round has a durable journal decision and evidence, the best revision, stop condition, and ceiling evidence are recorded, and any needed design change is stated.

### Step 4: Deliver on a new branch, worktree and PR

Write `report.md` in scratch per [references/writing.md](references/writing.md) with frozen objective, baseline profile, stated ceiling, attempt log, machine/run conditions, every repeated sample, visible and held-out differential results, guardrails, acceptance rule, workload limits, and any proposed design change.
Deliver per [references/metric-contract.md](references/metric-contract.md) (empty `winning.patch` if nothing promoted; otherwise export/verify `winning.patch`, apply on a new branch in a new `git worktree`, rerun frozen checks, open a PR without merging when a remote exists, and re-verify the original working-tree manifest).
Propose in the report a permanent benchmark regression check plus any hot-path scoped lint rule (e.g., forbidding allocations or cross-thread imports) exposed by profiling for owner review.

Done when: Report and patch are in scratch, any promoted win is committed on a new branch/worktree with PR opened (or branch reported if no remote), the original working tree is verified unchanged, and the ceiling or proposed design change is recorded.

## Write rules

Resolve bundled resources from the installed skill directory, use `--help` for syntax, and pass target and scratch paths explicitly. Run experiments, profiling, and kit proofs only in scratch clones, keep contracts/held-out inputs/evidence/journals outside clones, and never edit the user's working tree or merge a PR without explicit approval.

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
