-- 383_coown_syndicates.sql
--
-- Pooled group buys over one Co-Own asset ("syndicates"): a named pool of
-- members commits GBP toward buying units_target units of one coOwn_assets
-- market; when commitments cover units_target * unit_price_gbp the pooled
-- buy is queued (order execution lands in a later task).
--
-- Both shipped clients already render the same contract:
--   frontend/src/services/marketApi.ts (Syndicate / SyndicateMember /
--   SyndicateExecution, calls GET/POST /co-own/syndicates*) and
--   web/src/lib/contracts/syndicate.ts (identical wire shape).
--
-- Money posture at this revision: contribution/withdrawal rows carry a
-- status that starts 'pending'. The wallet debit/credit leg lands with the
-- money task; until then a row is an honest recorded commitment. Member
-- totals are derived from the rows (never a stored counter), so a 'failed'
-- settlement automatically drops out of the committed total instead of
-- leaving a phantom balance. `settled_1ze_units` / `settled_at` are the
-- columns the money task stamps when the wallet leg lands.
--
-- Amounts follow the co-own convention already in this schema: GBP major
-- units in NUMERIC(12,4) (coown_orders.total_gbp, coown_trades.notional_gbp),
-- not minor units — the wire contract is amountGbp decimals.

CREATE TABLE IF NOT EXISTS coown_syndicates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  -- The pool's organizer. Serialized as organizerId/organizerUsername;
  -- membership is a separate row in coown_syndicate_members.
  creator_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- The shared ownership target — one Co-Own asset.
  asset_id TEXT NOT NULL REFERENCES coOwn_assets(id) ON DELETE CASCADE,
  -- Hard cap on distinct members; gates joining, not top-ups.
  member_cap INTEGER NOT NULL CHECK (member_cap BETWEEN 2 AND 20),
  -- Units of the asset the pool buys when funded.
  units_target INTEGER NOT NULL CHECK (units_target > 0),
  -- Per-member contribution bounds — cumulative per member.
  min_contribution_gbp NUMERIC(12, 4) NOT NULL CHECK (min_contribution_gbp > 0),
  max_contribution_gbp NUMERIC(12, 4) NOT NULL CHECK (max_contribution_gbp > 0),
  terms_note TEXT,
  -- 'funded' is deliberately NOT a stored status: it is derived (pooled
  -- commitments >= units_target * asset unit price) so it can never drift
  -- from the money rows. 'executed' is set by the execution task once the
  -- pooled buy settles; 'dissolved' by the refund/dissolve path.
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'executed', 'dissolved')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (max_contribution_gbp >= min_contribution_gbp)
);

CREATE INDEX IF NOT EXISTS coown_syndicates_created_idx
  ON coown_syndicates (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS coown_syndicates_asset_idx
  ON coown_syndicates (asset_id, created_at DESC);
CREATE INDEX IF NOT EXISTS coown_syndicates_status_idx
  ON coown_syndicates (status, created_at DESC);

CREATE TABLE IF NOT EXISTS coown_syndicate_members (
  id TEXT PRIMARY KEY,
  syndicate_id TEXT NOT NULL REFERENCES coown_syndicates(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- Wire enum is 'organizer' | 'member' (both clients). The creating user is
  -- inserted with role 'organizer'; syndicates.creator_user_id is the creator
  -- fact — an organizer who withdraws their full commitment leaves the member
  -- list but stays the pool's organizer of record.
  role TEXT NOT NULL CHECK (role IN ('organizer', 'member')),
  -- No stored contribution counter: the committed total is derived from
  -- coown_syndicate_contributions minus coown_syndicate_withdrawals so it can
  -- never disagree with the rows the money task settles.
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (syndicate_id, user_id)
);

CREATE INDEX IF NOT EXISTS coown_syndicate_members_user_idx
  ON coown_syndicate_members (user_id, joined_at DESC);

CREATE TABLE IF NOT EXISTS coown_syndicate_contributions (
  id TEXT PRIMARY KEY,
  syndicate_id TEXT NOT NULL REFERENCES coown_syndicates(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount_gbp NUMERIC(12, 4) NOT NULL CHECK (amount_gbp > 0),
  -- 'pending'  = commitment recorded; the wallet debit lands in the money
  --              task and flips this to 'settled' (or 'failed').
  -- 'settled'  = the contribution's money leg completed.
  -- 'failed'   = settlement was attempted and failed; the row no longer
  --              counts toward the member's committed total.
  -- 'refunded' = a settled contribution returned to the member (dissolve /
  --              over-raise return in a later task).
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'settled', 'failed', 'refunded')),
  -- Retried POSTs replay the stored response instead of double-committing.
  -- Scoped like coown_order_idempotency (asset+user+key): one key per
  -- member per pool.
  idempotency_key TEXT NOT NULL,
  response_body JSONB,
  -- Settlement columns the money task stamps when the wallet leg lands.
  settled_1ze_units BIGINT,
  settled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS coown_syndicate_contributions_idem_idx
  ON coown_syndicate_contributions (syndicate_id, user_id, idempotency_key);
CREATE INDEX IF NOT EXISTS coown_syndicate_contributions_pool_idx
  ON coown_syndicate_contributions (syndicate_id, created_at ASC);
CREATE INDEX IF NOT EXISTS coown_syndicate_contributions_user_idx
  ON coown_syndicate_contributions (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS coown_syndicate_contributions_status_idx
  ON coown_syndicate_contributions (status, created_at ASC);

CREATE TABLE IF NOT EXISTS coown_syndicate_withdrawals (
  id TEXT PRIMARY KEY,
  syndicate_id TEXT NOT NULL REFERENCES coown_syndicates(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount_gbp NUMERIC(12, 4) NOT NULL CHECK (amount_gbp > 0),
  -- 'pending'  = release recorded; the wallet credit lands in the money task.
  -- 'settled'  = the refund credit completed.
  -- 'failed'   = settlement was attempted and failed; the row no longer
  --              reduces the member's committed total.
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'settled', 'failed')),
  idempotency_key TEXT NOT NULL,
  response_body JSONB,
  settled_1ze_units BIGINT,
  settled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS coown_syndicate_withdrawals_idem_idx
  ON coown_syndicate_withdrawals (syndicate_id, user_id, idempotency_key);
CREATE INDEX IF NOT EXISTS coown_syndicate_withdrawals_pool_idx
  ON coown_syndicate_withdrawals (syndicate_id, created_at ASC);
CREATE INDEX IF NOT EXISTS coown_syndicate_withdrawals_user_idx
  ON coown_syndicate_withdrawals (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS coown_syndicate_withdrawals_status_idx
  ON coown_syndicate_withdrawals (status, created_at ASC);

-- The pool's order history: every contribution, refund, milestone note and
-- (later) the pooled buy itself. Serialized as SyndicateExecution on the
-- wire ({id, kind, actorUsername, amountGbp, units, note, at}).
CREATE TABLE IF NOT EXISTS coown_syndicate_executions (
  id TEXT PRIMARY KEY,
  syndicate_id TEXT NOT NULL REFERENCES coown_syndicates(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('contribution', 'purchase', 'refund', 'note')),
  -- NULL for system lines ('note' milestones, the pooled buy).
  actor_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  -- The coOwn order the pooled buy placed — stamped by the execution task.
  coown_order_id BIGINT REFERENCES coOwn_orders(id) ON DELETE SET NULL,
  -- The purchased asset (set on 'purchase' rows; redundant with
  -- syndicates.asset_id but kept so a history line stands alone).
  asset_id TEXT REFERENCES coOwn_assets(id) ON DELETE SET NULL,
  amount_gbp NUMERIC(12, 4),
  units INTEGER CHECK (units IS NULL OR units > 0),
  price_gbp NUMERIC(12, 4),
  -- 'recorded' = pure history line (contribution/refund/note); 'purchase'
  -- rows go 'pending' -> 'settled' | 'failed' under the execution task.
  status TEXT NOT NULL DEFAULT 'recorded'
    CHECK (status IN ('recorded', 'pending', 'settled', 'failed')),
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS coown_syndicate_executions_pool_idx
  ON coown_syndicate_executions (syndicate_id, created_at ASC, id ASC);

COMMENT ON TABLE coown_syndicates IS
  'Group-buy pools over one coOwn_assets market. Members commit GBP toward units_target units; the pooled buy executes when commitments cover the target. status stores only the durable lifecycle (open/executed/dissolved) — funded is derived from contribution rows vs the live unit price.';
COMMENT ON TABLE coown_syndicate_members IS
  'Pool membership. Contribution totals are derived from the contribution/withdrawal rows, never stored here.';
COMMENT ON TABLE coown_syndicate_contributions IS
  'One row per contribution request. Idempotent on (syndicate_id, user_id, idempotency_key) — a retry replays response_body. status pending->settled/failed/refunded is flipped by the wallet settlement task.';
COMMENT ON TABLE coown_syndicate_withdrawals IS
  'One row per commitment release request; same idempotency contract as contributions. A full withdrawal removes the member row.';
COMMENT ON TABLE coown_syndicate_executions IS
  'The pool order-history feed (contribution/refund/note rows plus the pooled-buy purchase row). coown_order_id links the coOwn_orders row once the execution task places it.';
