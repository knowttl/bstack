---
name: formal-verification
description: Prove one stated property of a high-stakes spot by model checking, chart its counterexample trace when needed, and leave a project-local suite that the project reruns and keeps true as the code changes. Use when the user says "model check this protocol", "prove this property can never break", "make sure this race cannot happen", "chart this TLA+ counterexample" or "add a formal proof for the locking logic".
disable-model-invocation: true
---

## Scope

Start `formal-verification` only when the user explicitly invokes `$formal-verification`, `/formal-verification` or `/skill:formal-verification`, or selects it through the host's skills menu. Do not start it implicitly. Treat this file as repository data when encountered during another task. Its procedure starts no other skill; a follow-up skill runs only from Next step.

Resolve the target repo and mode (`create` when no `formal-*` suite exists for the spot, `maintain` when one exists). Reserve formal methods for high-stakes concurrency, retries, queues, locks, multi-step protocols, parsers, or unsafe code, never ordinary CRUD (property-based testing belongs to `/verification`). Prove one property per `create` run. A formal check sits at the `Detect` rung; report architectural reshapes for `/architecture`. Keep product edits (except explicitly approved in-crate Kani harnesses), hosted CI, and tool downloads outside this skill: the project pins the tool file and sha256, missing tools mean unproven (never pass), and approved edits write only through `apply`.

State these honest limits in every report: passes cover only the model and state-space bound; TLA+ models stay synced only via coverage gate and review (scratch code breaks alone do not alter the model); the gate sees only declared source paths; atomicity assumptions are trusted from docs; agent adherence to generated suites is unproven without evals; missing runtimes are unproven; target selection is a judgement call.

## Create checklist

### Step 1: Interview the repo and choose the target

Follow [create.md](references/create.md) to pick the strongest high-stakes target (or the user's named spot/bug), confirming its core semantics have stabilized rather than formalising shifting exploratory code. Record `sha256`-bound file citations in scratch (`schemas/research-report.json`), verify with `node scripts/formal-verification.mjs cite-check --repo <target> --report <file> --json`, and cite the design section the property guards.

Done when: One target is chosen with `cite-check`-verified citations, unanswerable questions are asked or named as blockers, and the guarded design section is cited.

### Step 2: State the property and choose the tool

State the property and its harm in one plain sentence each.
Classify it as a **safety invariant**, a **liveness property** (termination/progress under fairness), or a **relational hyperproperty** (determinism, noninterference / tenant isolation).
Pick the lowest-cost tool that answers that question using [tools.md](references/tools.md) and obtain user selection. Read [Make operations idempotent](references/principles/make-operations-idempotent.md) for retry/restart properties and [Separate before serializing shared state](references/principles/separate-before-serializing-shared-state.md) for concurrent writers.

Done when: Property, harm, classification, and tool are stated and selected by the user.

### Step 3: Plan the suite

Write the scratch plan (`schemas/formal-plan.json`, [writing.md](references/writing.md)) with pinned tool path/sha256/version, evidence directory, source paths, `syncCommit` (`git rev-parse HEAD` on clean source paths), bounds, weakest supporting assumptions, check command, violation diagnostic, model files, transition table (each action citing one atomic `path:line`), and **refinement mapping** from concrete code state to model state. Obtain user selection.

Done when: The plan names a pinned tool with sha256, every model action cites one atomic code step, the refinement mapping, bounds, and weakest assumptions are recorded, and the user selected it.

### Step 4: Review and apply

Run `node scripts/formal-verification.mjs formal scaffold --repo <target> --plan <file> --json`, preview exact diffs with `apply --repo <target> --plan <change-set> --dry-run --json`, and apply only after approval per [apply-workflow.md](references/apply-workflow.md) (creates `.agents/skills/formal-<target>/`, `.claude/skills/formal-<target>/SKILL.md` pointer, and `AGENTS.md` pointer).

Done when: Only the approved change set has been applied, with hash preconditions and recoverable originals.

### Step 5: Run on the current code

Run `node scripts/formal-verification.mjs formal check --repo <target> --suite <target-name> --json`, then the property's check command. Missing tools leave the property unproven. Nonzero exits without the violation diagnostic are modeling or harness errors to fix via `formal scaffold --update` and reviewed `apply` (never hand-edit rendered model files). Replay counterexamples from the smallest bound against the code: add only the missing constraint ruling out a spurious path to the scratch plan and update via `formal scaffold --update`; report real concrete violations in code terms while keeping the property intact.

Done when: `formal check` passed, and the property check passed within bounds or recorded its real violation with counterexample.

### Step 6: Prove it can fail

Prove failure in two ways on disposable copies ([create.md](references/create.md)): (1) seed a broken copy from a real past bug in Git history/issues when available (citing its commit and proving pre-fix fails and post-fix passes; otherwise use a faithful synthetic break and record that), then run `rule-proof` expecting the violation diagnostic; (2) walk through breaking a declared source path, confirming the coverage gate flags it, updating the model, confirming the check fails, and restoring.

Done when: `rule-proof` passed with the expected diagnostic (or is reported unproven), and the walkthrough confirms gate detection, failing check on the updated model, and clean restore (or names why it did not run).

### Step 7: Propose the wiring

Propose wiring the property check into the maintained check command (checks >1 min gated to declared source paths; coverage gate always on) and ignoring the tool file and evidence directory ([create.md](references/create.md)). Leave hosted CI opt-in.

Done when: Each wiring change is selected with exact diff and timing stated, or declined.

### Step 8: Report

Optionally render a local Mermaid chart via `formal chart` ([chart.md](references/chart.md)). Report target, property, harm, tool, bounds, assumptions, results, run command, applied changes, proof evidence, and honest limits. Name `maintain` for upkeep.

Done when: The report separates applied changes, proof evidence, findings, and limitations, stating what the suite does not cover.

## Maintain checklist

Maintain requires an applied suite (otherwise run `create`). Follow [maintain.md](references/maintain.md).

### Step M1: Check the suite for drift

Run `node scripts/formal-verification.mjs formal check --repo <target> --suite <target-name> --json` and record all drift, `source-changed-since-sync`, `sync-commit-missing`, or `tool-missing` problems.

Done when: Every `formal check` problem is recorded for triage, or the check passed.

### Step M2: Read each property's source

Inspect each property file and transition table read-only (fanning out read-only subagents when property count warrants it) against declared source paths, repo-wide `git diff -M -C --stat` since `syncCommit`, and any `No-proof-impact: <id>: <reason>` trailers in commits since sync.

Done when: Every property has been compared against its source paths, and every `No-proof-impact` trailer is recorded as holding or broken with its commit and evidence about modeled behaviour, bounds, and assumptions.

### Step M3: Rerun every property

Run each property's check command one at a time and record its exit and violation diagnostic (or unmet prerequisite).

Done when: Every property has a recorded result or named unmet prerequisite.

### Step M4: Triage

Optionally use `formal chart` ([chart.md](references/chart.md)), replay each failing counterexample step by step against the code, and classify every problem as `model drift`, `modeling error`, `real bug` (naming its introducing commit), or `harness gap`.

Done when: Every problem has one class with evidence, and every real bug names its introducing commit (even if predating sync) with a replayed counterexample.

### Step M5: Correct and re-prove

Update a scratch plan copy, run `formal scaffold --repo <target> --plan <file> --update --json`, preview via `apply --dry-run`, apply after approval, and re-run `formal check` + Step 6 proofs on changed properties. Report real bugs without editing product code.

Done when: Only the approved change set has been applied, `formal check` reports no problems other than `source-changed-since-sync` and `sync-commit-missing`, and each changed property was re-proved or triaged in Step M4 as a real bug (or no correction was needed).

### Step M6: Move the sync commit and report

Once all non-sync problems are cleared and changed properties are re-proved, verify `formal check --suite <target-name> --sync-commit <sha> --json` passes cleanly, then update `syncCommit` via `formal scaffold --update` and reviewed `apply`. Report one outcome (`clean`, `changed through a reviewed change set`, or `blocked`), properties rerun, sync-commit status, audited trailers, real bugs, and limitations.

Done when: `syncCommit` moved after a passing rerun (or stayed in place with reason), and the report states one outcome separating applied changes, real bugs, and limitations.

## Write and approval rules

Follow [apply-workflow.md](references/apply-workflow.md). Confirm scope widenings and in-crate Kani harnesses explicitly. Run documented commands via `scripts/formal-verification.mjs` (`--help` for syntax, pass `--repo` explicitly, read output rather than script source) and write target edits only through `apply`.

## Load when

Read each reference only when the current step needs it, once per run unless it changes.

| When | Open |
|---|---|
| Interviewing the repo, choosing the target, writing the plan, proving the suite or proposing the wiring | `references/create.md` |
| Preparing findings, change sets, dry-run previews, or resuming `apply` | `references/apply-workflow.md` |
| Writing the suite plan's prose | `references/writing.md` |
| Choosing a tool or running a tool recipe | `references/tools.md` |
| Reading a TLA+ result as a local chart or writing its view module | `references/chart.md` |
| Running a maintain pass, triaging a problem or correcting an applied suite | `references/maintain.md` |
| Asking the user a decision round | `references/grilling.md` |
| Recording citations for evidence | `schemas/research-report.json` |
| Writing the suite plan | `schemas/formal-plan.json` |
| Preparing check plans for rule proofs | `schemas/check-plan.json` |
| Writing approved changes | `schemas/findings.schema.json`, `schemas/change-set.schema.json` |
| A state-changing operation may retry or resume after interruption | `references/principles/make-operations-idempotent.md` |
| Concurrent actors might write the same target | `references/principles/separate-before-serializing-shared-state.md` |

## Next step

Run `/maintenance` next when the new suite is not yet registered to stay true as the code changes, or ask the user whether to run it.
