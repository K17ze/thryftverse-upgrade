# W28-C — QR drop-off + parcel-size recommendation — report

## Status: COMPLETE

Seller-only drop-off code (scannable form of the order's tracking
reference) on the label sheet and the fulfilment queue, plus a
listing-data parcel-size recommendation on the label composer — both
behind honest copy and both seller-gated server-side.

## Investigation summary (brief requirements)

- **Fulfilment routes** live in `backend/api/src/routes/orderFulfilment.ts`
  (extracted from index.ts): `POST /orders/:id/shipping-label` (idempotent,
  row-locked, COALESCE persist into `orders.shipping_*` +
  `shipping_metadata.shipment{carrierId,provider,trackingNumber,live,…}`),
  `POST …/fulfilment/handoff-assertion`, `POST …/fulfilment/carrier-exception`.
- **Label pipeline** is `lib/shippingProvider.ts` `createShipment` — real
  provider calls when `config.*ApiKey/apiBaseUrl` exist (evri/delhivery/dhl/
  aramex/easyship), otherwise a deterministic `fallback` shipment
  (`live: false`). No carrier-issued QR field is extracted today.
- **`/seller-hub/fulfilment/label`** renders a printable sheet (tracking
  number, service, parties, ship-by) + `window.print()` + "Mark posted" +
  handoff recovery. Fixture mode mints the tracking number once via
  `shippingLabelFor`.
- **QR lib check:** neither `web/package.json` nor `backend/api/package.json`
  had one. `frontend/package.json` (the native app) already pins
  `qrcode@^1.5.4` + `@types/qrcode@^1.5.6` — adopted the same version into
  `web/` rather than hand-rolling an encoder. `QRCode.create` is in the
  browser entry; the component renders the matrix as a single SVG path
  (`currentColor` so the print stylesheet's forced ink applies).

## Backend

- **`lib/parcelRecommendation.ts`** (new, pure): band ladder
  large_letter → small_parcel → medium_parcel → large_parcel with
  approximate UK-style ceilings. Derivation order: subcategory keyword
  (oversize/bulky/flat sets) → top-level category table → weight_kg /
  `attributes.weight*` as an upward floor → `attributes.dimensions`
  `"LxWxH"` parse (cm/mm/in) as an upward floor. Every result carries
  `isRecommendation: true`, `basis` (dimensions|weight|category|default)
  and a `reason` sentence — it is listing-data inference, never a
  measurement of the packed parcel.
- **`routes/orderDropoff.ts`** (new, `registerOrderDropoffRoutes`):
  - `GET /orders/:orderId/dropoff-code` — seller/admin only (401/403/404),
    409 `NO_SHIPPING_ARTIFACT` until a tracking number exists. Scans the
    persisted `shipping_metadata.shipment.metadata` for a carrier-issued
    qr/drop-off/barcode field: found → `codeSource: 'carrier_issued'` with
    the carrier's payload verbatim; else `codeSource: 'platform_reference'`
    with `TVSHIP1|{orderId}|{tracking}` and `live` surfaced from the
    shipment record. Carrier label resolved via GB capability table with
    prettified fallback — no invented carrier names.
  - `GET /orders/:orderId/parcel-recommendation` — seller/admin only,
    `orders ⨝ listings` for category/subcategory/weight_kg/attributes →
    `recommendParcelSize`.
- **`index.ts`** — 2 additive lines (import + `registerOrderDropoffRoutes`)
  adjacent to the W28 fulfilment registration. No other index.ts changes.

## Web

- **`components/ui/QrCode.tsx`** — SVG-from-matrix primitive (quiet zone in
  the viewBox, `crispEdges`, `role="img"` + aria-label; null on
  unencodable input).
- **`lib/parcel/recommendation.ts`** — fixture-mode mirror of the backend
  module (lock-step comment on both sides; cross-package sharing isn't
  possible in this monorepo layout).
- **`lib/data/fixtures-dropoff.ts`** — `dropoffCodeFor` (mints through
  `shippingLabelFor` so code/label/queue keep one tracking truth; always
  `platform_reference`, `live:false`, labelled demo) and
  `parcelRecommendationFor` (job → `listingById`, falling back to
  `saleListingTaxonomyFor` so archived-sale jobs ml4/ml6 stay
  category-grounded).
- **`fixtures-seller.ts`** — one additive export `saleListingTaxonomyFor`
  (MY_LISTINGS ∪ ARCHIVE_SALES → category/subcategory).
- **`commerce.ts`** — `fetchDropoffCode`, `fetchParcelRecommendation`
  (GET, mirrors the wire contract; `ParcelRecommendation` type shared).
- **`components/seller/DropoffCodeSheet.tsx`** — Sheet with the QR,
  tracking number, and issue-source copy; live query gated on `open`.
- **Queue (`FulfilmentRow` + `fulfilment/page.tsx`)** — to-post rows that
  already carry a tracking reference get a quiet `scan`-icon "Drop-off
  code" affordance (rows without an artifact never show it — there is
  nothing to encode).
- **Label page** — two new in-sheet blocks after the detail rows:
  "Suggested parcel size" (band + approx ceiling + `reason` + "an estimate
  from listing data, not a measurement") and "Drop-off code" (QR + scoped
  caption). Both print with the sheet; the QR's `currentColor` picks up
  the print stylesheet's forced ink.

## Honest-copy contract (brief constraint)

- `carrier_issued` is claimed only when the persisted shipment metadata
  actually carries a carrier QR/drop-off field — nothing in the current
  provider adapter emits one, so production shows the platform-reference
  copy ("a drop-off point that reads codes can pull the parcel up from
  it; where it can't, this sheet carries the same reference"). Evri/
  Royal Mail/DPD capabilities are never asserted.
- Parcel size is always "Suggested … — an estimate from listing data, not
  a measurement"; `isRecommendation: true` is part of the wire type.
- Fixture mode keeps its existing demo labelling plus a demo line in the
  drop-off sheet.

## Files

| File | Change |
|---|---|
| `backend/api/src/lib/parcelRecommendation.ts` | new |
| `backend/api/src/routes/orderDropoff.ts` | new — 2 GET routes |
| `backend/api/src/routes/orderDropoff.test.ts` | new — 13 tests |
| `backend/api/src/index.ts` | +2 lines (import, register) |
| `web/package.json` / `web/package-lock.json` | `qrcode@^1.5.4` + `@types/qrcode@^1.5.6` |
| `web/src/components/ui/QrCode.tsx` | new |
| `web/src/lib/parcel/recommendation.ts` | new (backend mirror) |
| `web/src/lib/data/fixtures-dropoff.ts` | new |
| `web/src/lib/data/fixtures-seller.ts` | +1 exported helper |
| `web/src/lib/api/services/commerce.ts` | +2 fetchers |
| `web/src/components/seller/DropoffCodeSheet.tsx` | new |
| `web/src/components/seller/FulfilmentRow.tsx` | drop-off affordance |
| `web/src/app/seller-hub/fulfilment/page.tsx` | sheet state + mount |
| `web/src/app/seller-hub/fulfilment/label/page.tsx` | QR + parcel-rec blocks |

## Verification

- `backend/api`: `npx tsc --noEmit` clean; `node --import tsx --test
  src/routes/orderDropoff.test.ts` — 13/13 pass (auth gates, 404, 409
  NO_SHIPPING_ARTIFACT, payload shape, carrier-issued pass-through, admin,
  weight escalation, default band).
- `web`: `npx tsc --noEmit` clean; `npm run lint` — 0 errors (4
  pre-existing warnings in scripts/pdp-queries, untouched files).
- `node scripts/anti-patterns.mjs` — my files clean. **Note:** the run
  currently shows 11/12 because agent D's in-flight
  `web/src/components/seller/promotions/ShopBoostSection.tsx:64` has an
  `aria-busy`-without-role hit (needs `role="status"`) — owned by D, not
  this wave's files.

## Concerns / follow-ups

- **QR semantics are deliberately narrow.** `TVSHIP1|order|tracking` is a
  platform reference; a real "scan-to-print" code requires the carrier
  integration to issue one. The `carrier_issued` pass-through already
  supports that path when a provider emits it (Evri Print-in-Store /
  Royal Mail labelless flows).
- The parcel tables in `backend/api/src/lib/parcelRecommendation.ts` and
  `web/src/lib/parcel/recommendation.ts` are hand-mirrored (no shared
  package); keep them in lock-step — flagged in both file headers.
- `attributes.dimensions` is free text; the parser accepts `LxWxH` with
  cm/mm/in and only ever escalates the band.
- `web/package-lock.json` changed (new dep install) — merge-order point
  if parallel agents also touch web deps.
