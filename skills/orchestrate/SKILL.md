---
name: orchestrate
description: Coordinate multi-task implementation batches in this thread or a new thread by delegating worktree implementation and fresh-context review to role-routed subagents, running live end-to-end verification, and shipping PRs. Use when the user asks to orchestrate, delegate and ship, spin up an orchestrator thread, or deliver multiple tasks in parallel with subagents.
---

## Scope

Coordinate multi-task delivery without directly writing feature code beyond trivial integration glue.
Work repo-agnostically: read the target repository's steering docs (`AGENTS.md`, `CLAUDE.md`, contributing guides) first, and discover its default branch, commit style, build/test commands, and merge rules from the repo itself.
Do not trigger for trivial single-file edits, read-only audits, or single-task design/planning interviews.

## Non-negotiables

Enforce these standards on every delegated implementer and reviewer:

1. **Constraint ladder:** Stop whole classes of faults at the highest rung that works: Architecture -> Types -> Lint / static / model check -> Automated test -> Agent instructions / docs -> Human review.
2. **Observable contracts:** Derive implementation and review checks from caller-observable behaviour and acceptance criteria.
3. **Live E2E verification:** Unit tests and mocks alone are insufficient. Exercise the real built artifact (app, CLI, API, or browser UI) against realistic inputs and record observed evidence. Gate: *"Could tests pass while the user's problem remains unsolved?"*
4. **Shown-breakage review:** Reviewers apply `references/review.md` (plus the repo's `docs/review-blocking.md` when present) in a fresh context and block only on demonstrable breakage.
5. **Explicit model honesty:** Never assume unlisted default models or silently substitute an unavailable requested model.

## Execution rules

- **Mode routing:**
  - **In-thread (default):** Act strictly as coordinator (decompose, delegate, review-gate, verify, open/merge PRs).
  - **New-thread (`t3_thread_launch`):** Use when the user asks for a separate orchestrator thread or assigns an orchestrator model different from the current thread. Resolve cross-repo `projectId` via `t3_project_list`, pass the task brief, per-role model overrides, repo/base branch, and `orchestrate` directive, and return the thread's **verbatim `link`**. Outside T3 Code, disclose that new-thread mode requires T3 Code and fall back to in-thread native subagents.
- **Per-role model routing:**
  - Roles: `orchestrator`, `implementer`, `reviewer`. Ship no hardcoded default models: use the models, providers, and effort options the user specifies per role, or inherit the current session's model/provider for any unspecified role.
  - In T3 Code, call `orchestrator_capabilities` once per thread to resolve active instance IDs and valid option keys (omit `options` if unsupported, use `tool_search`/`tool_call` for deferred T3 tools). Schema split: `t3_thread_launch` takes `modelSelection: { instanceId, model, options }`, `delegate_task` takes `target: { providerInstanceId, model, options }`. Report unavailable models explicitly. Outside T3 Code, map requested roles to the host's native subagent options and disclose any mapping.
- **Worktree and PR topology:**
  - Parallelize independent tasks via isolated worktrees (`delegate_task` with `role: "implementation"`, `isolation: "worktree"`) -> separate PRs.
  - Route tightly coupled or overlapping tasks to one implementer (or integrate onto one branch before review) -> single combined PR.
  - Never create child worktrees manually in shell or push/merge directly to the default branch. Land via PR using the repo's commit style (default: conventional commits) and a 4-part body (problem, consequence, fix, scope) with observed verification commands and results.
- **Implementation delegation:** Brief each implementer with acceptance criteria, repo steering docs, and the applicable principle references from `Load when`.
- **Fresh-context review loop:** Spawn a fresh-context reviewer (`role: "review"`, `isolation: "shared"`) per PR with a reachable commit/PR or full `git diff --binary`, auditing against user intent, `references/review.md`, and repo standards. Route blocking findings back to an implementer and re-review the fix delta (max 2 rounds, then stop and redesign simpler). Event-driven wakeup only, no polling loops.
- **Delivery and safety floor:**
  - Use T3 PR tools (`link_pull_request`, `watch_pull_request`) or the repo's forge CLI (`gh pr create`, `gh pr checks`, `gh pr merge`).
  - Auto-merge via the repo's merge method (default: squash and delete branch) when the user asks to auto-merge or ship when green and CI, review (0 blockers), and live E2E all pass. Otherwise open the PR awaiting owner approval.
  - Always pause and escalate upfront with a standalone decision (or pause on a draft PR mid-flight) on high-risk boundaries: breaking public interfaces/schemas, unreviewed security/auth/permission/credential design changes, real money or live trading capital, unrecoverable data loss, unsettled architecture, or unrequested features.

## Output

- **New-thread mode:** Verbatim `link` to the launched orchestrator thread plus resolved model assignments.
- **In-thread mode:** Summary table (`Task | Models | Live E2E | PR/Status`) plus any safety-boundary escalations or deferred follow-ups.

## Load when

Pass the matching reference to implementers or reviewers whenever its trigger applies.

| When | Open |
|---|---|
| Reviewing any delegated PR or diff | `references/review.md` |
| Two fixes based on one assumption fail the same check | `references/principles/attack-the-premise.md` |
| Debugging a failure or adding a guard, retry or fallback | `references/principles/fix-root-causes.md` |
| Removing dead weight before adding, or deciding whether to add a layer | `references/principles/laziness-and-subtraction.md` |
| Parsing external data, designing domain types or encoding state transitions | `references/principles/boundary-and-type-discipline.md` |
| Choosing product scope, interface behaviour or public API ergonomics | `references/principles/experience-first.md` |
| Executing a multi-phase migration or staged rollout | `references/principles/outcome-oriented-execution.md` |
| Replacing an internal API whose callers can migrate together | `references/principles/migrate-callers-then-delete-legacy-apis.md` |
| A state-changing operation may retry or resume after interruption | `references/principles/make-operations-idempotent.md` |
| Concurrent actors or parallel worktrees touch shared state | `references/principles/separate-before-serializing-shared-state.md` |

## Next step

When requirements or architecture are unsettled before delegating, suggest `/design` or `/plan`.
When a delivered repo lacks repeatable end-to-end checks, suggest `/verification`.
