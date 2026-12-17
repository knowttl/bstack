# Tool recipes

Use this reference to choose the tool for a property and to run its recipe.
The tool follows the kind of question, and the first release carries two worked recipes.

## Contents

- [Choose by the question](#choose-by-the-question)
- [Pin the tool](#pin-the-tool)
- [Recipe: TLA+ with Everystate](#recipe-tla-with-everystate)
- [Recipe: Kani](#recipe-kani)
- [Guidance only](#guidance-only)
- [Not formal verification](#not-formal-verification)

## Choose by the question

| Question | Suits | Recipe |
|---|---|---|
| Can these steps happen in a bad order, or can two callers interleave badly? | A model checker over a small model of the design | TLA+ with Everystate |
| Does a pending job eventually finish or an eligible caller eventually get service? | A temporal property under the scheduler guarantees the project can justify | TLA+ with Everystate |
| Do two runs agree on observable results under equal public inputs or a change to private inputs? | A paired model or bounded harness that compares two runs (self-composition) | TLA+ with Everystate or Kani for Rust |
| Does this function behave for every input up to a bound, with no overflow, panic or out-of-bounds access? | A bounded verifier that runs on the code | Kani, for Rust |
| Must this hold at every size, where a bound is not enough? | A proof assistant | Guidance only |
| Does this one function behave for every input, in a language where no code-level verifier runs? | Nothing in formal verification; a generated-input test of the real code | None: say so, do not hand-model the function in TLA+, and name `/verification` |

For concurrent and distributed designs, TLA+ is often the most useful place to start.
Prefer a tool the project's developers can install and run, and tell the user why you chose it.
A model is a design model: it checks the steps you wrote down, so it can only be as true as its mapping to the code.
A bounded verifier runs on the code itself, so a break in the code is caught directly.
For a two-run check, state what is shared between the runs, what may vary and which outputs or errors the caller can observe.
Use two-run automated tests in `/verification` when representative examples can cover the risk at lower cost.

## Pin the tool

The project pins the exact tool file and its sha256, and `formal check` compares the file with the pin on every run.
bstack never installs, fetches or commits a tool, so the project puts the file at the pinned path itself.

- Record the file's path, its sha256 and the version it reports in the suite plan.
- A release tag alone does not pin a version, because a release can be republished under the same tag; the hash is the pin.
- A missing file means every property is unproven, never passing, and a different hash is drift to review and repin.
- The proof records `everystate --version`, which is not proof of the bytes, so the pinned hash still identifies the tool.

## Recipe: TLA+ with Everystate

Use it when the question is about order or interleaving.
It needs only the pinned native Everystate binary, with no Java runtime.
The project puts that binary at the pinned path with its executable bit set, taken from the release archive or from the `everystate` npm package's `native/<platform>-<arch>/` folder, and bstack never downloads it.

1. Model the design in one TLA+ module whose name matches its file name, with the workers or actors as a constant set and one action per atomic code step.
   Write a comment above each action naming the code line it stands for, and keep the transition table in the suite plan the same.
2. Name a safety invariant such as `NoDoubleCharge == charges <= 1` with `INVARIANT` in the configuration.
   For eventual completion or progress, name the temporal formula with `PROPERTY` and record the decreasing measure or retry bound where the code provides one.
   Put any required weak or strong fairness (`WF` or `SF`) in the specification and record the scheduler guarantee that supports it in the plan.
3. Bound the model with the constants in the configuration, such as two workers, and list the bound in the plan.
4. Let the run end without a deadlock report when every actor is done, with an action that leaves the state unchanged once all are finished.
5. Run it from the repo root. Everystate writes no working files and no trace spec:

~~~sh
tools/everystate -config <suite>/model/<Spec>.cfg -workers 1 <suite>/model/<Spec>.tla
~~~

Read the exit code with the output.

| Exit | Meaning | What to do |
|---|---|---|
| 0, no error | The configured property holds within the model's bounds and assumptions | Report a bounded pass |
| 12 with `Invariant <Name> is violated` | A counterexample exists | In create, report the finding as [Step 5](../SKILL.md#step-5-run-on-the-current-code) describes, and in maintain, replay before triage as the maintain guide describes |
| 13 with `Temporal properties were violated.`, or `Action property <Name> is violated.` for `[][A]_v` | A trace violates the progress or action property | Replay the trace, including any repeating steps and scheduling assumptions |
| 11 | Deadlock | Add a stuttering action once every actor is done, or treat it as a finding if the code can really stall |
| 75, such as a branch that leaves a variable unassigned | A modeling error | Correct the model through the suite plan and never report it as a finding |
| 76 or 255 | An evaluation error in the model | Correct the model and never report it as a finding |
| 150 or 151 | A parse or configuration error | Correct the module or the `.cfg` and never report it as a finding |

For a safety invariant, pin the diagnostic `Invariant <Name> is violated`.
For a temporal property, record the diagnostic emitted by the pinned tool on a proved failure.
A nonzero exit without the selected diagnostic does not establish a violation.

An atomic call, such as a store's `compareAndSet`, is one action in the model, and that atomicity is an assumption trusted from the store's documentation.
Splitting a read from its later write into two actions is what lets the model find a double charge.

### Known limits of Everystate 0.4.2

The checker follows [its conformance notes](https://github.com/mattzcarey/everystate/blob/v0.4.2/CONFORMANCE.md), and a few limits matter for a suite.

- `formal scaffold` and `formal check` refuse a `.cfg` that declares SYMMETRY with a temporal property, because liveness checked under symmetry can pass falsely or report a false violation, in TLC as well.
  Check symmetric safety rules in a separate safety-only config.
- Labels and subexpression selectors are rejected with exit 150.
- State is held in memory only, so a model must fit in memory.
- In these confirmed cases 0.4.2 reports no error where TLC finds a violation or an error, so do not use these forms in a model:
  a LET name or operator parameter that stands for a primed expression, as in `LET a == x' IN ...`,
  a primed application of a function over an infinite set, as in `f'[0]` with `f == [i \in Nat |-> x]`,
  a parameter, bound or LET name that reuses a module-level name,
  and a duplicate single-value directive, such as `CHECK_DEADLOCK` given twice in the `.cfg`.
- A pass shows only that the checker found no error, so run a seeded break ([Step 6](../SKILL.md#step-6-prove-it-can-fail)) to show the model can fail.

See [TLA+ safety, liveness and fairness](https://lamport.azurewebsites.net/tla/safety-liveness.pdf) for the fairness operators.

## Recipe: Kani

Use it for a Rust function with a bounded input, where the question is about the code itself.
It has no executed evidence in this repo yet: the recipe is a procedure to follow and a result to report only after it has run, and a run that cannot start is reported unproven.
It needs the project's own Rust toolchain and the pinned Kani release, installed by the project.

1. Write a harness in the crate under `#[cfg(kani)]`, marked `#[kani::proof]`, that builds its inputs with `kani::any()`, narrows them with `kani::assume` and asserts the property after calling the code.
   Bound loops with `#[kani::unwind(<n>)]`.
2. A harness in the crate is an edit inside the product's source paths, so ask for its own explicit approval and show its exact diff before it is written.
3. Run it from the crate root with `cargo kani --harness <name>`, and read a failed assertion as a counterexample with concrete inputs.
4. List the unwind bound and the input bounds as the suite's bounds, and the code the harness calls as its source paths.
5. A suite for Kani keeps its harness description in its `model/` folder, because the harness itself lives in the crate; the coverage gate then asks for that description to be reviewed whenever the crate's source paths change.

## Guidance only

These tools are named so the user can choose them; the first release carries no recipe for them.

- Apalache: a symbolic model checker for TLA+ that suits larger state spaces than an explicit search.
- Quint: a typed specification language that checks like TLA+.
- Dafny: a verifier that proves a function against its contract for every input.
- Lean: a proof assistant for a property that must hold at every size.
- CBMC: a bounded model checker for C and C++.
- CrossHair: an SMT-backed checker that runs on Python code, for a user who wants a solver check of a function instead of a generated-input test.

Say that no recipe exists for the tool, and pin it in the plan the same way.

## Not formal verification

Property-based testing generates sample inputs and checks a property on each, so it can miss the one failing case.
It is a test, and it belongs to `/verification` and the project's test suite.
