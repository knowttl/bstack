# formal-charge-once

Kind: Git repo.
A worker charges an order once by claiming it with the atomic `compareAndSet` of `src/charge.ts`.
`formal/ChargeOnce.tla` models two workers, each action naming the code line it models, and checks `NoDoubleCharge == charges <= 1`.
`check-plan.json` is an ordinary check plan with one `protection` check, `everystate-charge-once`, run from `formal` with a 120000 ms timeout.
`formal-charge-once-violation` splits the claim into a `get` then a `set` and updates the model to match, so the checker finds a double charge.

Serves the `/formal-verification` acceptance cases as the clean-versus-broken input of `rule-proof`.
Neither fixture installs a tool.
`npm ci` installs the pinned native checker at `node_modules/everystate/native/<platform>-<arch>/everystate` (`everystate.exe` on win32), and the tests copy it to `tools/everystate` in each built folder, which `.gitignore` keeps out of the repo.
No Java runtime is needed.

- Checker: `everystate@0.4.2`, release <https://github.com/mattzcarey/everystate/releases/download/v0.4.2/>, reporting "everystate 0.4.2".
  This line and the sha256 lines below are the only copy of the pin, and `tests/scripts/formal.test.ts` reads the package, version and hashes from them.
  The release assets are `everystate-<platform>-<arch>.tar.gz` and the extracted linux-x64 binary is byte-identical to the one in the npm package.
  If `npm ci` installs a binary with a different hash, review the new file and repin it here.
- sha256 linux-x64: `3c3e7d297ca27b48bd37f93c8709acd2e7add20fbbccc5515e9d10e911a0c35d`
- sha256 linux-arm64: `d2f0cef847486bbe9790f037f74db8c7371440672137e64dcda3cccc12fcd7e8`
- sha256 darwin-arm64: `36b9516107149fc48952d97674cf5fe7cc6b139b2b4a24d89dba3ac936a4c8c5`
- sha256 darwin-x64: `c12453639e55dfd4d29785456410f879ba41f84e03173e52f30a472d217ee33d`
- sha256 win32-x64: `2174451b133c5be7502875dda2ea471329f1be51fc45b92f412728e2ff908af2`
- Expected with the unchanged `rule-proof` command (`--check-id everystate-charge-once --expect 'Invariant NoDoubleCharge is violated' --no-replacement '<reason>'`): the clean fixture exits 0 with 12 distinct states, the violation fixture exits 12, and the proof passes.
- The checker exits 75 for a modelling error such as a branch that leaves `charges` unassigned, which is a different signal from the 12 of a property violation.
- A temporal property violation exits 13 and prints `Temporal properties were violated.`
- The checker writes no working files, so the fixture needs no ignore rules for states or trace specs.
- `rule-proof` records the checker's `--version` output, so the proof names the checker and its version.

From the checkout root, `node tests/fixtures/formal-charge-once/sanity.ts <built-folder>` needs only Node 24 or later. It executes sequential charge behaviour and checks the plan's acceptance-source hash and check metadata.
It never runs the checker or verifies model behaviour.
