-- 416: 'security' push preference category (wave 96)
--
-- The account-security event family (security_new_device_login,
-- security_password_changed) is registered in the V2 registry, and the
-- notification contract requires every registered type to map to a push
-- preference category. Security alerts are the one family with no user-facing
-- toggle by design — the same non-optional posture as the locked
-- securityAlerts row on the email preferences screen — so the category exists
-- server-side (master pause still gates it) without a row in the push
-- preferences UI.
--
-- Same shape as 194 (auctionAlerts) and 397 (master): drop and recreate the
-- CHECK, then backfill a default-true row for existing users.

ALTER TABLE notification_preferences
  DROP CONSTRAINT IF EXISTS notification_preferences_category_check;

ALTER TABLE notification_preferences
  ADD CONSTRAINT notification_preferences_category_check
  CHECK (
    category IN (
      'messages', 'offers', 'wishlist', 'followers',
      'orderUpdates', 'priceDrops', 'auctionAlerts', 'news',
      'master', 'security'
    )
  );

-- Safe default for existing users: security alerts on (the family is
-- non-optional; the master pause is the only user-controlled gate).
INSERT INTO notification_preferences (user_id, category, enabled)
SELECT u.id, 'security', TRUE
FROM users u
WHERE NOT EXISTS (
  SELECT 1 FROM notification_preferences np
  WHERE np.user_id = u.id AND np.category = 'security'
)
ON CONFLICT DO NOTHING;
