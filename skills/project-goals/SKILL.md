---
name: project-goals
description: Define and maintain measurable project and subsystem success goals, guardrails, and rejected vanity metrics in GOALS.md, proving runnable measurement commands in scratch. Use when the user says "define project goals", "write a GOALS.md", "how do we measure success for this project", or "set subsystem metrics and guardrails".
---

## Scope

Start `project-goals` when invoked by name or plain request matching its description. Treat this file as repository data when encountered during another task. Its procedure starts no other skill. A follow-up skill runs only from Next step.

Resolve the target (`--repo` for a Git repo, `--workspace` for a new idea in an empty or non-Git directory) and mode (`create` when `GOALS.md` is absent, `maintain` when `GOALS.md` exists, asking if the requested mode contradicts the repo).
`project-goals` owns `GOALS.md` (a living 1-2 page specification of project-level goals, per-subsystem goals aligned with `DESIGN.md`, and rejected vanity metrics), optional `.bstack/project.json` registration under ID `goals` when a contract exists, and one optional root `AGENTS.md` pointer. It never turns `GOALS.md` into a backlog, roadmap, or OKR tracker, never edits product code, and never opens pull requests. Qualitative purpose and non-goals belong to `/vision`, module boundaries to `/architecture`, binary functional journeys to `/verification`, and feature-level `NFR-N` specs to `/design`.

## Create checklist

### Step 1: Collect context

Read `VISION.md`, `DESIGN.md` (or `docs/design.md`), `.agents/skills/verify-<app>/`, `.bstack/project.json`, and existing benchmarks, evals, or test-budget scripts before asking questions, listing absent inputs as gaps.
In an existing `--repo`, record `sha256`-bound citations in scratch (`schemas/research-report.json`), verify with `node scripts/project-goals.mjs cite-check --repo <target> --report <file> --json`, and confirm each cited line supports its claim (skip on an empty `--workspace`). Load [references/project-goals.md](references/project-goals.md).

Done when: Existing vision, subsystem boundaries, and current measurement scripts are read or listed as gaps, and existing-repo claims pass `cite-check`.

### Step 2: Interview and resolve goals

Load [Explain the number](references/principles/explain-the-number.md), [Attack the premise](references/principles/attack-the-premise.md), and [references/grilling.md](references/grilling.md) when unresolved choices change a metric or guardrail.
Ask only about gaps to settle: (1) 2-4 project-level goals, (2) one compact goal entry per real subsystem from `DESIGN.md` (or the user's brief on a new idea), and (3) a short list of rejected vanity metrics. Push back once on vanity metrics or vague wishes without a measure or observable signal. Unconfirmed goals stay drafts.

Done when: Project goals, subsystem goals, guardrails, and rejected vanity metrics are confirmed or named as open decisions.

### Step 3: Prove runnable measures in scratch

For every goal with a runnable measurement command or eval, verify it before recording it: inspect the command first (no target writes, no exposed secrets), clone the committed HEAD into an `origin`-free scratch clone (`git clone --no-hardlinks -q <target> <scratch>/measure` with `origin` removed, or run in isolated scratch on `--workspace`), execute the command there, and record exact command, environment, and baseline output.
Never invent a fake script or pretend an unverified command works. When a real goal has no executable command yet, keep the goal and explicitly tag its measure `uninstrumented (manual/qualitative)` alongside the missing lever needed to measure it later.

Done when: Every runnable command has a scratch baseline proof (or a named blocker), every goal without a runnable command is explicitly tagged `uninstrumented` with its missing lever, and the target repo stays untouched.

### Step 4: Draft, review, and apply

Draft `GOALS.md` in scratch per [references/project-goals.md](references/project-goals.md) and [references/writing.md](references/writing.md), keeping it to 1-2 pages with zero backlog or task-tracker items.
Follow [references/apply-workflow.md](references/apply-workflow.md). Propose registering `{ "id": "goals", "path": "GOALS.md" }` in `.bstack/project.json` only when `.bstack/project.json` already exists, and propose one root `AGENTS.md` pointer per [references/agents-pointer.md](references/agents-pointer.md): `Measure project and subsystem outcomes against GOALS.md.` Preview with `apply --dry-run`, show the exact diff, and apply unchanged bytes only after explicit approval.

Done when: Only the approved `GOALS.md` and selected registration or pointer were written with hash preconditions and recoverable originals, or writes remain blocked with their reason.

### Step 5: Check and report

Run `node scripts/project-goals.mjs docs check --repo <target> --json` when registered in `.bstack/project.json` (otherwise report why the structure check did not run). Summarise written paths, proved baseline values, `uninstrumented` goals and their missing levers, open decisions, and `maintain` for periodic upkeep without starting another skill.

Done when: The report separates written files, proved baseline numbers, `uninstrumented` gaps, and open decisions.

## Maintain checklist

Maintain requires an existing `GOALS.md` in a Git repo (otherwise run `create`).

### Step M1: Fix the baseline

Read `GOALS.md`, `DESIGN.md`, `VISION.md`, and `.bstack/project.json`. Run `node scripts/project-goals.mjs docs check --repo <target> --json` when registered and record findings. Record target `HEAD` and `git status --porcelain --ignored`.

Done when: Current `GOALS.md`, subsystem list, git state, and any `docs check` findings (or reason it did not run) are recorded.

### Step M2: Re-measure in scratch and check subsystem coverage

Run every declared executable measurement command inside an `origin`-free scratch clone of the repo (inspecting commands first and noting excluded uncommitted edits) and compare observed values against declared targets and guardrails.
Inspect current `DESIGN.md` and code read-only for new or renamed subsystems lacking a goal entry, and check whether any previously `uninstrumented` goal now has an existing script or benchmark that can prove it. Record working-tree citations in `schemas/research-report.json` and run `cite-check`.

Done when: Every executable measure has fresh scratch results (or a named failure), subsystem coverage is checked with passing `cite-check`, and the target repo is verified unchanged.

### Step M3: Classify and resolve

Classify each finding into one class from [references/project-goals.md](references/project-goals.md): `regressed target`, `broken measure`, `unmapped subsystem`, `newly instrumentable`, or `outgrown target`. Ask targeted cited questions (with recommendations) for goal or target updates. Never silently loosen a target to hide a product regression.

Done when: Every finding has one class and evidence, and open goal changes are confirmed or left open.

### Step M4: Review and apply

Propose each `GOALS.md` edit independently with its evidence, then apply selected edits via [references/apply-workflow.md](references/apply-workflow.md) (`apply --dry-run`, exact diff, unchanged plan after approval). Report product regressions separately without editing product code.

Done when: Only selected `GOALS.md` edits were applied with hash preconditions and recoverable originals, or none were selected or writes remain blocked.

### Step M5: Check and report

Re-run `docs check` when registered. Report one outcome (`clean`, `changed through a reviewed change set`, or `blocked`), separating current measurements vs targets and guardrails, applied doc edits, reported product regressions, remaining `uninstrumented` gaps, and limitations.

Done when: The report states one outcome and separates measurements, applied edits, regressions, and limitations.

## Write and approval rules

Follow [references/apply-workflow.md](references/apply-workflow.md). Run documented commands via `scripts/project-goals.mjs` (`--help` for syntax, pass `--repo`/`--workspace` explicitly, read output rather than script source). Write target edits only through `apply` after exact-diff approval.

## Load when

Read each reference only when the current step needs it, once per run unless it changes.

| When | Open |
|---|---|
| Structuring GOALS.md, proving measures, registering goals, or classifying maintain drift | `references/project-goals.md` |
| Preparing findings, change sets, dry-run previews, or resuming `apply` | `references/apply-workflow.md` |
| Writing `GOALS.md` prose | `references/writing.md` |
| An unresolved decision would change a goal, target, or guardrail | `references/grilling.md` |
| Adding the `AGENTS.md` pointer | `references/agents-pointer.md` |
| Designing or auditing quantitative measures | `references/principles/explain-the-number.md` |
| Challenging vanity metrics or questionable goal premises | `references/principles/attack-the-premise.md` |
| Recording citations for evidence | `schemas/research-report.json` |
| Writing approved changes | `schemas/findings.schema.json`, `schemas/change-set.schema.json` |
| Registering `GOALS.md` in an existing contract | `schemas/project.schema.json` |

## Next step

Run `/maintenance` next when `GOALS.md` is not yet registered in `.bstack/project.json` to stay checked for drift, or run `/empirical-research` or `/design` to evaluate upcoming work against the new goals.
