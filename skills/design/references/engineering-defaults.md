# Engineering defaults

These are the built-in engineering defaults `/design` applies when the target names no principles of its own, and alongside the target's principles when it does.
They cover only design judgement that the bundled principles and `design check` do not already cover.
Target principles refine these defaults and win on a conflict; neither can change the approval gate, the write rules or citation checks.

## Prefer constraints to instructions

When a design must keep something true, prefer a mechanism that makes the wrong state impossible or rejected: a type, a schema at the boundary, a database constraint, a check that fails the build.
Fall back to a written rule only when no mechanism is practical, and say in the design which mechanism could replace it later.
When the stack is dynamically typed, name the checks that compensate.

## Prevent before you detect

Remove the cause of a class of mistake first, refuse it at write time second, and detect it afterwards only where prevention is impractical or at a safety boundary.
A design that only adds monitoring for a failure it could prevent should say why prevention was rejected.

## Every added part names its failure

Before adding a service, queue, cache, table, flag, state, or check, name the simplest design that works and the specific failure the added part prevents.
A part with no named failure leaves the design.
Keep one **single source of truth (SSOT)** with **derived state** instead of two copies that must stay in sync.

## Deep modules behind narrow interfaces

Give each module a small public interface that hides real complexity (**deep module**) rather than a **shallow pass-through wrapper** that merely forwards calls.
A module whose interface is as large as its implementation signals a misplaced boundary.

## Verify against the real thing

Plan live checks against the real store, queue or service, or a local instance of it, rather than mocks alone.
Keep ceremony proportional: a small, reversible feature needs one live check, not a test matrix.

## Claims carry their evidence

Name tools, versions, limits and vendor behaviour only after checking a primary source in the current session, and record how and when.
Hedge anything unchecked as unverified, and never let an unverified claim decide a Core story.

## Categories without a catch-all

When the design defines states, error kinds or decision types, make each category testable and exhaustive without an "other" bucket that hides cases.
If a case does not fit, add or split a category and say why.

## Escalate risk to the owner

Put these in front of the user for an explicit decision, never as a default the builder picks:

- A breaking change to a public interface, schema or file format.
- Authentication, permissions, secrets or the handling of personal data.
- Data that could be lost or cannot be migrated back.
- Anything that changes a live production system.
- A choice that fixes the architecture for other features.
