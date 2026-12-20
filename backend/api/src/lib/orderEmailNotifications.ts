/**
 * Order-lifecycle email emitters — the email counterpart of the
 * order-commerce notification family (queueCommercePaymentNotifications /
 * queueCommerceParcelSettlementNotifications / queuePayoutProcessedNotification
 * in index.ts).
 *
 * The essential email group for commerce: a buyer whose parcel ships and a
 * buyer whose parcel arrives are the two order moments where email is the
 * honest channel — marketplace norm (eBay, Vinted, Depop all email these),
 * and the one moment family where the buyer is away from the app when the
 * event happens. Push stays the in-the-moment channel; email complements it,
 * gated by the order_updates preference (the same category the push taxonomy
 * maps payout_processed into — a payout email rides order_updates for the
 * same reason).
 *
 * Deliberately NOT wired: escrow release (a per-delivery balance credit for
 * active sellers — in-app already announces it; emailing every release would
 * train sellers to ignore the channel) and every other preference category
 * (no emitter exists; the screen says so per row).
 *
 * Discipline mirrors lib/orderLifecycleNotifications.ts: one email per
 * (transition, recipient) deduped by the email_deliveries claim key,
 * best-effort (a send failure is recorded and logged, never rolls back or
 * fails the transition that already committed), and the caller fires it
 * post-commit without awaiting — the 8s provider timeout must not sit on a
 * payment webhook's response path.
 */
import type { Pool } from 'pg';
import { formatGbpAmount, roundTo, type DbQueryable } from './workerHelpers.js';
import { logger } from './logger.js';
import { escapeHtml, sendCategoryEmail, type SendEmailFn } from './emailNotifications.js';

type Db = Pool | DbQueryable;

interface OrderEmailRow {
  buyer_id: string;
  listing_title: string | null;
  tracking_number: string | null;
}

async function loadOrderEmailRow(db: Db, orderId: string): Promise<OrderEmailRow | null> {
  const result = await db.query<OrderEmailRow>(
    `SELECT o.buyer_id, l.title AS listing_title, o.tracking_number
     FROM orders o
     LEFT JOIN listings l ON l.id = o.listing_id
     WHERE o.id = $1
     LIMIT 1`,
    [orderId],
  );
  return result.rows[0] ?? null;
}

/**
 * Buyer-facing order-shipped email — fired where the family already emits
 * `order_dispatched` (a shipment label or tracking number exists).
 *
 * `eventKey` is the dispatch transition per order, matching the in-app
 * notification's idempotency unit: one email per order shipment, not per
 * webhook retry.
 */
export async function queueOrderShippedEmail(
  db: Db,
  input: { orderId: string; source: string },
  send?: SendEmailFn,
): Promise<void> {
  try {
    const order = await loadOrderEmailRow(db, input.orderId);
    if (!order) {
      return;
    }
    const title = order.listing_title?.trim() || 'your order';
    const tracking = order.tracking_number?.trim();
    const text = tracking
      ? `Your order for ${title} has shipped. Tracking number: ${tracking}.`
      : `Your order for ${title} has shipped.`;
    const html = tracking
      ? `<p>Your order for ${escapeHtml(title)} has shipped.</p><p>Tracking number: ${escapeHtml(tracking)}</p>`
      : `<p>Your order for ${escapeHtml(title)} has shipped.</p>`;

    await sendCategoryEmail(
      db,
      {
        userId: order.buyer_id,
        category: 'order_updates',
        eventKey: `order_dispatched:${input.orderId}`,
        subject: 'Your order is on its way',
        html,
        text,
      },
      send,
    );
  } catch (error) {
    logger.warn(
      { err: error, orderId: input.orderId },
      'orderEmailNotifications: failed to queue order-shipped email',
    );
  }
}

/**
 * Buyer-facing order-delivered email — fired where the family emits
 * `order_delivered` (orders.status → 'delivered').
 */
export async function queueOrderDeliveredEmail(
  db: Db,
  input: { orderId: string; source: string },
  send?: SendEmailFn,
): Promise<void> {
  try {
    const order = await loadOrderEmailRow(db, input.orderId);
    if (!order) {
      return;
    }
    const title = order.listing_title?.trim() || 'your order';

    await sendCategoryEmail(
      db,
      {
        userId: order.buyer_id,
        category: 'order_updates',
        eventKey: `order_delivered:${input.orderId}`,
        subject: 'Your order has been delivered',
        html: `<p>Your order for ${escapeHtml(title)} has been delivered.</p>`,
        text: `Your order for ${title} has been delivered.`,
      },
      send,
    );
  } catch (error) {
    logger.warn(
      { err: error, orderId: input.orderId },
      'orderEmailNotifications: failed to queue order-delivered email',
    );
  }
}

/**
 * Seller-facing payout-sent email — fired where the family emits
 * `payout_processed` with status 'paid' (money actually sent to the bank).
 *
 * Rides the order_updates category: the push taxonomy already maps
 * payout_processed → orderUpdates (mapEventToPushCategory), so the email
 * toggle that governs transactional commerce messages governs this too.
 */
export async function queuePayoutSentEmail(
  db: Db,
  input: { userId: string; payoutRequestId: string; amountGbp: number; source: string },
  send?: SendEmailFn,
): Promise<void> {
  try {
    const amount = formatGbpAmount(roundTo(Math.max(0, input.amountGbp), 2));

    await sendCategoryEmail(
      db,
      {
        userId: input.userId,
        category: 'order_updates',
        eventKey: `payout_processed:${input.payoutRequestId}`,
        subject: 'Your payout is on its way',
        html: `<p>${escapeHtml(amount)} was sent to your bank.</p>`,
        text: `${amount} was sent to your bank.`,
      },
      send,
    );
  } catch (error) {
    logger.warn(
      { err: error, payoutRequestId: input.payoutRequestId },
      'orderEmailNotifications: failed to queue payout-sent email',
    );
  }
}
