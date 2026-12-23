# Make operations idempotent

For a state-changing operation that may retry or resume, compare the observed state with the intended state and apply only the missing change.
Use stable operation identity for effects that must happen once.
Leave enough durable evidence for a restart to distinguish complete, partial and stale work.
Publish changes atomically when possible, and reconcile partial effects before applying new ones.

Check duplicate calls, overlapping attempts where allowed, and a restart after each durable side effect.
Verify that every case converges to the intended result without duplicate effects.
