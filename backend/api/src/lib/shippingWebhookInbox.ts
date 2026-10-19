/**
 * Shipping webhook inbox (T12/R14) — durable, deduped receipt record for
 * carrier webhooks, written BEFORE order/tracking association.
 *
 * The shipping webhook handler acknowledges carrier deliveries with a 200;
 * the carrier will not redeliver an acknowledged event. Without a durable
 * record, a verified event whose order/tracking link is not yet visible
 * (label created after the carrier's first scan, async order projection,
 * etc.) was acknowledged and lost.
 *
 * Contract:
 *   - recordShippingWebhookEvent inserts the verified event identity +
 *     payload hash once per (provider, provider_event_id). Redeliveries
 *     conflict on the partial unique index and return `duplicate: true`.
 *   - decideShippingWebhookAction maps a receipt onto the handler flow:
 *     'process' (first delivery), 'acknowledge_duplicate' (already applied —
 *     acknowledge without re-applying), 'retry_association' (recorded but
 *     still unmatched — the redelivery is the bounded re-check).
 *   - markShippingWebhookApplied runs inside the apply transaction so the
 *     inbox row resolves atomically with the parcel event.
 *   - markShippingWebhookUnresolved is best-effort bookkeeping for the
 *     operator recovery surface (status stays 'unmatched', the row stays
 *     queryable by tracking number).
 */
import type { DbQueryable } from './workerHelpers.js';

export type ShippingWebhookEventStatus = 'unmatched' | 'applied' | 'dead';

export interface RecordShippingWebhookEventInput {
  /** Carrier path segment as delivered (e.g. 'easyship'). */
  carrier: string;
  /** Normalized provider the path resolved to. */
  provider: string;
  /** Provider's own event id (or the normalizer's deterministic synthetic
   *  id). NULL defeats dedupe — the unique index is partial. */
  providerEventId: string | null;
  /** Normalized carrier event type. */
  eventType: string | null;
  trackingNumber: string | null;
  /** Payload order hint — the handler may resolve a different order via
   *  tracking lookup; the resolved id lands here on apply. */
  orderId: string | null;
  /** sha256 hex of the verified raw body. */
  payloadHash: string;
  /** Parsed payload retained for audit/replay. */
  payload: unknown;
}

export interface ShippingWebhookReceipt {
  /** Inbox row id — null when the table is unavailable (unmigrated env). */
  id: string | null;
  /** True when a prior delivery already recorded this provider event. */
  duplicate: boolean;
  /** Status of the pre-existing row when duplicate. */
  priorStatus: ShippingWebhookEventStatus | null;
}

export type ShippingWebhookAction =
  /** First durable receipt — run association + apply. */
  | 'process'
  /** Prior delivery already applied to an order — acknowledge, do not re-apply. */
  | 'acknowledge_duplicate'
  /** Recorded but still unmatched — this delivery is the bounded re-check. */
  | 'retry_association';

/** Pure dedupe decision — unit-testable without a database. */
export function decideShippingWebhookAction(
  receipt: Pick<ShippingWebhookReceipt, 'duplicate' | 'priorStatus'>
): ShippingWebhookAction {
  if (!receipt.duplicate) return 'process';
  if (receipt.priorStatus === 'applied') return 'acknowledge_duplicate';
  return 'retry_association';
}

/** Same to_regclass probe the parcel-event path uses — unmigrated
 *  environments must not lose webhook processing over the inbox. */
export async function shippingWebhookInboxAvailable(
  queryable: DbQueryable
): Promise<boolean> {
  const result = await queryable.query<{ exists: boolean }>(
    `SELECT to_regclass('public.shipping_webhook_events') IS NOT NULL AS exists`
  );
  return Boolean(result.rows[0]?.exists);
}

/** Insert the verified event; returns the durable receipt. The caller has
 *  already verified the signature — only verified payloads may enter the
 *  inbox. */
export async function recordShippingWebhookEvent(
  queryable: DbQueryable,
  input: RecordShippingWebhookEventInput
): Promise<ShippingWebhookReceipt> {
  const inserted = await queryable.query<{ id: string }>(
    `
      INSERT INTO shipping_webhook_events (
        carrier, provider, provider_event_id, event_type,
        tracking_number, order_id, payload_hash, payload
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
      ON CONFLICT (provider, provider_event_id)
        WHERE provider_event_id IS NOT NULL
        DO NOTHING
      RETURNING id
    `,
    [
      input.carrier,
      input.provider,
      input.providerEventId,
      input.eventType,
      input.trackingNumber,
      input.orderId,
      input.payloadHash,
      JSON.stringify(input.payload ?? {}),
    ]
  );

  const insertedId = inserted.rows[0]?.id;
  if (insertedId) {
    return { id: insertedId, duplicate: false, priorStatus: null };
  }

  // ON CONFLICT DO NOTHING returned no row — a prior delivery recorded this
  // provider event. Read its status to decide between acknowledging the
  // duplicate and re-attempting association.
  const existing = await queryable.query<{
    id: string;
    status: ShippingWebhookEventStatus;
  }>(
    `
      SELECT id, status
      FROM shipping_webhook_events
      WHERE provider = $1 AND provider_event_id = $2
      LIMIT 1
    `,
    [input.provider, input.providerEventId]
  );

  const row = existing.rows[0];
  // A redelivery bumps the attempt counter so the audit trail shows the
  // carrier retried — the row keeps its current status either way.
  if (row) {
    await queryable.query(
      `
        UPDATE shipping_webhook_events
        SET attempt_count = attempt_count + 1, updated_at = NOW()
        WHERE id = $1
      `,
      [row.id]
    );
  }

  return {
    id: row?.id ?? null,
    duplicate: true,
    priorStatus: row?.status ?? null,
  };
}

/** Resolve the inbox row in the same transaction that applies the parcel
 *  event — the row can never claim applied without the apply committing. */
export async function markShippingWebhookApplied(
  queryable: DbQueryable,
  inboxId: string,
  orderId: string
): Promise<void> {
  await queryable.query(
    `
      UPDATE shipping_webhook_events
      SET
        status = 'applied',
        order_id = $2,
        resolved_at = NOW(),
        updated_at = NOW()
      WHERE id = $1
    `,
    [inboxId, orderId]
  );
}

/** Best-effort bookkeeping on the unresolved path — records why the event
 *  could not be associated while leaving the row 'unmatched' for later
 *  redelivery or operator recovery. */
export async function markShippingWebhookUnresolved(
  queryable: DbQueryable,
  inboxId: string,
  note: string
): Promise<void> {
  await queryable.query(
    `
      UPDATE shipping_webhook_events
      SET
        resolution_note = $2,
        updated_at = NOW()
      WHERE id = $1
        AND status = 'unmatched'
    `,
    [inboxId, note]
  );
}
