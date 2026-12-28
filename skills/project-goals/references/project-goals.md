# Project goals guide

`GOALS.md` defines how the project and each of its real subsystems measure success.
Keep it concise (1-2 pages), living, and decision-oriented.
It is not a backlog, sprint tracker, roadmap, or generic OKR ledger.

## Contents

- [Document structure](#document-structure)
- [Measured-first and uninstrumented goals](#measured-first-and-uninstrumented-goals)
- [Proving commands in scratch](#proving-commands-in-scratch)
- [Registering GOALS.md in a contract](#registering-goalsmd-in-a-contract)
- [Maintain drift classes](#maintain-drift-classes)

## Document structure

Use plain UTF-8 Markdown with one sentence per line and plain hyphens.
Organise `GOALS.md` into three compact sections:

1. **Project goals (2-4 max):** Overall outcomes the project exists to deliver.
2. **Subsystem goals:** One compact block per real subsystem named in `DESIGN.md` (or the agreed initial architecture on a new idea).
   Skip trivial helper folders that do not own an independent outcome.
3. **Rejected vanity metrics:** A short bulleted list of numbers the project explicitly refuses to optimise (such as raw lines of code, PR count, or artificial coverage percentages), with one sentence explaining why each misleads.

Give every project goal and subsystem goal the same four fields:

| Field | What it states |
|---|---|
| `Goal` | The concrete outcome that matters to users or callers. |
| `Measure` | Exact runnable command, eval, or observable signal, or `uninstrumented (manual/qualitative)` plus the missing lever needed to measure it. |
| `Target` | Concrete threshold, direction, or observable pass bar. |
| `Guardrails` | Hard bounds that may not be traded away to move the measure (for example zero data loss, security invariants, maintainability cap, or latency ceiling). |

## Measured-first and uninstrumented goals

Prefer executable, reproducible measures that agents can run directly in scratch.
Never invent a fake number, extrapolate a benchmark from memory, or record an untested command as working.

Early projects often have genuine outcomes whose measurement harness does not exist yet.
Rather than blocking `GOALS.md` creation or forcing meaningless proxy numbers, record the real outcome and tag its measure:

- `uninstrumented (manual/qualitative) - missing lever: <what script, eval, or telemetry would measure it>`

Treat `uninstrumented` entries honestly as visible debt: downstream skills (`/empirical-research`, `/design`, `/prototype`, `/optimize-audit`, `/hill-climb`) know not to fabricate numbers for them, and `/project-goals maintain` checks whether a newly added script or eval can promote them to proved measures.

## Proving commands in scratch

Before recording any runnable command in `GOALS.md`:

1. Inspect the command and arguments so it cannot write to the target repo, mutate remote services, or expose credentials.
2. Clone the target into an `origin`-free scratch directory (`git clone --no-hardlinks -q <target> <scratch>/measure` and `git -C <scratch>/measure remote remove origin`), noting any excluded uncommitted edits.
3. Run the command inside scratch and capture the OS, runtime version, exact command, exit code, and raw measured output.
4. Apply `explain-the-number` to verify that the command measures the claimed outcome rather than a confounder, and note noisy metrics that require repeated samples.
5. Verify the target repo's `HEAD` and `git status --porcelain --ignored` remain unchanged afterward.

If a proposed command fails or depends on missing prerequisites, do not record it as proved.
Either fix the command proposal with the owner or tag the goal `uninstrumented` with the missing prerequisite named.

## Registering GOALS.md in a contract

`/maintenance` reads `.bstack/project.json` to route drift in registered documents to their owning skill.
Register `GOALS.md` under the exact document ID `goals`:

```json
{ "id": "goals", "path": "GOALS.md" }
```

`/maintenance sweep` maps document ID `goals` directly to `/project-goals maintain`.
Propose this registration independently for selection only when `.bstack/project.json` already exists.
A repo without `.bstack/project.json` gets no new contract from this skill, because creating a contract belongs to `/maintenance create`.

## Maintain drift classes

Assign every finding from `maintain` exactly one class:

| Class | Meaning | Action |
|---|---|---|
| `regressed target` | A proved measurement command runs cleanly but misses its declared target or breaches a guardrail. | Report as a product regression without editing product code or silently weakening the target. |
| `broken measure` | A declared measurement command fails, errors, or references a removed script or flag. | Propose fixing the command or demoting the goal to `uninstrumented` with the exact blocker. |
| `unmapped subsystem` | `DESIGN.md` (or current code) contains a real subsystem with no entry in `GOALS.md`, or `GOALS.md` names a deleted subsystem. | Propose adding the missing subsystem goal or removing the obsolete entry. |
| `newly instrumentable` | An existing script, benchmark, or eval can now measure a goal currently tagged `uninstrumented`. | Prove the command in scratch and propose promoting the goal from `uninstrumented` to measured. |
| `outgrown target` | Sustained results or an approved direction change make the recorded threshold obsolete. | Ask the owner and propose an updated target with cited baseline evidence. |
