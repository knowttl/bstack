---
name: bstack-mode
description: Route a plain request to the right bstack skill and apply bstack's shared engineering principles without loading every skill. Use when the user says "use bstack-mode", "which bstack skill fits this", "harden this repo with bstack", wants one consistent bstack entry point, or asks for bstack principles to guide debugging, refactoring or retry behaviour.
---

## Scope

Start `bstack-mode` when the user invokes `/bstack-mode`, `$bstack-mode` or `/skill:bstack-mode`, asks for one entry point into bstack, or asks for its principles to guide debugging, refactoring or retry behaviour.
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

Pick the single skill (or at most two in sequence) that matches the request, then hand off to it by name.
Do not force a standalone skill on a near-match when the request is ordinary coding, a tiny direct edit, marketing copy or a general question outside this codebase; leave those on the calling agent instead.

| User intent | Skill |
|---|---|
| First look at a repo, "what should I set up next?", lock-down scorecard | `/repo-audit` |
| Draft, revise or stress-test a repository's `VISION.md` (purpose, users, non-goals; not feature designs or marketing blurbs) | `/vision` |
| Define domain terms or fix inconsistent naming in `GLOSSARY.md` | `/glossary` |
| Design or audit module boundaries, dependencies, shared edit targets or ADRs (not feature specs or user stories) | `/architecture` |
| Scaffold a brand-new empty project or first working version for an approved idea (pick stack, layout and setup commands) | `/foundation` |
| Create or maintain a real-product verification kit, audit slow, flaky or mocked tests, or add comment/slop checks | `/verification` (`create` or `maintain`) |
| Turn a repeated mistake from commits, PRs or transcripts into a proven check | `/verification correct` |
| Garden the repo: find weeds that recur twice or more across its history and code (reverts, workaround markers, skipped tests, god files, test-map gaps) and route each to its owner, or stop with no action | `/garden` |
| Plain improvement requests: improve this repo, prune dead code, simplify, cut complexity or polish the product, as read-only disjoint units that can be fixed in parallel | `/garden` |
| Prove a high-stakes concurrency, retry, lock or state-machine property with a model checker, maintain a formal suite, or chart a TLC counterexample trace | `/formal-verification` |
| Register docs and code scopes, wire no-mistakes doc-drift checks, or sweep the whole repo for stale docs and checks | `/maintenance` (`create` or `sweep`) |
| Create, slim down or audit `AGENTS.md` / `CLAUDE.md` pointers | `/agents-md` |
| Create or audit a repository's `README.md` for clarity, installation and agent setup | `/readme` |
| Tune `.no-mistakes.yaml` review noise, fix rounds or ignore patterns for trivial files (not doc-drift wiring or unrelated config keys) | `/no-mistakes-tuning` |
| Interview, research and draft an approved feature or project design document (stories, acceptance cases, non-functional targets, failure modes, build stages) ready for `/plan` | `/design` |
| Break an approved design into small, verifiable PR units, or check and update an implementation plan against its design | `/plan` |
| Compare 2-3 throwaway design approaches in scratch with real measurements | `/prototype` |
| Find what is slow or bottlenecked in a job, service or workload, rank optimization options and report trade-offs read-only | `/optimize-audit` |
| Iteratively improve a frozen performance metric in scratch clones and return a reviewed patch | `/hill-climb` |
| Explain how part of this codebase works (mechanics only, cited to code) | `/how` |
| Explain why code, a rule, a pin or a decision exists in this codebase (motive from git history, PRs or tickets) | `/why` |
| Build a cited mental model covering both how part of this codebase works and why it is built that way (choose `/teach`, not `/how` or `/why`, when both are requested) | `/teach` |
| Catch up from past Claude Code or Codex transcripts for this project | `/recall` |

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
