-- 415: Category-gated email delivery ledger (wave 96)
--
-- user_email_preferences was a persisted promise with no delivery machinery:
-- the EmailNotificationsScreen wrote rows no emitter ever read. The essential
-- email group (security alerts, order updates) now sends through the existing
-- sender infra (lib/authEmail.ts — Resend/Brevo), and this table records what
-- the email system actually decided and did for each event:
--
--   queued              — claimed, send in flight or abandoned (a crash
--                         between claim and send leaves this state visible)
--   sent                — the provider accepted the message
--   failed              — the provider call threw; `error` carries why
--   skipped_preference  — the user's category toggle is off (or the row is
--                         absent and the table default is off)
--   skipped_no_email    — the account has no email on file
--
-- The UNIQUE (user_id, category, event_key) key is the idempotency guard:
-- the emitter claims before sending, so a webhook retry or a double-fired
-- transition collapses to one evaluation and at most one send — the same
-- claim-then-act shape notification_events uses for push (queueUserNotification).
--
-- Categories are restricted to the wired essential group. The unwired
-- categories keep their preference columns (the screen persists them) but no
-- emitter exists for them, so they never reach this ledger.

CREATE TABLE IF NOT EXISTS email_deliveries (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN ('security_alerts', 'order_updates')),
  event_key TEXT NOT NULL,
  status TEXT NOT NULL CHECK (
    status IN ('queued', 'sent', 'failed', 'skipped_preference', 'skipped_no_email')
  ),
  provider TEXT,
  provider_message_id TEXT,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- One evaluation per (user, category, event) — the replay guard.
CREATE UNIQUE INDEX IF NOT EXISTS email_deliveries_dedupe_idx
  ON email_deliveries (user_id, category, event_key);

-- Ops/debug lookup: what did we send this user, most recent first.
CREATE INDEX IF NOT EXISTS email_deliveries_user_idx
  ON email_deliveries (user_id, created_at DESC);
