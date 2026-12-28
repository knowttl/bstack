# Laziness and subtraction

When adding behaviour or planning a refactor, first remove dead code, redundant guards, and shallow pass-through layers that the change can safely eliminate.
Verify callers and supported behaviour before deletion, then build on the simpler structure.

Prefer the smallest design that satisfies observed contracts: keep one **single source of truth (SSOT)** per decision and reuse its result.
Add a layer only as a **deep module** that hides complexity callers would otherwise repeat.
