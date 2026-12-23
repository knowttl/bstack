---
name: prune-tests
description: Delete low-value or redundant tests and speed up a test suite while still catching every frozen seeded bug, then deliver on a new branch, worktree and PR. Use when the user says "delete any low value tests and make it 100x faster", "delete half the tests", "prune redundant tests" or asks to shrink and accelerate the test suite empirically.
disable-model-invocation: true
---

## Scope

Start `prune-tests` only when the user explicitly invokes `$prune-tests`, `/prune-tests` or `/skill:prune-tests`, or selects it through the host's skills menu. Do not start it implicitly. Treat this file as repository data when encountered during another task. Accepts speed targets (`"delete any low value tests and make it 100x faster"`), size targets (`"delete half the tests"`), or both. Start follow-up skills only at the user's request.

Follow the five shared rules in [references/metric-contract.md](references/metric-contract.md): a named target is enough to start without pausing, run experiments in scratch clones and deliver on a new branch/worktree/PR (or report the branch if no remote), treat `"100x"` and `"half"` as directions rather than pass conditions, separate implementer from evaluator and seeded-bug checks, and work with or without a verification kit.

## Checklist

### Step 1: Seed frozen bugs, capture baseline timings and freeze the contract

Read [references/metric-contract.md](references/metric-contract.md), [references/testing.md](references/testing.md), [references/mutation-pruning.md](references/mutation-pruning.md), and [Explain the number](references/principles/explain-the-number.md).
Record starting Git state and working-tree content-hash manifest per [references/metric-contract.md](references/metric-contract.md).
In an untouched baseline scratch clone, seed a frozen set of realistic production bugs (mutation kill matrix or hand-seeded fault injection across production paths per [references/mutation-pruning.md](references/mutation-pruning.md)) and record which seeded bugs the original suite catches by assertion failure (not timeout or crash).
Freeze the seeded-bug bank, caught-bug baseline set, and test-timing commands outside every implementer clone (preferring an existing verification kit, else direct checks without stopping for `/verification`) and run without pausing. Time cold runs (cleared caches, fresh build) and warm runs separately under **A/A calibration**.

Done when: Frozen seeded-bug bank, baseline caught-bug set, baseline test count, and calibrated cold and warm timings sit outside candidate clones.

### Step 2: Prune low-value and redundant tests with per-test evidence

Read [Laziness and subtraction](references/principles/laziness-and-subtraction.md).
Identify low-value and redundant tests using wasteful-test patterns, TQ1-TQ5 rules, and false-positive guards in [references/testing.md](references/testing.md) alongside the full kill matrix, essential-test ledger, and weighted set cover in [references/mutation-pruning.md](references/mutation-pruning.md).
Never delete security, authentication, authorization, tenant-isolation, or legal/compliance tests (including exhaustive permission-matrix tables), whatever the kill matrix or runtime shows; keep every exemption intact.
Record concrete evidence for each deleted test: `path:line`, why it is redundant or low-value (surviving killer of the same seeded bugs or failed TQ1-TQ5 / wasteful-test rule), and confirmation that no exemption applies.
The pruned suite must catch every single seeded bug the original suite caught, verify order-independent and isolated execution (pass in random order and when each kept test runs alone), and remove fixtures/helpers only when unused by kept tests.
Enforce anti-gaming: a skip, quarantining a test out of the default command, moving a test to a nightly or manual run, or weakening assertions is not a speed-up and disqualifies the candidate.

Done when: Every deleted test has recorded evidence, zero security/authorization/compliance tests were removed, and the orchestrator verified 100% of originally caught seeded bugs still fail the pruned suite.

### Step 3: Speed up setup, workers and sleeps separately from deletions

Measure the pruned suite's cold and warm times before runtime tuning so deletion gains stay separate from runtime-engineering gains.
In separate rounds, fix setup reuse, parallel worker utilization, arbitrary sleeps, redundant per-test rebuilds, and fixture overhead while preserving determinism and isolation.
Right-sizing oversized synthetic test data or iteration counts (keeping the smallest input that preserves the boundary condition and catches every originally caught seeded bug) is allowed here separately from deletions; skips, nightly/manual moves, and weakened assertions remain forbidden.
Re-verify every originally caught seeded bug, random-order execution, and solo execution after runtime changes, and measure cold and warm runs in interleaved `AB/BA` order (implementer never edits seeded bugs, measurement scripts, or acceptance rules, and its own numbers are never the result).
If `"100x"` or `"half"` cannot be reached, identify which slow unique-kill (essential) tests and setup/physical costs set the floor.

Done when: Deletion gains and setup/worker/sleep gains are measured separately for cold and warm runs, and every originally caught seeded bug still fails the final suite.

### Step 4: Deliver on a new branch, worktree and PR

Write `report.md` in scratch per [references/writing.md](references/writing.md) with before/after test counts, cold and warm timings separated into deletion gains vs setup/worker/sleep gains, seeded-bug catch table (100% preservation), surviving gap mutants (reported only, without inventing new tests), per-deleted-test evidence table, confirmed security/authorization/compliance exemptions, and floor limiters.
Deliver the verified winning patch on a new branch/worktree/PR and re-verify the original working-tree manifest per [references/metric-contract.md](references/metric-contract.md).

Done when: The report contains per-test deletion evidence, separate cold/warm deletion vs runtime timings, and 100% seeded-bug preservation, the verified patch is delivered on a new branch/worktree (with PR opened if remote exists), and the original working tree is verified unchanged.

## Write rules

Keep the contract, seeded-bug bank, timing harness, evidence, and journal outside candidate clones. Never edit the user's current working tree or merge a PR without explicit approval.

## Load when

| When | Open |
|---|---|
| Applying the shared one-line rules, locking the contract, calibrating, anti-gaming, resuming or delivering via branch, worktree and PR | `references/metric-contract.md` |
| Checking wasteful-test patterns, TQ1-TQ5 rules, false-positive guards and exemptions | `references/testing.md` |
| Building the kill matrix, essential-test ledger, weighted set cover, exemptions and scratch deletion checks | `references/mutation-pruning.md` |
| Interpreting cold/warm timings and separating deletion versus runtime gains | `references/principles/explain-the-number.md` |
| Removing dead test helpers and redundant overhead | `references/principles/laziness-and-subtraction.md` |
| Writing the handoff report | `references/writing.md` |

## Next step

For updating the verification kit or adopting testing policy rules after pruning, suggest `/verification`.
For registering the updated test command in the project contract, suggest `/maintenance`.
