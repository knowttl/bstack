# Foundation proposal

Use this reference to propose the smallest sound foundation for a new project.
Start from the approved vision, the confirmed technical context, the glossary and the design when the user ran them.
Stack and scaffold choices below are candidates tied to requirements, never defaults.
The no-comments rule is part of the proposed foundation.

## Contents

- [Draft the quickstart](#draft-the-quickstart)
- [Choose the stack](#choose-the-stack)
- [Choose the scaffold](#choose-the-scaffold)
- [Choose the first journey](#choose-the-first-journey)
- [Choose the native checks](#choose-the-native-checks)
- [Add the one-command tool setup](#add-the-one-command-tool-setup)
- [Record each proposal](#record-each-proposal)

## Draft the quickstart

Before proposing the stack, draft the README quickstart for the first user journey in scratch.
Write it as the user would follow it: what they install or open, the commands or steps they take in order, and the outcome they see.
Take the journey and its outcome from the approved vision or the confirmed context, in the glossary's words.
A step you cannot write plainly is an unresolved choice, so name it and keep the stack that depends on it blocked.
The stack must make this quickstart true, and a stack that needs steps the quickstart cannot state plainly is the weaker candidate.
Once the stack is chosen, rewrite the quickstart's commands to match the setup and check commands the plan declares.

## Choose the stack

Tie the language, framework and storage to a requirement from the vision or the technical interview, and name the meaningful alternative with its trade-off.
Keep the target's language independent of this skill's Node helpers: the helpers run the plan, and the project uses whatever stack the owner selects.
Prefer the platform's standard library and one well-supported tool over a framework stack that no requirement needs.
Before proposing a custom mechanism, check prior work, standard libraries, established protocols and their known failure modes.
When the vision or interview sets tight performance, latency, offline or resource limits, identify the minimum state, synchronisation, I/O, memory traffic or dispatch the workload requires and use that floor to assess the stack.
An unresolved choice such as offline access blocks the dependent stack recommendation, so name the blocked choice instead of guessing.
Research order for a missing capability: the stack's own configuration conventions first, then its official documentation, then established community guides.
Without web access, mark language and outside recommendations "not researched" with the reason, and rely on the confirmed context and general principles alone.

## Choose the scaffold

Include only files that the first journey, the declared checks or the approved documents need.
The scaffold carries these, each with its complete reviewed UTF-8 payload:

- The approved `VISION.md` bytes, at the root path `VISION.md` that the creation plan requires.
- The confirmed glossary and the design, when the user ran `/glossary` and `/architecture`, at their real paths.
- A `README.md` that states what the project is, the setup commands and the check commands exactly as the plan declares them.
- The source, manifest and native configuration that the journey and the selected checks need.

Do not add speculative frameworks, service layers, integrations, hosted pipelines or empty document templates.
CI is an explicitly selected integration, and hosted behaviour that has not run remains unverified.
Cover data flow, errors, configuration and external interfaces only where the first journey touches them.
Propose the checks reference's layout convention for the source: one folder per feature, with any registry generated from the tree.
Startup validation is a candidate where the first journey reads configuration or a registry: the project validates both when it starts, and the failure names the owner of the bad entry.
State it in the proposal as guidance the project implements in its own code.
Terms in code and documents use the glossary's words.

## Choose the first journey

The first journey is the smallest end-to-end path that shows the project does its job for a user.
State it as steps a user takes and the outcome they see, then name the native command that performs it and fails when the outcome is wrong.
Take the expected outcome from the approved vision or the confirmed context, never from what the scaffold happens to print.
A journey that only prints a fixed string, or passes whatever the code does, does not count.
Make the journey work end to end where practical, and keep out features the journey does not need.
When a browser or device interaction cannot be observed here, report that part as blocked instead of claiming it passed.

## Choose the native checks

Include setup, formatting, linting, type checking where the stack has it, and tests, using the stack's own tools and one maintained command that runs them together.
Include the no-comments rule and its proof.
Propose the layout convention's check and its proof beside the no-comments and file-length rules.
Use a formatter, linter or type system only when it expresses a required constraint reliably, and separate formatting from design checks.
Per-language rule mappings are proven in the created project with `rule-proof`, never asserted from a table.
Testing rules and the verification kit belong to `/verification create`: list it as a next step and do not draft testing guidance here.
Prefer native checks and one source of truth over duplicated prose or a second verification engine.
Distinguish automated rules from judgement rules, and leave design judgement rules to `/architecture`.

### Tool examples chosen by measured equivalence

Prefer the fastest maintained tool that enforces the required constraints equivalently.
These examples are not bundled policy: use candidates only where they fit the selected stack, and keep beta tools as candidates rather than defaults.

| Stack | Candidates |
|---|---|
| Node / TypeScript | TypeScript 7 (`tsgo`) for type checking and Oxlint for linting; retain TypeScript 6 where the compiler API is required |
| Python | Ruff for formatting and linting; evaluate ty as a type-checking candidate while it is in beta |
| Go | Native checks and golangci-lint with its cache |
| Rust | Native checks and cargo nextest for test execution |

For example, configure ESLint `max-lines` with `max: 1000`, `skipBlankLines: true` and `skipComments: true`; assess pylint's `too-many-lines` (C0302) for equivalent counting before selecting it for Python.

Prove the representative valid cases still pass and the same seeded violations fail with the expected diagnostics, using `rule-proof`.
Record tool versions and measured time saved before proposing a replacement; speed alone does not establish equivalence.
Keep the maintained check command a sequential fail-fast `&&` chain, and use each tool's own worker controls for parallelism rather than backgrounding checks.
Use the checks reference's optional pre-push hook procedure for eligibility, setup and proof.

## Add the one-command tool setup

Include this set unless the owner declines it.
Keep every setup, journey and check command in the creation plan native, because creation never installs tools.
The mise reference says what each file is for.

1. Write the proposed scaffold, including its library locks, into a scratch folder.
   Declare the exact tool versions in the native files other tools read, such as `.node-version`.
2. Write a plan in scratch following `schemas/mise-plan.json` that names every tool the project uses and the native command behind each task.
   Use the declared full validation command, byte for byte, for `validate`.
   Supply a version only when the manifests give no exact one and the owner chose it.
   In `setup`, name extra prerequisite commands, each folder with a library lock, and one quick check that finishes in about a minute.
3. Run `node scripts/foundation.mjs mise scaffold --workspace <scratch-scaffold> --plan <file> --json`.
   Write `data.content` to `mise.toml`, write each entry of `data.setup.files`, and adapt `data.setup.readme` into the README.
4. Produce the bootstrap and the lock in that folder with mise 2026.11.6 or newer and temporary mise folders:

   ```sh
   export MISE_SAFE=1 MISE_DATA_DIR="$tmp/data" MISE_CACHE_DIR="$tmp/cache" MISE_STATE_DIR="$tmp/state" MISE_CONFIG_DIR="$tmp/config"
   mise generate install-script --version 2026.11.6 --write bin/mise
   mise lock
   ```

   Never write either file by hand, and never run `mise trust`, `mise use` or `mise install` here.
   When the machine has no such mise, ask the owner how to supply one instead of installing it.
5. Add every file to the create-only change set, set `toolSetup` in the creation plan to the same object as `setup`, refresh the digests and repeat the dry run.
6. After creation, commit the project and prove the setup once, with approval for the downloads: clone it into a temporary folder and run `<project>/scripts/setup.sh` there with an empty temporary home.
   Without that run, report the setup as unverified.

`project create` refuses a set that is incomplete, differs from the rendered scripts or fails the declared check.
A declined plan may still add a plain `mise.toml` when the owner asks for one, through the same `mise scaffold` step without `setup`.

## Record each proposal

| Field | Required evidence |
|---|---|
| Reason | The vision requirement or confirmed decision that the choice serves |
| Alternative | The meaningful alternative and why it was not chosen |
| Scope | The files and commands the choice adds |
| Verification | The command that proves it in the scratch scaffold and the outcome it must show |
| Open decision | Any unresolved choice that blocks it, named instead of guessed |
