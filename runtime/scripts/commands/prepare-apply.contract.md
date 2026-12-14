## Prepare apply

`prepare-apply --repo <path>|--workspace <path> --file <target-relative-path> --from <scratch-file> [--pointer <agents-line>] --out <scratch-directory> [--json]` builds a schema-valid `findings.json` and `change-set.json` in scratch with exact canonical-JSON SHA-256 digests (`findingsDigest`, `originalHash`, `proposedHash` and `planDigest`), without target writes.
Pass the generated `change-set.json` to `apply --dry-run` for exact-byte preview and, after user approval, to `apply`.
When `--pointer` is supplied, `prepare-apply` also stages one `AGENTS.md` edit (creating `AGENTS.md` or appending the pointer line once).
Missing `--file`, `--from` or `--out` is a usage error, exit 3; an unreadable `--from` file is blocked with `source-unavailable`, exit 2.
