# Apply workflow and protected writes

Use this reference when preparing findings, change sets, dry-run previews, and reviewed writes through a skill's bundled `apply` command.

## Scratch isolation and approval

- Keep drafts, candidate lists, evidence sheets, transcripts, and previews in scratch outside the target until the user approves the exact bytes.
- Present each edit's problem, consequence, fix, scope, verification, and exact diff before writing.
- Confirm scope widenings and machine-configuration edits (such as native check configs, maintained check commands, or installed checkers) explicitly.
- Record approval against the exact content or plan digest it covered. Silence, interrupted sessions, and approvals of earlier bytes never count as approval.

## Findings and change-set binding

- For skills without `prepare-apply`, write one findings record in scratch (`schemas/findings.schema.json`) with stage `audit` (or `foundation` for `project create`), `starting-checks` in `requiredOutcomes` (or `journey` and `foundation-review` for `foundation`), target mode `repo` with the current HEAD revision or `workspace` with a `null` revision, and the reviewed paths as scope.
- Exclude blocked decisions and dependent proposals from the apply findings record without marking them resolved; keep the full audit findings in the scratch audit report.
- Consolidate all selected changes to the same resolved file into one complete edit in `schemas/change-set.schema.json` (`create` for a new file, `replace-file` for updates, `delete` for removals), carrying exact reviewed UTF-8 bytes and SHA-256 hashes.
- For skills with `prepare-apply` (`design`, `plan`), run `prepare-apply` to generate `findings.json` and `change-set.json` with canonical-JSON SHA-256 digests.
- For edits integrating checks into package scripts or CI, declare `checkIntegration` command paths resolving to fail-fast top-level `&&` chains with literal `continue-on-error: false` / `allow_failure: false` when present (marked `.yml`/`.yaml` CI files must use the JSON subset).

## Preview, apply, and resume

1. Preview with `node scripts/<skill>.mjs apply --repo <target> --plan <change-set> --dry-run --json` (or `--workspace` for a non-Git workspace).
2. Present the exact diff and any compatibility limits.
3. Run the unchanged plan without `--dry-run` only after the user explicitly approves those exact bytes (passing `--approved-fingerprint <planDigest>` when required for separate assessment writes).
4. `apply` enforces optimistic concurrency via SHA-256 hash preconditions, plan digests, backup rollback of original bytes, and a resumable journal.
5. Never bypass missing or failing `apply` tooling with direct project edits or an invented approval.
6. On interruption, inspect current files (and for skills that ship `state show`, run `node scripts/<skill>.mjs state show --repo <target> --run <id> --json`, or `--workspace <target>` for a non-Git workspace; for `foundation`, inspect retained journals), then repeat the unchanged plan to resume. Unrelated user edits block remaining writes.
