# bstack

Agent skills and standalone checks that establish project-specific rules, boundaries, and verification kits.
Read [docs/design.md](docs/design.md) for requirements (only the sections your task lists) and [docs/development.md](docs/development.md) for checkout, validation, and delivery conventions.

## Ways to hurt yourself

- Never edit generated copies under `skills/*/references/`, `skills/*/scripts/*.mjs`, or `skills/*/schemas/` directly: edit `runtime/` and regenerate with `node scripts/generate-skills.ts`.
- Keep the checkout outside any `node_modules` directory: Node 24 refuses to strip types there (`ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`).
- Never take expected test results from the implementation: derive them from the design, plan, or acceptance case (TDD is not the default, see [docs/design.md](docs/design.md#verification-requirements)).

## Commands and verification

- Setup and validation: Node 24 command block in [README.md](README.md).
- Iterate on one task: `npm test -- --task <id>` from [tests/tasks.json](tests/tasks.json).
- Maintained check (run before pushing): `npm run check`.
- Regenerate bundled skill files after editing `runtime/`: `node scripts/generate-skills.ts`.
- Tests drive public commands as child processes against disposable fixtures ([docs/development.md](docs/development.md#conventions)), reusing `tests/scripts/discovery-fixture.ts` and `tests/fixtures/build.ts`.
- Write and review every test against [skills/verification/references/testing.md](skills/verification/references/testing.md#test-quality-rules).

## Documentation and area routing

Most code changes do not need an internal documentation change. Agents can read the code.
- `docs/` internal docs are for architectural decisions and their reasons, constraints that span components, and implementation traps that are hard to discover from the source. Before adding a paragraph, ask what a maintainer would get wrong without it. If reading the relevant code answers the question, leave it out.
- Do not document every feature, enumerate fields, methods, constants, timeouts, or migration numbers, narrate control flow, maintain hand-written file catalogs, or append PR summaries. Anything that can drift will drift. Link to the relevant source instead of copying it.
- When a documented decision or constraint changes, rewrite or remove the affected text. Do not append another account of the new behaviour.

## Plans and work artifacts

- Do not commit implementation plans, research notes, or agent scratch files (keep temporary material outside the worktree).
- Track active work in GitHub issues or project items. A merged PR is the implementation record.

| Area / task | Read first |
|---|---|
| Checkout, installer lifecycle, fixtures, and commands | [docs/development.md](docs/development.md) |
| Release scope, skill boundaries, and verification requirements | [docs/design.md](docs/design.md) |
| CLI and installer contracts | [docs/command-contract.md](docs/command-contract.md) |
| `AGENTS.md` and `docs/` layout standard | [runtime/references/agents-pointer.md](runtime/references/agents-pointer.md) |
| Independent review blocking criteria | [docs/review-blocking.md](docs/review-blocking.md) |

## Pull requests

- Never make a PR unless the developer explicitly asks you to do so.
- Conventional commit titles in plain language (for example, `fix(agents-md): tighten root token budget check`).
- Body: the problem in a sentence or two, then how you fixed it. In Verification, list your proof (including ephemeral repro output or captures). `Tests kept: none` is normal when a fix does not clear the keep bar. End with the model and harness that did the work.
- UI or visual changes need before/after images (motion or timing needs a short video). Upload PR evidence to GitHub, never commit PR-only screenshots or assets.
- One request is one PR. Split only when asked.
- When babysitting: call `watch_pull_request` and end your turn. Do not poll or sleep. Verify each bot finding against the source, fix real ones, dismiss false positives with a written reason. Stay quiet when nothing is new, and stop when bots are green on the latest commit.
- Review every change against [docs/review-blocking.md](docs/review-blocking.md).
