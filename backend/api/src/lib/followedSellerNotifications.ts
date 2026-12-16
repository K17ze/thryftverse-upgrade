/**
 * Followed-seller new-listing notifications — the emitter for the
 * `new_listing_from_followed_seller` event.
 *
 * The event was registered in the V2 semantic registry, mapped through the
 * push taxonomy (category 'followers', social channel, passive interruption)
 * and rendered by the frontend's social row family — but nothing ever
 * emitted it: a seller's followers heard nothing when they published.
 * eBay, Depop and Instagram all treat "new from a seller you follow" as a
 * core marketplace retention mechanic; this closes the gap on the listing
 * publish transitions.
 *
 * Trigger contract (the call sites own the transition gate):
 *
 *   - POST /listings upsert and PATCH /listings/:id when a listing
 *     transitions INTO 'active' — the same activation fan-out that runs
 *     saved-search alerts and shop-boost enrolment. A pause→resume re-fires
 *     the fan-out, but the per-(listing, follower) idempotency key collapses
 *     it to nothing for every follower already notified at first publish —
 *     the posture the saved-search family takes.
 *   - The relist endpoint (routes/listingLifecycle.ts) deliberately does
 *     NOT call this fan-out: a relist clone's audience is the buyers who
 *     asked about the source (interest_relisted), not the whole follower
 *     base. The probe below also excludes clones (relisted_from_id IS
 *     NULL), so no future call site can flood followers on a relist.
 *
 * Recipients: the publisher's followers (user_follows.following_id), one
 * notification row each. Resolved with keyset pagination (the
 * saved-search posture) so a large follower base neither starves nor blows
 * memory; the schema's no-self-follow constraint keeps the publisher out
 * of their own audience.
 *
 * Volume posture: one row per (listing, follower), ever — the idempotency
 * key pins both. Delivery is preference-gated inside the queue: the
 * 'followers' category toggle and master pause suppress the push
 * (fail-closed), quiet hours defer it, and the row stays feed-visible.
 * No new aggregation is invented: the registry's listing-key
 * aggregationTemplate already covers this event and the client aggregates
 * 'new_item' cards by key.
 *
 * Actor identity: the publisher rides as actorUserId, so the social row
 * leads with the seller's avatar and the realtime payload carries their
 * resolved username.
 */
import type { Pool } from 'pg';
import { formatGbpAmount, type DbQueryable } from './workerHelpers.js';
import { logger } from './logger.js';

/** Same shape as lib/workerRuntime.ts queueUserNotification — duplicated as
 *  a type (not imported) so this module stays free of the workerRuntime
 *  import graph; the call sites pass the canonical implementation. */
export type FollowedSellerQueueFn = (input: {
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

type Db = Pool | DbQueryable;

/** Keyset page size for the follower scan — a page, not a cap: successive
 *  pages cover the whole follower base (mirrors SAVED_SEARCH_MATCH_BATCH). */
const FOLLOWER_FANOUT_BATCH = 500;

/** Bounded-concurrency send — batches keep latency sane without hammering
 *  the pool with thousands of concurrent inserts (mirrors the live_started
 *  go-live fan-out, this event's closest sibling). */
const FOLLOWER_SEND_BATCH = 50;

export async function notifyFollowersOfNewListing({
  db,
  listingId,
  queueNotification,
  batchSize = FOLLOWER_FANOUT_BATCH,
}: {
  db: Db;
  listingId: string;
  queueNotification: FollowedSellerQueueFn;
  batchSize?: number;
}): Promise<{ evaluated: number; notified: number }> {
  // Self-gating probe — the shape saved-search alerts take: the row must
  // be 'active' (a draft/held/deleted listing notifies nobody) and must
  // not be a relist clone — a clone is the same item, and its audience is
  // the interested buyers, not the follower base.
  const listingResult = await db.query<{
    id: string;
    seller_id: string;
    title: string | null;
    price_gbp: string;
    image_url: string | null;
  }>(
    `SELECT l.id, l.seller_id, l.title, l.price_gbp::text, l.image_url
       FROM listings l
      WHERE l.id = $1
        AND l.status = 'active'
        AND l.relisted_from_id IS NULL
      LIMIT 1`,
    [listingId],
  );
  const listing = listingResult.rows[0];
  if (!listing) {
    return { evaluated: 0, notified: 0 };
  }

  // The publisher's display identity for the push copy. The row itself
  // leads with their avatar (actorUserId), so a missing profile only
  // degrades the label, never the fan-out.
  const sellerResult = await db.query<{ username: string | null; display_name: string | null }>(
    `SELECT username, display_name FROM users WHERE id = $1 LIMIT 1`,
    [listing.seller_id],
  );
  const seller = sellerResult.rows[0];
  const sellerLabel =
    seller?.display_name?.trim() || seller?.username?.trim() || 'a seller you follow';

  const priceGbp = Number(listing.price_gbp);
  const priceLabel = Number.isFinite(priceGbp) ? formatGbpAmount(priceGbp) : null;
  const titlePart = listing.title?.trim() || null;
  const body =
    [titlePart, priceLabel].filter((part): part is string => Boolean(part)).join(' — ') ||
    'A new item from a seller you follow';

  let evaluated = 0;
  let notified = 0;
  let failed = 0;
  let cursor = '';

  for (;;) {
    const followers = await db.query<{ id: string; follower_id: string }>(
      `SELECT id, follower_id
         FROM user_follows
        WHERE following_id = $1
          AND id > $2
        ORDER BY id ASC
        LIMIT $3`,
      [listing.seller_id, cursor, batchSize],
    );
    if (followers.rows.length === 0) break;

    const page = followers.rows;
    // Keyset advance BEFORE the sends — a send failure must not strand the
    // cursor and re-walk the same page forever.
    cursor = page[page.length - 1]!.id;

    for (let i = 0; i < page.length; i += FOLLOWER_SEND_BATCH) {
      const batch = page.slice(i, i + FOLLOWER_SEND_BATCH);
      const results = await Promise.all(
        batch.map(async (row) => {
          try {
            const eventId = await queueNotification({
              userId: row.follower_id,
              title: `New from ${sellerLabel}`,
              body,
              eventType: 'new_listing_from_followed_seller',
              actorUserId: listing.seller_id,
              payload: {
                event: 'new_listing_from_followed_seller',
                listingId: listing.id,
                listingTitle: listing.title,
              },
              // The PDP is the object — the same validated ItemDetail
              // destination interest_relisted and saved_search_match route
              // to; the payload's listingId satisfies the resolver's
              // fallback path too.
              route: { screen: 'ItemDetail', params: { itemId: listing.id } },
              imageUrl: listing.image_url ?? undefined,
              // Per-(listing, follower): a replayed publish fan-out, a
              // pause→resume, or two devices converging on one listing can
              // never double-notify one follower.
              idempotencyKey: `new_listing_fls_${listing.id}_${row.follower_id}`,
              metadata: { source: 'listing_publish' },
            });
            return eventId ? 1 : 0;
          } catch (error) {
            logger.warn(
              { err: error, listingId: listing.id, recipientId: row.follower_id },
              'followedSellerNotifications: fan-out failed for recipient',
            );
            return -1;
          }
        }),
      );
      for (const result of results) {
        evaluated += 1;
        if (result === 1) notified += 1;
        else if (result === -1) failed += 1;
      }
    }

    if (page.length < batchSize) break;
  }

  if (failed > 0) {
    logger.warn(
      { listingId: listing.id, evaluated, notified, failed },
      'followedSellerNotifications: fan-out completed with failures',
    );
  }

  return { evaluated, notified };
}