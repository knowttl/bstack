# Migrate callers then delete legacy APIs

Use a single migration unit when every caller is internal and can move together.
Inventory callers, including indirect uses and fixtures.
Migrate them to the new contract, update behaviour checks and remove the old API in that unit.
Verify the migrated paths and check for remaining callers before handoff.

Public contracts and independently released callers need an explicit compatibility and removal plan.
