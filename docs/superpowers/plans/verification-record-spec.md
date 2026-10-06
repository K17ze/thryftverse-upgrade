# VerificationRecord — spec for O3 (P0 trust gap)

**Status:** design — no code in this change.
**Branch:** `feat/product-detail-contract-media-device-closure`
**Finding:** O3 — ThryftVerse has no durable `VerificationRecord`: no itemised QC checklist artefact, no three-state verdict, no dual-visible QC report, no per-path SLA, no payout-on-verification coupling.
**Competitor contract:** `docs/research/uiux-parity-2026-10/05-competitor-adjacent-set.md` §3 rows "Verification SLA, published per path", "Seller payout trigger", "Verification method disclosure", "Shipping-path trust taxonomy", "Inspection record", "Buyer decision window post-QC" (and §5 item 4).

---

## 0. What exists today — honest inventory

Read before implementing; every claim below is greppable.

### Real backend assets

| Asset | Where | What it does |
|---|---|---|
| Order status enum | `backend/api/src/db/migrations/313_order_carrier_failure_statuses.sql` | `orders.status ∈ {created, paid, shipped, delivered, completed, cancelled, refunded, refunding, delivery_failed, returned}` (TEXT + CHECK, widened from 003/280). |
| Verification request flag | `backend/api/src/db/migrations/286_order_verification_requested.sql` | `orders.verification_requested BOOLEAN` — a request marker only. No fee, no SLA, no artefact. Part of the order idempotency request hash. |
| Authentication pipeline | `backend/api/src/lib/authenticationPipeline.ts` | Tiered (1–4 by item value: `<£100` AI-only, `£100–500` AI+expert, `£500–2000` AI+physical, `>£2000` lab). **Redis-only** — request under `auth:request:auth_order_{orderId}` with a 90-day TTL, certificates `auth:certificate:{CERT-*}` with a 1-year TTL. Statuses: `pending_ai_triage → ai_triage_complete → pending_expert_review → expert_review_complete → pending_lab_analysis → lab_analysis_complete → {authenticated, counterfeit, inconclusive, cancelled}`. AI triage is simulated and honestly labelled `isPreliminary: true`. |
| Pipeline read route | `backend/api/src/routes/authentication.ts` | `GET /orders/:orderId/authentication` (party-gated; merges the durable flag with the Redis record; reports `request_pending` + `persistence: 'ephemeral'` when Redis is absent — never fabricates an in-flight check). `GET /authentication/certificates/:certificateId` (public capability URL). |
| Checkout wiring | `backend/api/src/index.ts:33887, 34408, 34840` | `POST /orders` / `PATCH /orders/:orderId/checkout` accept `verificationRequested`; post-commit they call `createAuthenticationRequest(redis, …)` best-effort. A Redis failure leaves only the durable flag — by design, healable on replay. |
| Escrow release | `backend/api/src/index.ts:5574` (`releaseCommerceOrderEscrowToSeller`), migration `092_buyer_protection_hold.sql` | Escrow releases on (a) buyer "Everything is OK" → `POST /orders/:orderId/deliver` (index.ts:36600) → `completed`, or (b) `POST /ops/escrow/release-sweep` (index.ts:13834) when `escrow_release_scheduled_at <= NOW()` (delivered + `BUYER_PROTECTION_HOLD_HOURS`, default 48) and no open support ticket (`buyer_protection`, `item_not_as_described`, `refund_request`, `return`), open `return_cases`, open `payment_disputes`, carrier `returned` event, or pending `seller_first_sale_reviews`. Writes `seller_payable_release` ledger entries with rolling-reserve splits. |
| Order timeline | `backend/api/src/db/migrations/071_commerce_checkout_exclusivity.sql` | `order_events` append-only, `(order_id, deduplication_key)` unique — the durable timeline. |
| Domain events | `backend/api/src/db/migrations/069_transactional_domain_outbox.sql` + `workers/handlers/outboxDrainHandler.ts` | `domain_outbox` — transactional event emission with `deduplication_key UNIQUE`, `available_at`, bounded retry/dead-letter. |
| Carrier truth | `backend/api/src/db/migrations/019_order_parcel_events.sql`, `applyOrderParcelEvent` (index.ts:5993) | `order_parcel_events` — single-leg seller→buyer carrier events (`picked_up`, `in_transit`, `out_for_delivery`, `delivered`, `collection_confirmed`, `delivery_failed`, `returned`, `handoff_asserted`, `lost`, `damaged`). **There is no seller→Thryft→buyer hub leg anywhere in the schema.** |
| Refunds | `backend/api/src/routes/refunds.ts`, `returns.ts` | `POST /orders/:orderId/refund-execute`, `payment_refunds` ledger, `postCommerceOrderRefundLedgerReversal`, `return_cases` with inspection/remedy steps. |
| Purchase-time terms | `backend/api/src/db/migrations/173_seller_rights_snapshot.sql` | `order_seller_rights_snapshot` (immutable): `dispatch_sla_days`, `buyer_protection_version`, etc. |
| Notifications | `backend/api/src/lib/notificationEventRegistry.ts` | `order_*` event family (`order_paid`, `order_dispatched`, … `order_dispatch_sla_breach`), aggregation per order. |
| Chat cards | `backend/api/src/lib/orderChatCards.ts` | `emitOrderCommerceCard` — deduped in-thread cards `chatmsg_order:{orderId}:{stateType}`; `stateType` union is a closed list. |
| Media | `backend/api/src/db/migrations/074_authoritative_media_lifecycle.sql` | `media_assets` — owned media rows, the right home for QC evidence photos. |
| SLA sweep pattern | `backend/api/src/workers/handlers/slaEscalationHandler.ts`, `POST /ops/escrow/release-sweep` | Periodic breach marking + manual ops-triggered sweep — the pattern the verification SLA sweep follows. |
| Migration runner | `backend/api/src/db/migrate.ts` | Sequential numbered `NNN_name.sql` + `NNN_name_down.sql`, sha256 checksum in `schema_migrations`. **Next free number: 355.** |

### Real web assets

| Asset | Where | What it renders |
|---|---|---|
| `/verification` | `web/src/app/verification/page.tsx` → `components/verification/VerificationFlow.tsx` | **KYC identity verification** (Intro → Identity → Document → Review → Status), fixture-simulated review honestly labelled. Not item QC. |
| `/verification/demands` | `web/src/app/verification/demands/page.tsx` → `DemandList` | **Co-Own seller verification demands** (`contracts/verification.ts`: `SellerVerificationDemand`, types `authenticity/possession/condition/inspection`, `InspectorVerdict = compliant|failed|inconclusive`) — demands on fractionalised assets under the recourse agreement (migration 101). A different concept from order QC. |
| Order-detail verification row | `web/src/components/orders/OrderAuthenticationSection.tsx` + `orderAuthenticationPresentation.ts` | Flat icon + label + one honest detail line; `OrderAuthenticationStatus` (`contracts/domain.ts:687`) already mirrors the pipeline statuses + `not_requested`/`request_pending`. Explicitly notes "no fabricated review timeline — the backend exposes no SLA". |
| Checkout toggle | `web/src/components/checkout/VerificationSection.tsx`, `CheckoutAside.tsx:41-42,126` | `verification: boolean`, `autoVerified: boolean` props; label `Included`/`Free`. `autoVerified = items.some(l => l.price >= AUTHENTICATION_THRESHOLD_GBP)` (`useCheckoutWorkflow.ts:242`, `AUTHENTICATION_THRESHOLD_GBP = 150` in `lib/data/fixtures-commerce.ts:676`). |

### Gaps the contract exposes (say these plainly)

1. **No durable record.** The pipeline's entire working state is Redis with a 90-day TTL. `GET /orders/:orderId/authentication` already has to confess `persistence: 'ephemeral'`. There is no table a receipt, a dispute, or a regulator could read after the fact.
2. **No physical inspection flow.** Shipping is single-leg seller→buyer. StockX/GOAT's "intercept in transit" and Vestiaire's in-hand QC do not exist as a fulfilment topology. This spec therefore builds the record for the **remote** pipeline (AI triage + remote expert review of seller/listing photos and details) and the **pre-verified** path (a listing that already carries a live badge at checkout). It does not pretend a hub exists.
3. **Backend never enforces the threshold.** `AUTHENTICATION_THRESHOLD_GBP` is a frontend fixture constant; `autoIncluded` is a client-side claim. The backend only honours the explicit `verificationRequested` flag.
4. **Payout ignores verification entirely.** Escrow releases on delivered+hold or buyer confirm; a Redis pipeline state can neither block nor trigger it.
5. **No SLA, no verdict artefact, no buyer decision window** — all three are absent end to end.

---

## 1. Entity — `VerificationRecord` schema

**Migration: `355_verification_records.sql` + `355_verification_records_down.sql`** (next free number after `354_combined_postage.sql`; paired down-file per runner convention).

```sql
-- Verification paths. The three named trust paths, honest to what exists:
--   remote_check   — verify-then-dispatch via photo/detail examination
--                    (the only "verify-then-ship" Thryft can truthfully run:
--                    there is no hub, so the check happens on evidence, in
--                    the paid→shipped window, before the seller dispatches).
--   pre_verified   — the listing carried a live EXPERT_VERIFIED /
--                    LAB_CERTIFIED verification record at checkout; ships
--                    immediately, payout accelerates (§2).
--   none           — no verification on this order (records are not created).
CREATE TABLE verification_records (
  id                  TEXT PRIMARY KEY,                -- 'vr_<uuid>'
  order_id            TEXT REFERENCES orders(id) ON DELETE CASCADE,
  listing_id          TEXT NOT NULL REFERENCES listings(id) ON DELETE RESTRICT,
  buyer_id            TEXT REFERENCES users(id) ON DELETE SET NULL,
  seller_id           TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,

  -- order_id NULL while the record is a listing-level (seller-initiated,
  -- pre-sale) verification; bound at checkout when the order consumes it.
  -- One record per order; a listing may accumulate several records over
  -- time but at most one may be 'live' for it (partial index below).

  path                TEXT NOT NULL
    CHECK (path IN ('remote_check', 'pre_verified')),

  -- Lifecycle (§2). Deliberately NOT the pipeline's AuthenticationStatus —
  -- this is the durable, party-facing state; pipeline statuses map onto it.
  status              TEXT NOT NULL DEFAULT 'requested'
    CHECK (status IN (
      'requested',            -- created; awaiting triage start
      'in_triage',            -- AI photo triage running/complete, routing
      'in_review',            -- human reviewer assigned or checking
      'verdict_recorded',     -- verdict set; buyer decision window may be open
      'verified',             -- terminal-good: verdict accepted/auto-accepted
      'rejected',             -- terminal-bad: differs_drastically and refund path engaged
      'cancelled'             -- order cancelled/refunded before completion
    )),

  -- Three-state verdict (Vestiaire contract). NULL until verdict_recorded.
  verdict             TEXT
    CHECK (verdict IN ('matches', 'differs_acceptable', 'differs_drastically')),
  verdict_notes       TEXT,                              -- reviewer-visible summary, party-visible
  verdict_recorded_at TIMESTAMPTZ,
  verdict_recorded_by TEXT REFERENCES users(id) ON DELETE SET NULL,  -- inspector

  -- Method disclosure (GOAT honesty row): what was actually examined.
  method              TEXT
    CHECK (method IN ('ai_photo_triage', 'remote_expert', 'lab')),
  method_detail       JSONB NOT NULL DEFAULT '{}'::jsonb, -- e.g. {"tier":2,"checksVersion":1}

  -- Authenticity outcome projected from the pipeline (separate from the
  -- listing-match verdict: an authentic item can still differ from listing).
  authenticity_result TEXT
    CHECK (authenticity_result IN ('authentic', 'counterfeit', 'inconclusive')),

  -- Inspector + pipeline linkage
  inspector_id        TEXT REFERENCES users(id) ON DELETE SET NULL,
  inspector_claimed_at TIMESTAMPTZ,
  pipeline_request_id TEXT,                              -- auth_order_{orderId} / auth_* Redis id
  certificate_id      TEXT,                              -- CERT-* once issued

  -- SLA (per path, §2.3)
  sla_due_at          TIMESTAMPTZ,                       -- verdict deadline
  sla_breached_at     TIMESTAMPTZ,
  sla_breach_notified_at TIMESTAMPTZ,

  -- Buyer decision window (Vestiaire 72h) — set only when
  -- verdict IN ('differs_acceptable','differs_drastically').
  buyer_decision_due_at TIMESTAMPTZ,
  buyer_decision      TEXT
    CHECK (buyer_decision IN ('accepted', 'refund_requested', 'auto_refund')),
  buyer_decided_at    TIMESTAMPTZ,

  -- Dispatch gate: for remote_check, seller dispatch is blocked until
  -- verified (or buyer accepts a differs_* verdict). Denormalised flag for
  -- the shipping-label route to read without joining.
  dispatch_released_at TIMESTAMPTZ,

  version             INTEGER NOT NULL DEFAULT 1,        -- optimistic concurrency
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- One verification record per order.
CREATE UNIQUE INDEX verification_records_order_idx
  ON verification_records (order_id) WHERE order_id IS NOT NULL;

-- At most one live (non-terminal) record per listing.
CREATE UNIQUE INDEX verification_records_live_listing_idx
  ON verification_records (listing_id)
  WHERE status NOT IN ('verified', 'rejected', 'cancelled');

-- Inspector queue + SLA sweep.
CREATE INDEX verification_records_queue_idx
  ON verification_records (status, sla_due_at ASC)
  WHERE status IN ('requested', 'in_triage', 'in_review');
CREATE INDEX verification_records_decision_due_idx
  ON verification_records (buyer_decision_due_at)
  WHERE status = 'verdict_recorded' AND buyer_decision IS NULL;
```

```sql
-- Itemised QC checklist — one row per check item per record.
-- Check catalogue is versioned in code (checksVersion in method_detail);
-- rows are seeded from it when the record enters in_triage.
CREATE TABLE verification_record_checks (
  id                  BIGSERIAL PRIMARY KEY,
  record_id           TEXT NOT NULL REFERENCES verification_records(id) ON DELETE CASCADE,
  check_code          TEXT NOT NULL,          -- e.g. 'item_identity', 'condition_vs_listing'
  label               TEXT NOT NULL,          -- human label snapshot at seed time
  required            BOOLEAN NOT NULL DEFAULT TRUE,
  state               TEXT NOT NULL DEFAULT 'unchecked'
    CHECK (state IN ('unchecked', 'pass', 'fail', 'not_applicable')),
  note                TEXT,                   -- inspector note for this item (party-visible on fail)
  evidence_media_ids  TEXT[] NOT NULL DEFAULT '{}',  -- media_assets ids
  checked_at          TIMESTAMPTZ,
  checked_by          TEXT REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE (record_id, check_code)
);

-- Append-only record audit — mirrors order_events / live_lot_events shape.
CREATE TABLE verification_record_events (
  id                  BIGSERIAL PRIMARY KEY,
  record_id           TEXT NOT NULL REFERENCES verification_records(id) ON DELETE CASCADE,
  event_type          TEXT NOT NULL,          -- 'created','triage_started','check_updated',
                                              -- 'verdict_recorded','buyer_accepted',
                                              -- 'buyer_refund_requested','auto_refund',
                                              -- 'sla_breached','dispatch_released', ...
  actor_id            TEXT REFERENCES users(id) ON DELETE SET NULL,
  actor_kind          TEXT NOT NULL DEFAULT 'system'
    CHECK (actor_kind IN ('buyer','seller','inspector','system')),
  deduplication_key   TEXT,
  metadata            JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (record_id, deduplication_key)
);
```

```sql
-- orders gains the gate columns the escrow/release paths read without a join.
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS verification_record_id TEXT
    REFERENCES verification_records(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS verification_path TEXT
    CHECK (verification_path IN ('remote_check', 'pre_verified'));
-- (orders.verification_requested stays: it is the purchase-time request
-- marker; verification_record_id is the produced artefact.)
```

**Standard checklist seed** (`check_code` set, `checksVersion: 1`, category-agnostic minimum; category packs extend later — see §6):

| check_code | label | required |
|---|---|---|
| `item_identity` | Item matches listing title, brand and variant | yes |
| `condition_vs_listing` | Condition consistent with the listing's declared condition | yes |
| `authenticity_signals` | No counterfeit indicators in photos/details | yes |
| `completeness` | Accessories/parts described in the listing are present in evidence | no |
| `photo_evidence_quality` | Seller/listing photos are sufficient to judge the above | yes |

Checklist items are per-item three-state (`pass`/`fail`/`not_applicable`) with optional note + `media_assets` evidence refs. A verdict cannot be recorded while any `required` check is `unchecked` (enforced in the route, and honestly surfaced — see §6 partial-QC).

### How the record is born

1. **Checkout-initiated (`remote_check`).** `POST /orders` / `PATCH …/checkout` with `verificationRequested: true`, **or** server-computed auto-include: the backend now enforces the threshold the frontend already advertises — `orders.subtotal_gbp >= config.verificationAutoIncludeGbp` (new config, default `150`, replacing the fixture-only `AUTHENTICATION_THRESHOLD_GBP`; the checkout quote/confirm response exposes `verification: {requested, autoIncluded, thresholdGbp}` so the client stops owning the rule). Record is created **in the order transaction** (`status='requested'`, `path='remote_check'`), not post-commit — the artefact is part of the order contract, so it must not be best-effort. The Redis pipeline kick stays best-effort post-commit and heals via `pipeline_request_id` reconciliation.
2. **Pre-verified (`pre_verified`).** At order creation, if the listing has a `verified` non-order record (or an unexpired `certificate_id`) issued within `verificationBadgeValidityDays` (default 365, matching the 1-year cert TTL), the record is *rebound* to the order (`order_id`, `buyer_id` set), `path='pre_verified'`, already terminal `verified`. No new inspection is claimed — method disclosure carries the original method.
3. **Seller-initiated listing verification** (`requestedBy='seller'` today, Redis-only) becomes a `verification_records` row with `order_id NULL`. This is the only honest way `pre_verified` inventory comes to exist.

---

## 2. State machine

### 2.1 Record lifecycle

```
requested ──► in_triage ──► in_review ──► verdict_recorded ──► verified ──► (dispatch_released)
    │             │             │               │
    │             │             │               ├─ verdict=differs_* → buyer_decision_due_at = now+72h
    │             │             │               │      ├─ buyer_decision=accepted      → verified
    │             │             │               │      ├─ buyer_decision=refund_requested → rejected → refund path
    │             │             │               │      └─ silence at due_at → buyer_decision=auto_refund → rejected → refund path
    │             │             │               │
    │             │             │               └─ verdict=matches → verified immediately (no buyer window;
    │             │             │                  Vestiaire only gives the window on non-match)
    ▼             ▼             ▼
  cancelled (order cancelled/refunded at any pre-terminal point → record 'cancelled')
```

- `in_triage` ↔ `in_review` may iterate (AI pass → reviewer; reviewer requests more evidence → stays `in_review`, SLA continues — no reset).
- SLA breach (`sla_due_at` passed, still non-terminal): `sla_breached_at` set, event `sla_breached`, both parties notified. Breach is **marked, not auto-failed** — same posture as `slaEscalationHandler` (record the breach, notify, keep working). A second threshold `sla_hard_fail_at = sla_due_at + 72h` may auto-refund *only if* `method='ai_photo_triage'` never engaged a human — the honest rule: we never auto-pass, we auto-refund on hard breach.

### 2.2 Coupling to `orders.status` and escrow (payout-on-verification)

```
orders:   created → paid → shipped → delivered → completed
                        ▲
                        │ remote_check orders: dispatch gate —
                        │ POST /orders/:id/shipping-label + fulfilment routes
                        │ return 409 VERIFICATION_PENDING until
                        │ record.dispatch_released_at IS NOT NULL
                        │ (record verified, or buyer accepted differs_*)
```

- **Verification gate on escrow.** `POST /orders/:orderId/deliver` and `/ops/escrow/release-sweep` gain a blocking condition alongside the existing dispute/ticket/return checks: if `orders.verification_record_id` points at a record in a non-terminal state, or in `verdict_recorded` with an open buyer window, escrow does **not** release. Terminal `verified` removes the block. `rejected` routes the money to the refund path (existing `refund-execute` machinery), never to the seller.
- **Payout trigger per path (honest divergence from the competitor letter):**
  - `pre_verified`: escrow release is keyed to **first carrier custody event** (`picked_up`/`in_transit`/`collection_confirmed` in `order_parcel_events`) rather than `delivered + hold`; `releaseCommerceOrderEscrowToSeller` metadata `releasePolicy: 'pre_verified_at_handoff'`. This is the truthful form of StockX's "pays at sale" — we do not hold inventory, so paying before the carrier has the parcel would fund a seller who never ships. The competitor-facing promise kept verbatim: **pre-verified pays on handoff, not on delivery+hold.**
  - `remote_check`: verification *passed* releases the **dispatch gate** (seller can ship); money still moves on delivery+hold / buyer-confirm. Payout literally "at verification" would pay a seller before the item exists in transit — diverged deliberately, documented in the payout metadata and in §6.
- Ledger release entries carry `metadata.verificationRecordId` and `releasePolicy` so accounting can attribute every payout to its trigger.

### 2.3 Per-path SLA (the published promise)

| path | promise | `sla_due_at` |
|---|---|---|
| `remote_check` | Verdict within **2 business days** of order `paid`; **5** with QA escalation (StockX's 1–2 / 3–5 adapted — we start the clock at paid, not arrival, because there is no arrival) | `paid_at + 2 business days`; extended to `+5` on escalation (`verification_record_events` `escalated`) |
| `pre_verified` | None — the check predates the sale. "Ships immediately" is governed by the existing `order_seller_rights_snapshot.dispatch_sla_days` | `NULL` |
| Buyer decision window | **72h** from `verdict_recorded_at`, only on `differs_*` verdicts; auto-refund on silence (Vestiaire) | `buyer_decision_due_at` |

Business-day computation reuses the same calendar helper as dispatch-SLA code (or lands in `lib/verificationRecord.ts` if none exists — implementer's first check: `grep -rn "business" backend/api/src/lib`).

### 2.4 Sweep

New worker `verificationSlaSweepHandler` (pattern: `slaEscalationHandler` + escrow release-sweep), plus `POST /ops/verification/sla-sweep` for manual runs:

1. Mark `sla_breached_at` where due; emit `sla_breached` event + notifications once (`sla_breach_notified_at` dedupes).
2. Close buyer-decision windows: `buyer_decision_due_at <= now() AND buyer_decision IS NULL` → `buyer_decision='auto_refund'`, `status='rejected'`, enqueue refund via the existing refund path in a per-order transaction with `deduplication_key='verification.auto_refund:{recordId}'`.
3. Reconcile orphan flags: `orders.verification_requested = true AND verification_record_id IS NULL AND created_at < now() - interval '1 hour'` → create the record (self-healing the current Redis-only failure mode).

All sweep writes are idempotent: SKIP LOCKED batch claim, dedup-keyed events, `ON CONFLICT DO NOTHING` — same disciplines as the escrow sweep at index.ts:13834.

---

## 3. API surface

New module `backend/api/src/routes/verificationRecords.ts`, registered beside `registerAuthenticationRoutes` (index.ts:414). Auth follows existing conventions: party-gate by `orders.buyer_id`/`seller_id`, inspector routes under the ops-auth role used by `/ops/*` (inspector = `authUser.role === 'admin'` or new `'inspector'` role claim — flag the role decision to the implementer; do not invent a new auth subsystem).

### Party-facing (buyer + seller — the dual-visible report)

```
GET  /orders/:orderId/verification
     → { ok, verification: {
         recordId, path, status, method, methodLabel,     // honest method copy
         verdict, verdictNotes, verdictRecordedAt,
         checks: [{ checkCode, label, state, note, evidenceMedia: [{id, url, …}] }],
         slaDueAt, slaBreachedAt,
         buyerDecisionDueAt, buyerDecision,
         certificateId,                                  // when issued
         timeline: [...verification_record_events projected] } }
     200 with verification:null when no record (honest absence — the existing
     'not_requested' convention). Both parties see the same payload; inspector
     identity is reduced to a role label, never a user id.
```

`GET /orders/:orderId/authentication` (existing) is kept and re-based on the record: it reads `verification_records` first, falls back to the Redis pipeline only for pre-migration rows, and drops the `persistence:'ephemeral'` confession for any order with a record.

### Buyer decision (only while `status='verdict_recorded'` and verdict ≠ matches)

```
POST /orders/:orderId/verification/accept           → buyer_decision='accepted', record verified, dispatch released
POST /orders/:orderId/verification/request-refund   → buyer_decision='refund_requested', record rejected,
                                                      opens refund via existing machinery (support ticket topic
                                                      'buyer_protection' + refund-execute, not a parallel flow)
```
Both buyer-auth'd, idempotent (repeat → 200 same state), 409 when no window is open.

### Inspector-facing (ops role)

```
GET  /ops/verification/queue?status=&breached=&limit=     — SKIP LOCKED-compatible list, SLA-sorted
GET  /ops/verification/:recordId                          — full record incl. internal notes + pipeline state
POST /ops/verification/:recordId/claim                    — sets inspector_id/claimed_at; 409 if claimed by another
PUT  /ops/verification/:recordId/checks                   — bulk upsert of check rows (partial save legal;
                                                          body {items:[{checkCode,state,note,evidenceMediaIds}]},
                                                          guarded by record version)
POST /ops/verification/:recordId/verdict                  — {verdict, verdictNotes, authenticityResult?,
                                                             methodDetail?, certificateId?} + Idempotency-Key;
                                                          refuses while required checks unchecked (422
                                                          VERIFICATION_INCOMPLETE, listing which)
POST /ops/verification/sla-sweep                          — manual sweep trigger (batchSize param, like escrow)
```

### Events emitted (all dedup-keyed)

- `order_events` rows on the order: `order.verification_requested`, `order.verification_in_review`, `order.verification_verdict` (metadata carries verdict), `order.verification_verified`, `order.verification_rejected`, `order.verification_sla_breached`, `order.verification_decision_due`.
- `domain_outbox`: `order.verification.verdict_recorded`, `order.verification.completed` (verified|rejected) — downstream consumers (analytics, seller trust) subscribe to these, not to table polls.
- `notificationEventRegistry.ts` additions: `order_verification_verdict` (both parties), `order_verification_decision_required` (buyer), `order_verification_sla_breached` (both), `order_verification_refund_initiated` (both). Aggregation key `order:{orderId}` per the existing family.
- `orderChatCards.ts`: extend `OrderCommerceCardState` with `order_verified` and `order_verification_failed` — dedup falls out of the existing `chatmsg_order:{orderId}:{stateType}` id.
- Seller-trust integration: a `counterfeit`/`differs_drastically` outcome inserts a `seller_trust_evidence` row (migration 205's evidence-backed claims) so the verdict feeds the existing trust projection rather than floating free.

---

## 4. UI surface

### Order detail — `/orders/[id]` (primary surface; both parties load it)

`OrderAuthenticationSection` becomes the entry to a real report. New component `components/orders/OrderVerificationReport.tsx` (or extended section — implementer's call, but the screen keeps its flat-canvas grammar):

- **Verdict line, three honest states** — distinct treatment per verdict: `matches` (success tone, "Checked — matches the listing"), `differs_acceptable` (info/warning, "Checked — differs from the listing in a way we consider acceptable; details below"), `differs_drastically` (danger, "Checked — differs drastically from the listing"). No badge chrome beyond what the backend evidences (DESIGN-SYSTEM trust rules).
- **Itemised checklist** — per-item state icon + label + inspector note on fail; evidence photos as thumbnails. `unchecked` items are visible as "not yet checked" while in-flight — never hidden, never faked.
- **SLA line** — "Check due by {date}" while in-flight; "Check is taking longer than promised — we're on it" when `sla_breached_at` (honest breach copy, no fake precision).
- **Buyer decision block** — only on `differs_*`: "Accept this item" / "Full refund" with the 72h countdown rendered from `buyer_decision_due_at`; on silence the UI states the auto-refund plainly.
- **Certificate link** — `certificateId` links to the existing public `/authentication/certificates/:id` JSON (or a thin page — see below).
- **Empty/pending states** — `verification: null` renders nothing (today's convention); `requested`/`in_triage` render the checklist skeleton of real check labels with `unchecked` states — never a fabricated progress bar or fake %.

`orderAuthenticationPresentation.ts` gains mappings for the new record statuses; `OrderAuthenticationStatus` in `contracts/domain.ts:687` is extended (or a parallel `OrderVerification` contract added in `contracts/verification.ts` — prefer the latter; the co-own file already owns verification contracts).

### Checkout

- `VerificationSection` copy gains the **path + SLA promise** from the server's checkout payload (`verification.autoIncluded`, `verification.slaBusinessDays`) — the frontend stops owning `AUTHENTICATION_THRESHOLD_GBP` (acceptance check §7). `CheckoutAside`'s `verification`/`autoVerified` props are fed from that payload; label semantics unchanged (`Included`/`Free`).
- When verification is on, the delivery-promise line gains "+ up to 2 business days verification before dispatch" — the path's arrival-promise difference made literal (three-path taxonomy row).

### `/verification` and `/verification/demands`

- `/verification` stays KYC — **do not** graft item QC onto the identity flow.
- `/verification/demands` stays Co-Own. Add one cross-link row when the signed-in seller has order-side records in flight, or leave untouched — the QC surface lives on order detail.
- New thin route `/verification/report/[orderId]` is optional sugar redirecting to `/orders/[id]#verification`; ship only if order-detail anchoring is awkward.

### Ops console

The inspector UI is a queue + checklist form in `ops-console/` (Vite app already exists). Minimum: queue table (SLA-sorted, breach highlighting), record view with checklist editor + verdict form + evidence upload into `media_assets`. No design ambition required this wave — functional and honest.

---

## 5. Edge cases

| Case | Specified behaviour |
|---|---|
| **Failed verification → refund** | `rejected` opens the existing refund machinery: `POST /orders/:orderId/refund-execute` equivalent invoked server-side with `reason='verification_failed'`; order → `refunding`/`refunded` per that route's semantics; `order_events` + notifications emitted; seller's `seller_trust_evidence` records the outcome. Item never ships — dispatch gate stays closed. |
| **Partial QC** | `PUT …/checks` persists subsets; verdict refused (422 `VERIFICATION_INCOMPLETE`) while any required check is `unchecked`. Not-applicable is an explicit state with a required note. The party-facing report shows real `unchecked` rows — partial progress is honest, not hidden. |
| **Disputed verdict** | Buyer/seller disputes via existing support ticket (`topic_id='item_not_as_described'` / `'buyer_protection'`). Those topics already block escrow release in both release paths — the block is free. Dispute does not rewrite the record; resolution may set `buyer_decision` or trigger refund through the normal flows. |
| **Silence in the 72h window** | Sweep sets `auto_refund` → `rejected` → refund path. Never auto-accept on silence (Vestiaire auto-*cancels*; auto-accepting a differs verdict would be dishonest). |
| **Idempotency** | `UNIQUE(order_id)` on the record; create uses the deterministic `orderRequestId`-style reconciliation (`pipeline_request_id`); verdict POST honours `Idempotency-Key` + record `version`; all events dedup-keyed; sweep claims SKIP LOCKED; buyer decision endpoints replay-safe. Checkout toggling `verificationRequested` in the idempotency request hash is preserved (286). |
| **Redis/pipeline divergence** | The Postgres record is the source of truth the moment it exists. Redis pipeline state remains working scratch; a sweep heals `verification_requested` orders with no record. Record completion writes the certificate into Redis only for the existing public lookup, or the certificate endpoint is re-based on Postgres — prefer the latter (one truth). |
| **Order cancelled mid-check** | `cancelled` terminal on the record; check rows frozen; inspector queue skips it. |
| **`differs_acceptable` + buyer accepts** | `verified` → dispatch released → normal escrow path (delivered+hold/confirm). The accepted-with-differences fact stays on the record — it is evidence in any later SNAD claim. |
| **pre_verified badge expiry between checkout and paid** | Path is locked at order creation (`verification_path` persisted); an expiring cert does not downgrade an order mid-flight. A new sale after expiry takes `remote_check` or `none`. |
| **Multi-item orders** | Orders are one-listing rows in this schema (POST per item, `orders.listing_id NOT NULL`) — one record per order, no partial-order verdicts needed. Bundle siblings each get their own record. |

---

## 6. Boundaries — what this wave does NOT build

- **No physical hub / verify-then-ship logistics.** No `seller→Thryft→buyer` two-leg parcels, no warehouse intake states, no `order_parcel_events` topology change. `remote_check` verifies evidence, not physical custody — and `method`/`method_detail` must say so wherever the verdict is shown (GOAT method-disclosure row).
- **No payout-before-custody for remote_check.** The competitor's literal "payout at verification" applies only to `pre_verified` via carrier-handoff release. Documented divergence, not silent non-compliance.
- **No lab hardware, NFC, digital passport issuance.** `method='lab'` stays a pipeline-level claim surfaced honestly; no new lab integrations.
- **No category-specific checklist packs** beyond the standard five; `method_detail.checksVersion` leaves the seam.
- **No verdict appeals marketplace / arbitration workflow.** Disputes ride existing support tickets.
- **No verification fee.** The add-on stays `Free`/`Included`; pricing it is a separate product decision (286's "no fee" premise stands).
- **No changes to KYC (`/verification`) or Co-Own demands** (`/verification/demands`).
- **No public badge page on PDP** beyond the existing certificate JSON endpoint — listing trust-surface design is a separate wave.

---

## 7. Acceptance checks — what a reviewer can grep/test

Backend:
- `ls backend/api/src/db/migrations/355_verification_records{,_down}.sql` — paired files, checksum-clean migrate run.
- `grep -n "CHECK (verdict IN ('matches','differs_acceptable','differs_drastically'"` — three-state verdict in DDL (spacing-insensitive: `grep "differs_drastically" 355_*.sql`).
- `grep -n "verification_records" backend/api/src/routes/verificationRecords.ts` — new route module; `grep "registerVerificationRecordRoutes" backend/api/src/index.ts`.
- `grep -n "verification_record_id" backend/api/src/index.ts` — the escrow release paths (`deliver` route ~36600, sweep ~13834) reference the gate; test: a `requested`-state record blocks escrow release even after delivered+hold expiry.
- `grep -n "order_verification_" backend/api/src/lib/notificationEventRegistry.ts` — the four new event types registered.
- `grep -n "order_verified\|order_verification_failed" backend/api/src/lib/orderChatCards.ts` — card states extended.
- `grep -rn "VERIFICATION_PENDING" backend/api/src/routes/orderFulfilment.ts` — dispatch gate enforced on shipping-label/handoff.
- `grep -rn "verificationSlaSweepHandler" backend/api/src/workers` — sweep handler registered in `workers/handlers/index.ts`.
- Unit tests beside conventions: `routes/verificationRecords.test.ts` covering — record create on checkout flag + threshold, verdict-refusal on incomplete checks, 72h auto-refund sweep, idempotent verdict replay, escrow-block integration.
- `grep -n "verificationAutoIncludeGbp\|VERIFICATION_AUTO_INCLUDE" backend/api/src/config.ts` — server-owned threshold.

Frontend:
- `grep -rn "OrderVerificationReport" web/src/components/orders` + wired into `web/src/app/orders/[id]/page.tsx` path.
- `grep -rn "verification" web/src/lib/contracts/verification.ts` — `OrderVerificationRecord` contract added beside co-own shapes.
- `grep -rn "AUTHENTICATION_THRESHOLD_GBP" web/src` — the constant no longer drives `autoVerified`; it comes from the checkout payload (fixture mode may keep a fixture constant, but live mode must read the server value).
- `grep -rn "buyerDecisionDueAt\|differs" web/src/components/orders` — the three verdict treatments + decision block exist with honest copy.
- Rendered states to eyeball: checklist with `unchecked` rows in-flight; breached-SLA copy; `differs_acceptable` decision block with countdown; `verification:null` renders nothing.

Contract-level proof:
- `GET /orders/:orderId/verification` returns the same payload to buyer and seller sessions (dual-visible).
- `GET /orders/:orderId/authentication` on a migrated order no longer reports `persistence:'ephemeral'`.
- A `pre_verified` order's ledger release row carries `releasePolicy:'pre_verified_at_handoff'` and fires on first `order_parcel_events` custody event — `grep releasePolicy` in the release function's metadata.

---

## 8. Implementation order (suggested, one PR per step)

1. Migration 355 + `lib/verificationRecord.ts` (create/rebind/transition/dedup helpers).
2. Checkout wiring: in-transaction record create, server threshold, gate columns.
3. `routes/verificationRecords.ts` party read + inspector write surface.
4. Order/escrow coupling: dispatch gate + escrow block + pre_verified handoff release.
5. Sweep worker + ops trigger.
6. Buyer decision endpoints + refund-path integration.
7. Web: contract additions, `OrderVerificationReport`, checkout payload-driven label.
8. Ops console queue + checklist form.
9. Events/notifications/chat-cards wiring (can parallel-track with 3–6).
