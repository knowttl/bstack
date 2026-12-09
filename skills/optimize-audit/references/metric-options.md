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

## USE checklist

Before ranking options, check each resource for utilization, saturation and errors.
Report all three per resource; a resource with high saturation or any errors is a candidate bottleneck even when its utilization looks low.

| Resource | Utilization | Saturation | Errors |
|---|---|---|---|
| CPU | Busy share per core | Run-queue length or throttling | Machine checks or failed workers |
| Main or UI thread | Busy share of the frame or event loop | Queued tasks and long tasks over one frame | Dropped frames and unhandled exceptions |
| GPU | Busy share of render and compute | Queued work and frame misses | Device loss and driver errors |
| Disk | Busy share and throughput against the device limit | Queue depth and wait time | I/O errors and retries |
| Network | Throughput against link capacity | Queued requests, retransmits and connection limits | Failed requests, timeouts and resets |

## Worst-case user latency targets

For a product users wait on, judge each path at p99 and the worst realistic input, on realistic devices and networks, not by the average on a fast machine.

- Feedback: every input shows a visible change within 100 ms; work over 1 s shows progress; work over 10 s shows progress and a way to cancel.
- Frame budget: scrolling, typing and animation keep up with the display (16.7 ms at 60 Hz, 8.33 ms at 120 Hz), and no main-thread task runs longer than a frame.
- Cold start: launch or first load reaches a usable first screen loading only what that screen needs.
- Layout shift: content that loads or changes state never moves what is already on screen (CLS under 0.1 on the web).
- Zero idle polling: when nothing changes there is no CPU work, no redraw and no polling.
- Incremental updates: an update costs time in proportion to what changed, and long lists render only visible rows.
- Bursty input: debounce or throttle it, discard stale responses so no race leaves an old result on screen, and apply backpressure so streamed output never freezes the UI.

## Hard physical limits

For any path that cannot reach its target, report its current p99 and the hard limit that stops it, such as display refresh, network round trip, device, operating system or a third-party service.
Do not propose work that cannot beat that limit.
