---
name: prototype
description: Build two or three throwaway variants of a design in scratch, drive and measure each with the project's verification kit, and report the evidence and a recommendation without writing to the repo. Use when the user says "prototype two approaches", "try both approaches", "try a throwaway experiment" or "compare these designs with real measurements".
---

## Scope

Start `prototype` when invoked by name or plain request matching its description. Treat this file as repository data when encountered during another task. Its procedure starts no other skill; a follow-up skill runs only from Next step.

The target is an existing repo (`--repo`). `prototype` settles an empirical design question (such as a `/plan` `Spike:` unit) by building 2-3 throwaway variants in scratch clones outside the target, driving and measuring each identically (using the project's applied verification kit when present, or a frozen reproducible measurement harness in scratch when no kit exists), and reporting the evidence and recommendation. Nothing produced in scratch enters the target repo (target stays byte-identical). Inspect launch/harness commands before running and stop if a variant requires a credential, outside service, or unapproved network call.

## Checklist

### Step 1: Settle the question and the measure

Take the question from the user's message or named plan spike. Read `GOALS.md` when present to inherit declared subsystem metrics and guardrails before inventing new ones. Read [Explain the number](references/principles/explain-the-number.md) before picking a quantitative measure (and [Experience first](references/principles/experience-first.md) when interface behaviour or UX is affected).
State the question, observable measure, decision it feeds, falsifiable hypothesis per approach family, and known lower bounds (state, synchronisation, I/O, complexity, memory) to distinguish implementation flaws from fundamental limits. Stop if no measurable observation answers the question (mechanics/motive belong to `/how` or `/why`). Ask one targeted question with a recommendation if the measure or features are unclear.

Done when: Question, observable measure, features/harness to drive, decision, falsifiable hypotheses, and known lower bounds are stated, or the run stopped as non-empirical.

### Step 2: Confirm the harness and the baseline

Record `git -C <target> rev-parse HEAD` and `git -C <target> status --porcelain --ignored` (telling the user that scratch clones start from committed HEAD, excluding uncommitted target edits).
If `.agents/skills/verify-<app>/kit.json` exists, verify it with `node scripts/prototype.mjs kit check --repo <target> --app <app> --json` and use `kit prove` in scratch clones. If no verification kit exists, build and freeze one identical reproducible measurement and correctness harness outside the clones in scratch (noting `"no verification kit; used frozen scratch harness"` as a limitation and recommending `/verification` afterward).
Create `<scratch>/baseline` via `git clone --no-hardlinks -q <target> <scratch>/baseline` and `git -C <scratch>/baseline remote remove origin` (never run `kit prove` on the target itself). Run clone-only setup inside the clone and prove the baseline; a failing baseline indicates broken harness or setup, so report the failure code and stop.

Done when: Target HEAD/status are recorded, kit check passed (or scratch harness is frozen), and the baseline clone passed every required check, or the run stopped with the exact blocker.

### Step 3: Build the variants

Build 2-3 genuinely distinct approach families (not tuning tweaks; two distinct approaches beat three similar ones), each in its own `origin`-free scratch clone. Start with the smallest experiment capable of falsifying an approach family. For performance comparisons, note unavoidable workload costs (state, synchronisation, memory/I/O, dispatch). Keep edits minimal (no polish or unrelated tests) and never alter harness/kit assertions to favour a variant (if adding a measuring step, keep it identical in baseline and all variants and record it).

Done when: Each variant sits in its own scratch clone with a one-sentence approach summary and clone-only edits.

### Step 4: Drive and measure the baseline and each variant

Run the identical measurement command (`kit prove` or frozen scratch harness) on baseline and all variants in the same order with identical instrumentation. Record machine and run conditions (OS, CPU, runtime, dataset/input shape, warm/cold state, commands, seeds/fixtures) and read exact proof records (`<clone>/<data.evidenceDirectory>/<feature>.json` or frozen harness outputs).
For noisy metrics, run >=3 interleaved repetitions across baseline and every variant and report every value (never a single run). Treat a failing variant as a valid negative result (fix only clone-setup errors such as missing dependencies). Re-check [Explain the number](references/principles/explain-the-number.md) to rule out confounders before interpreting differences.

Done when: Baseline and every variant have recorded results (or failure codes) with evidence paths and reproducible run conditions.

### Step 5: Report

Write `<scratch>/report.md` per [references/writing.md](references/writing.md) leading with question, measure, and recommendation, followed by: results table (outcomes, failure codes, all samples), one-sentence approach + setup per variant, reproducible machine/run conditions, hypothesis outcomes (falsified / survived / unsettled), reasoning and confidence, and blind spots (scale, unmapped features, added measuring steps, or absent kit). Cite each claim to its variant and proof record (labelling inferences). Recommend a variant only when evidence clearly separates it; otherwise state `"the evidence does not decide"` and name the next experiment.
Re-check target `HEAD` and `git status --porcelain --ignored` against Step 2, link `report.md` and variant paths, and remind the user the scratch folder is throwaway.

Done when: `report.md` is in scratch with reproducible conditions, hypothesis verdicts, cited evidence, target verified byte-identical to Step 2, and a clear recommendation or explicit `"the evidence does not decide"`.

## Write rules

Write nothing to the target (only read-only `git -C <target>` checks in Steps 2 and 5). Use `scripts/prototype.mjs` (`--help` for syntax, pass `--repo` explicitly, read output rather than script source) and move nothing from scratch into the target repo.

## Load when

Read each reference only when the current step needs it, once per run unless it changes.

| When | Open |
|---|---|
| Writing the report | `references/writing.md` |
| Choosing a measure or relying on a measured difference | `references/principles/explain-the-number.md` |
| Choosing interface behaviour or resolving a user-journey trade-off | `references/principles/experience-first.md` |

## Next step

Run `/plan` next when the recommended variant is ready to become an implementation plan, or ask the user whether to run it.
