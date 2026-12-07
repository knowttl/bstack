# Word count note

Status: Draft
Target: notes-app

## Out of scope

- Character counts.

## Summary

**Show the word count of the open note in the footer.**

### Open decisions

Nothing open.

## Build stages

| Stage | What runs end to end | Acceptance cases made live | Live check | Offline checks |
|---|---|---|---|---|
| 1. Footer count | Editor to footer | AC-1.1 | Type three words and see 3 in the footer | Unit tests |

## Story map

**US-1. Count words.** As a note writer, I want a word count, so that I know the note's length.
Release: Core.
User-facing: yes.
- **AC-1.1.** Given a note with three words, when it is open, then the footer shows 3. Check: assert.

## Non-functional requirements

None.

## How it works

The editor counts words on each change and renders the total in the footer.

### Parts

| Part | Responsibility | Public interface | Depends on | Touches |
|---|---|---|---|---|
| Footer | Show the count | `renderCount(n)` | Editor | editor |

### When it fails

| What fails | What the user or caller sees | What happens next |
|---|---|---|
| The note is empty | 0 | Nothing |

## Left to the builder

- How words are split.
