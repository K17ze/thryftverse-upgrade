# W28-B — Dual-thumb price slider (eBay SRP parity)

**Status: DONE.** The last remaining eBay SRP control gap is closed — both
facet surfaces (desktop RefinementRail and the sub-lg FilterSheet) now
carry a real dual-thumb price slider over the observed price spectrum,
synced bidirectionally with the existing min/max money inputs.

## What shipped

| File | Change |
|---|---|
| `web/src/components/ui/RangeSlider.tsx` | **New** — reusable dual-thumb primitive: two overlaid `<input type="range">`, one per thumb. Native slider semantics (role, arrow/Home/End keys, aria-valuemin/max) come free; `aria-label` per thumb and `aria-valuetext` via `formatValue`. min ≤ max enforced by construction (each thumb's valid range is clamped by its counterpart's live value). Gesture grammar: `onChange` per frame (1:1 tracking), `onCommit` once per gesture (pointer release / nav-key release / blur) — no per-keypress URL writes. 44×44 thumb hit boxes over 18px drawn discs. |
| `web/src/app/globals.css` | `.range-slider` block — thumb pseudos (`::-webkit-slider-thumb` / `::-moz-range-thumb`) as the only pointer-interactive surface (`pointer-events: none` on inputs, `auto` on thumbs), inputs stretched ±22px so thumb centres reach exact 0%/100%, token-drawn discs (`--brand` + `--surface` separator), 2px `--text-muted` focus halo (the focus-stroke grammar), `touch-action` rules. Zero transitions — reduced-motion needs nothing to collapse. |
| `web/src/components/filters/PriceRangeField.tsx` | **New** — shared domain-aware price control replacing PriceFacetGroup: slider above the paired £ fields, live sync in both directions (typing moves the thumb, dragging fills the fields), Enter/blur commit for fields, inverted pair sorts instead of dead-ending, edge-drag writes `null` (at the spectrum edge "unbounded" is the truthful state). `variant: 'rail' | 'sheet'` carries each surface's field grammar. |
| `web/src/components/search/RefinementRail.tsx` | Price section now renders `PriceRangeField` with `listings` for domain derivation. |
| `web/src/components/filters/FilterSheet.tsx` | Price section uses the same `PriceRangeField` (mobile touch surface — the 44px target work pays off here). |
| `web/src/components/search/PriceFacetGroup.tsx` | **Deleted** — superseded by PriceRangeField; no other importers. |
| `web/src/components/filters/useFilterSheetWorkflow.ts` | `setPrice` removed — dead after the PriceRangeField adoption. |

## Domain honesty (checked before building)

- **Histogram: honestly skipped.** No price-bucket endpoint exists —
  `GET /auctions/facets` returns `facets.price.{min,max}` bounds only
  (backend/api/src/index.ts:37445–37549); `/search/listings` and
  `/listings` return no facet data; visual-search facets cover
  colour/style/category/brand, not price buckets.
- **Slider domain is truthful.** The loaded set arrives already
  price-filtered (wire params in live mode, `applyListingFilters` parity
  in fixture mode, client.ts:358–359), so the domain is the widest span
  observed while unfiltered — it holds steady while a bound is applied,
  the same grammar eBay's histogram keeps. Deep links with no observed
  span fall back to the union of the loaded span and the applied bounds;
  a degenerate domain hides the slider rather than faking one.

## URL plumbing

Composed, not modified: commits flow through the existing
`onChange(next: ListingFilters)` → `useFacetParams` → `writeFilterParams`
codec (`?min`/`?max`), which already `router.replace`es on price-only
changes — a drag gesture lands one replace, not a history entry.
`?page` (W26-F) rides along untouched like every other facet write.

## Verification

- `npx tsc --noEmit` — **0 errors in touched files.** (Transient foreign
  errors observed in `components/orders/OrderSaleReceiptSection.tsx`
  [W28-A] and `components/seller/promotions/PromotionListRow.tsx`
  [W28-D] — parallel agents' in-flight files, not this scope.)
- `npx eslint` on all touched files — **0 problems** (explicit
  `role="slider"` + `aria-valuenow` satisfy jsx-a11y).
- `node scripts/anti-patterns.mjs` — **0 violations in touched files.**
  One transient `busy-without-live-region` hit in
  `components/seller/promotions/ShopBoostSection.tsx` (W28-D's file)
  appeared mid-run — foreign scope.
- Keyboard: arrows = `step`, PageUp/PageDown = domain/10 (handled
  explicitly — browsers disagree), Home/End = thumb bounds; both thumbs
  in tab order; commit on key release.
- Touch: 44×44 thumb hit boxes (`pointer-events` on thumb pseudos),
  `touch-action: none` on thumbs / `pan-y` on the strip; overlapping
  thumbs resolve z-order by active-thumb, then by which side has room.

## Concerns

- **Deep-linked single bound**: a `?max=50` URL with no loaded data yet
  shows fields only until a span lands (union {loaded}∪{bounds} then
  gives the thumbs a truthful track). No fabricated domain.
- **Near-coincident thumbs**: within one 44px hit box of each other, the
  top thumb shadows the other in the overlap zone — the room-side
  z-order rule guarantees the grab is productive in at least one
  direction, and keyboard reaches both. Same compromise every
  dual-native-input slider ships.
- `useFacetParams`'s replace-not-push for price is unchanged — Back
  undoes a price range as one step (existing grammar, kept).
