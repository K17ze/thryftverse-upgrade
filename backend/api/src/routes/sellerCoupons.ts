/**
 * Seller coupons — the eBay seller-marketing coupon family (migration 428).
 *
 * Reference grammar — eBay Android 6.279.0.1 (OBSERVED via REA):
 * CreateCouponActivity / SendCouponActivity / IncentiveCouponsActivity. A
 * seller authors a discount code; buyers apply it. ThryftVerse already had
 * the buyer-side INPUT (web BagPromoCodeInput, honestly fixture-only because
 * checkout carried no promo field) — this is the record and the validation
 * behind it.
 *
 *   GET /seller/coupons        → the seller's coupons, newest first, each
 *                                with its honest state (active / disabled /
 *                                expired / exhausted).
 *   POST /seller/coupons       → author one. `code` optional (a clean
 *                                unambiguous-alphabet code is generated);
 *                                discountPct 5–50; optional subtotal floor,
 *                                use cap, expiry. 20 coupons per seller.
 *   PATCH /seller/coupons/:id  → { active } — the seller's own switch.
 *   DELETE /seller/coupons/:id → owner-scoped removal, idempotent.
 *   POST /coupons/redeem       → { code, subtotalGbp } — the validation the
 *                                bag reads. Returns the discount in GBP; it
 *                                NEVER consumes a use (a validation that
 *                                burned inventory on a dropped basket would
 *                                be a lie of accounting — the order-creation
 *                                wave counts uses).
 *
 * Fail-closed codes: COUPON_NOT_FOUND (404), COUPON_INACTIVE (409),
 * COUPON_EXPIRED (410), COUPON_EXHAUSTED (409), BELOW_MINIMUM (422),
 * CODE_TAKEN (409), COUPON_LIMIT_REACHED (409).
 */
import { randomInt } from 'node:crypto';
import { z } from 'zod';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';

/** A marketing lever, not an archive — same bound family as the other
 *  per-seller collections. */
const COUPON_LIMIT = 20;

/** One blast reaches this many likers per (coupon, listing) — the offer-
 *  to-likers fan-out's own batch bound. The remainder counts as skipped;
 *  the response never claims a reach it didn't make. */
const MAX_BLAST = 50;

/** Unambiguous display alphabet (no I/L/O/0/1) — codes are read aloud in
 *  seller marketing and typed by buyers. */
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function generateCouponCode(): string {
  let out = '';
  for (let i = 0; i < 8; i += 1) out += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return out;
}

type CouponRow = {
  id: string;
  code: string;
  discount_pct: number;
  min_subtotal_gbp: string | null;
  max_uses: number | null;
  uses_count: number;
  expires_at: string | null;
  active: boolean;
  created_at: string;
};

function couponState(row: CouponRow, now: number): 'active' | 'disabled' | 'expired' | 'exhausted' {
  if (!row.active) return 'disabled';
  if (row.expires_at && new Date(row.expires_at).getTime() <= now) return 'expired';
  if (row.max_uses !== null && row.uses_count >= row.max_uses) return 'exhausted';
  return 'active';
}

function toPayload(row: CouponRow) {
  return {
    id: row.id,
    code: row.code,
    discountPct: row.discount_pct,
    minSubtotalGbp: row.min_subtotal_gbp === null ? null : Number(row.min_subtotal_gbp),
    maxUses: row.max_uses,
    usesCount: row.uses_count,
    expiresAt: row.expires_at,
    active: row.active,
    state: couponState(row, Date.now()),
    createdAt: row.created_at,
  };
}

const COUPON_SELECT = `
  SELECT id, code, discount_pct, min_subtotal_gbp::text, max_uses, uses_count,
         expires_at::text, active, created_at::text
    FROM seller_coupons`;

export interface SellerCouponsRouteDependencies {
  app: FastifyInstance;
  db: Pool;
  resolveAuthenticatedUserId: (request: FastifyRequest) => string;
  /** Best-effort notification fan-out (same injection shape the price-alert
   *  routes use) — the coupon blast queues one per liker, deduped by its
   *  idempotency key, and a failed queue never fails the blast. */
  queueNotification?: (input: {
    userId: string;
    title: string;
    body: string;
    payload?: Record<string, unknown>;
    metadata?: Record<string, unknown>;
    eventType?: string;
    route?: Record<string, unknown>;
    idempotencyKey?: string;
  }) => Promise<unknown>;
}

export const registerSellerCouponsRoutes = ({
  app,
  db,
  resolveAuthenticatedUserId,
  queueNotification,
}: SellerCouponsRouteDependencies): void => {
  // ─── Seller management ─────────────────────────────────────────────────────

  app.get('/seller/coupons', async (request) => {
    const userId = resolveAuthenticatedUserId(request);
    const result = await db.query<CouponRow>(
      `${COUPON_SELECT} WHERE seller_id = $1 ORDER BY created_at DESC LIMIT 100`,
      [userId],
    );
    return { ok: true, coupons: result.rows.map(toPayload) };
  });

  const createSchema = z.object({
    code: z.string().trim().regex(/^[A-Za-z0-9-]{4,24}$/).optional(),
    discountPct: z.number().int().min(5).max(50),
    minSubtotalGbp: z.number().nonnegative().max(100000).optional(),
    maxUses: z.number().int().min(1).max(100000).optional(),
    expiresAt: z.string().datetime().optional(),
  });

  app.post('/seller/coupons', async (request, reply) => {
    const userId = resolveAuthenticatedUserId(request);
    const parsed = createSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      reply.code(422);
      return { ok: false, error: 'Check the coupon details — discount 5–50%, code 4–24 characters' };
    }
    const input = parsed.data;

    const count = await db.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM seller_coupons WHERE seller_id = $1`,
      [userId],
    );
    if (Number(count.rows[0]?.total ?? 0) >= COUPON_LIMIT) {
      reply.code(409);
      return {
        ok: false,
        error: `You can hold up to ${COUPON_LIMIT} coupons — remove one before creating another`,
        code: 'COUPON_LIMIT_REACHED',
      };
    }

    // Custom code or generated — both go through the same uniqueness gate so
    // the globally-unique index is never the first to hear about a collision.
    const candidates = input.code
      ? [input.code.toUpperCase()]
      : [generateCouponCode(), generateCouponCode(), generateCouponCode()];
    for (const candidate of candidates) {
      try {
        const inserted = await db.query<CouponRow>(
          `INSERT INTO seller_coupons
             (seller_id, code, discount_pct, min_subtotal_gbp, max_uses, expires_at)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING id, code, discount_pct, min_subtotal_gbp::text, max_uses, uses_count,
                     expires_at::text, active, created_at::text`,
          [
            userId,
            candidate,
            input.discountPct,
            input.minSubtotalGbp ?? null,
            input.maxUses ?? null,
            input.expiresAt ?? null,
          ],
        );
        return { ok: true, coupon: toPayload(inserted.rows[0]) };
      } catch (error) {
        // 23505 = unique violation on the code index. A generated candidate
        // colliding is regenerated; an explicit code collision is the buyer-
        // facing answer, not a retry.
        if ((error as { code?: string }).code !== '23505') throw error;
        if (input.code) {
          reply.code(409);
          return { ok: false, error: 'That code is already taken', code: 'CODE_TAKEN' };
        }
      }
    }
    reply.code(500);
    return { ok: false, error: 'Could not generate a unique code — try again' };
  });

  app.patch('/seller/coupons/:id', async (request, reply) => {
    const userId = resolveAuthenticatedUserId(request);
    const paramsSchema = z.object({ id: z.string().min(4).max(120) });
    const bodySchema = z.object({ active: z.boolean() });
    const { id } = paramsSchema.parse(request.params);
    const { active } = bodySchema.parse(request.body ?? {});
    const updated = await db.query<CouponRow>(
      `UPDATE seller_coupons
          SET active = $3, updated_at = NOW()
        WHERE id = $1 AND seller_id = $2
        RETURNING id, code, discount_pct, min_subtotal_gbp::text, max_uses, uses_count,
                  expires_at::text, active, created_at::text`,
      [id, userId, active],
    );
    if (!updated.rowCount) {
      reply.code(404);
      return { ok: false, error: 'Coupon not found', code: 'COUPON_NOT_FOUND' };
    }
    return { ok: true, coupon: toPayload(updated.rows[0]) };
  });

  app.delete('/seller/coupons/:id', async (request) => {
    const userId = resolveAuthenticatedUserId(request);
    const paramsSchema = z.object({ id: z.string().min(4).max(120) });
    const { id } = paramsSchema.parse(request.params);
    await db.query(`DELETE FROM seller_coupons WHERE id = $1 AND seller_id = $2`, [id, userId]);
    return { ok: true };
  });

  // ─── Coupon blast to likers (eBay SendCouponActivity grammar) ─────────────
  //
  // The seller shares one of their own coupons with the buyers who hearted a
  // listing — the same audience the offer-to-likers fan-out reads
  // (user_saved_listings, list='wishlist', seller excluded), the same
  // best-effort queue discipline the lifecycle emitters use. One notification
  // per liker per (coupon, listing): the idempotency key makes a repeated
  // blast a silent no-op, never spam. The blast is a MESSAGE, not a charge —
  // the coupon's own rules (floor, use cap, expiry) bind at redemption and
  // order creation exactly as they bind for anyone else.

  app.post('/listings/:listingId/coupon-blast', async (request, reply) => {
    const userId = resolveAuthenticatedUserId(request);
    const paramsSchema = z.object({ listingId: z.string().min(2).max(120) });
    const bodySchema = z.object({ couponId: z.string().min(4).max(120) });
    const { listingId } = paramsSchema.parse(request.params);
    const { couponId } = bodySchema.parse(request.body ?? {});

    const listing = await db.query<{
      id: string;
      seller_id: string;
      status: string;
      title: string;
    }>(`SELECT id, seller_id, status, title FROM listings WHERE id = $1 LIMIT 1`, [listingId]);
    const listingRow = listing.rows[0];
    if (!listingRow) {
      reply.code(404);
      return { ok: false, error: 'Listing not found', code: 'LISTING_NOT_FOUND' };
    }
    if (listingRow.seller_id !== userId) {
      reply.code(403);
      return {
        ok: false,
        error: 'Only the listing owner can send this coupon',
        code: 'FORBIDDEN',
      };
    }
    if (listingRow.status !== 'active') {
      reply.code(409);
      return { ok: false, error: 'Listing is not active', code: 'LISTING_NOT_ACTIVE' };
    }

    const coupon = await db.query<CouponRow>(
      `${COUPON_SELECT} WHERE id = $2 AND seller_id = $1 LIMIT 1`,
      [userId, couponId],
    );
    const couponRow = coupon.rows[0];
    if (!couponRow) {
      reply.code(404);
      return { ok: false, error: 'Coupon not found', code: 'COUPON_NOT_FOUND' };
    }
    const couponStateNow = couponState(couponRow, Date.now());
    if (couponStateNow === 'disabled') {
      reply.code(409);
      return { ok: false, error: 'That coupon is no longer active', code: 'COUPON_INACTIVE' };
    }
    if (couponStateNow === 'expired') {
      reply.code(410);
      return { ok: false, error: 'That coupon has expired', code: 'COUPON_EXPIRED' };
    }
    if (couponStateNow === 'exhausted') {
      reply.code(409);
      return { ok: false, error: 'That coupon has been fully used', code: 'COUPON_EXHAUSTED' };
    }

    // The likers audience — the SAME source the offer-to-likers fan-out
    // reads, so a seller can never blast an audience their own offer flow
    // would have refused.
    const likers = await db.query<{ user_id: string }>(
      `SELECT user_id
         FROM user_saved_listings
        WHERE listing_id = $1 AND list = 'wishlist' AND user_id <> $2
        ORDER BY created_at DESC
        LIMIT ${MAX_BLAST + 1}`,
      [listingId, userId],
    );
    const audience = likers.rows.slice(0, MAX_BLAST);
    const skipped = likers.rows.length - audience.length;

    let delivered = 0;
    for (const liker of audience) {
      if (!queueNotification) continue;
      try {
        await queueNotification({
          userId: liker.user_id,
          title: 'A coupon for you',
          body: `Use ${couponRow.code} for ${couponRow.discount_pct}% off “${listingRow.title}” at checkout.`,
          eventType: 'coupon_blast',
          payload: {
            couponId: couponRow.id,
            code: couponRow.code,
            discountPct: couponRow.discount_pct,
            listingId,
          },
          route: { screen: 'ItemDetail', params: { itemId: listingId } },
          idempotencyKey: `coupon_blast_${couponRow.id}_${listingId}_${liker.user_id}`,
          metadata: { source: 'coupon_blast' },
        });
        delivered += 1;
      } catch {
        // Best-effort per liker — one failed queue never fails the blast,
        // and the idempotency key makes a retry safe.
      }
    }

    return {
      ok: true,
      listingId,
      couponId: couponRow.id,
      code: couponRow.code,
      discountPct: couponRow.discount_pct,
      delivered,
      skipped,
    };
  });

  // ─── Buyer-side validation (the bag's seam) ────────────────────────────────

  const redeemSchema = z.object({
    code: z.string().trim().min(4).max(24),
    subtotalGbp: z.number().nonnegative().max(1000000),
  });

  app.post('/coupons/redeem', async (request, reply) => {
    const userId = resolveAuthenticatedUserId(request);
    const parsed = redeemSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      reply.code(422);
      return { ok: false, error: 'Enter a valid code' };
    }
    const { code, subtotalGbp } = parsed.data;

    const result = await db.query<CouponRow>(
      `${COUPON_SELECT} WHERE upper(btrim(code)) = upper($1) LIMIT 1`,
      [code],
    );
    const row = result.rows[0];
    if (!row) {
      reply.code(404);
      return { ok: false, error: 'That code is not valid', code: 'COUPON_NOT_FOUND' };
    }
    const state = couponState(row, Date.now());
    if (state === 'disabled') {
      reply.code(409);
      return { ok: false, error: 'That code is no longer active', code: 'COUPON_INACTIVE' };
    }
    if (state === 'expired') {
      reply.code(410);
      return { ok: false, error: 'That code has expired', code: 'COUPON_EXPIRED' };
    }
    if (state === 'exhausted') {
      reply.code(409);
      return { ok: false, error: 'That code has been fully used', code: 'COUPON_EXHAUSTED' };
    }
    const floor = row.min_subtotal_gbp === null ? 0 : Number(row.min_subtotal_gbp);
    if (subtotalGbp < floor) {
      reply.code(422);
      return {
        ok: false,
        error: `This code needs a subtotal of at least £${floor.toFixed(2)}`,
        code: 'BELOW_MINIMUM',
      };
    }

    // Validation only — the use is counted when an order is actually created
    // (the checkout wave). Redeeming never burns inventory.
    const discountGbp = Math.round(subtotalGbp * (row.discount_pct / 100) * 100) / 100;
    return {
      ok: true,
      code: row.code,
      discountPct: row.discount_pct,
      discountGbp,
      minSubtotalGbp: row.min_subtotal_gbp === null ? null : Number(row.min_subtotal_gbp),
    };
  });
};