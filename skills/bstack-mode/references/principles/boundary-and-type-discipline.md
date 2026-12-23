# Boundary and type discipline

**Parse, don't validate** at trust boundaries: convert raw external input into domain types in a thin **imperative shell**, and keep business logic in a **functional core** that trusts its domain types (no redundant inner nil or validation checks).

**Make illegal states unrepresentable** with distinct domain types (branded/newtype), schema-derived types, and exhaustive discriminated unions or explicit state machines where they eliminate cross-file assumptions.
Keep a simple local representation when it already expresses the invariants clearly.
