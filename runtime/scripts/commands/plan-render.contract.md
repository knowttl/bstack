## Plan render

`node skills/plan/scripts/plan.mjs plan render --repo <path>|--workspace <path> --plan <file> [--out <scratch-file>] [--json]` runs `plan check` first and renders the structured Markdown plan document in exact dependency order without target writes.
Every unit emits the exact unformatted `Design:` prefix with backticked `path:line` citations that `sweep` expects, along with `Depends on`, `Boundary`, optional `Estimated lines`, `Files to touch`, `Verify command`, `Out of scope`, `Done when` and `Evidence`.
When `removalCondition` is set in the plan record, `## How to read this` includes the removal line `Remove this plan when <path> exists.` with the path in backticks.
When `--out` is given, the rendered UTF-8 Markdown is written to that scratch path; otherwise it is returned in `data.markdown`.
Any `plan check` failure stops rendering with exit 1 and the same problem codes.
