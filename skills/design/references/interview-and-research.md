# Interview and research

This reference covers how `/design` sizes a request, questions the user, researches current practice and pushes back.
The grilling guide owns the shape of a question round; this file adds what is specific to feature design.

## Size the request

Pick the path before the first question and tell the user which one and why.

| Signal | Short design-note path | Full path |
|---|---|---|
| Scope | One feature in one area of an existing project | A new project, or a feature that crosses several areas |
| Approach | Settled or nearly so | Two or more plausible mechanisms |
| Cost of a wrong choice | Cheap to undo | Data loss, a public interface, security, money or a long migration |
| Unknowns | Answerable from the repo | Need current outside facts or a measurement |

On the short path ask one round of at most three questions, skip research subagents and write only the required sections.
On the full path ask rounds of up to six independent questions and run the research pass below.
Switch to the full path as soon as an answer reveals a cost or unknown from the right-hand column, and say so.
A request with no open decision at all needs no design; say so and hand control back.
Check all project-local skills under `.agents/skills/` (and `.claude/skills/` when present) before sizing so existing project workflows and constraints inform the scope.
When an idea's premise, principle alignment, or key assumptions are still unproven, recommend running `/empirical-research` before committing to `/design`.

## Restate and play back

Restate what the user said, what the cited repo shows and what is inferred, as the grilling guide describes.
After the first round, play back a short concrete scene of the finished feature working on a good day: who does what, what they see and what changes on disk or in the service.
Keep it to one paragraph so the user corrects a draft instead of writing from a blank page.

## Question rounds

Map the open choices as a tree and ask only questions whose parents are settled.
Give each question a recommended answer and the one trade-off that matters, so a single reply can accept every recommendation.
Ask about behaviour the user can observe, failure the user or caller sees, and targets with a number, before asking about mechanism.
A target without a measure, such as "fast" or "secure", is not settled until the user says how it is measured.
Record each answer as a settled decision with its reason, and each unanswered question as an open decision.

## Open decision types

Every open decision carries one type so the next session knows how it closes.

| Type | Closes when |
|---|---|
| Interview | The user answers it |
| Research | A cited, dated primary source settles it |
| Prototype | A measured experiment settles it |
| Task | Someone outside this session does a named piece of work |

## Research pass

Run research only on the full path, and only on questions whose answer changes a story, part, stage or target.
Give each read-only research subagent one brief and no write access:

1. Landscape: how comparable products or libraries solve this today.
2. Approach critique: the strongest case against the leading approach and the simpler alternative.
3. Currency: the current stable version, licence and support status of each tool the design would name.
4. Prior art: earlier attempts in this repo or its history and why they stopped.

Where the host has no subagent tool, run the briefs one at a time yourself.
Wait for every subagent to finish and fold its results in before showing the next round of questions, so the user never answers a question that research is about to change.
Tag every researched fact verified, with its primary source and the date it was checked, or unverified, and hedge unverified facts in the design.
Never state a version, limit or vendor behaviour from memory as verified.

## Compare approaches

When the mechanism is unsettled, compare two or three structurally different approaches in a short table before drilling into detail.
Give each its cost, what it makes easy, what it makes hard and its source, then recommend one.
Keep the comparison in the design's Options considered section when the choice was contested.

## Push back once

When the user's choice conflicts with the evidence or the principles, restate their choice in their words, name the simpler or current alternative, state the one trade-off and cite the source.
Push back at most once per decision, then record the user's call and its reason as a settled decision.

## Pause for a prototype

Some trade-offs cannot be settled on paper: throughput under real load, the latency of a third-party call, whether a library handles the project's real data.
When a core trade-off is like that, recommend pausing the design to run `/prototype` on that one question, then resuming with its measured result.
If the user declines, record the question as an open spike with its hypothesis, the measure and the threshold that would change the design.

## Resume across sessions

The draft design is the only state.
Its Open decisions, settled decisions and Out of scope sections must be enough for a fresh session to continue without the transcript.
On resume, reread the draft and the inputs, confirm nothing they cite has changed, and continue from the first open decision.
