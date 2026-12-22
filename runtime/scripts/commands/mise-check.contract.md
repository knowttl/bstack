## Optional mise assessment

```sh
node skills/verification/scripts/verification.mjs mise check --repo <path> [--declared] --json
```

`mise check --repo <target> [--declared] [--json]` assesses the mise configuration at the repo root against the native manifests, with the shared argument and result contracts.
It accepts no other option and rejects `--workspace`.
It only reads files.
It never starts mise, runs a hook, task or script from any file, installs a tool, grants trust, writes the repo or creates scratch.
The [mise reference](../../references/mise.md) owns the portable profile, the places pins come from and the portability invariants, and `data` follows `schemas/mise-assessment.schema.json`, which rejects unknown fields.

The command reads these root files when they exist: every mise config and lock file (`mise.toml`, `.mise.toml`, `mise.local.toml`, `.mise.local.toml`, `mise.<env>.toml`, `.mise.<env>.toml`, `.mise/config.toml`, `mise/config.toml`, `.config/mise.toml`, `.config/mise/config.toml`, `.config/mise/config.local.toml`, `.config/mise/conf.d/*.toml`, `.miserc.toml` and `mise.lock`), the manifests `.nvmrc`, `.node-version`, `package.json`, `go.work`, `go.mod`, `.go-version`, `.python-version`, `pyproject.toml`, `.tool-versions` and `Makefile`, and each `.agents/skills/verify-*/kit.json`.
Paths resolve through the shared path rules, so a link that leaves the repo fails with `escaping-path` before it is read.
Nested directories, parent directories and the user's and system's mise configuration are not read, and the limitations in `data.limitations` say so.

A repo is declared when its Git index holds a regular `bin/mise` that is the script `mise generate install-script` writes, or when `--declared` is passed.
Every other repo is legacy: it follows the rest of this section, and an uncommitted, linked or hand-written `bin/mise` is neither read nor reported.
For a declared repo the command also reads `bin/mise` and the root library locks and version files that show which tools the project uses, and `data.adoption` is `declared`.
It then also fails with `bootstrap-missing`, `bootstrap-invalid`, `config-missing`, `lock-missing`, `lock-checksum-missing` and `tool-undeclared`, reports `outside-profile` as an error, and reports `additional-config` as an error for a file in the Git index.
`lock-checksum-unavailable` is a notice, and extra tasks are assessed like the reserved ones instead of reported.
The [mise reference](../../references/mise.md#declared-projects) owns the standard and the meaning of each code.

A legacy repo with no root `mise.toml` returns `data.state` `absent`, `profile` null, no tools or tasks and exit 0.
Any other mise file it finds is a notice, and the file is never assessed.
Otherwise `data.state` is `assessed`, `profile` is `portable` or `extended`, and `tools`, `tasks` and `findings` are sorted by name, then by severity, path, pointer and code using code-unit order.
The same bytes always return the same record, including the same `config_digest`.

Findings with severity `error` also appear in `problems` and give `failed` with exit 1.
Findings with severity `notice` appear only in `data.findings` and never change the status.
The error codes are `manifest-conflict`, `pin-drift`, `pin-incompatible`, `pin-inexact`, `lock-drift`, `task-drift`, `task-native-missing`, `native-requires-mise` and `config-unreadable`.
The notice codes are `declaration-missing`, `unsourced-pin`, `constraint-unreadable`, `outside-profile` and `additional-config`.
Each finding has a `path`, a JSON `pointer` or `line N`, a `message` and a `fix`.

A declared native entry point is the `validation.full` and `validation.selective` strings of each applied kit, or of `package.json` when no kit declares any.
The command follows each entry point and each reserved task through `npm`, `pnpm` and `yarn` scripts and through every `make` recipe, using the same traversal as `kit check`, and reports `native-requires-mise` for any command whose program is `mise`, whose path is a mise shim or install, or that sits behind leading environment assignments including quoted values (such as `FOO="bar" mise run x`) or wrappers such as `env`, `exec` and `sudo`.
A mention of `mise` as an argument is not a call.
A task whose script, make target or command cannot be resolved reports `task-native-missing`, and files named by `node`, `python`, `bash` or `sh` are not checked for existence.
Unsupported range syntax reports `constraint-unreadable` and never counts as compatible.

The command hashes every candidate input before assessing and again after.
Any added, removed or changed input returns `blocked` with one `changed-input` problem per path and no data.
The read also stops on an unresolvable link and returns the shared path problems.
Scanning for hidden mise calls is static, so a call built at run time is not found.
Fixture evidence from this command is never evidence about a real host.
