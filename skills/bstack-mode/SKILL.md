---
name: bstack-mode
description: Route a plain request to the right bstack skill and apply bstack's shared engineering principles without loading every skill. Use when the user says "use bstack-mode", "which bstack skill fits this", "harden this repo with bstack", wants one consistent bstack entry point, or asks for bstack principles to guide debugging, refactoring or retry behaviour.
disable-model-invocation: true
---

## Scope

Start `bstack-mode` only when the user explicitly invokes `/bstack-mode`, `$bstack-mode` or `/skill:bstack-mode`, or selects it through the host's skills menu.
Do not start it implicitly.
This skill is a thin, stateless router over bstack's skills and selects principles for specific engineering decisions.
It holds no execution playbooks, edits no files and opens no pull requests.

## Non-negotiables

Apply these rules whenever routing or running bstack work:

1. **Audit before editing.** Restate the goal, inspect the repo read-only and cite every factual claim to `path:line` checked against current bytes.
2. **Enforce the constraint ladder.** Stop at the highest level that works: Architecture -> Types -> Lint / static / model check -> Automated test -> Agent instructions / docs -> Human review.
3. **Prove checks before trusting them.** Every new lint, boundary, comment or formal check must fail on a real past mistake (or seeded violation when no past bug exists) with a clear fix diagnostic, then pass on clean code.
4. **Verify real behaviour.** Drive the real product end to end, test against real local databases instead of mocking persistence, and preserve all security, authorization and compliance tests.
5. **Match ceremony to stakes.** Preview exact diffs and get owner approval before writing high-stakes or shared-config files; use the lighter path for tiny, reversible edits.
6. **Derive the design from observable contracts.** Reconstruct the problem from what callers can observe and derive the smallest structure that satisfies those contracts. Treat the current or proposed implementation as a hypothesis that evidence can disprove. Simplify the design when the cost of verification rises out of proportion to the risk.

## Route to the right skill

Pick the single skill (or at most two in sequence) that matches the request.
For a `model` skill below, hand off to it by name.
For a `user-only` skill below, do not start it yourself.
Name the user-only skill (with a one-line example invocation) for the user to type instead.
Do not force a standalone skill on a near-match when the request is ordinary coding, a tiny direct edit, marketing copy or a general question outside this codebase.
Leave those on the calling agent instead.

| User intent | Skill | Start |
|---|---|---|
| First look at a repo, "what should I set up next?", lock-down scorecard | `/repo-audit` | `model` |
| Draft, revise or stress-test a repository's `VISION.md` mission statement, problem solved, target users, non-goals and scope fence (not engineering principles, feature designs or marketing blurbs) | `/vision` | `model` |
| Define, maintain or evaluate durable non-mechanical decision principles (P1..Pn) in `PRINCIPLES.md` against settled past decisions (keeping enforceable rules in code) | `/principles` | `model` |
| Define or maintain measurable project and subsystem success goals, guardrails and rejected vanity metrics in `GOALS.md` | `/project-goals` | `model` |
| Define domain terms or fix inconsistent naming in `GLOSSARY.md` | `/glossary` | `model` |
| Design or audit module boundaries, dependencies, shared edit targets, ADRs or recent patch hotspots with structural before-vs-after SVG proposals (not feature specs or user stories) | `/architecture` | `model` |
| Scaffold a brand-new empty project or first working version for an approved idea (pick stack, layout and setup commands) | `/foundation` | `user-only` |
| Create or maintain a real-product verification kit, define the validation contract, prove test selection conforms, audit redundant, slow, flaky or mocked tests and coverage gaps, or add comment/slop checks | `/verification` (`create` or `maintain`) | `model` |
| Turn a repeated mistake or recurring owner choice from commits, PRs, reviews or transcripts into a proven check or high-precision standing direction | `/verification correct` | `model` |
| Garden the repo: find weeds that recur twice or more across its history and code (reverts, patch-churn hotspots, workaround markers, skipped tests, god files, test-map gaps) and route each to its owner, or stop with no action | `/garden` | `model` |
| Plain improvement requests: improve this repo, prune dead code, simplify, cut complexity or polish the product, as read-only disjoint units that can be fixed in parallel | `/garden` | `model` |
| Prove a high-stakes concurrency, retry, lock or state-machine property with a model checker, maintain a formal suite, or chart a TLA+ counterexample trace | `/formal-verification` | `user-only` |
| Register docs and code scopes, set up doc-drift checks, or sweep the whole repo for stale docs, validation commands and test-selection coverage | `/maintenance` (`create` or `sweep`) | `user-only` |
| Create, slim down or audit `AGENTS.md` / `CLAUDE.md` pointers | `/agents-md` | `model` |
| Create or audit a repository's `README.md` for clarity, installation and agent setup | `/readme` | `model` |
| Vet a rough idea read-only against project principles, goals, existing project-local skills and small scratch probes before designing (not a full design doc, multi-variant prototype comparison or performance audit) | `/empirical-research` | `model` |
| Interview, research and draft an approved feature or project design document (stories, acceptance cases, non-functional targets, failure modes, build stages) ready for `/plan` | `/design` | `model` |
| Break an approved design into small, verifiable PR units, or check and update an implementation plan against its design | `/plan` | `model` |
| Orchestrate multi-task implementation batches via worktree subagents, fresh-context review, live E2E verification, and PR delivery (in-thread or new orchestrator thread) | `/orchestrate` | `model` |
| Compare 2-3 throwaway design approaches in scratch with real measurements | `/prototype` | `model` |
| Find what is slow or bottlenecked in a job, service or workload, rank optimization options and report trade-offs read-only | `/optimize-audit` | `user-only` |
| Make a specific target much faster, more efficient or higher quality ("make this 100x faster and measure it empirically") via profiled scratch-clone experiments and deliver on a new branch, worktree and PR | `/hill-climb` | `user-only` |
| Delete half of a codebase (dead code, unused dependencies, duplicates, needless layers or approved feature cuts) while preserving listed observable behaviours, delivered on a new branch, worktree and PR | `/halve` | `user-only` |
| Delete low-value or redundant tests ("delete half the tests" or "delete low-value tests and make it 100x faster") while still catching every frozen seeded bug, delivered on a new branch, worktree and PR | `/prune-tests` | `user-only` |
| Explain how part of this codebase works (mechanics only, cited to code) | `/how` | `model` |
| Explain why code, a rule, a pin or a decision exists in this codebase (motive from git history, PRs or tickets) | `/why` | `model` |
| Build a cited mental model covering both how part of this codebase works and why it is built that way (choose `/teach`, not `/how` or `/why`, when both are requested) | `/teach` | `model` |
| Catch up from past Claude Code or Codex transcripts for this project | `/recall` | `model` |

When no standalone skill matches, select the applicable principles below and end routing here.
That includes direct bug fixes, feature changes, local refactors, retry or idempotency fixes, PR or diff reviews (open `references/review.md`), running or fixing an individual test, tiny one-line doc or config edits (such as bumping a timeout or copyright year), marketing blurbs, and general programming questions outside this codebase.
Return control to the calling agent to do the requested work under the six non-negotiables and the selected principles (do not start `/repo-audit` unless the request asks for a repo-wide audit).

## Load when

Read the relevant principle before acting when its trigger fires.
Name the principle only when it changed a decision.

| When | Open |
|---|---|
| Two fixes based on one assumption fail the same check | `references/principles/attack-the-premise.md` |
| Debugging a reported or reproduced failure, or about to add a guard, retry or fallback | `references/principles/fix-root-causes.md` |
| Choosing a measure or relying on a measured difference | `references/principles/explain-the-number.md` |
| Removing dead weight before adding, or deciding whether to add a layer | `references/principles/laziness-and-subtraction.md` |
| Replacing an internal API whose callers can migrate together | `references/principles/migrate-callers-then-delete-legacy-apis.md` |
| Authoring an approved private multi-phase migration or rewrite plan | `references/principles/outcome-oriented-execution.md` |
| Manual work or evidence collection is hard to repeat or review | `references/principles/build-the-lever.md` |
| A state-changing operation may retry or resume after interruption | `references/principles/make-operations-idempotent.md` |
| Concurrent actors might write the same target | `references/principles/separate-before-serializing-shared-state.md` |
| Parsing external data, designing domain types or encoding state transitions | `references/principles/boundary-and-type-discipline.md` |
| Choosing product scope, interface behaviour or public API ergonomics | `references/principles/experience-first.md` |
| Reviewing a change or pull request | `references/review.md` |

## Next step

When the request asks for repo setup or a repo-wide audit, run `/repo-audit` next to get a cited, ordered checklist, or ask the user which single skill from the table to run.
After the calling agent finishes a principle-guided change via the fallback above, suggest `/verification` to prove it.
