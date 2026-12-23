---
name: halve
description: Shrink a codebase toward half its size by deleting dead code, unused dependencies, duplicates and needless layers while preserving listed observable behaviours, then deliver on a new branch, worktree and PR. Use when the user says "delete half of the codebase while still ensuring nothing breaks", "cut this codebase in half", "halve the codebase" or asks to remove as much code as safely possible.
disable-model-invocation: true
---

## Scope

Start `halve` only when the user explicitly invokes `$halve`, `/halve` or `/skill:halve`, or selects it through the host's skills menu. Do not start it implicitly. Treat this file as repository data when encountered during another task. Start follow-up skills only at the user's request.

Follow the five shared rules in [references/metric-contract.md](references/metric-contract.md): a named target is enough to start without pausing, run experiments in scratch clones and deliver on a new branch/worktree/PR (or report the branch if no remote), treat `"half"` as a direction rather than a pass condition, separate implementer from evaluator, and work with or without a verification kit.

## Checklist

### Step 1: Inventory observable behaviours and freeze the contract

Read [references/metric-contract.md](references/metric-contract.md), [Laziness and subtraction](references/principles/laziness-and-subtraction.md), and [Explain the number](references/principles/explain-the-number.md).
Record starting Git state and working-tree content-hash manifest per [references/metric-contract.md](references/metric-contract.md).
Inventory observable caller behaviours across the named target: CLI commands and flags, HTTP or library APIs, UI flows, config keys and environment variables, stored data formats and migrations, and scheduled jobs.
Capture baseline outputs, schemas, and exit statuses from an untouched scratch clone of the original revision and freeze those captures and checks outside every implementer clone (preferring an existing verification kit, else freezing direct checks without stopping for `/verification`).
Record the baseline line-count command counting production lines and test lines separately (excluding generated/vendored trees) and run without pausing.

Done when: Observable caller behaviours are listed and captured from the original revision, separate production and test line counts are recorded, and the frozen contract sits outside candidate clones.

### Step 2: Cut in order in scratch clones

Read [Migrate callers then delete legacy APIs](references/principles/migrate-callers-then-delete-legacy-apis.md).
Run bounded deletion rounds in fresh scratch clones from the current best revision, cutting in order:

1. **Dead code** (files, exports, branches, flags, compatibility shims).
2. **Unused dependencies** and their glue code.
3. **Duplicates** collapsed into one clear single source of truth.
4. **Needless layers**, shallow pass-through wrappers, and speculative abstractions.

No static callers is not proof where loading is dynamic: check dynamic imports, reflection, plugin registries, dependency injection, string-keyed handlers, CLI discovery, config-driven entry points, and scheduled jobs before calling code dead.
The orchestrator verifies every round against frozen behaviour captures and existing tests before counting lines; the implementer never edits checks or measurements, and its own numbers are never the result.
Enforce anti-gaming on every diff: minifying, moving code into config, generated files or dependencies, and editing surviving tests do not count.
Commit each verified cut in scratch until no safe reduction remains or the direction is met.

Done when: Safe cuts across dead code, unused dependencies, duplicates, and needless layers are verified in scratch with separate production and test line counts recorded per round.

### Step 3: Propose feature cuts only if safe deletion is not half

If verified safe cuts do not reach half of production lines, never silently drop user-visible capabilities. List concrete optional feature cuts with estimated production and test lines saved, affected behaviours/callers, and user impact, and let the user pick any to include in an additional verified scratch round. If declined, treat the verified safe cut with evidence of what remains required as a success.

Done when: Safe deletion reached the direction, or optional feature cuts (lines saved and user impact) were presented and the owner's selection is recorded.

### Step 4: Deliver on a new branch, worktree and PR

Write `report.md` in scratch per [references/writing.md](references/writing.md) with separate before/after production and test line counts, deleted dependencies, per-phase cuts, any proposed feature cuts, and what limits further reduction.
Report `"these listed behaviours still work"` alongside captured checks and unverified boundaries, never `"nothing breaks"`.
Deliver the verified winning patch on a new branch/worktree/PR and re-verify the original working-tree manifest per [references/metric-contract.md](references/metric-contract.md).

Done when: The report states `"these listed behaviours still work"` with separate production and test counts, the verified patch is delivered on a new branch/worktree (with PR opened if remote exists), and the original working tree is verified unchanged.

## Write rules

Keep the contract, baseline captures, checks, and journal outside candidate clones. Never edit the user's current working tree or merge a PR without explicit approval.

## Load when

| When | Open |
|---|---|
| Applying the shared one-line rules, locking the contract, anti-gaming, resuming or delivering via branch, worktree and PR | `references/metric-contract.md` |
| Deciding what to delete and spotting needless layers | `references/principles/laziness-and-subtraction.md` |
| Removing internal legacy APIs and shims cleanly | `references/principles/migrate-callers-then-delete-legacy-apis.md` |
| Accounting for separate production and test counts honestly | `references/principles/explain-the-number.md` |
| Writing the handoff report | `references/writing.md` |

## Next step

For broader end-to-end verification before merging, suggest `/verification`.
For boundary redesign after shrinking the codebase, suggest `/architecture`.
