-- 344_mv_auction_analytics_live_bids_down.sql
-- Reverses 344_mv_auction_analytics_live_bids.sql — restores the
-- original mv_auction_analytics definition from
-- 114_materialized_views.sql (bid aggregates over ALL ledger rows,
-- including retracted).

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
LEFT JOIN auction_bids b ON b.auction_id = a.id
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
