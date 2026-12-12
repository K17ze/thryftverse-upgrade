// ── Listing interest ("ask to buy") — demand capture on sold listings ──
//
// A sold listing's PDP offers buyers "Show interest"; the tap writes one
// row per (listing, user) and flips to "Interest sent". The contract:
//   * Writes are gated to listings in 'sold' status — interest on a
//     buyable item would be a demand signal for something still buyable,
//     which is not what the buyer is asking for.
//   * Idempotent by schema (unique listing_id+user_id): a double tap, a
//     replayed request, or two devices write exactly one row.
//   * The seller of the listing cannot show interest on their own item.
//   * Reads are aggregate-only: the count, and the viewer's own sent
//     state. No participant identities are ever exposed.
//
// Seller-side surfacing (demand count on their sold listings) and the relist
// fan-out below read these rows; they are deliberately not part of this
// module's write path.

import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';

type ListingInterestRouteDependencies = {
  app: FastifyInstance;
  db: Pool;
  readDb: Pool;
};

// ── Relist fan-out — telling interested buyers the item is back ───────────
//
// POST /listings/:listingId/relist clones a sold listing. The users who
// registered interest on the SOURCE are the only audience: they asked for
// exactly this event, so the fan-out is targeted, never a broadcast. Called
// fire-and-forget after the relist transaction commits — the clone write is
// already durable and a notification failure must never roll it back or
// fail the request.
//
// Idempotency is the notification layer's own: queueUserNotification inserts
// with ON CONFLICT (user_id, idempotency_key), and the key pins the CLONE id
// plus the recipient, so a replayed relist (or a retried fan-out) can never
// double-notify one buyer about one relist.

export type QueueInterestRelistNotification = (input: {
  userId: string;
  title: string;
  body: string;
  payload?: Record<string, unknown>;
  route?: Record<string, unknown>;
  eventType?: string;
  imageUrl?: string;
  idempotencyKey?: string;
}) => Promise<string | null>;

export async function notifyInterestedBuyersOfRelist({
  db,
  sourceListingId,
  cloneListingId,
  title,
  priceGbp,
  imageUrl,
  sellerId,
  queueNotification,
}: {
  db: Pool;
  sourceListingId: string;
  cloneListingId: string;
  /** The source listing's title — the clone carries identical content. */
  title: string | null;
  priceGbp: number;
  /** Cover the clone renders (media bindings are copied from the source). */
  imageUrl: string | null;
  /** Defensive exclusion — the write path already refuses self-interest. */
  sellerId: string;
  queueNotification: QueueInterestRelistNotification;
}): Promise<{ evaluated: number; notified: number }> {
  const result = await db.query<{ user_id: string }>(
    `SELECT user_id
       FROM listing_interest
      WHERE listing_id = $1
        AND user_id <> $2`,
    [sourceListingId, sellerId],
  );

  let notified = 0;
  for (const row of result.rows) {
    const eventId = await queueNotification({
      userId: row.user_id,
      title: 'Back in stock',
      body: title ? `${title} — £${priceGbp.toFixed(2)}` : `£${priceGbp.toFixed(2)}`,
      eventType: 'interest_relisted',
      payload: {
        listingId: cloneListingId,
        sourceListingId,
      },
      route: {
        screen: 'ItemDetail',
        params: { itemId: cloneListingId },
      },
      imageUrl: imageUrl ?? undefined,
      idempotencyKey: `interest_relisted_${cloneListingId}_${row.user_id}`,
    });
    if (eventId) notified += 1;
  }
  return { evaluated: result.rows.length, notified };
}

const paramsSchema = z.object({ listingId: z.string().min(2).max(120) });

export const registerListingInterestRoutes = ({
  app,
  db,
  readDb,
}: ListingInterestRouteDependencies) => {

  // GET /listings/:listingId/interest — the viewer's state + the aggregate.
  app.get('/listings/:listingId/interest', async (request, reply) => {
    const { listingId } = paramsSchema.parse(request.params);
    const userId = (request as any).authUser?.userId as string | undefined;
    if (!userId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized', code: 'UNAUTHORIZED' };
    }

    const listingResult = await readDb.query<{ id: string }>(
      `SELECT id FROM listings WHERE id = $1 LIMIT 1`,
      [listingId],
    );
    if (!listingResult.rows[0]) {
      reply.code(404);
      return { ok: false, error: 'Listing not found', code: 'NOT_FOUND' };
    }

    const [sentResult, countResult] = await Promise.all([
      readDb.query<{ exists: boolean }>(
        `SELECT EXISTS(SELECT 1 FROM listing_interest WHERE listing_id = $1 AND user_id = $2) AS exists`,
        [listingId, userId],
      ),
      readDb.query<{ count: string | number }>(
        `SELECT COUNT(*) AS count FROM listing_interest WHERE listing_id = $1`,
        [listingId],
      ),
    ]);

    return {
      ok: true,
      interestSent: sentResult.rows[0]?.exists === true,
      interestCount: Number(countResult.rows[0]?.count ?? 0),
    };
  });

  // POST /listings/:listingId/interest — register interest (idempotent).
  app.post('/listings/:listingId/interest', async (request, reply) => {
    const { listingId } = paramsSchema.parse(request.params);
    const userId = (request as any).authUser?.userId as string | undefined;
    if (!userId) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized', code: 'UNAUTHORIZED' };
    }

    const listingResult = await readDb.query<{ seller_id: string; status: string }>(
      `SELECT seller_id, status FROM listings WHERE id = $1 LIMIT 1`,
      [listingId],
    );
    if (!listingResult.rows[0]) {
      reply.code(404);
      return { ok: false, error: 'Listing not found', code: 'NOT_FOUND' };
    }
    const listing = listingResult.rows[0];

    if (listing.status !== 'sold') {
      // Interest is the sold-listing ask. On a buyable listing it would
      // state a demand the buyer can simply satisfy by buying.
      reply.code(409);
      return {
        ok: false,
        error: 'Interest is only available on sold listings.',
        code: 'INTEREST_NOT_OFFERED',
      };
    }
    if (listing.seller_id === userId) {
      reply.code(409);
      return {
        ok: false,
        error: 'You cannot show interest in your own listing.',
        code: 'SELF_INTEREST',
      };
    }

    // ON CONFLICT DO NOTHING is the idempotency guarantee — the unique
    // index makes a replay write nothing, and the count below stays one.
    const insertResult = await db.query<{ id: string }>(
      `INSERT INTO listing_interest (listing_id, user_id)
       VALUES ($1, $2)
       ON CONFLICT (listing_id, user_id) DO NOTHING
       RETURNING id`,
      [listingId, userId],
    );

    const countResult = await readDb.query<{ count: string | number }>(
      `SELECT COUNT(*) AS count FROM listing_interest WHERE listing_id = $1`,
      [listingId],
    );

    return {
      ok: true,
      interestSent: true,
      alreadyInterested: insertResult.rowCount === 0,
      interestCount: Number(countResult.rows[0]?.count ?? 0),
    };
  });
};