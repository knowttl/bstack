const planDigests = '\nDigests use SHA-256 of UTF-8 JSON: recursively sort object keys, preserve array order, encode keys and primitive values with JSON.stringify and omit whitespace between tokens. Hash the complete findings object for findingsDigest; omit only the top-level planDigest when hashing each plan. Creation changeSetDigest equals the referenced change set\'s planDigest.'

export const commands: Record<string, { module: string; options: string[]; help: string }> = {
  'docs check': {
    module: './commands/docs-check.ts',
    options: ['contract'],
    help: 'Check registered document paths, local Markdown links and supported glossary structures without writes.\nUsage: {entry} docs check --repo <path> [--contract <repo-relative-file>] [--json]\nDefaults to .bstack/project.json. Register glossary context and format on documents; markdown-bold and markdown-table are supported. Unsupported formats report coverage limits. Duplicate terms fail only within one context.'
  },
  'docs generate': {
    module: './commands/docs-generate.ts',
    options: ['contract', 'check'],
    help: 'Compare registered generated sections or render proposed documents in scratch.\nUsage: {entry} docs generate --repo <path> [--contract <repo-relative-file>] [--check] [--json]\nGenerator IDs identify markers in outputPaths; stdout is the exact section body. Without --check, review scratch proposals and apply through a selected change set with apply --plan <file>.'
  },
  'contract validate': {
    module: './commands/contract.ts',
    options: ['contract'],
    help: 'Validate project source pointers, scopes and leaf commands without execution.\nUsage: {entry} contract validate --repo <path> [--contract <repo-relative-file>] [--json]\nDefaults to .bstack/project.json; input follows schemas/project.schema.json. Unsupported config formats need a reviewed standalone contract.'
  },
  'evidence collect': {
    module: './commands/evidence.ts',
    options: ['contract', 'base', 'previous-contract', 'portable'],
    help: 'Collect the live Git change inventory and save a document assessment skeleton to scratch.\nUsage: {entry} evidence collect --repo <path> --base <ref> [--contract <repo-relative-file>] [--previous-contract <base-policy-path>] [--portable <repo-relative-assessment>] [--json]\nPrevious policy defaults to .bstack/project.json at the base; custom prior authority requires --previous-contract. Portable review requires committed implementation and excludes only the selected record from inventory. Use --base empty before the first commit. An unavailable base blocks comparison. Renames map both paths through case-sensitive scopes. Collection is not semantic assessment or readiness validation.'
  },
  'evidence validate': {
    module: './commands/evidence-validate.ts',
    options: ['contract', 'base', 'assessment', 'previous-contract'],
    help: 'Validate live change coverage, substantive review freshness and captured required checks.\nUsage: {entry} evidence validate --repo <path> --base <ref> --assessment <file> [--contract <repo-relative-file>] [--previous-contract <base-policy-path>] [--json]\nPrevious policy defaults to .bstack/project.json at the base; custom prior authority requires --previous-contract. Assessment follows schemas/evidence.schema.json. Returns the current review fingerprint; review must bind it explicitly. Missing prior policy, decisions or checks block completion. Structural validation cannot prove semantic correctness.'
  },
  sweep: {
    module: './commands/sweep.ts',
    options: ['contract'],
    help: 'List what drifted across registered documents, generated sections, verification kits, formal verification suites and AGENTS.md pointers without writes.\nUsage: {entry} sweep --repo <path> [--contract <repo-relative-file>] [--json]\nEach problem names the skill mode that fixes it in its fix field: broken links and glossary structure by the document\'s owner, generated sections by /maintenance, registration by /maintenance create, kit drift by /verification maintain, formal-* suite drift by /formal-verification maintain (including source paths changed since a property\'s sync commit and a sync commit the repo no longer has), broken AGENTS.md links by /agents-md. A suite whose pinned tool file is missing is reported as a coverage limit, because it is unproven and not drifted. Code changes or document age alone never fail sweep. The skill also reviews every registered document against the whole current repo. Fails on reported problems; fixes nothing.'
  },
  'plan check': {
    module: './commands/plan-check.ts',
    options: ['plan'],
    help: 'Check a scratch plan record for units with no evidence, user-facing units with no kit feature when the project has a verification kit, core-on-non-core dependencies, user-facing spikes, oversized units, dependency cycles and design citations that no longer resolve, without writes.\nUsage: {entry} plan check --repo <path>|--workspace <path> --plan <file> [--json]\nPlan follows schemas/plan.json. Each unit lists the check or kit feature that proves it and its design citations, which use the location and exact-byte state of cite-check. A unit marked userFacing must name a kit-feature evidence entry when .agents/skills holds a verify-<app> kit. Fails with unit-no-evidence, unit-no-kit-feature, core-depends-on-non-core, spike-user-facing, unit-too-large, unknown-dependency, dependency-cycle or the cite-check citation codes. A passing check returns the units in dependency order. It does not judge whether a citation supports the unit or whether the evidence exists yet.'
  },
  'plan render': {
    module: './commands/plan-render.ts',
    options: ['plan', 'out'],
    help: 'Validate a scratch plan record with plan check and render the structured Markdown plan document in exact dependency order without target writes.\nUsage: {entry} plan render --repo <path>|--workspace <path> --plan <file> [--out <scratch-file>] [--json]\nEmits exact sweep-compatible Design: `path:line` lines, Build order, optional Files to touch, Verify command, Estimated lines, Out of scope, Done when, Evidence and removal condition.'
  },
  'prepare-apply': {
    module: './commands/prepare-apply.ts',
    options: ['file', 'from', 'pointer', 'out'],
    help: 'Build schema-valid findings.json and change-set.json in scratch with exact canonical-JSON SHA-256 digests ready for apply --dry-run, without target writes.\nUsage: {entry} prepare-apply --repo <path>|--workspace <path> --file <target-relative-path> --from <scratch-file> [--pointer <agents-line>] --out <scratch-directory> [--json]'
  },
  'design check': {
    module: './commands/design-check.ts',
    options: ['design', 'principles', 'require-approved'],
    help: 'Check a design document against the /plan contract invariants and privacy hygiene without writes.\nUsage: {entry} design check --repo <path>|--workspace <path> --design <target-relative-file> [--principles <file>] [--require-approved] [--json]\nRequires Status: and Target: header lines, the Summary with Open decisions, Story map, Non-functional requirements, How it works with Parts and When it fails, Build stages, Left to the builder and Out of scope sections in any order, at least one Core story with User-facing: yes/no, unique US-N, AC-N.M and NFR-N IDs, a valid Check: (assert, ask, judge or manual) on every Core acceptance case, each Core case in exactly one stage, non-empty Parts, When it fails, Left to the builder and Out of scope sections, and a Stage 1 live check. Non-functional requirements may say None. Fails on Status: Approved with open decisions, placeholders outside code, home paths, .ts.net hosts and concrete RFC1918 host IPs; CIDR ranges pass. --require-approved also requires Status: Approved and no open decisions. Principles resolve from --principles, then BSTACK_DESIGN_PRINCIPLES, then the target\'s PRINCIPLES.md, legacy CODING_STANDARDS.md or AGENTS.md, then built-in defaults; a missing or traversing configured path fails.'
  },
  'rule-proof': {
    module: './commands/rule-proof.ts',
    options: ['check-plan', 'check-id', 'valid', 'violation', 'expect', 'replacement', 'no-replacement'],
    help: 'Prove a selected native check against disposable valid and violation copies.\nUsage: {entry} rule-proof --repo <path> --check-plan <file> --check-id <id> --valid <dir> --violation <dir> --expect <text> --replacement <text>|--no-replacement <reason> [--json]\nUses schemas/check-plan.json. The violation must exit nonzero with output that contains both --expect and --replacement, the file, type or function its diagnostic tells the reader to use instead. Pass --no-replacement <reason> instead only when nothing replaces the violating code; the reason is saved in the proof and reported as a limitation. Passing both or neither is a usage error. Prepare native dependencies in each source fixture first. Unavailable tools or a failed clean control are blocked. Evidence is saved in scratch.'
  },
  'baseline check': {
    module: './commands/baseline.ts',
    options: ['baseline', 'violations', 'refresh', 'finding', 'findings', 'entry'],
    help: 'Check visible temporary debt and reject new or fixed entries.\nUsage: {entry} baseline check --repo <path> --baseline <repo-relative-file> --violations <file> [--refresh [--finding <id> --findings <file> --entry <file>]] [--json]\nBaseline follows schemas/baseline.schema.json; violations are an array of rule/path/key objects. Refresh removes fixed entries. Adding one entry requires a selected unresolved debt finding in its scope. A failing refresh writes nothing.'
  },
  'project create': {
    module: './commands/project.ts',
    options: ['plan', 'dry-run'],
    help: 'Create or resume the approved minimal project.\nUsage: {entry} project create --workspace <existing-directory> --plan <file> [--dry-run] [--json]\nPlan follows schemas/project-create.json and references a reviewed change set. The plan describes the one-command tool setup in toolSetup, or sets it to "declined" when the owner declines it. Creation refuses a setup that is incomplete, differs from what mise scaffold renders or fails the declared mise check. Dry run builds only in scratch. Repeat the unchanged plan to recover directory, file and Git creation. Failed setup or journey keeps the project unverified.' + planDigests
  },
  'probe record': {
    module: './commands/probe.ts',
    options: ['name', 'phase', 'spec', 'approved-by-user', 'command'],
    help: 'Capture a live call in scratch.\nUsage: {entry} probe record --repo <path> --name <n> --phase before|after --spec <file> [--approved-by-user] [--json] -- <executable> [args...]\nDescriptor follows schemas/probe-spec.json. Side effects require approval for each call. Unavailable calls remain unverified.'
  },
  'probe compare': {
    module: './commands/probe.ts',
    options: ['name', 'before', 'after'],
    help: 'Require a successful matching live probe pair for an outside dependency.\nUsage: {entry} probe compare --repo <path> --name <n> --before <run-id> --after <run-id> [--json]\nMissing, mismatched, unsuccessful or stale evidence cannot pass.'
  },
  'run-checks': {
    module: './commands/run-checks.ts',
    options: ['plan', 'phase', 'prior-run'],
    help: 'Capture declared checks and user outcome coverage in scratch.\nUsage: {entry} run-checks --repo <path> --plan <file> [--phase before|after] [--prior-run <id>] [--json]\nPhase defaults to after. Plans follow schemas/check-plan.json. Bug fixes and refactors require an original-state before capture. Outside dependencies also require probe record and probe compare.'
  },
  apply: {
    module: './commands/apply.ts',
    options: ['plan', 'dry-run', 'approved-fingerprint'],
    help: 'Apply or resume a reviewed change set with recoverable originals.\nUsage: {entry} apply --repo <path>|--workspace <path> --plan <file> [--dry-run] [--approved-fingerprint <planDigest>] [--json]\nPlan follows schemas/change-set.schema.json. --dry-run previews exact bytes without writes. Assessment writes require --approved-fingerprint matching the preview planDigest; that value must come from the owner\'s approval reply for the exact preview, never from the agent\'s own approval. Repeating a plan resumes its digest-bound run and still requires the approved fingerprint for assessment writes.' + planDigests
  },
  'state show': {
    module: './commands/state.ts',
    options: ['run'],
    help: 'Inspect actual pending, applied and conflicting edits without writes.\nUsage: {entry} state show --repo <path>|--workspace <path> --run <id> [--json]'
  },
  'findings validate': {
    module: './commands/findings.ts',
    options: ['findings'],
    help: 'Validate findings and assess current readiness without writes.\nUsage: {entry} findings validate --repo <path>|--workspace <path> --findings <file> [--json]'
  },
  inspect: {
    module: './commands/inspect.ts',
    options: [],
    help: 'Inspect starting Git state, manifests and prerequisite versions without writes.\nUsage: {entry} inspect --repo <path> [--json]'
  },
  inventory: {
    module: './commands/inventory.ts',
    options: [],
    help: 'Discover document sources and scoped instructions without writes.\nUsage: {entry} inventory --repo <path>|--workspace <path> [--json]\nAbsent document kinds are reported without failure. Instruction consolidation is a candidate requiring review.'
  },
  'instructions measure': {
    module: './commands/instructions-measure.ts',
    options: [],
    help: 'Measure the size of the instructions an agent loads in this repo without writes.\nUsage: {entry} instructions measure --repo <path>|--workspace <path> [--json]\nReports bytes, lines and approximate tokens (bytes divided by four, rounded up) for each AGENTS.md and CLAUDE.md file, each file a CLAUDE.md imports with @path (up to five hops, inside the repo only, skipping fenced and inline code) and the description of each model-invocable skill under .claude/skills and .agents/skills, with a total that counts every file once. CLAUDE.local.md and skills with disable-model-invocation: true are not measured. Paths matching instructions.exclude in .bstack/project.json, such as fixture trees, are left out of this command and of inventory. The total bytes are the value instructions.baseline.bytes records for the bstack-check --docs-only growth gate.'
  },
  history: {
    module: './commands/history.ts',
    options: [],
    help: 'Summarise the fix and revert commits in this repo\'s Git history without writes.\nUsage: {entry} history --repo <path> [--json]\nReturns the count of commits reachable from HEAD, the counts of fix and revert commits and up to 20 recent ones with their files. Unreadable Git history is a pass with a limitation.'
  },
  scorecard: {
    module: './commands/scorecard.ts',
    options: ['contract'],
    help: 'Report, per lock-down principle, the highest rung this repo records and whether it is proven, without writes.\nUsage: {entry} scorecard --repo <path> [--contract <repo-relative-file>] [--json]\nReads the constraint ledger at .bstack/constraints.json, which follows schemas/constraints.schema.json, and the checks registered in the project contract, .bstack/project.json by default. The principles are conventional structure and co-location, hard boundaries enforced by dependency graphs, types and structure that make illegal states unrepresentable, lint rules and CI that ban footguns, and early helpful rejection. The rungs, highest first, are eliminate, detect, encode and review. A rung is proven when a constraint on it names a check the contract registers. A repo with no ledger is a pass with every rung null and a limitation. The output is a summary, never the ledger entries; bstack-check --docs-only validates the ledger.'
  },
  measure: {
    module: './commands/measure.ts',
    options: ['range', 'since', 'exclusions'],
    help: 'Collect endpoint file sizes, line counts, current-lifetime history signals and repeated patch hotspots without writes.\nUsage: {entry} measure --repo <path> [--range <base>..<head>|<head>] [--since <duration-or-date>] [--exclusions <file>] [--json]\nRequires --range, --since or both; --since without --range defaults to HEAD and accepts compact durations such as 7d, 2w or 24h as well as Git date expressions. Only files present at the endpoint are measured, following renames back to their addition. patchHotspots and patchAreas rank files and directories with two or more patch commits (fix, hotfix, bugfix, patch or revert prefixes). Exclusions follow schemas/measure-exclusions.json. A commit that changes more than 100 measured paths adds no co-change pairs and is named in the limitations. Signals do not establish violations or merge conflicts.'
  },
  overlap: {
    module: './commands/overlap.ts',
    options: ['plans'],
    help: 'Compare declared write paths and changing contracts without writes.\nUsage: {entry} overlap --repo <path>|--workspace <path> --plans <file> <file> [--json]\nPlans follow schemas/overlap-plan.json. Paths are case-sensitive and repo-relative, using /, * and ? within segments, and ** for zero or more segments. Unsupported glob syntax fails. Intersections include planned new files. Disjoint paths do not prove independence.'
  },
  'cite-check': {
    module: './commands/cite-check.ts',
    options: ['report'],
    help: 'Check file citation locations and exact-byte freshness without writes.\nUsage: {entry} cite-check --repo <path>|--workspace <path> --report <file> [--json]\nReport follows schemas/research-report.json. Web URL/date records are validated without fetching sources.'
  },
  scan: {
    module: './commands/garden-scan.ts',
    options: ['extra-signals', 'since'],
    help: 'Mine this repo for recurring weeds and cluster the ones seen twice or more, without writes.\nUsage: {entry} scan --repo <path> [--since <duration-or-date>] [--extra-signals <file>] [--json]\nMines revert commits, repeated patch-churn code files (two or more fix, hotfix, bugfix, patch or revert commits), workaround and to-do comment markers, skipped tests, files over 500 lines and code files no test file names. --since limits git history mining (reverts and patch-churn) to a time window such as 7d or 2026-12-16. --extra-signals merges {"findings":[{"class","ref","note"}]} from outside the repo, dropping any class and ref already found locally. Each class seen twice or more becomes a cluster with its count, routing target, up to 10 cited path:line or commit:<sha> refs and a bounded PR unit; the rest are listed below threshold, with reverts, patch-churn, landed exceptions and boundary violations flagged high severity. data.status is no-action when nothing recurs.'
  },
  transcripts: {
    module: './commands/transcripts.ts',
    options: [],
    help: 'Digest this project\'s local Claude Code and Codex transcripts into scratch without changing them.\nUsage: {entry} transcripts --repo <path> [--json]\nReads transcripts read-only from CLAUDE_CONFIG_DIR (default ~/.claude) and CODEX_HOME (default ~/.codex). A session belongs to the project when its launch directory is the repo or inside it. Each matched session gets one digest file in scratch holding only user and assistant text, each turn cut at 2000 characters, readable by its owner only. Returns the digest paths, newest session first, with each start time, turn count and opening prompt. A session still being written can end in a partial line, which is skipped and counted. No match is a pass with a limitation, never a reason to infer prior context.'
  },
  'vision-board build': {
    module: './commands/vision-board-build.ts',
    options: ['draft', 'proposals'],
    help: 'Build a revision-bound VISION review board in scratch.\nUsage: {entry} vision-board build --repo <path>|--workspace <path> --draft <file> --proposals <file> [--json]\nDraft is UTF-8 Markdown. Proposals follow schemas/vision-proposals.json and name its exact SHA-256.'
  },
  'vision-board launch': {
    module: './commands/vision-board-launch.ts',
    options: ['board'],
    help: 'Open the pinned board runtime, preserving the scratch draft.\nUsage: {entry} vision-board launch --repo <path>|--workspace <path> --board <scratch-board.html> [--json]\nRead runtimeOutput and run the returned listener in the terminal for author feedback.'
  },
  'vision-board verdicts': {
    module: './commands/vision-board-verdicts.ts',
    options: ['board', 'input', 'draft'],
    help: 'Validate a complete review round and save the agent-revised draft in new scratch.\nUsage: {entry} vision-board verdicts --repo <path>|--workspace <path> --board <scratch-board.html> --input <round.json> --draft <revised.md> [--json]\nInput follows schemas/vision-verdicts.json. Previous draft and reasoning remain available. The resulting draft still needs explicit author approval.'
  },
  'contract-test': {
    module: './commands/contract-test.ts',
    options: ['input', 'schema'],
    help: 'Validate shared schema and joining-ID contracts without writes.\nUsage: {entry} contract-test --repo <path>|--workspace <path> --input <file> [--schema <file>] [--json]\n--schema selects a schema definition for subset validation tests.'
  },
  'kit scaffold': {
    module: './commands/kit-scaffold.ts',
    options: ['plan', 'update'],
    help: 'Render the selected verification kit as a reviewable change set in scratch.\nUsage: {entry} kit scaffold --repo <path> --plan <file> [--update] [--json]\nPlan follows schemas/kit-plan.json. Returns the change set path, its planDigest and the exact diff. Without --update, existing kit files are never overwritten. With --update, the change set also replaces kit files that differ from the plan, creates missing ones and deletes feature files the plan no longer lists; when nothing differs it returns no change set. Review with apply --dry-run, then apply the unchanged change set.'
  },
  'kit check': {
    module: './commands/kit-check.ts',
    options: ['app', 'input'],
    help: 'Check an applied verification kit for drift and its test map without running the product or writing to the repo.\nUsage: {entry} kit check --repo <path> --app <name> [--input <trusted-observations.json>] [--json]\nNative validation requires trusted runner observations outside the repo via --input. Fails with one problem per drifted file, missing file, orphan feature file, missing AGENTS.md pointer or feature source path that matches no file: file-drift, file-missing, orphan-feature-file, pointer-missing, source-path-missing. It compares the kit with what kit.json renders and with the repo, and does not judge whether the feature files are true; drive them with kit prove. A kit with a selective test map (required at 5 minutes or more, optional below) also fails with map-gap for each source file no map entry covers, and runs the tests selected for the seeded-fault file in a scratch copy: they must pass clean and fail with the fault (seeded-fault-control-failed, seeded-fault-missed, seeded-fault-invalid).'
  },
  'mise check': {
    module: './commands/mise-check.ts',
    options: ['declared'],
    help: 'Assess an existing repo\'s mise configuration against its native manifests without starting mise or writing.\nUsage: {entry} mise check --repo <path> [--declared] [--json]\nA repo is declared when its committed bin/mise is the script mise generate install-script writes, or when --declared is passed for a project that must follow the tool setup standard. A declared repo also fails with bootstrap-missing, bootstrap-invalid, config-missing, lock-missing, lock-checksum-missing, tool-undeclared, outside-profile and committed additional-config, and its record carries adoption declared. Every other repo keeps the optional rules below. Reports state absent with exit 0 when the repo root has no mise.toml. Otherwise returns the assessment record of schemas/mise-assessment.schema.json: the pins, the validate, lint and test tasks, the exact-byte digest of every input and one finding per problem. Errors fail with manifest-conflict, pin-drift, pin-incompatible, pin-inexact, lock-drift, task-drift, task-native-missing, native-requires-mise or config-unreadable. Notices never fail and are only in the JSON findings: declaration-missing, unsourced-pin, constraint-unreadable, outside-profile and additional-config. Declared repos also report lock-checksum-unavailable as a notice. Input bytes are hashed before and after the read and a change blocks with changed-input. It never runs mise, installs tools or grants trust.'
  },
  'mise scaffold': {
    module: './commands/mise-scaffold.ts',
    options: ['plan'],
    help: 'Render the optional mise.toml the owner asked for as a reviewable create-only change set in scratch, without target writes.\nUsage: {entry} mise scaffold --repo <path>|--workspace <path> --plan <file> [--json]\nPlan follows schemas/mise-plan.json and names tools and native task commands. A tool takes its exact native declaration; supply a version only when the manifests give no exact one. --repo returns the change set path, its planDigest and the exact diff for apply. --workspace returns only the rendered content, for a scaffold that project create will write. There an optional setup object with prerequisites, libraries and quickCheck also returns scripts/setup.sh, scripts/with-tools.sh and a README section as data.setup. An identical mise.toml returns outcome unchanged with no change set. Any other mise configuration blocks with mise-config-exists. Fails without a change set on version-required, every mise check error and the notices outside-profile, additional-config and constraint-unreadable. It never starts mise.'
  },
  'kit select': {
    module: './commands/kit-select.ts',
    options: ['app', 'base'],
    help: 'List the test commands a change needs from the kit\'s test map, without running them or writing.\nUsage: {entry} kit select --repo <path> --app <name> --base <ref> [--json]\nChanged files are those since the merge base with --base, including uncommitted and untracked files. Supports {feature} segment templates in map sources and test commands so new feature folders map automatically without editing kit.json. Returns the core suite plus the tests mapped to the changed source files, or the full suite when any changed source file is unmapped or the kit has no selective map.'
  },
  'kit prove': {
    module: './commands/kit-prove.ts',
    options: ['app', 'feature'],
    help: 'Run the applied kit end to end once: launch, doctor, drive one feature, capture evidence, clean up and confirm the evidence survived.\nUsage: {entry} kit prove --repo <path> --app <name> --feature <id> [--json]\nReads .agents/skills/verify-<name>/kit.json. Cleanup stops only the process the proof started. A failed proof still cleans up and keeps its evidence.'
  },
  'formal scaffold': {
    module: './commands/formal-scaffold.ts',
    options: ['plan', 'update'],
    help: 'Render the selected formal verification suite as a reviewable change set in scratch.\nUsage: {entry} formal scaffold --repo <path> --plan <file> [--update] [--json]\nPlan follows schemas/formal-plan.json. Returns the change set path, its planDigest and the exact diff. Rejects a plan whose model step cites no atomic code step, cites code outside the property\'s source paths or cites a line that does not exist. Without --update, existing suite files are never overwritten. With --update, the change set also replaces suite files that differ from the plan, creates missing ones and deletes property and model files the plan no longer lists; when nothing differs it returns no change set. Review with apply --dry-run, then apply the unchanged change set.'
  },
  'formal chart': {
    module: './commands/formal-chart.ts',
    options: ['suite', 'property', 'view'],
    help: 'Check suite drift and its pinned tool, then run the pinned Everystate checker through the vendored chart compiler and write a local Mermaid chart and Markdown report under the suite evidence directory.\nUsage: {entry} formal chart --repo <path> --suite <target> --property <id> [--view <path>] [--json]\nRequires a property command that runs the suite\'s pinned tool directly with one suite .tla file and explicit -config .cfg file; Java TLC, Kani and wrapper commands are blocked with chart-recipe-unsupported. Uses no Java and never installs tools. A missing tool is blocked and unproven, and a tool that differs from its pin fails. A .cfg that declares SYMMETRY with a temporal property is refused by formal scaffold, check and chart with symmetry-with-temporal-property. --view is an executable local module outside the maintained suite. Model violations return failed with evidence paths; harness errors return blocked. Large passing models may produce no chart. Default output is Mermaid text, never a remote renderer.\nExample: {entry} formal chart --repo . --suite charge-once --property charge-once\nExample: {entry} formal chart --repo . --suite charge-once --property charge-once --view /tmp/view.mjs --json'
  },
  'formal check': {
    module: './commands/formal-check.ts',
    options: ['suite', 'sync-commit'],
    help: 'Check an applied formal verification suite for drift without running the model checker or writing.\nUsage: {entry} formal check --repo <path> --suite <name> [--sync-commit <sha>] [--json]\nFails with one problem per finding: file-drift, file-missing, source-paths-missing, table-drift, orphan-property-file, orphan-model-file, pointer-missing, source-path-missing, step-code-missing, design-citation problems, source-changed-since-sync, sync-commit-missing and tool-hash-mismatch. A missing tool file is blocked as tool-missing: the properties are unproven, never passing. It compares the suite with what suite.json renders, with the repo and with the pinned tool file\'s sha256, and does not judge whether a model is true; rerun every property check for that.\nA property records the commit its model was last confirmed at as syncCommit. source-changed-since-sync means its source paths differ between that commit and HEAD, which a change already on the base branch causes without the gate or the model check noticing. sync-commit-missing means the commit is absent or no longer in the repo, as after a rebase or squash; drift is then checked from the last commit that changed the suite, and the problem says so. Both route to maintain and neither fails the maintained check command. --sync-commit <sha> checks every property against that commit in place of the recorded ones, so maintain can prove a commit passes before it records it.'
  },
  'comment-check generate': {
    module: './commands/comment-check.ts',
    options: ['language', 'strict'],
    help: 'Generate a comment-ban checker that uses the target language\'s own tokenizer, in scratch.\nUsage: {entry} comment-check generate --repo <path> --language python|go|typescript [--strict] [--json]\nThe checker is self-contained, runs without bstack and fails on every prose comment. Rule-specific machine directives and license headers are exempt; pass --strict to also reject public API doc comments and linked external constraints (the no-comments policy). --baseline <file> accepts temporary debt entries and --list prints the current violations as rule/path/key objects. Propose it as a selected create edit and wire it into the maintained check command.'
  }
}
