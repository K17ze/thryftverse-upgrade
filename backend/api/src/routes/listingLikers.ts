/**
 * Listing likers — the public "who liked this" social-proof read.
 *
 * Reference grammar: Depop Android 2.415 (OBSERVED via REA, JADX headless,
 * evidence ev_95973125…): `com.depop.products.likers.ProductLikersActivity` —
 * the buyers who hearted an item are a visible, browsable surface, not just a
 * count. ThryftVerse's PDP already states the like COUNT (the demand line);
 * this is the identity layer above it.
 *
 *   GET /listings/:listingId/likers
 *     Public read for an active listing: up to 24 liker profiles (public
 *     fields only — id, username, display name, avatar) newest-like first,
 *     plus the total. The seller is excluded — social proof reflects buyers,
 *     not the owner. A missing or non-active listing answers 404/409; there
 *     is no auth gate because the count itself is already public and Depop's
 *     observed surface is public too.
 *
 * Source of truth: `user_saved_listings` list='wishlist' (migration 306) —
 * the SAME table the offer-to-likers fan-out reads, so the social-proof list
 * and the seller's offer audience can never disagree about who liked an item.
 */
import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';

/** Bounded page — the surface shows an avatar stack plus a "see all" sheet;
 *  the total rides beside it so the copy never overstates. */
const LIKERS_PAGE_CAP = 24;

type LikerRow = {
  id: string;
  username: string;
  display_name: string | null;
  avatar: string | null;
  liked_at: string;
};

export interface ListingLikersRouteDependencies {
  app: FastifyInstance;
  db: Pool;
}

export function registerListingLikersRoutes({ app, db }: ListingLikersRouteDependencies): void {
  app.get('/listings/:listingId/likers', async (request, reply) => {
    const { listingId } = z
      .object({ listingId: z.string().min(2).max(120) })
      .parse(request.params);

    const listing = await db.query<{ id: string; seller_id: string; status: string }>(
      `SELECT id, seller_id, status FROM listings WHERE id = $1 LIMIT 1`,
      [listingId],
    );
    const row = listing.rows[0];
    if (!row) {
      reply.code(404);
      return { ok: false, error: 'Listing not found', code: 'LISTING_NOT_FOUND' };
    }
    if (row.status !== 'active') {
      reply.code(409);
      return {
        ok: false,
        error: 'Likers are only shown for active listings',
        code: 'LISTING_NOT_ACTIVE',
      };
    }

    const total = await db.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total
         FROM user_saved_listings
        WHERE listing_id = $1 AND list = 'wishlist' AND user_id <> $2`,
      [listingId, row.seller_id],
    );

    const likers = await db.query<LikerRow>(
      `SELECT u.id, u.username, u.display_name, u.avatar, s.created_at::text AS liked_at
         FROM user_saved_listings s
         JOIN users u ON u.id = s.user_id
        WHERE s.listing_id = $1 AND s.list = 'wishlist' AND s.user_id <> $2
        ORDER BY s.created_at DESC
        LIMIT ${LIKERS_PAGE_CAP}`,
      [listingId, row.seller_id],
    );

    return {
      ok: true,
      listingId,
      /** Total likers excluding the seller — the honest denominator the
       *  "N people like this" copy states; the page may be shorter. */
      total: Number(total.rows[0]?.total ?? 0),
      likers: likers.rows.map((r) => ({
        id: r.id,
        username: r.username,
        displayName: r.display_name,
        avatarUrl: r.avatar,
        likedAt: r.liked_at,
      })),
    };
  });
}