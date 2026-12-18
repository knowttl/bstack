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

Use `--mode verification-v2` with an input object containing `payload` and optionally `expected` to check a [native verification version 2 message](../../runtime/scripts/commands/kit-scaffold.contract.md#native-verification-version-2-opt-in).
The trusted `expected` object may bind `operation`, `message_type`, `workload`, `fresh`, `base_sha`, `head_sha`, `integrated_tree_sha`, `policy_fingerprint`, `environment_fingerprint`, `toolchain_fingerprint` and `mandatory_checks`.
A successful contract test means the request or response conforms to the strict version 2 schema and all semantic consistency invariants.
