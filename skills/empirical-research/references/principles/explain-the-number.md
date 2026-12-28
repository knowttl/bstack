# Explain the number

Before measuring, state the decision, the threshold that would change it, and the variance tolerance.
Use identical workloads and run conditions across candidates and verify that each run completed the intended work.

Rule out **confounders** (errors, dead-code elimination or skipped work, cache state, asymmetric setup, measurement overhead, or variance) before attributing a difference.
Use observations from the run (timings or counters on the limiting path) to explain what bounds the number.
If variance exceeds the observed effect, report the comparison as inconclusive and record run count, spread, observed limiter, and remaining uncertainty.
