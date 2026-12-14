# Architecture

Use this reference when recommending design principles or module boundaries.
Start with the reported area, stated next change, approved design and relevant history.
Expand only where evidence leads.
For a new project, review expected changes against proposed boundaries instead of inventing history.

Coupling means that a change needs knowledge of, or edits to, another part.
Cohesion means that code belongs together for a clear responsibility.
A module is a logical unit with an interface and implementation, which may span several private files.
A god file mixes unrelated responsibilities and becomes a shared target for different changes.
Length alone does not establish that problem.

## Contents

- [Constraint ladder and trust tiers](#constraint-ladder-and-trust-tiers)
- [Principles to consider](#principles-to-consider)
- [Domain-triggered structural lenses](#domain-triggered-structural-lenses)
- [What the audit inspects](#what-the-audit-inspects)
- [Signals that are not violations](#signals-that-are-not-violations)
- [Boundary rules](#boundary-rules)

## Constraint ladder and trust tiers

Place every boundary and design constraint on the highest rung that can express it, and move down only after stating why every higher rung fails.

1. **Eliminate (Architecture, then Types):** reshape the folder layout, visibility, module seam, or type and schema definition so the invalid dependency, shared write target, or illegal state cannot be expressed.
2. **Detect (Static, import-graph or formal checks, then Automated tests and runtime assertions):** fail the maintained check command with a diagnostic that names the replacement (`path:line: rule-id: what is wrong. Use <replacement>.`), or verify the public contract with fast tests and startup assertions.
3. **Encode (Docs or skills):** keep written guidance only for rules no higher rung can express. Once a proven check enforces a written rule, delete the duplicated prose and link to the check configuration.
4. **Review:** leave only genuine design judgement calls (such as DRY and KISS) to human or reviewer judgement.

Pair every boundary with one **trust tier** so contributors know which areas are ready for autonomous parallel work (go deep on trust before scaling wide):

| Trust tier | Meaning | Parallel-work posture |
|---|---|---|
| `eliminated` | Invalid structure or state cannot be expressed (auto-discovered folders, unimportable internals, strict domain types) | Safe for parallel agents without extra gating |
| `proven-check` | Enforced by a native check proven with `rule-proof` and zero new violations | Safe for parallel agents under the maintained check command |
| `baselined-debt` | Proven check active, with legacy violations or oversized files pinned in a shrinking baseline or high-water-mark ratchet | Safe for new code, while refactors to baselined files stay scoped and sequenced |
| `review-only` | Unproven check, coverage limit, or judgement-only standard | Requires human or independent review and should not rely on silent parallel merges |

## Principles to consider

Choose principles only where project evidence supports them.
No single architecture style is required.

| Principle | Practical rule | Source |
|---|---|---|
| DRY (Don't Repeat Yourself) | Give each piece of knowledge or logic one authoritative source; avoid independently maintained copies of rules, logic or documentation | [The Pragmatic Programmer, tip 15](https://pragprog.com/tips/) |
| KISS (Keep It Simple) | Choose the simplest design that meets the requirement; avoid speculative abstractions, layers and configurability | [Google code review guidance on complexity](https://google.github.io/eng-practices/review/reviewer/looking-for.html#complexity) |
| Single responsibility and cohesion | Keep code together when it changes for the same business reason and separate unrelated reasons | [Single responsibility](https://blog.cleancoder.com/uncle-bob/2014/05/08/SingleReponsibilityPrinciple.html) |
| Information hiding | Hide a changeable design decision behind an interface so callers do not depend on its representation | [Module decomposition](https://www.cs.lafayette.edu/~gexia/cs301/resources/parnas.html) |
| Locality of change | Keep capability code and tests together where this reduces coordination across unrelated areas | [Vertical slices](https://www.jimmybogard.com/vertical-slice-architecture/) |
| Explicit dependency direction | Define allowed dependencies and check forbidden imports and cycles across intended boundaries | [Dependency hierarchy](https://www.cs.lafayette.edu/~gexia/cs301/resources/parnas.html) |
| Separate wiring from behaviour | Startup assembles modules while modules own business behaviour | [Composition roots](https://blog.ploeh.dk/2011/07/28/CompositionRoot/) |
| Proportional deployment choices | A single deployed application can retain firm module boundaries | [Module boundaries](https://www.martinfowler.com/articles/microservice-trade-offs.html) |

A deep module hides useful complexity behind a small interface.
Consolidate tightly related shallow modules when removing their layer concentrates complexity in one place.
Separate unrelated responsibilities when their changes currently require shared edits.
Avoid forwarding layers that add navigation without hiding useful complexity.
Organise ownership around domain knowledge rather than scattering one rule across load, validate and save phases.
Assume the next contributor is an agent that sees only the files it opened, copies the nearest example and takes the shortest path that compiles.
Prefer the boundary where a change that looks right from one file is right for the whole repository.
These adaptations follow the pinned design and module guidance attributed in the package NOTICE.

When a proposal adds a custom protocol, scheduler, synchronisation mechanism, cache or optimisation, check prior work, standard algorithms and known bounds.
Distinguish an implementation weakness from unavoidable complexity, coordination or memory costs.
For queues and workers, check whether the required fairness, throughput and latency can coexist under the stated workload.
Start with full recomputation and add incremental state or caching only if measured cost justifies it.
If you maintain state incrementally, verify that its observable result matches full recomputation for the same updates.

## Domain-triggered structural lenses

Use a lens only when the relevant domain is present and the cited risk makes the check worthwhile.

| Domain and trigger | What to inspect |
|---|---|
| Protocol or lifecycle with order-dependent behaviour | Use a transition system with explicit states and allowed steps. |
| Pure transform or merge with repeated work or coordination | State the relevant equations. Check whether idempotence, associativity, commutativity, monotonicity, a lattice join or invertibility can remove the extra work or coordination. |
| Parser or evaluator with ambiguous semantics | State the input-output contract and the observable errors. |
| Reconciler, analyser or solver that iterates to a fixed point | Name the ordering and show a termination bound or a convergence guarantee, such as widening. |
| Autofixer, optimiser or rule engine with repeated rewrites | Check that rewriting terminates and whether different rule orders reach the same normal form. |
| Compiler or code generator with multiple lowering stages | State which behaviour each stage preserves in the contexts that consume its output. Verify that equivalence at each stage boundary. |

## What the audit inspects

- Unrelated business responsibilities, or startup, UI, domain rules and persistence combined without clear internal boundaries.
- Imports of private implementation, leaked representations and cycles across intended module boundaries.
- Execution-context boundaries across processes, threads, client/server, sandboxes and real-time loops.
  Inspect entry points, build targets, process and worker spawns, runtime markers and context-specific roots to establish where code executes and which work belongs there.
  Cite performance or crash fixes that moved work between contexts and review comments about work running in the wrong context.
- The same workaround, such as a guard, cast, retry or defensive copy, repeated at unrelated call sites to cope with one module's contract.
  Cite the sites and name the module they work around.
- A rising count of type escape hatches, such as `any`, unchecked casts, type-ignore comments and `unsafe` blocks, at the callers of one module.
  Count them with the language's own markers at the baseline and now, cite the sites, and treat the rise as evidence the module's types do not describe how it is used.
  For repeated workarounds or rising escape hatches, check whether the current contract can represent the required behaviour.
  A contract that already admits the behaviour may need an implementation fix.
  A contract that rules it out needs a boundary change.
- Shared mutable state, multiple writers of canonical data, and state held in scattered booleans, phases or lifecycle checks that must stay in sync.
  Flag stored or carried state that can be derived or whose differences produce identical future observable behaviour.
- More than one supported way to do one task, where callers copy whichever way they find first and every way keeps gaining callers.
- Direct dependency calls outside an existing sanctioned wrapper.
  Inspect dependency manifests, wrapper modules and existing restricted-API configuration to establish the intended interface, then trace callers and clustered casts, suppressions or repeated guards around that dependency.
  Cite the wrapper and bypass sites, and look for fix-up or revert commits, review comments or user corrections identifying the footgun.
- Hand-maintained parallel lists of the same items with no derivation or check that fails when they disagree.
- Configuration and registries that are read without validation at startup, so a bad entry fails later and far from the code that owns it.
  Inspect entry points, configuration loaders and registry builders, and cite a fix-up commit or review comment where a bad entry surfaced late.
- The same business rule, algorithm or documented policy maintained independently in several places, with a concrete change that would require coordinated updates.
- Abstractions, forwarding layers and configuration options without a current requirement, compared with a simpler design that still meets the approved requirements.
- Frequently changed files and pairs that repeatedly change together, plus non-test code files over 500 lines (matching `/garden`'s investigation signal) and extreme files over 1000 code lines (sanctioned hard cap) that mix unrelated responsibilities.
- Parallel conflict magnets that unrelated work repeatedly edits: central registries (including committed generated registries when build-time or runtime discovery is viable), root workspace or build manifests that enumerate every module explicitly when the build system supports directory or workspace globs, root barrel or umbrella re-export files (such as a root index, package facade or aggregate header re-exporting every module), central router or command switch tables, broad utilities, shared type collections, wiring files, monolithic shared fixtures or snapshots, append-only logs, and sequentially numbered files.
- Tests requiring unrelated modules or asserting implementation details rather than a public contract, plus monolithic shared test helpers (such as a global helper module, shared test config, shared base test class or global fixture bag) and cross-feature test imports that pull unrelated features into one change's test scope.
  Ask which storage, data structure or algorithm swaps would preserve the contract and which callers or tests would still break.
- Two representative planned changes (including two independent new features added in parallel), their write paths, their test scope and the shared contracts they would modify.

Collect dependency edges through the native analysis that the boundary checks reference's language research selects.
Resolve aliases, re-exports and package entry points.
Report unsupported syntax, dynamic dependencies and unresolved imports as coverage limits.
Unresolved imports do not demonstrate independence.
Prefer an existing architecture checker to another dependency engine.

For history, record revision range, rename handling and exclusions for generated files, lockfiles and broad formatting changes.
Show the supporting commits behind a finding.
Co-change is distinct from observed merge conflicts.
History may omit abandoned rebases and conflict resolutions.

## Signals that are not violations

Size, import counts, change frequency and scattered state indicate where to investigate, and the explicit state model standard in the design standards reference is proposed only with cited evidence.
They do not prove a bad boundary.
Similar-looking code is not necessarily duplicated knowledge: independently changing concepts should not be coupled merely to remove similar syntax.
Generated copies derived from one authority are not independently maintained duplication; verify their freshness instead.
A large cohesive domain owner may be sound.
A thin startup file may legitimately import many modules for wiring.
A stable domain contract may have many callers.
Co-change may reflect good cohesion, a mechanical commit or harmful coupling.
Inspect the reasons before recommending a split or consolidation.
Do not infer conflicts or prescribe services from these signals.

## Boundary rules

Name each module's responsibility, owned knowledge, public contract and private implementation.
Declare architectural policy, module and feature roots, allowed dependency directions, and convention-driven build, lint and test scopes in the design document, linking to existing authoritative commands rather than duplicating them.
Do not hand-maintain a parallel list of every module's reverse dependents in Markdown prose when the stack's native package or import graph can derive them, because hand-synced dependency tables drift and become shared edit targets.
Identify cross-module protocols such as shared schemas, message types, API contracts and fixture contracts, and record only the explicit protocol boundaries and dynamic or indirect edges that static import analysis cannot see.
Recommend a separately owned protocol module when the contract changes independently of its producers and consumers, and do not split merely to create another layer.
Keep module roots, feature-owned test conventions, and protocol declarations authoritative for validation selection, with unresolved or dynamic edges recorded as limits rather than assumed independence.
Structure tests to mirror module boundaries: keep each feature's tests owned by that feature (colocated inside its folder or package, or in a matching mirrored test root or sibling test target where the stack separates production and test code), separate fast per-feature suites from slow cross-cutting integration or end-to-end suites, and isolate shared test helpers behind narrow contracts so a change in one feature runs only that feature's tests and its real dependents.
Review two representative changes (including two independent new features added in parallel) for validation scope as well as write scope: a new feature should run its own feature-owned tests without editing a central test map, a local implementation change should validate its owning module and real dependents, and a protocol change must include every dependent's tests.
Hand the module roots, feature conventions and protocol boundaries to `/verification` for convention-driven test selection and proof, without starting that skill or maintaining a second hand-synced dependency map.
Define allowed dependency direction and the scope of forbidden imports and cycles.
Where shared state or duplicate values create drift, ask what minimum state must cross each boundary or survive each execution point.
Where equivalent paths, identifiers, URLs, configs or keys cause inconsistent behaviour, normalise once at entry and use one canonical form internally.
If the contract cannot define a canonical form, record why.
For each proposed boundary, state which guarantees types, schemas or import rules enforce before execution and which need a runtime parser or startup validation.
When verification cost grows out of proportion to the risk, propose simplifying the design or narrowing shared state before adding checks.
Callers use the public interface and do not depend on private storage or representation.
Private implementation may span files without exposing additional public entry points.
Keep startup focused on assembly and put behaviour with its domain owner.
Remove unnecessary shared write targets before serializing work.
For greenfield projects, technical-layer repos (such as `controllers/`/`services/`/`models/`, `components/`/`utils/` or `handlers/`/`repositories/`), or any shared registry, workspace manifest list or hand-synced list, propose the boundary checks reference's layout convention: self-contained feature folders or packages with feature-owned tests, one public entry point enforced by compiler visibility or import rules, cross-feature isolation, and zero-conflict compile-time, build-time or runtime discovery (falling back to a committed generated registry only when the stack requires checked-in generated files).
Where sharing is real, enforce one writer and sequence unavoidable shared edits.
When a proven check replaces a written boundary rule, delete the duplicated prose and replace it with a link to the enforcing check configuration.
For an existing oversized mixed-responsibility file (over 500 lines as an investigation signal, or above the 1000-code-line cap), propose both the mechanical length cap with a per-file high-water-mark ratchet and a concrete split blueprint (target private files or modules, narrow public contract, caller migration order, and removal condition) for the user to select as a separate refactor.
Startup validation is a candidate where the audit cites configuration or a registry read without validation: the product validates both when it starts, and the failure names the owner of the bad entry.
Report it as a product change for the user to select, because no skill writes product code.

Review two representative changes against proposed boundaries, including two independent new features added in parallel.
For example, a pricing-policy change and a notification-template change should remain inside their owners when the public contracts still suffice, and adding two new features should touch zero existing tracked files outside unavoidable protocol contracts.
Check whether either also changes a shared type, workspace manifest, root barrel or umbrella module, registry, test map or data representation.
Compare declared paths and contract changes, then review semantic dependencies even when paths are disjoint.
A script reports overlap evidence but cannot prove independence or predict every conflict.
Fewer unrelated shared edits are an expected benefit, not a measured reduction until actual evidence exists.

Record each proposed boundary's project-specific reason, rung, trust tier, source, scope, enforcement and exception policy.
For an execution context, identify its roots and the work reserved for it before proposing an import-graph restriction.
For a bypassed wrapper, prefer eliminating the footgun; when detection is the highest workable rung, propose a native restricted-API rule whose diagnostic names the sanctioned wrapper.
If no wrapper exists, report the Eliminate-rung product change instead of building it.
Route repeated mistake evidence to `/verification correct`, subject to its two-occurrence threshold; suggest the skill rather than invoking it automatically.
Reuse existing design decisions and the design standards reference's sources rather than duplicating their rules.
Present evidenced candidates and alternatives for selection before applying changes.
Verification requires representative allowed and forbidden imports and compatible public behaviour, not file-count targets.
Use rule-proof, as the boundary checks reference describes, for a clean public-import control and independent private, alias or equivalent resolution bypass and cycle violations with the selected native check.
The Python equivalent-resolution fixture exercises an intermediate public-looking bridge to private implementation; proof does not establish every possible re-export or dynamic dependency.
Maintain these coverage limits alongside the rule evidence.
