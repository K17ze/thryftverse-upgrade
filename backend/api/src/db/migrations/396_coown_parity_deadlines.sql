-- Parity-v3 C1/C3/C4: syndicate lifecycle deadlines + recurring-order dedup.
--
-- C1: a funded pool used to lock member escrow forever if the organizer
-- never ran /execute — withdrawals and contributions are refused once the
-- target is covered, and no dissolve/expiry path existed. Deadlines make
-- the lock bounded: an unfunded pool auto-dissolves (full escrow refund)
-- at funding_deadline; a funded pool auto-dissolves at execution_deadline
-- if the organizer never executes. funded_at/funded_price_gbp stamp the
-- moment the pool crossed target so the sweep can tell "still raising"
-- from "funded, awaiting organizer" without re-deriving pool math, and so
-- members can see the price the target was measured against (C4 drift
-- disclosure).
--
-- C3: coown_recurring_orders allowed unlimited duplicate ACTIVE schedules
-- per (user, asset) — each period would fire N identical buys. A partial
-- unique index makes one active schedule per (user, asset) a database
-- invariant; older duplicates are deactivated first (newest wins) so the
-- index can be created on existing data.

ALTER TABLE coown_syndicates
  ADD COLUMN IF NOT EXISTS funding_deadline TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS funded_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS execution_deadline TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS funded_price_gbp NUMERIC(12, 4);

-- Existing open pools: give every legacy pool a bounded runway instead of
-- leaving them locked indefinitely. funding_deadline is measured from
-- creation so a pool that has already been sitting past the window becomes
-- dissolvable on the next sweep tick — that IS the fix for pools already
-- stuck today (their escrow refunds rather than staying hostage).
UPDATE coown_syndicates
SET funding_deadline = COALESCE(funding_deadline, created_at + INTERVAL '14 days'),
    updated_at = NOW()
WHERE status = 'open' AND funding_deadline IS NULL;

-- Pools that are ALREADY funded get the execution window instead: they
-- keep funding_deadline for audit but funded_at/execution_deadline move
-- them onto the post-funding clock. Funded-ness is derived exactly like
-- the route layer computes it: settled+pending contributions minus
-- settled+pending withdrawals >= units_target * live unit price (half-
-- penny epsilon, matching GBP_EPSILON in coOwnSyndicates.ts).
UPDATE coown_syndicates s
SET funded_at = NOW(),
    execution_deadline = NOW() + INTERVAL '7 days',
    funded_price_gbp = a.unit_price_gbp,
    updated_at = NOW()
FROM coOwn_assets a
WHERE s.asset_id = a.id
  AND s.status = 'open'
  AND s.funded_at IS NULL
  AND (
    SELECT COALESCE(SUM(c.amount_gbp), 0)
           - COALESCE((
               SELECT SUM(w.amount_gbp)
               FROM coown_syndicate_withdrawals w
               WHERE w.syndicate_id = s.id AND w.status IN ('pending', 'settled')
             ), 0)
    FROM coown_syndicate_contributions c
    WHERE c.syndicate_id = s.id AND c.status IN ('pending', 'settled')
  ) >= s.units_target * a.unit_price_gbp - 0.005;

-- Sweep scan: open pools ordered by whichever deadline applies next.
CREATE INDEX IF NOT EXISTS coown_syndicates_deadline_idx
  ON coown_syndicates (status, funding_deadline, execution_deadline);

-- ── C3: one ACTIVE recurring schedule per (user, asset) ────────────────
-- Deactivate older duplicates first — the newest active row per pair
-- survives; everything else flips to active=FALSE (soft-delete semantics,
-- history rows are preserved).
UPDATE coown_recurring_orders a
SET active = FALSE, updated_at = NOW()
WHERE a.active = TRUE
  AND EXISTS (
    SELECT 1
    FROM coown_recurring_orders b
    WHERE b.user_id = a.user_id
      AND b.asset_id = a.asset_id
      AND b.active = TRUE
      AND (b.created_at, b.id) > (a.created_at, a.id)
  );

CREATE UNIQUE INDEX IF NOT EXISTS coown_recurring_orders_active_dedup_idx
  ON coown_recurring_orders (user_id, asset_id)
  WHERE active = TRUE;
