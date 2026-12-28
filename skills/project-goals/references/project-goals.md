# Project goals guide

`GOALS.md` defines how the project and its real subsystems measure success (1-2 pages, living, decision-oriented; never a backlog, roadmap, or OKR ledger).

## Document structure

Use plain UTF-8 Markdown with one sentence per line and plain hyphens across three sections:

1. **Project goals (2-4 max):** Overall outcomes the project exists to deliver.
2. **Subsystem goals:** One compact block per real subsystem in `DESIGN.md` (skip trivial helper folders).
3. **Rejected vanity metrics:** Bulleted list of metrics explicitly refused (e.g., raw LOC, PR count, artificial coverage %), with one sentence on why each misleads.

Every project and subsystem goal records four fields:
- `Goal`: concrete outcome that matters to users or callers.
- `Measure`: exact runnable command, eval, or observable signal, or `uninstrumented (manual/qualitative) - missing lever: <what would measure it>`.
- `Target`: concrete threshold, direction, or pass bar.
- `Guardrails`: hard bounds that may not be traded away (e.g., zero data loss, security invariants, maintainability cap, latency ceiling).

## Measured-first and scratch proving

Prefer executable, reproducible measures, never inventing numbers or recording untested commands.
For genuine goals lacking a harness yet, tag them `uninstrumented` with the missing lever so downstream skills never fabricate numbers and `maintain` can promote them later.

Before recording any runnable command:
1. Inspect command and arguments so it cannot write to the target repo, mutate remote services, or expose credentials.
2. Clone committed `HEAD` into an `origin`-free scratch directory (`git clone --no-hardlinks -q <target> <scratch>/measure` with `origin` removed, noting excluded uncommitted edits).
3. Run inside scratch, capturing OS, runtime version, exact command, exit code, and raw output, applying `explain-the-number` to rule out confounders and note noisy metrics needing repeated samples.
4. Re-verify target `HEAD` and `git status --porcelain --ignored` stayed unchanged. If the command fails or lacks prerequisites, fix the proposal or tag `uninstrumented`.

## Contract registration

When `.bstack/project.json` already exists, propose registering `{ "id": "goals", "path": "GOALS.md" }` independently for selection so `/maintenance sweep` routes drift to `/project-goals maintain`. Never create a new `.bstack/project.json` from this skill (`/maintenance create` owns that).

## Maintain drift classes

| Class | Meaning | Action |
|---|---|---|
| `regressed target` | Proved command runs cleanly but misses target or guardrail. | Report as a product regression without editing code or loosening the target. |
| `broken measure` | Declared command fails or references a removed script/flag. | Propose fixing the command or demoting to `uninstrumented` with blocker. |
| `unmapped subsystem` | Real subsystem in `DESIGN.md`/code lacks a goal, or `GOALS.md` names a deleted one. | Propose adding the missing entry or removing the obsolete one. |
| `newly instrumentable` | Existing script or eval can now measure an `uninstrumented` goal. | Prove in scratch and propose promoting to measured. |
| `outgrown target` | Sustained results or approved direction change make the threshold obsolete. | Ask owner and propose updated target with baseline evidence. |
