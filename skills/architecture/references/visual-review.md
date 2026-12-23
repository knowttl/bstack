# Visual architectural review (before vs after SVG)

Use this reference when presenting structural proposals for owner decision, especially after a patch-hotspot retrospective or when comparing complex module boundary trade-offs.

Write one self-contained local HTML file in scratch outside the target repo (never inside the target repo), alongside a compact terminal summary with the file path.
Use inline `<svg>` elements only: no external scripts, no CDN fonts, no remote images, and no build step, so the file renders identically offline and in any browser or local HTML preview tool.

## Big picture, fewer words

Optimise every proposal card so the owner grasps the architectural shift in under ten seconds:

- **One card per proposal**, ordered by patch frequency or blast radius.
- **Side-by-side Before vs After inline SVGs** (stacking vertically on narrow viewports) using explicit `viewBox` attributes and clean box-and-arrow geometry.
- **Short labels only:** 2 to 5 words per box, 1 to 3 words per arrow. Never dump paragraphs, stack traces, or full file lists inside an SVG.
- **Visual contrast that tells the story:**
  - In **Before**, mark the patch hotspot, cyclic edge, leaked internal, or shared conflict magnet with one clear accent colour (for example muted coral/red) and a tiny patch-count badge (for example `4 fixes`).
  - In **After**, mark the new boundary, single owner, canonical type, or isolated seam with one clear contrast colour (for example teal/green) and show the eliminated edges removed.
  - Keep untouched context boxes neutral grey so the eye goes straight to what changed.
- **Two one-line captions max** under the pair:
  - `Why patches kept landing:` one sentence naming the structural cause and cited commit count.
  - `What this prevents:` one sentence naming the whole class of bugs eliminated and its constraint-ladder rung (`Eliminate` or `Detect`).
- **Compact trade-off line:** scope touched, main trade-off or risk, and alternative option if one exists.
- **Clear decision prompt per proposal:** label each card with an ID (`P1`, `P2`, ...) and explicit options (`Take`, `Defer`, `Skip`) so the owner can reply concisely (for example "Take P1, skip P2, defer P3").

## SVG hygiene rules

- Give every `<svg>` an explicit `viewBox="0 0 W H"` and `role="img"` with an `aria-label`.
- Keep each diagram to at most 6 to 8 boxes so it stays a big-picture architecture view rather than a file-level call graph.
- Define arrow `<marker>` IDs with a proposal-scoped prefix (for example `arrow-p1-before`, `arrow-p1-after`) so multiple SVGs on one HTML page never collide on duplicate `id` attributes.
- Ensure text never clips outside boxes: size boxes generously for their 2 to 5 word labels and use `text-anchor="middle"` centred on box midpoints.
- Include a compact top summary bar showing the analysed window, total patch commits inspected, hotspots found, and number of proposals awaiting decision.

## Interactive polish (optional, local-only)

You may include lightweight inline CSS and optional local-only JavaScript for toggling `Take / Defer / Skip` badges and copying a one-line decision summary (for example `Take: P1 | Defer: P3 | Skip: P2`) to paste back into chat.
Never rely on browser state alone for approval: the owner's explicit reply remains the authority before any `apply` or code change runs.
