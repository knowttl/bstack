## Design check

`design check --repo <path>|--workspace <path> --design <target-relative-file> [--principles <file>] [--require-approved] [--json]` checks one design document against the invariants `/plan` reads and against privacy hygiene, without target writes.
The [design skill decisions](../../../docs/design.md#what-design-check-enforces-c2-c9) own these rules.
The design path is target-relative and follows the [target-relative paths](../lib/paths.contract.md#target-relative-paths) rules, so an absolute or traversing path is a usage error, exit 3, and a missing file is blocked with `design-unavailable`, exit 2.
Missing `--design` is a usage error with `missing-design`, exit 3.

The header above the first H2 section needs a `Status:` line and a `Target:` line, failing with `missing-status` or `missing-target`.
The required sections are Summary with an Open decisions subsection, Story map, Non-functional requirements, How it works with Parts and When it fails subsections, Build stages, Left to the builder and Out of scope.
A missing one fails with `missing-section`.
Section order is not checked, and optional narrative sections may be absent.
A `<placeholder>` token outside fenced or inline code fails with `placeholder`.

Stories are lines that start `**US-N.`, a following `Release: Core.` line marks a Core story, `User-facing: yes.` or `no.` marks visibility, and acceptance cases are list items that start `**AC-N.M.**`.
An empty Story map fails with `no-stories`, a Story map with no Core stories fails with `no-core-stories`, and a Core story with no `User-facing:` line fails with `story-no-user-facing`.
Non-functional requirements are table rows whose first cell is `NFR-N`.
A repeated `US-N`, `AC-N.M` or `NFR-N` fails with `duplicate-id`.
A Core story with no acceptance case fails with `story-no-acceptance`, a Core acceptance case with no `Check:` fails with `acceptance-no-check`, and a `Check:` value other than `assert`, `ask`, `judge` or `manual` fails with `invalid-check`.
An empty `How it works > Parts` table, `How it works > When it fails` table, `Left to the builder` section or `Out of scope` section fails with `empty-section`.
An NFR row whose Target, check or Constrains column is empty, `-`, `none` or `tbd` fails with `nfr-incomplete`, as does a section with no NFR rows that does not say `None`.
In the Build stages table, the row whose Stage cell starts with 1 needs a Live check that is not empty, `-`, `none` or `tbd`, whatever the stage is called, or fails with `stage-one-no-live-check`.
Each Core acceptance case must appear in the acceptance column of exactly one stage, failing with `acceptance-unstaged` or `acceptance-multi-staged`.
Any line, including code, with a home path fails with `home-path`, a `.ts.net` host with `internal-host` and a concrete RFC1918 host IP with `private-ip`, while CIDR ranges such as `10.0.0.0/8` pass.
A `Status: Approved` design with numbered or bulleted items under Open decisions always fails with `open-decisions`.
`--require-approved` also fails a status other than `Approved` with `not-approved` and any numbered or bulleted item under Open decisions with `open-decisions`.
Each rule failure exits 1 and names the design line where one applies.

Principles resolve from `--principles`, then the `BSTACK_DESIGN_PRINCIPLES` environment variable, both read from the caller's working directory, then the target's `PRINCIPLES.md`, then legacy `CODING_STANDARDS.md`, then its `AGENTS.md`, then the built-in defaults.
A configured path with a `..` component is a usage error with `unsafe-path`, and a missing configured file is blocked with `principles-unavailable`.
No design configuration file or schema is read.
Successful JSON output records `design`, `approved`, the `stories`, `acceptanceCases`, `nonFunctional` and `stages` counts, and `principles` with its `source` of `option`, `environment`, `target` or `built-in` and a target-relative `path` when the file is inside the target.
The command checks structure only; it does not judge whether a story, check or stage is sound.
