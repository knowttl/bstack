## Optional mise scaffolding

```sh
node skills/verification/scripts/verification.mjs mise scaffold --repo <path> --plan <file> --json
node skills/foundation/scripts/foundation.mjs mise scaffold --workspace <scratch-scaffold> --plan <file> --json
```

`mise scaffold` renders the portable `mise.toml` that the [mise reference](../../references/mise.md#the-portable-profile) defines, for a new project's tool setup or when the owner asked for one.
It never writes the target, starts mise, installs a tool or grants trust.
The plan follows [the plan schema](../../schemas/mise-plan.json): `tools` names each tool and `tasks` names the existing native command behind `lint`, `test` or `validate`.
Every field is required except a tool's `version` and a task's `description`, and unknown fields fail.

A tool without a `version` takes its exact native declaration from the [pin sources](../../references/mise.md#where-pins-come-from).
Conflicting declarations fail with `manifest-conflict`, and a tool with only a constraint or no declaration fails with `version-required` until the owner supplies an exact version.
A supplied version is checked against every declaration, so it fails with `pin-drift` or `pin-incompatible` when they disagree.
A plan with no tool and no task fails with `empty-plan`, and a repeated tool or task, including the aliases `nodejs` and `golang`, fails with `duplicate-entry`.

The rendered file is assessed with the same rules as [mise check](mise-check.contract.md#optional-mise-assessment) before anything is returned.
Any error, and the notices `outside-profile`, `additional-config` and `constraint-unreadable`, fail with exit 1 and no change set.
Other notices stay in `data.assessment.findings`.
Inputs are hashed before and after the read, and a change blocks with `changed-input`.

The operation is create-only and has no update option.
An identical `mise.toml` returns `data.outcome` `unchanged` with `data.path` and `data.planDigest` null.
A different `mise.toml`, or any other mise configuration file at the root, blocks with `mise-config-exists`, and a person edits it using the findings of `mise check`.
An existing `mise.lock` does not block by itself, but a version that differs from a pin fails with `lock-drift`.

With `--repo`, a new file returns `outcome` `proposed` with `data.path` (the change set in scratch), `data.planDigest`, `data.files`, `data.diff`, `data.content` and `data.sha256`.
Review it with `apply --dry-run`, then apply the unchanged change set.
A `mise.toml` that appears before the apply blocks it with no overwrite.
A manifest that changes after the scaffold is not part of the change set, so run `mise check` after the apply to detect the drift.
With `--workspace`, `outcome` is `rendered` and no change set is written.
With `--workspace`, a plan may hold `setup` with `prerequisites` (extra command names), `libraries` (folders that hold a library lock) and `quickCheck` (one native command).
`data.setup.files` then holds the `path`, `content` and `sha256` of `scripts/setup.sh` and `scripts/with-tools.sh`, and `data.setup.readme` a README section.
Setup installs each library with a command that keeps its lock unchanged.
A named folder without a lock, or root libraries without one, fail with `library-lock-missing`, a lock outside the named folders fails with `library-not-installed`, and a quick check that calls mise or runs setup fails with `native-requires-mise`.
`setup` with `--repo` fails with `setup-workspace-only`, because existing projects are not migrated.
Add `data.content` and `data.sha256` to the create-only change set that [project create](project.contract.md#protected-project-creation) reviews.
