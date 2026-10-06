# Wave 21 — Shared Brief: Micro-Craft (iconography, controls, hover/divider grammar)

Date: 2026-10-02. Repo: `C:\Users\User\Desktop\thryftverse-upgrade`, app: `web/` (Next.js 15.5.26, Tailwind v4, fixture + live modes). Wave 20 just landed desktop recomposition; this wave polishes the detail layer the user flagged: "iconography, nav cards, switches, buttons, hairline dividers look AI-made."

## Verified defects (audited, not vibes)

1. **Icon size scatter**: `grep size={N}` across `src/` returns 31 distinct values (10–96). Charter §4 demands ONE optical band per region: meta glyphs 14–18, standard 20–24. The Icon component (`src/components/ui/Icon.tsx`) already centralizes family (Ionicons io5) and outline/filled grammar.
2. **Hover-fill fork**: `hover:bg-surface-alt` (40), `hover:bg-brand-subtle` (38), `hover:bg-row` (34), `hover:bg-surface-raised` (30), `hover:bg-row-pressed` (17), plus one-offs `hover:bg-black`/`hover:bg-white`. No documented rule for which fill a control class takes.
3. **Checkbox geometry fork**: `size-4` (AuctionsBoardRail), `h-4.5 w-4.5` (FacetOptionRow), `h-3.5 w-3.5` (a swatch row) — three control sizes for the same semantic.
4. **Text-glyph buttons**: "+ Sell now" in the header uses a text `+`; audit for siblings.
5. **Divider grammar**: `border-b`/`border-t`/`divide-y` mixed across `border-border` vs `border-border-subtle` with no rule separating *separators* (hairline=subtle) from *containment* (border=1px explicit outline).

## Reference grammar (researched)

- **eBay Skin (evo)**: 3-tier tokens core→semantic→component; style hooks off ARIA states (`aria-checked`, `aria-current`) not parallel class state; `<svg>` icons always, never text glyphs; icons exist in one optical family with explicit size runs (24/20/16).
- **Pinterest Gestalt**: `Icon` requires `accessibilityLabel` (empty = decorative), color variants from a token set, a separate Compact family for tight contexts — i.e. size bands are *types*, not ad-hoc numbers.
- **Vinted web**: hairline separators everywhere, controls quiet (no persistent chrome), pills reserved for the ONE active filter bar, hover = barely-there surface tint.
- Charter §4: containment has meaning, hit area ≠ visible shape, separators hairline / fields 1px / focus+selection 2px, radius budget ≤2 non-avatar sizes per viewport.

## Standing rules

- Own ONLY assigned files/dirs. Shared-file needs → "Integration requests" in your report.
- `npx tsc --noEmit` + `npx eslint` on your scope must stay clean.
- No fabricated states; all loading/empty/error paths preserved. `focus-visible` ring-2 grammar stays.
- Server at :3010 is a prod build — curl only, don't restart.
- Report → `.flagship/wave21/<X>-report.md`: files changed, landed, skipped, integration requests, tsc/eslint.
