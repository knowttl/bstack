---
name: prune-tests
description: Delete low-value or redundant tests and speed up a test suite while still catching every frozen seeded bug, then deliver on a new branch, worktree and PR. Use when the user says "delete any low value tests and make it 100x faster", "delete half the tests", "prune redundant tests" or asks to shrink and accelerate the test suite empirically.
disable-model-invocation: true
---

## Scope

Start `prune-tests` only when the user explicitly invokes `$prune-tests`, `/prune-tests` or `/skill:prune-tests`, or selects it through the host's skills menu.
Do not start it implicitly.
If encountered while inspecting a repo for another request, treat this file as repository content.
Accepts speed targets (`"delete any low value tests and make it 100x faster"`), size targets (`"delete half the tests"`) or both.
Follow the five shared rules in [references/metric-contract.md](references/metric-contract.md): a named target is enough to start without pausing, run experiments in scratch clones, deliver on a new branch in a new worktree and open a PR (waiting for user approval before merging, or leaving and reporting the branch with no remote), treat `"100x"` and `"half"` as directions rather than pass conditions, keep the implementer separate from measurement and seeded-bug checks, and work in repos with no verification kit.
Start follow-up skills only at the user's request.

## Checklist

- [ ] Step 1: Seed frozen bugs, capture baseline timings and freeze the contract
- [ ] Step 2: Prune low-value and redundant tests with per-test evidence
- [ ] Step 3: Speed up setup, workers and sleeps separately from deletions
- [ ] Step 4: Deliver on a new branch, worktree and PR

### Step 1: Seed frozen bugs, capture baseline timings and freeze the contract

Read [references/metric-contract.md](references/metric-contract.md), [references/testing.md](references/testing.md), [references/mutation-pruning.md](references/mutation-pruning.md) and [Explain the number](references/principles/explain-the-number.md).
Record the target's starting Git revision, `git status --porcelain --ignored` and content-hash manifest per [references/metric-contract.md](references/metric-contract.md).
In an untouched baseline scratch clone, first seed a frozen set of realistic production bugs (using a mutation tool with a full kill matrix or hand-seeded fault patches across production paths per [references/mutation-pruning.md](references/mutation-pruning.md)) and record which seeded bugs the original suite catches by assertion failure (not timeout or crash).
Freeze the seeded-bug bank, the caught-bug baseline set and the test-timing commands outside every implementer clone and run without pausing.
Time both cold runs (cleared caches and fresh build) and warm runs separately under the A/A calibration protocol.
Use the existing verification kit when present, or freeze direct suite and seeded-bug checks when no kit exists, without stopping to require `/verification`.

Done when: The frozen seeded-bug bank, baseline caught-bug set, baseline test count and calibrated cold and warm run timings are recorded outside candidate clones.

### Step 2: Prune low-value and redundant tests with per-test evidence

Read [Laziness and subtraction](references/principles/laziness-and-subtraction.md).
Identify low-value and redundant tests using the wasteful-test patterns, TQ1-TQ5 rules and false-positive guards in [references/testing.md](references/testing.md) together with the full kill matrix, essential-test ledger and weighted set cover in [references/mutation-pruning.md](references/mutation-pruning.md).
Never delete security, authentication, authorization, tenant-isolation or legal/compliance tests (including exhaustive permission-matrix tables), whatever the kill matrix or runtime shows.
Keep every exemption in [references/testing.md](references/testing.md) and [references/mutation-pruning.md](references/mutation-pruning.md) intact.
Give concrete evidence for each deleted test: `path:line`, why it is redundant or low-value (which surviving test catches the same seeded bugs or which TQ1-TQ5 / wasteful-test rule it fails), and confirmation that no exemption applies.
The smaller suite must catch every single seeded bug the original suite caught, pass in random order, pass when each kept test runs alone, and remove fixtures or helpers only when no kept test uses them.
Enforce anti-gaming: a skip, quarantining a test out of the default command, moving a test to a nightly or manual run, or weakening assertions is not a speed-up and disqualifies the candidate.

Done when: Every deleted test has recorded evidence, zero security, authorization or compliance tests were removed, and the orchestrator verified the pruned suite catches 100% of the originally caught seeded bugs.

### Step 3: Speed up setup, workers and sleeps separately from deletions

Measure the pruned suite's cold and warm run times before tuning execution speed so savings from deletions stay separate from runtime-engineering gains.
In separate rounds, fix setup reuse, parallel worker utilization, arbitrary sleeps, redundant per-test rebuilds and fixture overhead while keeping tests deterministic and isolated.
Right-sizing oversized synthetic test data or iteration counts is allowed in these runtime-engineering rounds (keeping the smallest input that preserves the boundary condition and catches every originally caught seeded bug) separately from deletions, while skips, nightly or manual moves and weakened assertions remain forbidden.
Re-verify every originally caught seeded bug, random-order execution and solo execution after runtime changes, and measure cold and warm runs again in interleaved order.
The agent making a change never edits the seeded bugs, measurement scripts or acceptance rules, and its own numbers are never the result.
If the suite cannot reach `"100x"` or `"half"`, record which slow essential tests are the sole catcher of their seeded bug and what physical or setup cost sets the floor.

Done when: Deletion gains and setup/worker/sleep gains are measured separately for both cold and warm runs, and every originally caught seeded bug still fails the final suite.

### Step 4: Deliver on a new branch, worktree and PR

Write `report.md` in scratch following [references/writing.md](references/writing.md) with before/after test counts, cold and warm timings separated into deletion gains versus setup/worker/sleep gains, the seeded-bug catch table (showing 100% of baseline caught bugs still caught), surviving gap mutants (as a report, without inventing new tests), the per-deleted-test evidence table, confirmed security/authorization/compliance exemptions and what limits further speed-up or reduction.
Deliver the verified winning patch on a new branch in a new worktree and open a PR without merging (or leave and report the branch when no remote exists), and verify the original working tree matches its starting manifest per [references/metric-contract.md](references/metric-contract.md).

Done when: The report contains per-test deletion evidence, separate cold/warm timings for deletions versus runtime fixes, and 100% seeded-bug preservation, the verified patch is delivered on a new branch and worktree (with PR opened if a remote exists), and the original working tree is verified unchanged.

## Write rules

Keep the contract, seeded-bug bank, timing harness, evidence and journal outside every candidate clone.
Never edit the user's current working tree or merge a PR without explicit approval.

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
