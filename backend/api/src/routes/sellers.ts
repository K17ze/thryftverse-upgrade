import crypto from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import {
  PROGRAM_CRITERIA,
  recomputeSellerMetrics,
  type SellerMetrics,
} from '../lib/sellerPerformance.js';
import { isEffectivelyAway } from '../lib/sellerAway.js';
import {
  BUNDLE_DISCOUNT_MIN_ITEMS,
  clampBundleDiscountPct,
} from '../lib/orderPricing.js';
import { createApiError } from '../lib/workerHelpers.js';
import { applyListingFieldPatch } from '../lib/listingPatch.js';
import { TRAFFIC_SOURCES, type TrafficSource } from '../lib/trafficSources.js';
import { config } from '../config.js';

type SellerRouteDependencies = {
  app: FastifyInstance;
  db: Pool;
  /** Read-replica pool (falls back to primary when no replica is configured). */
  readDb: Pool;
  queueUserNotification: (input: {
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
  }) => Promise<string | null>;
};

const sellerIdParamsSchema = z.object({ sellerId: z.string().min(2) });

// ── Seller standards appeal: request body schema ────────────────────────────
// Gate 12 — sellers can inspect and appeal affected operational defects before
// material public/ranking consequences. An appeal creates a review record; it
// does NOT change the seller's tier.
const appealBodySchema = z.object({
  defectMetric: z.string().min(1).max(100),
  grounds: z.enum([
    'factual_error',
    'carrier_delay',
    'system_error',
    'mitigating_circumstance',
  ]),
  details: z.string().min(1).max(2000),
  evidenceUrls: z.array(z.string().url()).max(3).optional(),
});

// ── Category benchmark — "how you compare" ────────────────────────────────
// Store-level category positioning (eBay SellerPerformanceCategoryInsights
// grammar): the marketplace's median sold price and sold velocity for a
// category, beside the seller's own figures for the same category and
// window. The marketplace side is an AGGREGATE projection — per-seller
// identity never enters it, and the queries select no seller column.
//
// Anonymity floor: a category whose settled orders in the window fall below
// CATEGORY_BENCHMARK_MIN_SAMPLES does not render. Below the floor the
// "marketplace median" can be one seller's own pricing — possibly the
// viewer's — and the comparison would be circular noise dressed as a
// benchmark.
//
// Window: fixed 90 days for BOTH sides regardless of the seller's selected
// period — a 7-day marketplace median is noise, and both sides must share
// one window to be comparable at all. The contract carries
// benchmarkWindowDays so the client labels the row instead of assuming the
// selected period means the benchmark window.

export const CATEGORY_BENCHMARK_WINDOW_DAYS = 90;
export const CATEGORY_BENCHMARK_MIN_SAMPLES = 10;

export interface CategoryBenchmarkSide {
  soldOrders: number;
  /** Median settled-order subtotal, GBP minor. Null with no sales. */
  medianSoldPriceGbpMinor: number | null;
  /** Settled orders ÷ distinct listings sold — how fast inventory moves
   *  in the category. Null with no sales. */
  soldVelocityPerListing: number | null;
}

export interface CategoryBenchmark {
  /** The seller's dominant category — the token as filed (raw value; the
   *  client resolves the display name through its taxonomy). */
  category: string;
  benchmarkWindowDays: number;
  marketplace: CategoryBenchmarkSide;
  /** The seller's own side over the same window. Zero sales still renders
   *  the row (market context is measured); the seller's medians stay null. */
  seller: CategoryBenchmarkSide;
}

export interface CategoryBenchmarkInput {
  /** Dominant category token, or null when the seller has no categorised
   *  real inventory. */
  category: string | null;
  marketplace: {
    soldOrders: number;
    soldListings: number;
    medianPriceGbpMinor: number | null;
  };
  seller: {
    soldOrders: number;
    soldListings: number;
    medianPriceGbpMinor: number | null;
  };
}

function soldVelocityPerListing(soldOrders: number, soldListings: number): number | null {
  if (soldOrders <= 0 || soldListings <= 0) return null;
  return Math.round((soldOrders / soldListings) * 100) / 100;
}

export function projectCategoryBenchmark(input: CategoryBenchmarkInput): CategoryBenchmark | null {
  if (!input.category) return null;
  // Anonymity floor — below it the row does not render at all.
  if (input.marketplace.soldOrders < CATEGORY_BENCHMARK_MIN_SAMPLES) return null;
  return {
    category: input.category,
    benchmarkWindowDays: CATEGORY_BENCHMARK_WINDOW_DAYS,
    marketplace: {
      soldOrders: input.marketplace.soldOrders,
      medianSoldPriceGbpMinor:
        input.marketplace.soldOrders > 0 ? input.marketplace.medianPriceGbpMinor : null,
      soldVelocityPerListing: soldVelocityPerListing(
        input.marketplace.soldOrders,
        input.marketplace.soldListings,
      ),
    },
    seller: {
      soldOrders: input.seller.soldOrders,
      medianSoldPriceGbpMinor:
        input.seller.soldOrders > 0 ? input.seller.medianPriceGbpMinor : null,
      soldVelocityPerListing: soldVelocityPerListing(
        input.seller.soldOrders,
        input.seller.soldListings,
      ),
    },
  };
}

/**
 * Register seller-profile routes on the Fastify instance:
 *   GET  /sellers/:sellerId                            — public seller profile
 *   POST /sellers/:sellerId/follow                     — toggle follow state
 *   GET  /sellers/:sellerId/reviews                    — review summary + list
 *   GET  /sellers/:sellerId/analytics                  — seller performance dashboard
 *   GET  /sellers/:sellerId/analytics/top-performers   — top performing listings
 *   GET  /sellers/:sellerId/standards                  — inspect operational metrics & tier defects (gate 12)
 *   POST /sellers/:sellerId/standards/appeal           — appeal an operational defect (gate 12)
 */
export const registerSellerRoutes = ({ app, db, readDb, queueUserNotification }: SellerRouteDependencies): void => {
  app.get('/sellers/:sellerId', async (request, reply) => {
    const { sellerId } = sellerIdParamsSchema.parse(request.params);
    const viewerUserId = request.authUser?.userId ?? null;

    // Fetch user row with holiday_mode and away_message for authoritative away state.
    const userResult = await readDb.query<{
      id: string;
      username: string;
      display_name: string | null;
      avatar: string | null;
      location: string | null;
      created_at: string;
      holiday_mode: boolean;
      holiday_mode_until: string | null;
      away_message: string | null;
      reach_state: string | null;
      postage_bundle_discount: boolean | null;
      bundle_discount_pct: number | null;
      combined_postage: boolean | null;
    }>(
      `SELECT id, username, display_name, avatar, location, created_at,
              holiday_mode, holiday_mode_until::text, away_message, reach_state,
              postage_bundle_discount, bundle_discount_pct, combined_postage
       FROM users WHERE id = $1 LIMIT 1`,
      [sellerId]
    );

    const user = userResult.rows[0];
    if (!user) {
      reply.code(404);
      return { ok: false, error: 'Seller not found' };
    }

    const reviewStats = await readDb.query<{
      avg_rating: string | null;
      review_count: string;
      /** Reviews that carry a score (auto-reviews excluded — same rule as the
       *  average) and how many of those are positive (4-5 stars). */
      scored_count: string;
      positive_count: string;
      /** Vinted's three-way review vocabulary (positive / neutral / negative)
       *  over the SAME scored set: 4-5★, 3★, 1-2★. Auto-reviews stay excluded
       *  from all three — the decomposition must never disagree with the
       *  positive-feedback percentage derived beside it. */
      neutral_count: string;
      negative_count: string;
    }>(
      // Public rating: published/restored reviews only (moderation leak
      // fixed — a removed review previously kept counting). The average
      // excludes is_auto rows: an automated 5★ must never move a seller's
      // score. The count includes them — they render in the list labeled
      // 'Auto', so the count matches what the reader sees.
      //
      // Positive-feedback percentage is derived from the SAME scored set: a
      // buyer's "98% positive" is the share of 4-5★ reviews among reviews that
      // carry a score, never a separate bolted-on metric that could disagree with
      // the average shown beside it.
      `SELECT
         AVG(r.rating) FILTER (WHERE NOT r.is_auto)::numeric(3,2) AS avg_rating,
         COUNT(*)::text AS review_count,
         COUNT(*) FILTER (WHERE NOT r.is_auto)::text AS scored_count,
         COUNT(*) FILTER (WHERE NOT r.is_auto AND r.rating >= 4)::text AS positive_count,
         COUNT(*) FILTER (WHERE NOT r.is_auto AND r.rating = 3)::text AS neutral_count,
         COUNT(*) FILTER (WHERE NOT r.is_auto AND r.rating <= 2)::text AS negative_count
       FROM order_reviews r
       LEFT JOIN review_publication_state ps ON ps.review_id = r.id
       WHERE r.seller_id = $1
         AND COALESCE(ps.state, 'published') IN ('published', 'restored')`,
      [sellerId]
    );

    const salesResult = await readDb.query<{ completed_sales: string }>(
      // Count every settled sale — paid/shipped/delivered/completed — not
      // just the 'completed' terminal state, or sellers with orders still
      // inside the protection hold would show a deflated sales total.
      `SELECT COUNT(*)::text AS completed_sales FROM orders WHERE seller_id = $1 AND status IN ('paid', 'shipped', 'delivered', 'completed')`,
      [sellerId]
    );

    const activeListingsResult = await readDb.query<{ active_count: string }>(
      `SELECT COUNT(*)::text AS active_count FROM listings WHERE seller_id = $1 AND status = 'active'`,
      [sellerId]
    );

    let isFollowing = false;
    if (viewerUserId) {
      const followResult = await readDb.query<{ id: string }>(
        `SELECT id FROM user_follows WHERE follower_id = $1 AND following_id = $2 LIMIT 1`,
        [viewerUserId, sellerId]
      );
      isFollowing = (followResult.rowCount ?? 0) > 0;
    }

    // ── Trust evidence (fail-closed) ─────────────────────────────────
    // Only active, non-expired evidence rows produce badges/verification.
    // No evidence → no badge. This is the authoritative source for all
    // public trust claims — the client never derives eligibility.
    const evidenceResult = await readDb.query<{ code: string; tier: string | null }>(
      `SELECT code, tier FROM seller_trust_evidence
       WHERE seller_id = $1 AND state = 'active'
         AND (expires_at IS NULL OR expires_at > NOW())`,
      [sellerId]
    );
    const evidenceCodes = new Set<string>();
    let verificationTier: 'email' | 'id' | 'seller' | null = null;
    for (const row of evidenceResult.rows) {
      evidenceCodes.add(row.code);
      if (row.code === 'identity_checked') verificationTier = 'id';
      if (row.code === 'trader_verified' || row.code === 'top_rated') {
        verificationTier = 'seller';
      }
    }

    // Map evidence codes to badge types for the frontend.
    // Only evidence-backed badges are emitted — no client-side derivation.
    const badges: string[] = [];
    if (evidenceCodes.has('top_rated')) badges.push('topSeller');
    if (evidenceCodes.has('fast_dispatch')) badges.push('fastShipper');
    if (evidenceCodes.has('responsive_seller')) badges.push('responsive');

    // ── Seller trust projection (response rate, dispatch time) ───────
    // From seller_trust table (migration 166), recomputed from authoritative
    // order/carrier facts. Null when no data exists — never fabricated.
    const trustResult = await readDb.query<{
      response_rate: string | number | null;
      ship_within_days: number | null;
      total_sales: string | number | null;
      positive_rating_pct: string | number | null;
    }>(
      `SELECT response_rate, ship_within_days, total_sales, positive_rating_pct
       FROM seller_trust WHERE user_id = $1 LIMIT 1`,
      [sellerId]
    );
    const trustRow = trustResult.rows[0] ?? {};

    // G8: Compute real average response hours from chat_messages.
    // Measures the median time between a buyer's first message in a
    // conversation and the seller's first reply, over the last 30 days.
    // Returns null when no reply data exists — never fabricated.
    const responseTimeResult = await readDb.query<{ avg_response_hours: string | number | null }>(
      `WITH seller_replies AS (
         SELECT
           c.id AS conversation_id,
           MIN(CASE WHEN m.sender_user_id = $1 THEN m.created_at END) AS first_seller_msg,
           MIN(CASE WHEN m.sender_user_id != $1 THEN m.created_at END) AS first_buyer_msg
         FROM chat_messages m
         JOIN chat_conversations c ON c.id = m.conversation_id
         LEFT JOIN listings l ON l.id = c.item_id
         WHERE (c.owner_id = $1 OR l.seller_id = $1)
           AND m.sender_user_id IS NOT NULL
           AND m.deleted_for_everyone_at IS NULL
           AND m.created_at > NOW() - INTERVAL '30 days'
         GROUP BY c.id
       )
       SELECT
        PERCENTILE_CONT(0.5) WITHIN GROUP (
          ORDER BY EXTRACT(EPOCH FROM (first_seller_msg - first_buyer_msg)) / 3600
        )::numeric(10,1) AS avg_response_hours
       FROM seller_replies
       WHERE first_seller_msg IS NOT NULL AND first_buyer_msg IS NOT NULL
         AND first_seller_msg > first_buyer_msg`,
      [sellerId]
    );
    const avgResponseHours = responseTimeResult.rows[0]?.avg_response_hours != null
      ? Number(responseTimeResult.rows[0].avg_response_hours)
      : null;

    // Derive human-readable labels from authoritative data.
    // Null when no data — the frontend renders nothing for null labels.
    const dispatchTimeLabel = trustRow.ship_within_days != null
      ? trustRow.ship_within_days <= 1
        ? 'Dispatches same day'
        : `Dispatches in ${trustRow.ship_within_days} days`
      : null;

    // G8: Response time label now derived from real avgResponseHours when
    // available, falling back to response_rate heuristic only when needed.
    const responseRate = trustRow.response_rate != null ? Number(trustRow.response_rate) : null;
    const responseTimeLabel = avgResponseHours != null
      ? avgResponseHours <= 1
        ? 'in 1h'
        : avgResponseHours <= 3
        ? 'in 3h'
        : avgResponseHours <= 12
        ? 'in 12h'
        : 'in 24h+'
      : responseRate != null && responseRate >= 90
      ? 'in 1h'
      : responseRate != null && responseRate >= 50
      ? 'in 3h'
      : null;

    const avgRating = reviewStats.rows[0]?.avg_rating ? Number(reviewStats.rows[0].avg_rating) : null;
    const reviewCount = reviewStats.rows[0]?.review_count ? Number(reviewStats.rows[0].review_count) : 0;
    const scoredReviewCount = reviewStats.rows[0]?.scored_count ? Number(reviewStats.rows[0].scored_count) : 0;
    const positiveReviewCount = reviewStats.rows[0]?.positive_count ? Number(reviewStats.rows[0].positive_count) : 0;
    const neutralReviewCount = reviewStats.rows[0]?.neutral_count ? Number(reviewStats.rows[0].neutral_count) : 0;
    const negativeReviewCount = reviewStats.rows[0]?.negative_count ? Number(reviewStats.rows[0].negative_count) : 0;
    // "98% positive feedback" — eBay's own seller-page phrasing. Rounded to a whole
    // percent and derived from the scored set, so it cannot contradict the average
    // beside it. null when there is no scored review: an unrated seller makes no
    // claim rather than claiming 100% from zero reviews.
    const positiveFeedbackPct = scoredReviewCount > 0
      ? Math.round((positiveReviewCount / scoredReviewCount) * 100)
      : null;
    const completedSales = salesResult.rows[0]?.completed_sales ? Number(salesResult.rows[0].completed_sales) : 0;

    // Presence (Vinted seller-card "Last seen an hour ago"): TTL-honest, on
    // the same window chat presence uses (presenceTtlSeconds × 2) — a stale
    // heartbeat never reads as online and a fresh one is never hidden. Null
    // lastSeenAt means "not statable" (online, stale, or no heartbeat): the
    // card renders nothing rather than a guessed moment.
    const presenceResult = await readDb.query<{
      last_seen_at: string | null;
      is_online: boolean | null;
    }>(
      `SELECT last_seen_at, is_online FROM user_presence WHERE user_id = $1`,
      [sellerId]
    );
    const presenceRow = presenceResult.rows[0];
    const presenceLastSeenMs = presenceRow?.last_seen_at
      ? new Date(presenceRow.last_seen_at).getTime()
      : Number.NaN;
    const presenceFresh = Number.isFinite(presenceLastSeenMs)
      && Date.now() - presenceLastSeenMs <= config.presenceTtlSeconds * 2 * 1000;
    const sellerIsOnline = presenceRow?.is_online === true && presenceFresh;
    // A suspended seller's status='active' rows are not distributed or
    // sellable — reporting the raw count would claim items buyers cannot
    // see or buy, so the buyer-facing count is 0 while suspended.
    const rawActiveListingCount = activeListingsResult.rows[0]?.active_count
      ? Number(activeListingsResult.rows[0].active_count)
      : 0;
    const activeListingCount = (user.reach_state ?? 'normal') === 'suspended'
      ? 0
      : rawActiveListingCount;

    return {
      ok: true,
      seller: {
        id: user.id,
        username: user.username,
        displayName: user.display_name,
        avatar: user.avatar,
        location: user.location,
        rating: avgRating,
        reviewCount,
        /** Share of scored 4-5★ reviews, whole percent — null when unrated. */
        positiveFeedbackPct,
        /** Three-way review decomposition (Vinted vocabulary) over the same
         *  scored set the percentage uses — clients render only the non-zero
         *  segments, so an unrated seller emits the whole family as null/0. */
        positiveReviews: positiveReviewCount,
        neutralReviews: neutralReviewCount,
        negativeReviews: negativeReviewCount,
        completedSales,
        activeListingCount,
        memberSince: user.created_at,
        isFollowing,
        // Verification tier — evidence-backed, fail-closed.
        // 'email' is never used here (email verification is not a trust claim).
        verificationTier,
        verified: verificationTier === 'seller',
        // Operational trust signals from seller_trust (authoritative).
        responseRate: trustRow.response_rate != null ? Number(trustRow.response_rate) : null,
        responseTimeLabel,
        avgResponseHours, // G8: real median response time in hours
        dispatchTimeLabel,
        // Evidence-backed badges — no client-side derivation.
        badges,
        // Live presence (Vinted seller card) — TTL-honest, fail-closed: an
        // online seller states "Active now"; a stale/absent heartbeat states
        // nothing (null), never a guessed moment.
        isOnline: sellerIsOnline,
        lastSeenAt: sellerIsOnline || !presenceFresh ? null : presenceRow?.last_seen_at ?? null,
        // Authoritative away state — effective-away (lib/sellerAway.ts):
        // a declared return date that has passed already ended the pause,
        // so buyers never see a stale "away" that still blocks commerce.
        // awayMessage/awayUntil are gated on the same predicate — a seller
        // who is back must not leak the note they wrote while away.
        holidayMode: isEffectivelyAway(user.holiday_mode, user.holiday_mode_until),
        awayMessage: isEffectivelyAway(user.holiday_mode, user.holiday_mode_until)
          ? user.away_message ?? null
          : null,
        holidayModeUntil: isEffectivelyAway(user.holiday_mode, user.holiday_mode_until)
          && user.holiday_mode_until
          ? new Date(user.holiday_mode_until).toISOString()
          : null,
        // Seller reach (lib/sellerReach.ts, migration 300) — the honest
        // distribution state so the storefront can render a held surface
        // instead of silently empty rails: 'suspended' sellers serve no
        // sellable items anywhere (browse/feed/search exclude them and
        // checkout rejects with SELLER_RESTRICTED); 'limited' sellers are
        // still purchasable, only down-ranked.
        reachState: user.reach_state ?? 'normal',
        // W26-B: the seller's authoritative bundle offer — the same pct
        // order pricing reads (lib/orderPricing.ts). Emitted as 0 when the
        // switch is off or no pct is set, so a client can only advertise a
        // saving the server will actually price at order-write.
        bundleDiscountPct: user.postage_bundle_discount === true
          ? clampBundleDiscountPct(user.bundle_discount_pct)
          : 0,
        bundleDiscountMinItems: BUNDLE_DISCOUNT_MIN_ITEMS,
        // W30-A: the seller's combined-postage opt-in — a checkout surface
        // may pre-label a same-seller multi-item bag "Combined postage"
        // only when this is true; the priced truth stays the order rows.
        combinedPostage: user.combined_postage === true,
      },
    };
  });

  // ── Idempotent follow (POST) — creates follow only if absent ────────
  // Replaces the unsafe toggle mutation. A lost response followed by retry
  // no longer reverses the user's intent.
  app.post('/sellers/:sellerId/follow', async (request, reply) => {
    if (!request.authUser) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }

    const { sellerId } = sellerIdParamsSchema.parse(request.params);
    const userId = request.authUser.userId;

    if (userId === sellerId) {
      reply.code(400);
      return { ok: false, error: 'Cannot follow yourself' };
    }

    // Check block state — cannot follow if blocked by target
    const blockedByTarget = await readDb.query<{ id: string }>(
      `SELECT id FROM user_blocks WHERE blocker_id = $1 AND blocked_id = $2 LIMIT 1`,
      [sellerId, userId]
    );
    if ((blockedByTarget.rowCount ?? 0) > 0) {
      reply.code(403);
      return { ok: false, error: 'Cannot follow this user', code: 'BLOCKED_BY_TARGET' };
    }

    const followId = `follow_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    const inserted = await db.query<{ id: string }>(
      `INSERT INTO user_follows (id, follower_id, following_id, created_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (follower_id, following_id) DO NOTHING
       RETURNING id`,
      [followId, userId, sellerId]
    );

    // Mirror POST /users/:userId/follow — a product-surface follow notifies
    // the seller too (this route was previously silent).
    if ((inserted.rowCount ?? 0) > 0) {
      try {
        const followerRow = await readDb.query<{ username: string; display_name: string | null; avatar: string | null }>(
          `SELECT username, display_name, avatar FROM users WHERE id = $1 LIMIT 1`,
          [userId]
        );
        const follower = followerRow.rows[0];
        const followerName = follower?.display_name || follower?.username || 'Someone';
        await queueUserNotification({
          userId: sellerId,
          title: 'New follower',
          body: `${followerName} started following you`,
          eventType: 'new_follower',
          actorUserId: userId,
          imageUrl: follower?.avatar ?? undefined,
          payload: { followerId: userId },
          route: { screen: 'UserProfile', params: { userId } },
          idempotencyKey: `follow_received_${userId}_${sellerId}`,
          metadata: { source: 'seller_follow' },
        });
      } catch (notifErr) {
        app.log.error({ err: notifErr }, 'Failed to queue new_follower notification');
      }
    }

    return { ok: true, isFollowing: true };
  });

  // ── Idempotent unfollow (DELETE) — removes follow only if present ───
  app.delete('/sellers/:sellerId/follow', async (request, reply) => {
    if (!request.authUser) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }

    const { sellerId } = sellerIdParamsSchema.parse(request.params);
    const userId = request.authUser.userId;

    await db.query(
      `DELETE FROM user_follows WHERE follower_id = $1 AND following_id = $2`,
      [userId, sellerId]
    );

    return { ok: true, isFollowing: false };
  });

  // ── Seller reviews: summary + paginated list ─────────────────────────

  app.get('/sellers/:sellerId/reviews', async (request, reply) => {
    const querySchema = z.object({
      limit: z.coerce.number().int().min(1).max(50).default(20),
      cursor: z.string().optional(),
    });
    const { sellerId } = sellerIdParamsSchema.parse(request.params);
    const { limit, cursor } = querySchema.parse(request.query ?? {});

    const sellerExists = await readDb.query<{ id: string }>(
      `SELECT id FROM users WHERE id = $1 LIMIT 1`,
      [sellerId]
    );
    if (!sellerExists.rowCount) {
      reply.code(404);
      return { ok: false, error: 'Seller not found' };
    }

    // Summary: average, total, distribution + reproducibility metadata.
    // A LEFT JOIN to review_publication_state filters to eligible (published
    // or restored, not removed/pending) reviews. Until the table is populated
    // every review is eligible (ps.state defaults to 'published' via COALESCE).
    const summaryRes = await readDb.query<{
      avg_rating: string | null;
      review_count: string;
      eligible_count: string;
      as_of: string | null;
      d1: string;
      d2: string;
      d3: string;
      d4: string;
      d5: string;
    }>(
      // Average + distribution count published/restored, non-auto reviews —
      // a moderated-out or auto-generated row must never move the score.
      // review_count covers all eligible rows (incl. auto — they render as
      // labeled 'Auto' rows in the list).
      `SELECT
         AVG(r.rating) FILTER (WHERE NOT r.is_auto)::numeric(3,2) AS avg_rating,
         COUNT(*)::text AS review_count,
         COUNT(*) FILTER (
           WHERE COALESCE(ps.state, 'published') IN ('published', 'restored')
         )::text AS eligible_count,
         MAX(r.created_at) AS as_of,
         COUNT(*) FILTER (WHERE r.rating = 1 AND NOT r.is_auto)::text AS d1,
         COUNT(*) FILTER (WHERE r.rating = 2 AND NOT r.is_auto)::text AS d2,
         COUNT(*) FILTER (WHERE r.rating = 3 AND NOT r.is_auto)::text AS d3,
         COUNT(*) FILTER (WHERE r.rating = 4 AND NOT r.is_auto)::text AS d4,
         COUNT(*) FILTER (WHERE r.rating = 5 AND NOT r.is_auto)::text AS d5
       FROM order_reviews r
       LEFT JOIN review_publication_state ps ON ps.review_id = r.id
       WHERE r.seller_id = $1
         AND COALESCE(ps.state, 'published') IN ('published', 'restored')`,
      [sellerId]
    );

    const summaryRow = summaryRes.rows[0];
    const ratingAverage = summaryRow?.avg_rating ? Number(summaryRow.avg_rating) : null;
    const reviewCount = Number(summaryRow?.review_count ?? '0');
    const eligibleCount = Number(summaryRow?.eligible_count ?? '0');
    const asOf = summaryRow?.as_of ? new Date(summaryRow.as_of).toISOString() : null;
    const distribution = [
      { rating: 5, count: Number(summaryRow?.d5 ?? '0') },
      { rating: 4, count: Number(summaryRow?.d4 ?? '0') },
      { rating: 3, count: Number(summaryRow?.d3 ?? '0') },
      { rating: 2, count: Number(summaryRow?.d2 ?? '0') },
      { rating: 1, count: Number(summaryRow?.d1 ?? '0') },
    ];

    // Paginated review list with reviewer identity + associated listing context.
    // Returns reviewer_id (for authorized public navigation), media URLs, and
    // seller response — all backed by real persistence (migration 165).
    // Same publication gate as the summary — a moderated-out review must
    // not render in the public list.
    const conditions: string[] = [
      'r.seller_id = $1',
      `COALESCE(ps.state, 'published') IN ('published', 'restored')`,
    ];
    const args: unknown[] = [sellerId];
    if (cursor) {
      conditions.push(`r.created_at < $${args.length + 1}`);
      args.push(cursor);
    }
    const fetchLimit = limit + 1;

    const reviewsRes = await readDb.query<{
      id: string;
      rating: number;
      comment: string | null;
      is_auto: boolean;
      auto_reason: string | null;
      created_at: string;
      reviewer_id: string;
      reviewer_username: string | null;
      reviewer_display_name: string | null;
      reviewer_avatar: string | null;
      listing_id: string | null;
      listing_title: string | null;
      listing_image_url: string | null;
      response_body: string | null;
      response_created_at: string | null;
    }>(
      `
        SELECT
          r.id, r.rating, r.comment, r.is_auto, r.auto_reason, r.created_at,
          r.reviewer_id,
          u.username AS reviewer_username,
          u.display_name AS reviewer_display_name,
          u.avatar AS reviewer_avatar,
          l.id AS listing_id,
          l.title AS listing_title,
          l.image_url AS listing_image_url,
          resp.body AS response_body,
          resp.created_at AS response_created_at
        FROM order_reviews r
        LEFT JOIN users u ON u.id = r.reviewer_id
        LEFT JOIN orders o ON o.id = r.order_id
        LEFT JOIN listings l ON l.id = o.listing_id
        LEFT JOIN review_responses resp ON resp.review_id = r.id
        LEFT JOIN review_publication_state ps ON ps.review_id = r.id
        WHERE ${conditions.join(' AND ')}
        ORDER BY r.created_at DESC
        LIMIT $${args.length + 1}
      `,
      [...args, fetchLimit]
    );

    const hasMore = reviewsRes.rows.length > limit;
    const rows = hasMore ? reviewsRes.rows.slice(0, limit) : reviewsRes.rows;
    const nextCursor = hasMore && rows.length > 0 ? rows[rows.length - 1].created_at : null;

    // Batch-fetch media for all review IDs in this page.
    const reviewIds = rows.map((r) => r.id);
    let mediaMap = new Map<string, string[]>();
    if (reviewIds.length > 0) {
      const mediaRes = await readDb.query<{ review_id: string; media_url: string }>(
        `SELECT review_id, media_url FROM review_media
         WHERE review_id = ANY($1) AND moderation_state = 'published'
         ORDER BY review_id, position`,
        [reviewIds],
      );
      for (const m of mediaRes.rows) {
        const arr = mediaMap.get(m.review_id) ?? [];
        arr.push(m.media_url);
        mediaMap.set(m.review_id, arr);
      }
    }

    return {
      ok: true,
      summary: {
        ratingAverage,
        reviewCount,
        eligibleCount,
        distribution,
        asOf,
        snapshotVersion: 1,
        computationNote: 'live_aggregate',
      },
      items: rows.map((row) => ({
        id: row.id,
        rating: row.rating,
        comment: row.comment,
        // Truthful provenance: auto rows are platform-generated feedback,
        // not buyer-authored reviews — surfaces render this explicitly.
        isAuto: row.is_auto === true,
        autoReason: row.auto_reason,
        createdAt: row.created_at,
        photoUrls: mediaMap.get(row.id) ?? [],
        sellerResponse: row.response_body
          ? {
              text: row.response_body,
              createdAt: row.response_created_at!,
            }
          : null,
        reviewer: {
          id: row.reviewer_id,
          username: row.reviewer_username,
          displayName: row.reviewer_display_name,
          avatar: row.reviewer_avatar,
        },
        listing: row.listing_id
          ? {
              id: row.listing_id,
              title: row.listing_title,
              imageUrl: row.listing_image_url,
            }
          : null,
      })),
      nextCursor,
    };
  });

  /* ── Seller Analytics ── */

  // ── Period range resolver ──────────────────────────────────────────
  // Accepts either a preset period ('7d'|'30d'|'90d') or explicit start/end
  // dates (ISO YYYY-MM-DD). Returns Date objects for SQL parameter binding
  // plus the previous equal-length comparison window.
  //
  // Upper bound is EXCLUSIVE (end of day + 1 day at 00:00:00 UTC) so the
  // generate_series and >= / < filters produce correct inclusive day ranges.
  function resolveAnalyticsPeriod(
    input: { period: '7d' | '30d' | '90d' } | { startDate: string; endDate: string }
  ): {
    start: Date;
    end: Date;       // exclusive upper bound
    prevStart: Date;
    prevEnd: Date;   // exclusive upper bound
    days: number;
  } {
    if ('startDate' in input) {
      const start = new Date(input.startDate + 'T00:00:00.000Z');
      const endExclusive = new Date(input.endDate + 'T00:00:00.000Z');
      // Server-side parity with the client's validateCustomRange — the UI
      // is not the trust boundary. Rejects inverted, future, malformed and
      // unbounded ranges (each extra day generates a daily series row).
      if (isNaN(start.getTime()) || isNaN(endExclusive.getTime())) {
        throw createApiError('ANALYTICS_RANGE_INVALID', 'Dates must be valid YYYY-MM-DD');
      }
      const todayEnd = new Date();
      todayEnd.setUTCHours(23, 59, 59, 999);
      if (start.getTime() > todayEnd.getTime() || endExclusive.getTime() > todayEnd.getTime()) {
        throw createApiError('ANALYTICS_RANGE_INVALID', 'Dates cannot be in the future');
      }
      if (start.getTime() > endExclusive.getTime()) {
        throw createApiError('ANALYTICS_RANGE_INVALID', 'Start must be before end');
      }
      endExclusive.setUTCDate(endExclusive.getUTCDate() + 1); // make exclusive
      const days = Math.max(1, Math.round((endExclusive.getTime() - start.getTime()) / 86400000));
      if (days > 366) {
        throw createApiError('ANALYTICS_RANGE_INVALID', 'Range cannot exceed one year');
      }
      const prevEnd = new Date(start); // exclusive = start of current range
      const prevStart = new Date(start);
      prevStart.setUTCDate(prevStart.getUTCDate() - days);
      return { start, end: endExclusive, prevStart, prevEnd, days };
    }
    // Preset path — day-boundary snapped, matching the daily-bucketed
    // charts: '7d' = the last 7 UTC calendar days (today included as a
    // partial final day), not a rolling 7×24h window ending mid-day.
    const periodDays = input.period === '7d' ? 7 : input.period === '90d' ? 90 : 30;
    const end = new Date();
    end.setUTCHours(0, 0, 0, 0);
    end.setUTCDate(end.getUTCDate() + 1); // exclusive = tomorrow 00:00 UTC
    const start = new Date(end);
    start.setUTCDate(start.getUTCDate() - periodDays);
    const prevEnd = new Date(start);
    const prevStart = new Date(start);
    prevStart.setUTCDate(prevStart.getUTCDate() - periodDays);
    return { start, end, prevStart, prevEnd, days: periodDays };
  }

  // GET /sellers/:sellerId/analytics — seller performance dashboard data
  app.get('/sellers/:sellerId/analytics', async (request, reply) => {
    if (!request.authUser) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }

    const { sellerId } = sellerIdParamsSchema.parse(request.params);

    if (request.authUser.userId !== sellerId) {
      reply.code(403);
      return { ok: false, error: 'You can only view your own analytics' };
    }

    const querySchema = z.object({
      period: z.enum(['7d', '30d', '90d']).optional(),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    }).refine(
      (data) => !!data.period || (!!data.startDate && !!data.endDate),
      'Either period or both startDate and endDate are required'
    );
    const query = querySchema.parse(request.query);
    const range = query.period
      ? resolveAnalyticsPeriod({ period: query.period })
      : resolveAnalyticsPeriod({ startDate: query.startDate!, endDate: query.endDate! });
    const { start, end, prevStart, prevEnd, days: periodDays } = range;

    // ── Parallel query block ──────────────────────────────────────────
    // All queries are independent — run them concurrently to eliminate
    // the sequential waterfall.
    //
    // Engagement metrics come from the `interactions` table (migration 001 +
    // vocabulary expansion in 143), NOT from non-existent denormalized counter
    // columns. Views = action IN ('view', 'qualified_detail_view'); likes =
    // action = 'wishlist'; saves = action = 'save'. All are period-scoped
    // via interactions.created_at.
    //
    // In addition to the current-period queries, we run matching previous-
    // period queries (engagement + orders) for the comparison field, daily
    // trend series (current + previous) for the trend chart, and a funnel
    // query (impressions → views → saves → offers → purchases).
    // recommendation_impressions is optional (migration 077) — when absent
    // the funnel reports impressions: null rather than failing the request.
    const impressionsTableCheck = await readDb.query<{ exists: boolean }>(
      `SELECT to_regclass('public.recommendation_impressions') IS NOT NULL AS exists`
    );
    const hasImpressionsTable = impressionsTableCheck.rows[0]?.exists === true;

    // interactions.source is optional (migration 407) — a database that has
    // not run the migration yet reports trafficBySource: null rather than a
    // SQL error. Historical rows keep NULL source and are never backfilled;
    // readers label pre-migration coverage instead of guessing it.
    const sourceColumnCheck = await readDb.query<{ exists: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'interactions' AND column_name = 'source'
       ) AS exists`
    );
    const hasSourceColumn = sourceColumnCheck.rows[0]?.exists === true;

    // Ledger tables gate two things: the period-level net-sales figure and
    // the daily trend's metric. Checked before the batch so the trend
    // queries can select their variant inside it — the trend must never
    // reference ledger tables that may not exist.
    const ledgerCheck = await readDb.query<{ exists: boolean }>(
      `SELECT to_regclass('public.ledger_accounts') IS NOT NULL
        AND to_regclass('public.ledger_entries') IS NOT NULL AS exists`
    );
    const hasLedger = ledgerCheck.rows[0]?.exists === true;

    // 7/8. Daily trend SQL — run once per period window below (the current
    //    and previous series are disjoint: the previous window ends one day
    //    before the current one starts). The series is NET when the ledger
    //    tables exist: per-day gross minus per-day refunds minus per-day
    //    platform fees.
    //
    //    Anchoring decision (the invariant this preserves): refunds and fees
    //    bucket on ledger_entries.created_at — the same anchor the
    //    period-level net figure uses (the refunds/fees queries after the
    //    batch filter created_at over the same window) — while gross buckets
    //    on orders.paid_at, exactly as the gross variant and the revenue
    //    query do. Every row in the window lands on one generated day, so
    //    the daily net series sums to the hero net-sales figure for the same
    //    period. Day bucketing uses this file's existing
    //    date_trunc('day', …) convention on both sides.
    //
    //    Refunds and fees reuse the period-level filters verbatim — the
    //    seller_payable account, source_type/direction (and line_type for
    //    fees) — so the daily netting cannot drift from the hero figure.
    //    A day whose refunds exceed its gross stays negative on the wire;
    //    the client renders it below the zero line, never clamped to a
    //    fabricated zero.
    //
    //    When the ledger is absent the series stays gross and the metric
    //    label stays 'revenue' — a silent net mislabel is the failure this
    //    branch prevents.
    const dailyTrendSql = hasLedger
      ? `
        WITH date_range AS (
          SELECT generate_series(
            $2::date,
            -- NOTE: $3 must be cast to date BEFORE subtracting. An untyped
            -- parameter in (param - interval) resolves to interval - interval
            -- (Postgres prefers the known operand's type), and interval::date
            -- does not exist → error 42846. $3 is the exclusive end bound,
            -- so $3::date - 1 day is the last included calendar day.
            ($3::date - '1 day'::interval)::date,
            '1 day'::interval
          )::date AS d
        ),
        gross AS (
          SELECT date_trunc('day', o.paid_at)::date AS d,
                 SUM(o.subtotal_gbp) * 100 AS value
          FROM orders o
          WHERE o.seller_id = $1
            AND o.status IN ('paid', 'shipped', 'delivered', 'completed')
            AND o.paid_at IS NOT NULL
            AND o.paid_at >= $2 AND o.paid_at < $3
          GROUP BY 1
        ),
        refunds AS (
          SELECT date_trunc('day', le.created_at)::date AS d,
                 SUM(le.amount_gbp) * 100 AS value
          FROM ledger_entries le
          WHERE le.account_id = (
            SELECT id FROM ledger_accounts
            WHERE owner_type = 'user' AND owner_id = $1 AND account_code = 'seller_payable'
            LIMIT 1
          )
            AND le.source_type = 'refund'
            AND le.direction = 'debit'
            AND le.created_at >= $2 AND le.created_at < $3
          GROUP BY 1
        ),
        fees AS (
          SELECT date_trunc('day', le.created_at)::date AS d,
                 SUM(le.amount_gbp) * 100 AS value
          FROM ledger_entries le
          WHERE le.account_id = (
            SELECT id FROM ledger_accounts
            WHERE owner_type = 'user' AND owner_id = $1 AND account_code = 'seller_payable'
            LIMIT 1
          )
            AND le.source_type = 'order_payment'
            AND le.direction = 'debit'
            AND le.line_type = 'platform_fee'
            AND le.created_at >= $2 AND le.created_at < $3
          GROUP BY 1
        )
        SELECT dr.d::text AS date,
               (COALESCE(g.value, 0) - COALESCE(r.value, 0) - COALESCE(f.value, 0))::bigint AS value
        FROM date_range dr
        LEFT JOIN gross g ON g.d = dr.d
        LEFT JOIN refunds r ON r.d = dr.d
        LEFT JOIN fees f ON f.d = dr.d
        ORDER BY dr.d
      `
      : `
        WITH date_range AS (
          SELECT generate_series(
            $2::date,
            ($3::date - '1 day'::interval)::date,
            '1 day'::interval
          )::date AS d
        )
        SELECT dr.d::text AS date,
               COALESCE(SUM(o.subtotal_gbp) * 100, 0)::bigint AS value
        FROM date_range dr
        LEFT JOIN orders o ON date_trunc('day', o.paid_at)::date = dr.d
          AND o.seller_id = $1
          AND o.status IN ('paid', 'shipped', 'delivered', 'completed')
          AND o.paid_at IS NOT NULL
          AND o.paid_at >= $2 AND o.paid_at < $3
        GROUP BY dr.d
        ORDER BY dr.d
      `;

    const [
      engagementResult,
      ordersResult,
      reviewsResult,
      trustResult,
      prevEngagementResult,
      prevOrdersResult,
      trendCurrentResult,
      trendPrevResult,
      funnelResult,
      followersResult,
    ] = await Promise.all([
      // 1. Listing inventory count + period-scoped engagement from interactions
      readDb.query<{
        total_listings: string | number;
        active_listings: string | number;
        total_views: string | number;
        total_likes: string | number;
        total_saves: string | number;
      }>(
        `
          SELECT
            COUNT(DISTINCT l.id) AS total_listings,
            COUNT(DISTINCT l.id) FILTER (WHERE l.status = 'active') AS active_listings,
            COUNT(i.id) FILTER (WHERE i.action IN ('view', 'qualified_detail_view')) AS total_views,
            COUNT(i.id) FILTER (WHERE i.action = 'wishlist') AS total_likes,
            COUNT(i.id) FILTER (WHERE i.action = 'save') AS total_saves
          FROM listings l
          LEFT JOIN interactions i ON i.listing_id = l.id
            AND i.created_at >= $2 AND i.created_at < $3
          WHERE l.seller_id = $1 AND l.status != 'deleted'
        `,
        [sellerId, start, end]
      ),
      // 2. Revenue and items sold from settled order facts (migration 076).
      //    paid_at is the authoritative sale timestamp.
      readDb.query<{
        items_sold: string | number;
        revenue_gbp_minor: string | number;
        repeat_orders: string | number;
      }>(
        `
          SELECT
            COUNT(*) AS items_sold,
            COALESCE(SUM(subtotal_gbp) * 100, 0)::bigint AS revenue_gbp_minor,
            COUNT(*) FILTER (
              WHERE buyer_id IN (
                SELECT o2.buyer_id FROM orders o2
                WHERE o2.seller_id = $1 AND o2.status IN ('paid', 'shipped', 'delivered', 'completed')
                GROUP BY o2.buyer_id HAVING COUNT(*) > 1
              )
            ) AS repeat_orders
          FROM orders
          WHERE seller_id = $1
            AND status IN ('paid', 'shipped', 'delivered', 'completed')
            AND paid_at IS NOT NULL
            AND paid_at >= $2 AND paid_at < $3
        `,
        [sellerId, start, end]
      ),
      // 3. Reviews for the period
      readDb.query<{
        avg_rating: string | number | null;
        review_count: string | number;
      }>(
        `
          SELECT AVG(r.rating) AS avg_rating, COUNT(r.id) AS review_count
          FROM order_reviews r
          WHERE r.seller_id = $1 AND r.created_at >= $2 AND r.created_at < $3
        `,
        [sellerId, start, end]
      ),
      // 4. Trust projection (response rate, dispatch time)
      readDb.query<{
        response_rate: string | number | null;
        ship_within_days: number | null;
        total_sales: string | number | null;
        positive_rating_pct: string | number | null;
      }>(
        `SELECT response_rate, ship_within_days, total_sales, positive_rating_pct
         FROM seller_trust WHERE user_id = $1 LIMIT 1`,
        [sellerId]
      ),
      // 5. Previous-period engagement (for comparison)
      readDb.query<{
        total_views: string | number;
        total_likes: string | number;
        total_saves: string | number;
      }>(
        `
          SELECT
            COUNT(i.id) FILTER (WHERE i.action IN ('view', 'qualified_detail_view')) AS total_views,
            COUNT(i.id) FILTER (WHERE i.action = 'wishlist') AS total_likes,
            COUNT(i.id) FILTER (WHERE i.action = 'save') AS total_saves
          FROM listings l
          LEFT JOIN interactions i ON i.listing_id = l.id
            AND i.created_at >= $2 AND i.created_at < $3
          WHERE l.seller_id = $1
        `,
        [sellerId, prevStart, prevEnd]
      ),
      // 6. Previous-period orders (for comparison)
      readDb.query<{
        items_sold: string | number;
        revenue_gbp_minor: string | number;
      }>(
        `
          SELECT
            COUNT(*) AS items_sold,
            COALESCE(SUM(subtotal_gbp) * 100, 0)::bigint AS revenue_gbp_minor
          FROM orders
          WHERE seller_id = $1
            AND status IN ('paid', 'shipped', 'delivered', 'completed')
            AND paid_at IS NOT NULL
            AND paid_at >= $2 AND paid_at < $3
        `,
        [sellerId, prevStart, prevEnd]
      ),
      // 7. Daily trend — current period (net or gross per dailyTrendSql).
      readDb.query<{ date: string; value: string | number }>(
        dailyTrendSql,
        [sellerId, start, end]
      ),
      // 8. Daily trend — previous period. Upper bound is exclusive: the
      //    series ends one day BEFORE the current period starts, so the two
      //    series are disjoint.
      readDb.query<{ date: string; value: string | number }>(
        dailyTrendSql,
        [sellerId, prevStart, prevEnd]
      ),
      // 9. Conversion funnel — impressions, views, saves, offers, inquiries,
      //    purchases. Each stage is an independent scalar subquery: joining
      //    interactions, orders and impressions in one FROM cross-multiplies
      //    rows and inflates every stage by the sibling join's cardinality.
      //
      //    Impressions come from recommendation_impressions (the only table
      //    that records surfaced listings) — interactions has no 'impression'
      //    action. recommendation_views is the CTR NUMERATOR: views by a
      //    viewer who was served that same listing via recommendations in
      //    the same window (an EXISTS attribution on user+listing). It keeps
      //    CTR a single population — surfaced listings ÷ impressions of
      //    surfaced listings — where the old all-views ÷ impressions ratio
      //    mixed populations that do not nest. Anonymous views (NULL user_id)
      //    never attribute: NULL = NULL matches nothing, so they stay out of
      //    the numerator rather than being guessed in.
      //
      //    Offers read listing_offers (the table the offer routes actually
      //    write) restricted to buyer-initiated rows: offered_by_user_id =
      //    buyer_id excludes the seller's offer-to-likers fan-out, which
      //    writes offers on the seller's behalf. The previous read counted
      //    interactions.action = 'offer_submitted' — an action no write path
      //    in the repository emits, so the stage was structurally always 0.
      //
      //    Inquiries are buyer-initiated listing-linked DMs (chat is a core
      //    surface; POST /chat/dm writes the conversation, its members and
      //    the item link). owner_id <> seller excludes seller-authored
      //    outreach; the members join keeps only conversations the seller
      //    actually participates in. Aggregate counts only — no identities.
      //
      //    The mid-funnel interaction actions the analytics vocabulary
      //    allows (message_seller_started, add_to_basket, checkout_started,
      //    offer_started) have NO write path in the repository — nothing
      //    emits them into interactions — so no stage reads them; a stage
      //    backed by no rows would render a fabricated zero (§11).
      readDb.query<{
        impressions: string | number | null;
        recommendation_views: string | number | null;
        views: string | number;
        saves: string | number;
        offers: string | number;
        inquiries: string | number;
        purchases: string | number;
      }>(
        `
          SELECT
            ${hasImpressionsTable
              ? `(SELECT COUNT(*)
                   FROM recommendation_impressions ri
                   JOIN listings li ON li.id = ri.listing_id
                  WHERE li.seller_id = $1
                    AND ri.created_at >= $2 AND ri.created_at < $3)`
              : 'NULL'} AS impressions,
            ${hasImpressionsTable
              ? `(SELECT COUNT(*)
                   FROM interactions i
                   JOIN listings li ON li.id = i.listing_id
                  WHERE li.seller_id = $1 AND li.status != 'deleted'
                    AND i.action IN ('view', 'qualified_detail_view')
                    AND i.created_at >= $2 AND i.created_at < $3
                    AND EXISTS (
                      SELECT 1 FROM recommendation_impressions ri
                       WHERE ri.user_id = i.user_id
                         AND ri.listing_id = i.listing_id
                         AND ri.created_at >= $2 AND ri.created_at < $3
                    ))`
              : 'NULL'} AS recommendation_views,
            (SELECT COUNT(*)
               FROM interactions i
               JOIN listings li ON li.id = i.listing_id
              WHERE li.seller_id = $1 AND li.status != 'deleted'
                AND i.action IN ('view', 'qualified_detail_view')
                AND i.created_at >= $2 AND i.created_at < $3) AS views,
            (SELECT COUNT(*)
               FROM interactions i
               JOIN listings li ON li.id = i.listing_id
              WHERE li.seller_id = $1 AND li.status != 'deleted'
                AND i.action = 'save'
                AND i.created_at >= $2 AND i.created_at < $3) AS saves,
            (SELECT COUNT(*)
               FROM listing_offers lo
              WHERE lo.seller_id = $1
                AND lo.offered_by_user_id = lo.buyer_id
                AND lo.created_at >= $2 AND lo.created_at < $3) AS offers,
            (SELECT COUNT(*)
               FROM chat_conversations c
               JOIN chat_members cm ON cm.conversation_id = c.id AND cm.user_id = $1
               JOIN listings li ON li.id = c.item_id
              WHERE li.seller_id = $1 AND li.status != 'deleted'
                AND c.type = 'dm'
                AND c.owner_id <> $1
                AND c.created_at >= $2 AND c.created_at < $3) AS inquiries,
            (SELECT COUNT(*)
               FROM orders o
              WHERE o.seller_id = $1
                AND o.status IN ('paid', 'shipped', 'delivered', 'completed')
                AND o.paid_at IS NOT NULL
                AND o.paid_at >= $2 AND o.paid_at < $3) AS purchases
        `,
        [sellerId, start, end]
      ),
      // 10. Followers — aggregate counts only, never identities. `total` is
      //     the current follower count (user_follows rows are deleted on
      //     unfollow, so a window-end snapshot is not reconstructible — the
      //     honest available figure is "now"). `gained` is in-window
      //     created_at. `lost` is NOT computed here: the unfollow_seller
      //     interaction vocabulary row exists but no write path emits it,
      //     and interactions.listing_id is NOT NULL — the table structurally
      //     cannot represent a seller-targeted event. It stays null and the
      //     UI suppresses it rather than asserting a number (§11).
      readDb.query<{
        total: string | number;
        gained: string | number;
      }>(
        `
          SELECT
            (SELECT COUNT(*) FROM user_follows WHERE following_id = $1) AS total,
            (SELECT COUNT(*) FROM user_follows
              WHERE following_id = $1
                AND created_at >= $2 AND created_at < $3) AS gained
        `,
        [sellerId, start, end]
      ),
    ]);

    // 11. Ledger refunds/fees — the schema check ran before the batch (the
    //     trend queries need it to pick their variant). When ledger tables
    //     are absent, completeness is 'partial' and these remain null.
    let refundsGbpMinor: number | null = null;
    let feesGbpMinor: number | null = null;
    let prevRefundsGbpMinor: number | null = null;
    let prevFeesGbpMinor: number | null = null;
    let completeness: 'complete' | 'partial' = hasLedger ? 'complete' : 'partial';
    if (hasLedger) {
      const [refundsResult, feesResult, prevRefundsResult, prevFeesResult] = await Promise.all([
        readDb.query<{ refunds: string | null }>(
          `
            SELECT COALESCE(SUM(amount_gbp) * 100, 0)::bigint AS refunds
            FROM ledger_entries
            WHERE account_id = (
              SELECT id FROM ledger_accounts
              WHERE owner_type = 'user' AND owner_id = $1 AND account_code = 'seller_payable'
              LIMIT 1
            )
            AND source_type = 'refund'
            AND direction = 'debit'
            AND created_at >= $2 AND created_at < $3
          `,
          [sellerId, start, end]
        ),
        readDb.query<{ fees: string | null }>(
          `
            SELECT COALESCE(SUM(amount_gbp) * 100, 0)::bigint AS fees
            FROM ledger_entries
            WHERE account_id = (
              SELECT id FROM ledger_accounts
              WHERE owner_type = 'user' AND owner_id = $1 AND account_code = 'seller_payable'
              LIMIT 1
            )
            AND source_type = 'order_payment'
            AND direction = 'debit'
            AND line_type = 'platform_fee'
            AND created_at >= $2 AND created_at < $3
          `,
          [sellerId, start, end]
        ),
        // Previous-period refunds (same account, shifted time window)
        readDb.query<{ refunds: string | null }>(
          `
            SELECT COALESCE(SUM(amount_gbp) * 100, 0)::bigint AS refunds
            FROM ledger_entries
            WHERE account_id = (
              SELECT id FROM ledger_accounts
              WHERE owner_type = 'user' AND owner_id = $1 AND account_code = 'seller_payable'
              LIMIT 1
            )
            AND source_type = 'refund'
            AND direction = 'debit'
            AND created_at >= $2 AND created_at < $3
          `,
          [sellerId, prevStart, prevEnd]
        ),
        // Previous-period fees (same account, shifted time window)
        readDb.query<{ fees: string | null }>(
          `
            SELECT COALESCE(SUM(amount_gbp) * 100, 0)::bigint AS fees
            FROM ledger_entries
            WHERE account_id = (
              SELECT id FROM ledger_accounts
              WHERE owner_type = 'user' AND owner_id = $1 AND account_code = 'seller_payable'
              LIMIT 1
            )
            AND source_type = 'order_payment'
            AND direction = 'debit'
            AND line_type = 'platform_fee'
            AND created_at >= $2 AND created_at < $3
          `,
          [sellerId, prevStart, prevEnd]
        ),
      ]);
      refundsGbpMinor = Number(refundsResult.rows[0]?.refunds ?? 0);
      feesGbpMinor = Number(feesResult.rows[0]?.fees ?? 0);
      prevRefundsGbpMinor = Number(prevRefundsResult.rows[0]?.refunds ?? 0);
      prevFeesGbpMinor = Number(prevFeesResult.rows[0]?.fees ?? 0);
    }

    // ── Traffic-source breakdown (conditional on migration 407) ───────
    // Runs after the main batch because the queries reference
    // interactions.source, which only exists once the migration has run.
    // Sources with no rows in either period are omitted (fail-closed — a
    // zero row would be a fabricated measurement). NULL-source rows are
    // counted, never bucketed into a guessed source.
    let trafficCurrentRows: Array<{ source: string; views: number }> = [];
    let trafficPrevRows: Array<{ source: string; views: number }> = [];
    let sourceTrackingStartedAt: Date | null = null;
    if (hasSourceColumn) {
      const [trafficCurrentResult, trafficPrevResult, sourceTrackingResult] = await Promise.all([
        readDb.query<{ source: string; views: string | number }>(
          `
            SELECT i.source::text AS source, COUNT(*)::bigint AS views
            FROM interactions i
            JOIN listings li ON li.id = i.listing_id
            WHERE li.seller_id = $1 AND li.status != 'deleted'
              AND i.action IN ('view', 'qualified_detail_view')
              AND i.created_at >= $2 AND i.created_at < $3
              AND i.source IS NOT NULL
            GROUP BY i.source
          `,
          [sellerId, start, end]
        ),
        readDb.query<{ source: string; views: string | number }>(
          `
            SELECT i.source::text AS source, COUNT(*)::bigint AS views
            FROM interactions i
            JOIN listings li ON li.id = i.listing_id
            WHERE li.seller_id = $1 AND li.status != 'deleted'
              AND i.action IN ('view', 'qualified_detail_view')
              AND i.created_at >= $2 AND i.created_at < $3
              AND i.source IS NOT NULL
            GROUP BY i.source
          `,
          [sellerId, prevStart, prevEnd]
        ),
        // When source tracking began on this database. The previous period
        // is only comparable when it starts at or after this instant —
        // earlier periods hold rows whose source was never recorded, and
        // their per-source counts must not drive a growth delta.
        readDb.query<{ applied_at: Date | string }>(
          `SELECT applied_at FROM schema_migrations
            WHERE name = '407_interactions_source.sql' LIMIT 1`
        ),
      ]);
      trafficCurrentRows = trafficCurrentResult.rows.map((r) => ({ source: r.source, views: Number(r.views ?? 0) }));
      trafficPrevRows = trafficPrevResult.rows.map((r) => ({ source: r.source, views: Number(r.views ?? 0) }));
      const appliedAt = sourceTrackingResult.rows[0]?.applied_at;
      sourceTrackingStartedAt = appliedAt ? new Date(appliedAt) : null;
    }

    const row = engagementResult.rows[0] ?? {};
    const orders = ordersResult.rows[0] ?? {};
    const reviews = reviewsResult.rows[0] ?? {};
    const trust = trustResult.rows[0] ?? {};
    const prevEngagement = prevEngagementResult.rows[0] ?? {};
    const prevOrders = prevOrdersResult.rows[0] ?? {};
    const funnel = funnelResult.rows[0] ?? {};
    const followers = followersResult.rows[0] ?? {};

    const revenueGbpMinor = Number(orders.revenue_gbp_minor ?? 0);
    const netSalesGbpMinor =
      refundsGbpMinor !== null && feesGbpMinor !== null
        ? revenueGbpMinor - refundsGbpMinor - feesGbpMinor
        : null;

    // ── Comparison (previous equal period) ────────────────────────────
    // The previous period is always complete (it's entirely in the past).
    const prevRevenueGbpMinor = Number(prevOrders.revenue_gbp_minor ?? 0);
    const prevNetSalesGbpMinor =
      prevRefundsGbpMinor !== null && prevFeesGbpMinor !== null
        ? prevRevenueGbpMinor - prevRefundsGbpMinor - prevFeesGbpMinor
        : null;
    const comparison = {
      revenueGbpMinor: prevRevenueGbpMinor,
      netSalesGbpMinor: prevNetSalesGbpMinor,
      itemsSold: Number(prevOrders.items_sold ?? 0),
      totalViews: Number(prevEngagement.total_views ?? 0),
      totalLikes: Number(prevEngagement.total_likes ?? 0),
      totalSaves: Number(prevEngagement.total_saves ?? 0),
      complete: prevNetSalesGbpMinor !== null,
    };

    // ── Trend (daily series, current + previous) ──────────────────────
    // metric is 'netSales' exactly when the series values are net of
    // refunds and fees (ledger tables present — see the trend queries); it
    // stays 'revenue' (gross) on the fallback so the client can label the
    // chart from the payload instead of guessing. Invariant: with the
    // ledger present, the daily net series sums to netSalesGbpMinor for
    // the same period (locked in sellerAnalyticsNetTrend.test.ts).
    const trend = {
      metric: (hasLedger ? 'netSales' : 'revenue') as 'netSales' | 'revenue',
      current: trendCurrentResult.rows.map((r) => ({
        date: r.date,
        value: Number(r.value ?? 0),
      })),
      previous: trendPrevResult.rows.map((r) => ({
        date: r.date,
        value: Number(r.value ?? 0),
      })),
    };

    // ── Conversion funnel ─────────────────────────────────────────────
    const funnelData = {
      // null when recommendation_impressions is absent — the client renders
      // the stage as unavailable rather than a fabricated zero.
      impressions: funnel.impressions === null ? null : Number(funnel.impressions ?? 0),
      // CTR numerator: views of recommendation-surfaced listings. Same null
      // rule as impressions — without the impressions table neither side of
      // the ratio exists, so the client suppresses the CTR row.
      recommendationViews:
        funnel.recommendation_views === null ? null : Number(funnel.recommendation_views ?? 0),
      views: Number(funnel.views ?? 0),
      saves: Number(funnel.saves ?? 0),
      offers: Number(funnel.offers ?? 0),
      purchases: Number(funnel.purchases ?? 0),
    };

    // ── Followers (aggregate counts only — never identities) ──────────
    // `lost` stays null: no write path emits unfollow_seller interactions
    // and interactions.listing_id is NOT NULL, so seller-targeted loss is
    // not reconstructible. A null renders as suppressed, never as zero.
    const followersData = {
      total: Number(followers.total ?? 0),
      gained: Number(followers.gained ?? 0),
      lost: null,
    };

    // ── Traffic by source ──────────────────────────────────────────────
    // null when the source column is absent (migration pending). Sources
    // carry rows in the current OR previous period; the client renders only
    // those with current views. `unsourcedViews` is the current-period view
    // total with NULL source — the honest coverage label for pre-migration
    // rows and clients predating capture, never backfilled into a bucket.
    let trafficBySource: {
      sources: Array<{ source: TrafficSource; views: number; previousViews: number }>;
      previousPeriodTracked: boolean;
      unsourcedViews: number;
    } | null = null;
    if (hasSourceColumn) {
      const prevBySource = new Map(trafficPrevRows.map((r) => [r.source, r.views]));
      const sources = TRAFFIC_SOURCES.map((source) => ({
        source,
        views: trafficCurrentRows.find((r) => r.source === source)?.views ?? 0,
        previousViews: prevBySource.get(source) ?? 0,
      })).filter((row) => row.views > 0 || row.previousViews > 0);
      const sourcedViews = trafficCurrentRows.reduce((sum, r) => sum + r.views, 0);
      const totalCurrentViews = Number(row.total_views ?? 0);
      trafficBySource = {
        sources,
        // The previous period is comparable only when it lies entirely at
        // or after the instant source tracking began on this database.
        previousPeriodTracked:
          sourceTrackingStartedAt !== null && prevStart.getTime() >= sourceTrackingStartedAt.getTime(),
        // totalViews and the per-source counts share one population (view +
        // qualified_detail_view on non-deleted listings, in-window), so the
        // difference is exactly the NULL-source remainder.
        unsourcedViews: Math.max(0, totalCurrentViews - sourcedViews),
      };
    }

    // ── Category benchmark — "how you compare" (Item 8) ─────────────────
    // Runs after the main batch: the dominant-category read is cheap, and
    // the two benchmark aggregates only run when a category exists. The
    // window is fixed at 90 days for both sides (see projectCategoryBenchmark)
    // — the seller's selected period does not move it. The marketplace
    // queries select counts, distinct listings and a percentile only: no
    // seller identity column, so none can leave the route.
    let categoryBenchmark: CategoryBenchmark | null = null;
    const dominantCategoryResult = await readDb.query<{ category: string }>(
      `SELECT l.category AS category
       FROM listings l
       WHERE l.seller_id = $1
         AND l.status NOT IN ('draft', 'deleted')
         AND l.category IS NOT NULL
       GROUP BY l.category
       ORDER BY COUNT(*) DESC, l.category ASC
       LIMIT 1`,
      [sellerId]
    );
    const dominantCategory = dominantCategoryResult.rows[0]?.category ?? null;
    if (dominantCategory) {
      // Anchored like the endpoint's own periods: ends tomorrow 00:00 UTC
      // (exclusive), starts WINDOW_DAYS earlier.
      const benchmarkEnd = new Date();
      benchmarkEnd.setUTCHours(0, 0, 0, 0);
      benchmarkEnd.setUTCDate(benchmarkEnd.getUTCDate() + 1);
      const benchmarkStart = new Date(benchmarkEnd);
      benchmarkStart.setUTCDate(
        benchmarkStart.getUTCDate() - CATEGORY_BENCHMARK_WINDOW_DAYS,
      );

      const [marketResult, sellerBenchResult] = await Promise.all([
        // Marketplace side — every seller's settled orders in the category.
        readDb.query<{
          sold_orders: string;
          sold_listings: string;
          median_price_gbp: string | number | null;
        }>(
          `SELECT
             COUNT(*)::text AS sold_orders,
             COUNT(DISTINCT o.listing_id)::text AS sold_listings,
             percentile_cont(0.5) WITHIN GROUP (ORDER BY o.subtotal_gbp)::numeric(12,2) AS median_price_gbp
           FROM orders o
           JOIN listings l ON l.id = o.listing_id
           WHERE o.status IN ('paid', 'shipped', 'delivered', 'completed')
             AND o.paid_at >= $1 AND o.paid_at < $2
             AND LOWER(l.category) = LOWER($3)`,
          [benchmarkStart, benchmarkEnd, dominantCategory]
        ),
        // The seller's own side — same window, same category match.
        readDb.query<{
          sold_orders: string;
          sold_listings: string;
          median_price_gbp: string | number | null;
        }>(
          `SELECT
             COUNT(*)::text AS sold_orders,
             COUNT(DISTINCT o.listing_id)::text AS sold_listings,
             percentile_cont(0.5) WITHIN GROUP (ORDER BY o.subtotal_gbp)::numeric(12,2) AS median_price_gbp
           FROM orders o
           JOIN listings l ON l.id = o.listing_id
           WHERE o.seller_id = $1
             AND o.status IN ('paid', 'shipped', 'delivered', 'completed')
             AND o.paid_at >= $2 AND o.paid_at < $3
             AND LOWER(l.category) = LOWER($4)`,
          [sellerId, benchmarkStart, benchmarkEnd, dominantCategory]
        ),
      ]);

      const toMinor = (gbp: string | number | null): number | null =>
        gbp == null ? null : Math.round(Number(gbp) * 100);
      const market = marketResult.rows[0];
      const sellerSide = sellerBenchResult.rows[0];
      categoryBenchmark = projectCategoryBenchmark({
        category: dominantCategory,
        marketplace: {
          soldOrders: Number(market?.sold_orders ?? 0),
          soldListings: Number(market?.sold_listings ?? 0),
          medianPriceGbpMinor: toMinor(market?.median_price_gbp ?? null),
        },
        seller: {
          soldOrders: Number(sellerSide?.sold_orders ?? 0),
          soldListings: Number(sellerSide?.sold_listings ?? 0),
          medianPriceGbpMinor: toMinor(sellerSide?.median_price_gbp ?? null),
        },
      });
    }

    return {
      ok: true,
      analytics: {
        totalListings: Number(row.total_listings ?? 0),
        activeListings: Number(row.active_listings ?? 0),
        totalViews: Number(row.total_views ?? 0),
        totalLikes: Number(row.total_likes ?? 0),
        totalSaves: Number(row.total_saves ?? 0),
        itemsSold: Number(orders.items_sold ?? 0),
        revenueGbpMinor,
        refundsGbpMinor,
        feesGbpMinor,
        netSalesGbpMinor,
        aovGbpMinor: Number(orders.items_sold ?? 0) > 0 ? Math.round(revenueGbpMinor / Number(orders.items_sold)) : null,
        repeatBuyerPct: Number(orders.items_sold ?? 0) > 0 ? Math.min(100, Math.round((Number(orders.repeat_orders ?? 0) / Number(orders.items_sold)) * 100)) : 0,
        completeness,
        avgRating: reviews.avg_rating ? Number(reviews.avg_rating) : null,
        reviewCount: Number(reviews.review_count ?? 0),
        responseRate: trust.response_rate ? Number(trust.response_rate) : null,
        shipWithinDays: trust.ship_within_days ?? null,
        totalSales: trust.total_sales ? Number(trust.total_sales) : null,
        positiveRatingPct: trust.positive_rating_pct ? Number(trust.positive_rating_pct) : null,
        period: query.period,
        comparison,
        trend,
        funnel: funnelData,
        followers: followersData,
        // Mid-funnel buyer engagement: listing-linked DMs a buyer started
        // with this seller in the window (chat_conversations is the table
        // the message-seller flow actually writes — see the funnel query
        // comment for why no interactions-based stage reads these).
        inquiries: Number(funnel.inquiries ?? 0),
        trafficBySource,
        // Store-level category positioning. Null when the seller has no
        // categorised real inventory, or the category's marketplace sample
        // is below the anonymity floor — the row renders nothing rather
        // than a benchmark made of noise.
        categoryBenchmark,
      },
    };
  });

  // GET /sellers/:sellerId/analytics/top-performers — top performing listings
  app.get('/sellers/:sellerId/analytics/top-performers', async (request, reply) => {
    if (!request.authUser) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }

    const { sellerId } = sellerIdParamsSchema.parse(request.params);

    if (request.authUser.userId !== sellerId) {
      reply.code(403);
      return { ok: false, error: 'You can only view your own analytics' };
    }

    const querySchema = z.object({
      limit: z.coerce.number().int().min(1).max(50).default(10),
      period: z.enum(['7d', '30d', '90d']).optional(),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    }).refine(
      (data) => !!data.period || (!!data.startDate && !!data.endDate),
      'Either period or both startDate and endDate are required'
    );
    const query = querySchema.parse(request.query);
    const { limit } = query;
    const range = query.period
      ? resolveAnalyticsPeriod({ period: query.period })
      : resolveAnalyticsPeriod({ startDate: query.startDate!, endDate: query.endDate! });
    const { start, end } = range;

    // ── Top performers from real interaction counts ──────────────────
    // Aggregates views (view + qualified_detail_view), likes (wishlist),
    // and saves (save) from the interactions table, joined to the seller's
    // listings scoped by the requested period. The engagement score weights
    // saves > likes > views to reflect intent strength.
    const result = await readDb.query<{
      id: string;
      title: string;
      price_gbp: string | number;
      views_count: string | number;
      likes_count: string | number;
      saved_count: string | number;
      status: string;
      created_at: string;
    }>(
      `
        SELECT
          l.id, l.title, l.price_gbp, l.status, l.created_at,
          COUNT(i.id) FILTER (WHERE i.action IN ('view', 'qualified_detail_view')) AS views_count,
          COUNT(i.id) FILTER (WHERE i.action = 'wishlist') AS likes_count,
          COUNT(i.id) FILTER (WHERE i.action = 'save') AS saved_count
        FROM listings l
        LEFT JOIN interactions i ON i.listing_id = l.id AND i.created_at >= $3 AND i.created_at < $4
        WHERE l.seller_id = $1
        GROUP BY l.id, l.title, l.price_gbp, l.status, l.created_at
        ORDER BY (
          COUNT(i.id) FILTER (WHERE i.action IN ('view', 'qualified_detail_view'))
          + COUNT(i.id) FILTER (WHERE i.action = 'wishlist') * 3
          + COUNT(i.id) FILTER (WHERE i.action = 'save') * 5
        ) DESC
        LIMIT $2
      `,
      [sellerId, limit, start, end]
    );

    return {
      ok: true,
      items: result.rows.map((row) => {
        const views = Number(row.views_count ?? 0);
        const likes = Number(row.likes_count ?? 0);
        const saves = Number(row.saved_count ?? 0);
        return {
          id: row.id,
          title: row.title,
          priceGbpMinor: Math.round(Number(row.price_gbp) * 100),
          viewsCount: views,
          likesCount: likes,
          savedCount: saves,
          status: row.status,
          createdAt: row.created_at,
          engagementScore: views + likes * 3 + saves * 5,
        };
      }),
    };
  });

  // GET /sellers/:sellerId/analytics/daily — real zero-filled daily breakdown (views, likes, saves, sales)
  app.get('/sellers/:sellerId/analytics/daily', async (request, reply) => {
    if (!request.authUser) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }

    const { sellerId } = sellerIdParamsSchema.parse(request.params);
    if (request.authUser.userId !== sellerId) {
      reply.code(403);
      return { ok: false, error: 'You can only view your own analytics' };
    }

    const querySchema = z.object({
      period: z.enum(['7d', '30d', '90d']).optional(),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    }).refine(
      (data) => !!data.period || (!!data.startDate && !!data.endDate),
      'Either period or both startDate and endDate are required'
    );
    const query = querySchema.parse(request.query);
    const range = query.period
      ? resolveAnalyticsPeriod({ period: query.period })
      : resolveAnalyticsPeriod({ startDate: query.startDate!, endDate: query.endDate! });
    const { start, end } = range;

    // Zero-filled generate_series joined with interactions and orders
    const result = await readDb.query<{
      date: string;
      views: string | number;
      likes: string | number;
      saves: string | number;
      sales: string | number;
    }>(
      `
        WITH date_range AS (
          SELECT generate_series(
            $2::date,
            -- NOTE: $3 must be cast to date BEFORE subtracting. An untyped
            -- parameter in (param - interval) resolves to interval - interval
            -- (Postgres prefers the known operand's type), and interval::date
            -- does not exist → error 42846. $3 is the exclusive end bound,
            -- so $3::date - 1 day is the last included calendar day.
            ($3::date - '1 day'::interval)::date,
            '1 day'::interval
          )::date AS d
        ),
        daily_interactions AS (
          SELECT
            date_trunc('day', i.created_at)::date AS day,
            COUNT(i.id) FILTER (WHERE i.action IN ('view', 'qualified_detail_view')) AS views,
            COUNT(i.id) FILTER (WHERE i.action = 'wishlist') AS likes,
            COUNT(i.id) FILTER (WHERE i.action = 'save') AS saves
          FROM interactions i
          JOIN listings l ON l.id = i.listing_id
          WHERE l.seller_id = $1
            AND i.created_at >= $2 AND i.created_at < $3
          GROUP BY day
        ),
        daily_orders AS (
          SELECT
            date_trunc('day', o.paid_at)::date AS day,
            COUNT(o.id) AS sales
          FROM orders o
          WHERE o.seller_id = $1
            AND o.status IN ('paid', 'shipped', 'delivered', 'completed')
            AND o.paid_at IS NOT NULL
            AND o.paid_at >= $2 AND o.paid_at < $3
          GROUP BY day
        )
        SELECT
          dr.d::text AS date,
          COALESCE(di.views, 0)::bigint AS views,
          COALESCE(di.likes, 0)::bigint AS likes,
          COALESCE(di.saves, 0)::bigint AS saves,
          COALESCE(dord.sales, 0)::bigint AS sales
        FROM date_range dr
        LEFT JOIN daily_interactions di ON di.day = dr.d
        LEFT JOIN daily_orders dord ON dord.day = dr.d
        ORDER BY dr.d ASC
      `,
      [sellerId, start, end]
    );

    return {
      ok: true,
      days: result.rows.map((r) => ({
        date: r.date,
        views: Number(r.views ?? 0),
        likes: Number(r.likes ?? 0),
        saves: Number(r.saves ?? 0),
        sales: Number(r.sales ?? 0),
      })),
    };
  });

  // GET /sellers/:sellerId/analytics/attention — listings needing attention (low views)
  app.get('/sellers/:sellerId/analytics/attention', async (request, reply) => {
    if (!request.authUser) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }
    const { sellerId } = sellerIdParamsSchema.parse(request.params);
    if (request.authUser.userId !== sellerId) {
      reply.code(403);
      return { ok: false, error: 'Forbidden' };
    }
    const querySchema = z.object({
      limit: z.coerce.number().int().min(1).max(50).default(10),
      period: z.enum(['7d', '30d', '90d']).optional(),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    }).refine(
      (data) => (!!data.startDate) === (!!data.endDate),
      'startDate and endDate must both be provided together'
    );
    const query = querySchema.parse(request.query);
    const { limit } = query;
    const range = query.period
      ? resolveAnalyticsPeriod({ period: query.period })
      : (query.startDate && query.endDate)
        ? resolveAnalyticsPeriod({ startDate: query.startDate, endDate: query.endDate })
        : resolveAnalyticsPeriod({ period: '30d' });
    const { start, end } = range;

    const result = await db.query(
      `SELECT l.id, l.title, l.image_url, l.status, l.price_gbp,
              l.category, l.brand, l.created_at,
              COUNT(i.id) FILTER (WHERE i.action IN ('view', 'qualified_detail_view')
                AND i.created_at >= $2 AND i.created_at < $3) AS views,
              COUNT(i.id) FILTER (WHERE i.action = 'wishlist'
                AND i.created_at >= $2 AND i.created_at < $3) AS likes,
              COUNT(i.id) FILTER (WHERE i.action = 'offer_submitted'
                AND i.created_at >= $2 AND i.created_at < $3) AS offers
       FROM listings l
       LEFT JOIN interactions i ON i.listing_id = l.id
       WHERE l.seller_id = $1 AND l.status = 'active'
       GROUP BY l.id, l.title, l.image_url, l.status, l.price_gbp,
                l.category, l.brand, l.created_at
       HAVING COUNT(i.id) FILTER (WHERE i.action IN ('view', 'qualified_detail_view')
                AND i.created_at >= $2 AND i.created_at < $3) < 10
       ORDER BY views ASC
       LIMIT $4`,
      [sellerId, start, end, limit],
    );

    return {
      ok: true,
      items: result.rows.map((r: any) => ({
        listingId: r.id,
        title: r.title,
        coverImageUrl: r.image_url,
        status: r.status,
        priceGbp: Number(r.price_gbp),
        category: r.category,
        brand: r.brand,
        createdAt: r.created_at,
        views: Number(r.views),
        likes: Number(r.likes),
        offerCount: Number(r.offers),
        reason: 'Low views in the selected period relative to similar active listings',
        priority: Number(r.views) < 3 ? 'high' : 'medium',
      })),
    };
  });

  // GET /sellers/:sellerId/analytics/listing/:listingId — listing-specific analytics
  app.get('/sellers/:sellerId/analytics/listing/:listingId', async (request, reply) => {
    if (!request.authUser) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }

    const { sellerId } = sellerIdParamsSchema.parse(request.params);
    if (request.authUser.userId !== sellerId) {
      reply.code(403);
      return { ok: false, error: 'You can only view your own analytics' };
    }

    const listingParamsSchema = z.object({ listingId: z.string().min(2) });
    const { listingId } = listingParamsSchema.parse(request.params);

    const querySchema = z.object({
      period: z.enum(['7d', '30d', '90d']).optional(),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    }).refine(
      (data) => !!data.period || (!!data.startDate && !!data.endDate),
      'Either period or both startDate and endDate are required'
    );
    const query = querySchema.parse(request.query);
    const range = query.period
      ? resolveAnalyticsPeriod({ period: query.period })
      : resolveAnalyticsPeriod({ startDate: query.startDate!, endDate: query.endDate! });
    const { start, end } = range;

    // ── Step 1: Listing identity (needed before comparables) ──────────────
    const listingResult = await readDb.query<{
      id: string;
      title: string;
      price_gbp: number | string;
      status: string;
      image_url: string | null;
      category: string | null;
      brand: string | null;
      condition: string | null;
      created_at: string;
      sold_at: string | null;
    }>(
      `SELECT l.id, l.title, l.price_gbp, l.status, l.image_url,
              l.category, l.brand, l.condition, l.created_at,
              (SELECT o.paid_at FROM orders o
               WHERE o.listing_id = l.id AND o.status IN ('paid', 'shipped', 'delivered', 'completed')
                 AND o.paid_at IS NOT NULL
               ORDER BY o.paid_at DESC LIMIT 1) AS sold_at
       FROM listings l
       WHERE l.id = $1 AND l.seller_id = $2 LIMIT 1`,
      [listingId, sellerId]
    );

    const listing = listingResult.rows[0];
    if (!listing) {
      reply.code(404);
      return { ok: false, error: 'Listing not found' };
    }

    // ── Step 2: Parallel — engagement, price history, comparables ──────────
    const [engagementResult, priceHistoryResult, comparablesResult] =
      await Promise.all([
        // 1. Period-scoped engagement (views, saves, offers, likes)
        readDb.query<{
          views: string | number;
          saves: string | number;
          offers: string | number;
          likes: string | number;
        }>(
          `
            SELECT
              COUNT(i.id) FILTER (WHERE i.action IN ('view', 'qualified_detail_view')) AS views,
              COUNT(i.id) FILTER (WHERE i.action = 'save') AS saves,
              COUNT(i.id) FILTER (WHERE i.action = 'offer_submitted') AS offers,
              COUNT(i.id) FILTER (WHERE i.action = 'wishlist') AS likes
            FROM interactions i
            WHERE i.listing_id = $1 AND i.created_at >= $2 AND i.created_at < $3
          `,
          [listingId, start, end]
        ),
        // 2. Price history
        readDb.query<{
          previous_price_gbp: number | string;
          new_price_gbp: number | string;
          changed_at: string;
        }>(
          `SELECT previous_price_gbp, new_price_gbp, changed_at
           FROM listing_price_events
           WHERE listing_id = $1
           ORDER BY changed_at DESC
           LIMIT 50`,
          [listingId]
        ),
        // 3. Sold comparables (same category/brand)
        (async () => {
          if (!listing.category) return null;
          const compResult = await readDb.query<{ price_gbp: number | string; sold_at: string }>(
            `SELECT o.subtotal_gbp AS price_gbp, o.paid_at AS sold_at
             FROM orders o
             INNER JOIN listings l ON l.id = o.listing_id
             WHERE o.listing_id <> $1
               AND o.status IN ('paid', 'shipped', 'delivered', 'completed')
               AND o.paid_at IS NOT NULL
               AND l.status = 'sold'
               AND LOWER(l.category) = LOWER($2)
               AND ($3::text IS NULL OR LOWER(l.brand) = LOWER($3))
             ORDER BY o.paid_at DESC
             LIMIT 100`,
            [listingId, listing.category, listing.brand ?? null]
          );
          const prices = compResult.rows
            .map((r) => Number(r.price_gbp))
            .filter((p) => Number.isFinite(p) && p >= 0)
            .sort((a, b) => a - b);
          if (prices.length === 0) {
            return { sampleSize: 0, minPrice: null, medianPrice: null, maxPrice: null, dateFrom: null, dateTo: null };
          }
          const middle = Math.floor(prices.length / 2);
          const median = prices.length % 2 === 0
            ? Number(((prices[middle - 1] + prices[middle]) / 2).toFixed(2))
            : prices[middle];
          // Freshness window — same contract as GET /listings/:id/sold-comparables:
          // first/last sale dates backing the evidence set (ISO sortable strings).
          const soldDates = compResult.rows
            .map((r) => r.sold_at)
            .filter(Boolean)
            .sort();
          return {
            sampleSize: prices.length,
            minPrice: prices[0],
            medianPrice: median,
            maxPrice: prices[prices.length - 1],
            dateFrom: soldDates[0] ?? null,
            dateTo: soldDates[soldDates.length - 1] ?? null,
          };
        })(),
      ]);

    const eng = engagementResult.rows[0] ?? {};
    const views = Number(eng.views ?? 0);
    const saves = Number(eng.saves ?? 0);
    const offers = Number(eng.offers ?? 0);
    const likes = Number(eng.likes ?? 0);

    // Purchases for this listing in the period
    const purchasesResult = await readDb.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM orders
       WHERE listing_id = $1 AND seller_id = $2
         AND status IN ('paid', 'shipped', 'delivered', 'completed')
         AND paid_at IS NOT NULL
         AND paid_at >= $3 AND paid_at < $4`,
      [listingId, sellerId, start, end]
    );
    const purchases = Number(purchasesResult.rows[0]?.count ?? 0);

    // Conversion rate — purchases / views * 100 (null when views = 0)
    const conversionRate = views > 0 ? (purchases / views) * 100 : null;

    // Time on market (days from created_at to now, or to sold_at if sold)
    const endDate = listing.sold_at ? new Date(listing.sold_at) : new Date();
    const timeOnMarketDays = Math.max(
      0,
      Math.floor((endDate.getTime() - new Date(listing.created_at).getTime()) / 86400000),
    );

    // Save rate — Purchase Intent Index (Depop / Grailed resale benchmark: saves / views * 100)
    const saveRate = views > 0 ? Number(((saves / views) * 100).toFixed(1)) : null;

    // Intent signal classification based on circular fashion conversion models
    let intentSignal: 'high_intent_price_friction' | 'low_affinity_photo_needed' | 'healthy_velocity' | 'stale_reach' | null = null;
    if (views >= 10 && saveRate != null && saveRate >= 5.0 && (conversionRate == null || conversionRate < 1.5)) {
      intentSignal = 'high_intent_price_friction';
    } else if (views >= 20 && saveRate != null && saveRate < 2.0) {
      intentSignal = 'low_affinity_photo_needed';
    } else if (conversionRate != null && conversionRate >= 3.0) {
      intentSignal = 'healthy_velocity';
    } else if (views < 10 && timeOnMarketDays > 14) {
      intentSignal = 'stale_reach';
    }

    const comparables = await comparablesResult;

    return {
      ok: true,
      analytics: {
        listing: {
          id: listing.id,
          title: listing.title,
          priceGbpMinor: Math.round(Number(listing.price_gbp) * 100),
          status: listing.status,
          imageUrl: listing.image_url,
          category: listing.category,
          brand: listing.brand,
          condition: listing.condition,
          createdAt: listing.created_at,
          soldAt: listing.sold_at,
        },
        views,
        saves,
        offers,
        likes,
        purchases,
        conversionRate,
        saveRate,
        intentSignal,
        timeOnMarketDays,
        priceHistory: priceHistoryResult.rows.map((r) => ({
          previousPrice: Number(r.previous_price_gbp),
          newPrice: Number(r.new_price_gbp),
          changedAt: r.changed_at,
        })),
        comparables,
        period: query.period,
      },
    };
  });

  /* ── Seller Standards (Gate 12) ──────────────────────────────────────────
   * Sellers can inspect their own operational metrics, see how they map to the
   * performance-program standards, and identify the specific defects that would
   * prevent qualification — before any material public/ranking consequence.
   * Metrics are recomputed from authoritative order/carrier facts on every
   * request (never fabricated, never stale cache). */

  // GET /sellers/:sellerId/standards — inspect operational metrics & defects
  app.get('/sellers/:sellerId/standards', async (request, reply) => {
    if (!request.authUser) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }

    const { sellerId } = sellerIdParamsSchema.parse(request.params);

    if (request.authUser.userId !== sellerId) {
      reply.code(403);
      return { ok: false, error: 'You can only view your own standards' };
    }

    // Recompute from authoritative order/carrier facts — never fabricated.
    const metrics = await recomputeSellerMetrics(db, sellerId);

    // New seller — no committed orders in the 90-day window.
    if (!metrics) {
      return {
        ok: true,
        metrics: null,
        tier: 'standard',
        defects: [],
        appealsAvailable: false,
      };
    }

    // ── Evaluate against program thresholds (PROGRAM_CRITERIA) ──────────────
    const lifetimeOrdersMet =
      metrics.lifetimeOrdersShipped >= PROGRAM_CRITERIA.lifetimeOrdersRequired;
    const orders90dMet =
      metrics.ordersShipped90d >= PROGRAM_CRITERIA.orders90dRequired;
    const sales90dMet =
      metrics.salesVolume90d >= PROGRAM_CRITERIA.sales90dRequired;
    const ordersOrSalesMet = orders90dMet || sales90dMet;
    const shipTimeMet =
      metrics.averageShipTimeHours90d <= PROGRAM_CRITERIA.maxShipTimeHours;
    const cancellationMet =
      metrics.cancellationRate90d <= PROGRAM_CRITERIA.maxCancellationRate;
    const returnCaseMet =
      metrics.approvedReturnCaseRate90d <= PROGRAM_CRITERIA.maxReturnCaseRate;

    // Defects: each failing criterion with threshold, actual, and gap.
    // For "higher-is-better" metrics, gap = threshold - actual.
    // For "lower-is-better" metrics, gap = actual - threshold.
    const defects: Array<{
      metric: string;
      threshold: number;
      actual: number;
      gap: number;
    }> = [];

    if (!lifetimeOrdersMet) {
      defects.push({
        metric: 'ordersShipped',
        threshold: PROGRAM_CRITERIA.lifetimeOrdersRequired,
        actual: metrics.lifetimeOrdersShipped,
        gap: PROGRAM_CRITERIA.lifetimeOrdersRequired - metrics.lifetimeOrdersShipped,
      });
    }
    // 90-day activity is an OR gate (orders OR sales). Only surface defects
    // when the OR fails; if either passes, neither is a defect.
    if (!ordersOrSalesMet) {
      if (!orders90dMet) {
        defects.push({
          metric: 'ordersInWindow',
          threshold: PROGRAM_CRITERIA.orders90dRequired,
          actual: metrics.ordersShipped90d,
          gap: PROGRAM_CRITERIA.orders90dRequired - metrics.ordersShipped90d,
        });
      }
      if (!sales90dMet) {
        defects.push({
          metric: 'salesVolume',
          threshold: PROGRAM_CRITERIA.sales90dRequired,
          actual: metrics.salesVolume90d,
          gap: PROGRAM_CRITERIA.sales90dRequired - metrics.salesVolume90d,
        });
      }
    }
    if (!shipTimeMet) {
      const thresholdDays = PROGRAM_CRITERIA.maxShipTimeHours / 24;
      const actualDays = metrics.averageShipTimeHours90d / 24;
      defects.push({
        metric: 'averageShipTimeDays',
        threshold: thresholdDays,
        actual: actualDays,
        gap: actualDays - thresholdDays,
      });
    }
    if (!cancellationMet) {
      const thresholdPct = PROGRAM_CRITERIA.maxCancellationRate * 100;
      const actualPct = metrics.cancellationRate90d * 100;
      defects.push({
        metric: 'cancellationRate',
        threshold: thresholdPct,
        actual: actualPct,
        gap: actualPct - thresholdPct,
      });
    }
    if (!returnCaseMet) {
      const thresholdPct = PROGRAM_CRITERIA.maxReturnCaseRate * 100;
      const actualPct = metrics.approvedReturnCaseRate90d * 100;
      defects.push({
        metric: 'returnCaseRate',
        threshold: thresholdPct,
        actual: actualPct,
        gap: actualPct - thresholdPct,
      });
    }

    // ── Tier qualification ──────────────────────────────────────────────────
    const qualified =
      lifetimeOrdersMet && ordersOrSalesMet && shipTimeMet && cancellationMet && returnCaseMet;
    let tier: 'standard' | 'performer' | 'top_performer' = 'standard';
    if (qualified) {
      tier = 'performer';
      if (
        metrics.lifetimeOrdersShipped >= PROGRAM_CRITERIA.topPerformerLifetimeOrders &&
        metrics.averageShipTimeHours90d <= PROGRAM_CRITERIA.topPerformerMaxShipTimeHours &&
        metrics.cancellationRate90d <= PROGRAM_CRITERIA.topPerformerMaxCancellationRate
      ) {
        tier = 'top_performer';
      }
    }

    return {
      ok: true,
      metrics: {
        ordersShipped: metrics.lifetimeOrdersShipped,
        salesVolume: metrics.salesVolume90d,
        averageShipTimeDays: metrics.averageShipTimeHours90d / 24,
        cancellationRate: metrics.cancellationRate90d * 100,
        returnCaseRate: metrics.approvedReturnCaseRate90d * 100,
      },
      tier,
      defects,
      appealsAvailable: defects.length > 0,
    };
  });

  // POST /sellers/:sellerId/standards/appeal — appeal an operational defect
  app.post('/sellers/:sellerId/standards/appeal', async (request, reply) => {
    if (!request.authUser) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }

    const { sellerId } = sellerIdParamsSchema.parse(request.params);

    if (request.authUser.userId !== sellerId) {
      reply.code(403);
      return { ok: false, error: 'You can only submit appeals for your own account' };
    }

    const parsed = appealBodySchema.safeParse(request.body);
    if (!parsed.success) {
      reply.code(400);
      return { ok: false, error: 'Invalid appeal payload', details: parsed.error.flatten() };
    }

    const { defectMetric, grounds, details, evidenceUrls } = parsed.data;

    // One open appeal per (seller, defect metric) — enforced by the partial
    // unique index from migration 315 so a double-tap or lost-response retry
    // can never insert a duplicate.
    const appealId = crypto.randomUUID();
    const insertResult = await db.query<{ id: string }>(
      `INSERT INTO seller_standards_appeals
         (id, seller_id, defect_metric, grounds, details, evidence_urls, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'open')
       ON CONFLICT (seller_id, defect_metric) WHERE status IN ('open', 'under_review')
       DO NOTHING
       RETURNING id`,
      [
        appealId,
        sellerId,
        defectMetric,
        grounds,
        details,
        evidenceUrls && evidenceUrls.length > 0 ? evidenceUrls : null,
      ]
    );

    if (!insertResult.rowCount) {
      const existingAppeal = await db.query<{ id: string }>(
        `SELECT id FROM seller_standards_appeals
         WHERE seller_id = $1 AND defect_metric = $2 AND status IN ('open', 'under_review')
         LIMIT 1`,
        [sellerId, defectMetric]
      );
      return {
        ok: true,
        appealId: existingAppeal.rows[0]?.id ?? appealId,
        alreadyOpen: true,
      };
    }

    reply.code(201);
    return { ok: true, appealId };
  });

  // POST /sellers/:sellerId/listings/:listingId/price-adjust — 1-tap fast smart repricing
  app.post('/sellers/:sellerId/listings/:listingId/price-adjust', async (request, reply) => {
    if (!request.authUser) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }

    const paramsSchema = z.object({
      sellerId: z.string().min(2),
      listingId: z.string().min(2),
    });
    const { sellerId, listingId } = paramsSchema.parse(request.params);

    if (request.authUser.userId !== sellerId) {
      reply.code(403);
      return { ok: false, error: 'You can only adjust prices for your own listings' };
    }

    const bodySchema = z.object({
      newPriceGbp: z.number().positive().max(1_000_000),
    });
    const parsed = bodySchema.safeParse(request.body);
    if (!parsed.success) {
      reply.code(400);
      return { ok: false, error: 'Invalid price adjustment payload', details: parsed.error.flatten() };
    }

    const roundedNewPrice = Math.round(parsed.data.newPriceGbp * 100) / 100;

    // UX pre-check only — the authoritative previous price is read under
    // FOR UPDATE inside applyListingFieldPatch, so a concurrent edit can
    // never produce a stale recorded previous_price_gbp.
    const listingResult = await db.query<{ price_gbp: number | string }>(
      `SELECT price_gbp FROM listings WHERE id = $1 AND seller_id = $2 LIMIT 1`,
      [listingId, sellerId]
    );
    const listing = listingResult.rows[0];
    if (!listing) {
      reply.code(404);
      return { ok: false, error: 'Listing not found' };
    }
    if (Math.abs(Number(listing.price_gbp) - roundedNewPrice) < 0.01) {
      reply.code(400);
      return { ok: false, error: 'New price must differ from current price' };
    }

    // Route through the canonical listing field-patch — FOR UPDATE lock,
    // status gate, durable price event + outbox entry, price-alert
    // evaluation via the drain, and post-commit search sync. A raw UPDATE
    // here previously skipped all of those side effects.
    const result = await applyListingFieldPatch(db, {
      listingId,
      patch: { priceGbp: roundedNewPrice },
      actorId: sellerId,
      correlationId: request.id,
    });

    if (result.status === 'conflict') {
      reply.code(500);
      return { ok: false, error: 'Failed to adjust price' };
    }
    if (result.status === 'rejected') {
      if (result.reason === 'not_found') {
        reply.code(404);
        return { ok: false, error: 'Listing not found' };
      }
      if (result.reason === 'forbidden') {
        reply.code(403);
        return { ok: false, error: 'You can only adjust prices for your own listings' };
      }
      reply.code(409);
      return { ok: false, error: `Listing cannot be repriced while ${result.currentStatus}` };
    }

    return {
      ok: true,
      listingId,
      previousPriceGbp: result.previousPriceGbp ?? null,
      newPriceGbp: roundedNewPrice,
      changedAt: result.updatedAt ?? new Date().toISOString(),
    };
  });
};
