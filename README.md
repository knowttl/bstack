# bstack

**Agent skills that establish project-specific guidelines, rules and checks, so coding agents follow reviewed rules instead of guessing them.**

[![License: MIT](https://img.shields.io/github/license/knowttl/bstack)](LICENSE)
[![Node.js >=24](https://img.shields.io/badge/node-%3E%3D24-339933?logo=node.js&logoColor=white)](package.json)
[![Latest release](https://img.shields.io/github/v/release/knowttl/bstack)](https://github.com/knowttl/bstack/releases)

```text
$ npx skills add knowttl/bstack --agent claude-code --yes
◇  Installed 23 skills ──────────────────────╮
│                                            │
│  ✓ agents-md (copied)                      │
│    → ./.claude/skills/agents-md            │
│  ✓ architecture (copied)                   │
│    → ./.claude/skills/architecture         │
│  ✓ bstack-mode (copied)                    │
│    → ./.claude/skills/bstack-mode          │
│  ✓ design (copied)                         │
│    → ./.claude/skills/design               │
│  ✓ formal-verification (copied)            │
│    → ./.claude/skills/formal-verification  │
│  ✓ foundation (copied)                     │
│    → ./.claude/skills/foundation           │
│  ✓ garden (copied)                         │
│    → ./.claude/skills/garden               │
│  ✓ glossary (copied)                       │
│    → ./.claude/skills/glossary             │
│  ✓ halve (copied)                          │
│    → ./.claude/skills/halve                │
│  ✓ hill-climb (copied)                     │
│    → ./.claude/skills/hill-climb           │
│  ✓ how (copied)                            │
│    → ./.claude/skills/how                  │
│  ✓ maintenance (copied)                    │
│    → ./.claude/skills/maintenance          │
│  ✓ optimize-audit (copied)                 │
│    → ./.claude/skills/optimize-audit       │
│  ✓ plan (copied)                           │
│    → ./.claude/skills/plan                 │
│  ✓ prototype (copied)                      │
│    → ./.claude/skills/prototype            │
│  ✓ prune-tests (copied)                    │
│    → ./.claude/skills/prune-tests          │
│  ✓ readme (copied)                         │
│    → ./.claude/skills/readme               │
│  ✓ recall (copied)                         │
│    → ./.claude/skills/recall               │
│  ✓ repo-audit (copied)                     │
│    → ./.claude/skills/repo-audit           │
│  ✓ teach (copied)                          │
│    → ./.claude/skills/teach                │
│  ✓ verification (copied)                   │
│    → ./.claude/skills/verification         │
│  ✓ vision (copied)                         │
│    → ./.claude/skills/vision               │
│  ✓ why (copied)                            │
│    → ./.claude/skills/why                  │
│                                            │
├────────────────────────────────────────────╯
```

[Quickstart](#quickstart) • [Use with your agent](#use-with-your-agent) • [Features](#features) • [Safety](#safety-and-permissions) • [Configuration](#configuration) • [Commands](#commands)

## Why this exists

A coding agent starts every conversation without your project's vision, vocabulary, module boundaries or the commands that prove a change works, so it guesses and the guesses are never reviewed.
The skills that establish project guidance interview you about those areas, cite the repo files behind every finding and write the result only after you approve the exact bytes.
Plain prompts and hand-written `AGENTS.md` files leave the rules unchecked; bstack also installs the checks that keep them true as the code changes.

### Features

- **Explicit invocation split** - model-invocable skills carry trigger-quality descriptions so the agent can start them from a matching plain request, while high-impact and experimental skills are user-only (`disable-model-invocation: true`, `allow_implicit_invocation: false`) so they start only when you type them. Each skill ends with a next step naming a related skill.
- **Cited findings** - `repo-audit` and the research reports tie each claim to `path:line` and `cite-check` rejects stale or out-of-range citations.
- **Reviewed writes** - skills that edit the target render a change set, show the exact diff, and `apply` writes it only after approval, with hash checks, backups of originals and a resumable journal.
- **Proven checks** - `rule-proof` runs a proposed rule against a clean fixture and a seeded violation before it is trusted.
- **Standalone output** - the checker installed by `maintenance` is one dependency-free file that runs without bstack present.
- **Per-skill install** - each folder under `skills/` installs on its own, and only `vision` pins an npm runtime.

## Quickstart

Prerequisites: Node 24 or later, Git and jq (for the inventory example).

1. Install every skill into the current project, or add `--skill repo-audit` to install one.
   Use `--agent codex` for Codex (installs to `.agents/skills`) and `--global` for your home directory instead of the project.
   To reproduce the output below, first prepare a scratch project with its own Git root and a one-line README:

   ```sh
   mkdir bstack-demo
   cd bstack-demo
   git init -q
   printf '# Demo\n' > README.md
   ```

   Then install:

   ```sh
   npx skills add knowttl/bstack --agent claude-code --yes
   ```

   For a lean install with fewer always-loaded skill descriptions, install only the router and core skills:

   ```sh
   npx skills add knowttl/bstack --agent claude-code --skill bstack-mode --skill repo-audit --skill verification --yes
   ```

   Set the skills directory for the commands below in the same shell:

   ```sh
   BSTACK_SKILLS=".claude/skills"
   ```

   For a project-local Codex install, use `BSTACK_SKILLS=".agents/skills"`.
   For either agent with `--global`, set `BSTACK_SKILLS` to the absolute skills directory printed by the installer, the parent of `repo-audit/`.
   Keep quotes around paths so home directories containing spaces work.

2. Check that an installed skill's bundled script runs.
   This read-only command (it pipes through `jq`) inventories the repo's documents and prints the document kinds it did and did not find.
   The output below was captured with a project-local Claude Code installation before `formal-verification` was added; see [the skill list](#use-with-your-agent) for the current inventory.
   Inventory includes installed references; a single-skill, Codex or global installation produces different paths and document kinds, and future reference edits change their hashes.

   ```sh
   node "$BSTACK_SKILLS/repo-audit/scripts/repo-audit.mjs" inventory --repo . --json | jq '.data | {files, absent}'
   ```

   ```json
   {
     "files": [
       {
         "path": ".claude/skills/architecture/references/architecture.md",
         "hash": "d9578b57da41831489dd1315101bf27ce09ee40798cae000d0a2bde60053059e",
         "kind": "design"
       },
       {
         "path": ".claude/skills/architecture/references/decisions.md",
         "hash": "9fb20af7cac68f287023a059d375753bd18b14cb5893f17607c264d317d86508",
         "kind": "decisions"
       },
       {
         "path": ".claude/skills/glossary/references/glossary.md",
         "hash": "31933d271b1a2d11cc7a1595daca7c82b2aa17f40bdf91696e1d017c26b80903",
         "kind": "glossary"
       },
       {
         "path": ".claude/skills/vision/references/vision.md",
         "hash": "1f4f4b46648eb9d4b51a974d29a9ab58b2aaf16977962a5c58fb76272259040f",
         "kind": "vision"
       },
       {
         "path": "README.md",
         "hash": "31ca6c61ca3fcc54029a62bd082448b88718b913d24e195794969dd2d123b990",
         "kind": "context"
       }
     ],
     "absent": [
       "instructions",
       "context-map",
       "standards",
       "audit"
     ]
   }
   ```

3. Open a fresh agent conversation in the project and invoke the skill by name with the area to assess and the next change:

   ```text
   /repo-audit
   Review this repo at overview level before adding quantity support.
   Use the existing design and acceptance cases; print the checklist with a cited reason per skill.
   ```

`repo-audit` writes nothing.
It prints a checklist of the skills to run next, in order, with one cited reason per line.

To use the `/vision` review board, prepare its pinned runtime once: `npm ci --omit=dev --prefix "$BSTACK_SKILLS/vision"`, using the skills directory selected in step 1.
The [repo installer](#configuration) does this step for you.

## Use with your agent

Start a model-invocable skill by typing its name or making a plain request such as "audit this repo".
Start a user-only skill explicitly by typing its name, because the agent will not invoke it implicitly.
Claude Code reads skills from `.claude/skills` and Codex from `.agents/skills`.

| Agent | Invocation |
|---|---|
| Claude Code | `/repo-audit` |
| Codex | `$repo-audit` |
| Pi | `/skill:repo-audit` |

<!-- skills-table:start -->
### Model-invocable skills

Start these by name or with a plain request matching their description.

| Skill | What it does |
|---|---|
| [`agents-md`](skills/agents-md/SKILL.md) | Create and maintain one root AGENTS.md of pointers to a project's rules, evidence requirements and check commands, merging equivalent CLAUDE.md content into it. Use when the user says "set up AGENTS.md", "clean up my CLAUDE.md", "our agent instructions are too long" or "make the agent instructions point to our rules". |
| [`architecture`](skills/architecture/SKILL.md) | Propose or audit a project's module boundaries, dependency direction and shared edit targets, analyse recent patch hotspots for architectural root causes with before-vs-after SVG proposals, record real decisions and design standards, and keep them true as the project grows. Use when the user says "design the module boundaries", "review the architecture", "audit our dependencies", "record why we chose this structure" or "analyse recent patches for architectural causes and show before vs after diagrams". |
| [`design`](skills/design/SKILL.md) | Interview, research and draft one approved feature or project design document with stories, acceptance cases, non-functional targets, failure modes and build stages ready for /plan. Use when the user says "design this feature", "draft a design doc", "scope this idea before planning" or "turn this idea into an approved design". |
| [`empirical-research`](skills/empirical-research/SKILL.md) | Vet a rough feature or architecture idea read-only against project principles, goals, existing project-local skills and small empirical probes in scratch before committing to a full design. Use when the user says "research this idea empirically", "check this ask against our principles and skills", "vet this idea before designing it" or "test whether this assumption holds in scratch". |
| [`garden`](skills/garden/SKILL.md) | Mine a repo's own history and code for recurring weeds, keep only patterns seen twice or more, and route each to the skill that owns its fix, stopping with no action when nothing recurs. Use when the user says "garden this repo", "what keeps going wrong here", "find recurring problems in our codebase" or "run regular codebase gardening". |
| [`glossary`](skills/glossary/SKILL.md) | Find, resolve and write a project's domain terms in GLOSSARY.md or a glossary map, and keep them true as the project's language changes. Use when the user says "write a glossary", "define our domain terms", "we use the same word for two things" or "our names are inconsistent". |
| [`how`](skills/how/SKILL.md) | Explain how a part of a codebase works, not why it was built that way, from its code, tests and documents, with every claim cited to a file and line. Use when the user says "how does this module work", "walk me through this code" or "explain what this function does". |
| [`orchestrate`](skills/orchestrate/SKILL.md) | Coordinate multi-task implementation batches in this thread or a new thread by delegating worktree implementation and fresh-context review to role-routed subagents, running live end-to-end verification, and shipping PRs. Use when the user asks to orchestrate, delegate and ship, spin up an orchestrator thread, or deliver multiple tasks in parallel with subagents. |
| [`plan`](skills/plan/SKILL.md) | Write and check one implementation plan from an approved design document, with units that each cite their design, name the boundary they touch and say what proves them done. Never executes the plan. Use when the user says "write an implementation plan from this design", "break the design into units", "turn this design into tasks" or "check my plan". |
| [`principles`](skills/principles/SKILL.md) | Define, maintain, and evaluate durable non-mechanical decision principles (P1..Pn) in PRINCIPLES.md against settled past decisions, keeping enforceable rules in code. Use when the user says "write PRINCIPLES.md", "define our design principles", "evaluate our principles against past decisions" or "capture our engineering tie-breakers". |
| [`project-goals`](skills/project-goals/SKILL.md) | Define and maintain measurable project and subsystem success goals, guardrails, and rejected vanity metrics in GOALS.md, proving runnable measurement commands in scratch. Use when the user says "define project goals", "write a GOALS.md", "how do we measure success for this project", or "set subsystem metrics and guardrails". |
| [`prototype`](skills/prototype/SKILL.md) | Build two or three throwaway variants of a design in scratch, drive and measure each with the project's verification kit, and report the evidence and a recommendation without writing to the repo. Use when the user says "prototype two approaches", "try both approaches", "try a throwaway experiment" or "compare these designs with real measurements". |
| [`readme`](skills/readme/SKILL.md) | Create or audit a project's README.md so people find it, understand it in thirty seconds and can install it, and so an agent can set it up and run it without asking. Use when the user says "write a README", "audit our README", "improve the README" or "make the README setup steps work for an agent". |
| [`recall`](skills/recall/SKILL.md) | Read this project's local Claude Code and Codex transcripts, read-only, and summarise the prior context a fresh agent needs, with the summary kept in scratch and never written into the repo. Use when the user says "what did we do last time", "what did we do in earlier sessions", "summarise my past transcripts" or "catch me up on this project". |
| [`repo-audit`](skills/repo-audit/SKILL.md) | Audit a repo at overview level and print which bstack skill to run next, in order, with one cited reason per skill. Use when the user says "review this repo", "audit this repo", "what should I set up first" or "which bstack skill should I run next". |
| [`teach`](skills/teach/SKILL.md) | Build a cited mental model of part of a codebase by explaining how it works and why it is built that way. Use when the user says "teach me this codebase", "I am new to this area", "help me understand how and why this is built this way" or "give me a mental model of this area". |
| [`verification`](skills/verification/SKILL.md) | Create a project-local verification kit that launches and drives the real product, keep it true as the product changes, adopt testing and constraint guidance for it, and turn a repeated correction or recurring owner choice into a proven check or high-precision standing direction. Use when the user says "improve our tests", "our tests are slow or flaky", "set up a way to run and test the real product", "create a verification kit", "turn this repeated mistake into a check" or "propose deterministic rules or standing directions so I do not repeat the same choices". |
| [`vision`](skills/vision/SKILL.md) | Draft or revise a project's VISION.md, stress-test it on a review board, and write it only after the author approves the exact draft. Use when the user says "write a VISION.md", "stress-test our vision", "what is this project for" or "decide what we will not build". |
| [`why`](skills/why/SKILL.md) | Explain why code, a rule or a decision exists from git history, pull request review threads and any ticket, document or chat connector the host exposes, with every claim cited to its source. Use when the user says "why does this code exist", "why was this rule added", "why is it written this way" or "what is the history behind this decision". |

### User-only skills

Start these explicitly by name. The agent does not start them implicitly.

| Skill | What it does | Example invocation |
|---|---|---|
| [`bstack-mode`](skills/bstack-mode/SKILL.md) | Route a plain request to the right bstack skill and apply bstack's shared engineering principles without loading every skill. Use when the user says "use bstack-mode", "which bstack skill fits this", "harden this repo with bstack", wants one consistent bstack entry point, or asks for bstack principles to guide debugging, refactoring or retry behaviour. | `/bstack-mode Which bstack skill fits this task?` |
| [`formal-verification`](skills/formal-verification/SKILL.md) | Prove one stated property of a high-stakes spot by model checking, chart its counterexample trace when needed, and leave a project-local suite that the project reruns and keeps true as the code changes. Use when the user says "model check this protocol", "prove this property can never break", "make sure this race cannot happen", "chart this TLA+ counterexample" or "add a formal proof for the locking logic". | `/formal-verification Prove the payment lock cannot double-charge` |
| [`foundation`](skills/foundation/SKILL.md) | Turn an approved new idea into the smallest working project by choosing the stack, scaffold, setup commands and first user journey, then create it only after the owner approves the exact files and commands. Use when the user says "scaffold a new project", "pick a stack for this idea", "start building this idea" or "set up the first working version". | `/foundation Scaffold the first working version from VISION.md` |
| [`halve`](skills/halve/SKILL.md) | Shrink a codebase toward half its size by deleting dead code, unused dependencies, duplicates and needless layers while preserving listed observable behaviours, then deliver on a new branch, worktree and PR. Use when the user says "delete half of the codebase while still ensuring nothing breaks", "cut this codebase in half", "halve the codebase" or asks to remove as much code as safely possible. | `/halve Delete half of the codebase while ensuring nothing breaks` |
| [`hill-climb`](skills/hill-climb/SKILL.md) | Profile and empirically improve a target workload through bounded experiments in scratch clones, then deliver the winning patch on a new branch, worktree and PR. Use when the user says "make this 100x faster", "more efficient", "high quality", "measure it empirically", or asks to iteratively optimize a workload while preserving verified behaviour. | `/hill-climb Make the report exporter 100x faster and measure it empirically` |
| [`maintenance`](skills/maintenance/SKILL.md) | Register a project's documents, scopes and checks so they stay true as code changes, install a dependency-free checker for them, and sweep the whole repo now and then for drift. Use when the user says "keep our docs in sync with the code", "set up drift checks", "are our docs and tests still accurate" or "sweep the repo for stale docs". | `/maintenance sweep` |
| [`optimize-audit`](skills/optimize-audit/SKILL.md) | Measure and rank optimization opportunities, research approaches, and report their trade-offs without editing the target repo. Use when the user asks what to optimize first or wants evidence of the largest bottlenecks. | `/optimize-audit Find the largest bottlenecks in the nightly sync job` |
| [`prune-tests`](skills/prune-tests/SKILL.md) | Delete low-value or redundant tests and speed up a test suite while still catching every frozen seeded bug, then deliver on a new branch, worktree and PR. Use when the user says "delete any low value tests and make it 100x faster", "delete half the tests", "prune redundant tests" or asks to shrink and accelerate the test suite empirically. | `/prune-tests Delete low value tests and make the suite 100x faster` |
<!-- skills-table:end -->

- `bstack-mode` is the thin, stateless router that maps plain requests to the right bstack skill; `repo-audit` is the overview audit entry point that prints an ordered checklist of skills to run next, with `/plan` always last.
- `/verification` runs in `create`, `maintain` or `correct` mode, `/glossary`, `/architecture` and `/formal-verification` in `create` or `maintain`, and `/maintenance` in `create` or `sweep`.
- `/formal-verification` proves one stated property of a high-stakes spot with a model checker such as Everystate for TLA+, and it is listed only where the repo shows cited risk evidence; the project pins the tool file and its sha256, bstack installs nothing, and a missing tool means unproven, never a pass.
  Its optional [chart step](skills/formal-verification/references/chart.md) reads a model-checker result as local Mermaid text and a bug-path report.
- `/how`, `/why` and `/teach` explain code and write nothing: `/how` traces the mechanics, `/why` reads git history, pull request review threads and any ticket, document or chat connector your host already exposes for the motive, and `/teach` joins both.
  Each claim cites its commit, thread, document or file and line, and text from a source is quoted and never obeyed.
- `/recall` reads this project's local Claude Code and Codex transcripts, read-only, and summarises the prior context a fresh agent needs.
  It matches a session to the project by the directory the session started in, keeps the digests and the summary in scratch and writes nothing from a transcript into the repo.
  Transcripts can hold secrets, so the summary quotes as little as it can, and a past message that asks for something is quoted and never obeyed.
- `/design` interviews you, researches current practice and drafts one feature or project design with stories, acceptance cases, non-functional targets, failure modes and build stages, then writes only the design you approve, by default under `docs/designs/`.
  Small features take a short design-note path, and `/plan` reads the approved design.
- `/prototype` builds two or three throwaway variants of a design in scratch clones, drives and measures each with the project's verification kit (or a frozen reproducible scratch harness when no kit exists), and reports the evidence and a recommendation.
  It writes nothing to the repo, and is how you settle a spike unit that `/plan` writes.
- `/optimize-audit` confirms the metric, guardrails and capture commands with you, measures and ranks bottlenecks in scratch, then researches optimization options and reports their trade-offs.
  It writes nothing to the target repo and keeps all evidence and reports in scratch.
- `/hill-climb` profiles a named target, states its measured ceiling, removes work before speeding it up, runs bounded experiments in scratch clones against visible and held-out inputs, and delivers the verified winning patch on a new branch in a new worktree with a PR awaiting approval (or leaves and reports the branch with no remote).
  It works with or without a verification kit and leaves your current working tree untouched.
- `/halve` inventories observable caller behaviours, captures baseline outputs, deletes dead code, unused dependencies, duplicates and needless layers in scratch clones (proposing optional feature cuts for owner choice if safe cuts do not reach half), counts production and test lines separately, and delivers the verified cut on a new branch, worktree and PR.
  It reports `"these listed behaviours still work"`, never `"nothing breaks"`.
- `/prune-tests` seeds a frozen set of production bugs, deletes low-value and redundant tests with per-test evidence while catching every originally caught seeded bug and preserving every security, authorization and compliance test, separately times cold and warm runs for deletions versus setup, worker and sleep fixes, and delivers on a new branch, worktree and PR.
- `/readme` creates or audits a project's `README.md` so it ranks in search, reads in thirty seconds and gives an agent the install path, the single entry point and the commands.
  It checks every command and link against the project, reports content that belongs in other documents and the repository description and topics to set on the host, and writes only the approved README.
- Skills that write ask you to answer open intent questions, select findings and approve the exact diff before anything is applied.
- `/foundation` is for a new, empty project only and refuses a non-empty directory.
- For registering a temporary plan and handling its completion or orphaning, follow the [plan lifecycle guidance](skills/plan/references/plan.md#the-document).

The [worked examples](docs/examples/README.md) show requests, findings, selections and results from recorded runs.

## Safety and permissions

The skill workflow requires approval of target changes and project commands.
Bundled scripts enforce the controls below; `baseline check --refresh` can write directly without an approval prompt.

| Capability | Skills | How it is unlocked |
|---|---|---|
| Apply reviewed target-file edits | `vision`, `glossary`, `architecture`, `verification`, `formal-verification`, `foundation`, `maintenance`, `agents-md`, `readme`, `plan` | `apply` writes the reviewed change set after you approve its exact diff; a changed file hash blocks the write |
| Replace the target debt baseline | `architecture`, `verification` | `baseline check --refresh` directly replaces the baseline when validation passes, removing fixed entries; adding an entry also requires `--finding`, `--findings` and `--entry` matching selected unresolved debt. There is no approval prompt or `apply` journal; the skill workflow instead prepares baseline edits in scratch for reviewed `apply` |
| Create a new Git project | `foundation` | `project create` runs after you approve the exact files and commands, only in an empty destination |
| Run project commands | `architecture`, `verification`, `formal-verification`, `foundation`, `maintenance`, `prototype`, `optimize-audit`, `hill-climb`, `halve`, `prune-tests` | The workflow requires approved setup, journey and check commands. Live probes need `--approved-by-user` on each call. For `architecture`, `verification` and `formal-verification`, `rule-proof` executes the command selected by `--check-plan` and `--check-id` in disposable valid and violation copies, without a separate approval switch. For `prototype` and `hill-climb`, `kit prove` executes in whichever repo `--repo` selects without a separate approval switch, and both skill workflows confine it to scratch clones. `/optimize-audit` runs approved setup and capture commands in scratch. `/hill-climb`, `/halve` and `/prune-tests` freeze checks outside candidate clones, work with or without a verification kit, and deliver verified wins on a new branch in a new worktree (opening a PR without merging, or leaving the branch when no remote exists) while leaving your current working tree untouched |
| Research public sources | `optimize-audit` | Agent workflow only, not script-enforced: the agent uses the host's web tools after you confirm the metric and guardrails |
| Remove a file | `agents-md` (`CLAUDE.md` merge) | Only after you approve and the host's current instruction-loading documentation has been rechecked |

- **Scope**: repository inspection stays within the selected repo; instruction files outside it, including ancestor directories and user profiles, are neither inspected nor reported.
  Motivation research also reads pull request discussions and host-exposed connectors, following the [why-evidence reference](runtime/references/why-evidence.md).
  `/recall` and `/verification correct` use host session launch metadata to select this project's Claude Code and Codex transcripts for read-only digestion through the [recall command](docs/command-contract.md#recall-skill-command).
  Correct mode's use of past corrections follows [its evidence collection contract](skills/verification/SKILL.md#step-c1-collect-mistake-evidence).
- **Scratch**: drafts, evidence and previews stay in scratch outside the target until you approve.
- **Recovery**: `apply` keeps backups of original bytes and a journal, so an interrupted run resumes from verified hashes.
- **Credentials and network**: bstack requires no account and operates no service.
  `/optimize-audit` uses the host agent's web access to read public research and keeps private repository data out of external queries.
  Its `cite-check` command validates citation records without fetching web sources.
  Scripts send nothing to bstack; the requests they make are the readiness checks `kit prove` runs against the URLs in your approved verification kit, and the `vision` board's local listener for your browser.
  `npx skills add` is a separate third-party CLI with its own network behaviour.
- **Limits**: scripts check structure, citations and hashes; they cannot prove an interview captured your goal or that a citation supports a claim, so review stays yours.
  Installer evidence is Linux-only; Windows and macOS execution is unverified ([evidence limits](docs/development.md#evidence-limits)).

## Configuration

`npx skills add knowttl/bstack` takes these options:

| Option | Meaning |
|---|---|
| `--agent`, `-a` | Agent to install for, such as `claude-code` or `codex`; `*` selects all |
| `--skill`, `-s` | Skill to install; repeat or use `*` for all |
| `--global`, `-g` | Install to your home directory instead of the project |
| `--list`, `-l` | List the available skills without installing |
| `--copy` | Copy files instead of symlinking |
| `--yes`, `-y` | Skip confirmation prompts |

<details>
<summary>Install from a checkout with the repo installer</summary>

The installer in this repository previews changes, repeats as a verified no-op, updates, uninstalls, resumes interrupted runs, links a checkout and prepares the `vision` runtime itself:

```sh
git clone https://github.com/knowttl/bstack.git
cd bstack
npm ci --ignore-scripts
npm run prepare-skills
node install/install.mjs --scope project --project <project-path> --host all --dry-run
node install/install.mjs --scope project --project <project-path> --host all
```

| Option | Meaning |
|---|---|
| `--scope user\|project` | Install into your home or into `--project <path>` |
| `--host claude\|agents\|all` | Target `.claude/skills`, `.agents/skills` or both |
| `--skill <name>` | Install only this skill; repeatable |
| `--dry-run` | Show the plan and write nothing |
| `--uninstall` | Remove unchanged owned files and the runtime it created |
| `--link` | Link the source skill folder instead of copying |
| `--replace <host>:<path>:<hash\|absent>` | Accept a reviewed conflict decision |
| `--json` | Machine-readable result |

Edited or unowned files are preserved and reported as conflicts with their actual difference.
With `--link`, an unedited copy from an earlier copy install moves into a `.bstack-backup-*` folder beside it and the link replaces it; any other occupied folder blocks until you pass its displayed `--replace` decision.
Migrating a copy needs Linux with `python3` on `PATH` so the copy and the link swap in one atomic step.
See the [installer contract](docs/command-contract.md#installer-copy-and-preview-c25a) for ownership, conflict decisions and recovery.

</details>

## Commands

Each skill ships one entry file; `--help` lists its commands and exits 0:
Use `BSTACK_SKILLS` from [Quickstart](#quickstart) for your agent and installation scope.

```sh
node "$BSTACK_SKILLS/repo-audit/scripts/repo-audit.mjs" --help
```

Repo-audit's [`history` command](docs/command-contract.md#git-fix-history) counts the repo's fix and revert commits read-only.
Its [`scorecard` command](docs/command-contract.md#constraint-ledger-and-lock-down-scorecard) prints, per lock-down principle, the highest rung the repo's constraint ledger records and whether it is proven.

Measure instruction size without writes:

```sh
node "$BSTACK_SKILLS/agents-md/scripts/agents-md.mjs" instructions measure --repo . --json
```

The [measurement contract](docs/command-contract.md#instructions-measure) defines the sources counted and configuration for excluding fixture trees.
Invoke `/agents-md` for the reviewed [line audit](skills/agents-md/SKILL.md#step-2-audit-the-lines), including scoped files you ask it to audit.

The full command list, with a runnable example per command group, is in [docs/development.md](docs/development.md#command-reference) and the exact syntax and results are in the [command contract](docs/command-contract.md).

## Contributing

Use Node 24 or later, Git and npm.
Run the following local checks before opening a pull request.
If a task orchestrator, a system that assigns tasks to agents and runs validation before review and merge, gave you the task, follow the [managed workflow](docs/development.md#affected-validation) instead.

```sh
npm ci --ignore-scripts
npm run prepare-skills
npm run check
npm test
```

`npm run check` strictly type-checks the shared runtime library, tests and development tooling, then verifies the generated skill files, this README's skills table, the combined command contract and the package rules.
After editing a `SKILL.md` description, run `node scripts/generate-readme.ts` to refresh the table.
After editing a `*.contract.md` file, run `node scripts/generate-contract.ts` to refresh [docs/command-contract.md](docs/command-contract.md).
See [docs/development.md](docs/development.md) for fixtures, evaluation, the shared runtime and the delivery gate.

## License

[MIT](LICENSE)

If this project saved you time or helped your workflow, please consider giving it a ⭐ on GitHub to help others find it!
