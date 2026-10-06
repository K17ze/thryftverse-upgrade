# Wave 28 — campaign status

Date: 2026-10-06 · Branch: feat/product-detail-contract-media-device-closure · All work uncommitted

## Results

| Track | Outcome | Evidence |
|---|---|---|
| A — VideoReceipt | DONE (real seam) | Migration 349 `order_sale_receipts`; `GET /orders/:id/sale-receipt` buyer/seller-gated, 60d retention, verdicts available/pending/recording_disabled/no_recording/expired; timeline from bids+lot events; web+mobile order sections. Activation needs egress started on stream (seam documented). 12/12 tests |
| B — Price slider | DONE | ui/RangeSlider dual-thumb (per-thumb a11y, keyboard, touch 44px, commit-on-release); PriceRangeField in rail+sheet; PriceFacetGroup deleted; histogram honestly skipped (no bucket endpoint) |
| C — QR drop-off | DONE | `orderDropoff` routes (dropoff-code + parcel-recommendation); qrcode lib (same pin as mobile); DropoffCodeSheet + label-page blocks; carrier_issued only when shipment record evidences it, else honest platform_reference copy. 13/13 tests |
| D — Boost Shop | DONE | Migration 350 `shop_boosts`; per-listing daily budget rollup ("£X/day each · up to £Y/day" honest copy); sweep enrols all activation paths; fast-path hook on POST /listings; seller opt-out respected; 402 balance gate. 27/27 tests |
| E — Encoder seam | DONE (honest substrate) | `registerImageEncoder` + env-activated HTTP adapter + strict validation; worker placeholder machinery deleted; coverage telemetry (readyCoveragePct); request-time encoder path live when registered; activation = set VISUAL_EMBEDDING_* envs + register model + run backfill. 19/19 tests |
| F — a11y triage | DONE | `npm run a11y:triage` — prod build + next start + axe-core 18 scans (9 routes × 2 themes); critical aria-required-parent fixed (MasonryBand role=list), label-content-name-mismatches fixed, EmptyState titleAs; final: 18/18 clean, 0 critical/serious; `--gate` exit codes |
| G — Perf budgets | DONE | perf-budgets.json (14 surfaces); `perf:budget` static gate over build manifest (140 routes green); vitals beacons now tagged with product surface; non-blocking CI job. Field-side reporting documented gap |
| H — Search eval | DONE | `eval:search` — fixture pool + 22-listing corpus + 16 judged queries; P@10/R@10/hit-rate vs stored baseline, exit 1 on regression; --live flag for staging |

## Verification (merged tree)
- tsc: backend 0 · web 0 · frontend 0
- anti-patterns: 12/12 · eslint 0 errors
- Tests: encoder 19/19 · receipt+dropoff 25/25 · promotions 27/27 · bundle 21/21 · visualSearch 29/29 · prebids 19/19 · eval 16/16 · a11y 18/18 scans
- Migrations 346–350 pending staging run

## Incidents / notes
- web qrcode dep + package-lock change (merge-order note)
- Foreign WIP tsc transients during parallel work resolved once all agents landed
- heading-order moderate ×6 flagged for product-IA decision (h3 tiles in lists)
- Broad final review running at write time

## Final review + repair (2026-10-06)

Broad review (agent 2993fc0f, `.flagship/wave28/final-review.md`): no high
findings; M1–M5 + L1–L3 all repaired (see `repair-final.md`):
- M1 mobile `endsAt: null` drift → "Runs while Boost shop is on" (was epoch date)
- M2 resume 23505 → 409 contract parity with create
- M3 same-day cross-promotion rebill → migration 351 `(listing_id, charge_day)`
  partial unique index + `listing_day_covered` outcome
- M5 enrolment race → `ON CONFLICT DO NOTHING` on both INSERT paths
- L1 DropoffCodeSheet 409-only "no label" copy; generic errors get retry state
- L3 stray `nul`/`m[1]+'` junk files removed

Post-repair verification: backend/web/frontend tsc 0 errors · promotions
30/30 (incl. 3 new repair-path tests) · junk-file scan clean.

Migrations now pending staging: 346–351. Deploy ordering note: 349/350/351
must land with or before the API build that writes those columns.
