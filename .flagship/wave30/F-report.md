# W30-F — a11y needs-review triage — report

## Result

- **needs-review: 28 → 8** (before: `.flagship/a11y-triage/triage.json` baseline, 18 scans; after: `cd web && npm run a11y:triage -- --rebuild`)
- **Violations: 0 critical / 0 serious / 0 moderate / 0 minor** — 18/18 PASS, both themes.
- All 8 remaining findings are `color-contrast` "incomplete" — axe cannot resolve the background (on-media scrim text, or text under a stretched card link / `content-visibility:auto` offscreen subtree). Token pairs verified against the palette all pass the same WCAG AA math axe runs, so they are classified RULE and queued for human pixel review in `.flagship/a11y-triage/manual-review-queue.md`.

## Findings fixed (code-level)

1. **`aria-valid-attr-value` — header search combobox (18/18 scans, the `input`/`.border-transparent` node).**
   `web/src/components/layout/header/HeaderSearchForm.tsx:191-194` — `aria-owns`/`aria-controls` referenced `#header-search-listbox` unconditionally, but the listbox only mounts while the suggestion layer is open, so every scan saw a dangling idref. Both idrefs are now emitted only when `suggestionsVisible` (the codebase's own ruling — "a dangling aria-controls is worse than none", `Tabs.tsx:23`, `SearchField.tsx:86-87`). Clears all 18 findings.

2. **`aria-required-children` — masonry feed bands (home, dark+light, 2 nodes each).**
   `web/src/components/feed/masonry/MasonryBand.tsx:116` — `MasonryCell` dropped `role="listitem"` when windowed out, so a band fully outside the ±0.7-viewport buffer read to axe/AT as a `role="list"` with zero owned items (`reviewEmpty` → needs review). The cell keeps `role="listitem"` now: windowing defers content render, not list membership — the list announces its true size.

3. **`aria-valid-attr-value` — sell TagField combobox (same defect class, latent).**
   `web/src/components/sell/TagField.tsx:131-132` — same unconditional `aria-owns`/`aria-controls` on a conditionally-rendered listbox; gated on `open && suggestions.length > 0`. Not separately flagged in the baseline (no `aria-haspopup` present), aligned for consistency.

4. **`label-content-name-mismatch` — looks rail links (home, serious, NEW on re-scan).**
   `web/src/components/home/modules/LooksRail.tsx:88-95` — axe joins sibling text nodes without whitespace, so the tile's visible text computed as `@archive.thread3`; token `thread3` is absent from the accessible name → WCAG 2.5.3 failure. Added a whitespace-only text node inside the count span (invisible — anonymous whitespace flex items don't render) so the visible text tokenises as `archive thread 3`, a contiguous subsequence of the aria-label.

5. **`label-content-name-mismatch` — poster tile links (latent, same rule).**
   `web/src/components/feed/FeedUnits.tsx:142-146` — `PosterTile` rendered visible `@username` inside a link named only "Open poster story" (would flag whenever an in-window poster unit has an author). The label now names the author: `Open poster story by @username`, matching the LookTile grammar.

## Findings ruled (manual-review-queue.md)

- `color-contrast` home/search — tile metadata text; occlusion/content-visibility keeps axe from resolving the stack; pairs verified ≥4.5:1 both themes.
- `color-contrast` pdp — `bg-overlay`/`MediaBadge`/`drop-scrim` text over listing imagery; needs rendered-pixel check.
- `color-contrast` auctions — countdown/viewer chips + badges over tile media + tile title under stretched link.

## Notes

- `scrollable-region-focusable` (W28-I8 ruling) does not appear in the report — re-verified absent, no action needed.
- No `GroupInfoHero.tsx` touched (agent B scope); no `backend/`, `frontend/`, `anti-patterns.mjs`, workflow, or `web/scripts/**` changes.
- `npx tsc --noEmit` clean; production build green.
