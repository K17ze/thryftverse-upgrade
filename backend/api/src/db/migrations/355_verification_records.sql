-- 355_verification_records.sql
--
-- O3 (P0 trust gap): durable VerificationRecord — itemised QC checklist,
-- three-state verdict, dual-visible report, per-path SLA and
-- payout-on-verification coupling. Spec: docs/superpowers/plans/
-- verification-record-spec.md.
--
-- Verification paths. The three named trust paths, honest to what exists:
--   remote_check   — verify-then-dispatch via photo/detail examination
--                    (the only "verify-then-ship" Thryft can truthfully run:
--                    there is no hub, so the check happens on evidence, in
--                    the paid→shipped window, before the seller dispatches).
--   pre_verified   — the listing carried a live EXPERT_VERIFIED /
--                    LAB_CERTIFIED verification record at checkout; ships
--                    immediately, payout accelerates (escrow releases on the
--                    first carrier custody event).
--   none           — no verification on this order (records are not created).
CREATE TABLE IF NOT EXISTS verification_records (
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

  -- Lifecycle. Deliberately NOT the pipeline's AuthenticationStatus —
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

  -- SLA (per path)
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
CREATE UNIQUE INDEX IF NOT EXISTS verification_records_order_idx
  ON verification_records (order_id) WHERE order_id IS NOT NULL;

-- At most one live (non-terminal) record per listing.
CREATE UNIQUE INDEX IF NOT EXISTS verification_records_live_listing_idx
  ON verification_records (listing_id)
  WHERE status NOT IN ('verified', 'rejected', 'cancelled');

-- Inspector queue + SLA sweep.
CREATE INDEX IF NOT EXISTS verification_records_queue_idx
  ON verification_records (status, sla_due_at ASC)
  WHERE status IN ('requested', 'in_triage', 'in_review');
CREATE INDEX IF NOT EXISTS verification_records_decision_due_idx
  ON verification_records (buyer_decision_due_at)
  WHERE status = 'verdict_recorded' AND buyer_decision IS NULL;

-- Itemised QC checklist — one row per check item per record.
-- Check catalogue is versioned in code (checksVersion in method_detail);
-- rows are seeded from it when the record enters in_triage/in_review.
CREATE TABLE IF NOT EXISTS verification_record_checks (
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
CREATE TABLE IF NOT EXISTS verification_record_events (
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

-- orders gains the gate columns the escrow/release paths read without a join.
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS verification_record_id TEXT
    REFERENCES verification_records(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS verification_path TEXT;
-- (orders.verification_requested stays: it is the purchase-time request
-- marker; verification_record_id is the produced artefact.)
ALTER TABLE orders
  DROP CONSTRAINT IF EXISTS orders_verification_path_check;
ALTER TABLE orders
  ADD CONSTRAINT orders_verification_path_check
    CHECK (verification_path IS NULL OR verification_path IN ('remote_check', 'pre_verified'));

-- Negative-trust evidence: a counterfeit / differs_drastically outcome is
-- recorded as seller_trust_evidence (migration 205) so the verdict feeds the
-- existing evidence-backed trust projection instead of floating free. The
-- 205 CHECK only admitted positive badge codes; widen it with
-- 'verification_failed' — never rendered as a badge (the profile projection
-- maps named positive codes), queryable as durable negative evidence.
ALTER TABLE seller_trust_evidence
  DROP CONSTRAINT IF EXISTS seller_trust_evidence_code_check;
ALTER TABLE seller_trust_evidence
  ADD CONSTRAINT seller_trust_evidence_code_check
    CHECK (code IN (
      'identity_checked', 'trader_verified', 'top_rated',
      'fast_dispatch', 'responsive_seller', 'verification_failed'
    ));
