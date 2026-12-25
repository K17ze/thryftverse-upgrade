import type { Pool, PoolClient } from 'pg';

type Queryable = Pick<Pool | PoolClient, 'query'>;

/**
 * Batched wishlist ("like") counts for a bounded page of listing ids — the
 * discovery-tile social-proof signal (GAP-SOCIAL-01).
 *
 * The tile contracts on both platforms already render a heart + count when a
 * listing carries demand (web `TileMetadata`, native `HomeDiscoveryCard`);
 * what was missing is the WIRE — the list endpoints computed like counts for
 * sorting but never emitted them, so every tile fell through to the fail-closed
 * "no signal" path. This helper is the single read the feed/search/browse legs
 * share so the number on a tile can never disagree with the PDP's engagement
 * rollup (same `action = 'wishlist'`, same `COUNT(DISTINCT user_id)`).
 *
 * One index-driven statement per page: `interactions_listing_idx (listing_id)`
 * serves `listing_id = ANY(...)`, so this is never a query per card. A listing
 * with no wishlist rows simply has no entry in the returned map — callers
 * default a missing id to `0`, a real zero, never a fabricated count.
 *
 * Fail-open by design: this is a discovery social-proof signal, and a failed
 * count read must never take down a feed, browse, or search page. On error the
 * map comes back empty, callers emit `likes: 0`, and the tile's fail-closed
 * threshold hides the heart rather than claiming a number that was never read.
 */
export async function loadWishlistLikeCounts(
  db: Queryable,
  listingIds: readonly string[],
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (listingIds.length === 0) return counts;
  try {
    const result = await db.query<{ listing_id: string; like_count: number }>(
      `
        SELECT listing_id, COUNT(DISTINCT user_id)::int AS like_count
        FROM interactions
        WHERE action = 'wishlist'
          AND listing_id = ANY($1::text[])
        GROUP BY listing_id
      `,
      [[...listingIds]],
    );
    for (const row of result.rows) {
      counts.set(row.listing_id, row.like_count);
    }
  } catch {
    // A like-count read failure degrades to "no social proof" (empty map →
    // callers emit 0 → tiles hide the heart). It never fails the page.
    return counts;
  }
  return counts;
}