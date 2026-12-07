# Builder check

The author of a design cannot see what it leaves out.
The builder check puts a reader who has never talked to the author in front of the draft and asks where a builder would have to guess, before the user approves it.

## Run the check

1. Use a fresh reader that sees only the prompt and the files below, such as a read-only subagent where the host supports one.
   Without one, report the builder check as blocked by the missing fresh-reader prerequisite and stop before approval.
2. Give the reader the draft design, any principles file resolved in Step 1 that lives in the target, and each of `VISION.md`, the glossary and `DESIGN.md` that exists.
   It reads those files only, edits nothing and asks nobody.
3. Fill in the prompt and send it:

```
You are a talented software engineer. You've been handed a design document
and asked to build what it describes. You will not be able to talk to the
person who wrote it.

Read [DESIGN_PATH], and then [OTHER_INPUT_PATHS].

Report only the places where you would have to guess and a wrong guess would
matter: an acceptance case you could not turn into a check, a target with no
measure, a stage that builds one layer instead of a slice that runs end to
end, a failure with no stated behaviour, or two sections that contradict
each other. For each, give the question, the section it concerns and why the
answer changes what you would build. Rank them by importance.

Skip anything the document leaves to the builder or puts out of scope, and
anything you could reasonably decide yourself. Skip nitpicks about wording.

If nothing important is left, say "nothing important left".
```

On the short design-note path run one pass.
On the full path, after updating the draft, run at most one more pass with a new fresh reader on the updated draft.

## Triage the findings

Sort every finding into one pile before the user sees any of it.

| Pile | Meaning | Action |
|---|---|---|
| Answered | Another input or a settled decision already answers it | Make the draft say it plainly and cite the source |
| Defaulted | A sensible default settles it without changing a story, part, stage or target | Write the default into the draft, usually under Left to the builder |
| Owner | Two plausible answers would change a story, part, stage or target | Ask the user |

Ask the Owner pile in one round, ranked as the reader ranked it, with a recommended answer and its trade-off for each.
A question an experiment can answer is not asked: record it as an open spike, or recommend `/prototype` as Step 2 describes.
An answer the user gives becomes a settled decision in the draft, and a question the user leaves open stays under Open decisions, which keeps the design a draft.

## Report the result

Say how many findings the reader raised, how many landed in each pile and how many went to the user.
When the reader found nothing important left, say so instead of inventing questions.
