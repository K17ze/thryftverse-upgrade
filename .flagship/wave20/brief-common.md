# Wave 20 — Shared Brief: Desktop-Native Composition (de-"stretched mobile app")

Date: 2026-10-02. Repo: `C:\Users\User\Desktop\thryftverse-upgrade`, app: `web/` (Next.js 15.5.26, Tailwind v4, React Query, fixture + live modes).

## The problem (screenshot-verified, not guessed)

At 1440px, nearly every department renders a **centered single column wearing mobile interaction grammar**:

- Underline tab rows + pill-chip filter strips (mobile patterns) on /auctions, /orders, /inbox, /notifications
- Stacked "heading → horizontal rail → heading → rail" sequences on /explore — a mobile discovery feed stretched wide with dead margins
- Orphaned eyebrow rows ("Discover" label + "Shop all →" at opposite edges) on /home
- Six identical grey-gradient "theme" cards on /explore — placeholder-grade media, the loudest AI tell
- No surface uses desktop-native idioms: **left facet rails, split panes, dense boards, asymmetric editorial layout**

PDP (`/item/[id]`) and inbox (split view) already have correct desktop grammar — do not regress them.

## Reference grammar (researched, do not photocopy trade dress)

- **eBay SRP**: left-hand navigation rail (~240px) holds ALL facets — category tree, price bands, condition, format. Results grid fills remaining width. The left rail redesign alone moved +$144M GMV. Chips become "applied filters" indicators, not the primary input.
- **Vinted desktop**: catalog = left filter rail + dense grid. Restrained chrome — hairlines, no cards-on-cards.
- **Pinterest**: masonry IS the page — canvas fills the viewport with tight ~8px gutters and narrow columns (~236px); chrome is minimal. Zero section-heading stacking.
- **Grailed/Depop web**: dense product grids (4-6 cols), filter rail or slim bar, editorial restraint.

## Anti-AI design rules (charter §4 — non-negotiable)

- Flat canvas + spacing + hairlines are the default structure. NO card-wrapping every section, NO gratuitous pills/gradients/shadows.
- Remove eyebrow/label redundancy. Don't add subtitles that restate the visible.
- No identical grey/gradient placeholder slabs. Every rendered media slot shows real fixture/live media or the section doesn't render.
- One radius grammar, one icon family, restrained surfaces. 44px hit targets stay.
- Honest data only — never fabricate counts, filters, or states. A filter rail facet only renders options the current result set actually contains (with honest counts) or omits itself.
- All existing states preserved: loading/empty/error/offline/unknown-outcome.
- `focus-visible` grammar stays; new interactive surfaces keep roving-tabindex where it's a chip row.
- No decorative animation primitives. Reduced-motion respected.

## Layout tokens

`globals.css` defines the container scale: `--container-shell:1440px` (outer), `content:1200`, `measure:1100`, `board:1024`, `narrow:720`, `sheet:520`, `dialog:448`. Density vars (`--density-*`) exist and are consumed. Tailwind v4 default namespaces are WIPED — use only the project's tokens (`text-body`, `text-caption`, `text-meta`, `text-section-title`, `text-screen-title`, `max-w-*` container names, `rounded-*` project scale). Verify with `npx tsc --noEmit` + `npx eslint src/` — both currently clean; keep them clean.

## Process

- Own ONLY your assigned file set. If a shared file is genuinely required, do NOT edit it — write the requested change into your report under "Integration requests".
- Read surrounding code before editing; match existing idioms (AppImage, Icon, StateGate, pressable, quick-actions, Skeleton).
- Fixture mode must work fully offline against `web/src/lib/data/fixtures*`.
- Report: files changed, what landed, what you deliberately didn't do, integration requests, tsc/eslint status.
