# Optional mise conventions

mise is an optional tool-version and task runner.
No bstack skill, native command or project requires it.
This reference owns the portable `mise.toml` profile, the places its pins come from, the invariants that keep a project runnable without mise and the assessment record that `mise check` returns.

## Contents

- [Ownership](#ownership)
- [The portable profile](#the-portable-profile)
- [Where pins come from](#where-pins-come-from)
- [Scaffolding](#scaffolding)
- [Portability invariants](#portability-invariants)
- [Assessment record](#assessment-record)
- [What Archon reads and never assumes](#what-archon-reads-and-never-assumes)
- [Planned later](#planned-later)

Words used here: the **native route** runs a command as it runs today, and the **mise route** runs the same command inside `mise exec`.

## Ownership

| Question | Owner | Where it lives |
|---|---|---|
| Which tests, lint and selection exist | Project | Native manifest, `Makefile`, scripts |
| Full and selective native commands declared for a project | Project | Kit `validation` object, or the native manifest when there is no kit |
| Which exact tool versions mise selects | Project, checked by bstack | Root `mise.toml`, derived from the manifests below |
| Whether a project uses the mise route | Archon | Per-project setting outside the repo, default `native` |
| Whether a given config may execute | Archon | Trusted approval outside the repo |
| Mandatory checks, test mode, promotion, review | Archon | Existing policy, unchanged |
| Installing mise or tools | Host owner | Separate approval, never bstack or Archon |

## The portable profile

bstack generates only this shape, at the repo root, and only after the owner asks for it.

```toml
[tools]
node = "24.14.0"
pnpm = "10.22.0"

[tasks.lint]
run = "pnpm lint"

[tasks.test]
run = "pnpm test"

[tasks.validate]
run = "pnpm run validate"
```

1. `[tools]` holds plain strings with a complete `X.Y.Z` version.
   `latest`, `lts`, partial versions, ranges, arrays, option tables and `path:`, `ref:`, `rev:`, `branch:`, `tag:` or `prefix:` forms are outside the profile.
2. `[tasks.<name>]` holds one `run` string and an optional `description`.
   The reserved names are `lint`, `test` and `validate`, and each is optional.
3. A task wraps one existing native entry point.
   `validate` must equal the declared `validation.full` string byte for byte when one is declared.
   A missing native entry point is reported, never filled in with a command that exists only in mise.
4. There is no selective task.
   The mise route runs the declared `validation.selective` through `mise exec`, so selection rules keep one definition.
5. `min_version` is allowed and is omitted by default.
6. Templates, `[env]`, `[settings]`, `[hooks]`, includes, task `depends`, `file`, `tools`, `sources` and `outputs` are outside the profile.
   `sources` and `outputs` matter most: mise skips a task whose outputs look fresh, which could report success without running a check.
7. `mise.lock` is optional.
   When it is committed, its versions must match `[tools]`.

mise documents that a file limited to rules 1, 2 and 5 loads without a trust grant.
That is why the profile bans `[settings]`.
It is not a licence for Archon to execute the file.

## Where pins come from

| Tool | Exact declarations | Constraints that a pin must satisfy |
|---|---|---|
| node | `.nvmrc`, `.node-version`, `package.json` `devEngines.runtime` | `engines.node`, non-exact values in the exact sources |
| npm, pnpm, yarn | `package.json` `packageManager` (checksum suffix removed), `devEngines.packageManager` | `engines.<tool>` |
| go | `go.work` or `go.mod` `toolchain goX.Y.Z`, else a three-part `go X.Y.Z`, also `.go-version` | Two-part `go X.Y` as a minimum |
| python | `.python-version` with three parts | `pyproject.toml` `requires-python`, two-part `.python-version` |
| uv | none | `pyproject.toml` `[tool.uv] required-version` |
| any of these | `.tool-versions`, because mise and asdf read it directly | none |

- An active root `go.work` takes precedence over `go.mod`, matching Go and mise.
  This is the only precedence rule.
- All other exact declarations for one tool must agree.
  Two different values are a `manifest-conflict`, and bstack never picks one.
- When only a constraint exists, the owner supplies an exact version in the reviewed plan and bstack checks it against the constraint.
- When npm has no declaration, it is not pinned, because Node supplies it.
- A tool outside this table may be pinned, and it is reported as `unsourced-pin` because bstack cannot check it for drift.
- mise does not read `.nvmrc`, `go.mod` or `package.json` unless a setting enables it.
  The exact copy in `mise.toml`, checked for drift, avoids depending on that setting.
- Range syntax is evaluated for the semver forms npm uses, the PEP 440 forms Python uses and the Go minimum.
  Any other syntax is reported as `constraint-unreadable`, so compatibility stays unverified and is never reported as compatible.

## Scaffolding

`mise scaffold` renders this profile from a reviewed plan that follows `schemas/mise-plan.json`.
Run it only after the owner asks for mise.

- The plan names tools and existing native task commands.
  An exact native declaration supplies the version, and the plan supplies one only when the manifests give no exact version.
- It is create-only.
  An identical `mise.toml` is a no-op, any other mise configuration blocks with `mise-config-exists`, and there is no update option.
  A person edits an existing configuration, using the findings of `mise check`.
- Assessment errors and the notices `outside-profile`, `additional-config` and `constraint-unreadable` reject the plan.
- In a repo it writes a change set to scratch, and `apply` makes the reviewed write.
  For a new project, `--workspace` on the scratch scaffold returns the bytes for the `project create` change set.
- `project create` assesses a change set that includes `mise.toml`, and blocks on assessment errors and on setup or journey commands that call mise.

## Portability invariants

- **P1.** Setup, launch, lint, targeted tests, full and selective validation run with mise absent.
- **P2.** No declared native entry point, or command it reaches, calls `mise`, a mise shim or a path in mise's data directory.
- **P3.** Kit and manifest `validation` strings stay native and are never prefixed with `mise`.
- **P4.** Removing `mise.toml` and `mise.lock` changes no native command, test or selection result.
- **P5.** A repo without `mise.toml` is in state `absent`, and `mise check` exits 0.
  A project with `mise.toml` but no kit opt-in gets the same `kit check` result as today.
- **P6.** bstack never runs `mise install`, `mise use`, `mise trust` or `mise lock`.

## Assessment record

`mise check --repo <path> --json` returns this as `data`.
The command only reads files and never starts mise.
The record follows `schemas/mise-assessment.schema.json`, which rejects unknown fields.

```json
{
  "schema_version": 1,
  "state": "assessed",
  "profile": "portable",
  "config_digest": "<sha256>",
  "inputs": [{ "path": "mise.toml", "sha256": "<sha256>" }],
  "tools": [{
    "name": "node", "pin": "24.14.0", "status": "matched",
    "exact": [{ "path": ".nvmrc", "pointer": "line 1", "value": "24.14.0" }],
    "constraints": [{ "path": "package.json", "pointer": "/engines/node", "value": ">=24" }]
  }],
  "tasks": [{ "name": "validate", "run": "pnpm run validate", "status": "matched" }],
  "findings": [],
  "limitations": []
}
```

- `state`: `absent` or `assessed`.
- `profile`: `portable`, `extended` or null when absent.
  A config that cannot be parsed is `extended`.
- Tool `status`: `matched`, `missing`, `drift`, `incompatible`, `conflict`, `unsourced` or `unreadable`.
  `missing` means the pin satisfies every constraint but no native source declares an exact version.
  `unreadable` means the pin, or a manifest the pin needs, cannot be read as a version.
- Task `status`: `matched`, `drift` or `missing-native`.
- A finding has `code`, `severity`, `path`, `pointer`, `message` and `fix`.
  A pointer is a JSON pointer, or `line N` for line-based files.
- `config_digest` is SHA-256 over canonical JSON of `inputs` sorted by path.
  Inputs are the mise files, `mise.lock` and every manifest read for a pin or task.

| Code | Severity | Meaning |
|---|---|---|
| `manifest-conflict` | error | Two native sources name different exact versions |
| `pin-drift` | error | The pin differs from the exact native declaration |
| `pin-incompatible` | error | The pin fails a native constraint |
| `pin-inexact` | error | The pin is a plain string but not a complete version |
| `lock-drift` | error | `mise.lock` disagrees with a pin |
| `task-drift` | error | `validate` no longer matches the declared full command |
| `task-native-missing` | error | A task has no native entry point |
| `native-requires-mise` | error | A declared native entry point reaches mise |
| `config-unreadable` | error | The TOML, or a manifest that a pin needs, cannot be parsed |
| `declaration-missing` | notice | A tool is in use but has no exact native version |
| `unsourced-pin` | notice | The pin has no recognised native source |
| `constraint-unreadable` | notice | The range syntax is unsupported, so compatibility is unverified |
| `outside-profile` | notice | The config uses features outside the profile, such as option tables or `[env]` |
| `additional-config` | notice | Another mise file can change the result, such as `mise.local.toml` or `.mise.toml` |

Errors give exit 1 and notices give exit 0.
In state `absent`, every finding is a notice.
Notices appear only in the JSON `findings`, not in the text output.
Later scaffolding and the kit opt-in treat `outside-profile`, `additional-config` and `constraint-unreadable` as blocking.

The command hashes every input before and after the read.
A byte that changes between the two passes returns `blocked` with `changed-input`.
The same bytes always give the same record, including the same `config_digest`.

## What Archon reads and never assumes

| Archon may use | Condition |
|---|---|
| Its stored native command and test mode | Always, unchanged |
| The bytes of `mise.toml`, `mise.lock` and manifests | Only after the project setting is `mise`, and compared with its own approval |
| `config_digest` and findings | As a diagnostic. Archon computes its own digest from trusted blobs |
| Tool versions | Only as observed inside the running environment |

Archon never assumes any of the following from `mise.toml`.

- That the project opted in, that the file is trusted or that tools are installed.
- That `tasks.validate` is the validation command, that a task's exit 0 is proof or that a task defines mandatory checks.
- That a pin is the version that ran, or that a healthy mise route means the raw host is healthy.
- That the file is complete, since parent, local, environment and global config can also apply.

### Execution contract

Archon runs required validation as `sh -c <command>`.
The mise route prefixes that exact argument vector and changes nothing inside it.

```text
native: ["sh", "-c", "<stored command>"]
mise:   ["mise", "exec", "--no-deps", "--", "sh", "-c", "<stored command>"]
```

Archon clears inherited `MISE_*` variables and sets these only for the child process.

| Setting | Why |
|---|---|
| `MISE_AUTO_INSTALL=0`, `MISE_OFFLINE=1` | `mise exec` installs missing tools by default |
| `MISE_PARANOID=1` | `mise exec` otherwise records trust for the config it loads, and a set `CI` variable trusts everything |
| `MISE_TRUSTED_CONFIG_PATHS=<checkout>` | Set only after Archon's own digest approval, so no lasting grant is written |
| `MISE_CEILING_PATHS=<parent of the repo root>` | Stops parent directories from adding config |
| `MISE_GLOBAL_CONFIG_FILE`, `MISE_SYSTEM_CONFIG_FILE` | Point at an Archon-owned empty file so host config cannot change tools |
| `MISE_ENV` unset | Stops an environment file from joining the config |
| `MISE_ACTIVATE_AGGRESSIVE=1` | Without it, existing `PATH` entries can win inside `sh -c` and in `#!/usr/bin/env node` scripts |

Archon refuses to start the mise route when any other project mise file, including an untracked one or `.miserc.toml`, is present and unapproved.
Failure on one route never starts the other.
Archon binds its proof to the route, its own config digest, the mise version, the observed tool versions, the policy digest and the exact base and head.

## Planned later

These are not implemented and are listed so the profile stays one definition.

- A kit opt-in, `"mise": { "version": 1 }` in `kit.json`, under which `kit check` also fails on assessment errors and a selective kit lists `mise.toml` and `mise.lock` in `validation.protectedPaths`.
- Parity observations in the trusted observations file, with the codes `route-missing`, `route-mismatch`, `toolchain-mismatch` and `native-incompatible`, and `parity: "unverified"` when no mise observations exist.
- The validation evidence v1 record does not change, because environment identity belongs to the trusted runner and a repo-written record could claim any environment.
