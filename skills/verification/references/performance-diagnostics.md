# Verification performance diagnostics

Use this reference when recording or comparing optional, diagnostic-only performance data for verification runs.
Every diagnostic record here is strictly separate from pass/fail authority, leaves strict `validation-evidence` v1, verification v2, simple native commands and optional mise tasks unchanged, and never gates merges or drives automatic tuning.

## Contents

- [Current gaps before extension](#current-gaps-before-extension)
- [Authority boundary and non-goals](#authority-boundary-and-non-goals)
- [Diagnostic record fields and units](#diagnostic-record-fields-and-units)
- [Distinguishing unknown from zero](#distinguishing-unknown-from-zero)
- [Accounting and comparison invariants](#accounting-and-comparison-invariants)
- [Sanitization rules](#sanitization-rules)
- [Published consumer paths](#published-consumer-paths)
- [Limitations and rollback](#limitations-and-rollback)

## Current gaps before extension

Before adding an optional performance diagnostic record, inspect what existing contracts already capture and what they leave out:

| Existing surface | Already captured | Gaps for performance diagnosis |
|---|---|---|
| Strict `validation-evidence` v1 (`schemas/validation-evidence.schema.json`) | `mode`, `base_sha`, `head_sha`, `selected`, `executed`, `skipped` (`name`, `reason`), `full_fallback`, `result`, `reports` | No `sample_id` or retry lineage, no `project`, no `host` or effective CPU/memory/resource class, no `workload`, no `queue_ms` vs `execution_ms` or stage boundaries, no `peak_memory_mib`, no `timeout_type`, no `reused` vs `executed` separation, no unknown-vs-zero distinction |
| Repository-local timing budget (`.cache/full-suite-timing.json` written by the repo test runner) | Wall time, 1-minute start load, external runnable count, host core count | Repo-local only; no per-stage boundaries, no queue vs execution split, no peak memory, no retry identity, no workload/mode/revision/coverage/provenance binding |
| Verification v2 contract (read-only inputs: PR #217 `0f0e0e95` reference CLI and PR #218 `83de6b7a` strict schema; context `eee19b96`, goal `92840b03`) | `duration_ms`, `revision` (`base_sha`, `head_sha`, `integrated_tree_sha`), `workload`, `coverage` (`mode`, `full_fallback`, `selected`, `executed`, `reused`, `omitted`, `failed`), `reasons`, `provenance` (`receipt_fingerprint`, `recorded_at`), `environment` (`os`, `arch`) | Intentionally omits host effective CPU/memory limits, `resource_class`, `sample_id` and retry lineage (`attempt`, `retry_of`, `retry_reason`), `queue_ms` vs `execution_ms`, stage boundaries with concurrency accounting, `peak_memory_mib`, `timeout_type`, and explicit unknown-vs-zero rules because those belong to optional operational diagnostics rather than pass authority |

Reuse `duration_ms`, `revision`, `coverage`, `reasons` and `provenance` from v2 where present instead of inventing conflicting names.

## Authority boundary and non-goals

- **Diagnostic only.** Every record sets `authority` to `"diagnostic_only"`. It never grants pass authority, waives mandatory checks, replaces independent review, or blocks a merge.
- **Separate from strict contracts.** Keep optional performance records in a separate sidecar file rather than mutating strict `validation-evidence` v1 or strict verification v2 receipts.
- **Preserve native behaviour.** Native execution, check commands, `--fresh` requests, host resource limits, review gates, optional mise task aliases and evidence validity remain untouched.
- **Explicit non-goals.** Do not use performance diagnostics for automatic worker tuning, automatic test pruning, dynamic target selection, model workflows, automated slowdown decisions or merge blocks.
- **Native reporter ownership.** Emitting diagnostics from a native test runner or reporter is owned separately; this reference defines the portable optional format, invariants and validation fixtures.

## Diagnostic record fields and units

Every record is a UTF-8 JSON object (`schema_version: 1`, `record_type: "verification-performance-diagnostic"`, `authority: "diagnostic_only"`):

| Field group | Required fields | Semantics and units |
|---|---|---|
| Sample and retry identity | `sample_id`, `attempt`, `retry_of`, `retry_reason` | Unique non-empty `sample_id` per run. Initial run uses `attempt: 1`, `retry_of: null`, `retry_reason: null`. Retries use `attempt >= 2`, a distinct `sample_id`, `retry_of` naming the prior `sample_id`, and a non-empty `retry_reason`. |
| Project and revision | `project`, `revision` (`base_sha`, `head_sha`, optional `integrated_tree_sha`) | Sanitized project label (never an absolute host path). `base_sha` and `head_sha` are non-zero 40-character lowercase hex Git SHAs; `integrated_tree_sha` is a non-zero 40- or 64-character hex SHA or `null`. |
| Host, CPU, memory and resource class | `host.host_id`, `host.os`, `host.arch`, `host.effective_cpu_cores`, `host.effective_memory_mib`, `host.resource_class`, optional `host.start_load_1m` | Sanitized opaque `host_id`. `effective_cpu_cores` (positive number or `null`) and `effective_memory_mib` (positive integer MiB or `null`) report effective cgroup or container limits rather than raw unallocated hardware when constrained. `resource_class` is one of `small`, `medium`, `large`, `shared-host`, `dedicated`, `unknown`. |
| Workload and mode | `workload`, `mode`, `fresh`, `full_fallback` | `workload` matches the v2 workload identifier. `mode` is `full`, `selective`, or `incremental`. `fresh` is boolean. `full_fallback: true` requires `mode: "full"`. |
| Peak memory | `peak_memory_mib` | Peak resident memory in MiB (non-negative number) or `null` when unmeasured. |
| Queue versus execution | `timing.unit` (`"ms"`), `timing.queue_ms`, `timing.execution_ms`, `timing.duration_ms` | All timing values are non-negative integers in milliseconds (`ms`) or `null`. `queue_ms` measures waiting before execution begins; `execution_ms` measures wall-clock execution time; `duration_ms` measures total wall time (`queue_ms + execution_ms` when all three are known). |
| Stage boundaries and units | `stages[]` (`stage_id`, `name`, `kind`, `unit`, `start_ms`, `end_ms`, `duration_ms`, `concurrency_group`) | `stage_id` is unique within the sample. `kind` is `queue`, `setup`, `execution`, or `teardown`. `unit` is always `"ms"`. `start_ms` and `end_ms` are offsets from sample start (`end_ms >= start_ms`, `duration_ms === end_ms - start_ms` when known). `concurrency_group` names parallel stage groups (or `null` when sequential). |
| Outcome and timeout type | `outcome`, `timeout_type` | `outcome` is `passed`, `failed`, `timed_out`, `blocked`, `partial`, or `interrupted`. `timeout_type` is `none`, `per_test`, `suite_ceiling`, `stage`, `infrastructure`, or `unknown`. `timed_out` requires `timeout_type !== "none"`; `passed`, `failed` and `blocked` require `timeout_type: "none"`. |
| Coverage counts and reasons | `coverage` (`selected_count`, `executed_count`, `reused_count`, `skipped_count`, `failed_count`, optional `executed[]`, `reused[]`, `skipped[]`), `reasons[]`, `provenance` | Reuses v2 `coverage`, `reasons` (`code`, `message`, optional `scope`) and `provenance` (`source_contract`: `v1`, `v2`, or `native-command`; `receipt_fingerprint`; `recorded_at`; optional `command_label`). Every skipped check carries an explicit non-empty `reason`; every reused check carries `reason` and `provenance`. |

## Distinguishing unknown from zero

- Use JSON `null` whenever a metric was not measured or is unavailable on the host (for example `peak_memory_mib: null`, `host.effective_cpu_cores: null`, `host.effective_memory_mib: null`, `host.start_load_1m: null`).
- Use `0` only for a real measured zero (for example `timing.queue_ms: 0` when execution started immediately with zero queue wait, or `coverage.reused_count: 0` when zero checks were reused).
- Never encode an unknown CPU core count or memory limit as `0`; both fields require positive values or `null`.
- When listing unmeasured fields in `unmeasured_fields`, every listed field path must hold `null`; encoding `0` for a declared unmeasured field is rejected as `unknown-encoded-as-zero`.

## Accounting and comparison invariants

1. **No concurrent stage sums as wall time.** When two or more execution stages overlap in time (`start_ms`/`end_ms`), `timing.execution_ms` must report wall-clock span, never the arithmetic sum of overlapping stage durations (`concurrent-stage-sum-as-wall-time`).
2. **No reuse counted as execution.** A reused check must be recorded in `coverage.reused` and `reused_count`, never in `coverage.executed` or `executed_count` (`reuse-counted-as-execution`). A `fresh: true` run must report `reused_count: 0` (`fresh-with-reuse`).
3. **No duplicate identities.** Within a batch of samples, every `sample_id` must be unique (`duplicate-sample-id`). Within a sample, every `stage_id` must be unique (`duplicate-stage-id`), and a retry (`attempt > 1`) cannot reuse its own `sample_id` as `retry_of` (`invalid-retry-identity`).
4. **Before/after comparison guardrails.** Compare two samples only when `project`, `workload`, `mode`, `fresh` and `host.resource_class` match, and never present a reuse-only run as an execution speedup over an executed run (`comparison-workload-changed`, `comparison-mode-changed`, `comparison-fresh-changed`, `comparison-resource-class-changed`, `comparison-reuse-as-execution`). Always report both `before_revision` and `after_revision`.

## Sanitization rules

- Keep all diagnostic records sanitized: omit secrets, bearer or API tokens, private keys, credential key-value pairs, raw user home paths and raw unredacted command logs.
- Use opaque host identifiers (such as `linux-dedicated-01`) and repository-relative or symbolic command labels (such as `npm run validate`).

## Published consumer paths

Consumers can reference these exact repository paths directly:

- Skill reference: `skills/verification/references/performance-diagnostics.md`
- Optional diagnostic JSON Schema: `tests/fixtures/verification-v2/performance/performance-diagnostics.schema.json`
- Standalone validator CLI: `tests/fixtures/verification-v2/performance/validate-performance.mjs`
- Consumer fixture manifest: `tests/fixtures/verification-v2/performance/manifest.json`
- Portable scenario fixtures (clean controls, seeded failures, before/after and v1/v2 compatibility): `tests/fixtures/verification-v2/performance/scenarios/`
- Dedicated performance contract test suite: `tests/scripts/verification-v2-performance.test.ts`

## Limitations and rollback

- **Limitations.** Portable fixtures verify schema shape, unit consistency, accounting invariants, sanitization and comparison guardrails on sanitized synthetic samples. They do not measure live host throughput, prove semantic test equivalence or replace a native reporter.
- **Rollback.** Because performance diagnostics are optional sidecar data outside strict v1 and v2 pass authority, rollback is immediate: stop writing or reading the optional diagnostic file. Strict v1 evidence, v2 receipts, native verification commands and optional mise tasks continue without change.
