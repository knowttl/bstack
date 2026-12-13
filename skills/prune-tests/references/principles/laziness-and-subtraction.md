# Laziness and subtraction

When adding behaviour or planning a refactor, first identify dead code, redundant guards and unused layers that the change can safely remove.
Check callers and supported behaviour before removal, then build on the simpler structure.

When choosing the scope of a change, use the smallest design that satisfies the observed contracts.
Keep each decision with one owner and reuse its result where needed.
Add a layer only when it takes responsibility for complexity callers would otherwise repeat.
