# Python layout convention

Requires Node 24 or later for the builder, Git and Python 3 on PATH.
Run `node tests/fixtures/py-layout/sanity.ts <built-folder>`.

Each feature is one folder under `app/features` with colocated tests, and `app/registry.py` is generated from those folders.
layout.py is the maintained check command, using the standard library only.
It prints `layout-convention` for a Python file outside the feature folders, naming the folder path it belongs under, `cross-feature-import` when one feature imports a sibling feature directly, naming `app/protocol/__init__.py`, and `registry-stale` when `app/registry.py` differs from the folders, naming `python3 layout.py --write`.
The fixture is the clean control. `tests/scripts/architecture.test.ts` seeds a misplaced file, a cross-feature import and an unregistered feature folder into disposable copies.
Sanity runs the check, the journey in `app/main.py` and the colocated feature tests.

Serves the architecture and foundation skills' layout-convention proof as fixture inputs.
These are inputs for acceptance procedures, not evidence that those behaviours pass.
