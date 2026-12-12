# Mutation-based test pruning

Use this reference when the owner wants a smaller or faster suite and the suite is large enough that redundancy is plausible.
It is advisory: it recommends deletions and never deletes, rewrites or edits a test itself.
Removal happens only through a change the owner selects under P10 of the testing reference.

## Contents

- [Build the kill matrix](#build-the-kill-matrix)
- [Choose the kept set](#choose-the-kept-set)
- [Exemptions](#exemptions)
- [Check a proposed deletion](#check-a-proposed-deletion)
- [Report](#report)

## Build the kill matrix

Record every mutant against every test that reaches it, with all killers per mutant, not only the first.
Most mutation tools stop at the first kill by default; enable the full matrix option (for example PIT `fullMutationMatrix`), because a first-kill report cannot show which tests are redundant.
Where no tool fits, inject faults by hand: flip conditions, drop calls, change off-by-ones, return early.
Use per-test coverage to skip pairs that cannot kill, and do not mutate logging or other code no test should assert on.
Build the matrix twice and drop kills that differ between the two runs, since those come from flaky tests.
Count a kill only when an assertion fails, not when the test times out or crashes.

## Choose the kept set

Treat the matrix as a weighted set cover with each test's runtime as its cost.
Keep the essential tests first: the ones that are the only killer of some mutant.
Write an essential-test ledger that names the unique mutant for each.
Cover the remaining mutants greedily, or exactly with an ILP solver when the matrix is small.
When two tests kill the same mutants, recommend keeping the faster one.
List the rest as deletion candidates; do not propose rewriting them.

## Exemptions

Some tests kill nothing because they check what mutation does not reach.
List them as out of scope, never as redundant, and never recommend deleting them:

- Configuration, SQL and templates.
- Concurrency and performance.
- Real service calls.
- Every security, authentication, authorization and compliance test, including permission-matrix tables, whatever the matrix shows.

## Check a proposed deletion

Before the owner selects a deletion, show that it is safe on a scratch copy:

- Run the kept suite in random order.
- Run each kept test alone, to catch tests that only passed because a deleted test set up their state.
- Remove fixtures, golden files, mocks and helpers only when no kept test uses them.

## Report

Give a before and after table of test count, runtime and mutation score over the same mutants; the score must be equal or higher.
List mutants that survive every test as a gap report, marking any that look equivalent to the original, rather than writing new tests.
If the suite cannot shrink meaningfully, say which tests are slow but are the only ones that catch their bug.
