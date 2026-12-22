# mise conventions

mise is a tool-version and task runner.
A new bstack project uses it by default to give a fresh clone its exact tools from one command, and such a project is called declared.
For every other project mise stays optional, and nothing here changes how that project is checked.
This reference owns the portable `mise.toml` profile, the declared project standard, the places pins come from, the invariants that keep native commands free of mise and the assessment record that `mise check` returns.

## Contents

- [Ownership](#ownership)
- [Declared projects](#declared-projects)
- [The portable profile](#the-portable-profile)
- [Where pins come from](#where-pins-come-from)
- [Scaffolding](#scaffolding)
- [Portability invariants](#portability-invariants)
- [Assessment record](#assessment-record)
- [Repository-owned validation and task orchestrators](#repository-owned-validation-and-task-orchestrators)

## Ownership

| Question | Owner | Where it lives |
|---|---|---|
| Successful run definition (required suites, explicit nonzero exits on missing suites, unexpected skips, missing prerequisites, infrastructure failures, test failures and zero tests executed per required test suite, and existing thresholds; static checks distinct from test suites) | Project repository | Native manifest, `Makefile`, scripts |
| Full and distinct selective native commands (preserving documented legitimate selective no-impact behaviour separately from full validation) | Project repository | Native manifest, `Makefile`, scripts, or kit `validation` declaration |
| Exact tool versions in a declared project | Project repository, checked by `mise check` | Root `mise.toml` and `mise.lock`, with native version files repeating what other tools read |
| Installing the declared tools and locked libraries for one clone | The person or agent who runs it | `<project>/scripts/setup.sh`, the only script that installs |
| Putting the declared tools on `PATH` for a host command | Project repository | `<project>/scripts/with-tools.sh`, which never installs |
| Optional exact tool pins in any other project, and task aliases delegating once to existing native commands | Project repository, checked by bstack | Root `mise.toml`, derived from native manifests |
| Running the registered command in the intended checkout and trusting its exit status, plus generic execution integrity, timeout, cancellation, scheduling, exact revision, command identity, clean checkout, stale-result safeguards, review, merge controls and failure diagnostics | Task orchestrator, when one manages delivery, otherwise the person running the command | Existing execution and delivery controls; no mise-specific wrapping, approval storage, tool parsing, trust grants, diagnostic scripts or new fallback |
| Installing mise or host tools outside `<project>/scripts/setup.sh` | Host owner | Separate approval, never bstack or a task orchestrator |

## Declared projects

A project is declared when its Git index holds a `bin/mise` that is the script `mise generate install-script` writes.
That file is the marker because a project commits it only to give clones their tools, while `mise.toml` and `mise.lock` also exist in projects that never adopted this standard.
A hand-written, linked or uncommitted `bin/mise` does not count.
Pass `--declared` to `mise check` for a project that must follow the standard, which also reports a missing or replaced `bin/mise`.
Use the flag in the project's own checks and before the first commit, because deleting the committed bootstrap otherwise removes the marker with it.

| File | Role | Source |
|---|---|---|
| `mise.toml` | Exact version of every tool the project uses | `mise scaffold` |
| `mise.lock` | Checksum of each download | `mise lock`, never by hand |
| `bin/mise` | Downloads one pinned mise, 2026.11.6 or newer | `mise generate install-script`, never by hand |
| `<project>/scripts/setup.sh` | Checks prerequisites, installs the locked tools and libraries, prints versions and runs a quick check | `mise scaffold` |
| `<project>/scripts/with-tools.sh` | Runs one command with the declared tools first on `PATH` | `mise scaffold` |
| `README.md` | Names the prerequisites, the setup command and the quick verification | `mise scaffold` returns a section to adapt |

- `mise check` adds the errors in the [assessment record](#assessment-record) and treats everything outside the profile as an error.
  Extra tasks with a plain `run` string are allowed.
- A tool counts as used when a root manifest, version file or library lock belongs to it, or when `.tool-versions` or `packageManager` names it.
  Manifests and locks are recognised for node, pnpm, yarn, bun, deno, python, uv, poetry, pdm, pipenv, go, rust and ruby.
  npm needs no pin, because Node supplies it.
  Nested manifests are not read, so pin the tools of a nested package yourself.
- A `validate` task may be the verification v2 `full` operation instead of the declared `validation.full` when a `capabilities` task runs the same program, because v2 is registered beside an unchanged v1 command.
- Run `<project>/scripts/setup.sh` on a fresh clone, or when a host command fails because a tool or library is missing.
  It is not a step for every worktree, because installed tools are shared.
- The wrapper uses matching tools already on `PATH`, then the ones mise installed.
  It finds the mise binary itself and never relies on shims, shell activation or a service's environment, because a shim follows the current folder and may install a tool when it runs.
- Every script that calls mise sets `MISE_SAFE=1`, because otherwise mise can run code from the project file.
  A plain `mise.toml` needs no trust decision, so nothing runs `mise trust` or adds a trusted folder.

## The portable profile

bstack generates only this shape, at the repo root, for a new project's tool setup or after the owner asks for it.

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
3. A task wraps one existing native entry point once, without recursion (neither a task nor a native command may call `mise`).
   `validate` must equal the declared `validation.full` string byte for byte when one is declared.
   A missing native entry point is reported, never filled in with a command that exists only in mise.
4. There is no selective task.
   Full and selective commands stay distinct native entry points so selection rules and documented legitimate selective no-impact behaviour keep one definition outside mise.
5. `min_version` is allowed and is omitted by default.
6. Templates, `[env]`, `[settings]`, `[hooks]`, includes, task `depends`, `file`, `tools`, `sources` and `outputs` are outside the profile.
   `sources` and `outputs` matter most: mise skips a task whose outputs look fresh, which could report success without running a check.
7. `mise.lock` is required in a declared project and optional elsewhere.
   When it is committed, its versions must match `[tools]`.

Keeping the profile free of `[settings]`, `[env]` and `[hooks]` keeps the file declarative and portable.
A task orchestrator, a system that assigns tasks to agents and runs validation before review and merge, does not need to parse `mise.toml`, wrap commands in `mise` or manage mise trust grants.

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
- In a declared project `mise.toml` is where a version is chosen, and a native file that repeats it must agree.
- A tool outside this table may be pinned, and it is reported as `unsourced-pin` because bstack cannot check it for drift.
- mise does not read `.nvmrc`, `go.mod` or `package.json` unless a setting enables it.
  The exact copy in `mise.toml`, checked for drift, avoids depending on that setting.
- Range syntax is evaluated for the semver forms npm uses, the PEP 440 forms Python uses and the Go minimum.
  Any other syntax is reported as `constraint-unreadable`, so compatibility stays unverified and is never reported as compatible.

## Scaffolding

`mise scaffold` renders this profile from a reviewed plan that follows `schemas/mise-plan.json`.
Run it for a new project's tool setup, or in an existing repo only after the owner asks for mise.

- The plan names tools and existing native task commands.
  An exact native declaration supplies the version, and the plan supplies one only when the manifests give no exact version.
- It is create-only.
  An identical `mise.toml` is a no-op, any other mise configuration blocks with `mise-config-exists`, and there is no update option.
  A person edits an existing configuration, using the findings of `mise check`.
- Assessment errors and the notices `outside-profile`, `additional-config` and `constraint-unreadable` reject the plan.
- In a repo it writes a change set to scratch, and `apply` makes the reviewed write.
  For a new project, `--workspace` on the scratch scaffold returns the bytes for the `project create` change set.
- For a new project the plan's `setup` names extra prerequisite commands, the folders that hold a library lock and one quick check.
  The result then also holds `<project>/scripts/setup.sh`, `<project>/scripts/with-tools.sh` and a README section.
  Each lock selects an install that cannot change it, such as `npm ci`, `pnpm install --frozen-lockfile` or `uv sync --locked`.
- `project create` includes the tool setup unless its plan sets `toolSetup` to `"declined"`, and refuses a set that is incomplete, differs from the rendered scripts or fails the declared check.
  It never runs `<project>/scripts/setup.sh`, because that installs tools.
- A declined plan may still include `mise.toml`, which `project create` assesses under the optional rules.

## Portability invariants

- **P1.** Launch, lint, targeted tests, full and selective validation run without calling mise once `PATH` holds the right tools.
  In a declared project mise supplies those tools, and any other source of the same versions works too.
  In every other project setup also runs with mise absent.
- **P2.** No declared native entry point, or command it reaches, calls `mise`, a mise shim or a path in mise's data directory.
  Only `<project>/scripts/setup.sh` and `<project>/scripts/with-tools.sh` call mise, and an entry point may use the wrapper to choose `PATH`.
- **P3.** Kit and manifest `validation` strings stay native and are never prefixed with `mise`.
- **P4.** Removing `mise.toml` and `mise.lock` changes no native command, test or selection result.
- **P5.** A repo that is not declared and has no `mise.toml` is in state `absent`, and `mise check` exits 0.
  Its record and exit code are the same as before declared projects existed.
  A project with `mise.toml` keeps the same native command and `kit check` results as one without it.
- **P6.** bstack commands never run `mise install`, `mise use`, `mise trust` or `mise lock`, and nothing adds a trusted folder.
  The creating agent runs `mise lock` and `mise generate install-script` itself, in scratch.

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

- `adoption`: `declared` for a declared project, and left out of every other record.
- `state`: `absent` or `assessed`.
  A declared project is always `assessed`.
- `profile`: `portable`, `extended` or null when there is no `mise.toml`.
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

A declared project adds these, reports `outside-profile` as an error and reports `additional-config` as an error when the file is committed:

| Code | Severity | Meaning |
|---|---|---|
| `bootstrap-missing`, `config-missing`, `lock-missing` | error | `bin/mise`, `mise.toml` or `mise.lock` is absent |
| `bootstrap-invalid` | error | `bin/mise` is not the generated script |
| `lock-checksum-missing` | error | A lock entry has no checksum although its backend supplies one |
| `tool-undeclared` | error | A root manifest or library lock uses a tool that `[tools]` does not pin |
| `lock-checksum-unavailable` | notice | mise records no checksum for this tool's backend, such as `core:rust` or `npm:` |

Errors give exit 1 and notices give exit 0.
In state `absent`, every finding is a notice.
Notices appear only in the JSON `findings`, not in the text output.
Create-only scaffolding treats `outside-profile`, `additional-config` and `constraint-unreadable` as blocking.

The command hashes every input before and after the read.
A byte that changes between the two passes returns `blocked` with `changed-input`.
The same bytes always give the same record, including the same `config_digest`.

## Repository-owned validation and task orchestrators

The project repository defines what constitutes a successful run:

- Its registered full command runs every required suite and exits nonzero on missing suites, unexpected skips, missing prerequisites, infrastructure failures, test failures and zero tests executed per required test suite (including one empty suite beside a passing one), while enforcing existing applicable thresholds.
- Static checks (format, lint, type check) are not test suites and never substitute for an executed required test suite.
- Intentional reductions in test count are fine; no historical suite inventory, count floor beyond nonempty, per-deletion approvals or new reporting protocol is required.
- Full and selective commands stay distinct, preserving documented legitimate selective no-impact behaviour separately from full validation.
- Independent review checks that a change does not weaken tests; a nonempty but incomplete run can escape the nonempty rule, so responsibility for selection and coverage belongs in repository scripts and review.
- Each suite keeps one native implementation. Optional `mise.toml` task aliases delegate once to existing native commands without recursion or mandatory adoption.

A task orchestrator, when one manages delivery, runs the registered command in the intended checkout and trusts its exit status for suite success, while keeping its generic execution integrity, timeout, cancellation, scheduling, exact revision, command identity, clean checkout, stale-result safeguards, review, merge controls and failure diagnostics.
The orchestrator needs no mise-specific wrapping, approval storage, tool parsing, trust grants, diagnostic scripts or new fallback, and a missing required command fails clearly.

Example of one native suite implementation in `package.json` with an optional `mise.toml` delegating once without recursion:

```json
{
  "scripts": {
    "check": "node scripts/check.mjs",
    "test": "node scripts/run-required-suites.mjs",
    "validate": "npm run check && npm test",
    "test:selective": "node scripts/run-selective-suites.mjs"
  }
}
```

```toml
[tools]
node = "24.14.0"

[tasks.lint]
run = "npm run check"

[tasks.test]
run = "npm test"

[tasks.validate]
run = "npm run validate"
```

Here `validate` runs static checks and every required test suite (rejecting an empty required suite even when another suite passes), `test:selective` remains a distinct native entry point outside `mise.toml`, and every optional mise task delegates once to a native script that never calls `mise`.
