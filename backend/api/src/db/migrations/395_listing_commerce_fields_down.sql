-- Rollback for 395_listing_commerce_fields.sql
--
-- Restores the migration-157 status CHECK (draft|active|paused|sold|
-- deleted|risk_pending — no 'scheduled') and drops the commerce columns.
--
-- Prerequisite: any listing written with status='scheduled' after 395
-- cannot satisfy the restored constraint, so those rows must be moved
-- first (e.g. UPDATE listings SET status='draft' WHERE status='scheduled')
-- before this rollback will apply — same convention the 382 down file
-- documents for its CHECK restore.

DROP INDEX IF EXISTS listings_status_scheduled_at_idx;

ALTER TABLE listings
  DROP CONSTRAINT IF EXISTS listings_status_check;

ALTER TABLE listings
  ADD CONSTRAINT listings_status_check
  CHECK (status IN ('draft', 'active', 'paused', 'sold', 'deleted', 'risk_pending'));

ALTER TABLE listings
  DROP CONSTRAINT IF EXISTS listings_auto_relist_bounds_check;

ALTER TABLE listings
  DROP COLUMN IF EXISTS shipping_options,
  DROP COLUMN IF EXISTS return_policy,
  DROP COLUMN IF EXISTS scheduled_at,
  DROP COLUMN IF EXISTS auto_relist_max,
  DROP COLUMN IF EXISTS auto_relist_count;
