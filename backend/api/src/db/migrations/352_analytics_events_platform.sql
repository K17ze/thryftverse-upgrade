-- Migration 352: Client platform column on analytics_events
--
-- W29-C field vitals reporting needs per-(surface, platform) slices of the
-- Web-Vitals beacons web/src/lib/vitals.ts POSTs to
-- /analytics/events/batch. The ingest already lifts payload.surface into
-- the `surface` column, but `payload.platform` never reaches storage: the
-- server-side PII scrub drops any property key containing 'lat', which
-- matches 'platform' by substring — a false positive, since the value is a
-- coarse client class ('web', 'ios', 'android'), not a coordinate.
--
-- This column mirrors the `surface` lift: the ingest route populates it
-- from the raw payload tag so reporting can GROUP BY it instead of
-- excavating JSONB. Rows written before this migration have platform NULL
-- and report under 'unknown'.
--
-- ALTER on a partitioned table propagates to all existing partitions and
-- is picked up by create_partition_if_not_exists for future ones.
-- Idempotent: ADD COLUMN IF NOT EXISTS.

ALTER TABLE analytics_events
  ADD COLUMN IF NOT EXISTS platform VARCHAR(50);

COMMENT ON COLUMN analytics_events.platform IS
  'Coarse client platform tag lifted from the event payload (web/ios/android). NULL for rows ingested before migration 352 or payloads without a platform tag.';
