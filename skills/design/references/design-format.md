# Design format

This reference describes the design document `/design` writes and `/plan` reads.
Write plain UTF-8 Markdown with one sentence per line and stable identifiers, so a plan can cite exact lines.
Section order is free; required sections must be present and optional sections may be left out when empty or uncontested.

## Contents

- Header
- Required sections
- Optional sections
- Story map
- Non-functional requirements
- How it works
- Build stages
- Left to the builder and out of scope
- A short design note

## Header

Above the first H2 section, write the title and these lines:

- `Status: Draft` while work continues, or `Status: Approved (YYYY-MM-DD)` after the user approves.
- `Target:` the project or service the design changes.
- `Scope:` Feature or Project.
- `Related docs:` the project documents read, such as `VISION.md` or `DESIGN.md`, cited instead of copied.
- `Principles applied:` a generic label or a target-relative path, never an absolute local path.

Then one line: this design is a point-in-time input for `/plan`, and living module boundaries belong in `DESIGN.md`.

## Required sections

| Section | Holds |
|---|---|
| Summary | The feature in one bold sentence, the problem and what success looks like, then an Open decisions subsection that says `Nothing open.` or lists each open decision with its type |
| Story map | Stories and their acceptance cases |
| Non-functional requirements | Measurable `NFR-N` rows, or `None.` when no quality target applies |
| How it works | A short overview, then Parts and When it fails subsections |
| Build stages | The live environment, the verification command, the failure policy and the stage table |
| Left to the builder | Choices the builder may make without asking |
| Out of scope | What this design deliberately does not cover, each with its reason |

## Optional sections

Add these only when they carry a decision the reader needs: Ideal state, Goals and success with How we know it worked, Constraints and risks with Open spikes, Options considered, and Decisions and sources.
An open spike records the question, the hypothesis, the measure and the threshold that would change the design.

## Story map

Group stories under `###` headings named by what the user does, such as `### Export a report`.
Write each story as `**US-N. Name.** As a who, I want what, so that why.`, followed by a `Release: Core.`, `Release: Next.` or `Release: Later.` line and a `User-facing: yes.` or `User-facing: no.` line.
Under it, list each acceptance case as `- **AC-N.M.** Given a state, when an action happens, then an observable result. Check: assert.`
Use `Check: assert` for an automated check, `ask` when the user must confirm, `judge` when a reviewer decides and `manual` for a scripted manual step.
Core stories come first, and every Core story needs at least one acceptance case.
Describe what a user or caller can observe, never how the code is arranged.

## Non-functional requirements

Use one table with the columns ID, Quality, Requirement, Target, How it is checked and Constrains.
The Target is a number with a unit or a yes-or-no condition, and the check says how the number is measured.
Constrains names the stories or parts the target applies to, so `/plan` attaches it to those units.
Drop a wish that has no target, or ask the user for its measure.

## How it works

Open with two or three sentences on the flow from the user's action to the stored result.
The Parts table has the columns Part, Responsibility, Public interface, Depends on and Touches; name parts after the modules in `DESIGN.md` when it exists.
Add a Data subsection when the feature stores or migrates data, and a Where it runs subsection when it adds a service, job or deployment target.
The When it fails table has the columns What fails, What the user or caller sees and What happens next, with one row per failure a caller can observe.

## Build stages

State three labelled lines above the table: `**Live environment:**`, `**Verification command:**` and `**When a check fails:**`.
The table has the columns Stage, What runs end to end, Acceptance cases made live, Live check and Offline checks.
Stage 1 is the thinnest slice that runs from the user's action to the real store or service, with a live check a person can run.
Each later stage adds one capability end to end, never one layer.
Place each Core acceptance case in the first stage that makes it testable live, and in no other stage.

## Left to the builder and out of scope

List each choice the builder may make, with any limit, such as a library choice that must need no native build step.
List each excluded item with the reason, so the builder check does not raise it as a gap.

## A short design note

A short note keeps the header, the point-in-time line and the required sections, with one-row tables where one row is enough.
Non-functional requirements may say `None.`, When it fails may have one row and the build may have one stage.
A note of this kind usually fits in sixty to one hundred lines.
