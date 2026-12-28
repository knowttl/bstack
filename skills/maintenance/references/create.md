# Create guide

Create registers what the project keeps true and installs a checker for it.
It never writes a document's content: terms, boundaries, mission, principles and goals stay with their own skills.

## Contents

- Register the documents
- Record the instruction baseline
- Offer the no-comments rule
- Install the checker
- Run the docs-only check
- Effect and limits

## Register the documents

`.bstack/project.json` follows `schemas/project.schema.json`.
Register only documents the project already keeps, each with a stable `id` and its repo-relative `path`.

| Document | Register as | Owner of |
|---|---|---|
| Glossary or each context glossary | any `id`, with `glossary: {context, format}` | domain terms |
| Design or architecture document | `id` `design` | module boundaries and responsibilities |
| Vision | `id` `vision` | mission, users, scope and non-goals |
| Principles | `id` `principles` | non-mechanical decision and judgement tie-breakers |
| Project goals | `id` `goals` | project and subsystem success measures and guardrails |
| Implementation plan | `id` `plan` | its units, and the removal condition it states |
| Anything else, such as the README | a descriptive `id` | its own facts, owned by no skill |

The sweep reads these IDs to name the mode that fixes a document, so keep `design`, `vision`, `principles`, `goals` and `plan` exact.
For new or reorganised documentation, follow the standard `docs/` layout from the pointer guide: durable architecture decisions in `docs/internals/` (or the repo's existing mapped architecture folder), maintainer runbooks in `docs/operations/`, end-user guides in `docs/user/`, and verification/review policies in `docs/verification.md` and `docs/review-blocking.md`.
Never register or commit PR-only screenshots/videos, scratch research notes, or one-off analyses under `docs/`.
Map code to documents with `scopes`: each scope lists the code paths a document describes, in `paths`, and the `documentIds` and `ruleIds` that govern them.
A rule names a literal sentence in an authoritative document as its `pointer`, and the checks that prove it.
Use the project's own check command as a leaf check and never invoke the checker from a leaf.
Add a `generators` entry only for a section that a command renders into a document between markers.

## Record the instruction baseline

The instructions an agent loads grow by accretion, so the contract records how large they are and the docs-only check fails when they grow past it.
Put test inputs and fixture trees in the draft contract's `instructions.exclude`, because their `AGENTS.md` and `CLAUDE.md` files are data and not loaded instructions.
Prepare a scratch clone reflecting the target's current filesystem state, including staged, unstaged, untracked and ignored files.
Place the draft contract and final proposed edits, including any instruction-file pointer, in that clone.
Run `instructions measure --repo <scratch-clone> --json` and record `data.total.bytes` as `bytes` in `instructions.baseline`, with a specific `reason` saying why that size is right now:

```json
"instructions": { "exclude": ["tests/fixtures/**"], "baseline": { "bytes": 6457, "reason": "Initial project guidance" } }
```

If a selection or revision changes the proposed instruction tree or exclusions while the contract edit remains selected, refresh the clone from the target's current filesystem state, apply the selected edits, remeasure and update the baseline, then validate and present the revised bytes for approval.
If the contract edit is deselected, leave the existing contract unchanged, validate the selected tree in scratch, and report any resulting failure.
The docs-only check measures the same sources as `instructions measure` and passes while the total is at or below `bytes`.
A change that needs more, including re-recording an existing baseline during create, must raise `bytes` to the new measure in the same change and replace `reason` with a new reason why the growth is worth its cost, so the increase shows in the diff for review.
Use `Measured when registered` only for first registration when the prior contract is readable and has no baseline.
If the prior contract or `origin/main` cannot be read, restore access before checking instruction growth.
After pruning, lower `bytes` to the new measure so the saved room cannot be spent again unreviewed.
A contract without `instructions.baseline` is accepted only when the readable prior contract also has no baseline, or when no prior contract is available and no instructions are loaded.

## Offer the no-comments rule

Offer an owner-selected rule that enforces the strict comment ban (`--strict` mode in `/verification`'s `comment-check generate`): reject every comment in project-authored code, including tests, test fixtures and snapshots that are code, except rule-specific tool directives, license or SPDX headers, and a shebang on the first line.
Directives include `# type: ignore[code]`, `//go:build` and `# noqa: CODE`; rationale, warnings, documentation comments and linked explanations are violations.
Exclude only vendored third-party code, tool-generated output marked as generated, and non-code files such as lockfiles from this rule.
Existing contributor guidance that permits other comments needs reconciliation before adoption.

For Python, Go and TypeScript, generate the deterministic checker with `comment-check generate --repo <target> --language <python|go|typescript> --strict --json` (owned by `/verification`) instead of maintaining a separate policy; for another language, use a maintained native linter rule only when it enforces the whole policy, or propose a small project-owned tokenizer check.
Wire the selected check into the project's one maintained check command, and include all proposed files, dependencies, configuration and handling of existing violations in the review.
Do not alter existing comments or enforcement without the owner's approval of the exact changes.
Before adoption, prove the selected rule and the integrated command in disposable fixtures: clean code and files with directives, license or SPDX headers and a shebang pass, while a plain comment, a doc comment and a linked explanation each fail with the expected diagnostic.
Repeat the proof with a plain comment as the sole violation in a project-authored code fixture, such as `tests/fixtures/example.py` in a Python project, and in a snapshot that is code when the project has one; each must fail with the rule's diagnostic.
Record unsupported syntax and languages as coverage limits.

## Install the checker

The checker is the file `scripts/bstack-check.mjs` in this skill, and it is installed unchanged at `.bstack/bin/bstack-check.mjs` as a `create` or `replace-file` edit in the reviewed change set.
It needs only Node 24 and Git, so it runs without this skill installed.
Compare the installed bytes with the skill's copy when the skill is updated, and propose a `replace-file` edit when they differ.

## Run the docs-only check

Docs-only mode checks the current tree against the contract in `.bstack/project.json` and needs no base, assessment or network:

```sh
node .bstack/bin/bstack-check.mjs --repo . --docs-only
```

It exits 0 on a pass, so a broken link, an invalid or duplicate glossary entry, a stale generated section or instructions larger than `instructions.baseline` fails it.
Pass `--contract <repo-relative-path>` when the project chose another contract location.

## Effect and limits

- Report the command for the project's own delivery gate to run; this skill does not add or edit a pipeline, a hosted workflow or a hook.
  `/verification` and `/foundation` may offer an optional pre-push hook to a repo that has no gate, so maintenance never adds one itself and never replaces a gate with one.
- The checker checks structure, not meaning, so terms and boundaries that drifted are what the sweep finds.
- The command runs repository files, so a contributor who edits the checker or the contract changes what it checks; the signed-off per-change assessment, which SKILL.md names, covers edits to either.
