# W26 Repair — review-AH findings

Resolution of every finding in `review-AH.md`. Code-only fixes; nothing
committed. Files touched:

- `backend/api/src/lib/sellerPerformance.ts`
- `backend/api/src/routes/sellerHub.ts`
- `backend/api/src/routes/listingTemplates.ts`
- `backend/api/src/db/migrations/347_listing_templates.sql` / `_down.sql`
  (header comments only)
- `web/src/lib/hooks/sell/useListingTemplates.ts`
- `web/src/lib/api/services/listingTemplates.ts` (docstring only)
- `web/src/components/sell/model/listingTemplate.ts` (docstring only)

## Per-finding status

### M1 — write pipeline + double evaluation on GET /seller-hub/programme — FIXED

`sellerHub.ts` (~1032): the route is now cache-first.

- **Warm path** — `getSellerMetrics(redis, sellerId)` hits the 24h cache →
  single `evaluateSellerProgramQualification` (pure JS over the cached
  snapshot + refreshes the qualification/tier projections). No SQL, no
  `seller_trust` upsert, no evidence writes. The daily
  sellerTrustRecompute worker owns the write pipeline.
- **Cold path** — cache absent/expired → `persistSellerMetrics` runs the
  full pipeline once. Its return type changed to
  `PersistSellerMetricsResult { metrics, qualification }` — the
  qualification it already evaluated inside the pass is handed back to
  the route, so the response never evaluates a second time.
  `processSellerTrustRecompute` ignores the return value — signature-safe.
- Unmeasured seller or failed in-pass evaluation → one fallback
  `evaluateSellerProgramQualification`, so the wire always carries
  per-criterion truth. Try/catch → 500 posture preserved.
- `getSellerDashboardData` is no longer used by this route (the
  dashboard's progress fields were never in the response).

### M2 — saveTemplate degraded on ANY create failure — FIXED

`useListingTemplates.ts`: new `isEndpointAbsentError(err)` — true only for
`ApiRequestError` with `status === undefined` (transport failure; fetchJson
wraps network/timeout as status-less), 404, or 405. `saveTemplate`'s catch
now:

- semantic refusal → returns `{ ok:false, reason:'limit' }` for
  409 + `TEMPLATE_LIMIT_REACHED` (reads `err.details.code` via `isRecord`),
  `{ ok:false, reason:'failed' }` for any other status — the caller toasts
  the real rejection; `localOnlyRef` is NOT flipped and nothing is saved
  locally. The server cap can no longer be bypassed by a rejected write.
- transport/404/405 → degrades to the local store for the session as before.

### L1 — stale 24h metrics cache on null recompute — FIXED

`sellerPerformance.ts` `persistSellerMetrics`: the `!metrics` early-return
now `redis.del`s `seller_perf:metrics`, `seller_perf:qualification` and
`seller_perf:tier` before returning null — a previously cached snapshot can
no longer project `measured:false` alongside a stale `qualified:true`/`tier`.
`createMockRedis` gained `del` to stay faithful to the ioredis surface.

### L2 — top_rated grantable with zero 90d dispatches — FIXED

`syncSellerProgrammeEvidence`: `top_rated` grant is now
`qualification.tier === 'TOP_PERFORMER' && metrics.ordersShipped90d > 0` —
mirroring the `fast_dispatch` guard. The tier computation itself is
untouched (pre-existing semantics); only the badge evidence write is gated.
Doc comment updated.

### L3 — documented 422 is actually 400 — FIXED (docs)

`routes/listingTemplates.ts` (:38 schema doc, :125 route doc) and
`services/listingTemplates.ts` (:16) now state 400 (ZodError → 400 via the
global error handler, index.ts:1925-1933). No 422 claims remain in the
template files.

### N1 — migration number drift — FIXED (docs)

"346" → "347" in `routes/listingTemplates.ts:15`,
`services/listingTemplates.ts:8`, `model/listingTemplate.ts:17`,
`useListingTemplates.ts:9`, and both migration file headers
(`347_listing_templates.sql:1`, `_down.sql:1`). Historical wave reports
(A/H) intentionally left as-is.

### L4 — 50-cap TOCTOU — FIXED

`POST /listing-templates` now runs inside a transaction on a checked-out
client (`db.connect()` + BEGIN/COMMIT, the chat.ts convention) holding
`pg_advisory_xact_lock(hashtextextended(seller_id, 0))`. A concurrent create
for the same seller serialises on the lock and re-counts on a fresh
snapshot, so two in-flight inserts can never both pass the check. The 409
`TEMPLATE_LIMIT_REACHED` contract is unchanged; the catch rolls back and
rethrows; the client is always released.

(The review's suggested single-statement `INSERT … SELECT … WHERE COUNT < 50`
was rejected: under READ COMMITTED both concurrent statements would still
evaluate the count against pre-commit snapshots and both insert. The lock is
the actually-airtight form and stays simple.)

### L5 — dead isError — FIXED (wired)

`load` now distinguishes failure kinds the same way `saveTemplate` does:
transport/404/405 → degrade to local (`isError` stays false — the feature
genuinely works); any other failure → `setIsError(true)` without flipping
`localOnlyRef`, so the picker's retry `EmptyState` (SellTemplates.tsx) is
reachable and `reload()` re-attempts the remote read.

## Verification

- `cd backend/api && npx tsc --noEmit` — clean.
- `cd web && npx tsc --noEmit` — clean.
- `npx tsx --test src/__tests__/bundleDiscountPricing.test.ts
  src/__tests__/sellerPerformance.test.ts` — 36/36 pass
  (bundleDiscountPricing untouched).
- `npx tsx --test src/__tests__/sellerHubBatchEdit.test.ts` — 9/9 pass.
- `routeRegistration.smoke.test.ts` — all 10 assertions pass; the runner
  then hangs on ioredis ECONNREFUSED retries (no local Redis in this env —
  pre-existing, same as noted in A-report).

## Notes / residual

- Warm-path staleness is bounded by the 24h metrics TTL: a seller whose
  orders aged out keeps a cached snapshot ≤24h, then the next GET runs the
  cold path → null → keys cleared → honest `measured:false`. Both `measured`
  and `qualified`/`criteria` always come from the same snapshot, so the
  wire can never contradict itself.
- Evidence rows are still only written by the worker / cold path — a GET
  on a warm cache performs no writes at all beyond the evaluator's own
  Redis projection refresh.
