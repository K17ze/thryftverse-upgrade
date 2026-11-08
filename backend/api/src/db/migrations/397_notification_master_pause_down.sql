-- Down migration for 397_notification_master_pause.sql
-- Removes the 'master' sentinel category and restores the 8-category CHECK.

DELETE FROM notification_preferences WHERE category = 'master';

ALTER TABLE notification_preferences
  DROP CONSTRAINT IF EXISTS notification_preferences_category_check;

ALTER TABLE notification_preferences
  ADD CONSTRAINT notification_preferences_category_check
  CHECK (
    category IN (
      'messages', 'offers', 'wishlist', 'followers',
      'orderUpdates', 'priceDrops', 'auctionAlerts', 'news'
    )
  );
