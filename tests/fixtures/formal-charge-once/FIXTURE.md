# formal-charge-once

Kind: Git repo.
A worker charges an order once by claiming it with the atomic `compareAndSet` of `src/charge.ts`.
`formal/ChargeOnce.tla` models two workers, each action naming the code line it models, and checks `NoDoubleCharge == charges <= 1`.
`check-plan.json` is an ordinary check plan with one `protection` check, `tlc-charge-once`, run from `formal` with a 120000 ms timeout.
`formal-charge-once-violation` splits the claim into a `get` then a `set` and updates the model to match, so TLC finds a double charge.

Serves the `/formal-verification` acceptance cases as the clean-versus-broken input of `rule-proof`.
Neither fixture installs a tool.
Put the pinned TLC jar at `tools/tla2tools.jar` in each built folder, which `.gitignore` keeps out of the repo, and use a Java runtime of version 11 or later.

- Jar: <https://github.com/tlaplus/tlaplus/releases/download/v1.8.0/tla2tools.jar>, sha256 `b6cd3c359d6b9f5ee8af6699fb8e0e87606cbbff644954fbe79fd8f4b68da6f7`, reporting "Version 2026.12.16.022133 (rev: 7c00e6c)".
  This line is the only copy of the pin, and `tests/scripts/formal.test.ts` reads the URL, hash and version from it.
  It is the final `v1.8.0` release of 2026-12-16, which replaced the prerelease file pinned before under the same tag, so the tag alone does not pin a version.
  If the download has a different hash, review the new file and repin it here.
- Expected with the unchanged `rule-proof` command (`--check-id tlc-charge-once --expect 'Invariant NoDoubleCharge is violated' --no-replacement '<reason>'`): the clean fixture exits 0 with 12 distinct states, the violation fixture exits 12, and the proof passes.
- TLC exits 75 for a modelling error such as a branch that leaves `charges` unassigned, which is a different signal from the 12 of a property violation.
- On a violation TLC writes a `ChargeOnce_TTrace_*.tla` trace spec beside the model, which `.gitignore` keeps out of the repo.
- `rule-proof` records the version of `java`, so nothing in its proof identifies TLC; the suite must check the jar hash itself.

From the checkout root, `node tests/fixtures/formal-charge-once/sanity.ts <built-folder>` needs Node 24 or later only; it executes sequential charge behaviour and checks the plan's acceptance-source hash and check metadata.
It never runs TLC or verifies model behaviour.
