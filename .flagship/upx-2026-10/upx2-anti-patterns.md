# UPX-2 — Anti-pattern register run (2026-10-06)

Scope: `web/src/**/*.{ts,tsx}` (1594 files) · detector: `web/scripts/anti-patterns.mjs` · run: `npm run anti-patterns` in `web/`
Register authority: DESIGN-SYSTEM.md §"Anti-pattern register". Violations are reported here; fixing them belongs to the owning agents of `web/src/**`.

## radius-off-vocabulary — 0 violations · PASS

_radius outside the token grammar_

## tile-box-shadow — 0 violations · PASS

_box-shadow inside the ProductTile family (must be 0)_

## transition-all — 0 violations · PASS

_transition-property: all_

## font-below-11px — 0 violations · PASS

_font sizes below the 11px floor on tile surfaces (components/cards/**)_

## hover-lift-scale-glow — 0 violations · PASS

_hover translate-y / scale-105+ / shadow / drop-shadow_

## duplicate-h1-tile-title — 0 violations · WARN (report-only)

_<h1> text equal to a tile title on the same route_

## positive-tabindex — 0 violations · PASS

_tabindex > 0_

## title-tooltip — 0 violations · PASS

_title= tooltip attribute on native interactive elements_

## primitive-token-reference — 0 violations · PASS

_var(--primitive-*) reference — no primitive tier exists (§5.2 pre-guard)_

## raw-hex-in-component — 0 violations · PASS

_raw #hex colour literal outside the documented allowlist_

## aspect-off-rung — 0 violations · PASS

_hardcoded aspectRatio literal — use the aspect-* role rungs (globals.css)_

## backdrop-blur-chrome — 0 violations · PASS

_backdrop-blur on layout/chrome/sticky surfaces_

## busy-without-live-region — 0 violations · PASS

_aria-busy outside a live region_

## aria-label-text-mismatch — 0 violations · WARN (report-only)

_aria-label shares no significant token with its visible inner text_

## Refinement notes

- `font-below-11px` is tile-scoped (UPX-7): the 11px floor is enforced only inside the tile family (`components/cards/**`) — the benchmark reads "nothing on a tile below 11px", while eBay itself ships 10px signal type outside tiles. `text-micro` (token resolves 10px, globals.css) is exempt outside tiles as the canonical microtype; on a tile it still flags.
- `duplicate-h1-tile-title` is best-effort by design: tile titles are runtime data, so equality is checked against the fixture-title corpus on ProductTile/MasonryGrid surfaces only. Dynamic h1 expressions are unverifiable statically and skipped.
- `radius-off-vocabulary` allow-list is derived from globals.css @theme tokens (adds `rail` 18px to the directive set); arbitrary `rounded-[var(--radius*)]` passes as token-mediated. UPX-7 adds `none` (radius 0 — eBay ships `none 0`) to the vocabulary; `none` is the canonical radius-0 spelling, so off-list spellings (`rounded-0`, `rounded-0.5`) stay flagged.
- No false positives observed for `title-tooltip` (component `title` props such as Sheet/EmptyState are out of scope by construction).
- `aria-label-text-mismatch` is a heuristic advisory (wave29 Track-I residual): it compares static string-literal `aria-label`s against rendered inner text (raw JSX text + `{'literal'}` containers, accumulated through nested elements) on interactive elements only — `aria-label` on a landmark/structure region is the region's name, which correctly differs from its content. Dynamic labels, icon-only controls (no visible inner text), `aria-hidden` subtrees, and long inner text (>8 significant tokens / >100 chars — region content, not a label) are skipped; the row count under-reports by design rather than guessing.
