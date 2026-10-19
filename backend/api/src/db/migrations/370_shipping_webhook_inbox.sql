-- T12/R14: durable inbox for carrier shipping webhooks.
--
-- Previously the shipping webhook handler (index.ts handleShippingWebhook)
-- verified the signature, attempted order/tracking association, and if no
-- order resolved returned {ok:true, accepted:true, unresolved:true} WITHOUT
-- retaining the event. An acknowledged event the carrier will not redeliver
-- was lost — no audit trail, no way to associate it once the shipment link
-- became visible.
--
-- shipping_webhook_events records every verified carrier webhook BEFORE
-- association is attempted:
--   provider + provider_event_id  — dedupe identity; redelivered events hit
--                                   the unique index instead of creating a
--                                   second row (NULL provider_event_id rows
--                                   cannot dedupe, matching the payment
--                                   webhook model).
--   tracking_number / order_id    — the association surface; order_id is the
--                                   payload hint, backfilled to the resolved
--                                   order when the event applies.
--   payload_hash                  — sha256 of the verified raw body; payload
--                                   keeps the parsed body for replay/audit.
--   status                        — 'unmatched' until a carrier event is
--                                   applied to an order ('applied') or an
--                                   operator marks it 'dead'.
--   received_at / resolved_at     — receipt is durable at insert; resolved_at
--                                   stays NULL while the event is unmatched.
--
-- Unmatched rows are retried on carrier redelivery (a bounded re-check per
-- delivery) and are queryable by ops for manual association via the admin
-- parcel-event path. Additive and idempotent (IF NOT EXISTS).

CREATE TABLE IF NOT EXISTS shipping_webhook_events (
  id TEXT PRIMARY KEY DEFAULT ('swe_' || encode(gen_random_bytes(12), 'hex')),
  -- Carrier path segment as delivered (e.g. 'easyship') and the normalized
  -- provider it resolved to — both kept so raw-path audits stay possible.
  carrier TEXT NOT NULL,
  provider TEXT NOT NULL,
  -- The provider's own event id when one exists in the payload (or the
  -- deterministic synthetic id the normalizer derives). Dedupe key.
  provider_event_id TEXT,
  -- Normalized carrier event type ('delivered', 'lost', ...).
  event_type TEXT,
  tracking_number TEXT,
  -- Payload order hint, then the order the event was applied to.
  order_id TEXT REFERENCES orders(id) ON DELETE SET NULL,
  payload_hash TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'unmatched'
    CHECK (status IN ('unmatched', 'applied', 'dead')),
  -- Operator/debug breadcrumb: why the event could not be associated.
  resolution_note TEXT,
  -- Delivery/association attempts observed (redeliveries bump this).
  attempt_count INTEGER NOT NULL DEFAULT 1,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE shipping_webhook_events IS
  'Durable inbox for verified carrier shipping webhooks. Written before '
  'order/tracking association so acknowledged-but-unmatched events are '
  'auditable and associable later. Deduped by (provider, provider_event_id).';

CREATE UNIQUE INDEX IF NOT EXISTS shipping_webhook_events_provider_event_uidx
  ON shipping_webhook_events (provider, provider_event_id)
  WHERE provider_event_id IS NOT NULL;

-- Operator recovery surface: unmatched events by tracking number.
CREATE INDEX IF NOT EXISTS shipping_webhook_events_tracking_idx
  ON shipping_webhook_events (tracking_number, received_at DESC)
  WHERE resolved_at IS NULL;

CREATE INDEX IF NOT EXISTS shipping_webhook_events_status_idx
  ON shipping_webhook_events (status, received_at DESC);

CREATE INDEX IF NOT EXISTS shipping_webhook_events_order_idx
  ON shipping_webhook_events (order_id, received_at DESC)
  WHERE order_id IS NOT NULL;
