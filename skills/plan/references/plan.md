# Plan format

A plan is one document that tells a builder what to build in what order and what proves each piece done.
The plan record that `plan check` reads and the document the user reads state the same units, and the document is written from the checked record.

## Contents

- Story map
- Units
- Spike units
- Evidence
- Non-functional targets
- The document
- What the plan leaves out

## Story map

List every story in the design with its acceptance cases, meaning observable outcomes that show the story works for its user.
Mark a story core when the product cannot do its job without it, and put core stories first.
"Story map" is the name for this list; the verification kit's "feature map" is a different thing.
A story with no acceptance case goes back to the user as a question.

## Units

A unit is the smallest slice of work that ends in a state something can check.
Each story becomes one unit or several, and a slice that cannot be checked on its own merges into the one that can.
Each unit ends in a verifiable state, and the next unit starts only after the previous one is green.
Order units so the sequence proves itself: a scaffold before the feature on top of it, and a baseline capture before the change it measures.

Size each implementation unit for one reviewable pull request, targeting about 500 hand-written product lines added and a ceiling of about 800, excluding deletions, renames, tests, fixtures, docs, lockfiles and generated files, and fitting inside one fresh agent session without reading half the repo.
Exclude generated files, lockfiles, evidence and fixtures from the estimate.
Record the estimated hand-written product lines added for each unit in the document.
Split a unit expected to exceed the ceiling or span too many unrelated files into independently verifiable units, using a stacked sequence of pull requests when needed.
Splitting for pull request size must never introduce temporary bandaid patterns or half-migrated abstractions that later agents will copy.
Each pull request in the stack is its own unit with its own Done when and independent verification; no unit spans several pull requests.

Cut each behavioural unit around one behaviour, with its own independently verifiable Done when check before a later unit builds on it.
Put contract, schema and interface units first, without changing behaviour.
Limit each unit to one adapter, tool or area rather than changing them all at once.
Keep mechanical changes such as renames, moves and regeneration in their own units, separate from logic.
Keep security and permission rules in their own small units, with an exhaustive table test in each unit's evidence and Done when.

| Field | Contents |
|---|---|
| `id` | A stable ID such as `U1`, which the document's heading repeats |
| `title` | The work as a verb phrase |
| `core` | Whether the unit belongs to a core story |
| `userFacing` | Whether a user of the product sees or operates what the unit builds, and false for a spike or for work no user reaches |
| `dependsOn` | The IDs of units that must be done first, with no cycle |
| `design` | One or more citations of the design sections the unit implements, `path:line` bound to the SHA-256 of the exact bytes read |
| `boundary` | The module or boundary the unit touches, named from the project's design document, or from the design when the project has none yet |
| `estimatedLines` | Optional integer estimate of hand-written product lines added (at most 800) |
| `filesToTouch` | Optional repo-relative file paths discovered in Step 1 so a coding agent starts at the exact seam |
| `verifyCommand` | Optional exact runnable command that verifies the unit's evidence |
| `outOfScope` | Optional boundaries deferred to later units so a coding agent does not over-implement |
| `doneWhen` | Observable results, each checkable without reading the code |
| `evidence` | The checks or kit features that prove the unit, as below |

A core unit depends only on core units.
Cite the project's vision, glossary and design document where a unit depends on one of their rules, instead of restating the rule.

## Spike units

A question that an experiment can answer, such as whether an approach meets a limit or which of two designs performs better, is not asked of the user.
It becomes a spike unit, so the answer is measured instead of guessed.
Start its title with `Spike:` and set `userFacing` to false.
State the falsifiable hypothesis in each spike unit and check prior work or known bounds before scheduling it.
Prefer the smallest experiment that can rule out an approach family.
Its Done when states the measurement and the threshold that settles the question, such as `Search over 500 items answers in under 200 ms in the kit's search feature`, and its evidence names the check or kit feature that takes the measurement.
Every unit whose approach depends on the answer depends on the spike, and the document's Decisions section names the question the spike settles.
A question about what the user wants, or about a choice no measurement can settle, stays a question for the user.
The prototyping skill is how a user runs the experiment; the plan names the spike and never runs it.

## Evidence

Every unit names the evidence that proves it, because a unit nobody can check is a wish.
Evidence is a check, meaning a test, a lint or an import-boundary rule, or a verification kit feature, meaning one of the feature files that `kit prove` drives.
Prefer a check the project already proves with `rule-proof`, and a kit feature the kit already lists.
When the project has a verification kit, each user-facing unit names a kit feature, because a test can pass while the product fails for the person using it and only a real run shows otherwise.
The feature may be one the unit adds, and the unit's Done when then says the feature exists and passes.
Where no such check exists yet, the evidence names the check the unit adds, and the unit's Done when says it exists and fails on a seeded violation.
`plan check` verifies that a unit names evidence, that a user-facing unit names a kit feature when the project has a kit, and that the plan is acyclic and cited; it cannot verify that the evidence exists or would pass.

## Non-functional targets

A non-functional target is a measurable limit on how the product behaves, such as a response time, a size limit or an availability level.
Before planning work for a tight latency, throughput, consistency or memory target, check for conflicts with other requirements or known limits.
For example, check whether the fairness guarantee leaves enough room for the tail latency target or whether coordination alone exceeds the latency budget.
Record any conflict as an open question before scheduling work that depends on the target.
Carry each one as evidence on every unit it constrains, with the target written in the evidence entry's `nonFunctionalTarget` and the check that measures it in `ref`.
Add its threshold to the unit's Done when.
A target no unit constrains, or none can measure, is an open question for the user and appears in the document's open questions.

## The document

Write the plan to `docs/plan.md` unless the user names another path, and replace an existing plan only when the user asks.
Use these sections in this order, each heading stating the task or the finding:

1. A title and a purpose of under ten lines: what is built, for whom, and the units in order.
2. "How to read this": a unit is done only when its evidence exists and passes, the plan is a description of the work, not an instruction to start it, and the plan is temporary, so it ends with the line ``Remove this plan when `<path>` exists.`` naming one repo-relative file that exists once the last unit is done.
3. "Build order": the units in dependency order from `plan check`, each with the units it depends on.
4. One section per unit, headed `### <id> <title>`, with Depends on, Design, Boundary, estimated hand-written product lines added, Done when and Evidence in that order, where Design is the line `Design:` followed by each citation's `path:line` in backticks.
5. "Decisions": each answer from the builder check and each default taken, with its source.
6. "Open questions" and "Gaps": questions the user left open, and each missing input with the skill that would create it.

A finished plan left in the repo becomes a stale second source of truth, so the user deletes it once its condition holds, together with its `AGENTS.md` pointer line.
`/maintenance sweep` reads a plan registered with the ID `plan`, reports it as finished when the file named in its removal condition exists, and reports it as orphaned when a design file it cites is gone or its condition cannot be read.
Name `/maintenance create` as the next step for registering the plan, and start nothing.

## What the plan leaves out

The plan states what depends on what and what proves each unit done.
It names no development method, tool, agent or model, assigns no owner, carries no progress boxes and does not say who runs it or when.
It never tells a reader to start a unit, and the skill never runs one.
