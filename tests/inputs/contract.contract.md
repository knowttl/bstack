## C4a public test command

`node tests/inputs/contract.ts --mode draft --workspace <directory> --input tests/inputs/draft.json --json` exercises the shared library without changing production dispatch.
`--mode repo --repo <directory>` exercises the Git mode.
Its input is `{ "schemaVersion": 1, "paths": [<relative path>], "scratch": <boolean> }` with no additional fields.
It validates all paths before optionally writing `draft.txt` in a new scratch run.
Valid and invalid fixtures in `tests/inputs/` cover refusal with no partial writes.
See [development](../../docs/development.md#validate) for suite selection and the [implementation plan](../../docs/implementation-plan.md#progress) for slice progress.

Use `--mode validation-evidence` with an input object containing `evidence` and optionally `expected` to check a [native validation record](../../runtime/scripts/commands/kit-scaffold.contract.md#native-validation-version-1).
The trusted `expected` object supplies the requested `mode`, `base_sha`, `head_sha` and `mandatory` check IDs.
A successful contract test means the record is consistent, including when it reports a failed or blocked run.
