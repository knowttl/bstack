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

Most code changes do not need a doc update because agents can read the code.
Never add feature catalogs, field/method enumerations, control-flow narration, or PR summaries. Rewrite or remove stale text in place.
Do not commit implementation plans, scratch research notes, or PR-only screenshots/assets to `docs/`.

| Area / task | Read first |
|---|---|
| Checkout, installer lifecycle, fixtures, and commands | [docs/development.md](docs/development.md) |
| Release scope, skill boundaries, and verification requirements | [docs/design.md](docs/design.md) |
| CLI and installer contracts | [docs/command-contract.md](docs/command-contract.md) |
| `AGENTS.md` and `docs/` layout standard | [runtime/references/agents-pointer.md](runtime/references/agents-pointer.md) |
| Independent review blocking criteria | [docs/review-blocking.md](docs/review-blocking.md) |

## Pull requests

- Never open a PR unless asked. One request is one PR.
- Use a plain-language conventional title (`fix(area): what changed`) and a short problem, fix, and verification body naming the model and harness used.
- Upload UI or visual evidence to the PR on GitHub, never commit PR-only screenshots or assets.
- When babysitting a PR, use `watch_pull_request` and end your turn (never poll or sleep).
- Review every change against [docs/review-blocking.md](docs/review-blocking.md).
