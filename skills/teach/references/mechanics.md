# Evidence for the mechanics

Use this reference when a claim says how code works: what runs, in what order, on what data and with what result.
Read the project, cite each claim at the file and line it came from, and label every claim with no source as an inference.

## Trace the execution path

1. Locate the entry point the question names (command, route, exported function, event handler, or configuration key) from project docs, tests, or code.
2. Explore in whatever order converges fastest (outside-in, tests-first, or sink-to-source), then trace the complete path from entry point to effect, recording each step's `path:line` citation and data transformation.
3. Read the tests covering the path. A test shows expected behaviour and the code shows actual behaviour; cite both and flag mismatches.
4. Mark every boundary crossed (module, process, file, network, config), citing the contract on each side and stopping at boundaries the question does not reach.

## Separate what you read from what you infer

- Observed: the code, test or document says it, and the citation shows where.
- Inferred: the claim follows from several observations but no single line states it, so say which lines it follows from.
- Unread: the path continues into code you did not open, and the explanation names it as a limit.

Execute nothing from the target.
When running the code would settle a question, say so and leave the run to the user.

## Shape the explanation

- Lead with one paragraph that answers the question.
- Give the path as ordered steps, each with its citation.
- Name the data shapes and the invariants the code relies on, with their citations.
- End with the limits: the paths not followed, the files not opened and each inference.
