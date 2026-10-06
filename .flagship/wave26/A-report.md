# W26-A — Top Seller programme: dead code → live surface

## Status: DONE

## What shipped

### Backend — `GET /seller-hub/programme` (new, additive)

`backend/api/src/routes/sellerHub.ts` — new route after `/seller-hub/overview`
(`app.get('/seller-hub/programme')`, ~line 1018). Same auth convention as the
file's other routes (`request.authUser` → 401). Redis is lazy-imported inside
the handler (`await import('../lib/redis.js')`, the routes/bots.ts precedent),
so `registerSellerHubRoutes({ app, readDb, db })` and all existing test call
sites are untouched — no index.ts or test churn.

Flow: `persistSellerMetrics(db, redis, sellerId)` recomputes metrics from
authoritative order/carrier facts (the same function the daily
sellerTrustRecompute worker runs), then `getSellerDashboardData(redis, …)`
projects the qualification verbatim. Response:

```json
{ "ok": true, "programme": {
    "measured": true,                       // false = no committed orders in 90d — never zeroed "facts"
    "tier": "standard|performer|top_performer",
    "qualified": true,
    "evaluatedAt": "…", "nextEvaluationAt": "…",
    "metrics": { lifetimeOrders, orders90d, sales90dGbp, averageShipTimeHours90d, cancellationRate90d, returnCaseRate90d } | null,
    "criteria": { lifetimeOrders, orders90d, sales90d, shipTime90d, cancellationRate90d, returnCaseRate90d },  // verbatim per-criterion met/value/threshold
    "thresholds": { performer: {…PROGRAM_CRITERIA base}, topPerformer: {…the 3 tighter criteria} }
}}
```

No criteria invented — every threshold is a `PROGRAM_CRITERIA` constant.

### Backend — evidence rows now written by the recompute pipeline

`backend/api/src/lib/sellerPerformance.ts` — `persistSellerMetrics` (the
function `processSellerTrustRecompute` already calls per seller, and the new
route calls per read) now:

1. calls `evaluateSellerProgramQualification(redis, sellerId)` against the
   just-cached metrics — wires the previously dead evaluator into the live
   path and refreshes the Redis qualification/tier/tier_changes projections;
2. calls new private `syncSellerProgrammeEvidence(db, sellerId, metrics,
   qualification)` which maintains the only two `seller_trust_evidence`
   codes this pipeline actually measures:
   - `top_rated` (tier `'top_performer'`) — only when the qualification
     lands TOP_PERFORMER; routes/sellers.ts projects this code as the public
     "top seller" badge, so a PERFORMER grant would overclaim.
   - `fast_dispatch` — `criteria.shipTime90d.met` AND `ordersShipped90d > 0`
     (a 0h average over zero dispatches is absence of evidence).
   - `responsive_seller` deliberately not written: no response-rate
     threshold exists in code — inventing one would fabricate a criterion.
   - `identity_checked`/`trader_verified` never touched (compliance
     producers own them).

   Grants upsert on `UNIQUE(seller_id, code)` with `measured_from =
   NOW()−90d`, `computed_at = NOW()`, `expires_at = NOW()+3d` (one missed
   daily sweep doesn't strip a badge, two do), `policy_version =
   'seller_programme_v1'`. Lapses expire the row (`expires_at = NOW()`) —
   every badge reader filters `expires_at > NOW()` — rather than deleting
   (audit survives) or revoking (stays an administrative action; the
   upsert's `WHERE state <> 'revoked'` never resurrects a revoked row).
   The whole block is try/catch-wrapped like the seller_trust upsert — a
   projection failure can't invalidate persisted metrics.

### Web — programme criteria surface

- `web/src/lib/api/services/sellerHub.ts` — `SellerProgramme` types +
  `fetchSellerProgramme()` (GET /seller-hub/programme), placed beside the
  standards client.
- `web/src/lib/hooks/seller-queries.ts` — `useSellerProgramme()`
  (live-only; fixture mode is disabled — the programme evaluates real
  order facts, so demo never fabricates criteria progress).
- `web/src/components/seller/settings/SellerProgrammeCriteria.tsx` (new) —
  flat hairline criteria list: status icon (check/warning) + label + tnum
  actual vs muted threshold; the 90-day activity OR-gate renders as one
  row ("6 orders · £532" vs "5 orders or £500"); a next-tier gap line
  ("To reach Top performer: …") computed from wire actuals vs wire
  thresholds; "Measured {timeAgo}" caption. Unmeasured sellers get the
  honest "not enough completed orders" note. No benefits claimed —
  visibility boosts are disabled server-side (VISIBILITY_BOOST all 1.0),
  so copy says "criteria progress", never rewards.
- `web/src/components/seller/settings/LiveStandardsSection.tsx` — new
  optional `programme`/`programmeLoading` props. When the wire lands, the
  criteria list **replaces** the raw metric dl (same numbers, progress
  semantics — no duplicate tier badge or metric rows), the defect list is
  suppressed (unmet criteria rows already carry the failures; the appeal
  flow still reads `defects` and is unaffected), and skeleton rows show
  while the programme query is in flight. If the endpoint errors, the
  existing metric list renders — graceful degradation, still truthful.
- `web/src/app/seller-hub/settings/page.tsx` — `useSellerProgramme()`
  wired into the existing "Seller standards" section (live branch only;
  demo keeps DemoStandardsSection).

Mounted in settings (where LiveStandardsSection already renders tier +
metrics) — integrated into that section rather than duplicated elsewhere.

## Verification

- `cd backend/api && npx tsc --noEmit` — clean.
- `cd web && npx tsc --noEmit` — clean.
- `node --import tsx --test src/__tests__/sellerPerformance.test.ts` — 20/20 pass.
- `node --import tsx --test src/__tests__/sellerHubBatchEdit.test.ts` — 9/9 pass.
- `sellerAway.test.ts` + `listingRiskEnforcement.test.ts` — all visible
  assertions pass; the runner then hangs on ioredis ECONNREFUSED retries
  (no local Redis in this env — pre-existing; `lib/queues` opens a
  connection at import). Unrelated to this change.

## Self-scorecard (settings surface, live mode)

Composition 3 · Hierarchy 3 · Density 3 · Interaction 3 · Truthfulness 4 ·
State coverage 3 — criteria list, next-tier line, skeleton, unmeasured and
fallback states all covered; no cards, no decorative chrome, hairline +
icon grammar only.

## Concerns / notes for parallel agents

- `persistSellerMetrics` now also writes evidence rows — it is invoked on
  every `GET /seller-hub/programme` (idempotent upserts, same posture as
  the existing seller_trust write).
- `seller_trust_evidence` evidence is bounded by a 3-day expiry; sellers
  who drop out of the measured window entirely keep a badge ≤3 days. A
  null-metrics recompute deliberately does NOT lapse evidence (null also
  means "query failed" — lapsing on error would strip badges spuriously).
- Copy is en-only screen-level copy per i18n conventions (no new
  chrome/stateCopy domains added).
- W26-C note: `SellerProgrammeCriteria` is a plain hairline list in
  settings/, not a DataTable — no overlap with the tables work.
- Visual QA: pending user review (fixture mode shows DemoStandardsSection
  only; the programme surface requires live mode).
