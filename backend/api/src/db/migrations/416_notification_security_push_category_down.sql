-- Down migration for 416_notification_security_push_category.sql
-- Removes the 'security' category and restores the 397 CHECK.

DELETE FROM notification_preferences WHERE category = 'security';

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
