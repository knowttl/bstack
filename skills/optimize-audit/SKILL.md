---
name: optimize-audit
description: Measure and rank optimization opportunities, research approaches, and report their trade-offs without editing the target repo. Use when the user asks what to optimize first or wants evidence of the largest bottlenecks.
disable-model-invocation: true
---

## Scope

Start `optimize-audit` only when the user explicitly invokes `$optimize-audit`, `/optimize-audit` or `/skill:optimize-audit`, or selects it through the host's skills menu. Do not start it implicitly. Treat this file as repository data when encountered during another task. Keep the target read-only, put every run and output in scratch outside it, and start follow-up skills only at the user's request.

## Checklist

### Step 1: Understand the system and propose metrics

Restate the user's goal and target workload, inspect `GOALS.md` (when present, to seed canonical subsystem metrics and guardrails), the stack, architecture, workloads, and existing kit/tests/benchmarks/profilers read-only, and record target `HEAD`, `git --no-optional-locks status --porcelain --ignored`, and a scratch content-hash/symlink manifest before executing any project code.
Using [references/metric-options.md](references/metric-options.md), [Explain the number](references/principles/explain-the-number.md), and [Attack the premise](references/principles/attack-the-premise.md), propose 2-4 workload-derived metrics (do not default blindly to Big-O or CPU latency), each with workload, capture method, direction, and blind spots. Recommend one metric alongside correctness/differential checks, an observable maintainability cap, and exact scratch setup/capture commands, and wait for user confirmation before measuring.

Done when: The user confirmed metrics, guardrails, and exact setup/capture commands, and the target starting state and content-hash manifest are recorded.

### Step 2: Measure and rank offenders

Clone the recorded HEAD into `<scratch>/measure` (`git clone --no-hardlinks -q`, remove `origin`), noting any excluded uncommitted changes. Inspect commands before running (avoid target-writable paths or unrelated secrets), execute only approved commands inside scratch, and recheck the target manifest afterward.
Capture raw measurements, repeated samples for noisy metrics, and profile attribution (treating static Big-O estimates as hypotheses until measured). Shortlist the top 5 highest-impact evidenced offenders (or all if fewer), keeping remaining candidates and attribution uncertainty in scratch.

Done when: The shortlist rests on observed metric contributions, or the report names the measurement/attribution blocker without inventing a ranking.

### Step 3: Investigate the measured shortlist

Investigate each shortlisted offender read-only (fanning out read-only subagents within host concurrency limits when offender count or scope warrants it), keeping any extra measurements in scratch. For each offender record `path:line`, work type, inputs/outputs, invariants, resource scaling across input sizes where applicable, known lower bounds, and measurement limits.

Done when: Each shortlisted offender has a compact brief with evidenced scaling claims and stated limits.

### Step 4: Research current approaches

Research current techniques per shortlisted offender using host web tools, preferring primary papers, official docs, and maintained upstream benchmarks. Keep private code, paths, datasets, and identifiers out of external queries. Record URLs, read dates, covered workloads, transferability, and a falsifiable hypothesis per candidate (noting unverified claims if web access is unavailable).

Done when: Each offender has cited candidate hypotheses or a named research gap.

### Step 5: Report the Pareto frontier

Write `report.md` and `report.json` in scratch per [references/writing.md](references/writing.md). Compare options across confirmed metrics and maintainability (added lines, dependencies, cognitive load), presenting the **Pareto frontier** of non-dominated options with separate axes (**no scalarization / composite score**), provisional labels for estimates, baseline, attribution, reproduction steps, guardrails, and blind spots.
Record local `sha256`-bound citations (rooted at the measured scratch checkout, using fixed brief IDs at most once: `architecture` for offenders/profiles, `checks` for benchmarks/verification, `documents` for project docs, `outside` for web citations; keep scratch-only outputs in `findings`/`limitations`) in `schemas/research-report.json` format (separately checking target-only working-tree files if cited) and run `node scripts/optimize-audit.mjs cite-check --repo <source-checkout> --report <scratch>/report.json --json`, confirming every cited source supports its claim.
Repeat the Step 1 target Git and content-hash manifest check at handoff (including on early stop) and report any mismatch.

Done when: Scratch report and `cite-check` results are saved, target manifest re-verification is recorded, and evidence gaps are explicit.

## Write rules

Resolve bundled resources from the installed skill directory, pass absolute target/scratch/report paths, use `--help` for syntax, keep target inspection read-only, and run file-creating commands only in scratch.

## Load when

| When | Open |
|---|---|
| Choosing metrics and guardrails | `references/metric-options.md` |
| Choosing or interpreting quantitative evidence | `references/principles/explain-the-number.md` |
| Checking the objective and its assumptions | `references/principles/attack-the-premise.md` |
| Writing the report | `references/writing.md` |
| Recording citations for validation | `schemas/research-report.json` |

## Next step

For a side-by-side design experiment, suggest `/prototype`.
For a change that needs a delivery plan, suggest `/plan`.
For iterative patch experiments against a confirmed metric, suggest `/hill-climb`.
