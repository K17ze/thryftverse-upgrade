# W26 Review — A (seller programme) + H (listing templates)

Scoped adversarial review of the two wave-26 backend changes and their web
surfaces. Review only — nothing was modified.

## Findings (ordered by severity)

### M1 — `GET /seller-hub/programme` runs a full write pipeline + double evaluation on every read

`backend/api/src/routes/sellerHub.ts:1045` calls `persistSellerMetrics(db, …)`
per GET. That single call executes, on the **primary write pool** (`db`, not
`readDb`):

- ~7 aggregate SQL queries (`recomputeSellerMetrics` sellerPerformance.ts:178-268
  + offer/review/watermark queries :341-364)
- 2 Redis `setex` (metrics :313, history :321)
- `seller_trust` upsert (:386-397)
- up to 2 `seller_trust_evidence` upserts via `syncSellerProgrammeEvidence` (:418)
- a full `evaluateSellerProgramQualification` (:417 → :659-676: qualification
  setex, tier setex, tier_prev get/setex, conditional lpush)

Then the route calls `getSellerDashboardData(redis, sellerId)` (sellerHub.ts:1046)
which **evaluates a second time** (sellerPerformance.ts:751 → :589-679), repeating
the Redis write set.

Impact: a GET that violates HTTP-safe semantics and amplifies writes. Mitigants:
React Query defaults cap the blast radius (`staleTime: 30_000`,
`refetchOnWindowFocus: false`, providers.tsx:20-22; `['seller','programme']` is
not in the focus-refetch families, queryFamilies.ts:43-98), so refetches happen
only on stale mount or explicit invalidation (appeal settle also invalidates,
seller-queries.ts:1249). Still, every fresh settings visit re-runs the entire
order/carrier aggregation on the write pool plus ~8 Redis ops + 3 upserts —
and the second `evaluateSellerProgramQualification` inside
`getSellerDashboardData` is pure duplicate work for this route.
Suggested follow-up: serve the cached projection within a short TTL (or pass
`readDb` to `persistSellerMetrics` for the recompute reads), and avoid the
second evaluation (the first qualification is already in scope in
`persistSellerMetrics`'s caller-visible result path).

### M2 — `useListingTemplates.saveTemplate` degrades on ANY create failure, bypassing the 50-cap and silently orphaning saved templates

`web/src/lib/hooks/sell/useListingTemplates.ts:108-117`: the `catch` around
`service.createListingTemplate` flips `localOnlyRef = true` and persists the
template to the localStorage store for **every** error — `fetchJson` throws
`ApiRequestError` on any non-2xx (http.ts:771-777), so semantic rejections
(409 `TEMPLATE_LIMIT_REACHED`, 400 validation, 401) are indistinguishable from
"endpoint absent". Consequences:

- The server's 50-per-seller cap is bypassed — a rejected save lands locally
  anyway, and the local store enforces its own separate 50
  (listingTemplateStore.ts:26,97).
- The locally-saved template is invisible next session: `load()`
  (useListingTemplates.ts:77-83) replaces state with the remote list when the
  fetch succeeds and never merges local rows — a template the user saw "saved"
  silently disappears from the picker once the endpoint recovers.

The degradation should only trigger on transport failures (network/404); a 4xx
with a wire body should surface `reason: 'limit' | 'failed'`.

### L1 — Stale Redis metrics produce a self-contradictory wire payload

When `recomputeSellerMetrics` returns null (orders aged past 90d, or query
failure — sellerPerformance.ts:213-219,280-287), `persistSellerMetrics` returns
early (:308-310) **without clearing** the cached `seller_perf:metrics` key
(24h TTL). The route then calls `getSellerDashboardData`, which evaluates
against the stale cache (:750-751). Response can therefore say
`measured: false, metrics: null` while `tier`/`qualified`/`criteria` reflect a
stale window (e.g. `qualified: true` from yesterday's metrics). The UI guards
correctly (`!programme.measured` → honest unmeasured note,
SellerProgrammeCriteria.tsx:85-92), but the wire is internally inconsistent and
any other consumer would read stale qualification. Related: the skipped evidence
sync here is deliberate and safe — the last grant's stamped `expires_at`
(≤3 days) still bounds the badge; the report's ≤3d claim holds.

### L2 — `top_rated` evidence can be granted with zero dispatches in the window

`recomputeSellerMetrics` sets `averageShipTimeHours90d = 0` when
`shippedOrders === 0` (:247-252), and the evaluator's ship-time test is
`m.averageShipTimeHours90d <= maxShipTimeHours` (:611) — vacuously true on zero
dispatches. A seller with ≥100 lifetime shipped + ≥£500 sales90d + **0 shipped
in 90d** qualifies `TOP_PERFORMER` → `top_rated` evidence row granted
(:472-477), which routes/sellers.ts projects as the public "top seller" badge.
`fast_dispatch` correctly guards `ordersShipped90d > 0` (:480-481); `top_rated`
inherits the evaluator's vacuous pass. Pre-existing evaluator semantics, but
this diff is what makes it badge-bearing — cuts against migration 205's "no
badge without evidence" doctrine (205_profile_projection_domain.sql:20).

### L3 — Documented "422" on photos/media is actually a 400

`.strict()` violations throw `z.ZodError`, which the global error handler maps
to **400** (index.ts:1925-1933), not the 422 claimed in listingTemplates.ts:14-15,
listingTemplates.ts:39, services/listingTemplates.ts:16 and H-report.md:20-21.
Rejection works correctly (media can never persist) — only the status code
differs from the documented contract. Sibling routes that want 422 hand-code it
(e.g. catalogImports.ts 422s).

### L4 — 50-cap TOCTOU race

POST /listing-templates does `SELECT COUNT` then `INSERT`
(listingTemplates.ts:130-153) with no transaction, advisory lock, or DB
constraint enforcing the ceiling. Two concurrent creates both pass the count
check → a seller can land a few rows over 50. Bounded harm (scaffolding rows),
but the stated invariant isn't airtight. A `CHECK`/`pg_advisory_xact_lock` or
single-statement `INSERT … SELECT … WHERE (SELECT COUNT(*)) < 50` would close it.

### L5 — `isError` in `useListingTemplates` is dead state

`load` never sets `isError(true)` — every failure path resolves into the local
store with `isError(false)` (useListingTemplates.ts:91-93). The picker's
retry `EmptyState` (SellTemplates.tsx:159-167) is unreachable. Either wire a
real failure case or drop the state.

### N1 — Migration number drift (doc-only)

On-disk file is `347_listing_templates.sql` but its header says "346"
(347_listing_templates.sql:1), the down file says "346_listing_templates"
(347_listing_templates_down.sql:1), and code comments cite "migration 346"
(listingTemplates.ts:15, listingTemplate.ts:17, useListingTemplates.ts:9,
services/listingTemplates.ts:8, H-report.md:11). 346 was taken by
`346_bundle_discount_pct.sql` from the parallel wave — no collision, but every
reference is off by one.

## Verified clean (explicitly checked, no findings)

- **Evidence upsert transactional posture**: all callers pass the `Pool`, not a
  transaction client (sellerTrustRecomputeHandler.ts:15,45; sellerHub.ts:1045) —
  autocommit, matching the pre-existing `seller_trust` upsert posture. The whole
  block is try/catch-isolated so a projection failure can't invalidate persisted
  metrics (sellerPerformance.ts:416-425).
- **≤3d expiry claim — verified**: grants stamp `expires_at = NOW()+3d` (:490),
  lapses set `expires_at = NOW()` (:516). A null-metrics recompute skips the
  sync entirely (early return :308-310) so the last grant's stamped expiry —
  ≤3d — still bounds the badge even though the worker never re-selects sellers
  whose orders aged out (sellerTrustRecomputeHandler.ts:32-38 filters
  `paid_at >= 90d`). Stale-but-bounded, exactly as reported.
- **`WHERE state <> 'revoked'` — exists and works** (sellerPerformance.ts:500).
  `state` CHECK allows only `'active'|'revoked'` (205:83-84), so a revoked row
  hits the DO UPDATE's WHERE-false path → no-op, never resurrected. The lapse
  path also filters `state='active'` (:517). The upsert correctly does NOT
  reset `state`.
- **Conflict target valid**: `UNIQUE(seller_id, code)` exists (205:96).
  Deterministic id `ste_{seller}_{code}` (:502) can't collide across claims.
- **Concurrent recompute race**: grant upsert and lapse UPDATE are each atomic;
  worst case is last-writer-wins between near-identical measurements — benign.
- **Ownership scoping**: all five verbs bind `seller_id = resolveAuthenticatedUserId(request)`
  (listingTemplates.ts:109,127,162,199,221) — no cross-seller read/write;
  PATCH/apply 404 without leaking existence; DELETE idempotent + owner-scoped.
- **Auth correctness**: global preHandler authenticates every non-public route
  (index.ts:1854-1896); the programme route also checks `request.authUser` → 401
  (sellerHub.ts:1028-1032); `resolveAuthenticatedUserId` throws → 401
  (index.ts:1732-1735).
- **Redis import failure mode**: lazy `await import('../lib/redis.js')` matches
  the bots.ts:1693 precedent; a Redis outage surfaces as an honest 500.
- **Migration 347 correctness**: `seller_id TEXT REFERENCES users(id) ON DELETE
  CASCADE` matches `users.id TEXT` (001_init.sql:2) and sibling cascade
  convention; `(seller_id, updated_at DESC)` index supports the list ORDER BY;
  down migration is a clean drop. 347 is the latest sequence number on disk.
- **index.ts registration**: import :378, call :42599 next to
  `registerListingIntelligenceRoutes` — correct additive placement.
- **Apply path canonicalises like draft resume**: `draftPatchFromTemplate`
  uses `canonicalCategoryId`/`canonicalSubcategoryId(category, …)`/
  `canonicalCondition` (listingTemplate.ts:156-161) — identical calls to
  `useSellDraftPersistence.ts:106-114`. Unknown keys drop via
  `normaliseTemplateFields` (:120-144) on both wire and local records.
- **Fixture/live truth boundary**: fixture mode seeds `localOnlyRef=true` and
  never calls the service (useListingTemplates.ts:73); no copy presents local
  templates as server-persisted; SellTemplates copy is honest about scope
  ("photos and title always stay per-item", SellTemplates.tsx:217).
- **Unmeasured degradation**: `useSellerProgramme` is live-only
  (seller-queries.ts enabled flag); query error → `programme=null` → standards
  metric list renders; `measured:false` → honest "not enough completed orders"
  note; no benefits claimed anywhere (VISIBILITY_BOOST all 1.0,
  sellerPerformance.ts:133-137).

## Summary

2 medium (write-on-GET amplification incl. double evaluation; silent
local-degradation on semantic create failures), 4 low, 1 doc nit. No
correctness or security defects found in auth, ownership scoping, evidence
revocation, or migration integrity.
