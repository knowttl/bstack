# AGENTS.md standard

The root `AGENTS.md` is a lean, three-tier operating briefing for coding agents, not a full copy of project docs and not a bare list of uncontexted links.
Keep the root file compact (soft budget ~600 to 1,200 tokens, review trigger above ~1,500 tokens).
`/agents-md` owns the file, its structure, the `CLAUDE.md` merge and the pointer audit, and every other skill adds only the pointer line for what it wrote.

## Three-tier boundary

- **Tier 1 (inline in root `AGENTS.md`):** only what prevents a costly turn-1 mistake or routes the agent before its first edit: identity, irreversible guardrails not yet blocked in code, exact commands and runner gotchas, a compact area routing table, and the concise PR and documentation rules.
- **Tier 2 (behind repo-local pointers):** architecture rationale, domain contracts, taste and judgment rules, onboarding, verification kits, formal suites, and subsystem guides. Never link outside the repository.
- **Tier 3 (enforced mechanically):** types, lints, import boundaries, file-size caps, comment bans, and CI checks. Once proven with a clear error message, delete the prose rule.

## Root shape

Organise the root `AGENTS.md` into up to six short sections (omit any section that does not apply, and start bare on greenfield repos until real failures earn a line):

1. **Identity** (1 to 2 lines): what the project is, with links to `VISION.md` and `GLOSSARY.md` when present.
2. **Ways to hurt yourself** (max ~5 bullets): irreversible operational, security, live-session, or host-destructive traps not yet blocked in code.
3. **Commands and verification**: exact build, affected-test, full-suite/gate commands ("run once before the gate"), non-obvious runner gotchas, and links to `verify-<app>` and `docs/verification.md`.
4. **Documentation and area routing**: a compact `Area / task -> Read first` table (including trigger paths for formal suites) plus the anti-bloat and standard `docs/` folder rules.
5. **Pull requests**: never open a PR unless asked, one request is one PR, conventional title, short problem/fix/verification body with model and harness, upload UI screenshots/video to the PR (never commit PR-only assets), and watch without polling when babysitting, plus a link to `docs/review-blocking.md`.
6. **Parallel work** *(optional, multi-agent repos only)*: file-claim rules, shared lockfile/Makefile ownership, and stuck-loop stop conditions.

Keep each sentence on its own line so diffs stay clean and one pointer can be added or removed without touching its neighbours.

## Standard `docs/` layout

Create a folder only when the project needs it:

| Location | Owns | Never put here |
|---|---|---|
| Root (`/`) | `README.md`, `AGENTS.md`, `CLAUDE.md` (`@AGENTS.md` stub), `VISION.md`, `GLOSSARY.md` | Implementation plans, runbooks, scratch notes |
| `docs/internals/` (or existing mapped architecture folder) | Durable architectural decisions and their reasons, cross-component contracts, and traps code cannot show | Feature catalogs, field/method lists, control-flow narration, PR summaries |
| `docs/operations/` | Maintainer setup, deployment, live-stack safety, release, and debugging runbooks | End-user guides or architecture essays |
| `docs/user/` | End-user guides in the product's voice (omit if `README.md` covers it) | Contributor tooling or UI layout descriptions |
| `docs/verification.md`, `docs/review-blocking.md` | Testing/verification policy (including test keep bar) and reviewer blocking criteria | One-off logs or PR screenshots |
| `.agents/skills/` | Repeatable agent workflows (`verify-<app>`, `formal-*`, domain skills) | Static architecture prose |
| Outside git (issues/PRs or local scratch) | Implementation plans, research notes, one-off analyses, PR before/after screenshots and videos | Committed into `docs/` or `docs/evidence/` |

## Adding a pointer

A skill proposes each pointer independently for selection in the same review that writes its document, and includes only selected pointers in the plan.
Consolidate all selected pointers into one complete edit per resolved `AGENTS.md` before preview and apply.
Read the target's root instruction files first, then use the first case that applies:

| Root state | Edit |
|---|---|
| `AGENTS.md` exists | `append-line-once` for one selected pointer, or `replace-file` with the complete original content plus all missing selected pointer lines for multiple pointers; omit an edit when all selected lines are already there |
| No `AGENTS.md`, `CLAUDE.md`, `.claude/CLAUDE.md` or `CLAUDE.local.md` | One `create` edit of `AGENTS.md` with the heading, a blank line and all selected pointer lines |
| No `AGENTS.md`, but a root `CLAUDE.md`, `.claude/CLAUDE.md` or `CLAUDE.local.md` | No edit: Claude Code reads those files instead of `AGENTS.md`, so name `/agents-md` as the next step for the user to run |

Never rewrite other lines of the file, and never add a pointer for a document that was not written.
