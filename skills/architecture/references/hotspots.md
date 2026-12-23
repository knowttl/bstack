# Patch-hotspot retrospective

Use this reference when reviewing recent changes (such as the past week or a release window) to find areas that repeatedly received patches, diagnose whether they share a deeper architectural cause, and propose structural fixes that prevent the whole class of problems.

This path needs no existing `DESIGN.md` and no prior confirmed architectural review baseline.
It writes nothing to the target repo until the owner selects proposals and approves an `apply` diff (and product-code refactors remain separate changes the owner selects).

## Step 1: Measure the window

Run `node scripts/architecture.mjs measure --repo <target> --since <window> --json` (for example `--since 7d` for the past week, or `--range <base>..<head>` when the user names commits or tags).
Inspect three outputs together:

- `data.patchHotspots`: files touched by at least two patch commits (`fix`, `hotfix`, `bugfix`, `patch`, `revert` prefixes)
- `data.patchAreas`: parent directories touched by at least two distinct patch commits across their files
- `data.coChangePairs` and high-`changeCount` files: catches repeated patches whose commit subjects did not use a standard prefix

Open the actual commit messages and diffs (`git log --stat`, `git show`) for the window before judging any hotspot.
Drop formatting commits, release bumps, and intentional feature iteration so feature churn is not confused with bug churn, and treat test files updated alongside fixes as behaviour evidence rather than separate architectural owners.
When no area received repeated patches in the window, report what commits were inspected, say that no recurring patch hotspot appeared, and stop.

## Step 2: Separate isolated bugs from architectural causes

For each repeatedly patched file or area, read the diffs of its patches together and classify the root cause:

| Classification | Evidence in the patches | Action |
|---|---|---|
| Isolated bug | Unrelated local typos or one-off edge cases with no shared seam or invariant | Note briefly and do not invent an architecture redesign |
| Missing invariant or loose state | Patches keep adding null checks, boolean flags, phase guards, or order fixes in multiple places | Propose an explicit state model or canonical boundary type (`Eliminate`) |
| Leaked representation or inverted dependency | Patches keep chasing callers when one module's internal format or assumption changes | Propose narrowing the public contract and hiding the representation (`Eliminate`) |
| Split ownership or duplicated rule | Patches repeatedly touch the same pair of files or forget to update a second copy of one rule | Propose one authoritative owner or derived single source (`Eliminate`) |
| Shared mutable state or conflict magnet | Patches fix races, stale caches, registry drift, or merge breakage in one central file | Propose separating state, isolating feature folders, or auto-discovery (`Eliminate`) |
| Unvalidated boundary | Patches fix late crashes caused by bad config, external payloads, or unchecked inputs | Propose parse-once boundary or startup validation (`Eliminate` / `Detect`) |

Cite every supporting commit SHA and current `path:line` checked with `cite-check`.

## Step 3: Propose structural fixes on the constraint ladder

For each confirmed architectural cause, propose a structural change that eliminates the whole class of recurring patches rather than patching the latest symptom:

1. Start at `Eliminate` (reshape module ownership, dependency direction, data model, or types) before `Detect` (import-boundary rule, schema check, or contract test).
2. State why each higher rung cannot hold whenever a proposal sits below `Eliminate`.
3. Name what whole class of past patches the structure prevents, citing the commits from the window.
4. Show at least two structurally distinct options when a genuine trade-off exists, and recommend the simpler one that hides more complexity behind a smaller contract.
5. Keep product-code refactors clearly separated from design-doc or rule edits, so the owner can take, defer, or skip each proposal independently.

## Step 4: Present visually and capture decisions

Build the before-vs-after SVG architectural review in scratch so the owner can compare each proposal at a glance (big picture, fewer words) and choose which ones to take, defer, or skip.
After the owner makes their selections:

- Only selected design, ADR, or check-config edits proceed through `rule-proof` and reviewed `apply`.
- Selected product-code refactors are returned as scoped, independent next changes (or handed to `/plan` when multi-unit).
- If the owner's take/skip choices reveal recurring preferences or boundaries they do not want to repeat, suggest `/verification correct` as the closing next step to distil them into high-precision deterministic rules or standing directions.
