# TypeScript layout convention

Requires Node 24 or later and Git; it has no dependencies to install.
Run `node tests/fixtures/ts-layout/sanity.ts <built-folder>`.

Each feature is one folder under `src/features` with colocated tests, and `src/registry.ts` is generated from those folders.
layout.ts is the maintained check command behind `npm run check`.
It prints `layout-convention` for a file outside the feature folders, naming the folder path it belongs under, `cross-feature-import` when one feature imports a sibling feature directly, naming `src/protocol/index.ts`, and `registry-stale` when `src/registry.ts` differs from the folders, naming `node layout.ts --write`.
The fixture is the clean control. `tests/scripts/architecture.test.ts` seeds a misplaced file, a cross-feature import and an unregistered feature folder into disposable copies.
Sanity runs the check, the journey in `src/main.ts` and the colocated feature tests.

Serves the architecture and foundation skills' layout-convention proof as fixture inputs.
These are inputs for acceptance procedures, not evidence that those behaviours pass.
