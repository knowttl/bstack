# Migrate callers then delete legacy APIs

Use a single **atomic internal migration** unit (no compatibility shims) when every caller is internal and can move together.
Inventory all callers (including indirect uses and fixtures), migrate them to the new contract, update behaviour checks, and delete the legacy API in the same unit.
Verify migrated paths and confirm zero remaining callers before handoff.

Public contracts and independently released callers require an explicit compatibility and deprecation plan.
