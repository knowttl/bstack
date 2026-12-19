# AGENTS.md guide

## Contents

- [Instruction file classes](#instruction-file-classes)
- [Size measure](#size-measure)
- [Three-tier standard and docs layout](#three-tier-standard-and-docs-layout)
- [What the root file points to](#what-the-root-file-points-to)
- [Pointer audit](#pointer-audit)
- [Line-value audit](#line-value-audit)
- [Kept-rule audit](#kept-rule-audit)
- [Host loading check](#host-loading-check)

## Instruction file classes

`inventory` lists discovered regular files named `AGENTS.md`, `CLAUDE.md`, `.claude/CLAUDE.md` or `CLAUDE.local.md` inside the target, with their scope.
It follows no file or directory symlinks and inspects nothing outside the target.

| Class | Files | Treatment |
|---|---|---|
| Root | `AGENTS.md` in scope `.` | The file this skill owns |
| Scoped | Any instruction file with a scope other than `.` | Keeps its own scope, and is never flattened into the root file |
| Repo-owned `CLAUDE.md` | `CLAUDE.md` or `.claude/CLAUDE.md` | A merge candidate only when its content is equivalent to the `AGENTS.md` in its scope |
| Local variant | `CLAUDE.local.md` | Reported as possible shadowing, preserved and never edited |

A `CLAUDE.md` is mechanically equivalent when its bytes equal the existing `AGENTS.md` in its scope or its trimmed content is a lone import of that file, using the relative path from the `CLAUDE.md` directory, optionally prefixed with `./`.
`inventory` reports every root-scope `CLAUDE.md` as a review candidate, even without an existing `AGENTS.md`; it reports a nested candidate only for those mechanically equivalent cases.
A `CLAUDE.md` with other content is distinct: its extra content is repo-owned guidance for the author to place, so compare it line by line with `AGENTS.md` and propose a merge only for what the author confirms is the same guidance.
A nested file is a candidate only for the `AGENTS.md` in its own scope.

`inventory` and `instructions measure` leave out paths matching `instructions.exclude` in `.bstack/project.json`, a list of repo-relative globs such as `tests/fixtures/**`.
Use it for test inputs and fixture trees whose `AGENTS.md` and `CLAUDE.md` files are data and not the project's instructions.
Nothing is excluded unless the project lists it, and the format is in `schemas/project.schema.json`.

## Size measure

`instructions measure` reports bytes, lines and approximate tokens, which are bytes divided by four and rounded up, for each source below and a total that counts each file once.

| Source | Counted as |
|---|---|
| `AGENTS.md`, `CLAUDE.md`, `.claude/CLAUDE.md`, at any depth | The whole file |
| A file a `CLAUDE.md` imports with `@path` | The whole file, followed up to five hops inside the repo, skipping fenced and inline code |
| `.claude/skills/*/SKILL.md` and `.agents/skills/*/SKILL.md` without `disable-model-invocation: true` | The `description` only, because the host loads it to decide when to invoke the skill |

`CLAUDE.local.md` is per machine and is not measured.
An import of a file outside the repo, or a symlink, is not followed, so the total can undercount what a host loads.
Target a budget of up to ~2,000 approximate tokens for root `AGENTS.md`, and treat anything above ~2,000 approximate tokens as a review trigger to trim or graduate rules into code.

## Three-tier standard and docs layout

Root `AGENTS.md` follows the three-tier contract in the pointer guide:

- **Tier 1 (inline in root):** identity, up to ~5 irreversible turn-1 guardrails not yet blocked in code, exact affected/full/check commands and runner gotchas, a compact `Area / task -> Read first` routing table (including trigger paths for formal suites), and the concise Pull requests and Documentation rules.
- **Tier 2 (behind repo-local pointers):** deep architecture, domain contracts, taste and judgment rules, onboarding, verification kits, and subsystem guides.
- **Tier 3 (mechanical):** types, lints, import boundaries, comment bans, file-size caps, and CI checks. Delete prose once a proven check enforces the rule with a clear error message.

Keep root `AGENTS.md` free of product marketing, culture essays, generic agent defaults, and unguarded "append every new rule without asking" clauses.
New inline rules must be earned from repeated session failures (backed by transcripts or evals when available), and greenfield repos start bare.

### Documentation and Pull requests defaults

Include a concise **Documentation** block and **Pull requests** block in root `AGENTS.md` so every agent follows the same placement and delivery discipline:

- **Documentation:** most code changes do not need a doc update because agents can read the code. Before adding a paragraph, ask what a maintainer would get wrong without it, and leave it out if reading the code answers the question. Never document every feature, enumerate fields/methods/constants/timeouts, narrate control flow, maintain hand-written file catalogs, or append PR summaries. Link to relevant source instead of copying it, keep the glossary for shared vocabulary rather than a feature index, and rewrite or remove stale text in place instead of appending. Route durable docs to `docs/internals/` (or the repo's mapped architecture folder), `docs/operations/` (maintainer runbooks), `docs/user/` (when user-facing, focusing on what a feature does, how to start, and anything unintuitive rather than UI layouts), and `docs/verification.md` / `docs/review-blocking.md`.
- **Plans and work artifacts:** do not commit implementation plans, research notes, or agent scratch files (keep temporary material outside the worktree). Track active work in GitHub issues or project items. A merged PR is the implementation record.
- **Pull requests:** never make a PR unless the developer explicitly asks you to do so, one request is one PR (split only when asked), use a plain-language conventional title (`fix(area): what changed`), write a short problem/fix/verification body (`Tests kept: none` is normal when a fix does not clear the keep bar) ending with the model and harness, upload UI before/after screenshots or short video to the PR rather than committing them, and when babysitting call `watch_pull_request` and end your turn (no polling or sleeping, verify bot findings against source, fix real ones, dismiss false positives with a written reason, stay quiet when nothing is new, stop when green).

## What the root file points to

Pointers cover the project's rules, evidence requirements and maintained check commands.
Find each in the source that already owns it instead of restating it.

| Subject | Usual source |
|---|---|
| Purpose and non-goals | `VISION.md` |
| Domain terms | `GLOSSARY.md`, or `GLOSSARY-MAP.md` for several contexts |
| Design and boundaries | The design or architecture document |
| Review standards | `CODING_STANDARDS.md` or `CONTRIBUTING.md` |
| Evidence requirements | The verification kit under `.agents/skills/verify-<app>/`, or the document that says what proves a change |
| Check commands | The project's maintained check command, such as a package script or a make target, named exactly as defined |
| Affected and full test commands | The package script, make target or task the project defines for tests of the changed code and for the whole offline suite, named exactly as defined |

A source that exists but has no pointer is a suggestion for the author to select, not an error.

### Affected and full commands

Propose one pointer per available command or policy source, using its actual name and one relative link per line.
For example, with links omitted here:

```md
Iterate with the affected-test command, `<affected command>`, defined in <defining file>.
Without a task orchestrator, run `<check command>` and `<full command>` when required by the project delivery policy in <defining file>.
```

A task orchestrator is a system that assigns tasks to agents and runs validation before review and merge.
For projects delivered through one, point the agents doing tasks to the verification kit or native project guidance for targeted tests, inexpensive checks and selection coverage.
Link to the single validation declaration in the kit or native manifest, keeping full and selective commands distinct.
The orchestrator owns authoritative validation: it runs the registered command in the intended checkout and trusts its exit status for suite success, with no suite inventory contract or new reporting protocol required.
Flag instructions that duplicate completed runs, assign mandatory check selection to agents or copy the selection map.
Omit undefined commands and report missing policy to the author.
Another skill normally adds its own line when it writes its document, so do not rewrite a line it owns.

## Pointer audit

For each line of the root file, open its target and record one result:

- Resolving: the relative link names a file inside the repo that exists, and the sentence says when to use it.
- Broken: the target is missing, or the link leaves the repo.
- Copying: the line states a rule, definition or command implementation instead of pointing to the source that owns it. Propose replacing it with a pointer only when that source already holds equivalent text, and keep it otherwise.

A line with no link is either merged text the author chose to keep or a copy, so ask which.
A pointer to a command is resolving only when the project defines that command.

## Line-value audit

Give every line of the audited files exactly one class, with the evidence you opened.
Audit the root file, and audit a scoped or nested file's content the same way when the author asks; a scoped file keeps its scope and its file, and only a line the user selects is edited.

| Class | Evidence | Treatment |
|---|---|---|
| Resolving pointer | The target exists and the sentence says when to use it | Keep |
| Copy of a source | The owning source holds equivalent text | Propose a pointer in its place |
| Enforced by a proven check | The check and its proof evidence are open | Propose a pointer to the check |
| Dead | The target file, command or path no longer exists, or the command is undefined | Propose removal |
| Restates an agent default | The line says only what an agent does without being told, such as "write tests" or "follow the style" | List as a removal candidate for the user to select |
| Project-specific rule | None of the above | Keep, classified by the kept-rule audit |

Remove nothing automatically.
A dead line is proposed and a default-restating line is only listed, because the history may be unavailable and the line may still be doing work.
When the history is unavailable, say so and keep the line.

## Kept-rule audit

Classify each non-pointer rule kept in the root file, including text selected for a merge, with its file and line as evidence.
Keep the classification in scratch and the report, not in an instruction-file rule table.

- Enforceable: name the highest workable rung, starting with Eliminate (types or architecture), then Detect (lint, types or dependency-graph checks).
  For example, a rule forbidding one module from importing another is a candidate for a dependency boundary or import check.
  Suggest `/verification correct` with the cited rule as a candidate; that skill establishes repeated-mistake evidence and proves the enforcement.
  Do not invoke it, change product code or add checks during this audit.
- Judgment: explain why the rule needs contextual judgment and remains at Encode (prose) or Review (human judgment).
  For example, choosing a useful abstraction can remain a judgment rule when no type or check can decide it.

A rule does not move up merely because a check has a promising name.
Open the check and its proof evidence before proposing to replace already-enforced prose with one pointer to it.
Preserve kept text until the user selects that replacement; a candidate without proven enforcement stays reported as unenforced.

## Host loading check

Before proposing to remove a `CLAUDE.md`, read the current official Claude Code memory documentation at https://code.claude.com/docs/en/memory, section "AGENTS.md", and run the host's version command where it is available.
The page read on 2026-10-14 said:

- By default Claude Code reads `AGENTS.md` only when no `CLAUDE.md`, `.claude/CLAUDE.md` or `CLAUDE.local.md` exists in the working directory or any directory above it, so a remaining `CLAUDE.local.md` hides `AGENTS.md`.
- Reading `AGENTS.md` directly needs Claude Code v2.1.277 or later, and some sessions before v2.1.281, such as Amazon Bedrock or telemetry-disabled sessions, read `CLAUDE.md` files only.
- A session with the built-in `AGENTS.md` plugin disabled reads `CLAUDE.md` files only.
- A `CLAUDE.md` containing `@AGENTS.md` loads `AGENTS.md` once in every supported session, and the page says to keep it when some sessions cannot load `AGENTS.md` directly.

These facts change with the host, so recheck them and state what the current page and runtime say instead of repeating this list.
Present the compatibility limits with the proposal: removing the file hides the project's instructions in a session that reads only `CLAUDE.md`, and a collaborator's host or version may differ from the author's.
Keeping an import-only `CLAUDE.md` is the safe alternative, and the author chooses.
Other hosts are outside this check unless the author names one, and then the same rule applies to its official documentation.
