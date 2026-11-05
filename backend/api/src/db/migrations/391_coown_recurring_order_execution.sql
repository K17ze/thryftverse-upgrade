-- Durable idempotency and user-visible outcomes for scheduled co-own buys.
CREATE TABLE IF NOT EXISTS coown_recurring_order_executions (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  recurring_order_id TEXT NOT NULL REFERENCES coown_recurring_orders(id) ON DELETE CASCADE,
  scheduled_for TIMESTAMPTZ NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'executed', 'failed', 'skipped')),
  order_id TEXT,
  error_code TEXT,
  error_message TEXT,
  attempted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  UNIQUE (recurring_order_id, scheduled_for)
);

CREATE INDEX IF NOT EXISTS coown_recurring_execution_history_idx
  ON coown_recurring_order_executions (recurring_order_id, scheduled_for DESC);

ALTER TABLE coown_recurring_orders
  ADD COLUMN IF NOT EXISTS last_execution_status TEXT,
  ADD COLUMN IF NOT EXISTS last_execution_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_execution_error TEXT,
  ADD COLUMN IF NOT EXISTS last_order_id TEXT;
