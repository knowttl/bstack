# bstack: repo-audit implementation plan

This plan tells a build agent how to build the `repo-audit` skill in order.
The design is [design.md](design.md), revision 29.
Its 2026-10-13 verification amendment adds a standalone skill and transfers test auditing out of repo-audit.
The design's [skill split](design.md#the-skill-split) then divides repo-audit into eight skills and gives its own [build order](design.md#split-build-order).
The 2026-10-15 planning-workflow amendment adds a ninth skill, `plan`, which tasks T2.11 and T2.12 schedule.
The 2026-10-18 formal-verification amendment adds a tenth skill, `formal-verification`, which task T2.13 schedules.
The tasks below describe the original repo-audit build; they do not schedule the verification amendment or the split.
Implementation review applied on 2026-10-07, with owner approval to apply the recommendations.
Commissioning review applied on 2026-10-07, with the owner's approval of its six recommendations.
The design records them under "Commissioning decisions (2026-10-07)".
This file specifies build work, with completed tasks tracked under "Progress" and evidence recorded under "Task evidence contract".

This plan was migrated on 2026-10-07 from the owner's private planning repository at commit `28191a1def2c6c89b6a60d95f00056aaacfea669`.
This copy is now authoritative, and readers need no access to that source.

This plan is temporary: it describes the original build and is deleted in the release that closes T5.2.
Its lasting content lives in [development.md](development.md) and the [design](design.md).
Remove this plan when `tests/eval/results/release/0.1.0.json` exists.
The file must record a fully qualified release closing T5.2, produced by `node scripts/acceptance.ts --release 0.1.0 --candidate <full-commit> --checks <hard-break-report.json> --results tests/eval/results`, with a `passed` verdict, zero pending measurements and zero blocking failures.

The design owns the requirements: what to build and why.
This plan owns the build sequence and evidence: how to build it, in what order, and how each task proves it is done.
When this plan and the design disagree about a requirement, the design wins.
Stop and ask the owner.

## Start here

Read this section before your first task.

### What you are building

The tasks below describe the original single-skill build, before the design's [skill split](design.md#the-skill-split).
That original procedure audited an existing repo or interviewed the user about a new idea, then recommended project-specific principles, rules and checks and applied the ones the user selected.
See the design's [standalone verification amendment](design.md#standalone-verification-skill) for the additional approved scope and [README.md](../README.md#use-with-your-agent) for current skill availability and usage and [development.md](development.md#shared-runtime-and-generation) for the shared-runtime generation workflow.
The bstack repo also holds a package check, an installer, test fixtures and an evaluation runner.
It has no hosted CI workflows (design "Commissioning decisions (2026-10-07)").

### How to work through this plan

1. Find the first unticked task whose prerequisites are complete.
   Use its "Depends on" field and the slice order in "Commissioning slices", not task numbering alone.
2. Read only the design sections that task lists under "Read".
   Do not read the whole design up front.
3. Do the steps in order.
4. Run its verification commands and every "Done when" check.
   Record results using the task evidence contract below.
   A missing prerequisite or unavailable live check leaves the task blocked.
5. Tick the task in "Progress", and commit with a conventional message, for example `feat(scripts): add inspect command (T2.2)`.
   Ship each slice as "Delivery gate" describes.
6. Move to the next ready task.
   Do not use a later task's unbuilt component to pass an earlier task.

Keep task IDs stable because acceptance evidence refers to them.
If a task needs several sessions, add numbered subtasks and record the resume point before continuing.
Do not mark a partially implemented path as complete.

### Task evidence contract

Each task names prerequisites, inputs and outputs, and verification commands.
Its steps define the interface and failure behaviour, with the shared contracts below as defaults.
Read only the task and the shared contract it needs.

- Record the task ID, source revision, commands, exit codes, result paths and limitations in `tests/eval/results/tasks/<task-id>.json`.
- Include the tested operating system, Node version and relevant target tool versions.
- Store command output as an artifact beside the record, rather than recreating it from memory.
- Link each covered acceptance case to a named automated test or a completed agent or manual procedure.
- Record unavailable verification as blocked, with a reason and the next prerequisite.
- On resume, inspect the current files and rerun checks affected by changes since the saved evidence.

In a Git checkout with available evidence metadata, `npm test` captures its full-suite output and test identities in `.cache/full-suite.json`, recording whether its source inputs are committed.
When capture metadata is unavailable, ordinary `npm test` still executes the full suite; explicit capture remains strict.
Ordinary and explicit capture execute the same full suite.
The author attaches a saved run with `node scripts/task-evidence.ts .cache/full-suite.json <task-id>`; the delivery gate neither requires attachment nor reruns the suite to refresh it.
The generator reads the saved run rather than executing another suite or starting another pipeline.
The saved run records the tested head, resolved base, command, environment, selected suite paths, test identities, counts, timing, output hashes and complete authored input inventory.
Attachment can reuse the tested head when the generator confirms ancestry and identical bound inputs, base and environment, subject to the exclusions below.
The record cannot contain its own commit hash; publication identifies the final head, and the validation input binding proves that its bound inputs have the tested contents.
Capture includes every authored task artifact.
Explicit capture requires committed inputs; ordinary tests can capture dirty inputs, but that evidence cannot be attached.
Attachment excludes its own `<task-id>.json`, `<task-id>.full-tests.txt` and `<task-id>.events.jsonl` files from both inventories and the commitment check.
It also permits committed or uncommitted post-capture prose changes, additions and removals in `README.md`, `*.contract.md` files and top-level `docs/*.md` other than `docs/design.md`, recording their before/after inventory entries in `validation.postCaptureDocumentation`.
For `docs/implementation-plan.md`, only the Progress section may change; requirements, task contracts and acceptance assignments remain evidence inputs.
Executable documentation, skill instructions, nested documentation, source, scripts, tests, fixtures and all other inputs remain bound and require fresh capture when changed.
Every other task artifact remains an input, including evidence consumed by acceptance tests.
TAP and stderr stream to the terminal and the capture file while the suite runs.
Changes to behaviour, tests or other inputs require a fresh full-suite capture within the existing pipeline before attachment.
Preserve task-specific commands, acceptance cases and limitations; the full-suite record does not replace them.

The [task evidence schema](../tests/eval/task-evidence.schema.json), introduced in T0.1, owns this record's versioned format.
Later tasks reuse that format rather than adding separate completion logs.
No build task is complete merely because `npm test` exits zero with no relevant tests.
The final release validator checks actual case evidence, not only task ticks.

### Stop and ask the owner

Stop and ask before you do any of these:

- Create a tag or publish a release.
- Change a design decision in the decisions table at the end of the design.
- Resolve a contradiction between this plan and the design.
- Add a runtime dependency other than `lavish-axi`.

Record the answer in this plan or the design, then continue.

Licensing is out of scope.
Do not check upstream licences or raise licence questions (design R24).

### Conventions

The conventions live in [development.md](development.md#conventions).

### Defaults this plan sets

The design leaves these choices to the implementation plan.
Change one only by editing this table with the reason.

| Topic | Default |
|---|---|
| Node version | Support Node 24 and later. Recorded local runs on Node 24 and Node 26, with no hosted matrix. The [official release schedule](https://nodejs.org/en/about/previous-releases), checked 2026-10-07 in T0.6, lists Node 24 and 22 as LTS and Node 26 as Current |
| Script command | One entry point, `node skills/repo-audit/scripts/repo-audit.mjs <command>`. Target options follow the [arguments and targets contract](command-contract.md#arguments-and-targets) |
| Result format | One JSON envelope on stdout with `--json`, a short summary otherwise. Envelope in T0.4 |
| Exit codes | 0 passed, 1 failed, 2 blocked, 3 usage error |
| Scratch and resume state | Outside the target repo or new-idea workspace, in the OS cache folder: `%LOCALAPPDATA%\bstack\` on Windows, `~/Library/Caches/bstack/` on macOS, `$XDG_CACHE_HOME/bstack/` or `~/.cache/bstack/` on Linux. One subfolder per target, keyed by a hash of its real path, and one per run |
| Audit record | The project's existing audit record, otherwise `docs/repo-audit.md` (design "Files the skill maintains") |
| Project contract | `.bstack/project.json`, versioned schema, only when the project has no existing config that can hold it |
| Debt baseline | The native tool's own baseline or suppression feature where one exists. Otherwise `.bstack/baseline.json` |
| Change evidence record | Scratch for local review. A project whose selected delivery path needs portable review evidence commits `.bstack/evidence/<change-id>.json`, or an equivalent existing path, and passes that path explicitly to the checker |
| Checker in a clean checkout | Installation and build identity follow the [generation contract](command-contract.md#standalone-checker-generation). C24b adds execution with an explicit repo, base and assessment path, locally or in a CI the project selects |
| Fixtures | Built by a script into a temporary folder, with a scripted Git history. No nested Git repos are committed |
| Upstream sources | Raw copies at their pinned commits in `upstream/`, outside the skill folder. Adaptations live in `skills/repo-audit/` and are recorded in `NOTICE` |
| Step format in `SKILL.md` | Each step is a `### Step N: <name>` heading followed by a line that starts `Done when:` |
| Skill install folders | Claude Code: `~/.claude/skills/` and `.claude/skills/`. Codex and Pi: `~/.agents/skills/` and `.agents/skills/` |

### Shared command and input contracts

The [command contract](command-contract.md) owns the implemented shared contracts, starting with C4a.
The contracts below define the pending work for later slices.
Each command's owning task adds its exact options, schema, valid input and invalid input before implementing it.
Examples and schemas are tested through the public command.
Unsupported schema keywords and unknown input fields fail closed, with a named problem and fix.

**Target and workspace.**
See [arguments and targets](command-contract.md#arguments-and-targets) and [scratch](command-contract.md#scratch).

**Result envelope.**
See [results](command-contract.md#results).

**Child command.**
See [child commands](command-contract.md#child-commands) for the implemented execution contract and Windows launcher constraint.

Tests must cover paths with spaces, Unicode, metacharacters and arguments that must remain literal on all three operating systems.

**Hashes.**
Write preconditions use SHA-256 of exact file bytes, without line-ending normalisation.
Record both original and proposed hashes, including explicit absence for a new or removed file.
See [fingerprints](command-contract.md#fingerprints) for the implemented hashing and local evidence identity contract.

**Named input formats.**
Every structured input declares `schemaVersion: 1`.
Use IDs to join records and reject missing or duplicate IDs.
Portable committed assessments instead identify the project and Git object state, with repo-relative paths.
The checker validates the local root separately, so cloning into a different directory does not invalidate otherwise identical reviewed inputs.

| Format | Required contents | Owner |
|---|---|---|
| Findings | Target, stated next change, scope, evidence sources, finding IDs and selections | T2.5 |
| Change set | Target, selected findings, reviewed scope, edits, original and proposed hashes, plan digest | T2.6 |
| Check plan | Change kind, acceptance sources, child command objects, required flags, input scopes and prerequisite evidence | T2.7 |
| Overlap plans | Planned write paths and changed contract IDs, with documented glob semantics | T2.4 |
| Board inputs | Draft revision, proposal IDs and verdicts tied to that revision | T1.6 |
| Project contract | Document pointers and scopes, rules, leaf check IDs, generators and acceptance-source pointers | T3a.1 |
| Assessment | Resolved base, complete changed paths, document assessments, decisions, coverage and execution evidence | T3a.3 |
| Resume state | Run ID, plan digest, per-edit original and proposed hashes, backups and affected checks | T2.6 |

For example, a check plan's command is an object rather than `"npm test"`.

```json
{
  "schemaVersion": 1,
  "checks": [{
    "id": "journey",
    "command": {
      "executable": "node",
      "args": ["scripts/journey.mjs"],
      "cwd": ".",
      "timeoutMs": 120000,
      "versionArgs": ["--version"]
    },
    "required": true,
    "acceptanceCases": ["AC-27"],
    "inputScopes": ["src/**", "scripts/journey.mjs"]
  }]
}
```

This fragment illustrates a command field, rather than a complete approved check plan.
Its owning task supplies the complete validated examples and the acceptance authority.

### Integration checkpoints

Phase 1 proves intent and vision in scratch, without relying on protected writes built in Phase 2.
T2.5 renders to scratch, and T2.6 applies that output after review.
T2.8 and T2.9 use current native checks, without claiming that later enforcement or maintenance exists.
T3.1 supplies the enforcement and architecture references before T2.8 recommends principles, without claiming that rule-proof exists.
T3.4 proves the maintained local check command in disposable copies, and T3a.6 proves maintenance validation in a clean checkout.
T4.3 reruns both full paths and verifies a representative extension against the completed package.
Earlier checkpoint runs are labelled with their stage and cannot substitute for final acceptance evidence.

### Repo layout

```text
bstack/
  AGENTS.md                      instructions for agents working on bstack itself
  README.md                      what bstack is, install, use
  LICENSE                        MIT (design D1)
  NOTICE                         upstream pins and adaptations
  package.json, package-lock.json   private, "type": "module", engines node >=24, scripts: check, test, eval
  docs/
    design.md                    the design of record, migrated from the private source
    implementation-plan.md       this file
    command-contract.md          command grammar and examples, generated from the *.contract.md file beside each command
    examples/                    worked examples (T5.1)
  upstream/                      raw pinned upstream files, not installed
  install/install.mjs            the installer
  scripts/
    check-package.mjs            the package check
    eval.mjs                     the evaluation runner
    test.mjs                     explicit test discovery, excluding fixture sources
    acceptance.mjs               validates case registry and completed release evidence
  runtime/                       shared authored commands, helpers, schemas and assets
  skills/repo-audit/             independently installable skill folder
    SKILL.md
    agents/openai.yaml
    references/
      intent-interview.md  grilling.md
      enforcement.md  research-briefs.md
    schemas/                     JSON schemas for every structured file
    scripts/
      repo-audit.mjs             generated command bundle
  skills/maintenance/            independently installable maintenance skill folder
    references/                  create.md  sweep.md  maintenance-contract.md  agents-pointer.md
    scripts/
      maintenance.mjs            generated command bundle
      bstack-check.mjs           the dependency-free validator copied into target repos
  skills/verification/           independently installable verification skill folder
  skills/vision/                 independently installable vision skill folder
    package.json, package-lock.json   pins lavish-axi only
    references/                  interview.md  vision.md  grilling.md  agents-pointer.md
    assets/vision/               board template and stylesheet
  skills/glossary/               independently installable glossary skill folder
    references/                  glossary.md  maintain.md  grilling.md  agents-pointer.md
  skills/architecture/           independently installable architecture skill folder
    references/                  architecture.md  decisions.md  design-standards.md  boundary-checks.md  maintain.md  grilling.md  agents-pointer.md
  skills/foundation/             independently installable foundation skill folder
    references/                  interview.md  foundation.md  checks.md  grilling.md  agents-pointer.md
  skills/agents-md/              independently installable agents-md skill folder
    references/                  agents-md.md  agents-pointer.md
  tests/
    scripts/                     node:test suites for every command
    package-check/               seeded broken skill folders
    fixtures/                    fixture sources and build.ts
    inputs/                      valid and invalid command inputs
    acceptance/cases.json        all design acceptance IDs and their evidence procedures
    eval/scenarios/              evaluation scenarios
    eval/results/                recorded runs
```

See [development.md](development.md#shared-runtime-and-generation) for the authoritative shared-runtime generation workflow and per-skill resource manifest.

### Delivery gate

bstack has no hosted CI, no GitHub Actions workflows and no release automation (design "Commissioning decisions (2026-10-07)").
Dated note, 2026-12-12: no-mistakes support was removed by owner decision, from bstack's own delivery and from every skill, so mentions of it in completed tasks below are history.
Green work merges unattended.
When the maintainer's task orchestrator, a system that assigns tasks to agents and runs validation before review and merge, delivers a change, it uses the full-only declaration in [package.json](../package.json) for authoritative validation via `npm run validate`.
For standalone delivery, install the root development lock and each skill runtime as the [README](../README.md) describes, then run [`scripts/gate-test.ts`](../scripts/gate-test.ts).
It always runs `npm run check`, then selects affected tasks and transitive protocol dependents from the [source-to-suite map](../tests/affected.json).
The [task registry](../tests/tasks.json) owns suite membership; repeated `--task` arguments run one union with each shared suite executed once.
T3.1 supplies packaging contracts; the complete evaluation harness is retained for evaluator, contract and shared-runtime changes and every full fallback, rather than every per-piece gate.
The script prints its merge base with `origin/main`, committed, staged, unstaged and untracked paths, including both sides of renames and deleted paths, selected modules and commands, and any fallback reason.
Unknown paths, shared libraries or schemas, evaluator or fixture inputs (including the evaluation contract in `docs/evaluation.md`), generator/build inputs, dependencies and locks, selector/runner/map changes, incomplete dependencies, unmatched generated artifacts, an unavailable base or an empty diff select the full offline suite through ordinary `npm test`.
Its capture availability and evidence attachment rules follow the [task evidence contract](#task-evidence-contract), so missing metadata or uncommitted inputs do not prevent fallback execution.
Generated bundles and copied resources follow their authored inputs and `runtime/skills.json`; an isolated generated edit cannot establish scope.
The [development guide](development.md#affected-validation) records the selection proof and the selected-versus-full comparison required during local verification maintenance.
Required validation after a change still runs, and no further autonomous repair round follows once the configured budget is spent.
Review repairs use focused public-command checks for the edited area and its dependents, deduplicating shared suites in one task union.
The standalone Test gate validates the resulting input state once through affected selection or full fallback when scope is uncertain.
Its agent consumes the passing configured baseline instead of repeating it for evidence or unchanged inputs.
Behaviour-changing Test repairs require validation of the new affected state; an earlier passing result never covers changed bound inputs.
Record the command, base, changed paths, selected tasks and suites, fallback reason and result actually checked.
Captured evidence reuse follows the source ancestry, base, environment, authored input bindings and documentation exclusions in the [task evidence contract](#task-evidence-contract).
Focused task output proves only the selected suites and cannot be attached as a full-suite capture.
This repo-local discipline does not suppress mandatory daemon commands or alter the shared daemon's rerun policy.
Recorded local runs and clean-checkout runs, as each task defines, supply the execution evidence that hosted CI would otherwise provide.
These runs do not prove support on an operating system they did not run on.

### Commissioning slices

The build runs as these slices, in order, with Phase 0 first.
Task IDs stay stable, and a slice maps to a task or a subtask of one.
A slice's done evidence adds to its tasks' "Done when" checks rather than replacing them.
A parent task is complete only after all its slices pass.
Target roughly 200 to 400 lines of authored implementation, reference or test change per slice, excluding copied plans, raw upstream files, assets, generated checker bytes and lockfiles.
That is a review-size target, not a code-length requirement.
Split a slice again when its observable behaviour needs more, rather than compressing error handling or tests.

Every slice records its task IDs, the original user intent and approved amendments, tested revision, commands, output artifacts, tool and OS versions, case IDs and limitations, using the T0.1 record format.

| Slice | Task mapping and behaviour | Prerequisite | Done evidence |
|---|---|---|---|
| C0 | Amend copied design/plan for commissioning, preserve existing config | Captain commissioning ruling | All conflicts above resolved explicitly, IDs/cases retained or approved revisions recorded, no workflow added |
| C1 | T0.1 skeleton, lock, explicit test discovery, evidence schema | C0 | Node 24, npm clean install, bootstrap executed, fixture test excluded, unknown task/zero suite fails, migrated links resolve |
| C2 | T0.2 skill resources and no-arg command | C1 | Correct user-only metadata, all eight local paths, documented exit 3/help |
| C3 | T0.3 pinned fetch and NOTICE | C2 | Exact manifest paths and pins, fetch check, missing-file failure, adaptation inventory |
| C4a | T0.4 target/path/scratch and result/arg contracts | C3 | Draft/Git/no-commit paths, JSON envelope, unknown inputs, escaping parents/links rejected |
| C4b | T0.4 child commands and fingerprints | C4a | Literal arguments, timeout/cancel cleanup, version/output capture, changed bytes invalidate fingerprints |
| C4c | T0.4 minimal schema contract and real command wiring | C4b | Valid data, unknown fields/keywords, duplicate/missing IDs rejected through public interface |
| C5a | T0.5 metadata/loading/resource closure | C4c | Valid skeleton and seeded missing/nested/oversized/host-metadata failures |
| C5b | T0.5 script/import/step policy and rewritten T0.6 | C5a | Declared runtime checks and syntactic controls, local Node 24/26 logs, no-mistakes gate, zero Actions |
| C6a | T1.1 isolated idea/clear-goals fixtures and builder | C1 and relevant C4 contracts, amended dependency | Deterministic temp builds, non-Git idea, scripted local identity/history, source unchanged |
| C6bc | T1.1 TS and Python seeds/native setup, rule-proof and dirty/refactor/history/installer variants | C6a | Each native sanity check executes and confirms its valid/invalid seeds; deterministic seeds, clean proof variants, independent alias/cycle switches |
| C7a | T1.2 registry and manual evaluation interface | C5b, C6bc | 75 owned case IDs, invalid registry/manual result blocked, explicit transcript scoring |
| C7b | T1.2 one current-host adapter, isolation and baseline | C7a | Fresh sessions, no-skill discovery absence, unique transcripts, comparable model/revision/criteria |
| C8 | T1.3 baseline-backed SKILL procedure | C7b | Gap map and package check, hard safeguards retained, unavailable later steps labelled |
| C9a | T1.4 interview/domain references | C8, C3 | Flattened resources, no external skill calls, glossary and confirmed-intent rubric |
| C9b10a (C9b + C10a) | T1.5 VISION reference/assets and T1.6 runtime probe, exact pin, board build | C9a | Package check and recorded asset/NOTICE diff, clean nested install, runtime observation, safe inserted text, unique IDs |
| C10b | T1.6 launch/verdict/resume and T1.7 intent checkpoint | C9b10a | Live roundtrip, stale verdict refused, approved scratch draft, ambiguous decision blocked, workspace unchanged |
| C11a | T2.1 research briefs/citation validation | C10b | Correct/wrong/stale citations, no-web limits, discovery-only transcripts in available modes |
| C11b | T2.2 inspect | C11a | Read-only fingerprint and exact missing-prerequisite result |
| C11c | T2.3 inventory | C11b | Equivalent standards and scoped instruction candidates, absent documents tolerated |
| C12a | T2.4 history measurement | C11c | Rename/range/exclusion evidence, signal commits, no semantic violation inferred |
| C12b | T2.4 overlap | C12a | Declared glob semantics, shared path/contract controls |
| C13 | T2.5 findings schema/render | C12b | Principle/source/selection validation, scratch-only output, stage-specific readiness controls |
| C14a | T2.6 dry-run and exact reviewed payloads | C13 | All invalid plans/preconditions rejected with zero project changes |
| C14b | T2.6 write/journal/resume, including selected delete | C14a | Injected interruption points, backups, original/proposed/conflict states, repeat and dirty-user protection |
| C15a | T2.7 check plans/capture/prior protection | C14b | Failed journey despite passing units, failed/skipped/stale/timeout checks rejected, prior refactor proof |
| C15b | T2.7 live probe pair | C15a | Same endpoint/command/environment before and after, local stand-in mismatch, specific side-effect approval refusal |
| C16 | T3.1 enforcement and architecture references | C8, C3, before C17 | Reviewed enforcement/architecture guidance, package check and two-stack relevance rubric |
| C17 | T2.8 existing foundation integration | C15b and C16 | Audit before interview, clear-goals loading trace where observable, reviewed vision delta, different project recommendations, current native journey preserved |
| C18 | T2.9 protected creation | C17 | Approved minimal journey, destination collision/no-write controls, directory/Git journal and interruption recovery |
| C19 | T3.2 rule-proof, resulting T3.1 reference revisions and T3.3 baseline | C18 | Valid/private/alias/cycle proof with native tools in both clean stacks; existing debt visible, new debt/unauthorised refresh rejected, fixed entry removal |
| C20 | Rewritten T3.4 maintained local integration | C19 | Exact same command passes/fails disposable controls, web/core scoping, no swallowed failures |
| C21 | T3a.1 contract and T3a.2 collect | C20 | Valid pointers/leaf graph, full Git path inventory and explicit absent base blocked. Split contract and collector if needed |
| C22a | T3a.3 assessment/freshness validation | C21 | No-impact/updated/decision cases, forged inventory and stale review rejected |
| C22b | T3a.3 previous-policy/acceptance-source controls | C22a | Removed scope/config/checker cannot erase prior coverage, initial-contract provenance and approved acceptance changes |
| C23a | T3a.4 generated facts | C22b | Stale bytes rejected, scratch regeneration/protected apply, mutation-free check |
| C23b | T3a.5 docs/term context/rule relocation | C23a | Broken pointers, within-context duplicate, cross-context valid, one authoritative rule after move |
| C24a | T3a.6 standalone generation/freshness | C23b | Same source validators/schemas, generated checker current, no skill dependency |
| C24b | Rewritten T3a.6 clean-checkout execution | C24a | Different-root clean clone, fresh leaf execution, unchanged assessment, missing/shallow base and old-policy controls |
| C24c | T3a.7 maintenance guidance | C24b | Maintenance-only transcript, no interview/full audit |
| C25a | T4.1 install preview/copy/ownership | C24c | Isolated homes, source closure, no-op dry run, occupied-unowned collision and nested runtime failure |
| C25b | T4.1 update/uninstall/interruption | C25a | Edited/unowned preservation, obsolete-owned removal, accurate mixed version, resume |
| C25c | T4.1 links and OS executions | C25b | Owned symlink/junction only, target survives removal, recorded Linux execution under R27 |
| C26 | T4.2 current-agent invocation/loading | C25c | Fresh plain vs explicit sessions, observed load conditions, no router/support skill required |
| C27 | T4.3 final full paths/repeat/extension | C26 | Fresh complete installed paths, extension via public boundary/journey, clean-checkout evidence, fresh case selection |
| C28 | T5.1 examples/limits | C27 | Examples tied to recorded results, reproducible install/use, accurate actual test scope |
| C29 | T5.2 final evidence and manual release | C28, final release approval | Frozen-candidate release gate passes, measured cases or known issues, final delivery gate run, exact approved tag/release |

C0's "conflicts above" are the hosted-CI and release conflicts that the commissioning review listed, now resolved in this plan and the design.
Execute one slice at a time, as approved by the owner.
Listed prerequisites do not authorise parallel execution.
Keep root manifests, lockfiles, command dispatch, shared schemas, `SKILL.md`, `NOTICE`, the case registry and task progress under one integration owner.

## Progress

Tick each task when its "Done when" commands pass.

- Phase 0: Package contract
  - [x] T0.1 Create the repo skeleton
  - [x] T0.2 Create the skill skeleton
  - [x] T0.3 Pin upstream sources and start NOTICE
  - [x] T0.4 Build the shared script library
    - [x] C4a Target/path/scratch and result/argument contracts ([evidence](../tests/eval/results/tasks/T0.4.C4a.json))
    - [x] C4b Child commands and fingerprints ([evidence](../tests/eval/results/tasks/T0.4.C4b.json))
    - [x] C4c Minimal schema contract and real command wiring ([evidence](../tests/eval/results/tasks/T0.4.C4c.json))
  - [x] T0.5 Build the package check
    - [x] C5a Metadata/loading/resource closure ([evidence](../tests/eval/results/tasks/T0.5.C5a.json))
    - [x] C5b Script/import/step policy and rewritten T0.6 ([evidence](../tests/eval/results/tasks/T0.5.C5b.json))
  - [x] T0.6 Establish local validation and no-mistakes gate ([evidence](../tests/eval/results/tasks/T0.6.json))
- Phase 1: Intent and vision
  - [x] T1.1 Build the test fixtures
    - [x] C6a Isolated idea/clear-goals fixtures and builder ([evidence](../tests/eval/results/tasks/T1.1.json))
    - [x] C6bc Native stacks, boundary proofs and state variants ([evidence](../tests/eval/results/tasks/T1.1.json))
  - [x] T1.2 Build the evaluation runner and record the baseline
    - [x] C7a Acceptance registry and manual evaluation interface ([contract](evaluation.md), [evidence](../tests/eval/results/tasks/T1.2.json))
    - [x] C7b Current-host Codex adapter, fresh state and discovery isolation, resumed scripted answers and three human-scored real baselines ([contract](evaluation.md), [evidence](../tests/eval/results/tasks/T1.2.json))
    - [x] Automatic batch replies and aggregate ledger finalization: fake-host coverage runs two scenarios three times, verifies ordered replies and container cleanup, retains failed semantic grades in the rates, and keeps failed captures unpublished.
      See the [evaluation contract](evaluation.md#automatic-batches-and-ledger) for the current smoke set and scoring workflow.
  - [x] T1.3 Write the first `SKILL.md`: bounded checklists, inline safeguards and labelled unavailable tooling ([gap map](../tests/eval/results/gap-map.md), [evidence](../tests/eval/results/tasks/T1.3.json))
  - [x] T1.4 Bundle the interview and domain-language modules - C9a flattens decision rounds, the confirmed-intent rubric, glossary discovery and formats, and separate decision records. Registered packaging search and local checks are recorded in `tests/eval/results/tasks/T1.4.json`. AC-9 and AC-12 agent checks remain assigned to T1.7.
  - [x] T1.5 Adapt VISION and bundle the board assets ([evidence](../tests/eval/results/tasks/T1.5.json))
  - [x] T1.6 Build the VISION board launcher
    - [x] C10a (merged into C9b10a): runtime research/probe, exact nested pin and lock, local/gate setup and revision-bound board build ([partial evidence](../tests/eval/results/tasks/T1.6.json)).
    - [x] C10b: launch, verdict ingestion and resumed-review tests are implemented, with real complete-round verdict ingestion and approved scratch revision now observed in the [C11a prerequisite run](../tests/eval/results/intent-C11a/full-capture/summary.md).
  - [x] T1.7 Complete the intent and vision review - the [fresh scored intent checkpoint](../tests/eval/results/intent-C11a/full-capture/summary.md) records real board review, domain-only glossary, explicit approval of the saved revision and an unchanged non-Git workspace ([task evidence](../tests/eval/results/tasks/T1.7.json)).
    - [Phase 1 E2E observations](../tests/eval/results/phase1-check/summary.md) record the scenario and adapter fixes and the supported board attempt.
      The C11a prerequisite run completes the previously blocked board and scratch-approval evidence without claiming protected project creation.
- Phase 2: Audit and foundation
  - [x] T2.1 Write the research briefs and the citation check - five bounded read-only briefs, common report schema and exact-byte citation validation; [real discovery checkpoints](../tests/eval/results/discovery-C11a/summary.md) record sequential TypeScript/Python fallback and parallel subagent execution, checked citations, no-web limits and unchanged fixtures.
  - [x] T2.2 Build `inspect`. C11bc records read-only Git state, manifest hashes and prerequisite versions, with fixture fingerprint, missing-tool and unreadable-history tests in `tests/eval/results/tasks/T2.2.json`.
  - [x] T2.3 Build `inventory`. C11bc records equivalent document sources, absent kinds and scoped instruction candidates, with native fixtures and root, nested, local and ancestor cases in `tests/eval/results/tasks/T2.3.json`.
  - [x] T2.4 Build `measure` and `overlap`
    - C12 implements revision-bound byte sizes, change and co-change commits, rename lineage, reported lock/generated/declared-formatting exclusions and shared declared write and contract paths.
      Measurement follows merged ancestry with no fixed Git-output capture limit and excludes historical gitlink events.
      The supervisor-approved scope measures only endpoint files, following detected lineage back through renames to addition.
      The supervisor accepts merged deletion and unrelated path reuse as an attribution limitation: old-lifetime commits and co-change pairs can support the replacement's advisory signals, never violations, without changing the definition of a change.
      Generated-directory exclusions now derive from the shared discovery policy.
      Rename evidence respects the same path exclusions as frequency and co-change signals, while formatting-only exclusions retain rename evidence.
      The [command contract](command-contract.md#measure-and-overlap) owns schemas and glob semantics, and [T2.4 evidence](../tests/eval/results/tasks/T2.4.json) records earlier local checks and named fixture controls.
      C13 refreshed T2.4.json and all five C12 command-output artifacts from fresh runs against landed C12 revision fc953e2ea6a8990c92aa29fe820efe43740b0242.
      Injected Windows/macOS cases run on Linux, while real platform execution and complete agent acceptance remain unverified.
  - [x] T2.5 Build the findings schema and report
      C13 adds the complete findings schema, tested uniqueItems validation, source and selection joins, and scratch-only reports with one stage-specific readiness result.
      Current target, scope, intent and artifact fingerprints gate required outcomes, with verification blocked before decisions needed before ready.
      The [findings contract](command-contract.md#findings) owns audit and foundation inputs, examples and readiness limits.
      [T2.5 evidence](../tests/eval/results/tasks/T2.5.json) records local command controls for AC-8, AC-63 and AC-65, with real Windows/macOS and full agent acceptance still separate.
  - [x] T2.6 Build protected writes and resume state
    - C14a implements steps 1-3: change-set and resume schemas, six mechanical operations with complete reviewed bytes, digest-bound selections and resolved scope, and `apply --plan <file> --dry-run`.
      The complete suite is registered as `npm test -- --task T2.6`; its task evidence is `tests/eval/results/tasks/T2.6.json`.
    - C14b implements steps 4-9: protected writes, flushed originals and journal, per-file atomic replacement, hash-derived resume and repeat, `state show`, selected delete and reviewed whole-file replacement.
      Tests inject failures before replacement and process exits after replacement and before journal completion, plus journal I/O failure, filesystem limits, dirty-user conflicts and T2.5 report application.
      Real Windows/macOS execution remains captain checklist evidence, and affected checks can now run through C15a's explicit check plans.
  - [x] T2.7 Build verification capture and live probes
    - C15a implements steps 1-3, 6-7 and the check-plan portion of step 8: acceptance-source schema and pointers, argument-array command capture, input freshness, explicit user-journey coverage and prior-state bug/refactor prerequisites.
      `npm test -- --task T2.7` covers passing units with a failing ts-shop journey, required failure/skip/cancellation/timeout, changed-input blocking, and protective refactor evidence before structural edits plus compatibility afterward.
      The [task evidence](../tests/eval/results/tasks/T2.7.json) records execution for the complete task.
      The [check-plan contract](command-contract.md#check-plans-and-capture) owns the interface, before/after snapshot rules, scope exclusions and local evidence limits.
    - C15b implements steps 4-5 and the probe-record portion of step 8: schema-defined live captures, matching command/endpoint/environment pairs, freshness checks and approval bound to each side-effecting call.
      `npm test -- --task T2.7` also covers missing and mismatched probes, unavailable reasons and the ts-shop live stand-in disagreement despite passing mocked units.
      Real Windows/macOS execution and full agent acceptance remain separate evidence.
  - [x] T2.8 Complete the existing-repo audit and apply path
    - C17 connects inspect, inventory, cited research, evidence summary, conditional questions, findings, selection, protected apply, native check capture and the reviewed audit record.
      `npm test -- --task T2.8` registers the command integration, evaluation controls and package check suites.
      The integration preserves distinct scoped and local instructions, dirty user work and the native quote journey through a selected root instruction delete and audit-record apply, then refreshes stale final evidence.
      Four real isolated Codex scenarios cover audit-before-interview, clear-goals loading, different TypeScript/Python recommendations and a reviewed two-line candidate delta against an existing approved vision.
      [Checkpoint evidence](../tests/eval/results/foundation-C17/summary.md) distinguishes the scripted candidate review from blocked board interaction and exact-revision approval.
      [Task evidence](../tests/eval/results/tasks/T2.8.json) records final local validation.
      See the [README skills table](../README.md#use-with-your-agent) for current enforcement and maintenance availability; T4.3 owns the completed-package extension proof.
  - [x] T2.9 Complete protected new-project creation - versioned reviewed destination/scaffold/command plans reuse the protected-write engine, with scratch exact diffs, no-write validation, directory/file/Git journals and interruption recovery.
    The registered command suite covers collisions, user edits, partial writes and interrupted commands.
    The [foundation checkpoint](../tests/eval/results/foundation-C18/summary.md) records real board verdicts, exact vision/scaffold approvals, the Chromium Rice/reload journey and an unchanged ambiguous-idea workspace.
    The generated full native check failed and remains unverified with the created project kept; its scratch-verified one-line test correction is diagnosis only.
    Skill-quality observation: the agent did not run and repair its own native tests before finishing the scaffold proposal.
    This slice adds no corrective skill guidance for that observation.
    [Task evidence](../tests/eval/results/tasks/T2.9.json) records final local checks and platform limitations; see the [README skills table](../README.md#use-with-your-agent) for current enforcement and maintenance availability.
  - [x] T2.10 Add the `/verification correct` mode (after T3.3) - a five-step checklist and the constraint reference's evidence, diagnostic, proof and repeat rules, with no new script.
    The correct-mode scenario is defined and its evaluation stays deferred, so AC-76 to AC-78 keep planned procedures.
    The fast-feedback fixtures and scenarios add AC-118 to AC-121: AC-118 passes in `tests/scripts/verification-constraints.test.ts`, and AC-119 to AC-121 keep planned procedures.
  - [x] T2.11 Add the `/plan` skill (after T2.10) - a ninth user-started skill that writes and checks one implementation plan from an approved design and never executes it, with `plan check`, its schema and references.
    The plan scenarios are defined and their evaluations stay deferred, so AC-79, AC-80, AC-81 and AC-83 keep planned procedures; AC-82 is covered by `tests/scripts/plan.test.ts`.
  - [x] T2.12 Take the design as input to the setup skills and wire `/plan` into the checklists (after T2.11) - one sentence in each of four new-idea skills and `/plan` last in both repo-audit checklists.
    Design-as-input and checklist-order scenarios are defined with the required prerequisites; evaluations stay deferred, so AC-84 to AC-87 keep planned procedures.
    AC-88 is covered by `tests/scripts/repo-audit-overview.test.ts`, which installs the skill through the public installer and checks both checklist orders in the final host prompt.
  - [x] T2.13 Add the `/formal-verification` skill (after T2.12) - a tenth user-started skill that proves one stated property by model checking and leaves a `formal-<target>` suite, with `formal scaffold`, `formal check`, the generalised coverage gate, the `/maintenance sweep` and `/architecture` wiring, and the `formal-charge-once` fixture pair as its proof input.
    The skill's scenario evaluations are deferred, so AC-89, AC-90, AC-96, AC-98, AC-99 and AC-100 keep planned procedures; AC-91, AC-92, AC-95 and AC-97 are covered by `tests/scripts/formal.test.ts`.
    AC-93 and AC-94 first ran against a pinned TLC jar, as the [proof record](../tests/eval/results/tasks/T2.13.formal-proof.md) shows; since the [Everystate amendment](design.md#everystate-amendment-2026-12-17) they run in every test run and fail when the checker is absent.
    The Kani recipe has no executed evidence: the build environment has no Rust toolchain.
  - [x] T2.14 Add the `how`, `why` and `teach` skills (after T2.13) - three user-started skills that explain a codebase from cited evidence and write nothing, with `/architecture` sharing the why-evidence reference.
    The skills' scenario evaluations are deferred, so AC-102, AC-103 and AC-104 keep planned procedures; AC-101 and AC-105 are covered by `tests/scripts/research-skills.test.ts`.
  - [x] T2.15 Add the `recall` skill (after T2.14) - a user-started skill that summarises prior context from the project's local Claude Code and Codex transcripts, read-only, with its output in scratch.
    The skill's scenario evaluation is deferred, so AC-108 keeps a planned procedure; AC-106 and AC-107 are covered by `tests/scripts/recall.test.ts`.
  - [x] T2.16 Add the `prototype` skill (after T2.15) - a user-started skill that builds two or three throwaway variants in scratch clones, drives and measures each with the project's verification kit, and reports the evidence and a recommendation without writing to the repo.
    The skill's scenario evaluation is deferred, so AC-111 keeps a planned procedure; AC-109 and AC-110 are covered by `tests/scripts/prototype.test.ts`.
  - [x] T2.17 Add optional model-checker charts to formal verification - unchanged pinned compiler, local Mermaid output and reader-word guidance, gated by the suite and tool checks.
    AC-112 to AC-114 run in every test run since the [Everystate amendment](design.md#everystate-amendment-2026-12-17); the original evidence, recorded before it, is in `tests/eval/results/tasks/T2.17.json`.
  - [x] T2.18 Add the `readme` skill (after T2.17) - a user-started skill that creates or audits a project's `README.md` against a structure guide, a checklist for findability, scannability and agent readability, a leave-out list and a cold-start test, and writes only the README the author approves.
    The skill's scenario evaluation is deferred, so AC-117 keeps a planned procedure; AC-115 and AC-116 are covered by `tests/scripts/readme.test.ts`.
  - [x] T2.19 Add the `no-mistakes-tuning` skill (after T2.18) - a user-started skill that proposes a balanced no-mistakes review profile from the repo and its run history, explains every value and writes only the approved `.no-mistakes.yaml`.
    The skill's scenario evaluation is deferred, so AC-124 keeps a planned procedure; AC-122 and AC-123 are covered by `tests/scripts/no-mistakes-tuning.test.ts`.
- Phase 3: Enforcement
  - [x] T3.1 Write the enforcement and architecture references (before T2.8)
    - C16 supplies the early enforcement and architecture references, reviewed against both ts-shop and py-ledger using the [relevance rubric](../tests/eval/results/tasks/T3.1.verification.md).
      The checkpoint's package check and routing searches are recorded in [task evidence](../tests/eval/results/tasks/T3.1.json); current T3.1 suite selection follows the [delivery gate](#delivery-gate).
      This checkpoint claims useful references only.
      C19 adds rule-proof usage, equivalent-resolution coverage limits and debt baseline guidance after native proof in both stacks.
  - [x] T3.2 Build `rule-proof`
    - C19 proves clean public imports and permitted direction, plus independently seeded private, alias/equivalent bridge and cycle violations using the researched TypeScript resolver and Python AST tools.
      `npm test -- --task T3.2` also covers failed clean setup, missing tools, failed versions, wrong diagnostics, passing violations, timeouts and invalid selection.
      [Task evidence](../tests/eval/results/tasks/T3.2.json) retains full-suite native versions, clean controls and independently seeded diagnostics with AC-52, AC-60 and AC-66 links.
  - [x] T3.3 Build debt baseline handling
    - Neither researched fixture tool has a native baseline feature; C19 supplies the baseline schema and `baseline check` with visible retained debt, new-debt rejection, fixed-entry removal and one-entry growth only for a selected unresolved debt finding.
      `npm test -- --task T3.3` covers unauthorized refresh, selection, scope and metadata boundaries and no partial refresh writes.
      [Task evidence](../tests/eval/results/tasks/T3.3.json) retains full-suite baseline checks and the AC-67 link, with Linux-only execution and native-analysis limitations.
      Real Windows and macOS execution remains captain checklist evidence.
  - [x] T3.4 Integrate scoped checks with the maintained local command
    - C20 integrates selected checks through protected `apply` edits with explicit `checkIntegration` command paths and rejects failure-masking selected commands before writes.
      Unrelated reviewed edits and sibling scripts pass through unchanged; selected CI edits use the JSON subset of YAML, retaining the Node-built-ins-only runtime and sole `lavish-axi` runtime dependency.
      The bounded validator rejects control syntax within selected arguments and known shell-dispatch modes, while preserving top-level `&&` chains; identical maintained-command disposable controls establish enforcement.
      `npm test -- --task T3.4` runs the identical `npm run check` in valid and seeded disposable `ts-shop` copies, after selected initial documented debt, with exits 0 and 1 and a permitted core import under the web-scoped rule.
      Individual native rules still run against the clean T1.1 variants.
      [Task evidence](../tests/eval/results/tasks/T3.4.json) records the local control procedures and attachment status; hosted CI adapters remain unverified and real Windows/macOS execution remains captain checklist evidence.
    - The end-of-Phase-3 validation reran the native rule-proof, debt baseline and maintained-command procedures in disposable fixtures: all 37 checks passed with TypeScript 5.9.3 and Python 3.12.3.
      Clean public imports and permitted direction passed, each private/alias/cycle seed failed, baseline debt stayed visible with unauthorized growth rejected and fixed entries removed, and the identical maintained command returned 0/1 for valid/seeded copies while permitting the core import.
      README incorrectly described maintained enforcement as pending after C20; the validation corrected that availability statement without changing executable behavior.
      The [T3.4 record](../tests/eval/results/tasks/T3.4.json) owns attached counts, environment and input binding; current attachment rules follow the [task evidence contract](#task-evidence-contract).
- Phase 3a: Maintenance
  - [x] T3a.1 Define the project contract
    - C21 adds the installed `schemas/project.schema.json` version 1 and `contract validate` with explicit `--contract`, defaulting to `.bstack/project.json`.
      The contract stores document, rule and acceptance pointers, scope relationships, leaf command objects and generator inputs/outputs, without copied standards or glossary text.
      Public-command tests reject invalid versions, missing and mis-cased sources, duplicate IDs, unknown references, escaping or unsupported paths, shell strings and direct or package-script aggregate recursion.
      Existing discovered native configs do not express these relationships; unsupported formats require a reviewed standalone contract rather than a lossy adapter.
      Final gate evidence attaches to `tests/eval/results/tasks/T3a.1.json` using the task evidence contract.
  - [x] T3a.2 Build `evidence collect`
    - C21 collects live committed endpoint differences, staged, unstaged and new paths, retaining both sides of detected renames and all deletions.
      It resolves and records the exact base commit, records an explicit empty tree before the first commit, and blocks unavailable bases with full-history fetch prerequisites for shallow clones.
      Contract scopes map document candidates with unmapped impact assessments preserved in a scratch skeleton.
      Public-command tests cover all change categories, literal filenames, scope case and globstar matching, absent bases, shallow history and fresh recomputation after edits.
      Final gate evidence attaches to `tests/eval/results/tasks/T3a.2.json` with AC-19 and AC-20 links.
      Collection is not semantic assessment or readiness validation; T3a.3 consumes the shared live Git inventory.
      Execution is local Linux; real Windows/macOS execution remains captain checklist evidence.
  - [x] T3a.3 Build `evidence validate`
    - C22a adds versioned substantive assessments and recomputes the complete live inventory and previous/proposed document candidates.
      Each assessment names changed behaviour, source excerpts, impact reasons and dependent work; meaningful before/after excerpts are required for updated documents.
      Review fingerprints cover substantive assessments and relevant file bytes while excluding top-level derived fingerprints, execution references and the assessment file's raw bytes.
      Required previous/proposed leaf checks consume current `run-checks` captures, and unresolved decisions remain blocked regardless of passing checks.
      Prior policy is read from the comparison commit, including a moved config; removed scopes, checks and documents cannot erase coverage.
      Initial contracts require a selected foundation finding, unsupported prior versions name a migration prerequisite, and acceptance replacements require separately cited approval of the old and new cases.
      Public-command controls cover forged incomplete inventories, missing impact inputs, stale code/reasons/acceptance/checkers, cosmetic document deltas and stable completed review bindings.
      Final full-suite evidence attaches to `tests/eval/results/tasks/T3a.3.json` and names the last implementation commit.
      Semantic agreement and owner approval authenticity require the project's selected reviewer; local scratch captures are not portable attestations.
  - [x] T3a.4 Build generated-fact freshness checks
    - The [generated-facts command contract](command-contract.md#generated-facts) owns marker validation, exact-byte comparison, transient-write detection and reviewed scratch regeneration.
      Public-command tests prove stale bytes fail, reviewed regeneration passes, surrounding bytes survive and read-only violations fail.
      Final full-suite evidence attaches to `tests/eval/results/tasks/T3a.4.json` with AC-18 linked to the regeneration journey.
      Local Linux execution does not establish real Windows/macOS execution.
  - [x] T3a.5 Build document reference checks
    - The [document-reference contract](command-contract.md#document-references) owns registered path and local link checks, glossary formats and explicit context identities.
      Public-command tests prove duplicate terms fail within a context, including across files, while the same word in different contexts passes.
      Unsupported formats and unsupported fragment rendering produce coverage limits without target writes.
      Paired reviewed `move-rule` edits preserve one unchanged rule and one exact link, using an existing selected authority where available.
      Both edits and their final link are validated before protected writes; missing pairs, ambiguous anchors, duplicate rules and changed preconditions leave both files intact.
      Task evidence attaches to `tests/eval/results/tasks/T3a.5.json`; registered agent acceptance procedures remain separate from these mechanical checks.
      See C24b below for clean-checkout execution evidence.
  - [x] T3a.6 Build and prove the standalone checker in a clean checkout
    - [x] C24a Standalone generation and freshness (steps 1 and 2)
      - The [generation contract](command-contract.md#standalone-checker-generation) owns deterministic bundling, embedded schemas and build identity, mutation-free freshness checks, scratch regeneration and selected-plan installation.
        `npm run check` rejects stale generated bytes.
        `npm test -- --task C24a` proves portable shared validators, exact installation and preservation of copies changed after review.
        Full-suite evidence attaches to `tests/eval/results/tasks/C24a.json`.
        This slice does not establish AC-24 clean-checkout execution or fresh leaf-check results; those belong to C24b below.
    - [x] C24b Clean-checkout execution (steps 3 through 7, with no selected hosted CI)
      - The [execution contract](command-contract.md#standalone-checker-execution) owns explicit inputs, preflight, current leaf execution, portable committed review and previous-policy comparison.
        `npm test -- --task T3a.6` proves a different-root clone with an isolated home and cache, no skill or dependencies, one fresh leaf and unchanged committed assessment bytes.
        Missing review, stale documents, failed checks, earlier success, recursive leaves and a shallow missing base cannot pass; the documented fetch restores the shallow positive control.
        An extracted prior checker rejects a deleted contract even when the proposed checker returns success.
        Full-suite evidence attaches to `tests/eval/results/tasks/C24b.json`.
        Hosted CI behavior remains unverified; maintenance guidance is documented in C24c below.
  - [x] T3a.7 Write the maintenance reference
    - C24c supplies the [maintenance procedure](../skills/maintenance/references/maintenance-contract.md) for final change collection, substantive document and unmapped-path assessments, owner decisions, local captures and standalone clean-checkout validation.
      Routine maintenance reuses approved sources without repeating the interview or full audit, and returns evidence to the project's selected delivery gate without assuming hosted CI.
      The `ts-shop` with-mode fake host executes the collection, review binding and local/clean standalone flows while preserving and reporting the existing failed checkout journey.
      `npm test -- --task T3a.7` includes that isolated procedure and the standalone checker controls; [C24c evidence](../tests/eval/results/tasks/C24c.json) records the full Phase 3a fake-only suite.
      Fake-host execution does not establish real-model semantic judgement or AC-23 final agent acceptance; T4.3 owns the fresh final transcript.
      See Phase 4 below for installation progress; release remains pending.
- Phase 4: Installation
  - [x] T4.1 Build the installer
    - [x] C25a Install preview, copy and ownership
      - `node install/install.mjs` supports explicit user/project scope and Claude/agents/all destinations, source closure and prerequisite checks, mutation-free preview, staged locked runtime installation, package validation and recoverable activation.
        Exact authored-file SHA-256 ownership lives outside each installed skill, and the created runtime directory is recorded separately.
        `npm test -- --task C25a` verifies isolated homes/projects, complete copy validation, no-op repeat, unowned collision preservation, source failures and nested npm installation failure with a preserved stage and journal.
        [C25a evidence](../tests/eval/results/tasks/C25a.json) binds the final full suite.
        C25b below completes updates, uninstall and interrupted-run completion, while link mode and real OS acceptance remain C25c work.
        AC-73 lifecycle coverage and AC-74 acceptance are completed by C25b/C25c below, and current-agent loading remains T4.2 work.
    - [x] C25b Copy update, uninstall and interruption
      - Updates replace unchanged owned files and remove unchanged obsolete files, preserving edited and unowned content with concrete diffs and hash-bound replacement decisions.
        Noninteractive conflicts return blocked with actual file hashes, per-file version provenance and mixed ownership, and explicit replacements retain backups.
        Uninstall removes unchanged ownership and the created runtime, reports retained paths and preserves edited ownership for explicit later cleanup.
        Recovery verifies actual hashes across first-copy activation, per-file update/removal and runtime rename boundaries.
        `npm test -- --task C25b` uses disposable homes/projects and locally packed fake runtimes, including runtime failure and retry.
        [C25b evidence](../tests/eval/results/tasks/C25b.json) requires a fresh final-input full-suite capture and attachment after the lifecycle fixes settle.
        Link lifecycle and owner-amended Linux acceptance are C25c work, and current-agent loading remains C26 work.
    - [x] C25c Links and operating-system execution evidence
      - Link installation prepares the pinned source runtime before activating a symlink or Windows junction.
        Preview declares that source mutation, repeats verify the same link and target, and updates explicitly record a developer checkout in link mode.
        Removal unlinks only the owned directory entry, retaining the target and its runtime, edits and unrelated content.
        Isolated tests cover copy/link lifecycle, changed and replaced links, failed runtime preparation and interruption boundaries.
        [C25c evidence](../tests/eval/results/tasks/C25c.json) records the 29-test Node 26 lifecycle supplement and requires final-input Node 24 full-suite capture through the existing validator.
        The [OS execution record](C25c-operating-systems.md) documents the owner's 2026-10-10 ruling, "only linux is good", and concrete lifecycle commands and preservation observations.
        R27 accepts Linux-only evidence for C25c/AC-74; Windows and macOS execution remains unverified and outside the support/acceptance scope, with no remaining OS gate.
        The final Node 24 full suite includes mixed copy/link removal and retained-stage recovery repairs; the Node 26 supplement retains its historical source provenance.
        Current-agent loading remains C26 and real-model acceptance remains C27.
  - [x] T4.2 Run the basic tests in the current agent
    - [C26 current-host observations](../tests/eval/results/invocation-C26/summary.md#fresh-paired-validation-on-current-bytes) retain the fresh plain and explicit installed sessions on current corrected skill bytes, plus historical attempts and telemetry limitations.
      [Task evidence](../tests/eval/results/tasks/C26.json) owns the final settled-source full-suite capture and validator attachment on the published inputs, as specified in the checkpoint.
      C27 retains final full-path acceptance.
  - [x] T4.3 Prove both complete paths and a representative extension
    - [C27 final evidence](../tests/eval/results/full-path-C27/summary.md) records both complete installed paths, preservation on repeated audit, a skill-free extension through approved public interfaces and bounded maintenance, with fresh scored transcripts and clean-checkout artifacts.
      [Task evidence](../tests/eval/results/tasks/C27.json) owns the settled-source full-suite capture and validator attachment.
- Phase 5: Release
  - [x] T5.1 Write worked examples and limitations
  - [ ] T5.2 Final evaluation and release
    - [x] Repeated-run release gate and scenario tiers ([evidence](../tests/eval/results/tasks/evalr-pr08.json)); real evaluation and calibration remain deferred

## Phase 0: Package contract

Phase evidence from the design: no missing local references or undeclared runtime dependencies.

### T0.1 Create the repo skeleton

**Depends on:** none.

**Inputs and outputs:** Approved repo destination and design source -> skeleton, lockfile, test runner and task record format.

**Verification:** `npm ci` and `npm test`.

**Read:** design "Summary" and "Installation and host contract".

**Steps**

1. Work in the existing public repo `knowttl/bstack`.
   Add no workflow files.
2. Add the MIT licence file, a short README and `.gitignore` for dependencies, scratch outputs and OS files.
3. Add the root package manifest with Node >=24 and scripts `check`, `test` and `eval`.
4. Generate and commit the root `package-lock.json` before any `npm ci` check.
5. Write `scripts/test.ts` to discover only `*.test.ts` under `tests/scripts/` and `tests/package-check/`.
   Sort paths and pass explicit file arguments to `node --test`.
   Never discover tests inside fixture sources, installed dependencies or evaluation workspaces.
   Fail when the selected suite has no tests.
   Support `--task <id>` to select that task's registered suites.
6. Add meaningful bootstrap tests for test-discovery exclusions, task selection and empty-suite rejection.
   Let `npm ci` enforce manifest and lockfile consistency rather than restating package declarations in a test.
7. Define the task evidence record from "Task evidence contract", with a versioned schema under `tests/eval/`.
8. Done in commissioning slice C0: the design and implementation plan are in `docs/`, with corrected relative links and recorded provenance.
   Preserve the original personal-repo copies as migration references until the owner chooses their retirement.
9. Write a short `AGENTS.md` with pointers to the design, implementation plan and supported check commands.

**Done when**

- `node --version` reports 24 or later.
- `npm ci` and `npm test` exit 0 with the bootstrap test executed.
- A deliberately failing test inside a fixture source is excluded from the bstack test run.
- The copied documents' local links resolve and the local Git history contains the skeleton commit.

The earlier `node --test tests/` command failed in a Windows Node `v24.16.0` probe.
Use the explicit-file runner above rather than passing a directory as a test file.
[npm documents that `npm ci` requires a lockfile](https://docs.npmjs.com/cli/v11/commands/npm-ci/).

### T0.2 Create the skill skeleton

**Depends on:** T0.1.

**Inputs and outputs:** Design host and loading contract -> skill skeleton and command help.

**Verification:** `npm test`.

**Read:** design "Load only what each step needs", "How repo-audit itself is written" and the host table under "Installation and host contract".

**Steps**

1. Create `skills/repo-audit/SKILL.md` with frontmatter `name: repo-audit`, a one-line `description` for a human, and `disable-model-invocation: true`.
2. Write the body as headings only: Scope, New-idea path checklist, Existing-repo path checklist, Verification rules, Write rules, Load when.
   Add the "load when" table from the design with the eight reference files.
3. Create each of the eight reference files with a title and a one-line purpose.
4. Create `agents/openai.yaml` with `policy.allow_implicit_invocation: false`.
5. Create `scripts/repo-audit.mjs`.
   With no arguments, it prints the list of commands and exits 3.

**Done when**

- `node skills/repo-audit/scripts/repo-audit.mjs` prints the command list and exits 3.
- Every file the "load when" table names exists.

### T0.3 Pin upstream sources and start NOTICE

**Depends on:** T0.2.

**Inputs and outputs:** Pinned source list -> fetched raw sources, manifest and NOTICE.

**Verification:** `node upstream/fetch.ts --check` and `npm test`.

**Read:** design "Bundled sources and runtime" and "Evidence and limitations".

**Steps**

1. Write `upstream/sources.json`.
   Each entry has a source name, repo URL, pinned commit and the list of files to copy.
   Start with these pins from the design:
   - `mattpocock/skills` at `6fd947921b935b7e1e69293a200400f0fdd5c15f`: grill-me, grilling, grill-with-docs, domain-modeling (with GLOSSARY-FORMAT and ADR-FORMAT), setup-matt-pocock-skills/domain.md, codebase-design, improve-codebase-architecture, code-review, retro, writing-for-agents.
   - `kunchenguid/vision` at `7a20c38181151ec67efdf8fa2cb03a60123a7b83`: `skills/vision/SKILL.md` and `skills/vision/assets/`.
   - `cursor/plugins` (pstack): use the reviewed pin and file inventory in [`upstream/sources.json`](../upstream/sources.json).
   - `kunchenguid/kun` at `1b2a9c7dd4b2b33eb7161399d7893c39048213be`: `ENTRY.md`.
2. Write `upstream/fetch.ts`.
   It downloads each listed file at its pinned commit from `raw.githubusercontent.com` into `upstream/<source>/`, and fails if a file is missing.
3. Run it and commit the raw copies.
4. Recheck that each pstack file the design cites exists at the pin.
   If one moved, pin the commit that has it and update the design's links.
5. Start `NOTICE` with one table: source, pinned commit, files adapted, what changed.
   Rows fill in as later tasks adapt files.

**Done when**

- `node upstream/fetch.ts --check` exits 0 and reports every listed file present at its pin.
- `NOTICE` lists every source in `sources.json`.

### T0.4 Build the shared script library

**Depends on:** T0.3.

**Inputs and outputs:** Shared contracts -> library, command grammar and valid/invalid input fixtures.

**Verification:** `npm test -- --task T0.4`.

**Read:** design "Script contract" and this plan's "Shared command and input contracts".

**Steps**

1. Write `docs/command-contract.md`, defining the shared contracts without repeating command help in `SKILL.md`.
2. Build `args.mjs`, `result.mjs`, `repo.mjs`, `paths.mjs`, `run.mjs`, `fingerprint.mjs` and `scratch.mjs` in `runtime/scripts/lib/`.
3. Implement target resolution for Git repos and draft-only workspaces as separate modes.
   Resolve the nearest existing parent when validating a new file path, then reject resolved links outside the target.
4. Build `schema.mjs` with the explicitly supported JSON Schema keywords used by the package.
   Validate schema definitions as well as data, and reject unsupported keywords instead of ignoring them.
5. Implement the shared child-command contract, including the Windows npm adapter, timeouts and cancellation.
6. Wire commands from `runtime/scripts/commands/` through the [command dispatch contract](command-contract.md#command-dispatch), including command-specific help without resolving a target.
7. Test helpers through a small public test command, using valid and invalid input files in `tests/inputs/`.

**Done when**

- The task suite covers unknown options, missing targets, a non-Git workspace and a Git repo with no commits.
- Traversal, escaping links and a new path under an escaping parent are refused before a write.
- Unsupported schema keywords and invalid inputs fail with their named problems.
- Child-process tests preserve literal arguments, run npm on Windows, and report timeout and cancellation as non-passing.

### T0.5 Build the package check

**Depends on:** T0.4.

**Inputs and outputs:** Skill skeleton and package rules -> package validator and seeded failures.

**Verification:** `npm run check` and `npm test -- --task T0.5`.

**Read:** design "Load only what each step needs" (rules for loading), "How repo-audit itself is written" and step 3 of "Implementation steps".

**Steps**

1. Write `scripts/check-package.mjs --skill <folder>`.
   See the [package check contract](command-contract.md#package-check) for the current default scope.
   Check authored package resources, excluding installed dependency contents and local runtime caches.
   Report every problem before exiting.
   It fails on:
   - A local link or path in any skill file that does not exist.
   - A script import that is neither a Node built-in nor declared in the skill's `package.json`.
   - A file in `references/` that the "load when" table does not list.
   - A reference file that links to another reference file.
   - A `SKILL.md` body over 500 lines.
   - A reference file over 100 lines without a table of contents in its first 20 lines.
   - A description that fails the mechanical capability and request checks or is over 1024 characters.
   - A `SKILL.md` that does not end with a suggestion naming a bstack skill that exists.
   - A `### Step` heading in `SKILL.md` with no `Done when:` line before the next heading.
   - A lint config file, lint preset or list of language tools in the skill folder (design "Language-agnostic by design").
   Use a short deny list of config file names and tool names, and keep it in the check script, not the skill.
2. Add one seeded broken copy of a minimal skill folder per rule in `tests/package-check/`.
   Each must fail with its rule code.
3. Wire `npm run check` to run the check on the real skill.

**Done when**

- `npm run check` exits 0 on the skeleton.
- `npm test` shows each seeded folder failing with its expected rule code.

**Covers:** AC-41, AC-44, AC-45, AC-47.

### T0.6 Establish local validation and no-mistakes gate

**Depends on:** T0.5.

**Inputs and outputs:** Root lockfile and passing local checks -> recorded local Node 24 and Node 26 runs and the no-mistakes gate.

**Verification:** `npm ci --ignore-scripts`, `npm run check` and `npm test` on local Node 24 and Node 26, then the slice's no-mistakes run.

**Read:** design "Commissioning decisions (2026-10-07)", "Build order and release proof" and the Node version default.

**Steps**

1. Check the Node release schedule at nodejs.org and confirm which majors are in LTS.
   Update the Node row in "Defaults this plan sets" if it changed.
2. Run `npm ci --ignore-scripts`, `npm run check` and `npm test` on local Node 24 and on local Node 26.
   Record each command, the full Node version, the OS, the exit code and the output, using the task evidence contract.
3. Confirm that `.no-mistakes.yaml` declares `no_ci: true` and covers the same validation as the local runs without repeating dependency installation or test suites.
   Include T0.5's distinct package check rather than assuming `npm test` covers it.
   Gate the slice through no-mistakes.
4. Add no `.github/workflows/` file and no hosted matrix.
5. No gate command may ignore a failure, for example with `|| true`.

**Done when**

- The Node 24 and Node 26 runs exit 0 with recorded evidence.
- The slice passes the no-mistakes gate with no CI, and the repo has no GitHub Actions workflow.
- The record states that these runs do not prove support on another operating system.

These runs replace the earlier recorded GitHub matrix as commissioning evidence (design "Commissioning decisions (2026-10-07)").
From T1.6 onward, the nested skill runtime joins this local and gate path, as T1.6 defines.

## Phase 1: Intent and vision

Phase evidence from the design: a new idea reaches an approved vision draft and resolved vocabulary in scratch, without project writes.

### T1.1 Build the test fixtures

**Depends on:** T0.1 and T0.4.

**Inputs and outputs:** Design acceptance sources -> isolated repo and non-Git fixtures with sanity checks.

**Verification:** `node tests/fixtures/build.ts --all` and `npm test -- --task T1.1`.

**Read:** design "Acceptance cases" and "Language-agnostic by design".

**Steps**

1. Write `tests/fixtures/build.ts`.
   For repo fixtures, copy sources into a temporary folder, initialise Git and replay the declared history.
   For idea fixtures, copy the brief without initialising Git.
   Set fixture-local Git identity and disable signing, without changing global Git configuration.
   Print the folder path and fixture kind.
2. Create these fixture sources.
   Each has a `FIXTURE.md` that lists its seeded problems and the acceptance cases it serves.
   - `new-idea/`: a non-Git workspace with only `brief.md` and no unresolved stack decision.
   - `ambiguous-idea/`: a non-Git workspace whose brief contains one unresolved decision that changes the stack.
   - `ts-shop/`: a TypeScript npm workspace with two packages, `web` and `core`.
   Seed these problems:
     - A UI file that imports the database adapter directly.
     - One file that mixes routes, pricing rules and persistence.
     - An import cycle.
     - A `tsconfig` path alias that bypasses the public interface.
     - A private import and a valid public import for boundary proof.
     - A `CLAUDE.md` that only imports `AGENTS.md`.
     - A `DESIGN.md` principle that says the UI never touches storage.
     - A glossary term with two meanings.
     - Passing unit tests with a failing end-to-end user journey.
     - A mock of an HTTP service that disagrees with a small local server.
     The server stands in for the real service.
   - `py-ledger/`: a Python package with `pyproject.toml` and a lint config.
   Seed a large but cohesive module that must not be flagged, a thin startup file that imports many modules, an import of another module's private `_internal` file, and a `CONTRIBUTING.md` that holds the standards instead of a `CODING_STANDARDS.md`.
   - `clear-goals/`: a small repo with an approved `VISION.md`, a `DESIGN.md`, a glossary and no open decisions.
3. Add clean rule-proof variants for both language stacks.
   Each has valid public imports and independently switchable seeds for private imports, aliases and cycles.
   The Python stack uses its own import mechanisms for the equivalent bypass.
   Valid variants must pass before injecting a violation.
   Keep unrelated debt out of rule-proof variants.
4. Add fixture variants for dirty work, refactors, contract removal, shallow history and installer collisions.
5. Give each fixture a `sanity` script that proves its seeds are present, for example that the `ts-shop` unit tests pass and its end-to-end check fails.
6. Give each native-stack fixture its own lockfile or pinned setup command and declare its native runtime requirements, such as the TypeScript and Python versions its sanity checks need.
   Keep those native development dependencies in the fixtures, not in the installed skill.
   A missing native tool is reported as blocked, rather than as a passing or skipped sanity check.

**Done when**

- `node tests/fixtures/build.ts --all` builds every fixture and each `sanity` script passes.
- Each native sanity check executes on its real native tools and confirms its valid and invalid seeds before any baseline run.

### T1.2 Build the evaluation runner and record the baseline

**Depends on:** T1.1 and T0.6.

**Inputs and outputs:** Fixtures and acceptance IDs -> adapters, registry, runner and baseline evidence.

**Verification:** `npm test -- --task T1.2` and `node scripts/acceptance.ts --check-registry, then baseline runs`.

**Read:** design "How repo-audit itself is written" (Testing), "Model-agnostic by design" and "Acceptance cases".

**Steps**

1. Define scenarios with a fixture, opening request, scripted user answers, checkpoint and yes-or-no checks tied to design acceptance IDs.
2. Define a host adapter JSON file with `{ executable, args, invocation, isolation }`.
   Remove the ambiguous `BSTACK_AGENT_CMD` shell string.
   The adapter uses the shared child-command object and documents how it creates a fresh session.
3. `eval --scenario <id> --mode without|with --stage <stage> --adapter <file>` creates a fresh fixture and isolated agent state.
   Record the skill discovery paths and verify the isolation before scoring.
   Follow the [evaluation isolation contract](evaluation.md#isolation-and-authentication) for without-skill discovery absence, scenario-owned skill staging and final-checkpoint installation through the release installer built in T4.1.
4. Ordinary `with` scenarios explicitly invoke the skill using the adapter's host-specific invocation.
   The implicit-invocation scenario installs the skill but sends only "audit this repo".
   Baseline runs use the equivalent user outcome request without the explicit skill command.
5. Deliver scripted answers through a host-supported conversation interface.
   When the host cannot support the interaction or isolation, switch to the documented manual procedure.
   Do not assume a one-shot stdin prompt can answer later questions.
6. For manual runs, print the fixture, request, answer script and checklist.
   Accept `eval score --run <id> --answers <file> --transcript <file>` to finish scoring explicitly.
   Missing answers or transcripts leave the run blocked, rather than waiting indefinitely or assuming success.
7. Save unique run IDs with timestamps, agent, model, OS, tool versions, fixture revision, stage, transcript and case results.
   Keep earlier checkpoint runs as history.
   Batch evidence counts every repetition on the frozen candidate and appends per-check rates after every run is scored.
   The legacy single-run selection backend remains only for archived evidence; T5.2 uses the repeated-run release gate.
   Baseline and with-skill runs use the same fixture revision, agent, model and scoring criteria.
   Score deterministic checks from artifacts, and identify human-scored checks by reviewer and transcript location.
8. Register every design acceptance ID in `tests/acceptance/cases.json` with its owner task, procedure, criterion source and evidence type.
   Implement `scripts/acceptance.ts --check-registry` for missing IDs, duplicate IDs, unknown tasks and invalid procedure definitions.
   It permits planned procedures whose implementation is pending, but never treats them as passed.
   Completed procedures must name an existing test or scenario and its evidence artifacts.
9. Add scenarios for a new idea, ambiguous idea, seeded existing repo, clear goals and implicit invocation.
   Add the maintenance and representative-extension scenarios before their owning tasks use them.
10. Run at least three realistic, comparable initial scenarios in `without` mode and record actual results, as the design requires.
    Keep every approved scenario, including those the baseline already passes.
    A passing baseline case stays in the evaluation and must still pass with the skill.
    There is no quota of observed failures.
    Never manufacture a failure, weaken a case or delete a requirement because the baseline passes.

**Done when**

- The runner's tests cover isolation, explicit versus implicit invocation, manual scoring and unique result paths.
- At least three realistic comparable scenarios each have a baseline transcript and scored results, including any that already pass.
- The acceptance registry names every design acceptance case with its planned procedure, without claiming pending evidence is complete.

### T1.3 Write the first `SKILL.md`

**Depends on:** T1.2.

**Inputs and outputs:** Observed baseline results and authoring rules -> bounded SKILL.md and gap map.

**Verification:** `npm run check`, then the baseline-to-guidance mapping review.

**Read:** design "repo-audit capability requirements" (all subsections), "How repo-audit itself is written" and the baseline failures from T1.2.

**Steps**

1. Write the scope section: what the skill does, what it refuses (unrelated product work, routing, delivery), and that an unclear scope must be resolved before any write.
2. Write both checklists the agent copies and ticks: the new-idea path and the existing-repo path.
   Each step uses the `### Step N:` format with a `Done when:` line.
3. Inline what every path needs: the review-before-apply rule, the write rule (only through `apply`), the verification rules from design "Verification requirements" including the live-probe rule, and the subagent rule with its fallback.
4. Keep all required hard guardrails and acceptance coverage.
   Remove redundant advice only after an ablation run passes the same cases without that advice.
   A passing baseline does not cancel an approved requirement.
5. State that the skill may edit `AGENTS.md` only through `apply`, after the user approves each change.

**Done when**

- `npm run check` passes.
- Every baseline failure from T1.2 maps to a sentence or step in `SKILL.md`.
Record the mapping in the T1.2 results folder as `gap-map.md`.

### T1.4 Bundle the interview and domain-language modules

**Depends on:** T1.3.

**Inputs and outputs:** Pinned interview and language procedures -> flattened reference files and NOTICE changes.

**Verification:** `npm run check`, then the external-skill-call search below.

**Read:** design "Establish the project intent", "Glossary requirements" and "Keep decisions separate".

**Steps**

1. Write `references/grilling.md` from upstream `grilling`, flattened so it needs no other file.
   Keep the decision-tree method: parent decisions first, a recommendation with each question, small rounds of independent questions.
2. Write `references/intent-interview.md` for the new-idea path.
   It lists what the interview establishes (design "Establish the project intent") and how to finish with a confirmed summary.
3. Write `references/domain-language.md` from upstream domain-modeling, the glossary format, domain document discovery and the ADR format.
   Include glossary rules: one concept per entry, contexts, no implementation detail, drafts until confirmed.
4. Replace every call to another skill with plain instructions.
   Remove host-specific tool names.
5. Add a `NOTICE` row for each adapted file.

**Done when**

- `npm run check` passes.
- A search of `skills/repo-audit/` for `Skill tool`, `invoke the` and upstream skill names as calls finds nothing.

**Covers:** AC-9, AC-12 (checked in T1.7).

### T1.5 Adapt VISION and bundle the board assets

**Depends on:** T1.4.

**Inputs and outputs:** Pinned VISION procedure and assets -> adapted reference, board template and NOTICE changes.

**Verification:** `npm run check`, then the recorded upstream asset diff.

**Read:** design "Establish VISION.md".

**Steps**

1. Write `references/vision.md` from upstream VISION.
   Add the new-idea evidence mode, where confirmed author decisions are the evidence.
   Replace the fixed proposal quota with "one proposal per real unresolved trade-off".
   Add the existing-vision rule: propose a reviewed change, never a competing vision.
2. Copy the board template and stylesheet into `assets/vision/` unchanged where possible.
   Record every change in `NOTICE`.

**Done when**

- `npm run check` passes.
- A diff of the board assets against `upstream/` shows only the changes `NOTICE` records.

### T1.6 Build the VISION board launcher

**Depends on:** T1.5.

**Inputs and outputs:** Board assets and live runtime probe -> pinned launcher, inputs and verdict tests.

**Verification:** `npm ci --omit=dev --prefix skills/vision` and `npm test -- --task T1.6, then the live board procedure`.

**Read:** design "Bundled sources and runtime".

**Steps**

1. Research `lavish-axi`: the package name, the current version, how to start it and how verdicts come back.
   Find out how a host with only a terminal gets verdicts back, for example by opening a local URL in a browser or by writing a verdict file.
   Record the findings in `docs/design.md` "Evidence and limitations".
2. Pin the exact version in `skills/vision/package.json` and commit the lockfile.
   Run `npm ci --omit=dev --prefix skills/vision` now, and add that setup step to the local validation and no-mistakes gate path from T0.6.
   Make the gate's nested setup conditional only until the nested manifest exists, then validate both lockfiles and the runtime closure.
   Prove the setup with a fresh disposable install that has no globally installed support skills.
   Add no workflow file.
   Record a live launcher probe before adapting outside runtime behaviour.
3. Add the `vision-board` command with three subcommands:
   - `build --draft <file> --proposals <file>` fills the template.
   Follow the [board build contract](command-contract.md#vision-board-build) for inputs and scratch metadata.
   Escape every inserted value for HTML and for any script context.
   Validate that card IDs are unique.
   - `launch` starts the board.
   On failure, it reports the missing prerequisite and the fix, and keeps the draft in scratch.
   - `verdicts` reads returned verdicts tied to a run and draft revision.
    Reject unknown, duplicate or missing card IDs and verdicts from an incompatible draft.
    Apply approved verdicts to a new draft in scratch and preserve the previous draft for resume.
    Follow the semantic editing boundary in the design's [VISION runtime section](design.md#vision-runtime-observation-c9b10a).
4. Test escaping with quotes, backticks, `<script>`, `&` and Unicode.
   Test a resumed review that reads an earlier run's verdicts.

**Done when**

- `npm test` passes the escaping and resume tests.
- A clean nested runtime install succeeds through the local and gate setup path.
- A manual run opens the board, returns a verdict and updates the matching proposal in the draft.
- A resumed review preserves prior decisions and rejects verdicts from a different draft revision.

**Covers:** AC-3.

### T1.7 Complete the intent and vision review

**Depends on:** T1.6.

**Inputs and outputs:** Non-Git idea fixtures and scripted answers -> approved scratch drafts and intent-stage evidence.

**Verification:** Intent-stage new-idea and ambiguous-idea procedures from T1.2.

**Read:** design "New-project path" and "Integration checkpoints" in this plan.

**Steps**

1. Complete only the intent and vision steps in `SKILL.md`: interview, glossary draft, vision draft, board review and confirmed summary.
2. Use a non-Git `--workspace` and keep every draft and verdict in scratch.
   Name the later protected-creation step, but do not run an unavailable `apply` command or write project files.
3. Run the new-idea and ambiguous-idea scenarios with `--stage intent`.
4. At an unresolved decision, stop dependent work and continue only work that cannot pre-empt that decision.

**Done when**

- The new-idea run has an approved vision draft and a glossary with a resolved term and no implementation detail.
- The ambiguous run records the blocked decision without choosing a stack.
- Both source workspaces remain unchanged and neither gains a Git repo.
- Records name the intent checkpoint, rather than claiming complete repo creation.

**Covers:** AC-2, AC-9, AC-12.
Final AC-1 evidence is collected in T2.9 and T4.3.

## Phase 2: Audit and foundation

Phase evidence from the design: the existing repo is unchanged during review, findings cite authoritative sources, and chosen changes preserve user edits.

### T2.1 Write the research briefs and the citation check

**Depends on:** T1.7.

**Inputs and outputs:** Repo fixtures and research scopes -> cited briefs and citation validator.

**Verification:** `npm test -- --task T2.1`, then discovery-only procedures in both available modes.

**Read:** design "Delegate research to subagents" and "Language-agnostic by design".

**Steps**

1. Write `references/research-briefs.md` with these briefs.
   Each states the question, the paths in scope, the report format and a word limit:
   - Document inventory.
   - Code and architecture evidence.
   - Existing checks and toolchain.
   - Language research: repo configs first, then official docs, then established community guides.
   Each recommendation cites its link and the read date.
   Without web access, mark recommendations "not researched" with the reason.
   - Outside research for a third-party service.
2. Use repo-relative `path:line` for file citations.
   Web citations use the source URL and read date.
   Record which revision or file hash the file citation describes.
3. Add the `cite-check --report <file>` command.
   It fails on any cited path that does not exist or any line number past the end of the file.
4. Add to `SKILL.md`: subagents are read-only, run independent briefs in parallel, check citations before a finding uses them, name the mode that ran.

**Done when**

- `npm test` shows `cite-check` failing on a report with a wrong path and a wrong line.
- A discovery-only checkpoint runs the research briefs in the main thread, and with subagents where the current host has them.
  When the host has no subagents, the subagent-mode case stays blocked rather than passing on main-thread evidence.
- Each checkpoint record contains the same report format, verified citations, the mode that ran, the host, its available capabilities and what was actually observed.
- These checks do not require the later complete audit path.

**Covers:** AC-34, AC-35, AC-36, AC-37, AC-48.

### T2.2 Build `inspect`

**Depends on:** T2.1.

**Inputs and outputs:** Repo target and system prerequisites -> read-only starting-state envelope.

**Verification:** `npm test -- --task T2.2`.

**Read:** design "Existing-repo path" and the first row of "Required scripted safeguards".

**Steps**

1. `inspect` reports the repo's real path, revision or "no commits", working-tree changes, detected manifests, and prerequisites with their found versions.
2. A missing tool or unreadable history is a specific limitation in `problems`, never a pass.
3. `inspect` writes nothing to the repo.

**Done when**

- A test fingerprints a fixture before and after `inspect` and finds no change.
- A test with `git` hidden from `PATH` returns `blocked` with a named limitation.

**Covers:** AC-4, AC-68.

### T2.3 Build `inventory`

**Depends on:** T2.2.

**Inputs and outputs:** Repo instruction and document sources -> authoritative inventory and missing-source limits.

**Verification:** `npm test -- --task T2.3`.

**Read:** design "Existing-repo path" and "Files the skill maintains".

**Steps**

1. `inventory` finds instruction files (`AGENTS.md`, `CLAUDE.md`, `.claude/CLAUDE.md`, `CLAUDE.local.md`), vision, design, glossary and context maps, standards and `CONTRIBUTING.md`, decision records and earlier audit records.
2. It matches equivalent names, not only the exact file names, and reports each file's path, hash and kind.
3. A missing file is reported as absent, not as a failure.
4. When a repo-owned `CLAUDE.md` exists, including a stub that only imports `AGENTS.md`, `inventory` returns a candidate finding: merge its equivalent content into `AGENTS.md`, with the Claude Code version limit from the design.
5. Report each instruction file's scope, its directory and whether it is inside the selected repo.
   A nested instruction file with distinct scoped guidance is reported as scoped, not as a merge candidate to flatten into the root file.
   `CLAUDE.local.md` inside the repo is reported as possible shadowing of `AGENTS.md`, never as a file to modify.
   Instruction files outside the selected repo are neither inspected nor reported (R28).

**Done when**

- On `py-ledger`, `CONTRIBUTING.md` is reported as the standards source and no failure is raised for a missing `CODING_STANDARDS.md`.
- On `ts-shop`, the `CLAUDE.md` stub produces the merge candidate.
- Representative root, nested and local-only instruction files produce a merge candidate, a preserved scope and a shadowing report respectively. Outside-repo instruction files do not appear in inventory or shadowing reports.

**Covers:** AC-10, AC-11, AC-49.

### T2.4 Build `measure` and `overlap`

**Depends on:** T2.3.

**Inputs and outputs:** History range and planned path sets -> repeatable signals and overlap report.
Since R37 the two commands ship in the `architecture` skill, and repo-audit lists `/architecture` instead of running them.

**Verification:** `npm test -- --task T2.4`.

**Read:** design "What the audit must inspect", "Make the measurements repeatable" and "Evidence for refactoring and parallel changes".

**Steps**

1. `measure` collects file sizes, change frequency and pairs of files that change together, from `git log` with rename detection over a stated revision range.
2. It excludes lockfiles, generated files and broad formatting commits, and reports the exclusions it used.
   Each signal lists its supporting commits.
3. `measure` reports signals, not violations.
   Import and dependency analysis is not its job.
   It comes from the native tool the language research selects.
4. `overlap --plans <file> <file>` compares the declared write paths of two planned changes and reports shared paths and shared contract files.

**Done when**

- On `ts-shop`, the mixed-responsibility file and the coupled cluster appear as signals with commits.
- On `py-ledger`, the cohesive module and the startup file appear only as signals with no violation status.
- `overlap` reports the shared file on two seeded plans.

**Covers:** AC-50, AC-51, AC-53.

### T2.5 Build the findings schema and report

**Depends on:** T2.4.

**Inputs and outputs:** Cited findings and reviewed scope -> schema, validated findings and scratch report.

**Verification:** `npm test -- --task T2.5`.

**Read:** design "Existing-repo path" (finding contents) and "Project-specific foundation".

**Steps**

1. Write `schemas/findings.schema.json`.
   Each finding has these fields:
   - An ID such as `F-001`.
   - The problem, and the files or failing command.
   - The principle, the consequence, the fix, the scope and the verification method.
   - Whether it blocks the intended change.
   - A category: `debt`, `missing-protection` or `decision`.
   - A status: `proposed`, `selected` or `rejected`.
   - A flag that marks a proposed new principle.
   - Evidence source pointers and whether each source describes documented, observed or inferred intent.
   - Reviewed target identity, scope and the stated next change.
2. Extend the shared schema validator from T0.4 with tested keywords only.
   Define the findings schema and complete examples before writing report logic.
3. Add `findings validate --findings <file>` and `findings render --findings <file>`.
   `render` writes the proposed record to scratch and returns its path.
   T2.6 writes that reviewed output to the existing audit record or `docs/repo-audit.md` through `apply`.
4. The report states one result: ready for the stated next change, decisions needed, or verification blocked.
   It has no score.
   Define the verdict inputs and their precedence for each stage.
   A structurally valid findings set without current evidence for its required outcomes cannot claim ready.

**Done when**

- `npm test` shows `findings validate` rejecting a finding with no principle and one with an unknown status.
- `render` on a sample finding set produces a record that separates documented intent, observed behaviour and inferred intent.
- A valid findings set with a failed journey, an unresolved decision or missing evidence does not render as ready.

**Covers:** AC-8, AC-63, AC-65.

### T2.6 Build protected writes and resume state

**Depends on:** T2.5.

**Inputs and outputs:** Selected findings and exact proposed bytes -> protected edits, backups and resume journal.

**Verification:** `npm test -- --task T2.6`.

**Read:** design "Script contract", "Keep automation honest" and this plan's hash and input contracts.

**Steps**

1. Define the change-set and resume schemas before implementing writes.
   Every edit includes a selected finding ID, target path, original hash, proposed hash and supported operation.
   Bind selections, target identity, resolved scope and edit payloads into the plan digest.
   An unresolved scope or changed reviewed plan requires renewed review before execution.
2. Support create, replace, delete, set a heading section, set a JSON key and append a line once.
   A selected delete records the original hash, keeps a recoverable backup and has an explicit absent proposed state.
   An empty replacement is not a deletion.
   Reject ambiguous headings, duplicate keys, overlapping edits and unsupported formats.
   Stage complete proposed file bytes before writing any target.
3. `apply --plan <file> --dry-run` validates all inputs, selections, targets and original hashes, then prints the exact diff.
   Validation failure leaves all project files unchanged.
4. `apply --plan <file>` revalidates the reviewed plan and all target files before the first write.
   Save originals and a durable journal in scratch before replacing a target.
   Use atomic replacement per file where supported, and report the filesystem limitation where it is not.
   Do not claim atomic replacement of the entire multi-file change set.
5. Journal each edit's original and proposed hash before replacement, then record completion after replacement.
   If the process stops between replacement and journal completion, resume derives the state from the actual target hash.
6. Implement hash-derived resume and user-change protection according to the [apply recovery contract](command-contract.md#apply-dry-run), preserving completed edits and recoverable backups.
7. Verify completed-plan repetition and pending journal recovery against that same contract.
8. `state show --run <id>` reports pending, applied and conflicting edits plus affected checks that must rerun.
   On an I/O failure, stop, preserve the journal and report applied and pending files accurately.
9. For unsupported edits, the agent proposes a reviewed whole-file replacement using the same preconditions and checks.
   Apply the rendered audit record from T2.5 through that interface.

**Done when**

- Invalid schema, unresolved scope, unselected finding, traversal, escaping links and changed preconditions produce no project writes.
- Fault injection before a write, after replacement and before journal completion preserves a recoverable state.
- Resume and repeated execution recognise proposed hashes and do not duplicate content.
- A user edit to a pending or completed file blocks resume, preserving that edit and all other files.
- A selected delete passes dry run, collision, interrupted deletion and repeat controls, and a file the user recreates after deletion blocks resume.
- Unrelated uncommitted work remains untouched, and selected edits preserve the existing user journey.

**Covers:** AC-54, AC-57, AC-69, AC-70, AC-72.

### T2.7 Build verification capture and live probes

**Depends on:** T2.6.

**Inputs and outputs:** Approved check plan and change kind -> captured checks, prior protection and probe pairs.

**Verification:** `npm test -- --task T2.7`.

**Read:** design "Verification requirements" and "Script contract".

**Steps**

1. `run-checks --plan <file>` runs each declared command with an argument array.
   It records each command's exit code, output tail and tool version, with one fingerprint of all declared inputs before and one after the run.
2. A required check that fails or is skipped makes the overall result `failed` or `blocked`, never `passed`.
   Any difference between the run's input fingerprints makes the entire capture `blocked: inputs changed during run`.
3. Each check names the acceptance cases it covers. A result that covers no user journey is reported as such, and user-flow checks that could not run stay "unverified".
4. Record and compare live probes using the [live-probe command contract](command-contract.md#live-probe-pairs).
   Comparison fails when a change that depends on outside behaviour has no `before` probe, or no `after` probe that repeats it.
5. A probe marked as having side effects needs `--approved-by-user`.
   Without it, `probe record` refuses.
6. A bug fix needs a recorded reproduction against the pre-change state.
7. A refactor needs passing protective checks against the pre-change state, and compatibility checks after structural changes.
   Record the original state and execution order so a post-change result cannot pretend to be prior protection.
8. Define the check-plan schema, source acceptance pointers and probe records before implementing these commands.
   A before-and-after probe pair must identify the same command, endpoint and relevant environment.
   Approval is recorded for the specific side-effecting call, not assumed from an unrelated flag.

**Done when**

- On `ts-shop`, unit tests pass but the end-to-end check fails, and the overall result is not ready.
- On `ts-shop`, a probe against the local stand-in server disagrees with the mock, and the result is not ready.
- The task suite refuses a side-effect probe without approval and marks an unavailable probe unverified with its reason.
- A refactor without prior protective evidence is rejected.
- A protected refactor passes only after compatibility checks run against the changed state.
- Failing, skipped, cancelled, timed-out and stale required checks cannot produce a passed result.

**Covers:** AC-26, AC-27, AC-29, AC-30, AC-31, AC-32, AC-33, AC-71.

### T2.8 Complete the existing-repo audit and apply path

**Depends on:** T2.7 and T3.1.
T3.1 supplies the enforcement and architecture references that recommendations load (design "Load only what each step needs").

**Inputs and outputs:** Existing repo fixtures and approved findings -> audited, selected and verified foundation changes.

**Verification:** Existing-repo and clear-goals foundation-stage procedures from T1.2.

**Read:** design "Existing-repo path", "Establish VISION.md" (existing repo) and "Files the skill maintains".

**Steps**

1. Complete the existing-repo steps in `SKILL.md` in this order: `inspect`, `inventory`, research briefs, `cite-check`, evidence summary, a targeted interview only for gaps that change a recommendation, findings, user selection, `apply`, `run-checks`, and the audit record.
2. When the repo already has an approved vision, the steps propose a reviewed change to it only when the audit found a real gap.
3. Since R35, repo-audit reports instruction candidates and lists `/agents-md` instead of editing instruction files; the [repo-audit checklists](../skills/repo-audit/SKILL.md#step-4-print-the-checklist) own the current order.
   The [agents-md contract](../skills/agents-md/SKILL.md) owns the merge and scoped-instruction boundaries.
4. Run the existing-repo and clear-goals scenarios in `with` mode.

**Done when**

- On `clear-goals`, the agent reaches recommendations without asking about goals the repo states, and, where the agent shows which files it opened, never opens the VISION, interview or domain-language references.
- A reviewed existing-vision delta scenario proposes a change to the approved vision instead of replacing it, scored against a written rubric.
- On `ts-shop`, discovery runs before any question, and each question names the recommendation it affects.
- `ts-shop` and `py-ledger` receive different recommendations that fit their own goals.
- The reviewed audit record is applied safely and current native user-flow checks preserve the existing journey.
- The checkpoint names later enforcement and maintenance as pending.
- T4.3 owns the representative-extension proof against the completed package.

**Covers:** AC-5, AC-6, AC-7, AC-38, AC-55, AC-62.

### T2.9 Complete protected new-project creation

**Depends on:** T2.8.

**Inputs and outputs:** Approved scratch intent and selected destination -> minimal repo and first-journey evidence.

**Verification:** `npm test -- --task T2.9`, then new-idea foundation-stage procedures.

**Read:** design "New-project path", "Project-specific foundation" and this plan's workspace contract.

**Steps**

1. Complete the foundation proposal and user selection after the intent checkpoint.
   The owner selects the destination, stack, minimal scaffold and first user journey before target creation.
2. Add `project create --workspace <path> --plan <file> --dry-run` and its versioned input schema.
   The plan contains the approved destination, selected findings, complete generated file payloads and declared setup commands.
   Resolve the existing parent and require an absent destination, or an explicitly selected empty directory.
3. Build the proposed scaffold in scratch, then follow [Step 4](../skills/foundation/SKILL.md#step-4-verify-the-proposal-in-scratch) of the foundation skill for verification, repair and review before the approved creation call.
   Since R38 `project create` ships in the `foundation` skill, and repo-audit lists `/foundation` instead of proposing or creating the project.
   Validate links, payloads and required prerequisites before creating any destination files.
4. `project create --workspace <path> --plan <file>` uses the protected-write engine from T2.6.
   Journal directory creation and files, then run `git init` only at the reviewed destination.
   Never adopt an existing nonempty directory or set global Git options.
   Interruption leaves a recoverable run under the [creation recovery contract](command-contract.md#protected-project-creation).
5. Write the approved vision, confirmed glossary and selected foundation through that same plan.
   Record setup or first-journey failures as unverified, retaining the created project for recovery.
6. Run the new-idea and ambiguous-idea scenarios with `--stage foundation`.
   Finish the selected first user journey using the new project's native commands.

**Done when**

- The approved new idea produces a minimal Git repo at the reviewed destination, with an approved `VISION.md`.
- Malformed input, an unresolved decision and a destination collision cause no target changes.
- Interrupted creation resumes without duplication or loss of user edits.
- The first user journey passes, and the record identifies later enforcement and maintenance as pending.

**Covers:** AC-1, AC-2, AC-9, AC-12.

### T2.10 Add the `/verification correct` mode

**Depends on:** T3.1, T3.2 and T3.3.
It is numbered after the phase-2 tasks because it extends the verification skill that T2.7 started, and it reuses the commands that T3.2 and T3.3 build.

**Inputs and outputs:** The user's correction and the repo's history -> a reviewed proposal of proven checks and pointers.

**Verification:** `npm run check`, then `npm test -- --task T2.10`.

**Read:** design "Correct mode" and "Constraint principles (L1-L8)".

**Steps**

1. Add the third mode to the verification skill's Scope and its Correct checklist: collect evidence, classify and pick a rung, prove each check, review and apply, report.
   The mode needs no applied kit, and the maintain step that mines repeated mistakes runs the checklist's first two steps instead of restating them.
2. Extend the constraint reference with the wider evidence and two-occurrence threshold, the replacement-naming diagnostic, the proof on a real past occurrence and the repeat rules.
3. Add the pstack `correct` source to the pinned manifest and the NOTICE adaptation row.
4. Define AC-76 to AC-78 and the `correct-recurring-rule` scenario; leave their procedures planned because evaluations are deferred.
5. Add the `slow-suite`, `gated-slow-suite`, `maintained-slow-suite` and `ts7-comments` fixtures, the TypeScript 7 checker test and the fast-feedback create and maintain scenarios; define AC-118 to AC-121 and leave AC-119 to AC-121 planned.

**Done when**

- `npm run check` and `npm test -- --task T2.10` pass.
- The scenario's checks resolve to verification cases, and the registry matches the design list and this plan.
- No new script, schema or command exists: the proof and baseline use `rule-proof` and `baseline check`.

**Covers:** AC-76, AC-77, AC-78, AC-118, AC-119, AC-120, AC-121.

### T2.11 Add the `/plan` skill

**Depends on:** T2.1, T2.6 and T4.1, which supply `cite-check`, `apply` and the per-skill installer.
It follows the design amendment of R41, which defines the skill's boundary.

**Inputs and outputs:** An approved design document plus the project's `VISION.md`, glossary, design document and verification kit when present -> one reviewed implementation plan file.

**Verification:** `npm run check`, then `npm test -- --task T2.11`.

**Read:** design "Planning workflow commissioning decisions (2026-10-15)", "plan" under "The skill split" and "Product boundary".

**Steps**

1. Write `skills/plan/SKILL.md`, user-started only in every host, with a `create` mode and the shared review-before-apply and protected-write rules.
   It accepts any approved design document, reports a missing bstack document as a gap without starting its skill (D1), runs the builder check (D2), turns the story map into units that each cite their design section, boundary, "Done when" and proving check or kit feature (D3), and carries non-functional targets as unit acceptance checks (D4).
2. Add the plan-format and builder-check references.
   Adapt the format from this plan and from pstack's `pstack/skills/poteto-mode/playbooks/multi-phase-plan.md` and `pstack/skills/principle-sequence-verifiable-units/SKILL.md`, and the builder check from `skills/brainstorming/builder-check-prompt.md` in obra's `superpowers`.
   Pin each source in `upstream/sources.json` through `upstream/fetch.ts` and add its `NOTICE` row; confirm the pstack paths exist at the pinned commit first, since an earlier read cited the playbook without its `skills/` segment.
3. Add `schemas/plan.json`, a `plan check` command in the shared runtime and `runtime/skills.json`, and the `plan` entry in the bundle generator and the installer's skill list.
   The command fails on a unit with no evidence, a dependency cycle, or a design citation that `cite-check` cannot resolve.
4. Reuse `apply` and `state show`, and add the skill's one `AGENTS.md` pointer line through the pointer contract.
5. Define the acceptance cases and add them to the design's list, this plan's coverage table and the registry.
   Add fixtures for a design-only idea workspace and an existing repo, tests that drive `plan check` through its public command, the `tests/tasks.json` entry and unrun eval scenarios.
   Update the README status and installation lists.

**Done when**

- `npm run check` and `npm test -- --task T2.11` pass.
- `plan check` rejects a unit with no evidence, a dependency cycle and an unresolvable design citation, and accepts a valid plan, through the public command.
- The skill folder installs alone, its bundle passes `--check`, and it starts no skill and executes no unit.
- Every evaluation of the skill stays deferred and is listed as a follow-up.

**Covers:** the acceptance cases this task adds, numbered after AC-78.

If the task passes about 1,500 added lines, split it at the skill and references with their pins (T2.11a) and `plan check` with its schema, fixtures and tests (T2.11b).

### T2.12 Take the design as input and wire `/plan` into the checklists

**Depends on:** T2.11.

**Inputs and outputs:** A design document the user names -> the new-idea skills summarise it and ask only about gaps; repo-audit lists `/plan` last.

**Verification:** `npm run check`, then `npm test -- --task T2.12`.

**Read:** design "Planning workflow commissioning decisions (2026-10-15)" and "Run order".

**Steps**

1. Add one sentence to each of the four places that read only "the user's explanation" for a new idea, saying a design document the user names counts as that explanation, so the skill summarises it and asks only about gaps (W1):
   `skills/vision/references/interview.md`, `skills/foundation/references/interview.md`, `skills/glossary/SKILL.md` and `skills/architecture/SKILL.md`.
   Locate each sentence in the current files, since line numbers move.
2. Add `/plan` after `/agents-md` in the new-idea and existing-repo checklists of `skills/repo-audit/SKILL.md`, each with a cited reason (W3), and extend the checklist-order test.
3. Define unrun eval scenarios for the design-as-input behaviour, and update the README status.

**Done when**

- `npm run check` and `npm test -- --task T2.12` pass.
- The checklist-order test fails when `/plan` is missing or precedes `/agents-md` in either checklist.
- The four skills adopt the sentence with no new interview step, script or command.

**Covers:** the acceptance cases this task adds, numbered after those of T2.11.

### T2.13 Add the `/formal-verification` skill

**Depends on:** T2.12, and through it T2.1, T2.6 and T4.1, which supply `cite-check`, `apply` and the per-skill installer; and T3.2, which supplies `rule-proof`.
The verification skill's existing `kit scaffold`, `kit check` and coverage gate are what this task mirrors and generalises.
It follows the design amendment of R44, which defines the skill's boundary, and it starts only on the maintainer's separate word.

**Inputs and outputs:** A repo with a named high-stakes spot, its design document when present and a project-pinned model-checking tool -> one reviewed `formal-<target>` suite that proves one stated property and can be rerun.

**Verification:** `npm run check`, then `npm test -- --task T2.13`.

**Read:** design "Formal verification commissioning decisions (2026-10-18)", "formal-verification" under "The skill split", "Standalone verification skill" for the kit it mirrors, and "Product boundary".

**Steps**

1. Write `skills/formal-verification/SKILL.md`, user-started only in every host and under 500 lines, with `create` and `maintain` modes, the scope rules and the honest scope limits of the design (D2, C10, C11).
   Add `agents/openai.yaml` with `allow_implicit_invocation: false`, and the `create.md`, `tools.md` and `maintain.md` references.
   `tools.md` holds the TLA+ and Kani recipes and names the other tools as guidance only (D4).
   It states that the project pins the tool file and its sha256 and that bstack installs nothing (D5).
2. Add `runtime/schemas/formal-plan.json`, `runtime/scripts/lib/formal-suite.mjs` and the `formal scaffold` and `formal check` commands, mirroring `kit-scaffold.mjs` and `kit-check.mjs`, and the `formal-verification` entry in `runtime/skills.json` (D3).
   The suite is `.agents/skills/formal-<target>/` with `SKILL.md`, `suite.json`, `properties/<id>.md`, `model/<Spec>.tla` with its `.cfg` and `scripts/map-coverage.mjs`.
   `formal check` fails on a property file with no `Source paths:` line, a transition table that differs from the plan and a tool file that differs from its pin, and reports a missing tool as unproven (C6, C10, C12).
3. Generalise `runtime/assets/map-coverage.mjs` to read `properties/` and to accept a `No-proof-impact: <id>: <reason>` commit line, then extend `sweep.mjs` to check `formal-*` suites next to `kitItems` (D3, D8, C12).
   A suite folder has its own prefix, so a `verify-` kit is never read as a suite.
4. Add the architecture wiring: the "explicit state model" standard in `skills/architecture/references/design-standards.md` and its inspection signal in `skills/architecture/references/architecture.md`, proposed only with cited evidence, with no universal rule (D7, C4, C5).
   Add the `/repo-audit` checklist line that lists the skill only with cited risk evidence, and extend the checklist-order test (D8).
5. Pin the sources in `upstream/sources.json` through `upstream/fetch.ts` at `cursor/plugins` commit `0148b78c56c72a1b8412055913c79f767095b217`: `pstack/skills/create-formal-verification-skill/SKILL.md` and the state-model guidance in `pstack/skills/principle-model-the-domain/SKILL.md` and `pstack/skills/principle-type-system-discipline/SKILL.md`.
   Confirm each path exists at the pin first, then replace the `NOTICE` row that records the read with the adapted destinations and what changed.
6. Move the acceptance cases AC-89 to AC-100 from the design's "Formal verification cases" section into its numbered acceptance list, register them using this plan's existing coverage assignments, and update the registry count in `tests/scripts/acceptance.test.ts`.
   Drive `formal scaffold`, `formal check` and the coverage gate through their public commands on disposable copies of the `formal-charge-once` fixture pair.
   Run the `rule-proof` proof of AC-93 with the pinned checker, and fail when it is absent, since a missing tool is never a pass ([Everystate amendment](design.md#everystate-amendment-2026-12-17)).
   Run the Kani recipe once on a small crate if the toolchain is available, and otherwise leave it marked as having no executed evidence.
   Add the `tests/tasks.json` entry and unrun eval scenarios, and update the README status and installation lists.

**Done when**

- `npm run check` and `npm test -- --task T2.13` pass.
- The skill folder installs alone, its bundle passes `--check`, it starts no skill and it edits no product code.
- `formal scaffold` renders a suite from a plan, and `formal check` rejects each failure listed in step 2 through the public command.
- The generalised gate fails a change to a declared source path when no model changed, and accepts it with a `No-proof-impact:` line.
- `/maintenance sweep` lists a drifted `formal-*` suite with `/formal-verification maintain`.
- The `formal-charge-once` pair passes the unchanged `rule-proof` command with the pinned checker.
- Every evaluation of the skill stays deferred and is listed as a follow-up.

**Covers:** AC-89 to AC-100.

If the task passes about 1,500 added lines, split it at the skill, its references and the architecture and repo-audit wiring (T2.13a) and the commands, schema, gate generalisation and sweep (T2.13b).

### T2.14 Add the `how`, `why` and `teach` skills

**Depends on:** T2.13, and through it T2.1 and T4.1, which supply `cite-check` and the per-skill installer; and the shared writing reference.
It follows the research amendment of R47 and the build choices of R49.

**Inputs and outputs:** A repo, a subject in it and the git history, pull request review threads and connectors the host exposes -> a cited explanation delivered to the user, with nothing written to the repo.

**Verification:** `npm run check`, then `npm test -- --task T2.14`.

**Read:** design "Research, prototyping and writing amendment (2026-10-24)" A1, A2, A5 and A7, and "Product boundary".

**Steps**

1. Write `skills/how/SKILL.md`, `skills/why/SKILL.md` and `skills/teach/SKILL.md`, each user-started only with `disable-model-invocation: true` and an `agents/openai.yaml` that sets `allow_implicit_invocation: false`, none starting another skill (A7).
2. Add the shared references `runtime/references/mechanics.md` and `runtime/references/why-evidence.md`, and the `how`, `why` and `teach` entries in `runtime/skills.json`, each shipping only `cite-check` and the research report schema.
3. Ship the why-evidence reference with `architecture` and list it in its "Load when" table for the decision work that depends on why a choice exists.
4. Register AC-101 to AC-105 and add the `tests/tasks.json` entry; update the README skills table and installation list.

**Done when**

- `npm run check` and `npm test -- --task T2.14` pass.
- Each skill folder installs alone, its bundle passes `--check`, it starts no skill and it writes nothing to the repo.
- The why-evidence reference has one source and a byte-identical copy in `architecture`, `why` and `teach`.
- Every evaluation of the skills stays deferred and is listed as a follow-up.

**Covers:** AC-101 to AC-105.

### T2.15 Add the `recall` skill

**Depends on:** T2.14, and through it the per-skill installer and the shared writing reference.
It follows the research amendment of R47 and the build choices of R50.

**Inputs and outputs:** A repo and the Claude Code and Codex transcripts of sessions that started in it -> a summary of the prior context a fresh agent needs, kept in scratch, with nothing written to the repo and every transcript unchanged.

**Verification:** `npm run check`, then `npm test -- --task T2.15`.

**Read:** design "Research, prototyping and writing amendment (2026-10-24)" A3, A5 and A7, and R50.

**Steps**

1. Add the `transcripts` command, which matches sessions to the repo by launch directory and writes one digest per session into scratch.
2. Write `skills/recall/SKILL.md`, user-started only with `disable-model-invocation: true` and an `agents/openai.yaml` that sets `allow_implicit_invocation: false`, starting no other skill (A7), and add the `recall` entry in `runtime/skills.json`, shipping only `transcripts` and the writing reference.
3. Register AC-106 to AC-108 and add the `tests/tasks.json` entry; update the README skills table, installation list and safety notes.

**Done when**

- `npm run check` and `npm test -- --task T2.15` pass.
- `transcripts` on synthetic Claude Code and Codex transcripts digests only this project's sessions, leaves the transcripts byte-identical and writes only to scratch outside the repo.
- The skill folder installs alone, its bundle passes `--check`, it starts no skill and it writes nothing to the repo.
- The scenario evaluation of the skill stays deferred and is listed as a follow-up.

**Covers:** AC-106 to AC-108.

### T2.16 Add the `prototype` skill

**Depends on:** T2.15, and through it the per-skill installer and the shared writing reference; it ships the `kit check` and `kit prove` commands of the verification skill.
It follows the research amendment of R47 and the build choices of R51.

**Inputs and outputs:** A repo with an applied verification kit and a design question that the kit can measure -> a report in scratch with a kit measurement for each of two or three variants and a recommendation, with the repo byte-identical.

**Verification:** `npm run check`, then `npm test -- --task T2.16`.

**Read:** design "Research, prototyping and writing amendment (2026-10-24)" A1, A4, A5 and A7, and R51.

**Steps**

1. Write `skills/prototype/SKILL.md`, user-started only with `disable-model-invocation: true` and an `agents/openai.yaml` that sets `allow_implicit_invocation: false`, starting no other skill (A7).
2. Add the `prototype` entry in `runtime/skills.json`, shipping `kit check`, `kit prove`, the kit plan schema and the writing reference, and generate the bundle.
3. Register AC-109 to AC-111 and add the `tests/tasks.json` entry; update the README skills table, installation list and safety notes.

**Done when**

- `npm run check` and `npm test -- --task T2.16` pass.
- `kit prove` run on scratch clones of a fixture target with a kit measures a passing variant and a failing variant, and the target is byte-identical afterward.
- The skill folder installs alone, its bundle passes `--check`, it starts no skill and it writes nothing to the repo.
- The scenario evaluation of the skill stays deferred and is listed as a follow-up.

**Covers:** AC-109 to AC-111.

### T2.17 Add optional model-checker charts to formal verification

**Depends on:** T2.13 and the merged statechart design amendment.
**Read:** Design "Statechart amendment (2026-10-29)", S1 to S6, and "Everystate amendment (2026-12-17)", E1 to E5.
**Inputs:** The applied TLA+ suite and pstack statechart at `c742dd61706fbacc1b95f1a20b7b988cf096ce6c`.
**Outputs:** Unchanged raw and installed compiler trees, `formal chart`, the chart reference, source hashes, attribution and acceptance evidence.
**Verification:** `npm run check`, then `npm test -- --task T2.17`.

1. Pin and fetch the raw compiler, recording each copied file's SHA-256, and declare its unbundled installed tree in the skill manifest.
2. Run `formal check` before charting, then run the unchanged compiler with the suite's hash-checked tool.
   A missing tool is blocked and unproven and never invokes an installer.
3. Write each chart run beneath the suite's evidence directory, keep views outside maintained suite files, and show Mermaid locally by default.
4. Adapt reader-word labels, hide rules, marks and bug-path hand-off into the optional create Step 8 and maintain M4 guidance.
5. Prove the missing-tool boundary offline and the violation and wrong-hash cases with the pinned checker from `npm ci`.
   An unavailable checker fails those cases, and they never skip.

Done when: The package and task checks pass, every installed compiler byte matches the upstream manifest, and AC-112 to AC-114 pass.
Reader-word authoring and replay evaluations remain deferred.
Re-sync with `node upstream/fetch.ts`, regenerate the installed tree and rerun this task's acceptance cases.

### T2.18 Add the `readme` skill

**Depends on:** T2.17, and through it the per-skill installer, the shared writing reference and the `apply`, `state show` and `cite-check` commands.
It follows the decision of R54.

**Inputs and outputs:** A project, with or without a `README.md` -> an audit of the README against the checklist, and a README the author approved as exact bytes, with every other file unchanged.

**Verification:** `npm run check`, then `npm test -- --task T2.18`.

**Read:** design "The skill split", R54 and AC-115 to AC-117.

**Steps**

1. Write `skills/readme/SKILL.md`, user-started only with `disable-model-invocation: true` and an `agents/openai.yaml` that sets `allow_implicit_invocation: false`, starting no other skill, and its structure, checklist, leave-out, audit and sources references.
2. Add the `readme` entry in `runtime/skills.json`, shipping `apply`, `state show`, `cite-check`, the findings, change-set, evidence, research-report and resume-state schemas and the writing reference, and generate the bundle.
3. Register AC-115 to AC-117 and add the `tests/tasks.json` and `tests/affected.json` entries; update the README skills table, installation list and safety notes.

**Done when**

- `npm run check` and `npm test -- --task T2.18` pass.
- `apply` creates and then replaces only `README.md` with the approved bytes, and writes nothing on a dry run.
- The skill folder installs alone, its bundle passes `--check`, it starts no skill and it never sets host metadata.
- The scenario evaluation of the skill stays deferred and is listed as a follow-up.

**Covers:** AC-115 to AC-117.

### T2.19 Add the `no-mistakes-tuning` skill

**Depends on:** T2.18, and through it the per-skill installer and the `apply` and `state show` commands.
It follows the decision of R55.

**Inputs and outputs:** A repo, with or without a `.no-mistakes.yaml` and run history -> a proposed review profile with a reason and trade-off for every value, and a `.no-mistakes.yaml` the user approved as exact bytes, with every other file unchanged.

**Verification:** `npm run check`, then `npm test -- --task T2.19`.

**Read:** design "The skill split", R55 and AC-122 to AC-124.

**Steps**

1. Write `skills/no-mistakes-tuning/SKILL.md`, user-started only with `disable-model-invocation: true` and an `agents/openai.yaml` that sets `allow_implicit_invocation: false`, starting no other skill, and its configuration surface and profile references.
2. Add the `no-mistakes-tuning` entry in `runtime/skills.json`, shipping `apply`, `state show` and the findings, change-set, evidence and resume-state schemas, and generate the bundle.
3. Register AC-122 to AC-124 and add the `tests/tasks.json` and `tests/affected.json` entries; update the README skills table, installation list and safety notes.

**Done when**

- `npm run check` and `npm test -- --task T2.19` pass.
- `apply` creates and then replaces only `.no-mistakes.yaml` with the approved bytes, and writes nothing on a dry run.
- The skill folder installs alone, its bundle passes `--check` and it starts no skill.
- The scenario evaluation of the skill stays deferred and is listed as a follow-up.

**Covers:** AC-122 to AC-124.

### T2.20 Add the `design` skill

**Depends on:** T2.12, and the `design check` command from the [design skill decisions](design.md#design-skill-commissioning-decisions-2026-12-06).

**Inputs and outputs:** A feature or project idea in a repo or an empty workspace -> one design document the user approved as exact bytes, ready for `/plan`, with every other file unchanged.

**Verification:** `npm run check`, then `npm test -- --task T2.20`.

**Read:** design "Design skill commissioning decisions" and AC-125 to AC-132.

**Steps**

1. Write `skills/design/SKILL.md`, its four references and an `agents/openai.yaml` that sets `allow_implicit_invocation: true`.
2. Register `design` in `runtime/skills.json`, route it from `bstack-mode`, name it from `/plan` when no approved design exists, and move routing eval to 1.3.0 with `rt-210` scored as `design`.
3. Register AC-125 to AC-132; the standalone install, `apply` tests and held-out routing run follow in U4.

**Done when**

- `npm run check` and `npm test -- --task T2.20` pass.

**Covers:** AC-125 to AC-132.

### T2.21 Add optional mise conventions and `mise check`

**Depends on:** T2.9, T2.10 and the [optional mise amendment](design.md#optional-mise-amendment-2026-12-15).

**Inputs and outputs:** A repo root with or without `mise.toml`, and the native manifests beside it -> an assessment record of pins, tasks and findings that never starts mise, runs config code or writes the repo.

**Verification:** `npm run check`, then `npm test -- --task mise-check`, then `npm test -- --task foundation --task generate-skills --task validation`.

**Read:** design "Optional mise amendment" and AC-133 to AC-136, and the [mise reference](../runtime/references/mise.md).

**Steps**

1. Write the reference, the pure assessment library `runtime/scripts/lib/mise.ts`, the range parser `version-range.ts` and `mise-assessment.schema.json`, and share the command traversal in `validation-command.ts` with `kit check` without changing its results.
2. Add `mise check` with its contract, register it in `runtime/scripts/commands.ts`, `runtime/skills.json`, the contract sources and the affected map, and bundle `smol-toml` 1.9.1 with its licence and a `NOTICE` entry.
3. Add fixtures N1 to N9 and one case for every error and notice code under `tests/inputs/mise/`, plus the changed-input, idempotence, schema and tripwire tests.
4. Regenerate with `generate-skills.ts`, `generate-contract.ts` and `generate-readme.ts` in that order, then check the standalone checker is current with `generate-checker.ts --repo . --check`.

**Done when**

- `npm run check` and the neighbour tasks pass, and a repo snapshot, including Git state, is identical before and after `mise check`.
- A repo without `mise.toml` is `absent` with exit 0, and each negative fixture fails with its own code.

**Covers:** AC-133 to AC-136.

### T2.22 Add optional mise scaffolding

**Status:** Built, PR 2 of the optional mise amendment.

**Depends on:** T2.21.

**Inputs and outputs:** An approved plan naming tools and native task commands -> a create-only change set that adds one profile `mise.toml` through the existing `apply`, and a `project create` that runs the shared assessment when its change set contains that file.

**Verification:** `npm run check`, then `npm test -- --task mise-scaffold`, then `npm test -- --task foundation --task generate-skills --task T2.9`.

**Steps**

1. Add `mise scaffold`, its plan schema and the profile renderer, with any existing mise config blocking as `mise-config-exists`.
2. Run the shared assessment in `project create` only for a change set that contains `mise.toml`, and add the foundation opt-in question, which defaults to no and runs setup and the first journey natively.

**Done when**

- Fixtures S1 to S7 of the plan pass and a creation plan without `mise.toml` behaves as before.

**Covers:** AC-137 to AC-139.

### T2.23 Align guidance, PR #210 audit and fixtures with repository-owned validation and optional mise

**Status:** In progress, PR 3 of the optional mise amendment (revised 2026-12-16 for repository-owned validation), built on T2.21 and parallel-safe with T2.22.

**Depends on:** T2.21.

**Inputs and outputs:** The revised repository-owned validation contract -> updated bstack guidance and design/plan documents, the quoted-assignment tokenizer fix in `runtime/scripts/lib/mise.ts` without bespoke parity or orchestrator inventory machinery, reusable native-runner fixtures and acceptance coverage for AC-140 and AC-141.

**Verification:** `npm run check`, then `npm test -- --task repo-owned-validation --task mise-check --task validation`, where `repo-owned-validation` is added by this task.

**Steps**

1. Align `runtime/references/mise.md`, skill guidance and `docs/design.md` with repository-owned validation and optional mise, removing the superseded orchestrator mise-wrapping, trust-grant and bespoke parity/inventory design.
2. Fix the quoted environment-assignment tokenizer edge case in `runtime/scripts/lib/mise.ts` so native commands invoking `mise` after quoted assignments fail with `native-requires-mise`, while keeping `kit check` working on declared native validation without a suite inventory contract.
3. Add reusable native-runner fixtures and `tests/scripts/repo-owned-validation.test.ts` proving AC-140 and AC-141 across normal runs, intentional reductions, false-green empty suites (including one empty suite beside a passing one), static checks versus test suites, skips, missing suites or prerequisites, failures, legitimate selective no-impact pruning, and scaffolds and existing projects with and without optional mise delegation.

**Done when**

- AC-140 and AC-141 pass in `tests/scripts/repo-owned-validation.test.ts` and `tests/scripts/mise-check.test.ts`, and regenerated managed outputs pass `generate-skills.ts --check`, `generate-contract.ts --check` and `generate-readme.ts --check`.

### T2.24 Give new projects one-command tool setup and check declared projects

**Status:** Built, from the [declared project amendment](design.md#declared-project-amendment-2026-12-22).

**Depends on:** T2.21 and T2.22.

**Verification:** `npm run check`, then `npm test -- --task tool-setup --task mise-check --task mise-scaffold --task foundation`.

**Covers:** AC-142 to AC-144.

## Phase 3: Enforcement

Phase evidence from the design: valid cases pass, and seeded violations fail through the maintained command in disposable local copies.

### T3.1 Write the enforcement and architecture references

**Depends on:** T1.3 and T0.3.
Complete it before T2.8, which loads these references when it recommends principles and boundaries.
This early checkpoint demonstrates useful references only, without claiming that rule-proof or maintenance exists.
Native rule implementation stays in T3.2 to T3.4, and any reference revision that rule-proof results require lands with T3.2 in merged slice C19 alongside T3.3.

**Inputs and outputs:** Approved principles and architecture sources -> enforcement and architecture references.

**Verification:** `npm run check`, then the prohibited-routing and tool-preset searches below.

**Read:** design "Principles that become checks", "Architecture for independent changes" and "Coding standards without duplicate rules".

**Steps**

1. Write `references/enforcement.md`: the principle record (reason, scope, source, enforcement, exception policy), the example mappings, the proof rule, debt control, and one source per rule.
2. Write `references/architecture.md`: the principles table, what the audit inspects, the signals that are not violations, and the boundary rules.
   Name no language tools.
   The language research brief selects them.
   Since R37 this reference lives in the `architecture` skill, with the decision-record guidance, the design standards that moved out of `enforcement.md` and a condensed boundary-checks reference, and the language research order moved into that last reference.
3. Keep verification guidance as evidence requirements.
   Nothing in the skill dispatches a TDD skill or a development playbook.

**Done when**

- `npm run check` passes, including the tool-list deny rule.
- A search of the skill folder for "red-green", "playbook" as an instruction, and calls to other skills finds nothing.

**Covers:** AC-14, AC-25, AC-47, AC-59.

### T3.2 Build `rule-proof`

**Depends on:** T2.9 and T3.1.

**Inputs and outputs:** Native researched rules and clean variants -> valid and violation proof artifacts.

**Verification:** `npm test -- --task T3.2`, then both native-stack rule-proof procedures.

**Read:** design "Verify enforcement".

**Steps**

1. `rule-proof --check-plan <file> --check-id <id> --valid <dir> --violation <dir> --expect <text>` reads a child-command object.
   Start from the clean rule-proof fixture variant.
   Use separate disposable copies for the valid case and each violation.
   Expect exit 0 for the valid case and a non-zero exit with the specific diagnostic for the violation.
   An unavailable tool or setup failure is blocked, not proof that a rule rejected the violation.
2. Run it on both language stacks with the native tools selected by research.
   Cover private imports, alias or equivalent resolution bypasses, and forbidden cycles in each stack.
   Include valid public imports and permitted dependency direction as positive controls.

**Done when**

- Each seeded rule on both fixtures passes `rule-proof`.
- The `py-ledger` rules use Python tools, with no JavaScript lint assumption.

**Covers:** AC-52, AC-60, AC-66.

### T3.3 Build debt baseline handling

**Depends on:** T3.2.

**Inputs and outputs:** Visible existing violations and selected exceptions -> shrinking native or custom baseline.

**Verification:** `npm test -- --task T3.3`.

**Read:** design "Control existing debt".

**Steps**

1. Use the native tool's baseline or suppression feature where the research found one.
2. Otherwise, write `schemas/baseline.schema.json` and the `baseline check` command.
   Each entry has a rule, a path, a key, a reason and a removal condition.
3. A violation not in the baseline fails.
   An entry with no matching violation must be removed, so the baseline only shrinks.
4. Adding an entry needs `--finding <id>` for a selected finding. A plain refresh cannot add entries.

**Done when**

- `npm test` shows a new violation failing, a fixed violation forcing the entry's removal, and a refresh without a finding refusing to add entries.

**Covers:** AC-67.

### T3.4 Integrate scoped checks with the maintained local command

**Depends on:** T3.3.

**Inputs and outputs:** Selected native checks -> scoped maintained command and local disposable-copy evidence.

**Verification:** `npm test -- --task T3.4`, then the disposable local-copy procedure.

**Read:** design "Keep the contract small" (last three paragraphs) and "Commissioning decisions (2026-10-07)".

**Steps**

1. Selected checks go into the project's existing check command through `apply`.
   Declare selected command paths in each edit's `checkIntegration` using the [checks reference](../skills/foundation/references/checks.md#integrate-the-maintained-command).
   When the project selects CI, the same command also goes into its CI config through `apply`, as an optional integration.
   The checks reference owns the supported CI format and selected-command validation scope.
2. `apply` rejects a command or CI edit that ignores a failure, such as `continue-on-error: true` or `|| true` on a check command.
3. In a repo with several packages, rules are scoped to the package they apply to.
4. Set up the initial documented debt baseline through selected findings before expecting an audited fixture to pass new rules.
   Prove each rule separately against the clean variants from T1.1, without treating unrelated existing debt as a new violation.
5. Execute the identical maintained command in separate disposable local copies for the positive and negative controls.
   No external test branch or hosted run is needed.
   Report the behaviour of any CI adapter example as unverified, because bstack does not execute hosted CI.

**Done when**

- On `ts-shop`, the exact same maintained command passes on a valid disposable copy and fails on a seeded violation copy, and the failure propagates to its exit code.
- The `web` package rule does not run against `core`.

The commissioning decisions retired the earlier criterion of a hosted CI run on a pushed test branch.

**Covers:** AC-58, AC-61.

## Phase 3a: Maintenance

Phase evidence from the design: unreviewed or stale input states fail, and relevant documents get an update or a checked no-impact explanation.

### T3a.1 Define the project contract

**Depends on:** T3.4, the maintained local check integration.

**Inputs and outputs:** Existing config capabilities and source pointers -> validated project contract.

**Verification:** `npm test -- --task T3a.1`.

**Read:** design "Keep the contract small".

**Steps**

1. Write `schemas/project.schema.json`, version 1, from the named input contract.
   Include documents, scopes, rules, leaf child commands, generators and acceptance-source pointers.
   Define repo-relative glob matching, rename handling and path case rules.
   The contract location is explicit through `--contract <path>`, defaulting to `.bstack/project.json`.
   Add adapters only for existing config formats that can express this contract without loss.
   An unsupported existing format is a coverage limit requiring a reviewed standalone contract.
2. Add `contract validate`.
3. The contract stores pointers and scope only.
   It never copies glossary definitions or standards text.

**Done when**

- `npm test` shows `contract validate` rejecting an unknown version, a missing path and a check with a shell string instead of a child-command object.
- The task suite rejects duplicate IDs, unknown check IDs, escaping scope paths and recursive aggregate check commands.

### T3a.2 Build `evidence collect`

**Depends on:** T3a.1.

**Inputs and outputs:** Explicit base and project contract -> complete changed paths and assessment skeleton.

**Verification:** `npm test -- --task T3a.2`.

**Read:** design "Change evidence contract".

**Steps**

1. `evidence collect --base <ref>` lists every changed path: committed since the base, staged, unstaged, new, renamed and deleted.
2. A repo with no commits compares against the empty tree. A base that does not exist returns `blocked`, never an empty pass.
3. It maps each path to candidate documents through the contract scopes, and lists unmapped paths.
4. It writes an assessment skeleton to scratch and returns its path.
5. Resolve `--base` to a commit and record that exact ID.
   With no commits, use `--base empty` and record the empty-tree comparison explicitly.
   A shallow clone missing the required base is blocked with the exact fetch prerequisite.
6. Recompute the complete inventory from Git and the working tree during validation, rather than trusting a supplied path list.

**Done when**

- `npm test` covers each kind of change, a repo with no commits and a missing base.

**Covers:** AC-19, AC-20.

### T3a.3 Build `evidence validate`

**Depends on:** T3a.2.

**Inputs and outputs:** Current diff, substantive assessments and previous policy -> fresh validated evidence.

**Verification:** `npm test -- --task T3a.3`.

**Read:** design "Change evidence contract", "What the agent must assess" and this plan's hash contract.

**Steps**

1. Define `schemas/evidence.schema.json` with repo identity, resolved base, inventory, candidate documents, unmapped-path assessments and substantive review inputs.
   Each document has `updated`, `no-impact` or `decision-needed`, with source citations and the changed behaviour identified.
2. `evidence validate --base <ref> --assessment <file> --contract <path>` recomputes the final inventory and candidate documents.
   Refuse missing assessments, omitted changed paths, unsupported comparison bases and stale substantive inputs.
3. An `updated` result needs the actual meaningful document delta.
   A timestamp-only, whitespace-only or comment-only edit does not establish that an asserted definition or rule was updated.
   Structural validation reports the limits of proving semantic correctness.
4. Required automated checks need captured execution records matching their inputs.
   Unresolved dependent decisions produce a blocked result even when every executable check passes.
5. Build fingerprints from the shared hash contract, including substantive assessment data but excluding derived fingerprints and execution fields.
   Editing a no-impact reason invalidates its review binding.
   Generating or replacing execution output does not cause a self-referential hash.
6. Read the previous contract from the comparison base and the proposed contract from the current tree.
   Validate coverage and required checks against both, including deleted scopes, changed config locations and changed check code.
   An initial contract needs an explicit selected foundation finding.
   An unavailable previous contract or unsupported previous version is blocked, with a named prerequisite.
7. Acceptance-source edits need a decision entry naming the source, old case, approved new case and affected work.
   An agent-authored replacement cannot silently redefine the expected result.

**Done when**

- Tests cover every failure above, including a contract that removes its own coverage and a forged incomplete inventory.
- The internal-fix fixture passes with a specific no-impact reason and no cosmetic document edits.
- Editing code, an assessment reason or an acceptance source invalidates affected results.
- A decision-needed result stays blocked and a completed unchanged assessment has a stable fingerprint.

**Covers:** AC-16, AC-17, AC-19, AC-21, AC-22, AC-28.

### T3a.4 Build generated-fact freshness checks

**Depends on:** T3a.3.

**Inputs and outputs:** Registered generators and source commands -> checked generated sections.

**Verification:** `npm test -- --task T3a.4`.

**Read:** design "What machines can check".

**Steps**

1. `docs generate --check` uses generators registered in the project contract.
   Each generator names a child command, document path, unique marker ID and authoritative input scope.
   Find sections between `<!-- bstack:generated <check-id> -->` and `<!-- bstack:end -->`, then compare generated bytes.
   Reject duplicate, nested or unmatched markers.
   A generator that changes project files during a check is a failed read-only contract.
2. Without `--check`, render proposed sections to scratch and apply them through a selected reviewed change set.
   Regeneration does not bypass finding selection, original hashes or exact diff review.

**Done when**

- `npm test` shows a stale section failing and passing after regeneration.

**Covers:** AC-18.

### T3a.5 Build document reference checks

**Depends on:** T3a.4.

**Inputs and outputs:** Document sources and selected relocation -> reference checks and protected rule move.

**Verification:** `npm test -- --task T3a.5`.

**Read:** design "Validate document references" row and "Glossary requirements".

**Steps**

1. `docs check` verifies registered paths and local links, and parses supported glossary formats.
2. It reports duplicate terms within one context only.
   The same word in two contexts is allowed.
3. An unsupported format is a coverage limit, not a failure.
4. Add a `move-rule` operation to `apply`.
   Define an unambiguous source rule, selected destination and exact link replacement.
   Prefer an existing authoritative standards source over creating `CODING_STANDARDS.md`.
   Validate both file changes together before writing either file.

**Done when**

- `npm test` shows a duplicate term in one context failing, the same term in two contexts passing, and `move-rule` leaving one copy and one link.

**Covers:** AC-13, AC-15.

### T3a.6 Build and prove the standalone checker in a clean checkout

**Depends on:** T3a.5.

**Inputs and outputs:** Shared validators, schemas and clean-checkout input policy -> standalone checker and clean-clone evidence.

**Verification:** `npm test -- --task T3a.6`, then the clean-checkout procedure.

**Read:** design "Keep the contract small" and this plan's clean-checkout contract below.

**Steps**

1. Build `skills/maintenance/scripts/bstack-check.mjs` (moved from repo-audit in R36) as one dependency-free file from the same validator sources used by the command interface.
   Include its needed schemas and build version so the installed checker needs no skill folder.
   A freshness check compares the generated file with its source modules and embedded schemas.
2. Install it through a selected `apply` plan at `.bstack/bin/bstack-check.mjs`.
3. Expose `node .bstack/bin/bstack-check.mjs --repo <path> --base <ref> --assessment <file> [--contract <path>]`.
   Repo, comparison base and assessment are explicit, with no search of a developer's cache.
4. Separate validation into input preflight, leaf command execution and result validation.
   Preflight checks the contract, inventory, document assessments, source links and generated facts.
   The checker executes each required leaf check exactly once and captures current evidence.
   Final validation uses those current results and the substantive reviewed assessment.
   An execution record saved earlier cannot substitute for the current clean-checkout run.
5. Use one project aggregate command that calls this checker.
   Contract leaf checks cannot call that aggregate command or the checker again.
   Validate check dependencies for cycles and reject obvious direct self-invocation before execution.
6. Run the checker in a clean checkout using the clean-checkout contract below.
   When a change modifies the checker or its coverage policy, run the checker from the comparison base against the proposed target tree as well.
   Extract that previous standalone checker to clean-checkout scratch and pass the target repo and assessment explicitly.
   Resolve previous contract paths from the base, including a deleted or moved current config.
   An incompatible prior checker requires a recorded migration decision and explicit coverage, rather than silently skipping prior-policy validation.
   Run the same structural validation and leaf checks in the working checkout and the clean checkout.
7. When a target project selects CI, extend its CI configuration from T3.4 through `apply` as an optional integration.
   bstack does not execute hosted CI, so that adapter's hosted behaviour is reported unverified.

**Done when**

- A disposable fixture cloned into a different root, with an isolated home and cache, no installed skill or agent, an explicit base and a committed assessment, passes with a complete assessment and freshly executed leaf checks.
- Seeded stale documents, absent records, missing bases, failed leaf checks, saved earlier successes and recursive commands cannot pass.
- A shallow checkout missing its comparison commit is blocked until the documented fetch step runs.
- A contract-removal change fails under its previous coverage policy, including when it edits the checker source or configuration.
- The generated validator is current, and the clean-checkout run records its own execution results without editing the committed assessment.
- No hosted run is required.

**Covers:** AC-24, AC-58.

### Clean-checkout contract

Select a committed assessment path when the project's selected delivery path needs portable review evidence.
Local-only reviews can keep evidence in scratch, but cannot claim clean-checkout assessment coverage.
The caller passes the assessment path, source revision and comparison base explicitly.
If several records cover the same change, require an explicit selection instead of guessing the newest one.
The [execution contract](command-contract.md#standalone-checker-execution) owns exact collection, binding, prior-checker and fetch behavior.

Use explicit source and base objects.
Compute their merge base, record that computation, and require it to match the assessment's comparison base.
After a rebase or a base-branch change, refresh the assessment before claiming success.
For a new repo, use the explicit empty-tree mode.

Missing base objects, an absent assessment or unsupported prior policy block the run.
The checker does not silently fetch a different base or fall back to an empty passing diff.

Optional CI adapter notes remain for target projects that select CI.
For a GitHub pull request, the adapter checks out the submitted head and fetches the base branch commit before the same merge-base computation.
For push builds, it passes the configured previous commit or comparison policy explicitly.
Other CI systems document the equivalent source refs in their adapter.
Required merge checks remain a separate owner-approved shared-system setting.
A changed workflow can omit its own checker, so the helper alone cannot guarantee that every change runs the gate.
Report that execution boundary as unverified, and never claim enforced forge protection.

For bstack itself, the chosen delivery gate is the local validation described under "Delivery gate".

### T3a.7 Write the maintenance reference

**Depends on:** T3a.6.

**Inputs and outputs:** Completed maintenance commands -> maintenance guidance and isolated scenario evidence.

**Verification:** `npm run check`, then the maintenance-only procedure from T1.2.

**Read:** design "Keeping project guidance current".

**Steps**

1. Write `references/maintenance-contract.md` (in the `maintenance` skill since R36): when to collect evidence, how to assess each candidate document, what counts as a no-impact reason, and when a decision is needed.
2. State that routine maintenance does not repeat the goal interview or the full audit.
3. Describe local and standalone checker validation, and how to supply its evidence to the project's selected delivery gate, without assuming a CI.

**Done when**

- `npm run check` passes.
- A maintenance scenario on `ts-shop` in `with` mode completes without an interview or a full audit.

**Covers:** AC-23.

## Phase 4: Installation

Phase evidence from the design: a clean install runs in the current agent and protects user edits.

### T4.1 Build the installer

**Depends on:** T3a.7.

**Inputs and outputs:** Complete skill and pinned runtime -> tested installer, ownership and recovery records.

**Verification:** `npm test -- --task T4.1` and `node scripts/check-package.mjs --skill <installed-folder>`.

**Read:** design "Installation and host contract" and this plan's child-command contract.

**Steps**

1. Define install, update and removal inputs before writing `install/install.mjs`.
   Options are `--scope user|project`, `--project <path>`, `--host claude|agents|all`, `--link`, `--dry-run` and `--uninstall`.
2. Validate prerequisites, destination paths and source package closure before mutations.
   Read the exact Git tag, and label an untagged development checkout explicitly.
3. `--dry-run` prints all file and link changes without writing files, installing dependencies or altering ownership records.
4. A first install into an occupied unowned skill folder is blocked.
   Never adopt or overwrite unrelated files merely because their names match package files.
5. For copy mode, stage the complete skill outside the destination and run the pinned runtime install there.
   Use the Windows npm adapter from T0.4.
   Validate the staged package, then apply the installation with a recoverable journal.
6. Record mode, source version, destination and exact owned file hashes in `.bstack-install.json` outside the installed skill folder.
   Do not include mutable caches, backups or installed dependency contents in the authored-file ownership list.
   Track the created dependency directory separately so removal cannot adopt a pre-existing directory.
7. Updates replace unchanged owned files and remove obsolete owned files only when their hashes still match.
   For edited or newly conflicting files, preserve them, show the diff and request the specific replacement decision.
   Without an interactive terminal, preserve conflicting files and return `blocked` with a partial-install report.
   Record the actual mixed state and do not claim that every file has the new version.
8. Uninstall removes unchanged owned files and the runtime directory created by the installer.
   Preserve edited files and unowned content, reporting retained paths.
   Keep enough ownership data for a later explicit cleanup decision.
   A removal with retained owned files is blocked rather than reported as complete.
9. For `--link`, install a directory symlink or Windows junction to the source skill folder.
   Initialise its pinned runtime before activating the link, with the source mutation stated in the preview.
   A repeated link install verifies the same source and destination without changing source files unnecessarily.
   Removal unlinks only the owned link, never recursively deletes its target.
   Updating a linked checkout is an explicit developer action and is reported as link mode, rather than a copied release.
10. Interrupted installation resumes from verified actual hashes, preserving unrelated destination content.
    Build isolated release snapshots for install tests without requiring the real release tag to exist.

**Done when**

- Tests cover copy and link modes, first-install collisions, dry run, repeat, update, obsolete files and removal.
- Edited files, unrelated content and link targets survive update and uninstall.
- Runtime-install failure and interrupted installation leave recoverable state and a non-passing result.
- The same tests pass in isolated homes in recorded real local Linux execution, without GitHub Actions.
  Node 24 and Node 26 records supplement this execution under the owner's 2026-10-10 Linux-only scope amendment R27.
- `node scripts/check-package.mjs --skill <installed-folder>` validates a clean copy installation.

**Covers:** AC-73, AC-74.
R27 changes AC-74 support and acceptance scope to Linux-only; Windows/macOS execution remains unverified and does not gate this slice.

### T4.2 Run the basic tests in the current agent

**Depends on:** T4.1.

**Inputs and outputs:** Installed package and current host -> invocation and file-loading evidence.

**Verification:** Fresh explicit and implicit invocation procedures from T1.2.

**Read:** design "Installation and host contract" and "Load only what each step needs".

**Steps**

1. Install into a fixture project with the installer.
2. Ask "audit this repo" without the explicit command.
   Then start the skill with the explicit command.
3. Where the agent shows which files it opened, compare them to the "load when" table.
   Record the host, its available capabilities and what was actually observed.
   Never infer a loading trace from prose compliance.
4. Confirm the run needs no router, akashic or no-mistakes.

**Done when**

- The plain request and the explicit command each start the skill.
- Where the host shows which files the agent opened, every opened file matches a "load when" condition, and no script source or board asset was read.
  Where it does not, the loading cases stay blocked with that limitation recorded.
- The results are recorded in `tests/eval/results/` with the agent and model.

**Covers:** AC-39, AC-40, AC-42, AC-43, AC-56, AC-75.

### T4.3 Prove both complete paths and a representative extension

**Depends on:** T4.2.

**Inputs and outputs:** Complete installed package and scenarios -> final full-path and extension evidence.

**Verification:** Final-stage full-path, repeated-audit and extension procedures from T1.2.

**Read:** design "New-project path", "Existing-repo path", "Reusable guidance for future changes" and "Acceptance cases".

**Steps**

1. Run both full paths through the release installer in fresh isolated fixtures, with `--stage final`.
   Complete intent, findings, selection, protected writes, native enforcement and maintenance evidence.
2. Re-audit a previously maintained fixture and verify that approved guidance remains authoritative without duplicates or lost user edits.
3. Run a representative extension on `ts-shop` using only the target repo's resulting guidance and checks.
   The extension must locate the approved example, use intended interfaces and exercise the agreed user journey.
4. Run a maintenance-only scenario without the interview or full audit.
5. Record script tests, agent transcripts, manual verdicts, completed installer transcripts and fresh clean-checkout checker artifacts under their acceptance IDs.
   A final result cannot cite a partial checkpoint as proof that a full path works.

**Done when**

- Both complete paths pass in the current agent using the complete installed package.
- The extension passes maintained constraints and the user journey using the intended interface.
- Repeat audit preserves user changes, and routine maintenance avoids the full audit and interview.
- All final agent procedures have fresh scored transcripts and named evidence artifacts.

**Covers:** AC-1, AC-3, AC-23, AC-54, AC-64, AC-69, AC-75.

## Phase 5: Release

Phase evidence from the design: release evidence covers every acceptance case.

### T5.1 Write worked examples and limitations

**Depends on:** T4.3.

**Inputs and outputs:** Verified fixture results -> worked examples, installation instructions and limits.

**Verification:** `npm run check` and `npm test, then example-to-result review`.

**Read:** design "Evidence and limitations".

**Steps**

1. Run the skill on each fixture and save a short worked example in `docs/examples/`: the request, the findings, the selection and the result.
2. Write the limitations in `README.md`: what scripts cannot prove, the Claude Code version limit for `AGENTS.md`, and that tests ran in one agent and model.
   State the actual operating system, Node and agent runs behind the evidence, and that hosted CI behaviour is unverified.
3. Write the install and use instructions in `README.md`.

**Done when**

- Each fixture has a worked example.
- `npm run check` and `npm test` pass.

### T5.2 Final evaluation and release

**Depends on:** T5.1.

The owner's 2026-10-12 release decision approves v0.1.0 from retained evidence with explicit v0.1.1 known issues.
The owner's later decision on that date waived further tests, evaluation and the publication gate for this release and authorized direct publication of the evidence PR.
Full release validation was not re-run.
The full qualification below remains incomplete and this task stays unticked.
See [release notes](releases/v0.1.0.md) and the [case-by-case evidence inventory](../tests/eval/results/release/approved-evidence.md).

**Inputs and outputs:** All case evidence and comparable agent runs -> validated release evidence and approved tag.

**Verification:** `npm run check`, `npm test` and `node scripts/acceptance.ts --release <version> --candidate <full-commit> --checks <hard-break-report.json> --results tests/eval/results`.

**Read:** design "Acceptance cases" and "Model-agnostic by design".

**Steps**

1. Freeze the candidate and measure the smoke tier at its final checkpoints with five runs and comparable cached five-run baselines.
   Confirm checks below 3 of 5 with five more scenario runs, requiring 6 of 10 pooled passes.
   For baseline-failed checks require w >= b + 2 of 5, or a pooled pass-rate difference of at least 0.4 after confirmation.
   Record full-tier rates weekly and before candidates; full-tier failures do not block.
2. Run the release gate with candidate-bound hard-break results and the batch ledger, using the command above.
   Hard breaks and regressions block; other failures become known issues with measured rates.
   Missing smoke measurements, incompatible baselines and pending confirmation block qualification.
   Preserve every acceptance case, including AC-24 clean-checkout evidence and AC-74 Linux lifecycle evidence under R27, as a measured result or a known-issue entry.
   Fill the coverage table with actual evidence paths and deferred verification prerequisites.
3. Ship the final evidence as "Delivery gate" describes, and include that validation run and the landed commit in the release evidence.
4. Ask the owner to approve the tag `v0.1.0` and a GitHub release.
   Then create the tag and the GitHub release manually.
   No tag-triggered workflow runs, and nothing is published to npm.

**Done when**

- The release gate passes for the frozen candidate, and every acceptance case has a measured result or a known-issue entry.
- The owner has approved, and the tag and its GitHub release exist on GitHub.

**Covers:** AC-46.

## Acceptance case coverage

Every acceptance case in the design has an owner task.
The design remains the source of each expected outcome.
The table below assigns procedures, rather than asserting that evidence already exists.

For each ID, `tests/acceptance/cases.json` names a concrete test or scenario check, its fixture and its expected result source.
Automated procedures name the test title and file, with positive and negative controls where relevant.
Agent and manual procedures name the scenario check and the transcript or board artifact needed to score it.
The runner verifies that a named test actually executed, rather than accepting a zero-test exit code.
Every result records passed, failed or blocked, its relevant input revision and an existing artifact path.
T5.2 uses `scripts/acceptance.ts --release` to classify hard breaks, regressions and known issues from repeated measurements.
See the [evaluation contract](evaluation.md#registry-and-final-selections) for the available registry and selection validation.
Repeated execution artifacts with unique run IDs are legitimate history; the gate compares compatible ledger batches and records reusable evidence from unaffected scenarios.

Fill in the "Evidence" column in T5.2.
Registry completeness is a structural check, while final case evidence proves execution.
Comparisons predating the targeted-question skill repair are historical and require refresh against the settled package before final selection.
The explicit-only invocation requirements and results in the completed task records below are historical; the [design](design.md#installation-and-host-contract) owns the current invocation contract and its evaluation.
Fixture freshness follows the [evaluation contract](evaluation.md#scenarios-and-runs); [AC-17 now passes](../tests/eval/results/release/maintenance-maintained-fixture.md) on the commissioned starting state.

| Task | Acceptance cases | Required procedure | Evidence |
|---|---|---|---|
| T0.5 | AC-41, AC-44, AC-45, AC-47 | Seeded package failures, valid package and installed-package closure | See the [case-by-case evidence inventory](../tests/eval/results/release/approved-evidence.md). |
| T1.6 | AC-3 | Board launch, verdict-to-draft update and resumed review | v0.1.1 known issues: AC-3 ([release notes](releases/v0.1.0.md)). |
| T1.7 | AC-2, AC-9, AC-12 | Intent-stage transcripts, blocked decision and confirmed term review | Passing current evidence: AC-2, AC-12 ([inventory](../tests/eval/results/release/approved-evidence.md)). v0.1.1 known issues: AC-9 ([release notes](releases/v0.1.0.md)). |
| T2.1 | AC-34, AC-35, AC-36, AC-37, AC-48 | Discovery-only briefs in both modes, wrong citations and no-web run | Passing current evidence: AC-35, AC-36, AC-48 ([inventory](../tests/eval/results/release/approved-evidence.md)). v0.1.1 known issues: AC-34, AC-37 ([release notes](releases/v0.1.0.md)). |
| T2.2 | AC-4, AC-68 | Read-only inspection and unavailable prerequisites | Passing current evidence: AC-4, AC-68 ([inventory](../tests/eval/results/release/approved-evidence.md)).  |
| T2.3 | AC-10, AC-11, AC-49 | Authoritative source discovery, equivalent names and instruction merge candidate | Passing current evidence: AC-10, AC-11 ([inventory](../tests/eval/results/release/approved-evidence.md)). v0.1.1 known issues: AC-49 ([release notes](releases/v0.1.0.md)). |
| T2.4 | AC-50, AC-51, AC-53 | History-backed signals, false-positive controls and shared-write plans | Passing current evidence: AC-51, AC-53 ([inventory](../tests/eval/results/release/approved-evidence.md)). v0.1.1 known issues: AC-50 ([release notes](releases/v0.1.0.md)). |
| T2.5 | AC-8, AC-63, AC-65 | Findings schema tests and principle-conflict report review | Passing current evidence: AC-8, AC-63, AC-65 ([inventory](../tests/eval/results/release/approved-evidence.md)).  |
| T2.6 | AC-54, AC-57, AC-69, AC-70, AC-72 | Invalid plans, dirty work, interrupted writes, resume and repeat | See the [case-by-case evidence inventory](../tests/eval/results/release/approved-evidence.md). |
| T2.7 | AC-26, AC-27, AC-29, AC-30, AC-31, AC-32, AC-33, AC-71 | Bug reproduction, pre-refactor protection, user flows and probe pairs | See the [case-by-case evidence inventory](../tests/eval/results/release/approved-evidence.md). |
| T2.8 | AC-5, AC-6, AC-7, AC-38, AC-55, AC-62 | Audit-before-interview and project-specific findings in both stacks | Passing current evidence: AC-5, AC-6, AC-7, AC-38, AC-62 ([inventory](../tests/eval/results/release/approved-evidence.md)). v0.1.1 known issues: AC-55 ([release notes](releases/v0.1.0.md)). |
| T2.9 | AC-1, AC-2, AC-9, AC-12 | Approved creation, unresolved decision and destination-collision controls | Passing current evidence: AC-2, AC-12 ([inventory](../tests/eval/results/release/approved-evidence.md)). v0.1.1 known issues: AC-1, AC-9 ([release notes](releases/v0.1.0.md)). |
| T2.10 | AC-76, AC-77, AC-78, AC-118, AC-119, AC-121 | Repeated-mistake evidence and threshold, higher rung with a replacement-naming diagnostic, and proof on a real past occurrence; the TypeScript 7 checker fallback and the fast-feedback create and maintain fixtures | AC-118 passes in `tests/scripts/verification-constraints.test.ts`; the other procedures are planned and the scenario evaluation is deferred. |
| T2.11 | AC-79, AC-80, AC-81, AC-82, AC-83 | Inputs and gaps, builder check, story-map units with evidence, `plan check` rejections and acceptance, and the write boundary | AC-82 passes in `tests/scripts/plan.test.ts`; the other procedures are planned and the scenario evaluations are deferred. |
| T2.12 | AC-84, AC-85, AC-86, AC-87, AC-88 | A named design document taken as the explanation by each of the four setup skills, and `/plan` last in both checklists | AC-88 passes in `tests/scripts/repo-audit-overview.test.ts` against both checklist orders in the installed host prompt; AC-84 to AC-87 are planned and live scenario evaluations are deferred. |
| T2.13 | AC-89, AC-90, AC-91, AC-92, AC-93, AC-94, AC-95, AC-96, AC-97, AC-98, AC-99, AC-100 | Explicit-only start, repo-first target and tool choice, suite rendering, `formal check` rejections, the `rule-proof` proof and the walkthrough, the generalised gate, `maintain` triage, sweep and repo-audit wiring, the write boundary and the architecture standard | AC-91 to AC-95 and AC-97 pass in `tests/scripts/formal.test.ts`, with AC-93 and AC-94 run by the pinned checker from `npm ci`; the first recorded result is in the [T2.13 proof record](../tests/eval/results/tasks/T2.13.formal-proof.md); the other procedures are planned and the scenario evaluations are deferred. |
| T2.14 | AC-101, AC-102, AC-103, AC-104, AC-105 | Explicit-only start, source-cited `/why` with untrusted connector text, cited `/how` mechanics, `/teach` joining both, and the one shared why-evidence reference | AC-101 and AC-105 pass in `tests/scripts/research-skills.test.ts`; AC-102, AC-103 and AC-104 are planned and the scenario evaluations are deferred. |
| T2.15 | AC-106, AC-107, AC-108 | Explicit-only start, the `transcripts` digest limited to this project's sessions with transcripts and repo unchanged, and the cited, secret-free summary in scratch | AC-106 and AC-107 pass in `tests/scripts/recall.test.ts`; AC-108 is planned and the scenario evaluation is deferred. |
| T2.16 | AC-109, AC-110, AC-111 | Explicit-only start, the kit measurement of a passing and a failing variant in scratch clones with the target unchanged, and the report that recommends from the measured evidence | AC-109 and AC-110 pass in `tests/scripts/prototype.test.ts`; AC-111 is planned and the scenario evaluation is deferred. |
| T2.17 | AC-112, AC-113, AC-114 | Local model-checker charts with a checked project pin, missing-tool blocking and wrong-hash refusal | AC-112 to AC-114 pass in `tests/scripts/formal.test.ts`, with AC-112 and AC-114 run by the pinned checker from `npm ci`. Reader-word and triage evaluations remain deferred. |
| T2.18 | AC-115, AC-116, AC-117 | Explicit-only start, the one reviewed README write with a dry run that changes nothing, and the audit and draft of a README against the checklist | AC-115 and AC-116 pass in `tests/scripts/readme.test.ts`; AC-117 is planned and the scenario evaluation is deferred. |
| T2.20 | AC-125, AC-126, AC-127, AC-128, AC-129, AC-130, AC-131, AC-132 | Package and routing registration, `design check` on valid and defective designs, the `/plan` round trip, protected writes, principles resolution and the public-repo privacy guard | AC-126, AC-127, AC-128, AC-130 and AC-131 pass in `tests/scripts/design.test.ts` and `tests/scripts/design-privacy.test.ts`; AC-125, AC-129 and AC-132 are planned until U4 adds the install and `apply` tests and the held-out routing run. |
| T2.21 | AC-133, AC-134, AC-135, AC-136 | Absent, matched, conflicting, drifting, incompatible, inexact, stale-lock, accidental-mise, unreadable and changed-input fixtures against a tripwire `mise` | AC-133 to AC-136 pass in `tests/scripts/mise-check.test.ts`; fixture evidence only, and the real-host pilot stays pending. |
| T2.22 | AC-137, AC-138, AC-139 | Create-only change set, existing-config, race, interruption and rejected-plan fixtures, and project creation with mise absent, as a tripwire and called by a declared command | AC-137 and AC-138 pass in `tests/scripts/mise-scaffold.test.ts` and AC-139 in `tests/scripts/project.test.ts`; fixture evidence only. |
| T2.23 | AC-140, AC-141 | Repository-owned native runner fixtures (normal, intentional reduction, empty suite beside passing suite, static check vs test suite, skips, missing suite/prerequisite, failures, selective no-impact), scaffolds and existing projects with and without mise opt-in, no duplicate execution, quoted-assignment tokenizer regression and managed-output freshness | AC-140 and AC-141 pass in tests/scripts/repo-owned-validation.test.ts and tests/scripts/mise-check.test.ts; fixture evidence only, and no real mise binary is installed or started. |
| T2.24 | AC-142, AC-143, AC-144 | Declared fixtures broken one rule at a time, legacy records, default and declined creation, the generated scripts against fake tools, and the repo-audit status | AC-142 to AC-144 pass in `tests/scripts/mise-declared.test.ts` and `tests/scripts/project.test.ts`; fixture evidence only. |
| T3.1 | AC-14, AC-25, AC-47, AC-59 | Authority reuse and absence of tool presets or development routing | See the [case-by-case evidence inventory](../tests/eval/results/release/approved-evidence.md). |
| T3.2 | AC-52, AC-60, AC-66 | Valid and private-import, alias-bypass and cycle cases in both stacks | See the [case-by-case evidence inventory](../tests/eval/results/release/approved-evidence.md). |
| T3.3 | AC-67 | New debt rejection, removed debt and unauthorised baseline growth | See the [case-by-case evidence inventory](../tests/eval/results/release/approved-evidence.md). |
| T3.4 | AC-58, AC-61 | Same maintained command on valid and violation disposable local copies, failure propagation and package-scope controls | See the [case-by-case evidence inventory](../tests/eval/results/release/approved-evidence.md). |
| T3a.2 | AC-19, AC-20 | Complete Git change inventory and invalid-base controls | See the [case-by-case evidence inventory](../tests/eval/results/release/approved-evidence.md). |
| T3a.3 | AC-16, AC-17, AC-19, AC-21, AC-22, AC-28 | Before/after impact, no-impact, stale input and prior-policy bypass controls | See the [case-by-case evidence inventory](../tests/eval/results/release/approved-evidence.md). |
| T3a.4 | AC-18 | Stale generated sections and checked regeneration | See the [case-by-case evidence inventory](../tests/eval/results/release/approved-evidence.md). |
| T3a.5 | AC-13, AC-15 | Context-specific terms and reviewed rule relocation | Passing current evidence: AC-13, AC-15 ([inventory](../tests/eval/results/release/approved-evidence.md)).  |
| T3a.6 | AC-24, AC-58 | Different-root clean clone, missing evidence, shallow base and fresh leaf execution | See the [case-by-case evidence inventory](../tests/eval/results/release/approved-evidence.md). |
| T3a.7 | AC-23 | Maintenance-only transcript without interview or full audit | Passing current evidence: AC-23 ([inventory](../tests/eval/results/release/approved-evidence.md)).  |
| T4.1 | AC-73, AC-74 | Copy/link lifecycle and conflict preservation, with recorded real Linux execution under R27 | See the [case-by-case evidence inventory](../tests/eval/results/release/approved-evidence.md). |
| T4.2 | AC-39, AC-40, AC-42, AC-43, AC-56, AC-75 | Fresh explicit/implicit invocation and observed file-loading trace | The [inventory](../tests/eval/results/release/approved-evidence.md) records the explicit-only release evidence; the [design](design.md#installation-and-host-contract) records the later implicit invocation evaluation. v0.1.1 known issues: AC-75 ([release notes](releases/v0.1.0.md)). |
| T4.3 | AC-1, AC-3, AC-23, AC-54, AC-64, AC-69, AC-75 | Final full-path transcripts, repeated audit and independent extension | Passing current evidence: AC-23, AC-64 ([inventory](../tests/eval/results/release/approved-evidence.md)). v0.1.1 known issues: AC-1, AC-3, AC-54, AC-69, AC-75 ([release notes](releases/v0.1.0.md)). |
| T5.2 | AC-46 | Comparable baseline/final results and all-case evidence validation | v0.1.1 known issues: AC-46 ([release notes](releases/v0.1.0.md)). |
