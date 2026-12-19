# Verification v2 Conformance Fixtures

Portable executable conformance scenarios, deterministic disposable project, and independent oracle for `bstack` verification v2 (`schema_version: 2`).

## Contents

- `manifest.json` and `runner.mjs`: Canonical contract fixture manifest and reference runner validating `scenarios/*.json` payloads against `skills/verification/schemas/verification-v2.schema.json`.
- `scenarios-manifest.json`: Portable behavioural conformance manifest naming the disposable project, AC-1/AC-2 scenario files, oracle, levels (`1` basic, `2` selective, `3` incremental), operations (`capabilities`, `plan`, `verify`, `full`), fresh override (`verify`, `full`), and reconciliation pointers.
- `project/`: Self-contained, zero-dependency deterministic Node.js project with:
  - `src/shared.mjs`, `src/feature_alpha.mjs`, `src/feature_beta.mjs`, `fixtures/pricing.json`
  - `verification.policy.json`
  - `tests/{lint,core,alpha,beta,integration}.mjs`
  - `verify-cli.mjs` (reference v2 CLI supporting `capabilities`, `plan`, `verify`, `full`, and `--fresh`)
  - `legacy-full.mjs` (legacy full-only command)
- `scenarios/ac1-change-matrix.json`: Portable AC-1 positive and seeded negative change-matrix scenarios.
- `scenarios/ac2-fault-controls.json`: Portable AC-2 fault-control, concurrency, legacy-full, v1-compatibility, and unsafe-optimization scenarios.
- `oracle.mjs`: Independent conformance oracle that evaluates receipts and plans against project behaviour, independent execution logs, and fresh full execution on the identical revision.

## Consumer Invocation

Consumers can point their own verification v2 runner at a fresh disposable copy of `project/` initialized as a Git repository:

1. Copy `tests/fixtures/verification-v2/project/` into a disposable temporary directory and initialize Git (`git init`, commit base files).
2. Read `scenarios-manifest.json` and load `scenarios/ac1-change-matrix.json` and `scenarios/ac2-fault-controls.json`.
3. For each scenario:
   - Apply the scenario's file/Git mutations in the disposable copy and commit them.
   - Set `VERIFY_EXEC_LOG` to an external file path outside the disposable repository so each test script records actual executions independently of the receipt.
   - Run `plan` and assert zero checks executed (`validatePlan` in `oracle.mjs`).
   - Run `verify` (or `full` / `--fresh` as specified) and capture the JSON receipt.
   - Run fresh `full` on the identical revision (`base_sha`..`head_sha`) as the ground-truth oracle.
   - Validate the receipt with `validateReceipt` in `oracle.mjs` against expected checks, fallback rules, observed executions, and fresh full equivalence.
4. For AC-2 fault controls, supply the malformed, incomplete, failed, interrupted, untrusted, stale, mandatory-fresh, concurrent, legacy-full, and unsafe-optimization inputs to `validateReceipt` / `parseEvidenceText` and verify reproducible diagnostic codes without enabling reuse or skips.

### Example reference CLI invocations

```sh
node verify-cli.mjs capabilities --level 3
node verify-cli.mjs plan --base <base_sha> --head <head_sha> --cache <external_cache_dir>
node verify-cli.mjs verify --base <base_sha> --head <head_sha> --cache <external_cache_dir>
node verify-cli.mjs verify --base <base_sha> --head <head_sha> --fresh --cache <external_cache_dir>
node verify-cli.mjs full --base <base_sha> --head <head_sha> --fresh
node legacy-full.mjs
```

## Schema Reconciliation and v1 Compatibility

- This directory intentionally defines portable JSON scenarios and an independent behavioural oracle rather than a second wire schema.
- Reconcile exact receipt and plan field names against the landed canonical schema (`skills/verification/schemas/verification-v2.schema.json`) referenced by `scenarios-manifest.json`'s `schema_reconciliation_target` and `manifest.json`'s `contract`.
- Strict `validation-evidence` v1 (`skills/verification/schemas/validation-evidence.schema.json`) remains unchanged; v2 conformance rejects `schema_version: 1` payloads as `version-mismatch` and v1 continues to reject `schema_version: 2`.

## Measurement Policy

Report actual measured runtime and actual check executions observed during conformance runs alongside prior report `1af52c10` (1177 validations, 50 apparent repeats). Do not extrapolate projected savings from fixture runs.
