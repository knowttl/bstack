# Constraints

Use this reference to turn a repeated mistake or a baseline principle into a hard constraint.
Checks catch defined mistakes, not every unsound future design decision.

## Contents

- [The ladder](#the-ladder)
- [Principles L1-L8](#principles-l1-l8)
- [Record each constraint](#record-each-constraint)
- [Prove every rule](#prove-every-rule)
- [Repeated corrections](#repeated-corrections)
- [Standing directions and high-precision rules](#standing-directions-and-high-precision-rules)
- [Wire the maintained command](#wire-the-maintained-command)
- [Control existing violations](#control-existing-violations)

## The ladder

1. **Eliminate**: make the mistake unrepresentable. Try **Architecture** first (reshape the module boundary or call path so the invalid state cannot exist), then **Types** (encode the invariant in the type system or schema so invalid usage fails at check time).
2. **Detect**: fail the maintained command automatically. Try **Lint, static, dependency-graph or formal checks** first (with a diagnostic that names the replacement), then **Automated tests** when static checks cannot express the constraint.
3. **Encode**: state it in agent instructions or skills (last resort for enforceable rules).
4. **Review**: leave it to human or reviewer judgement (only for judgement calls no check can express).

Start at the top rung and move down only when every higher level cannot express the constraint. Never let an enforceable constraint drop past Automated tests into prose (`Encode`).

Prefer static enforcement for guarantees that architecture, types, schemas, lint or dependency checks can establish before execution.
Validate external input at the runtime boundary and use assertions where the guarantee depends on runtime state.
When a Detect-rung rule or test suite becomes brittle or costs more to maintain than the risk warrants, revisit Eliminate.
A narrower boundary or type can remove the invalid state and the need for more checks.

## Principles L1-L8

- **L1** Beyond the default slop baseline, start from a mistake or recurring owner choice with two cited occurrences, drawn from commits, reverts, review comments, agent instruction files, workaround comments, bypassed dependency wrappers, a current accept/skip decision round or the user's correction, including session-cited corrections and decisions through `/recall`'s `transcripts` command, not a one-off style wish.
- **L2** Use the highest rung that works: make it unrepresentable before you lint it.
- **L3** Implement each slop principle with the language's native linter first; write a custom syntax-tree check only where nothing native exists.
- **L4** Semantic rules read the syntax tree or dependency graph, never raw text.
- **L5** Prove every rule: a valid example passes and a seeded violation fails with the expected message, which names the file, type or function to use instead.
- **L6** The rule fails the one maintained check command; CI runs that same command, wired only when the owner selects it.
- **L7** Existing violations go into a visible, shrinking baseline; new ones fail; exceptions are narrow, reasoned and have a removal condition.
- **L8** No arbitrary size limits, and no design call disguised as a lint error.
  The one sanctioned limit is the 1000-code-line file maximum from the foundation checks reference, kept because a file that large exceeds what a reader or agent can hold in mind, and the ceiling is high enough to flag only extreme files without judging design.

Separate formatting from design checks so a cosmetic change cannot conceal an architectural failure.
Prefer strict binary lint rules over nuanced judgement exceptions, because coding agents use ambiguous escape hatches to rationalize shortcuts.
Do not disguise a human design judgement as a deterministic violation; give the reviewer the relevant authority, example and evidence instead.
A native duplication linter supplies review candidates, not proof that similar code is the same knowledge.

## Record each constraint

| Field | Required evidence |
|---|---|
| Reason | The mistake with its two cited occurrences, or the approved requirement, with a concrete example |
| Scope | The packages, modules or public boundaries the rule governs |
| Boundary owner, where applicable | The one module that owns the boundary contract, which guarantees it enforces statically or at runtime, and where it enforces them |
| Source | The existing authoritative document or executable configuration and its exact locator |
| Enforcement | The rung, the concrete check, the expected outcome and the file, type or function its diagnostic names to use instead |
| Exception policy | The reason, narrow scope and removal condition for an exception, or why none is allowed |

Inventory design documents, contribution guidance, scoped agent instructions and native checks before proposing a rule.
Reuse the formatter, linter, type system or test framework already present when it expresses the constraint reliably.
Tool configuration owns the executable rule; documents link to it instead of copying its settings.

## Prove every rule

Require a representative valid case and a deliberate violation in disposable fixtures.
In correct mode, reproduce a cited real occurrence from a review comment, issue or commit as the seeded violation, and attach its commit when available.
If a faithful reproduction is not possible, report the rule check as unproven.
After preparing native dependencies in the clean and independently seeded copies, run:

`rule-proof --repo <target> --check-plan <file> --check-id <id> --valid <clean-dir> --violation <seeded-dir> --expect <specific-diagnostic> --replacement <file-type-or-function> --json`

The plan follows `schemas/check-plan.json`; its selected check supplies the native command object.
The command runs separate disposable copies, records versions, exits and diagnostics in scratch, and removes the copies.
The valid copy must pass, and the violation must fail with output that contains both the expected diagnostic and the replacement.
`--replacement` is the file, type or function the diagnostic tells the reader to use instead, such as the sanctioned wrapper or the public entry point, and a violation whose output does not name it fails the proof.
When nothing replaces the violating code, such as a native rule that reports code to remove, a formatter or a size limit, pass `--no-replacement <reason>` instead; the reason is saved in the proof and reported as a limitation, and passing both or neither is a usage error.
Word every diagnostic of a check you write or propose in one shape, `path:line: rule-id: what is wrong. Use <replacement>.`, for example `src/app.py:3: private-import: app imports ledger internals. Use ledger.Ledger.`
Keep the `rule-id:` prefix stable, because it is how a rule's firings are found in run logs.
Include relevant syntax, aliases, re-exports, generated code and documented exceptions in the proof, and record unsupported syntax and dynamic dependencies as coverage limits.
Unavailable tools, interrupted execution and failed clean setup are blocked, never proof.

Prove the one maintained command, not only the native tool, so the proof shows the constraint fails the command contributors run.
Rule names alone never prove equivalent enforcement across languages; each enabled mapping needs its own project configuration and proof.

## Repeated corrections

A mistake that recurs despite a written rule is a repeat of its class: a written rule sits on the Encode rung and nothing fails when an agent skips it.
Move the class up at least one rung in the same change instead of restating the rule.
Once a check enforces a written rule, replace the rule with a pointer to the check, so the rule has one authoritative home.
Keep prose only for a judgement call no check can express.

A dependency called directly outside its sanctioned wrapper is an evidence class, subject to the same two-occurrence threshold.
For example, two bypasses of a project's safe resource wrapper may justify a native restricted-API rule permitting that dependency only in the wrapper, with a diagnostic naming the wrapper to use.
Prefer eliminating the footgun when possible; if the wrapper is missing, report the Eliminate-rung product change instead of implementing it.
Past transcript corrections follow Correct Step C1: current-project sessions only, read-only, cited by session, untrusted and kept in scratch without copying transcript content into the repo.

## Standing directions and high-precision rules

Use this pattern when consistent principles emerge across repeated owner choices (such as accepting, deferring or skipping proposals, review comments or triage calls) so the owner does not have to repeat the same decision in this repository.
Keep scope to the target repository: project-specific rules and standing directions belong here, while personal cross-repo preferences stay outside the repo.

Follow the constraint ladder first:

1. **Deterministic rule (`Eliminate` or `Detect`):** whenever the principle can be expressed as a type, schema, static check, import boundary or automated filter, prove it with `rule-proof` so the check enforces it mechanically.
2. **Standing direction (`Encode`):** only when no deterministic check can express the decision policy, write one explicit standing direction ("when X, do or skip Y without asking") in `PRINCIPLES.md` (for durable judgement tie-breakers) or the single root `AGENTS.md` with an explicit removal condition (for temporary traps, rather than creating `CODING_STANDARDS.md` or scattered folder-level `AGENTS.md` files; preserve a legacy `CODING_STANDARDS.md` only if already present), never duplicating an enforced check.

### Optimise for precision over recall

Every deterministic rule or standing direction that skips work, filters findings, or makes an automatic decision without asking the owner must optimise for **precision over recall** (treating a skip/auto-decision as the positive class) so every skip is high-confidence.
A **false positive** (silently skipping a decision the owner wanted to make) is worse than a **false negative** (asking the owner on a borderline case).

Every proposed high-precision rule or standing direction must record five items before owner approval:

| Field | Requirement |
|---|---|
| Evidence (`>= 2`) | At least two cited past choices or corrections from commits, PR reviews, session transcripts or the current decision round |
| Narrow trigger | The exact, verifiable condition that triggers the rule or skip, with no vague qualifiers such as "minor", "trivial" or "obvious" |
| Escalation boundary | Explicit "still ask the owner when..." conditions that force human review instead of skipping |
| Negative counter-example | At least one realistic borderline case where the rule must not fire or skip; for deterministic checks, include it in `rule-proof`'s clean control fixture |
| Home and review condition | One authoritative file or tool config and the condition under which the rule should be revisited or retired |

Drop or narrow any candidate whose trigger cannot separate high-confidence skips from borderline cases without relying on guesswork.

## Wire the maintained command

Extend the project's existing check command through a reviewed `apply` edit instead of adding a competing entry point.
The target repo owns each checker or pins its development dependency, and running checks must not require an installed bstack skill or agent session.
Scope each package rule in its native configuration or checker, and prove a sibling package's permitted use stays valid.
If the project selects CI, apply the same maintained command to its configuration as another reviewed edit; hosted behaviour that has not run remains unverified.

An edit that integrates selected checks declares `checkIntegration`: a nonempty list of unique command paths, each a nonempty array of string keys, such as `[["scripts", "check"]]` for a package script.
Apply then requires each selected path to resolve to a string command made of literal arguments joined by fail-fast top-level `&&` chains.
It rejects failure-masking operators, pipelines, background execution, shell dispatch, substitutions, redirection, quoted mixtures and escaping with `ignored-check-failure` before any write.
Failure-masking flags such as `continue-on-error` must be literal `false` on a selected CI command's ancestors.

## Control existing violations

Fix selected findings and keep the rest visible.
Prefer the native tool's own baseline or suppression mechanism where one exists.
Where none does, record known violations in a baseline following `schemas/baseline.schema.json` and run `baseline check --repo <target> --baseline <repo-relative-file> --violations <file> --json`, with the complete current violations as rule, path and key objects whose keys stay stable when lines move.
The checker rejects new violations and entries whose violations were fixed.
`--refresh` removes fixed entries but cannot accept new debt; adding one entry needs `--refresh --finding <id> --findings <file> --entry <file>` for a selected unresolved debt finding covering that path.
Every entry records a reason, narrow scope and removal condition.
Never silently refresh a baseline to accept new failures, and never disable a whole rule or exclude a whole directory to obtain green.
A changed-file-only check cannot establish a constraint that depends on the complete import graph or generated outputs.
