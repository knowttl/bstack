# Verification Performance Diagnostics Fixtures

Optional, diagnostic-only performance record schema, standalone validator, and portable executable examples for verification runs.

## Published Consumer Paths

- Skill reference: `skills/verification/references/performance-diagnostics.md`
- JSON Schema: `tests/fixtures/verification-v2/performance/performance-diagnostics.schema.json`
- Standalone validator CLI: `tests/fixtures/verification-v2/performance/validate-performance.mjs`
- Fixture manifest: `tests/fixtures/verification-v2/performance/manifest.json`
- Portable scenarios: `tests/fixtures/verification-v2/performance/scenarios/`
- Dedicated contract tests: `tests/scripts/verification-v2-performance.test.ts`

## Scope and Authority

- Diagnostic only: `authority` is always `diagnostic_only`. These records stay separate from strict `validation-evidence` v1 (`skills/verification/schemas/validation-evidence.schema.json`) and strict verification v2 pass authority (pending PR #218 `83de6b7a` and PR #217 `0f0e0e95`).
- Native execution, checks, fresh requests, resource limits, review, optional mise tasks, and evidence validity remain unchanged.
- No automatic tuning, pruning, dynamic targets, model workflows, slowdown decisions, or merge blocks are driven by these diagnostics.
- Native reporter implementation is owned separately.

## Running the Standalone Validator

```sh
node tests/fixtures/verification-v2/performance/validate-performance.mjs validate tests/fixtures/verification-v2/performance/scenarios/valid-success.json
node tests/fixtures/verification-v2/performance/validate-performance.mjs compare tests/fixtures/verification-v2/performance/scenarios/valid-before-after-clean.json
node tests/fixtures/verification-v2/performance/validate-performance.mjs batch tests/fixtures/verification-v2/performance/scenarios/invalid-duplicate-sample-id.json
node --test tests/scripts/verification-v2-performance.test.ts
```

## Clean Controls, Seeded Failures, and Revisions

- Clean controls: `valid-queue.json`, `valid-success.json`, `valid-failure.json`, `valid-timeout-test.json`, `valid-timeout-suite.json`, `valid-retry.json`, `valid-reuse.json`, `valid-partial.json`, and `valid-before-after-clean.json`.
- Seeded failures: `invalid-concurrent-stage-sum.json`, `invalid-reuse-as-execution.json`, `invalid-duplicate-sample-id.json`, `invalid-duplicate-stage-id.json`, `invalid-retry-same-sample-id.json`, `invalid-unknown-as-zero.json`, `invalid-sensitive-data.json`, `invalid-pass-authority-override.json`, `invalid-comparison-changed-workload.json`, `invalid-comparison-reuse-as-execution.json`, and `invalid-stage-boundaries.json`.
- Revisions: every sample binds `revision.base_sha` and `revision.head_sha` (and optional `integrated_tree_sha`), and before/after comparisons report both `before_revision` and `after_revision`.

## Limitations and Rollback

- Limitations: portable fixtures validate schema shape, accounting invariants, sanitization rules, and comparison guardrails on sanitized synthetic data; they do not benchmark real hosts or replace a native reporter.
- Rollback: optional performance diagnostics are strictly additive and opt-in. To roll back or disable them in any consumer, stop emitting or reading the optional diagnostic sidecar file; strict v1 evidence, v2 receipts, simple commands, and optional mise tasks continue unchanged.
