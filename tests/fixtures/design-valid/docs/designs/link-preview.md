# Link preview design

- Status: Approved (2026-01-05)
- Scope: Feature
- Target: notes-app
- Related docs: `VISION.md`
- Principles applied: `bstack defaults`

This design is a point-in-time input for `/plan`; living module boundaries belong in `DESIGN.md`.

## Summary

**Show a title and description preview under each link a user pastes into a note, fetched by a small server-side service.**
Users paste links into notes and cannot tell what they point to later.
Success means a pasted public link shows its page title within two seconds.

### Open decisions

Nothing open.

## Ideal state

A user pastes a link into a note and a moment later sees the page title and a one-line description beneath it.
The preview stays with the note after the page changes or disappears.

## Story map

### Paste a link

**US-1. See a preview.** As a note writer, I want a preview under a pasted link, so that I recognise it later.
Release: Core.
User-facing: yes.
- **AC-1.1.** Given a note, when the user pastes a public link, then the note shows the page title under the link. Check: assert.
- **AC-1.2.** Given a link whose page has no title, when it is pasted, then the note shows the bare host name. Check: assert.

**US-2. Refuse private targets.** As an operator, I want the preview service to refuse private addresses, so that it cannot reach internal systems.
Release: Core.
User-facing: no.
- **AC-2.1.** Given a link to an address in `10.0.0.0/8`, 172.16.0.0/12 or 192.168.0.0/16, when it is pasted, then no request leaves the service and the note shows the bare link. Check: assert.

**US-3. Refresh a preview.** As a note writer, I want to refresh a stale preview, so that it matches the page today.
Release: Next.
User-facing: yes.

## Non-functional requirements

| ID | Quality | Requirement | Target | How it is checked | Constrains |
|---|---|---|---|---|---|
| NFR-1 | Speed | A preview appears quickly | 2 seconds at the 95th percentile | Timing check against the local test page | US-1 |
| NFR-2 | Safety | Private ranges are never fetched | Zero requests to private ranges | Resolver unit test with every range | US-2 |

## How it works

The note editor sends each pasted link to a preview service, which fetches the page and returns its title and description.

### Parts

| Part | Responsibility | Public interface | Depends on | Touches |
|---|---|---|---|---|
| Preview service | Fetch a page and extract its title | `GET /preview?url=` | Resolver | server |
| Resolver | Refuse private and loopback addresses | `isPublic(host)` | none | server |

### When it fails

| What fails | What the user or caller sees | What happens next |
|---|---|---|
| The page times out | The bare link | The editor does not retry |

## Build stages

**Live environment:** The local test server with one public test page.
**Verification command:** `npm test`
**When a check fails:** Stop and fix before the next stage.

| Stage | What runs end to end | Acceptance cases made live | Live check | Offline checks |
|---|---|---|---|---|
| 1. Paste to preview | Editor to service to test page | AC-1.1, AC-1.2 | Paste the test page link and see its title | Unit tests and lint |
| 2. Private target refusal | Service refuses private hosts | AC-2.1 | Paste a private range link and see no request | Resolver unit tests |

## Left to the builder

- The HTML parsing library, provided it needs no native build step.
- The cache file name, such as `cache/<host>.json`.

## Out of scope

- Image thumbnails, because they need storage this feature does not have.
