-- Daily portfolio valuation snapshots for the Co-Own holder surface.
--
-- One row per user per UTC day, written by the coown_portfolio_snapshot
-- worker from the SAME projection the positions list renders
-- (getPortfolioProjection), so a chart point can never disagree with the
-- positions it summarises.
--
-- Honesty contract:
--  - marked_gbp_minor is NULL when the user held positions on the day but
--    none carried a mark — the day's valuation is UNKNOWN, never 0. Clients
--    skip null points; they never draw them as zero (fail-closed).
--  - cost_basis_gbp_minor is always known: entry prices need no mark.
--  - A missed worker tick leaves the day absent from the series. The series
--    is never interpolated across gaps — absent days are honest gaps.
CREATE TABLE IF NOT EXISTS coown_portfolio_valuation_snapshots (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  snapshot_date DATE NOT NULL,
  marked_gbp_minor BIGINT,
  cost_basis_gbp_minor BIGINT NOT NULL,
  priced_positions INTEGER NOT NULL CHECK (priced_positions >= 0),
  position_count INTEGER NOT NULL CHECK (position_count >= 0),
  captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, snapshot_date)
);
