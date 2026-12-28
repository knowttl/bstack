# Sweep guide

Sweep checks the whole repo against what the contract registers and returns one list.
It reads and reports; it writes nothing and starts no other skill.

## What the command returns

`sweep` fails on evidence-backed drift and passes when no drift is demonstrated in the checked scope.
Each problem's `fix` field names who repairs it.
Skipped Markdown and unsupported link fragments in registered content or `AGENTS.md` appear only in `data.coverageLimits`, with a `path` and `reason`.
These are unchecked scope, never problems or repair items, and never fail the command by themselves.

| Problem code | Meaning | Fix |
|---|---|---|
| `contract-missing` | No `.bstack/project.json` | `/maintenance create` |
| `unknown-id`, `missing-path`, `invalid-pointer`, other contract codes | A registration points at something that is gone or invalid | `/maintenance create` |
| `broken-local-link`, `invalid-glossary`, `duplicate-term` in a registered document | Broken link, empty glossary or repeated term | The document's owner: `/glossary maintain` for a glossary, `/architecture maintain` for `design`, `/vision` for `vision`, `/principles maintain` for `principles`, `/project-goals maintain` for `goals` |
| `stale-generated-section`, other generator codes | A generator's output differs from the section in its document | `/maintenance` with its `docs generate` command and a selected change set |
| Kit codes such as `file-drift`, `file-missing`, `orphan-feature-file`, `pointer-missing`, `source-path-missing` | A verification kit no longer matches its plan or the repo | `/verification maintain` |
| Suite codes such as `file-drift`, `table-drift`, `source-paths-missing`, `orphan-property-file`, `step-code-missing`, `tool-hash-mismatch` in a `formal-*` folder | A formal verification suite no longer matches its plan, the repo or its pinned tool | `/formal-verification maintain` |
| `source-changed-since-sync`, `sync-commit-missing` in a `formal-*` folder | A property's source paths changed since the commit it was last confirmed at, even if the change reached the base branch, or that commit is absent or gone after a rebase or squash | `/formal-verification maintain` |
| `broken-local-link` in `AGENTS.md` | A pointer's target is gone | `/agents-md` |
| `plan-finished` | The file named in the plan's removal condition exists | The user approves deleting the plan and its `AGENTS.md` pointer line |
| `plan-orphaned` | The plan cites a design file that is gone, or its "How to read this" section states no readable removal condition | The user approves deleting the plan and its pointer line, or restoring what it depends on |

A `formal-*` suite is checked next to the kit, and a `verify-` kit is never read as a suite.
A suite whose pinned tool file is missing is unproven and not drifted, so it appears in `data.coverageLimits` and never fails the command.

Only the document registered with the ID `plan` is read as a plan.
Its condition is the line ``Remove this plan when `<path>` exists.`` in its "How to read this" section, and its design files are the `path:line` citations in backticks on its `Design:` lines.

A document registered under another ID has no owning skill, and its problems are corrected by hand.
For registered documents, code changes or document age alone never produce a repair item or fail the command.
Formal suites follow the `formal check` rules, including source drift since a property's sync commit.

## Drift the command cannot see

The claims of every registered document are judged by reading the whole current repo, with the same evidence rules as the owning skills.

1. Inventory every registered document and the current repository areas, including staged, unstaged and untracked content.
   Review all areas, including those outside registered scopes; history may order the work but never exclude files or documents.
2. For each registered glossary, read current domain code for nouns the glossary lacks, definitions it uses differently, and names the glossary tells readers to avoid.
3. For each registered design document, read current modules for responsibilities, interfaces or dependency directions the document no longer describes.
4. For each registered README, check its instructions and factual claims against current commands, configuration and behaviour.
   For each registered vision, compare its purpose, users and non-goals with current behaviour and approved intent; report mismatches for `/vision` without deciding a new purpose.
   For each registered principles document (`id: "principles"`), check whether written tie-breakers are now mechanically enforced by checks or contradicted by current behaviour and settled decisions, reporting mismatches for `/principles maintain`.
   For each registered goals document (`id: "goals"`), check whether declared subsystems match current `DESIGN.md` and whether referenced measurement commands still exist, reporting mismatches for `/project-goals maintain`.
   For every other registered document, compare its claims with their current repository evidence and name its owning mode or manual correction when no skill owns it.
5. Check `docs/` against the standard layout in the pointer guide and flag committed PR-only screenshots/assets (such as `docs/evidence/`), one-off scratch analyses, or hand-written file/field catalogs for manual cleanup.
6. Cite document and repository `path:line` evidence for every drift item, and word it as a count and a mode, for example `3 new terms in packages/billing - run /glossary maintain`.
   Record each document as current, drifted or unchecked, naming any inaccessible evidence and unreviewed repository areas.

Do not define a term, choose a meaning or edit a boundary here.
Code shows current behaviour, not intended meaning, so the owning mode asks the author.
No committed history or baseline is needed to review the current repo.

## Report

Return one list.
Each line names the file, what drifted, the evidence and the mode to run.
End with what was checked, what could not be checked and the statement that nothing was written.
Include unresolved `data.coverageLimits` as unchecked scope in that closing account, without a repair mode or a claim of drift.
