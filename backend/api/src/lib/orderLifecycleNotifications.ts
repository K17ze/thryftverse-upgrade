/**
 * Order-lifecycle notification emitters — the feed/push counterpart of the
 * order commerce-card family.
 *
 * The order event registry (lib/notificationEventRegistry.ts), the push
 * taxonomy (lib/workerHelpers.ts) and the notification feed all declare
 * `order_cancelled`, `order_refunded`, `order_in_transit` and
 * `order_out_for_delivery`, but nothing emitted them: a cancelled order or
 * an executed refund reached the user only as an in-thread chat card — no
 * feed row, no push. These emitters close that gap at the transition sites
 * (post-commit, best-effort), following the same discipline as the wired
 * siblings in index.ts (queueCommercePaymentNotifications /
 * queueCommerceParcelSettlementNotifications):
 *
 *   - one notification per (transition, recipient), deduped by
 *     `notification_events (user_id, idempotency_key)` — concurrent or
 *     repeated cancel paths for the same order collapse to one row;
 *   - buyer-facing for order-state events; the seller is notified only where
 *     the event is actionable for them (a refund issued claws back their
 *     commission — mirrors how order_paid notifies both parties);
 *   - best-effort: a notification failure is logged and never rolls back
 *     or fails the transition that already committed (safetyNotifications
 *     pattern).
 *
 * Recipient rules encoded here:
 *
 *   order_cancelled   → buyer only. No cancel path requires seller action
 *                       (the listing restores automatically via the
 *                       checkout-reconcile trigger), and offer-checkout
 *                       cancels already notify the seller through the
 *                       offer family (offer.checkout_expired →
 *                       outboxDrainHandler). Payment-failure cancels are
 *                       deliberately NOT emitted here — settlePaymentIntent's
 *                       compensate branch appends `payment.failed`, which the
 *                       outbox drain already turns into a buyer
 *                       `payment_failed` notification for the same transition.
 *
 *   order_refunded    → buyer + seller at every FULL-refund transition
 *                       (orders.status → 'refunded'). Partial refunds stay
 *                       card-only: the order keeps its live status
 *                       (resolveRefundCardState invariant) and the provider
 *                       paths that move the buyer's money already notify them
 *                       via `refund_completed` — `notifyBuyer: false` lets
 *                       those paths add the seller without double-notifying
 *                       the buyer.
 *
 *   order_in_transit /
 *   order_out_for_delivery → buyer only, from genuine carrier scans
 *                       (applyOrderParcelEvent). The orders.status machine
 *                       coarsens scans into 'shipped', but the scan itself is
 *                       a durable order_parcel_events fact and the commerce
 *                       card layer already announces 'order_in_transit' for
 *                       it — these emitters mirror that gate exactly
 *                       (status 'shipped' + in_transit/out_for_delivery
 *                       scan, gated on the apply not being an idempotent
 *                       replay) so feed, push and card agree. Per-order
 *                       idempotency keys keep it to one row per state per
 *                       order, not per scan.
 */
import type { Pool } from 'pg';
import { formatGbpAmount, roundTo, type DbQueryable } from './workerHelpers.js';
import { logger } from './logger.js';

/** Same shape as lib/workerRuntime.ts queueUserNotification — duplicated as
 *  a type (not imported) so this module stays free of the workerRuntime
 *  import graph; the default implementation below lazy-imports it. */
export type OrderNotificationQueueFn = (input: {
  userId: string;
  title: string;
  body: string;
  payload?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
  eventType?: string;
  actorUserId?: string;
  imageUrl?: string;
  route?: Record<string, unknown>;
  idempotencyKey?: string;
  forcePush?: boolean;
}) => Promise<string | null>;

/** workerRuntime instantiates the Redis singleton at load time, which must
 *  not run in unit tests or route-module import graphs that never queue a
 *  notification (pattern: routes/orderFulfilment.ts). */
async function defaultQueueUserNotification(
  input: Parameters<OrderNotificationQueueFn>[0],
): Promise<string | null> {
  const { queueUserNotification } = await import('./workerRuntime.js');
  return queueUserNotification(input);
}

type Db = Pool | DbQueryable;

/**
 * Buyer-facing `order_cancelled` — emitted post-commit wherever an order
 * transitions to 'cancelled'.
 *
 * `reason` selects truthful copy: a buyer who cancelled their own order is
 * told so; a reservation that lapsed unpaid is told the checkout was not
 * completed in time. Payment-failure cancels never reach this emitter (the
 * buyer already receives `payment_failed` for that transition).
 */
export async function queueOrderCancelledNotification(
  db: Db,
  input: {
    orderId: string;
    reason: 'buyer_cancelled' | 'checkout_expired';
    source: string;
  },
  queue: OrderNotificationQueueFn = defaultQueueUserNotification,
): Promise<void> {
  try {
    const orderResult = await db.query<{
      buyer_id: string;
      listing_title: string | null;
    }>(
      `SELECT o.buyer_id, l.title AS listing_title
       FROM orders o
       LEFT JOIN listings l ON l.id = o.listing_id
       WHERE o.id = $1
       LIMIT 1`,
      [input.orderId],
    );
    const order = orderResult.rows[0];
    if (!order) {
      return;
    }
    const listingTitle = order.listing_title?.trim() || 'your order';
    const body = input.reason === 'buyer_cancelled'
      ? `You cancelled your order for ${listingTitle}.`
      : `Checkout wasn't completed in time — your order for ${listingTitle} was cancelled.`;

    await queue({
      userId: order.buyer_id,
      title: 'Order cancelled',
      body,
      eventType: 'order_cancelled',
      payload: {
        event: 'order_cancelled',
        orderId: input.orderId,
        reason: input.reason,
      },
      route: { screen: 'OrderDetail', params: { orderId: input.orderId } },
      idempotencyKey: `order_cancelled_buyer_${input.orderId}`,
      metadata: { source: input.source },
    });
  } catch (error) {
    logger.warn(
      { err: error, orderId: input.orderId },
      'orderLifecycleNotifications: failed to queue order-cancelled notification',
    );
  }
}

/**
 * `order_refunded` — buyer + seller at every FULL-refund transition
 * (orders.status → 'refunded').
 *
 * `notifyBuyer: false` is for paths where the buyer's money movement is
 * already announced by `refund_completed` (the provider-webhook path): the
 * seller is owed the notice, the buyer is not notified twice for the same
 * transition.
 */
export async function queueOrderRefundedNotifications(
  db: Db,
  input: {
    orderId: string;
    amountGbp: number;
    source: string;
    notifyBuyer: boolean;
  },
  queue: OrderNotificationQueueFn = defaultQueueUserNotification,
): Promise<void> {
  try {
    const orderResult = await db.query<{
      buyer_id: string;
      seller_id: string;
      listing_title: string | null;
    }>(
      `SELECT o.buyer_id, o.seller_id, l.title AS listing_title
       FROM orders o
       LEFT JOIN listings l ON l.id = o.listing_id
       WHERE o.id = $1
       LIMIT 1`,
      [input.orderId],
    );
    const order = orderResult.rows[0];
    if (!order) {
      return;
    }
    const listingTitle = order.listing_title?.trim() || 'your order';
    const amount = formatGbpAmount(roundTo(Math.max(0, input.amountGbp), 2));

    if (input.notifyBuyer) {
      await queue({
        userId: order.buyer_id,
        title: 'Order refunded',
        body: `${amount} refunded for ${listingTitle}.`,
        eventType: 'order_refunded',
        payload: {
          event: 'order_refunded',
          orderId: input.orderId,
          amountGbp: roundTo(Math.max(0, input.amountGbp), 2),
        },
        route: { screen: 'OrderDetail', params: { orderId: input.orderId } },
        idempotencyKey: `order_refunded_buyer_${input.orderId}`,
        metadata: { source: input.source },
      });
    }

    await queue({
      userId: order.seller_id,
      title: 'Refund issued',
      body: `${amount} was refunded to the buyer for ${listingTitle}.`,
      eventType: 'order_refunded',
      payload: {
        event: 'order_refunded',
        orderId: input.orderId,
        amountGbp: roundTo(Math.max(0, input.amountGbp), 2),
      },
      route: { screen: 'OrderDetail', params: { orderId: input.orderId } },
      idempotencyKey: `order_refunded_seller_${input.orderId}`,
      metadata: { source: input.source },
    });
  } catch (error) {
    logger.warn(
      { err: error, orderId: input.orderId },
      'orderLifecycleNotifications: failed to queue order-refunded notification',
    );
  }
}

/**
 * Buyer-facing `order_in_transit` / `order_out_for_delivery` — emitted
 * post-commit for a genuine carrier scan on a shipped order.
 *
 * Gate mirrors the commerce-card layer (emitParcelOrderCards): only a
 * 'shipped' order announces transit, and only for in_transit /
 * out_for_delivery scans. The caller supplies the buyer id (the parcel
 * routes already hold the order row); no order re-read is needed.
 */
export async function queueOrderTransitNotification(
  input: {
    orderId: string;
    buyerId: string;
    eventType: 'order_in_transit' | 'order_out_for_delivery';
    source: string;
    provider?: string | null;
  },
  queue: OrderNotificationQueueFn = defaultQueueUserNotification,
): Promise<void> {
  try {
    const body = input.eventType === 'order_in_transit'
      ? 'Your parcel is moving with the carrier.'
      : 'Your parcel is out for delivery.';

    await queue({
      userId: input.buyerId,
      title: input.eventType === 'order_in_transit' ? 'In transit' : 'Out for delivery',
      body,
      eventType: input.eventType,
      payload: {
        event: input.eventType,
        orderId: input.orderId,
        provider: input.provider ?? null,
      },
      route: { screen: 'OrderDetail', params: { orderId: input.orderId } },
      idempotencyKey: `${input.eventType}_buyer_${input.orderId}`,
      metadata: { source: input.source },
    });
  } catch (error) {
    logger.warn(
      { err: error, orderId: input.orderId, eventType: input.eventType },
      'orderLifecycleNotifications: failed to queue transit notification',
    );
  }
}