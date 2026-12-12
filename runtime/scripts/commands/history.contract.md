## Git fix history

`history --repo <target> [--json]` summarises the fix and revert commits in the target's local Git history without writes.
`data.git` counts commits reachable from the current HEAD, fixes whose subjects start with a Conventional Commit `fix:` prefix (including a scope or breaking-change marker), and reverts whose subjects start with the word `revert`, case-insensitively, plus `recentFixes` (up to 20 most recent matching commits with `sha`, `subject` and `files`).
These are subject-based counts of locally available Git history, and missing ancestors are never fetched.
Unreadable Git history returns `git: null` and a limitation in `data.limitations`.
