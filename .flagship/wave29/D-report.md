# W29-D — Heading-order moderate findings — report

**Verdict: fixed.** `heading-order` moderate findings eliminated; re-run of
`npm run a11y:triage` (production build, fixture mode, both themes) reports
0 moderate across all 18 scans.

## Ruling applied

Card/tile titles inside result lists and rails are linked objects, not
document headings (Pinterest/eBay card grammar). Flagged `h3` elements were
converted to `<p>` with identical classes — visual output pixel-identical,
only semantics changed. Real page/section headings (`h1`/`h2` page titles,
`SectionHeader` rail titles, rail facet headings) left untouched.

## Flagged nodes (from .flagship/a11y-triage/triage.json)

| Route (dark + light) | Flagged target | Source |
|---|---|---|
| home `/` | `article > .px-0.5.pt-2.flex-col > h3` (first listitem) | `TileMetadata` brand/title block |
| search `/search?q=denim` | `.min-w-0:nth-child(1) > article > h3` | `TileMetadata` brand/title block |
| auctions `/auctions` | `.text-item-title` (`<h3 class="clamp-1 text-item-title font-semibold …">`) | `AuctionRunwayCard` title |

axe reports only the first order-breaking heading per page — sibling tile
`h3`s on the same boards would re-flag the moment the first was fixed, so
every tile-title heading in the flagged list/rail grammar was converted:

## Files changed (web/src only)

1. `web/src/components/cards/TileMetadata.tsx` — L51/78: tile brand+title
   block `h3.flex.flex-col` → `p.flex.flex-col` (fixes home + search; also
   covers category/browse grids and the sell preview that reuse ProductTile).
2. `web/src/components/auctions/AuctionCard.tsx` — L213: board tile title
   `h3.clamp-1.mt-0.5.text-item-title` → `p` (same classes). Also clears the
   same tile inside `SearchAuctionRail` and `/auctions/my-bids`.
3. `web/src/components/auctions/AuctionRunwayCard.tsx` — L83: runway card
   title `h3.clamp-1.text-item-title.font-semibold` → `p` (the sampled axe
   node); L158: `AuctionSupportingTile` title `h3.clamp-2.text-body-emphasis`
   → `p`.
4. `web/src/components/feed/FeedUnits.tsx` — L207: `EditorialTile` headline
   `h3.clamp-2.text-editorial-title` → `p`; L236: `RecommendationBreak`
   strip title `h3.text-section-title` → `p` (feed-unit titles inside the
   `role="list"` masonry; the break's `<section>` keeps `aria-label`).
5. `web/src/components/home/modules/GalleriaBanner.tsx` — L64: banner promo
   headline `h3.text-editorial-display` → `p` (in-feed module title inside
   a `section aria-label="The Galleria"`; not document structure).

## Selector-dependency check

Grepped `web/src` for element selectors before changing: no `h3`/`h4`
element selectors in `globals.css` or any stylesheet, no styled-components,
no `querySelector`/test queries targeting these headings. Styling is
Tailwind utility classes only, so `h3` → `p` with identical `className`
renders pixel-identical (preflight zeroes margins and resets heading font
weight/size on both).

## Triage counts

| Metric | Before | After |
|---|---|---|
| Scans | 18 | 18 |
| critical | 0 | 0 |
| serious | 0 | 0 |
| **moderate** | **1 rule · 6 nodes (heading-order: home, search, auctions × dark+light)** | **0** |
| minor | 0 | 0 |
| needs-review (incomplete, not violations) | 28 | 28 |

Command: `cd web && npm run a11y:triage -- --rebuild` →
"18/18 scans clean · critical 0 · serious 0 · moderate 0 · minor 0 ·
needs-review 28" — report written to `.flagship/a11y-triage/summary.md`.

## Untouched (intentionally)

`RefinementRail` "Price" `h3` (rail facet heading, precedes the results
`h1` in DOM order — not a skip), `SearchLanding`/`SearchRecovery` `h3`s
(render only on empty/no-query states, never flagged), `SellPreview`
section `h3`s, `ModuleSection`/`SectionHeader` `h2` rail titles, all sheet
and detail-surface headings outside the flagged card grammar.
