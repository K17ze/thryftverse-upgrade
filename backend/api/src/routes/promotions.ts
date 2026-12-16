import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import type { Redis } from 'ioredis';
import { z } from 'zod';
import {
  chargePromotionForToday,
  enrolShopBoostListings,
  getSellerPayableBalanceMinor,
  settlePromotionLifecycle,
  type PromotionChargeOutcome,
} from '../lib/promotionServing.js';
import { checkFraudNonBlocking } from '../lib/fraudDetection.js';

type PromotionRouteDependencies = {
  app: FastifyInstance;
  db: Pool;
  /** When absent, click events skip the fraud velocity check. */
  redis?: Redis | null;
  fraudShadowService?: {
    scoreShadow(input: unknown): Promise<unknown>;
    logScoreComparison(
      eventId: string,
      eventType: string,
      userId: string | null,
      ruleEngineResult: unknown,
      shadowResult: unknown,
      input: unknown,
    ): Promise<void>;
  } | null;
};

// ──────────────────────────────────────────────────────────────────────────
// Seller promotions — flat-fee promoted listings (migration 301).
//
// A seller pays a fixed GBP/day fee; the listing then occupies labelled
// "Sponsored" slots blended into discovery/search at a fixed rate by
// `blendPromotedIntoResults` — organic ranking is never altered. The daily
// fee is debited from the seller's `seller_payable` ledger account (the
// Wallet balance) once per active UTC day via `chargePromotionForToday`;
// every debit lands in `promotion_charges` + paired `ledger_entries` rows so
// spend reporting is auditable. A promotion that cannot pay stops serving
// ('exhausted') — it never delivers unbilled impressions.
// ──────────────────────────────────────────────────────────────────────────

/** £1–£500/day in pence — matches the CHECK constraint in migration 301. */
const MIN_DAILY_BUDGET_MINOR = 100;
const MAX_DAILY_BUDGET_MINOR = 50_000;
const ALLOWED_DURATIONS_DAYS = [7, 14, 30] as const;

// ── Promotion → sales attribution ─────────────────────────────────────
//
// Click-through attribution over the promotion_impressions facts the
// serving and tap-through paths already write (migration 301): an order
// counts toward a promotion when its buyer clicked that promotion's
// sponsored unit at or before the order was placed, and the order was
// placed within the window below. This follows the attribution_touchpoints
// / attribution_decisions model (migration 202) — a recorded fact plus a
// stated model — not an estimate.
//
// WINDOW RULE (documented, load-bearing): 7 days from the click to order
// placement. The click is the causal candidate; order placement
// (orders.created_at) is the conversion moment — payment delay must not
// break attribution. Settled means the repo's sale convention: status IN
// ('paid', 'shipped', 'delivered', 'completed') — money committed;
// 'created' (unpaid) and 'cancelled' never attribute.
//
// Honest limits, stated rather than papered over:
//   * Anonymous clicks carry no viewer identity (promotion_impressions
//     .viewer_id is NULL by design) — NULL never matches, so they stay
//     out of the numerator instead of being guessed in.
//   * Gross of refunds and fees: this is campaign-attributed sales, not
//     attributed profit — the seller's netted revenue lives on the seller
//     analytics surface. The basis label says so.
//   * A windowed correlation is not causality: the buyer may have been
//     headed to the listing anyway. The label never claims more.
//   * Two promotions of the same listing can both claim the same order
//     (historical rows); each report states its own clicks, which is the
//     truth each one measured.

export const PROMOTION_ATTRIBUTION_WINDOW_DAYS = 7;

const PROMOTION_ATTRIBUTION_MODEL = 'promotion-click-through-v1';

const PROMOTION_ATTRIBUTION_BASIS =
  'Orders placed within 7 days of a sponsored click by the same buyer. ' +
  'Settled orders only. Gross of refunds and fees. ' +
  'Windowed correlation, not a causal claim.';

export interface PromotionAttributionInput {
  /** Attributed settled orders for the promoted listing. */
  attributedOrders: number;
  /** Their summed subtotal, GBP minor units. */
  attributedSalesMinor: number;
  /** Real posted spend (promotion_charges, status 'charged'). */
  totalSpendMinor: number;
}

export interface PromotionAttribution {
  windowDays: number;
  model: string;
  /** The methodology, stated — never a causality claim beyond the window. */
  basis: string;
  attributedOrders: number;
  /** Null when no attributable order row exists — never an estimate. */
  attributedSalesGbpMinor: number | null;
  /** Attributed sales ÷ posted spend. Null without attributable orders
   *  or without spend to divide by. */
  roas: number | null;
}

export function projectPromotionAttribution(
  input: PromotionAttributionInput,
): PromotionAttribution {
  // Fail-closed: the figure exists only when an attributable order row
  // exists. Zero attributed orders render as null, never as £0 sales.
  const hasAttributedOrders = input.attributedOrders > 0;
  return {
    windowDays: PROMOTION_ATTRIBUTION_WINDOW_DAYS,
    model: PROMOTION_ATTRIBUTION_MODEL,
    basis: PROMOTION_ATTRIBUTION_BASIS,
    attributedOrders: input.attributedOrders,
    attributedSalesGbpMinor: hasAttributedOrders ? input.attributedSalesMinor : null,
    roas:
      hasAttributedOrders && input.totalSpendMinor > 0
        ? Math.round((input.attributedSalesMinor / input.totalSpendMinor) * 100) / 100
        : null,
  };
}

const createPromotionSchema = z.object({
  listingId: z.string().min(1).max(80),
  /** Flat daily fee in GBP minor units (pence). £1.00–£500.00/day. */
  dailyBudgetMinor: z
    .number()
    .int()
    .min(MIN_DAILY_BUDGET_MINOR)
    .max(MAX_DAILY_BUDGET_MINOR),
  durationDays: z
    .number()
    .int()
    .refine((d): d is (typeof ALLOWED_DURATIONS_DAYS)[number] =>
      (ALLOWED_DURATIONS_DAYS as readonly number[]).includes(d),
    ),
  /** Optional client replay key — a retried POST returns the original row. */
  idempotencyKey: z.string().min(8).max(120).optional(),
});

interface PromotionRow {
  id: string;
  listing_id: string;
  seller_id: string;
  daily_budget_minor: number;
  daily_spend_minor: number;
  spend_day: string | null;
  status: 'active' | 'paused' | 'exhausted' | 'ended';
  /** Machine-readable reason for a system-initiated pause (migration 302);
   *  NULL for seller-initiated pauses and never-paused promotions. */
  paused_reason: string | null;
  starts_at: string;
  /** NULL for boost-shop enrolments — open-ended while the boost is on
   *  (migration 350; CHECK makes NULL lawful only with shop_boost_id). */
  ends_at: string | null;
  created_at: string;
  idempotency_key: string | null;
  /** Set when this row was created by a Boost shop enrolment. */
  shop_boost_id: string | null;
}

function toPromotionPayload(row: PromotionRow) {
  return {
    id: row.id,
    listingId: row.listing_id,
    status: row.status,
    dailyBudgetMinor: row.daily_budget_minor,
    dailyBudgetGbp: row.daily_budget_minor / 100,
    spendDay: row.spend_day,
    chargedTodayMinor: row.daily_spend_minor,
    pausedReason: row.paused_reason ?? null,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    createdAt: row.created_at,
    shopBoostId: row.shop_boost_id ?? null,
  };
}

function insufficientBalancePayload(availableMinor: number, requiredMinor: number) {
  return {
    ok: false as const,
    code: 'INSUFFICIENT_BALANCE',
    error:
      'Your available balance cannot cover the daily promotion fee. ' +
      'The promotion was not activated.',
    availableMinor,
    requiredMinor,
  };
}

/**
 * Register promotion routes:
 *   POST /seller/promotions              — create + activate (auth)
 *   GET  /seller/promotions              — list with spend (auth)
 *   POST /seller/promotions/:id/pause    — stop serving, stop billing (auth)
 *   POST /seller/promotions/:id/resume   — resume + charge today (auth)
 *   POST /seller/promotions/:id/end      — permanently retire (auth)
 *   GET  /seller/promotions/:id/stats    — impressions/clicks/spend (auth)
 */
export const registerPromotionRoutes = ({ app, db, redis, fraudShadowService }: PromotionRouteDependencies): void => {
  app.post('/seller/promotions', async (request, reply) => {
    if (!request.authUser) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }
    const sellerId = request.authUser.userId;

    let body: z.infer<typeof createPromotionSchema>;
    try {
      body = createPromotionSchema.parse(request.body ?? {});
    } catch (err) {
      reply.code(400);
      const first =
        err instanceof z.ZodError ? err.issues[0]?.message : undefined;
      return {
        ok: false,
        error:
          first ??
          `Expected { listingId, dailyBudgetMinor ${MIN_DAILY_BUDGET_MINOR}-${MAX_DAILY_BUDGET_MINOR}, durationDays ${ALLOWED_DURATIONS_DAYS.join('|')} }`,
      };
    }

    // Idempotent replay — the (seller_id, idempotency_key) partial unique
    // index makes the check durable; a retry returns the original row.
    if (body.idempotencyKey) {
      const existing = await db.query<PromotionRow>(
        `SELECT * FROM listing_promotions
         WHERE seller_id = $1 AND idempotency_key = $2
         LIMIT 1`,
        [sellerId, body.idempotencyKey]
      );
      if (existing.rows[0]) {
        return { ok: true, promotion: toPromotionPayload(existing.rows[0]), replayed: true };
      }
    }

    // Listing must exist, belong to the seller, and be live.
    const listingResult = await db.query<{
      id: string;
      seller_id: string;
      status: string;
    }>(`SELECT id, seller_id, status FROM listings WHERE id = $1`, [
      body.listingId,
    ]);
    const listing = listingResult.rows[0];
    if (!listing) {
      reply.code(404);
      return { ok: false, error: 'Listing not found' };
    }
    if (listing.seller_id !== sellerId) {
      reply.code(403);
      return { ok: false, error: 'You can only promote your own listings' };
    }
    if (listing.status !== 'active') {
      reply.code(409);
      return {
        ok: false,
        code: 'LISTING_NOT_PROMOTABLE',
        error: `Only active listings can be promoted (current status: ${listing.status})`,
      };
    }

    // Fail-closed budget check before the row exists — a promotion that
    // cannot pay its first day must not be created.
    const availableMinor = await getSellerPayableBalanceMinor(db, sellerId);
    if (availableMinor < body.dailyBudgetMinor) {
      reply.code(402);
      return insufficientBalancePayload(availableMinor, body.dailyBudgetMinor);
    }

    const promotionId = `prm_${randomUUID()}`;
    const startsAt = new Date();
    const endsAt = new Date(startsAt.getTime() + body.durationDays * 86_400_000);

    let inserted: PromotionRow;
    try {
      const insertResult = await db.query<PromotionRow>(
        `INSERT INTO listing_promotions
           (id, listing_id, seller_id, daily_budget_minor, status,
            starts_at, ends_at, idempotency_key)
         VALUES ($1, $2, $3, $4, 'active', $5, $6, $7)
         RETURNING *`,
        [
          promotionId,
          body.listingId,
          sellerId,
          body.dailyBudgetMinor,
          startsAt.toISOString(),
          endsAt.toISOString(),
          body.idempotencyKey ?? null,
        ]
      );
      inserted = insertResult.rows[0];
    } catch (err) {
      const pgErr = err as { code?: string; constraint?: string };
      if (
        pgErr.code === '23505' &&
        pgErr.constraint === 'listing_promotions_active_listing_idx'
      ) {
        reply.code(409);
        return {
          ok: false,
          code: 'PROMOTION_ALREADY_ACTIVE',
          error: 'This listing already has an active promotion',
        };
      }
      if (
        pgErr.code === '23505' &&
        pgErr.constraint === 'listing_promotions_idempotency_idx' &&
        body.idempotencyKey
      ) {
        // Lost the insert race to a concurrent retry — return that row.
        const replay = await db.query<PromotionRow>(
          `SELECT * FROM listing_promotions
           WHERE seller_id = $1 AND idempotency_key = $2
           LIMIT 1`,
          [sellerId, body.idempotencyKey]
        );
        if (replay.rows[0]) {
          return { ok: true, promotion: toPromotionPayload(replay.rows[0]), replayed: true };
        }
      }
      throw err;
    }

    // Charge the first day immediately — the promotion only becomes
    // serveable once today's fee posts.
    const chargeOutcome: PromotionChargeOutcome = await chargePromotionForToday(
      db,
      promotionId
    );
    if (chargeOutcome === 'insufficient_balance') {
      // Balance was consumed between the check and the charge. The row now
      // exists as 'exhausted' — report that honestly.
      reply.code(402);
      return {
        ...insufficientBalancePayload(availableMinor, body.dailyBudgetMinor),
        promotion: { ...toPromotionPayload(inserted), status: 'exhausted' as const },
      };
    }
    if (chargeOutcome === 'unservable') {
      // The listing/seller became unservable between the create-time check
      // and the charge (sold, held, or lost distribution). The charge path
      // auto-paused the promotion with a paused_reason; nothing was billed.
      const pausedRow = (
        await db.query<PromotionRow>(
          `SELECT * FROM listing_promotions WHERE id = $1`,
          [promotionId]
        )
      ).rows[0];
      reply.code(409);
      return {
        ok: false as const,
        code: 'LISTING_UNSERVABLE',
        error: 'This listing can no longer be promoted right now',
        promotion: pausedRow ? toPromotionPayload(pausedRow) : undefined,
      };
    }

    const fresh = await db.query<PromotionRow>(
      `SELECT * FROM listing_promotions WHERE id = $1`,
      [promotionId]
    );
    reply.code(201);
    return {
      ok: true,
      promotion: toPromotionPayload(fresh.rows[0] ?? inserted),
      charge: { outcome: chargeOutcome, amountMinor: body.dailyBudgetMinor },
    };
  });

  app.get('/seller/promotions', async (request, reply) => {
    if (!request.authUser) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }
    const sellerId = request.authUser.userId;

    const result = await db.query<
      PromotionRow & {
        listing_title: string | null;
        listing_image_url: string | null;
        total_spend_minor: string;
      }
    >(
      `SELECT p.*, l.title AS listing_title, l.image_url AS listing_image_url,
              (SELECT COALESCE(SUM(c.amount_minor), 0)
                 FROM promotion_charges c
                WHERE c.promotion_id = p.id AND c.status = 'charged'
              )::text AS total_spend_minor
       FROM listing_promotions p
       LEFT JOIN listings l ON l.id = p.listing_id
       WHERE p.seller_id = $1
       ORDER BY p.created_at DESC
       LIMIT 100`,
      [sellerId]
    );

    return {
      ok: true,
      promotions: result.rows.map((row) => ({
        ...toPromotionPayload(row),
        listingTitle: row.listing_title,
        listingImageUrl: row.listing_image_url,
        totalSpendMinor: Number(row.total_spend_minor),
        totalSpendGbp: Number(row.total_spend_minor) / 100,
      })),
    };
  });

  // ── Lifecycle actions ──────────────────────────────────────────────────
  // Each loads the promotion, verifies ownership, applies the allowed
  // transition, and returns the fresh row — never a fabricated status.

  const loadOwnedPromotion = async (
    sellerId: string,
    promotionId: string
  ): Promise<PromotionRow | null> => {
    const result = await db.query<PromotionRow>(
      `SELECT * FROM listing_promotions WHERE id = $1`,
      [promotionId]
    );
    const row = result.rows[0];
    if (!row || row.seller_id !== sellerId) return null;
    return row;
  };

  app.post('/seller/promotions/:id/pause', async (request, reply) => {
    if (!request.authUser) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }
    const { id } = request.params as { id: string };
    const promotion = await loadOwnedPromotion(request.authUser.userId, id);
    if (!promotion) {
      reply.code(404);
      return { ok: false, error: 'Promotion not found' };
    }
    if (promotion.status !== 'active') {
      reply.code(409);
      return {
        ok: false,
        code: 'INVALID_TRANSITION',
        error: `Cannot pause a promotion in status '${promotion.status}'`,
      };
    }
    const updated = await db.query<PromotionRow>(
      `UPDATE listing_promotions
       SET status = 'paused', paused_reason = NULL, updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      [id]
    );
    return { ok: true, promotion: toPromotionPayload(updated.rows[0]) };
  });

  app.post('/seller/promotions/:id/resume', async (request, reply) => {
    if (!request.authUser) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }
    const sellerId = request.authUser.userId;
    const { id } = request.params as { id: string };
    const promotion = await loadOwnedPromotion(sellerId, id);
    if (!promotion) {
      reply.code(404);
      return { ok: false, error: 'Promotion not found' };
    }
    // 'exhausted' is resumable too — one insufficient-balance day must not
    // permanently kill a promotion. The balance check below is the fresh
    // gate: without funds the resume still fails with 402.
    if (promotion.status !== 'paused' && promotion.status !== 'exhausted') {
      reply.code(409);
      return {
        ok: false,
        code: 'INVALID_TRANSITION',
        error: `Cannot resume a promotion in status '${promotion.status}'`,
      };
    }
    if (
      promotion.ends_at != null &&
      new Date(promotion.ends_at).getTime() <= Date.now()
    ) {
      // Past its window — resume is meaningless; mark it ended honestly.
      await db.query(
        `UPDATE listing_promotions SET status = 'ended', updated_at = NOW() WHERE id = $1`,
        [id]
      );
      reply.code(409);
      return {
        ok: false,
        code: 'INVALID_TRANSITION',
        error: 'This promotion has already ended',
      };
    }

    const availableMinor = await getSellerPayableBalanceMinor(db, sellerId);
    if (availableMinor < promotion.daily_budget_minor) {
      reply.code(402);
      return insufficientBalancePayload(availableMinor, promotion.daily_budget_minor);
    }

    // The flip to 'active' can hit the one-active-promotion-per-listing
    // index — e.g. a paused standalone row on a listing a Boost shop
    // enrolment has since claimed. Same contract as create: 409, not a 500.
    let updated: PromotionRow;
    try {
      const updateResult = await db.query<PromotionRow>(
        `UPDATE listing_promotions
         SET status = 'active', paused_reason = NULL, updated_at = NOW()
         WHERE id = $1 RETURNING *`,
        [id]
      );
      updated = updateResult.rows[0];
    } catch (err) {
      const pgErr = err as { code?: string; constraint?: string };
      if (
        pgErr.code === '23505' &&
        pgErr.constraint === 'listing_promotions_active_listing_idx'
      ) {
        reply.code(409);
        return {
          ok: false,
          code: 'PROMOTION_ALREADY_ACTIVE',
          error: 'This listing already has an active promotion',
        };
      }
      throw err;
    }
    // Resuming bills today's flat fee (no-op if already charged today).
    // The charge path also re-checks serveability — if the listing/seller
    // can no longer serve it auto-pauses with a paused_reason, which the
    // caller must see rather than a fabricated 'active'.
    const chargeOutcome = await chargePromotionForToday(db, id);
    if (chargeOutcome === 'unservable') {
      const pausedRow = (
        await db.query<PromotionRow>(
          `SELECT * FROM listing_promotions WHERE id = $1`,
          [id]
        )
      ).rows[0];
      reply.code(409);
      return {
        ok: false as const,
        code: 'LISTING_UNSERVABLE',
        error: 'This listing can no longer be promoted right now',
        promotion: pausedRow ? toPromotionPayload(pausedRow) : undefined,
      };
    }
    const fresh =
      chargeOutcome === 'insufficient_balance'
        ? (
            await db.query<PromotionRow>(
              `SELECT * FROM listing_promotions WHERE id = $1`,
              [id]
            )
          ).rows[0]
        : updated;

    return {
      ok: true,
      promotion: toPromotionPayload(fresh),
      charge: {
        outcome: chargeOutcome,
        amountMinor: promotion.daily_budget_minor,
      },
    };
  });

  app.post('/seller/promotions/:id/end', async (request, reply) => {
    if (!request.authUser) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }
    const { id } = request.params as { id: string };
    const promotion = await loadOwnedPromotion(request.authUser.userId, id);
    if (!promotion) {
      reply.code(404);
      return { ok: false, error: 'Promotion not found' };
    }
    if (promotion.status === 'ended') {
      reply.code(409);
      return {
        ok: false,
        code: 'INVALID_TRANSITION',
        error: 'This promotion has already ended',
      };
    }
    const updated = await db.query<PromotionRow>(
      `UPDATE listing_promotions SET status = 'ended', updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      [id]
    );
    return { ok: true, promotion: toPromotionPayload(updated.rows[0]) };
  });

  app.get('/seller/promotions/:id/stats', async (request, reply) => {
    if (!request.authUser) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }
    const { id } = request.params as { id: string };
    const promotion = await loadOwnedPromotion(request.authUser.userId, id);
    if (!promotion) {
      reply.code(404);
      return { ok: false, error: 'Promotion not found' };
    }

    const [eventsResult, chargesResult, attributionResult] = await Promise.all([
      db.query<{ impressions: string; clicks: string }>(
        `SELECT
           COUNT(*) FILTER (WHERE event_type = 'impression')::text AS impressions,
           COUNT(*) FILTER (WHERE event_type = 'click')::text AS clicks
         FROM promotion_impressions
         WHERE promotion_id = $1`,
        [id]
      ),
      db.query<{
        total_spend_minor: string;
        charged_days: string;
        last_charge_day: string | null;
      }>(
        `SELECT COALESCE(SUM(amount_minor), 0)::text AS total_spend_minor,
                COUNT(*)::text AS charged_days,
                MAX(charge_day)::text AS last_charge_day
         FROM promotion_charges
         WHERE promotion_id = $1 AND status = 'charged'`,
        [id]
      ),
      // Click-through attribution over settled orders for the promoted
      // listing (window rule + honest limits documented above the
      // projection). The EXISTS is boolean — one order counts once no
      // matter how many times its buyer clicked. Anonymous clicks carry
      // no viewer id and match nothing.
      db.query<{ attributed_orders: string; attributed_sales_minor: string }>(
        `SELECT
           COUNT(*)::text AS attributed_orders,
           COALESCE(SUM(o.subtotal_gbp) * 100, 0)::bigint AS attributed_sales_minor
         FROM orders o
         WHERE o.listing_id = $1
           AND o.status IN ('paid', 'shipped', 'delivered', 'completed')
           AND EXISTS (
             SELECT 1
             FROM promotion_impressions pi
             WHERE pi.promotion_id = $2
               AND pi.event_type = 'click'
               AND pi.viewer_id IS NOT NULL
               AND pi.viewer_id = o.buyer_id
               AND pi.created_at <= o.created_at
               AND o.created_at <= pi.created_at + INTERVAL '7 days'
           )`,
        [promotion.listing_id, id]
      ),
    ]);

    const events = eventsResult.rows[0];
    const charges = chargesResult.rows[0];
    const attributionRow = attributionResult.rows[0];
    const todayUtc = new Date().toISOString().slice(0, 10);
    const totalSpendMinor = Number(charges?.total_spend_minor ?? '0');

    return {
      ok: true,
      stats: {
        promotionId: id,
        status: promotion.status,
        // Real posted spend only — never an estimate.
        totalSpendMinor,
        totalSpendGbp: totalSpendMinor / 100,
        chargedDays: Number(charges?.charged_days ?? '0'),
        lastChargeDay: charges?.last_charge_day ?? null,
        chargedTodayMinor:
          promotion.spend_day != null &&
          String(promotion.spend_day).slice(0, 10) === todayUtc
            ? promotion.daily_spend_minor
            : 0,
        impressions: Number(events?.impressions ?? '0'),
        clicks: Number(events?.clicks ?? '0'),
        attribution: projectPromotionAttribution({
          attributedOrders: Number(attributionRow?.attributed_orders ?? '0'),
          attributedSalesMinor: Number(attributionRow?.attributed_sales_minor ?? '0'),
          totalSpendMinor,
        }),
      },
    };
  });

  // ── Boost shop — whole-shop promotion scope (migration 350) ────────────
  //
  // One toggle boosts every live listing. The billing model is unchanged:
  // each enrolled listing is its own `listing_promotions` row at the
  // boost's per-listing daily budget, so the honest daily cost is
  // per-listing-budget × boosted listings. Auto-boost of future listings
  // is durable backend state — the `settlePromotionLifecycle` sweep (run
  // on every serving request, and before this status read) enrols any
  // listing activated through ANY create path, and POST /listings hooks
  // the same enrolment at publish for immediate day-1 billing.
  //
  //   GET  /seller/shop-boost       — status + honest spend/reach rollup
  //   POST /seller/shop-boost       — enable: { perListingDailyBudgetMinor }
  //   POST /seller/shop-boost/end   — turn off, ending every enrolment

  const createShopBoostSchema = z.object({
    /** Flat daily fee per boosted listing, GBP minor — same £1–£500/day
     *  bounds as a standalone promotion. */
    perListingDailyBudgetMinor: z
      .number()
      .int()
      .min(MIN_DAILY_BUDGET_MINOR)
      .max(MAX_DAILY_BUDGET_MINOR),
  });

  interface ShopBoostRow {
    id: string;
    seller_id: string;
    per_listing_daily_budget_minor: number;
    status: 'active' | 'ended';
    created_at: string;
    ended_at: string | null;
  }

  const loadActiveShopBoost = async (
    sellerId: string
  ): Promise<ShopBoostRow | null> => {
    const result = await db.query<ShopBoostRow>(
      `SELECT * FROM shop_boosts
       WHERE seller_id = $1 AND status = 'active'
       ORDER BY created_at DESC
       LIMIT 1`,
      [sellerId]
    );
    return result.rows[0] ?? null;
  };

  /**
   * The honest rollup the seller hub renders. Every number is real posted
   * state: boosted/paused/exhausted counts over the boost's enrolment
   * rows, the committed per-day total (sum of active enrolment budgets —
   * the ceiling a charged day can cost), today's actually-posted amount,
   * lifetime spend from promotion_charges, and served impressions/taps.
   * `enrolments` breaks the same truth down per listing (bounded at 500,
   * top spenders first). Nothing is estimated.
   */
  const shopBoostPayload = async (boost: ShopBoostRow) => {
    const [counts, spend, events, enrolments] = await Promise.all([
      db.query<{
        boosted: string;
        paused: string;
        exhausted: string;
        daily_total_minor: string;
        charged_today_minor: string;
      }>(
        `SELECT
           COUNT(*) FILTER (WHERE p.status = 'active')::text AS boosted,
           COUNT(*) FILTER (WHERE p.status = 'paused')::text AS paused,
           COUNT(*) FILTER (WHERE p.status = 'exhausted')::text AS exhausted,
           COALESCE(SUM(p.daily_budget_minor)
             FILTER (WHERE p.status = 'active'), 0)::text AS daily_total_minor,
           COALESCE(SUM(p.daily_spend_minor)
             FILTER (WHERE p.status = 'active' AND p.spend_day = CURRENT_DATE),
             0)::text AS charged_today_minor
         FROM listing_promotions p
         WHERE p.shop_boost_id = $1`,
        [boost.id]
      ),
      db.query<{ total_spend_minor: string }>(
        `SELECT COALESCE(SUM(c.amount_minor), 0)::text AS total_spend_minor
         FROM promotion_charges c
         JOIN listing_promotions p ON p.id = c.promotion_id
         WHERE p.shop_boost_id = $1 AND c.status = 'charged'`,
        [boost.id]
      ),
      db.query<{ impressions: string; clicks: string }>(
        `SELECT
           COUNT(*) FILTER (WHERE i.event_type = 'impression')::text AS impressions,
           COUNT(*) FILTER (WHERE i.event_type = 'click')::text AS clicks
         FROM promotion_impressions i
         JOIN listing_promotions p ON p.id = i.promotion_id
         WHERE p.shop_boost_id = $1`,
        [boost.id]
      ),
      // Per-listing breakdown — the aggregate counts answer "how many",
      // this answers "which". Live enrolments only (a row the seller ended
      // stays under the boost for history but isn't boosted anymore);
      // ordered by lifetime posted spend so the listings costing the most
      // lead, bounded so a huge catalogue can't blow up the payload.
      db.query<{
        id: string;
        listing_id: string;
        status: PromotionRow['status'];
        daily_budget_minor: number;
        spend_today_minor: number;
        listing_title: string | null;
        listing_image_url: string | null;
        total_spend_minor: string;
      }>(
        `SELECT p.id, p.listing_id, p.status, p.daily_budget_minor,
                CASE WHEN p.spend_day = CURRENT_DATE
                     THEN p.daily_spend_minor ELSE 0 END AS spend_today_minor,
                l.title AS listing_title, l.image_url AS listing_image_url,
                COALESCE(c.total_spend_minor, 0)::text AS total_spend_minor
         FROM listing_promotions p
         LEFT JOIN listings l ON l.id = p.listing_id
         LEFT JOIN LATERAL (
           SELECT SUM(ch.amount_minor) AS total_spend_minor
           FROM promotion_charges ch
           WHERE ch.promotion_id = p.id AND ch.status = 'charged'
         ) c ON TRUE
         WHERE p.shop_boost_id = $1 AND p.status <> 'ended'
         ORDER BY COALESCE(c.total_spend_minor, 0) DESC, p.id
         LIMIT 500`,
        [boost.id]
      ),
    ]);

    const c = counts.rows[0];
    const totalSpendMinor = Number(spend.rows[0]?.total_spend_minor ?? '0');
    const dailyTotalMinor = Number(c?.daily_total_minor ?? '0');
    return {
      id: boost.id,
      status: boost.status,
      perListingDailyBudgetMinor: boost.per_listing_daily_budget_minor,
      perListingDailyBudgetGbp: boost.per_listing_daily_budget_minor / 100,
      startedAt: boost.created_at,
      endedAt: boost.ended_at,
      boostedListings: Number(c?.boosted ?? '0'),
      pausedListings: Number(c?.paused ?? '0'),
      exhaustedListings: Number(c?.exhausted ?? '0'),
      // Committed per-day cost if every active enrolment charges — the
      // figure the UI quotes as "up to £X/day".
      dailyTotalMinor,
      dailyTotalGbp: dailyTotalMinor / 100,
      // Actually posted for the current UTC day.
      chargedTodayMinor: Number(c?.charged_today_minor ?? '0'),
      totalSpendMinor,
      totalSpendGbp: totalSpendMinor / 100,
      impressions: Number(events.rows[0]?.impressions ?? '0'),
      clicks: Number(events.rows[0]?.clicks ?? '0'),
      enrolments: enrolments.rows.map((row) => ({
        listingId: row.listing_id,
        title: row.listing_title,
        thumb: row.listing_image_url,
        dailyBudgetMinor: row.daily_budget_minor,
        spendTodayMinor: row.spend_today_minor,
        totalSpendMinor: Number(row.total_spend_minor),
        status: row.status,
      })),
    };
  };

  app.get('/seller/shop-boost', async (request, reply) => {
    if (!request.authUser) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }
    // Settle first so the rollup counts today's real state — newly
    // activated listings enrol and charge before they are counted.
    await settlePromotionLifecycle(db);
    const boost = await loadActiveShopBoost(request.authUser.userId);
    if (!boost) return { ok: true, shopBoost: null };
    return { ok: true, shopBoost: await shopBoostPayload(boost) };
  });

  app.post('/seller/shop-boost', async (request, reply) => {
    if (!request.authUser) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }
    const sellerId = request.authUser.userId;

    let body: z.infer<typeof createShopBoostSchema>;
    try {
      body = createShopBoostSchema.parse(request.body ?? {});
    } catch (err) {
      reply.code(400);
      const first =
        err instanceof z.ZodError ? err.issues[0]?.message : undefined;
      return {
        ok: false,
        error:
          first ??
          `Expected { perListingDailyBudgetMinor ${MIN_DAILY_BUDGET_MINOR}-${MAX_DAILY_BUDGET_MINOR} }`,
      };
    }

    // One active boost per seller — the partial unique index is the
    // durable rule; a retried enable returns the live boost unchanged.
    const existing = await loadActiveShopBoost(sellerId);
    if (existing) {
      reply.code(409);
      return {
        ok: false,
        code: 'SHOP_BOOST_ALREADY_ACTIVE',
        error: 'Boost shop is already on — end it to change the daily budget',
        shopBoost: await shopBoostPayload(existing),
      };
    }

    // Fail-closed budget gate, same rule as a standalone promotion: the
    // payable balance must cover at least one listing's daily fee before
    // the boost exists. Enrolments that outrun the balance self-report as
    // 'exhausted' rather than serving unbilled.
    const availableMinor = await getSellerPayableBalanceMinor(db, sellerId);
    if (availableMinor < body.perListingDailyBudgetMinor) {
      reply.code(402);
      return insufficientBalancePayload(
        availableMinor,
        body.perListingDailyBudgetMinor
      );
    }

    const boostId = `sboost_${randomUUID()}`;
    let boost: ShopBoostRow;
    try {
      const inserted = await db.query<ShopBoostRow>(
        `INSERT INTO shop_boosts
           (id, seller_id, per_listing_daily_budget_minor, status)
         VALUES ($1, $2, $3, 'active')
         RETURNING *`,
        [boostId, sellerId, body.perListingDailyBudgetMinor]
      );
      boost = inserted.rows[0];
    } catch (err) {
      const pgErr = err as { code?: string; constraint?: string };
      if (
        pgErr.code === '23505' &&
        pgErr.constraint === 'shop_boosts_active_seller_idx'
      ) {
        // Lost a concurrent enable race — report the boost that won.
        const winner = await loadActiveShopBoost(sellerId);
        reply.code(409);
        return {
          ok: false,
          code: 'SHOP_BOOST_ALREADY_ACTIVE',
          error: 'Boost shop is already on',
          shopBoost: winner ? await shopBoostPayload(winner) : undefined,
        };
      }
      throw err;
    }

    // Enrol every live listing now (the sweep is the same one the serving
    // path runs) and bill day 1 per enrolment — identical to creating each
    // promotion individually. Outcomes are counted, not hidden: a listing
    // the balance can't cover lands 'exhausted' and is reported as such.
    // Scoped to this boost so the reported enrolment count is this
    // seller's real number, not a global sweep tally.
    const enrolledIds = await enrolShopBoostListings(db, boost.id);
    let chargedToday = 0;
    let coveredToday = 0;
    let exhaustedToday = 0;
    let unservableToday = 0;
    for (const promotionId of enrolledIds) {
      const outcome = await chargePromotionForToday(db, promotionId);
      if (outcome === 'charged' || outcome === 'already_charged') {
        chargedToday += 1;
      } else if (outcome === 'listing_day_covered') {
        // The listing's day fee already posted under another promotion
        // (e.g. an ended-then-reenabled boost) — counted honestly, billed
        // once.
        coveredToday += 1;
      } else if (outcome === 'insufficient_balance') {
        exhaustedToday += 1;
      } else if (outcome === 'unservable') {
        unservableToday += 1;
      }
    }

    reply.code(201);
    return {
      ok: true,
      shopBoost: await shopBoostPayload(boost),
      enrolment: {
        enrolled: enrolledIds.length,
        chargedToday,
        coveredToday,
        exhaustedToday,
        unservableToday,
      },
    };
  });

  app.post('/seller/shop-boost/end', async (request, reply) => {
    if (!request.authUser) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }
    const sellerId = request.authUser.userId;
    const boost = await loadActiveShopBoost(sellerId);
    if (!boost) {
      reply.code(404);
      return {
        ok: false,
        code: 'NO_ACTIVE_BOOST',
        error: 'Boost shop is not on',
      };
    }

    const updated = await db.query<ShopBoostRow>(
      `UPDATE shop_boosts
       SET status = 'ended', ended_at = NOW(), updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      [boost.id]
    );

    // End every enrolment under this boost — listings leave Sponsored
    // placements immediately and no further daily charges run. Charges
    // already posted for today stand (same truth rule as ending a
    // standalone promotion).
    const ended = await db.query<{ id: string }>(
      `UPDATE listing_promotions
       SET status = 'ended', updated_at = NOW()
       WHERE shop_boost_id = $1 AND status <> 'ended'
       RETURNING id`,
      [boost.id]
    );

    return {
      ok: true,
      shopBoost: {
        id: updated.rows[0].id,
        status: 'ended' as const,
        endedAt: updated.rows[0].ended_at,
      },
      endedListings: ended.rowCount ?? ended.rows.length,
    };
  });

  // Buyer-side click on a Sponsored unit. The unit payload carries
  // promotionId when promoted === true — the client fires this on tap-through
  // to the listing. Dedupes per viewer per promotion so repeated taps can't
  // inflate the metric; anonymous clicks (no auth) are recorded once per
  // request since there's no stable viewer id to dedupe on.
  app.post('/promotions/:id/click', async (request, reply) => {
    const { id } = request.params as { id: string };
    const viewerId = request.authUser?.userId ?? null;

    const promoResult = await db.query<{ listing_id: string }>(
      `SELECT listing_id FROM listing_promotions WHERE id = $1`,
      [id],
    );
    const promo = promoResult.rows[0];
    if (!promo) {
      reply.code(404);
      return { ok: false, error: 'Promotion not found', code: 'NOT_FOUND' };
    }

    if (viewerId) {
      await db.query(
        `INSERT INTO promotion_impressions
           (promotion_id, listing_id, viewer_id, event_type, surface)
         SELECT $1, $2, $3, 'click', 'tap_through'
         WHERE NOT EXISTS (
           SELECT 1 FROM promotion_impressions
           WHERE promotion_id = $1 AND viewer_id = $3 AND event_type = 'click'
         )`,
        [id, promo.listing_id, viewerId],
      );
    } else {
      await db.query(
        `INSERT INTO promotion_impressions
           (promotion_id, listing_id, viewer_id, event_type, surface)
         VALUES ($1, $2, NULL, 'click', 'tap_through')`,
        [id, promo.listing_id],
      );
    }

    // R83: promotion-abuse velocity check. The click is already recorded
    // (metric honesty — never block or silently drop a tap-through); the
    // fraud engine counts sponsored-click velocity and feeds the account
    // risk profile / audit trail. Fully non-blocking: a Redis or engine
    // failure must never affect the click response.
    if (redis && viewerId) {
      try {
        await checkFraudNonBlocking(
          redis,
          {
            eventType: 'promotion_click',
            userId: viewerId,
            headers: request.headers as Record<string, string | string[] | undefined>,
            ip: request.ip,
          },
          undefined,
          request.log,
          fraudShadowService ?? null,
        );
      } catch {
        // Observational only — click recording already committed.
      }
    }

    return { ok: true };
  });
};
