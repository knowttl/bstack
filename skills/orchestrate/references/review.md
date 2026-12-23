# Review a change

Review a finished change from its own branch, in a fresh session, and show where it breaks.
Block the change only on breakage you can show; everything else is a follow-up.

## Read the intent

Read the intent of the change and its contract or acceptance criteria before reading any code.
Treat the intent as the behaviour to check, not as proof that the change achieves it.

## Diff the change

Run your own diff of `base..head` (`git diff <base>...HEAD` compares from the merge base) instead of trusting a summary of what changed.
List the changed areas and the behaviour each one affects.

## Run the project checks

Load the project's own verification process from its instructions, development docs, verification kit or CI configuration.
Run the checks relevant to the changed areas against the head, and drive the real entry point when a check does not cover the intent.
Record each command and its result.

## Block only on shown breakage

A finding blocks only when it carries all four of these:

1. The trigger: the input or state that reaches the fault through normal supported use.
2. The concrete wrong result, compared with what the intent or contract says should happen.
3. A reproduction against the head: a failing test, a command, or exact steps that anyone can rerun.
4. A suggested fix at the layer that owns the fault.

A severe security problem, or harm to money or trading, may block on a concrete explanation of how it happens when a safe reproduction is impractical.
Everything else, including style, naming, unreached edge cases and possible improvements, is a follow-up and does not block.
When the reviewed repo has a `docs/review-blocking.md`, load it as that project's layer on top of this bar: a finding that breaches one of its requirements also blocks.
When the file is absent, this bar alone applies.

## Report

List blocking findings first, each with its trigger, wrong result, reproduction and suggested fix.
List follow-ups after them in one line each.
End each finding with a `Rung:` line naming the highest rung of the [constraint ladder](../SKILL.md#non-negotiables) that stops the whole class.
The rung never changes whether a finding blocks.
End with the checks you ran and their results, and say plainly when nothing blocks.
