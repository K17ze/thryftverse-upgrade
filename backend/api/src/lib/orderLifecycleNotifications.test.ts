/**
 * Order-lifecycle notification emitter contract.
 *
 * Locks the wiring decisions of lib/orderLifecycleNotifications.ts — the
 * emitters that close the dead order_cancelled / order_refunded /
 * order_in_transit / order_out_for_delivery family:
 *
 *   - every emit fires with the right recipient, eventType, idempotency key
 *     and OrderDetail route (the family grammar);
 *   - order_refunded honours notifyBuyer (provider paths that already
 *     announce refund_completed to the buyer must not double-notify);
 *   - partial-refund exclusion: only the full flip notifies;
 *   - best-effort: a queue failure never rejects (the transition that
 *     committed must not fail on notification I/O);
 *   - taxonomy: each event type maps to the orderUpdates push category, and
 *     only order_cancelled is a critical (quiet-hours-bypassing) type —
 *     the other three follow normal orderUpdates gating.
 *
 * Dialect: node:test (no vitest import) — picked up by scripts/run-unit-tests.mjs.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  queueOrderCancelledNotification,
  queueOrderRefundedNotifications,
  queueOrderTransitNotification,
  type OrderNotificationQueueFn,
} from './orderLifecycleNotifications.js';
import { mapEventToPushCategory, isCriticalEventType, type DbQueryable } from './workerHelpers.js';

type QueueCall = Parameters<OrderNotificationQueueFn>[0];

/** Scripted one-row fake — same casting pattern as the orderChatCards /
 *  offerChatCards test harnesses (pg's query overloads don't admit a plain
 *  scripted function without a cast at the boundary). */
function fakeDb(orderRow: Record<string, unknown> | null): DbQueryable {
  const query = async () => ({ rows: orderRow ? [orderRow] : [] });
  return { query: query as unknown as DbQueryable['query'] } as DbQueryable;
}

function recordingQueue(): { queue: OrderNotificationQueueFn; calls: QueueCall[] } {
  const calls: QueueCall[] = [];
  return {
    calls,
    queue: async (input) => {
      calls.push(input);
      return `notif_${calls.length}`;
    },
  };
}

const ORDER_ROW = {
  buyer_id: 'usr_buyer',
  seller_id: 'usr_seller',
  listing_title: 'Vintage leather jacket',
};

describe('queueOrderCancelledNotification', () => {
  it('notifies the buyer with the order_cancelled family grammar', async () => {
    const { queue, calls } = recordingQueue();
    await queueOrderCancelledNotification(
      fakeDb(ORDER_ROW),
      { orderId: 'ord_1', reason: 'buyer_cancelled', source: 'buyer_cancel' },
      queue,
    );

    assert.equal(calls.length, 1);
    const call = calls[0]!;
    assert.equal(call.userId, 'usr_buyer');
    assert.equal(call.eventType, 'order_cancelled');
    assert.equal(call.idempotencyKey, 'order_cancelled_buyer_ord_1');
    assert.deepEqual(call.route, { screen: 'OrderDetail', params: { orderId: 'ord_1' } });
    assert.deepEqual(call.payload, {
      event: 'order_cancelled',
      orderId: 'ord_1',
      reason: 'buyer_cancelled',
    });
    assert.deepEqual(call.metadata, { source: 'buyer_cancel' });
    assert.match(call.body, /Vintage leather jacket/);
  });

  it('uses checkout-expiry copy for reservation lapses', async () => {
    const { queue, calls } = recordingQueue();
    await queueOrderCancelledNotification(
      fakeDb(ORDER_ROW),
      { orderId: 'ord_2', reason: 'checkout_expired', source: 'reservation_sweep' },
      queue,
    );

    assert.equal(calls.length, 1);
    assert.match(calls[0]!.body, /Checkout wasn't completed in time/);
    assert.equal(calls[0]!.payload?.reason, 'checkout_expired');
  });

  it('falls back to a neutral title when the listing is gone', async () => {
    const { queue, calls } = recordingQueue();
    await queueOrderCancelledNotification(
      fakeDb({ buyer_id: 'usr_buyer', listing_title: null }),
      { orderId: 'ord_3', reason: 'buyer_cancelled', source: 'buyer_cancel' },
      queue,
    );

    assert.match(calls[0]!.body, /your order/);
  });

  it('emits nothing when the order row is gone', async () => {
    const { queue, calls } = recordingQueue();
    await queueOrderCancelledNotification(
      fakeDb(null),
      { orderId: 'ord_missing', reason: 'buyer_cancelled', source: 'buyer_cancel' },
      queue,
    );

    assert.equal(calls.length, 0);
  });

  it('is best-effort — a queue failure never rejects', async () => {
    await queueOrderCancelledNotification(
      fakeDb(ORDER_ROW),
      { orderId: 'ord_4', reason: 'buyer_cancelled', source: 'buyer_cancel' },
      async () => {
        throw new Error('redis down');
      },
    );
    // Resolves — the committed cancel must not fail on notification I/O.
  });
});

describe('queueOrderRefundedNotifications', () => {
  it('notifies buyer and seller with distinct per-party keys on the full flip', async () => {
    const { queue, calls } = recordingQueue();
    await queueOrderRefundedNotifications(
      fakeDb(ORDER_ROW),
      { orderId: 'ord_1', amountGbp: 42.5, source: 'refund_execute', notifyBuyer: true },
      queue,
    );

    assert.equal(calls.length, 2);
    const [buyerCall, sellerCall] = calls;
    assert.equal(buyerCall!.userId, 'usr_buyer');
    assert.equal(buyerCall!.eventType, 'order_refunded');
    assert.equal(buyerCall!.idempotencyKey, 'order_refunded_buyer_ord_1');
    assert.match(buyerCall!.body, /£42\.50 refunded for Vintage leather jacket/);
    assert.equal(sellerCall!.userId, 'usr_seller');
    assert.equal(sellerCall!.eventType, 'order_refunded');
    assert.equal(sellerCall!.idempotencyKey, 'order_refunded_seller_ord_1');
    assert.match(sellerCall!.body, /£42\.50 was refunded to the buyer/);
    for (const call of calls) {
      assert.deepEqual(call.route, { screen: 'OrderDetail', params: { orderId: 'ord_1' } });
      assert.deepEqual(call.metadata, { source: 'refund_execute' });
    }
  });

  it('notifies the seller only when the buyer is already covered by refund_completed', async () => {
    const { queue, calls } = recordingQueue();
    await queueOrderRefundedNotifications(
      fakeDb(ORDER_ROW),
      { orderId: 'ord_2', amountGbp: 10, source: 'provider_webhook', notifyBuyer: false },
      queue,
    );

    assert.equal(calls.length, 1);
    assert.equal(calls[0]!.userId, 'usr_seller');
    assert.equal(calls[0]!.idempotencyKey, 'order_refunded_seller_ord_2');
  });

  it('emits nothing when the order row is gone', async () => {
    const { queue, calls } = recordingQueue();
    await queueOrderRefundedNotifications(
      fakeDb(null),
      { orderId: 'ord_missing', amountGbp: 5, source: 'refund_check', notifyBuyer: true },
      queue,
    );

    assert.equal(calls.length, 0);
  });

  it('is best-effort — a queue failure never rejects', async () => {
    await queueOrderRefundedNotifications(
      fakeDb(ORDER_ROW),
      { orderId: 'ord_3', amountGbp: 5, source: 'refund_reconcile', notifyBuyer: true },
      async () => {
        throw new Error('db down');
      },
    );
  });
});

describe('queueOrderTransitNotification', () => {
  it('emits order_in_transit with the per-order buyer key', async () => {
    const { queue, calls } = recordingQueue();
    await queueOrderTransitNotification(
      {
        orderId: 'ord_1',
        buyerId: 'usr_buyer',
        eventType: 'order_in_transit',
        source: 'shipping_webhook',
        provider: 'evri',
      },
      queue,
    );

    assert.equal(calls.length, 1);
    const call = calls[0]!;
    assert.equal(call.userId, 'usr_buyer');
    assert.equal(call.eventType, 'order_in_transit');
    assert.equal(call.idempotencyKey, 'order_in_transit_buyer_ord_1');
    assert.deepEqual(call.route, { screen: 'OrderDetail', params: { orderId: 'ord_1' } });
    assert.deepEqual(call.payload, {
      event: 'order_in_transit',
      orderId: 'ord_1',
      provider: 'evri',
    });
  });

  it('emits order_out_for_delivery with its own key', async () => {
    const { queue, calls } = recordingQueue();
    await queueOrderTransitNotification(
      {
        orderId: 'ord_1',
        buyerId: 'usr_buyer',
        eventType: 'order_out_for_delivery',
        source: 'admin_parcel_event',
      },
      queue,
    );

    assert.equal(calls.length, 1);
    assert.equal(calls[0]!.eventType, 'order_out_for_delivery');
    assert.equal(calls[0]!.idempotencyKey, 'order_out_for_delivery_buyer_ord_1');
  });

  it('is best-effort — a queue failure never rejects', async () => {
    await queueOrderTransitNotification(
      { orderId: 'ord_1', buyerId: 'usr_buyer', eventType: 'order_in_transit', source: 'shipping_webhook' },
      async () => {
        throw new Error('down');
      },
    );
  });
});

describe('order-lifecycle event taxonomy', () => {
  it('maps every wired event type to the orderUpdates push category', () => {
    for (const eventType of [
      'order_cancelled',
      'order_refunded',
      'order_in_transit',
      'order_out_for_delivery',
    ]) {
      assert.equal(
        mapEventToPushCategory(eventType),
        'orderUpdates',
        `${eventType} must map to orderUpdates`,
      );
    }
  });

  it('only order_cancelled bypasses quiet hours; the rest follow normal gating', () => {
    // order_cancelled is in CRITICAL_EVENT_TYPES (workerHelpers) — the push
    // reaches the buyer even during their quiet window. The refund and
    // transit types deliberately are NOT critical: they follow the normal
    // orderUpdates category gating (preference toggle + quiet-hours
    // deferral), which contains transit-scan noise.
    assert.ok(isCriticalEventType('order_cancelled'));
    assert.ok(!isCriticalEventType('order_refunded'));
    assert.ok(!isCriticalEventType('order_in_transit'));
    assert.ok(!isCriticalEventType('order_out_for_delivery'));
  });
});