/**
 * Recently viewed — the viewer's own cross-device browsing history.
 *
 * Reference grammar: Pinterest Android 14.43.0
 * `com.pinterest.feature.shoppinghistory` (ShoppingHistoryService —
 * account-level browsing history, OBSERVED via REA) and eBay's
 * account-bound "Recently viewed". ThryftVerse's rails were device-local
 * (mobile AsyncStorage, web localStorage) — honest, but history did not
 * follow the buyer between devices. This read surfaces the account's real
 * view record so signed-in rails can carry history across devices.
 *
 *   GET /me/recently-viewed?limit=40 → the viewer's most recently viewed
 *          listings, newest first, read from the SAME interactions rows
 *          POST /listings/:listingId/view already writes. Authenticated
 *          viewers only: anonymous views have no owner (user_id NULL) and
 *          are never read back here.
 *
 * The read is strictly read-only over existing truth — no new write path,
 * no new table. Semantics that follow from the existing write contract:
 *
 *   * The 24h analytics dedupe window (lib/analyticsDedupe.ts) means a
 *     re-view inside the window does not rewrite the row, so the ordering
 *     is "first counted view per window" — a browsing history should not
 *     reshuffle every time the buyer re-opens an item.
 *   * Self-views and non-public listings were never recorded (the write
 *     path skips them), so the history contains exactly the items this
 *     account genuinely viewed as a buyer.
 *   * Deleted listings are excluded here — a row no buyer can be served is
 *     not history to show. Sold/paused rows stay: the client resolver
 *     renders their status honestly, and stripping them would silently
 *     rewrite the buyer's past.
 *
 * The client's "clear" stays device-local by design: the interactions rows
 * are the same data seller analytics counts, and deleting them would
 * falsify those counters. Clearing removes this device's copy, never the
 * account record.
 */
import { z } from 'zod';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';

/** A browsing history, not an archive — the rails render at most a
 *  few dozen tiles; 40 keeps one page honest without a cursor. */
const DEFAULT_LIMIT = 40;
const MAX_LIMIT = 100;

type RecentlyViewedRow = {
  listing_id: string;
  seller_id: string;
  title: string;
  price_gbp: string;
  image_url: string | null;
  viewed_at: string;
};

export interface RecentlyViewedRouteDependencies {
  app: FastifyInstance;
  db: Pool;
  resolveAuthenticatedUserId: (request: FastifyRequest) => string;
}

export const registerRecentlyViewedRoutes = ({
  app,
  db,
  resolveAuthenticatedUserId,
}: RecentlyViewedRouteDependencies): void => {
  app.get('/me/recently-viewed', async (request) => {
    const userId = resolveAuthenticatedUserId(request);
    const querySchema = z.object({
      limit: z.coerce.number().int().min(1).max(MAX_LIMIT).optional(),
    });
    const parsed = querySchema.safeParse(request.query ?? {});
    const limit = parsed.success ? (parsed.data.limit ?? DEFAULT_LIMIT) : DEFAULT_LIMIT;

    // The projection carries the fields a rail renders, because the
    // mobile store holds full entries (its rails read the store directly,
    // with no id→listing resolver on that path) — the server row IS the
    // truth the seed restores. The JOIN guarantees every returned row
    // still resolves to a live listing.
    const result = await db.query<RecentlyViewedRow>(
      `SELECT i.listing_id,
              l.seller_id,
              l.title,
              l.price_gbp::text AS price_gbp,
              l.image_url,
              MAX(i.created_at)::text AS viewed_at
         FROM interactions i
         JOIN listings l ON l.id = i.listing_id
        WHERE i.user_id = $1
          AND i.action IN ('view', 'qualified_detail_view')
          AND l.status <> 'deleted'
        GROUP BY i.listing_id, l.seller_id, l.title, l.price_gbp, l.image_url
        ORDER BY MAX(i.created_at) DESC
        LIMIT $2`,
      [userId, limit],
    );

    return {
      ok: true,
      items: result.rows.map((row) => ({
        listingId: row.listing_id,
        sellerId: row.seller_id,
        title: row.title,
        priceGbp: Number(row.price_gbp),
        imageUrl: row.image_url,
        viewedAt: row.viewed_at,
      })),
    };
  });
};