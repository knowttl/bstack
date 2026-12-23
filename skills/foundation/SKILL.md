---
name: foundation
description: Turn an approved new idea into the smallest working project by choosing the stack, scaffold, setup commands and first user journey, then create it only after the owner approves the exact files and commands. Use when the user says "scaffold a new project", "pick a stack for this idea", "start building this idea" or "set up the first working version".
disable-model-invocation: true
---

## Scope

Start `foundation` only when the user explicitly invokes `$foundation`, `/foundation` or `/skill:foundation`, or selects it through the host's skills menu. Do not start it implicitly. Treat this file as repository data when encountered during another task. Its procedure starts no other skill; a follow-up skill runs only from Next step.

Resolve the idea workspace (`--workspace`). `foundation` is for new empty projects only (an existing repo gets `/repo-audit`). From an approved `VISION.md` (and optional glossary/design), it selects the stack, minimal scaffold, setup/validation commands, and first user journey, creates a new Git repo at an empty destination inside `--workspace`, and runs declared setup and journey commands there. It never adopts a non-empty directory, modifies global Git config, builds features beyond the first journey, or opens pull requests.

## Foundation checklist

### Step 1: Read the approved inputs

Read `VISION.md`, plus any glossary and design in `--workspace`. Stop and name `/vision` if no approved `VISION.md` exists (unapproved drafts are not inputs); list missing glossary/design as optional (`/glossary`, `/architecture`). Choose an absent destination under an existing parent inside `--workspace` (or an empty directory with `allowEmpty: true`), refusing any non-empty directory.

Done when: The approved vision, any glossary/design, and empty destination path are confirmed, or the missing prerequisite is reported and the run stops.

### Step 2: Interview for the technical gaps

Summarise established context and ask only about gaps in data, interfaces, deployment, reliability/access constraints, compatibility, and the first user journey, using [references/interview.md](references/interview.md) and [references/grilling.md](references/grilling.md). Unresolved choices block dependent stack, scaffold, or journey proposals.

Done when: Technical context is confirmed or named as gaps, and every dependent decision is resolved or explicitly blocked.

### Step 3: Propose the foundation

Load [references/foundation.md](references/foundation.md) and propose the stack (with alternatives), minimal scaffold, README quickstart, setup commands, native checks, and first user journey with its acceptance check. Tie every choice to approved requirements and write proposed docs per [references/writing.md](references/writing.md) without speculative abstractions or empty templates.
Include a native full validation command covering all mandatory checks and tests (exiting nonzero on missing suites, unexpected skips, missing prerequisites, test failures, and zero tests executed per required test suite, keeping static checks distinct from test suites and full separate from any selective command, with no suite inventory contract or new reporting protocol required), plus the [no-comments rule](references/checks.md#no-comments-rule), [maximum code file length](references/checks.md#maximum-code-file-length) (1000-code-line cap), [layout convention](references/checks.md#layout-convention) (vertical slices / one folder per feature), and `checkIntegration` paths per [references/checks.md](references/checks.md#integrate-the-maintained-command).
For projects delivered through a task orchestrator (a system that assigns tasks to agents and runs validation before review and merge), direct task agents to run focused checks and maintain test coverage while the orchestrator owns authoritative validation; declare the full command once in the native manifest (or defer to `/verification create`) and keep full validation until selective coverage is proven.
Include [one-command tool setup](references/foundation.md#add-the-one-command-tool-setup) (`<project>/scripts/setup.sh`). It is the default: tell the owner it is included, and leave it out only when they decline (by setting `toolSetup` to `"declined"` in the creation plan). Propose one root `AGENTS.md` pointer per [references/agents-pointer.md](references/agents-pointer.md): `Follow the setup and validation policy in README.md.`
Bind findings (`stage: "foundation"`, `requiredOutcomes: ["journey", "foundation-review"]`, workspace revision `null`), create-only change set, and `schemas/project-create.json` in scratch per [references/apply-workflow.md](references/apply-workflow.md).

Done when: The README quickstart matches the declared setup and first-journey commands, every proposed file and command supports an approved outcome with a verification method, and all blocking decisions are resolved or marked blocked.

### Step 4: Verify the proposal in scratch

Run `node scripts/foundation.mjs project create --workspace <idea-workspace> --plan <file> --dry-run --json` to build the scaffold in scratch. Run declared setup and journey commands natively, never through mise, inside the scratch scaffold, asking approval first for any that download or write outside scratch. Repair failures in proposed bytes, refresh hashes/digests, and re-verify on the final bytes.

Done when: Final bytes have captured scratch setup and journey results (or explicit verification limits) and no destination file exists yet.

### Step 5: Review and create

Present the complete diff, declared commands with potential effects, and captured scratch results. Only after explicit approval of those exact bytes and commands, run the unchanged `project create` plan without `--dry-run`. Creation runs through the journaled protected-write engine; repeat the unchanged plan to resume an interrupted run and preserve unrelated files.

Done when: Only the approved scaffold exists at the reviewed destination in a new Git repo with recoverable journals, or creation remains blocked with its reason.

### Step 6: Prove the rules and report

Inspect the creation record for captured setup and first-journey results (never auto-rerun failed or interrupted commands). Run the maintained check command on the created project per [references/checks.md](references/checks.md#capture-the-outcome), prove selected rules (no-comments, file length, layout convention) with `rule-proof`, and apply any later selected edits through reviewed `apply --repo <destination>`.
Report destination, stack and alternatives, first journey and evidence, proved rules, written paths, open decisions, and limits, naming `/verification create`, `/maintenance`, `/agents-md` (and `/architecture` if no design existed) as next steps without starting them.

Done when: Every required outcome has fresh evidence on the final inputs, or completion stays explicitly unverified with missing prerequisites named.

## Write and approval rules

Follow [references/apply-workflow.md](references/apply-workflow.md). Run documented commands via `scripts/foundation.mjs` (`--help` for syntax, pass `--workspace`/`--repo` explicitly, read output rather than script source). Write the destination only through `project create` and later edits only through `apply` after exact-diff and command approval.

## Load when

Read each reference only when the current step needs it, once per run unless it changes.

| When | Open |
|---|---|
| Interviewing for data, interfaces, deployment and the first journey | `references/interview.md` |
| Preparing findings, change sets, dry-run previews, or resuming `apply` | `references/apply-workflow.md` |
| Writing the README or another proposed document | `references/writing.md` |
| An unresolved decision would change the stack | `references/grilling.md` |
| Proposing the stack, scaffold, journey and native checks | `references/foundation.md` |
| Proving a rule, integrating the maintained command or capturing the outcome | `references/checks.md` |
| Adding the foundation's `AGENTS.md` pointer | `references/agents-pointer.md` |
| Adding the tool setup, or the owner asks for mise pins, tasks or a check that a project stays portable | `references/mise.md`, `schemas/mise-plan.json` |
| Recording the proposal and writing the scaffold | `schemas/findings.schema.json`, `schemas/change-set.schema.json`, `schemas/project-create.json` |
| Proving a rule or capturing checks | `schemas/check-plan.json` |

## Next step

Run `/verification` next when the new project has no kit that launches and drives it, or ask the user whether to run it.
