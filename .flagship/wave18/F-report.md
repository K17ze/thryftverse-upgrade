# Wave 18 — F: PDP depth vs Vestiaire/eBay/StockX (audit §2.3)

Status: DONE — scoped to `web/src/components/pdp/**`, `web/src/app/item/**`.
No money logic touched in `BuyPanel.tsx` / `useBuyPanelWorkflow.ts` (additive
display fields only in `PdpPriceBlock`, `PdpActions`, `PdpBuyDock`).

## 1. Spec-table grammar — UPGRADED (was partial)

The structured table already existed (`PdpAbout` — hairline `dl` ledger,
label-quiet/value-strong, flat canvas), but it covered only ~8 dynamic keys
while the mobile design authority (`frontend/src/platform/commerce/
categoryEvidence.ts` + `ItemDetailItemDetails`) resolves ~50 keys across
seven category grammars.

**New file `src/components/pdp/pdpEvidence.ts`** — 1:1 port of
`resolveEvidenceGroups`/`resolveEvidenceCategory` (fashion, bags_accessories,
watches_jewellery, electronics, art_collectibles, cars, yachts, fallback)
with the mobile label vocabulary and group ordering. Every row is
fail-closed: `buildEvidenceItem` returns null on absent/empty values.

**`PdpAbout.tsx`** — the ledger now composes:
- Identity rows (unchanged): Brand, Size, Category, Type + seller-declared
  Colour/Style.
- Category-aware evidence sections from the resolver, each rendered as a
  quiet `h3` group label + its own `dl` (valid HTML — no stray elements
  inside `dl`). 'Key details' titles are suppressed (the section head
  already covers them); resolver keys the identity rows/condition/
  description already cover are dropped to avoid restated facts.
- `brand` is withheld from the resolver input on purpose — the resolver
  aliases brand→Model/Creator/Make when those keys are absent, which would
  duplicate the Brand row under a second label.
- New: **Weight** row from the typed `listing.weightKg` contract field
  (previously never rendered anywhere).

## 2. All-in price total — IMPLEMENTED (Vinted decomposition)

Contract finding: `Listing.priceWithProtection` exists (domain.ts:65),
filled live from the commerce block `itemPrice + buyerProtectionFee`
(listings.ts:243-246). `PdpPriceBlock` previously showed only
"£48.95 incl. Buyer Protection". Now renders the Vinted equation:

> £45.00 + £3.95 Buyer Protection = **£48.95**

The fee is derived strictly as `priceWithProtection − price` (both
server-declared) — `protectionFeeFor`'s 5%+£0.70 fixture fallback is
deliberately NOT imported, since it would fabricate a fee the server
never declared. Zero/negative delta falls back to the plain
"incl. Buyer Protection" line. Postage stays in `PdpShippingInfo`
(real `shippingPrice`/ETA per row) — folding it into the hero equation
would overstate before checkout.

## 3. Seller trust row — VERIFIED (already complete)

`PdpSellerCard` renders rating + **review count** + response time
("Usually responds in X") + completed sales + member-since — all
fail-closed, fed by `seller.*` on the listing payload and
`useSellerTrustSummary` (GET /sellers/:id → `SellerTrustSummary`:
`rating`, `reviewCount`, `responseTimeLabel`, `avgResponseHours`,
`completedSales`, `memberSince`, `verificationTier`, `badges`,
`holidayMode`, `reachState`). No change needed; nothing fabricated.

## 4. Similar-items rail — VERIFIED (real query, honest basis)

`usePdpSimilarListings` (pdp-market-queries.ts) reads live
`GET /listings/:id/related` (real category/brand matches — never fixture
ids that would 404); fixture mode uses the brand→subcategory→category
scorer. `PdpRails` derives its heading from the returned set's dominant
signal ("More Nike" / "Similar Hoodies" / "Similar style") with the
honest count, self-omits on empty, renders a skeleton band while the
live read is in flight, and an inline retry notice on seller-query error.
Tiles are `ProductTile` (price + was/free-delivery metadata via
`TileMetadata`) — price-complete.

## 5. Sold/ended PDP state — IMPROVED next-step routing

Already present: `PdpGallery` sold scrim (overlay + centred "Sold"),
`PdpActions` sold branch ("Sold · listed X ago" badge + explanatory copy),
rails still render below. **Change:** "Browse similar items" (panel sold +
unavailable branches) and "Browse similar" (dock) now route to the item's
real category page via new `useSimilarBrowseHref` (components/pdp/
useSimilarBrowseHref.ts) — the same dual-spelling taxonomy match as
`PdpBreadcrumb` (slug or name, leaf-stored rows resolve to parent
department), `/explore` as the honest fallback. No more generic dead end.

## 6. PDP skeleton — FIXED geometry mismatches

- Main stage `aspect-[0.8]` → `aspect-[0.75]` — the real default is
  `DEFAULT_LISTING_MEDIA_ASPECT_RATIO = 0.75`; the skeleton was ~7% too
  tall on first paint.
- Desktop thumb column `w-18` → `w-18 xl:w-21` (matches PdpGallery).
- Added mobile-only back-control slot (`h-11` box + small glyph skeleton)
  and the mobile below-stage thumb rail (`w-16` ×4) — both existed in the
  populated layout but were absent from the skeleton.
- CTA grammar corrected: `lg` Buy now + two `md` side-by-side
  (offer/bag pair) + centred quiet message link — previously a single
  full-width `h-11` row.
- Seller row gains `border-b pb-4` + a follow-button skeleton; added the
  favourite/metrics quiet action row (`border-b`) the real panel renders.
- Shipping/protection block expanded to 4 icon-led rows at real height.

## Contract-field findings (spec-table candidates)

**Exists, now rendered:** brand, size, condition (evidence block, not
ledger — deliberate), category, subcategory, materialComposition,
weightKg (new), authenticity.status/label (price block + shipping info),
sustainabilityGrade, createdAt, shipping*/returns*/dispatchSlaDays
(shipping block), protectionPolicy (accordion).

**Exists in payload dynamically (not typed) — now surfaces through the
resolver:** colour, style, measurements, flaws, reference, movement,
caseSize, serviceHistory, boxPapers, dimensions, hardware,
exterior/interiorCondition, includedAccessories, serialImagery,
provenance, model, storage, batteryCondition, functionalIssues,
warranty, creator, year, medium, edition + full car/yacht sets
(mileage, transmission, MOT, V5, engine hours, survey, sea trial…).

**Absent from contract (not fabricated, reported):** colour/material/
measurements/SKU as *typed* fields — serializers only emit them as loose
payload keys today; **ships-from country** (audit's Vestiaire tile gap —
`seller.location` exists but there's no per-listing `shipsFrom`);
**seller response-time on the Listing payload** (only via
`GET /sellers/:id`); **structured reviewCount on tile contracts**
(DiscoverySellerSummary has no rating/reviewCount — tile trust row would
need a serializer add).

## Files changed

- `web/src/components/pdp/pdpEvidence.ts` — NEW (ported resolver)
- `web/src/components/pdp/useSimilarBrowseHref.ts` — NEW
- `web/src/components/pdp/PdpAbout.tsx` — grouped spec ledger
- `web/src/components/pdp/PdpPriceBlock.tsx` — decomposed all-in price
- `web/src/components/pdp/PdpActions.tsx` — category-aware browse CTA
- `web/src/components/pdp/PdpBuyDock.tsx` — category-aware browse CTA
- `web/src/components/pdp/PdpSkeleton.tsx` — geometry fixes

## Verify

- `npx tsc --noEmit` → exit 0, clean.
- `npx eslint` on all 8 touched files → clean.

## Integration requests for orchestrator

1. Serializer gap (backend): typed `colour`/`material`/`measurements`/
   `sku`/`shipsFrom` on the listing payload would let these rows be
   contract-typed instead of dynamic-key reads; DiscoveryListingSummary
   lacks seller rating/reviewCount for tile trust.
2. If another wave touches tiles: the PDP spec ledger's dynamic keys now
   surface automatically when the backend starts emitting them — no
   further frontend work needed.
