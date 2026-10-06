-- 344_mv_auction_analytics_live_bids.sql
-- Redefine mv_auction_analytics (114_materialized_views.sql) so bid
-- aggregates only count LIVE rows. Retracted bids are dead ledger —
-- they must not inflate total_bids / unique_bidders / final_price_gbp,
-- matching every other live-ledger read (retracted_at IS NULL).
--
-- The view is dropped and recreated (a materialized view's query cannot
-- be altered in place); its indexes are recreated identically. Data is
-- rebuilt by the next scheduled refresh — WITH NO DATA keeps this
-- migration fast, and readers already tolerate the view being empty
-- between refreshes (same posture as migration 114).

DROP MATERIALIZED VIEW IF EXISTS mv_auction_analytics;

CREATE MATERIALIZED VIEW mv_auction_analytics AS
SELECT
  a.id                                                       AS auction_id,
  a.listing_id                                               AS listing_id,
  a.seller_id                                                AS seller_id,
  COALESCE(COUNT(b.id), 0)                                   AS total_bids,
  COUNT(DISTINCT b.bidder_id)                                AS unique_bidders,
  COALESCE(MAX(b.amount_gbp), a.current_bid_gbp)             AS final_price_gbp,
  EXTRACT(EPOCH FROM (COALESCE(a.settled_at, NOW()) - a.starts_at))::bigint AS duration_seconds
FROM auctions a
LEFT JOIN auction_bids b
  ON b.auction_id = a.id
 AND b.retracted_at IS NULL
GROUP BY a.id, a.listing_id, a.seller_id, a.current_bid_gbp, a.starts_at, a.settled_at
WITH NO DATA;

CREATE UNIQUE INDEX IF NOT EXISTS mv_auction_analytics_auction_uidx
  ON mv_auction_analytics (auction_id);

CREATE INDEX IF NOT EXISTS mv_auction_analytics_seller_idx
  ON mv_auction_analytics (seller_id);

CREATE INDEX IF NOT EXISTS mv_auction_analytics_bids_idx
  ON mv_auction_analytics (total_bids DESC);

CREATE INDEX IF NOT EXISTS mv_auction_analytics_price_idx
  ON mv_auction_analytics (final_price_gbp DESC);
