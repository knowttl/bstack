# Polish lens

Adapted from sorrycc's go-better skill (MIT, see NOTICE).
Open this lens when the user asks to polish or improve the product, or when the findings are friction a user would notice rather than structure.
It judges and bounds units read-only; the routed skill makes each change.

## What counts as polish

A polish unit fixes one friction point on one screen, page, command or flow, or a batch of small paper cuts in one area.
Find friction by walking the main paths as a new user and as a daily user, and record for each: the step, what was expected, what happened, how bad it is and the files involved.

## Standards when the project states none

Follow the project's own rules, tokens and conventions first.
Where they say nothing:

- Every action shows a visible change within 100 ms, and anything slower than a second gets a loading state shaped like the content.
- Hover, state changes and loading never shift layout, and an item keeps its size and position across states.
- Use the project's design tokens; a hard-coded value a token covers is a defect.
- Anything used many times a day does not animate, and motion honours the reduced-motion setting.
- Every state of what is touched works: empty, loading, error, offline, no permission and long content.
- Measure before and after with what the project has, and do not make it slower.

For a command-line tool, apply the same standards to its output, messages, exit codes and help text.

## Disjoint units

Units that run in parallel must not share a file.
A shared file, such as tokens, shared components, global styles, routes or a changelog, belongs to at most one unit in a round, and that unit runs alone when it changes what the others rely on.
Fewer units with no overlap beat many that collide.
The scan's units already have disjoint file scopes; check that a unit's likely extra files do not enter another unit's scope before proposing both.

## Proof

Each unit's proof contract is a before and after capture of the friction point, such as output, a timing or a screenshot, plus the project's nearby tests passing.
Size a unit to one coherent scope, not to a line count.
