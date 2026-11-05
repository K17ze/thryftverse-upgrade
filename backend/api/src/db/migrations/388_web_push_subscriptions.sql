-- Browser Push shares the account-owned notification device registry.
-- Web Push subscriptions remain server-side credentials and every device
-- read route continues to redact the token field.
ALTER TABLE notification_devices
  DROP CONSTRAINT IF EXISTS notification_devices_provider_check;

ALTER TABLE notification_devices
  ADD CONSTRAINT notification_devices_provider_check
  CHECK (provider IN ('expo', 'webpush'));

-- Web Push returns provider acceptance but has no Expo-style receipt API.
-- Preserve that distinction in notification state instead of marking it
-- as confirmed device delivery.
ALTER TABLE notification_events
  DROP CONSTRAINT IF EXISTS notification_events_status_check;

ALTER TABLE notification_events
  ADD CONSTRAINT notification_events_status_check
  CHECK (status IN ('queued', 'ticketed', 'accepted', 'sent', 'suppressed', 'failed', 'in_app_only'));

COMMENT ON COLUMN notification_devices.token IS
  'Provider credential. Expo push token or serialized Web Push subscription; never return raw values from API reads.';
