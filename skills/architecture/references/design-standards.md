# Design standards

Use this reference when recommending design judgement rules, or deciding where a mechanical rule or a non-lintable design tie-breaker should live.
Start from the project's requirements, approved design and observed risks.
These rules are candidates, not defaults, and a check catches defined mistakes, not every unsound future design decision.

## Contents

- [Judgement rules](#judgement-rules)
- [One authoritative source per rule](#one-authoritative-source-per-rule)
- [Register the design document](#register-the-design-document)
- [Where judgement rules belong](#where-judgement-rules-belong)

## Judgement rules

DRY and KISS are standards for agents changing the project, recommended only where its evidence supports them and recorded with a reason, scope, source, enforcement and exception policy.
Their practical rules are in the architecture reference's principles table; this reference owns where they are recorded and how they are enforced.

| Rule | Enforcement | Evidence the reviewer is given |
|---|---|---|
| DRY | Human review flags duplicated knowledge in code and docs, using [one authoritative source per rule](#one-authoritative-source-per-rule) for placement and links | The duplicated rule, its authoritative owner and the coordinated change it risks, distinguishing incidental similarity |
| KISS | Human review flags needless complexity against approved requirements | The unnecessary abstraction, layer or option and a simpler alternative that preserves required behaviour |
| Keep dependencies purposeful | Human design review against the vision and the design | The requirement, the responsibility and the simpler alternative |
| Explicit state model | Proposed as a top-rung change that makes the invalid state unrepresentable, only with its cited trigger and never as a universal rule | The two cited branches that must stay in sync, the state they read from scattered booleans, phases or lifecycle checks, the invalid combination they allow, and the state model that would remove it |
| Canonical boundary forms | Propose one normalisation step at entry | Equivalent inputs that produce different results, plus the proposed form or the contract reason none exists |
| Static and runtime contract ownership | Assign each boundary one owner and record which guarantees it enforces before execution or at runtime | A guarantee that callers bypass or several layers duplicate, and the source of the input or runtime state |
| Proof-cost simplification | Review a simpler design or smaller shared state before adding check machinery | A brittle or costly check and the simpler change that preserves the approved guarantee |

An explicit state model is a proposable change on the top rung, where the type makes the mistake unrepresentable instead of a check detecting it.
Its trigger is two cited branches that must stay in sync, such as two places that test the same flags or phases to decide what a record may do next.
Without that trigger the scattered state stays an inspection signal and nothing is proposed.
Propose it for state that must stay consistent, such as a lifecycle, a flow or a record with several writers, and not as a prescription to rewrite every conditional.
Prefer boring code when the current shape is clear, local and unlikely to grow, and be sceptical of a model that adds indirection without removing branches, duplicated rules or invalid states.
Report the refactor it implies for the user to select, because no skill rewrites product code.
Where the state's steps guard money or data and depend on timing or a rare input, send the model to `/formal-verification create`, which the user runs: a model check is a Detect-rung check, so making the bad state impossible to represent stays preferred.

Do not disguise a human design judgement as a deterministic violation.
Give the reviewer the relevant authority, example and evidence instead.
Recommend a native duplication linter only when language research supports its syntax coverage and project configuration, and prove it first as the boundary checks reference describes.
Clone detection supplies review candidates, not proof that similar code represents the same knowledge, and neither duplication nor complexity scores establish DRY or KISS compliance.
Use a debt baseline, as the boundary checks reference describes, for accepted exceptions instead of silently weakening either rule.
Avoid arbitrary file, function or rule-count limits without a project-specific reason.
The one sanctioned limit is the 1000-code-line file maximum (with a per-file high-water-mark baseline ratchet for existing oversized files) in the boundary checks reference, kept because a file that large exceeds what a reader or agent can hold in mind, while 500 lines serves as `/garden`'s investigation signal for mixed responsibilities without judging design on size alone.

## One authoritative source per rule

Preserve an existing legacy `CODING_STANDARDS.md` if a repo already relies on it without forcing deletion.
Tool configurations own formatting values and executable constraints, so written docs link to those checks instead of copying settings.
When a proven check replaces a written rule in `DESIGN.md`, `PRINCIPLES.md`, or a legacy `CODING_STANDARDS.md`, delete the duplicated prose and replace it with a link to the enforcing check configuration.
Design documents explain the structural decision without maintaining a second copy of a standard.
If a selected edit moves a review rule, replace its old text with a link to the new authority.
Read the relevant existing decisions before proposing a conflicting rule.
Keep proposals as drafts until selected, and keep review before apply for documentation as well as code.

## Register the design document

`/maintenance` reads the project's contract, `.bstack/project.json`, to find which document owns module boundaries, and it routes drift in that document to `/architecture maintain`.
Register the design or architecture document on its document record with the ID `design`, because that exact ID is how the owner is found.
Only propose registration when the project already has a contract, independently for selection, following `schemas/project.schema.json`.
Consolidate it with any other selected changes to that file into one `replace-file` edit with its complete reviewed content.
A project without a contract gets no new one from this skill, because registering documents and checks belongs to `/maintenance`.

## Where judgement rules belong

Do not propose or create `CODING_STANDARDS.md` as a default file.
Put mechanical rules into linters, types, and tests so code enforces them directly.
Route non-lintable repo-wide design judgement tie-breakers to `PRINCIPLES.md` via `/principles` rather than inventing a separate standards file.
Keep `DESIGN.md` purely for structural boundaries and contracts, with hard-to-reverse architectural trade-offs in `docs/adr/`.
If a repo already has a `CODING_STANDARDS.md` or `CONTRIBUTING.md` that serves reviewers, preserve it without forcing deletion, and never record in it a rule that a native check already enforces.

Done when: Every mechanical rule targets a linter, type, or test, every non-lintable repo-wide judgement tie-breaker routes to `PRINCIPLES.md` via `/principles`, `DESIGN.md` stays structural, each rule has one authoritative home, and no unselected project write was made.
