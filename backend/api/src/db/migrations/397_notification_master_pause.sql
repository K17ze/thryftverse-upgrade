-- 397: Persisted notification master pause (RN-report G5)
--
-- The preferences screen's master "pause notifications" toggle was a
-- client-local gate: it flipped dependent rows off visually but nothing
-- reached the server, so pushes kept arriving and the state died on
-- remount. This adds a 'master' sentinel row to notification_preferences —
-- same table, same revision/idempotency machinery as the per-category
-- toggles — and the push-time gate in workerRuntime honours it.
--
-- 'master' is a control-plane row, not a deliverable category: it carries
-- enabled only. preview_policy stays at its 'full' default and quiet_hours
-- stays NULL; neither is read for this row.

ALTER TABLE notification_preferences
  DROP CONSTRAINT IF EXISTS notification_preferences_category_check;

ALTER TABLE notification_preferences
  ADD CONSTRAINT notification_preferences_category_check
  CHECK (
    category IN (
      'messages', 'offers', 'wishlist', 'followers',
      'orderUpdates', 'priceDrops', 'auctionAlerts', 'news',
      'master'
    )
  );

-- Safe default for existing users: no master row means "not paused" —
-- the API reports masterEnabled=true when the row is absent, matching the
-- previous implicit behaviour.
