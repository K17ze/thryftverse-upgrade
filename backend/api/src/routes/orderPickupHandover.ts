/**
 * Code-verified in-person handover for local-pickup orders.
 *
 * Reference grammar — eBay Android 6.279.0.1 (OBSERVED via REA, JADX
 * headless, evidence ev_8da76ede…): `com.ebay.mobile.viewitem.securelocalpickup.ui.BuyerShowCodeActivity`
 * and `SellerValidateCodeActivity`. The buyer is shown a platform-issued code
 * at the handover; the seller types it to confirm the parcel changed hands.
 * The code is the proof-of-handoff trust event — a seller-side "handed over"
 * claim without it is unverifiable, and ThryftVerse's carrier-only fulfilment
 * path had no in-person equivalent at all.
 *
 *   GET /orders/:orderId/pickup-handover
 *     Buyer or seller on a pickup-eligible order (the listing's declared
 *     shipping_options.localPickup). The buyer's copy lazily ISSUES the code
 *     on first read while the order is paid (idempotent afterwards); the
 *     seller's copy never carries the code — the seller types what the buyer
 *     shows, exactly like the reference.
 *
 *   POST /orders/:orderId/pickup-handover   { code }
 *     Seller-only confirmation. Inside one transaction: the order row is
 *     locked, the code must match, a `delivered` parcel event is recorded
 *     under provider `pickup_handover` with the per-order idempotent
 *     provider_event_id, and orders.status advances to 'delivered'. The 076
 *     lifecycle trigger stamps shipped_at/delivered_at and the escrow sweep
 *     pays 'delivered' orders, so the existing trust chain carries the
 *     money — no new settlement path. Post-commit, the canonical
 *     order_delivered notification/email family fires best-effort with the
 *     same per-order idempotency keys the carrier path uses, so feed, push
 *     and email can never double-fire across the two fulfilment routes.
 *
 * Fail-closed rules: no listing or no declared localPickup ⇒ 409;
 * order not 'paid' ⇒ 409 (a cancelled, already-shipped or already-confirmed
 * order states its own state); buyer never opened the order ⇒ 409
 * CODE_NOT_ISSUED; wrong code ⇒ 422 CODE_MISMATCH. Nothing here fabricates a
 * handover: only the code match moves the order.
 */
import { randomInt } from 'node:crypto';
import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { queueOrderDeliveredEmail } from '../lib/orderEmailNotifications.js';

/** Unambiguous display alphabet — no I/L/O/0/1. The buyer reads this aloud
 *  or holds the screen up; every character must survive both. */
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 8;

function generateHandoverCode(): string {
  let out = '';
  for (let i = 0; i < CODE_LENGTH; i += 1) {
    out += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  }
  return out;
}

type PickupOrderRow = {
  id: string;
  buyer_id: string;
  seller_id: string;
  status: string;
  pickup_handover_code: string | null;
  pickup_handover_confirmed_at: string | null;
  local_pickup: boolean;
};

const PICKUP_ORDER_SELECT = `
  SELECT
    o.id, o.buyer_id, o.seller_id, o.status,
    o.pickup_handover_code,
    o.pickup_handover_confirmed_at::text,
    COALESCE((l.shipping_options->>'localPickup')::boolean, false) AS local_pickup
  FROM orders o
  LEFT JOIN listings l ON l.id = o.listing_id
  WHERE o.id = $1
  LIMIT 1`;

/** The parcel-event table is a migration-era dependency (019); the
 *  handoff-assertion route degrades honestly when it is absent. Same probe. */
async function parcelEventsTableAvailable(client: PoolClient): Promise<boolean> {
  const result = await client.query<{ exists: boolean }>(
    `SELECT to_regclass('order_parcel_events') IS NOT NULL AS exists`,
  );
  return result.rows[0]?.exists === true;
}

export interface OrderPickupHandoverRouteDeps {
  app: FastifyInstance;
  db: Pool;
}

export function registerOrderPickupHandoverRoutes({
  app,
  db,
}: OrderPickupHandoverRouteDeps): void {
  // ─── GET /orders/:orderId/pickup-handover ─────────────────────────────────
  app.get('/orders/:orderId/pickup-handover', async (request, reply) => {
    const paramsSchema = z.object({ orderId: z.string().min(4).max(64) });
    const { orderId } = paramsSchema.parse(request.params);
    const userId = request.authUser?.userId;

    if (!userId) {
      reply.code(401);
      return { ok: false, error: 'Authentication required' };
    }

    const result = await db.query<PickupOrderRow>(PICKUP_ORDER_SELECT, [orderId]);
    const order = result.rows[0];
    if (!order) {
      reply.code(404);
      return { ok: false, error: 'Order not found', code: 'ORDER_NOT_FOUND' };
    }
    const isBuyer = order.buyer_id === userId;
    const isSeller = order.seller_id === userId;
    if (!isBuyer && !isSeller) {
      reply.code(403);
      return {
        ok: false,
        error: 'Only the buyer and seller can view the pickup handover',
        code: 'FORBIDDEN',
      };
    }
    if (!order.local_pickup) {
      reply.code(409);
      return {
        ok: false,
        error: 'This order is not a local-pickup order — the seller did not offer in-person collection',
        code: 'NOT_A_PICKUP_ORDER',
      };
    }

    // Lazy issuance — the buyer's first read of a paid pickup order mints the
    // code once. Idempotent afterwards; a concurrent second reader loses the
    // unique-index race and re-reads the stored code.
    let code = order.pickup_handover_code;
    if (isBuyer && !code && order.status === 'paid') {
      for (let attempt = 0; attempt < 5 && !code; attempt += 1) {
        const candidate = generateHandoverCode();
        try {
          const updated = await db.query<{ pickup_handover_code: string }>(
            `UPDATE orders
                SET pickup_handover_code = $2
              WHERE id = $1 AND pickup_handover_code IS NULL AND status = 'paid'
          RETURNING pickup_handover_code`,
            [orderId, candidate],
          );
          if (updated.rows[0]) {
            code = updated.rows[0].pickup_handover_code;
          } else {
            // Zero rows: the order stopped being issuable (cancelled /
            // shipped between the read above and this write), or a
            // concurrent reader won the code — re-read the stored fact
            // once instead of minting again. The column must not carry a
            // code on an order the write path would never honour.
            const recheck = await db.query<{ pickup_handover_code: string | null }>(
              `SELECT pickup_handover_code FROM orders WHERE id = $1`,
              [orderId],
            );
            code = recheck.rows[0]?.pickup_handover_code ?? null;
            if (!code) break; // no longer issuable — stay honest, no code
          }
        } catch (error) {
          // 23505 = unique violation on the code index — another order won
          // this random string; regenerate. Anything else is a real failure.
          if ((error as { code?: string }).code !== '23505') throw error;
        }
      }
    }

    return {
      ok: true,
      orderId: order.id,
      eligible: true,
      role: isBuyer ? 'buyer' : 'seller',
      status: order.status,
      /** Buyer only, and only while issuance applies — the seller's copy of
       *  this payload never carries the code (they type what the buyer shows). */
      code: isBuyer ? code : null,
      codeIssued: Boolean(code),
      confirmedAt: order.pickup_handover_confirmed_at,
    };
  });

  // ─── POST /orders/:orderId/pickup-handover ────────────────────────────────
  app.post('/orders/:orderId/pickup-handover', async (request, reply) => {
    const paramsSchema = z.object({ orderId: z.string().min(4).max(64) });
    const bodySchema = z.object({ code: z.string().trim().min(4).max(32) });
    const { orderId } = paramsSchema.parse(request.params);
    const body = bodySchema.parse(request.body ?? {});
    const userId = request.authUser?.userId;

    if (!userId) {
      reply.code(401);
      return { ok: false, error: 'Authentication required' };
    }

    const client = await db.connect();
    try {
      await client.query('BEGIN');

      // Row lock serialises this confirmation with parcel events and other
      // handover attempts for the same order.
      const locked = await client.query<PickupOrderRow>(
        `${PICKUP_ORDER_SELECT} FOR UPDATE OF o`,
        [orderId],
      );
      const order = locked.rows[0];
      if (!order) {
        await client.query('ROLLBACK');
        reply.code(404);
        return { ok: false, error: 'Order not found', code: 'ORDER_NOT_FOUND' };
      }
      if (order.seller_id !== userId) {
        await client.query('ROLLBACK');
        reply.code(403);
        return {
          ok: false,
          error: 'Only the seller can confirm the in-person handover',
          code: 'FORBIDDEN',
        };
      }
      if (!order.local_pickup) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: 'This order is not a local-pickup order — there is no handover to confirm',
          code: 'NOT_A_PICKUP_ORDER',
        };
      }
      // Idempotent replay — a confirmed handover answers with its own fact.
      if (order.pickup_handover_confirmed_at) {
        await client.query('COMMIT');
        return {
          ok: true,
          orderId: order.id,
          status: order.status,
          confirmedAt: order.pickup_handover_confirmed_at,
          alreadyConfirmed: true,
        };
      }
      if (order.status !== 'paid') {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: `Handover can only be confirmed while the order is paid and awaiting collection (status: ${order.status})`,
          code: 'ORDER_NOT_AWAITING_COLLECTION',
          status: order.status,
        };
      }
      if (!order.pickup_handover_code) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: 'The buyer has not opened their pickup code yet — ask them to show it from their order',
          code: 'CODE_NOT_ISSUED',
        };
      }
      if (order.pickup_handover_code !== body.code.toUpperCase()) {
        await client.query('ROLLBACK');
        reply.code(422);
        return {
          ok: false,
          error: 'That code does not match the buyer\u2019s pickup code',
          code: 'CODE_MISMATCH',
        };
      }

      // Durable proof-of-handoff event. Reuses the existing 'delivered'
      // event type (migration 019 CHECK) under a distinct provider, with the
      // per-order idempotent identity the fulfilment family already uses.
      if (await parcelEventsTableAvailable(client)) {
        await client.query(
          `INSERT INTO order_parcel_events (
             order_id, provider, event_type, provider_event_id,
             occurred_at, payload
           )
           VALUES ($1, 'pickup_handover', 'delivered', $2, NOW(), $3::jsonb)
           ON CONFLICT (provider, provider_event_id)
           WHERE provider_event_id IS NOT NULL
           DO NOTHING`,
          [
            orderId,
            `pickup_handover:${orderId}`,
            JSON.stringify({
              method: 'in_person_code',
              confirmedBy: userId,
            }),
          ],
        );
      }

      // The status advance is the trust event: the 076 trigger stamps
      // shipped_at + delivered_at, the escrow sweep pays 'delivered' orders.
      const updated = await client.query<{
        pickup_handover_confirmed_at: string;
      }>(
        `UPDATE orders
            SET status = 'delivered',
                pickup_handover_confirmed_at = COALESCE(pickup_handover_confirmed_at, NOW())
          WHERE id = $1
      RETURNING pickup_handover_confirmed_at::text`,
        [orderId],
      );

      await client.query('COMMIT');

      // Post-commit, best-effort — the canonical delivered family. The
      // per-order idempotency key dedupes against the carrier path, so an
      // order can never notify or email twice across both fulfilment routes.
      try {
        const { queueUserNotification } = await import('../lib/workerRuntime.js');
        await queueUserNotification({
          userId: order.buyer_id,
          title: 'Order handed over',
          body: 'The item was handed over in person — the order is complete.',
          eventType: 'order_delivered',
          payload: {
            event: 'order_delivered',
            orderId,
            provider: 'pickup_handover',
            eventType: 'delivered',
          },
          route: { screen: 'OrderDetail', params: { orderId } },
          idempotencyKey: `order_delivered_buyer_${orderId}`,
          metadata: { source: 'pickup_handover' },
        });
      } catch (error) {
        request.log.error({ err: error, orderId }, 'Failed to queue pickup-handover notification');
      }
      void queueOrderDeliveredEmail(db, { orderId, source: 'pickup_handover' });

      return {
        ok: true,
        orderId,
        status: 'delivered',
        confirmedAt: updated.rows[0]?.pickup_handover_confirmed_at ?? null,
      };
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Client may already be released.
      }
      request.log.error({ err: error, orderId }, 'Pickup handover confirmation failed');
      reply.code(500);
      return { ok: false, error: 'Unable to confirm the handover' };
    } finally {
      client.release();
    }
  });
}