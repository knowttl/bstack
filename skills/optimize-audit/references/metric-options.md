# Metric options

Choose metrics that answer the user's decision.
Derive options from what the repo and the user's goal show; do not default to Big-O or CPU latency.
Give each metric a workload, a unit and direction, a reproducible capture and a blind spot.
Use existing measurements when their workload and boundaries fit.

| Family | Capture | Direction and blind spot |
|---|---|---|
| Latency or p95 | Pin the request mix, sample count, concurrency and warm-up. Record individual end-to-end timings and compute the same percentile each time. | Lower. A percentile can hide failure rates or shifts elsewhere in the distribution. |
| Throughput | Count completed valid operations over a fixed window at a fixed load or concurrency after a fixed warm-up. | Higher. A larger count can hide queuing or dropped work, so keep error and latency limits. |
| Memory or allocations | Measure peak live or resident bytes within a defined process boundary, or count allocated bytes over fixed operations. Pin runtime and garbage collection settings. | Lower. Allocation volume and maximum retained memory describe different costs. |
| I/O or query count | Count calls or transferred bytes per fixed operation using the same tracing boundary, representative data and cache state. | Lower. Fewer calls may still transfer more bytes or make each call more expensive. |
| Bundle or binary size | Build the same configuration with pinned dependencies and tools. Count raw or consistently compressed bytes for the same deployable output. | Lower. A smaller artifact can shift work to runtime or require more downloads elsewhere. |
| Build or test duration | Time the same successful build or test invocation with a defined cache state, worker count and test selection. | Lower. An incremental build misses cold-build cost and skipped work can game either result. |
| Token or API cost | Count input and output tokens, requests or billed units on fixed inputs. Pin the model and tokenizer or the dated price schedule, as applicable. | Lower. The count does not establish the quality of responses or reveal unmeasured retries. |
| Domain quality or score | Run a fixed representative dataset and versioned evaluator, with fixed randomness or repeated trials, and use a separate evaluation partition where applicable. | Follow the evaluator. An aggregate score can hide regressions in important cohorts or edge cases. |

## Capture and guardrails

Pin the revision, dataset or fixture version, input shapes, seed, tool versions, command, ordering and the boundaries of the timed or counted work.
For variable measurements, fix warm or cold state, use repeated runs under comparable conditions and retain all raw values.
For attribution, use trace boundaries that map to the selected metric.
Do not add overlapping or inclusive costs as if they were independent.
When measuring growth, use multiple representative input sizes and distinguish measured growth from an asymptotic claim.

Name the user-visible behaviours that must hold, including errors and side effects, and the kit features or checks that exercise them.
Pick a differential check that compares baseline and candidate output for normal and edge inputs.
State any allowed tolerance or normalization up front.
Set a maintainability cap using evidence the reviewer can inspect, such as maximum added lines, acceptable dependency changes or an explicit limit on new branches, states or coupling.
Keep these guardrails separate from the metric so an improvement cannot make a correctness failure acceptable.
