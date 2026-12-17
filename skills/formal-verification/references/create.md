# Create a formal verification suite

Use this reference to choose a target, write the suite plan, prove the suite and propose its upkeep.
The suite is written for the next agent, which reads it cold, mid-change, without having seen your work.
A reader must be able to trust the result and act on it without learning the verification language.

## Contents

- [Choose the target](#choose-the-target)
- [Interview the repo](#interview-the-repo)
- [State the property](#state-the-property)
- [Write the suite plan](#write-the-suite-plan)
- [Refine the model from counterexamples (CEGAR)](#refine-the-model-from-counterexamples-cegar)
- [What scaffold generates](#what-scaffold-generates)
- [Prove it can fail](#prove-it-can-fail)
- [Propose the wiring](#propose-the-wiring)

## Choose the target

A good target is a promise the code makes, where a break harms users and tests rarely reach the case that breaks it.
Choose the strongest such target in the repo, not the one that is easiest to verify.

| Signal | Why it suits a formal check |
|---|---|
| Money or data changes hands, and a repeat or a lost step is costly | The harm is concrete and a counterexample is easy to explain |
| Retries, queues, locks, background jobs or two writers of one record | The bad outcome needs one unlucky order of steps that tests rarely produce |
| A multi-step flow with states, such as sign-up, checkout or a job lifecycle | The states and the allowed moves can be listed and checked in every order |
| A parser, a decoder or unsafe code on untrusted input | The bad outcome needs a rare input, and a bound on input size is enough |

Skip ordinary screens, forms and CRUD code, and skip a spot where a unit test already pins the whole behaviour.
Prefer a spot whose steps are few: a model of two to four actions that the code visibly makes is worth more than a large model nobody can map to the code.

When the same state is held in scattered booleans or phases, the stronger fix is often a state machine that makes the bad state impossible to represent.
Report that for `/architecture` as evidence, and still verify the property that stands today.

## Interview the repo

Answer each question from the codebase and ask the user only what the repo cannot show.

| Question | Where to look |
|---|---|
| Which promise matters most, and what is the harm of breaking it? | The design section the property guards, the README, support issues, past incidents and fix commits |
| Which steps make up the behaviour, and which of them is one indivisible call? | The functions on the path, the store, queue or gateway calls and their documentation |
| What is shared between concurrent callers? | Database rows, caches, files, in-memory maps, external services |
| Which tool can the project run? | Existing tool versions, a Rust toolchain or a pinned model checker binary in the manifests, the maintained check command |
| What is the cost of a rerun? | Whether a check of about a minute or less is realistic for this model |

Cite each answer with file and line.
A claim that cites nothing is not evidence: drop it or say what could not be read.

## State the property

State the property in one plain sentence and the harm in one plain sentence, in this repo's nouns.
Write one property per create run.
Every property must make a checkable claim about traces or runs, never a vague claim such as "it works".

- **Safety invariant.** A bad outcome never occurs on any trace.
  For example, an order is charged at most once under any worker interleaving.
- **Termination or progress.** A retry loop or reconciler eventually finishes, or a queue or lock eventually serves an eligible caller.
  State what decreases, what retry bound the code enforces or what fairness the scheduler guarantees.
  For a server or daemon that may run indefinitely, state which work may remain pending and which work must still progress.
- **Relational property (hyperproperty).** Compare two runs with a stated relationship between their inputs.
  Check determinism for equal inputs, idempotence for one application versus two, or equivalence between implementations.
  For tenant isolation, vary only another tenant's state or a secret and check that the outputs and errors visible to the observer stay equal.

## Write the suite plan

The plan follows `schemas/formal-plan.json` and is the single source for every generated file.
Every command is an argument array run without a shell, so quote nothing and expand nothing.

| Field | What it holds |
|---|---|
| `target` | The name of the spot, which becomes the `formal-<target>` folder |
| `tool` | The tool name, the repo-relative path of the pinned file, its sha256 and its version output; `formal check` compares the file with this pin |
| `evidenceDirectory` | A directory outside the suite for the tool's working files and results, ignored by version control |
| `properties[].design` | The design section the property guards, as a `path:line` location with the SHA-256 of the exact bytes read |
| `properties[].sourcePaths` | The repo paths whose change can invalidate the model, as paths or `**` globs; the coverage gate reads them, so keep them narrow and true |
| `properties[].syncCommit` | The full 40-character hash of the commit the property was confirmed at; write `git rev-parse HEAD` once the source paths have no uncommitted change, and `formal check` reports a change to the source paths since it |
| `properties[].bounds` and `assumptions` | The size the check covers, such as two workers and one order, and each fact trusted without proof, such as an atomic store call |
| `properties[].check` | The command that runs the model check from the repo root, and the diagnostic text that proves a violation |
| `properties[].modelFiles` | The model and its configuration, each written under the suite's `model/` folder |
| `properties[].steps` | The transition table: one row per model action, naming the one atomic code step it stands for as `path:line` and why that step is atomic |

Each model action stands for one code step the code cannot be interrupted in.
If two code lines are separated by an interruption point, such as a read and a later write, they are two actions.
The model's own comments name the code line each action stands for, and the table repeats them in a form `formal check` can render and compare.
Model only the steps the property depends on, and use names from this repo.

Collapse states that have the same observable behaviour for the property, and record any abstraction or symmetry assumption.
Explain in the model comments how concrete code state maps to model state (the refinement mapping), alongside the action-to-line transition table.
Identify concrete steps that leave the model state unchanged (stuttering).
Use the weakest assumptions that support the guarantee and cite what makes each assumption true.
For a violation, show the smallest counterexample you can reproduce and identify the weakest supported precondition or design change that restores the guarantee.
If the model keeps growing to account for the code, report to `/architecture` how a simpler design, such as one writer or an explicit state machine, could lower proof cost.

Direct the tool's working files to the evidence directory, never into the suite, and write the check command so a violation prints its counterexample without leaving files beside the model.

## Refine the model from counterexamples (CEGAR)

Counterexample-guided abstraction refinement (CEGAR) starts with the smallest abstraction that can express the property.
Replay a reported counterexample against the real code one step at a time.
If the code can reproduce the violation, report the concrete bug.
If a step is impossible, cite why the counterexample is spurious.
Add only the missing constraint that rules out that step to the scratch plan.
Run `formal scaffold --update`, use reviewed `apply` to update the rendered files, then rerun the check.
Never edit the rendered files in place.
Repeat until the check passes, the replay exposes a real violation or the available evidence cannot resolve the trace.

## What scaffold generates

`formal scaffold` renders `.agents/skills/formal-<target>/` from the plan and shows the exact diff.

| File | Content |
|---|---|
| `SKILL.md` | The properties, the pinned tool and how to confirm it, the run commands, how to read the result, how to keep the model true and the honest limits |
| `suite.json` | The plan, so the next maintain pass starts from it |
| `properties/<id>.md` | The property, harm, source paths, sync commit, design citation, model files, check, bounds, assumptions and the rendered transition table |
| `model/` | The model files |
| `map-coverage.mjs` under `scripts/` | The coverage gate, which needs no bstack |

It also adds a `.claude/skills/formal-<target>/SKILL.md` pointer and one `AGENTS.md` pointer line.
Never edit a rendered file by hand: the next `formal check` reports it as drift, and the transition table is checked apart from the rest of the file.

## Prove it can fail

A check that has never been seen failing proves nothing.
Prove it twice, in scratch, and keep every product file as it was.

1. Mechanical proof with the unchanged `rule-proof` command.
   Write a check plan in scratch following `schemas/check-plan.json` with one check of role `protection` that runs the property's check command, with the tool's own version arguments and a timeout that fits the model.
   Prepare a clean copy of the repo and a broken copy. When Git history or issues record a real past bug in the target spot, reproduce that real past bug in the broken copy (citing its commit and proving the model fails pre-fix and passes post-fix); when no past bug exists, break both the code and model the way a real mistake would (such as splitting a read and a write apart) and record that the proof used a synthetic break. Put the pinned tool at its path in each copy.
   Run `rule-proof --repo <target> --check-plan <file> --check-id <id> --valid <clean copy> --violation <broken copy> --expect '<violation diagnostic>' --no-replacement '<reason>'`.
   A model checker's violation names the property and nothing to use instead, so give that as the reason; the proof records it as a limitation.
   The clean copy must exit 0 and the broken copy must exit nonzero with the diagnostic.
   The proof records the version of the executable it ran, so it names the runtime and nothing identifies the model checker; the pinned hash in the suite is what identifies the tool.
   A nonzero exit without the diagnostic is a modeling error, not a violation, and the proof fails on it.
2. Walkthrough on the real code, in a disposable copy of the repo.
   Follow the generated suite as the next agent would.
   Break the real code at a declared source path in a way that violates the property.
   Run the suite's coverage gate and confirm it flags the changed source path, because a model checker alone cannot see a code change.
   Update the model and its table to match the break, run the check and confirm it fails with the diagnostic.
   Restore the code and the model, run the check again and confirm the result is the one the current code gave before.
   If the gate misses the break, the model check passes on the broken code or a step does not run, fix the suite, not the scratch break.

A suite whose proof or walkthrough could not run is a draft.
Report each such step as unproven with its blocker, such as a missing runtime or tool.

## Propose the wiring

Upkeep is automatic on every change and setup is manual, as the verification kit already splits them.

- Put the property check inside the project's one maintained check command, so a violation fails the command everyone runs.
- A check slower than about a minute runs there only when the change touches its declared source paths, and the coverage gate always runs.
- Ignore the pinned tool file and the evidence directory in version control, and never commit the tool.
- Propose any delivery pipeline change as a separate selected edit, and add no hosted CI workflow unless the user asks.
- The `AGENTS.md` pointer is part of the scaffolded change set and is selected with it.

A commit that changes a property's source paths without changing its model passes the gate only with a line `No-proof-impact: <id>: <reason>` in its message, for example a rename the model does not depend on.
The gate reads the property files' `Source paths:` and `Model files:` lines, so keep them accurate.
The gate and the maintained check command judge each change; a change that already reached the base branch is seen only by `formal check`, through the sync commit, and it routes to `maintain`.

`/repo-audit` lists this skill only where cited risk evidence names a spot, and `/maintenance sweep` checks every `formal-*` suite next to the verification kit and routes a drifted one to `/formal-verification maintain`.
