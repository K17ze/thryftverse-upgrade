-- Down migration for 370_shipping_webhook_inbox.sql

DROP INDEX IF EXISTS shipping_webhook_events_order_idx;
DROP INDEX IF EXISTS shipping_webhook_events_status_idx;
DROP INDEX IF EXISTS shipping_webhook_events_tracking_idx;
DROP INDEX IF EXISTS shipping_webhook_events_provider_event_uidx;

DROP TABLE IF EXISTS shipping_webhook_events;
