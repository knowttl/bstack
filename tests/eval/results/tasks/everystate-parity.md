# Everystate and TLC parity record

This record holds the comparison that the [Everystate amendment](../../../../docs/design.md#everystate-amendment-2026-12-17) required before bstack moved its formal verification off TLC and Java.

**Result:** Everystate 0.4.2 gives the expected verdict and TLC's exit code on every existing bstack model and deliberate failure, with no skip and no changed property.
It has gaps outside those models, listed [below](#gaps), and two of them are missed violations.

## Setup

| Item | Value |
|---|---|
| Date and host | 2026-12-17, Freedom, Linux 7.0.0-48 x64, 12 cores |
| Baseline | bstack `b552b63a` (PR #214) |
| TLC | 2026.12.16.022133 (rev: 7c00e6c), jar sha256 `b6cd3c359d6b9f5ee8af6699fb8e0e87606cbbff644954fbe79fd8f4b68da6f7`, Temurin 21.0.13.1 |
| Everystate | 0.4.2, linux-x64 release binary sha256 `3c3e7d297ca27b48bd37f93c8709acd2e7add20fbbccc5515e9d10e911a0c35d`, identical to the binary in the `everystate@0.4.2` npm package |

Both checkers got the same files and arguments: `-noGenerateSpecTE -config <cfg> -workers 1 -metadir <scratch> <spec>`.
Times are the median wall time of five runs and memory is the largest peak resident size, both from outside the process with `/usr/bin/time`.

## Existing models and deliberate failures

| Case | Expected | TLC | Everystate | Distinct states, both | Time, TLC / Everystate | Peak memory, TLC / Everystate |
|---|---|---|---|---|---|---|
| `formal-charge-once` | Holds, exit 0 | 0 | 0 | 12 | 284 ms / 1.7 ms | 105.6 MB / 8.6 MB |
| `formal-charge-once-violation` | `Invariant NoDoubleCharge is violated`, exit 12 | 12 | 12 | 27, with the same 7-state trace | 286 ms / 1.6 ms | 108.8 MB / 8.6 MB |
| `Claim` leaves `charges` unassigned | Modeling error, exit 75, no violation diagnostic | 75 | 75 | 1 | 264 ms / 2.0 ms | 104.0 MB / 8.6 MB |
| Chart of the clean model | Holds, exit 0 | 0 | 0 | Same chart and report | 0.86 s / 0.17 s | 112 MB / 100 MB, mostly Node |
| Chart of the violation | Breaks, exit 1, six-step path | 1 | 1 | Same chart and report | 1.19 s / 0.16 s | 113 MB / 101 MB, mostly Node |

The charts and reports are identical once action arguments are removed: TLC prints `Read(w1)` and Everystate prints `Read`.
Before the move, the baseline test file passed 45 of 45 with the TLC jar.

## Larger bounds

The same models with more workers, to compare the search itself.

| Case | Exit, both | Generated / distinct states, both | Time, TLC / Everystate | Peak memory, TLC / Everystate |
|---|---|---|---|---|
| Clean model, 10 workers | 0 | 61,442 / 11,264 | 409 ms / 39 ms | 157 MB / 13 MB |
| Violation model, 8 workers, invariant removed to force the full search | 0 | 9,385,417 / 1,616,824 | 7.7 s / 5.7 s | 908 MB / 556 MB |

## Other semantics

Small models written for this comparison gave the same verdict and exit code in both: deadlock (11), a false assumption (10), a parse error and an undefined operator (150), a missing invariant (151), a type error in an invariant (76), an action property (13), `CONSTRAINT`, `VIEW`, weak fairness that makes a property hold, and four liveness violations (13).
Symmetry with an invariant also matched, on a model that holds and on the double charge.

A further 400 random two-process models each checked one temporal property (leads-to, `[]<>`, `<>` or `<>[]`) under weak or strong fairness.
Without symmetry the two checkers agreed on all 400.
With `SYMMETRY` added:

| Outcome | Models |
|---|---|
| Both right | 393 |
| Both report a false violation | 3 |
| Both pass falsely | 2 |
| TLC passes falsely, Everystate is right | 2 |

TLC warns that symmetry is dangerous for liveness and Everystate prints nothing, so `formal scaffold`, `formal check` and `formal chart` now refuse the combination.

## Gaps

None of these occurs in a bstack model.

| Gap in Everystate 0.4.2 | TLC | Everystate | Handling |
|---|---|---|---|
| A `LET` name for a primed value: `LET a == x'  b == IF {a} \subseteq {0, 1} THEN 0 ELSE 1 IN x' \in 0..2 /\ y' = b` with invariant `y = 0` ([#246](https://github.com/mattzcarey/everystate/pull/246)) | Violation, 12 | **No error, 0** | Guide says to avoid it |
| A primed function over an infinite set: `f == [i \in Nat \|-> x]` with `[][f'[0] = f[0]]_x` ([#261](https://github.com/mattzcarey/everystate/pull/261)) | Violation, 13 | **No error, 0** | Guide says to avoid it |
| A parameter that reuses a module-level name ([#236](https://github.com/mattzcarey/everystate/issues/236)) | Parse error, 150 | **No error, 0** | Guide says to avoid it |
| `CHECK_DEADLOCK` given twice in a `.cfg` | Configuration error, 151 | The last one wins | Guide says to avoid it |
| Labels and subexpression selectors | Supported | Parse error, 150 | Fails loudly |
| Action arguments in a trace | Printed | Omitted | The actor is read from the state, as the generated suite says |
| Liveness counterexamples | Shorter in some cases | Up to three states longer | Same verdict |
| State storage | Can use disk | Memory only | Guide states it |

On 2026-12-17, after release 0.4.13, upstream had no merged fix for the first two: #246 was withdrawn for the open [#265](https://github.com/mattzcarey/everystate/pull/265), and #261 was open.
A suite's own seeded break stays the evidence that its model can fail.
