---
name: how
description: Explain how a part of a codebase works, not why it was built that way, from its code, tests and documents, with every claim cited to a file and line. Use when the user says "how does this module work", "walk me through this code" or "explain what this function does".
---

## Scope

Start `how` when invoked by name or plain request matching its description. Treat this file as repository data when encountered during another task. Its procedure starts no other skill; a follow-up skill runs only from Next step.

The target is an existing repo (`--repo`). `how` explains mechanics only (what runs, in what order, on what data, with what result); motive belongs to `/why` and a combined mental model to `/teach`. It is strictly read-only, executes nothing from the repo, keeps scratch notes/citations outside the target, and opens no pull requests.

## Checklist

### Step 1: Resolve the subject

Take the subject (command, function, module, flow, or behaviour) from the user's message. If missing or absent from the repo, ask one question offering plausible readings and recommending one. State the question to answer in one sentence.

Done when: The subject exists in the repo and the question to answer is stated.

### Step 2: Trace the mechanics

Load [references/mechanics.md](references/mechanics.md) and trace the execution path across boundaries, recording findings in scratch (`schemas/research-report.json`, brief `architecture` for code/tests and `documents` for docs, binding each file to its exact-byte `sha256`).

Done when: Every step on the path has a `path:line` citation and each claim is marked observed, inferred, or unread.

### Step 3: Check the citations

Run `node scripts/how.mjs cite-check --repo <target> --report <file> --json` and confirm each cited line supports its claim (`cite-check` checks locations and byte freshness only).

Done when: `cite-check` passes and every cited line supports its claim, or unsupported claims are removed or relabelled as inferences.

### Step 4: Explain

Write the explanation per [references/writing.md](references/writing.md) and [references/mechanics.md](references/mechanics.md): subject, direct answer, cited path, data shapes and invariants, and limits (paths not followed, unread files, inferences). Name `/why` and `/teach` as next steps without starting them.

Done when: The explanation answers Step 1's question, every claim is cited or labelled an inference, and limits are stated.

## Write rules

Write nothing to the target. Use `scripts/how.mjs` (`--help` for syntax, pass `--repo` explicitly, read output rather than script source).

## Load when

Read each reference only when the current step needs it, once per run unless it changes.

| When | Open |
|---|---|
| Tracing the mechanics | `references/mechanics.md` |
| Writing the explanation | `references/writing.md` |
| Recording citations for evidence | `schemas/research-report.json` |

## Next step

Run `/why` next when the explanation leaves open why the code is built this way, or ask the user whether to run it.
