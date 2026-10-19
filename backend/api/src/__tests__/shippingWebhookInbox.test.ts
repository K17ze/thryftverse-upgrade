import assert from 'node:assert/strict';
import test from 'node:test';

// ─────────────────────────────────────────────────────────────────────────────
// R14 — durable shipping-webhook inbox.
//
// handleShippingWebhook records every verified carrier event in
// shipping_webhook_events BEFORE attempting order/tracking association:
//   - unmatched events stay auditable + associable (status 'unmatched',
//     resolved_at NULL) instead of being acknowledged-and-lost;
//   - redeliveries dedupe on (provider, provider_event_id);
//   - a redelivery of a still-unmatched event is the bounded re-check —
//     association retries on delivery;
//   - a redelivery of an 'applied' event is acknowledged without re-applying.
//
// These tests exercise lib/shippingWebhookInbox.ts against a scripted
// in-memory table that honours the ON CONFLICT dedupe contract, plus the
// pure decideShippingWebhookAction mapping.
// ─────────────────────────────────────────────────────────────────────────────

import type { DbQueryable } from '../lib/workerHelpers.js';
import {
  decideShippingWebhookAction,
  markShippingWebhookApplied,
  markShippingWebhookUnresolved,
  recordShippingWebhookEvent,
  shippingWebhookInboxAvailable,
  type RecordShippingWebhookEventInput,
  type ShippingWebhookEventStatus,
} from '../lib/shippingWebhookInbox.js';

interface InboxRow {
  id: string;
  carrier: string;
  provider: string;
  provider_event_id: string | null;
  event_type: string | null;
  tracking_number: string | null;
  order_id: string | null;
  payload_hash: string;
  payload: unknown;
  status: ShippingWebhookEventStatus;
  resolution_note: string | null;
  attempt_count: number;
  received_at: string;
  resolved_at: string | null;
}

function buildInboxDb() {
  const rows = new Map<string, InboxRow>();
  let seq = 0;

  const query = async (rawSql: string, params: unknown[] = []) => {
    const sql = rawSql.replace(/\s+/g, ' ').trim();
    if (/to_regclass/.test(sql)) {
      return { rows: [{ exists: true }], rowCount: 1 };
    }
    if (/INSERT INTO shipping_webhook_events/.test(sql)) {
      const providerEventId = params[2] as string | null;
      // Partial unique index: conflict only when provider_event_id is set.
      if (providerEventId) {
        const existing = [...rows.values()].find(
          (r) => r.provider === params[1] && r.provider_event_id === providerEventId
        );
        if (existing) return { rows: [], rowCount: 0 };
      }
      seq += 1;
      const row: InboxRow = {
        id: `swe_${seq}`,
        carrier: String(params[0]),
        provider: String(params[1]),
        provider_event_id: providerEventId,
        event_type: params[3] as string | null,
        tracking_number: params[4] as string | null,
        order_id: params[5] as string | null,
        payload_hash: String(params[6]),
        payload: JSON.parse(String(params[7])),
        status: 'unmatched',
        resolution_note: null,
        attempt_count: 1,
        received_at: new Date().toISOString(),
        resolved_at: null,
      };
      rows.set(row.id, row);
      return { rows: [{ id: row.id }], rowCount: 1 };
    }
    if (/SELECT id, status FROM shipping_webhook_events/.test(sql)) {
      const row = [...rows.values()].find(
        (r) => r.provider === params[0] && r.provider_event_id === params[1]
      );
      return {
        rows: row ? [{ id: row.id, status: row.status }] : [],
        rowCount: row ? 1 : 0,
      };
    }
    if (/attempt_count = attempt_count \+ 1/.test(sql)) {
      const row = rows.get(String(params[0]))!;
      row.attempt_count += 1;
      return { rows: [], rowCount: 1 };
    }
    if (/status = 'applied'/.test(sql)) {
      const row = rows.get(String(params[0]))!;
      row.status = 'applied';
      row.order_id = String(params[1]);
      row.resolved_at = new Date().toISOString();
      return { rows: [], rowCount: 1 };
    }
    if (/resolution_note = \$2/.test(sql)) {
      const row = rows.get(String(params[0]))!;
      if (row.status === 'unmatched') row.resolution_note = String(params[1]);
      return { rows: [], rowCount: 1 };
    }
    throw new Error(`Unmocked query: ${sql.slice(0, 80)}`);
  };

  return { query: query as unknown as DbQueryable['query'], rows } as {
    query: DbQueryable['query'];
    rows: Map<string, InboxRow>;
  } & DbQueryable;
}

const EVENT: RecordShippingWebhookEventInput = {
  carrier: 'easyship',
  provider: 'easyship',
  providerEventId: 'evt_carrier_1',
  eventType: 'in_transit',
  trackingNumber: 'TRK-123',
  orderId: null,
  payloadHash: 'a'.repeat(64),
  payload: { tracking_number: 'TRK-123', event: 'in_transit' },
};

// ── decideShippingWebhookAction (pure mapping) ───────────────────────────────

test('first durable receipt is processed', () => {
  assert.equal(
    decideShippingWebhookAction({ duplicate: false, priorStatus: null }),
    'process'
  );
});

test('redelivery of an applied event is acknowledged without re-applying', () => {
  assert.equal(
    decideShippingWebhookAction({ duplicate: true, priorStatus: 'applied' }),
    'acknowledge_duplicate'
  );
});

test('redelivery of an unmatched event retries association', () => {
  assert.equal(
    decideShippingWebhookAction({ duplicate: true, priorStatus: 'unmatched' }),
    'retry_association'
  );
  assert.equal(
    decideShippingWebhookAction({ duplicate: true, priorStatus: 'dead' }),
    'retry_association'
  );
  // Missing prior row (e.g. conflict probe raced) defaults to retry — the
  // parcel-event dedupe still guards the apply path.
  assert.equal(
    decideShippingWebhookAction({ duplicate: true, priorStatus: null }),
    'retry_association'
  );
});

// ── recordShippingWebhookEvent against a deduping store ─────────────────────

test('unmatched event survives the ack as a durable inbox row', async () => {
  const db = buildInboxDb();
  assert.equal(await shippingWebhookInboxAvailable(db), true);

  const receipt = await recordShippingWebhookEvent(db, EVENT);

  assert.equal(receipt.duplicate, false);
  assert.ok(receipt.id);

  const row = db.rows.get(receipt.id!)!;
  assert.equal(row.status, 'unmatched');
  assert.equal(row.resolved_at, null);
  assert.equal(row.tracking_number, 'TRK-123');
  assert.equal(row.payload_hash, 'a'.repeat(64));
  assert.equal(row.received_at !== null, true);
});

test('redelivery dedupes on (provider, provider_event_id) and bumps attempts', async () => {
  const db = buildInboxDb();
  const first = await recordShippingWebhookEvent(db, EVENT);
  const second = await recordShippingWebhookEvent(db, {
    ...EVENT,
    payloadHash: 'b'.repeat(64), // same event id, body re-encoded upstream
  });

  assert.equal(second.duplicate, true);
  assert.equal(second.id, first.id);
  assert.equal(second.priorStatus, 'unmatched');
  assert.equal(db.rows.size, 1, 'no second inbox row for a redelivery');
  assert.equal(db.rows.get(first.id!)!.attempt_count, 2);
});

test('resolved event is marked applied atomically with its order', async () => {
  const db = buildInboxDb();
  const receipt = await recordShippingWebhookEvent(db, EVENT);
  await markShippingWebhookApplied(db, receipt.id!, 'ord_9');

  const row = db.rows.get(receipt.id!)!;
  assert.equal(row.status, 'applied');
  assert.equal(row.order_id, 'ord_9');
  assert.ok(row.resolved_at);

  // A redelivery after apply is a duplicate that must not re-apply.
  const again = await recordShippingWebhookEvent(db, EVENT);
  assert.equal(decideShippingWebhookAction(again), 'acknowledge_duplicate');
});

test('unmatched annotation records the reason and keeps the row open', async () => {
  const db = buildInboxDb();
  const receipt = await recordShippingWebhookEvent(db, EVENT);
  await markShippingWebhookUnresolved(db, receipt.id!, 'no_order_linked');

  const row = db.rows.get(receipt.id!)!;
  assert.equal(row.status, 'unmatched');
  assert.equal(row.resolution_note, 'no_order_linked');
  assert.equal(row.resolved_at, null);
});

test('events without a provider event id insert without dedupe', async () => {
  const db = buildInboxDb();
  const first = await recordShippingWebhookEvent(db, {
    ...EVENT,
    providerEventId: null,
  });
  const second = await recordShippingWebhookEvent(db, {
    ...EVENT,
    providerEventId: null,
  });

  assert.equal(first.duplicate, false);
  assert.equal(second.duplicate, false);
  assert.notEqual(first.id, second.id);
  assert.equal(db.rows.size, 2);
});
