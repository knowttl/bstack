# Grilling

Resolve only decisions that would change the requested recommendation.
Skip formal grilling rounds when the change is small, reversible and unambiguous from the repo and request: state the assumptions in two lines and proceed.
Use the user's explanation and, for an existing project, the initial audit as the starting point.
Retain settled decisions and distinguish documented goals, observed behaviour and inferred intent.

## Restate the intent

Before the first round of questions, restate the intent in three labelled parts:

- What the user said: their own words, condensed, with nothing added.
- What the cited repo shows: observed facts, each with a `path:line` citation, or a note that the project has no repo yet.
- What is inferred: each point neither source states, named as an inference the user can correct.

Present the three-part restatement and your first round of independent parent questions in the same turn so the user can correct any misread while answering.
Pause on the restatement alone only when the request contradicts repo evidence or the core goal itself is ambiguous.

## Decision rounds

Map the unresolved choices as a decision tree, with each parent above the decisions that depend on it.
Resolve parent decisions first.
A question is ready only when its prerequisites are settled.
An unanswered question or missing factual evidence keeps its dependent questions blocked.

Find facts in the repo, available documentation and environment rather than asking the user to look them up.
Use read-only research where needed.
Continue independent questions while factual research is unresolved.
Decisions belong to the user.

Ask a small round of independent questions, numbering each question and giving a recommended answer with the relevant trade-off.
For example:

> Q1 - Must the first useful journey work offline?
> Recommendation: start online if connectivity is available to the intended users, because offline writes add synchronisation decisions.
> If offline use is required, resolve that requirement before recommending the data and deployment shape.

Wait for answers before the next round.
Use each answer to reshape the tree and identify the next ready questions.
Do not place a question in the same round as an unresolved prerequisite.
Do not reopen approved choices merely to complete an interview.

## Confirm the outcome

Finish when every material branch is resolved or its uncertainty and dependent recommendation are explicitly blocked.
Summarise the agreed goal, boundaries, decisions and remaining uncertainties concisely.
For an existing project, cite supporting files and separate documented goals from inferred behaviour.
Ask the user to confirm new or changed intent before dependent implementation.
An already approved vision needs no repeat confirmation when unchanged.
Silence and an interrupted session do not count as confirmation.

Done when: Material decisions are resolved or named as blockers, and the user has confirmed any new or changed intent before dependent work.
