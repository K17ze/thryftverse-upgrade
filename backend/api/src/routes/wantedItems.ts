// ── "In Search Of" (wanted items) — Vinted-style demand capture ──────────────
//
// A buyer posts what they are hunting for; the demand becomes a public browse
// surface (a demand board) and a seller-side matching signal ("people are
// looking for this"). Migration 421 owns the record.
//
// Contract:
//   * The public browse (GET /wanted-items) is anonymous by design — a demand
//     board, not a social feed. Buyer identity is never projected (privacy
//     fail-closed, the same discipline listing_interest applies).
//   * Writes are the buyer's own only: create is authenticated, withdraw is
//     gated to buyer_id = caller.
//   * Withdraw is a SOFT delete (status → 'withdrawn'), never a row removal —
//     the demand history stays truthful and browse simply stops serving it.
//   * The seller match (GET /wanted-items/matches-for-me) matches on the
//     buyer's STRUCTURED hints (category/brand/size) against the caller's
//     active listings — exact and explainable, never a fuzzy guess presented
//     as a fact. The free-text query match rides the follow-up search-index
//     wave; until then a query-only request states no match rather than a
//     guessed one.
//   * The seller "answer with a listing" flow (POST /wanted-items/:id/responses)
//     upserts one answer per (request, seller) and notifies the buyer
//     (wanted_item_response, deep-linked to the offered listing). The match
//     wire carries `replied` so the board truthfully shows which requests the
//     seller already answered; GET /wanted-items/my-responses is the durable
//     "My replies" read. Ownership + active status are validated server-side —
//     a seller can only answer with a listing they actually have and can sell.

import type { FastifyInstance, FastifyReply } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';

/** Canonical notification-queue seam — mirrors lib/workerRuntime.ts
 *  queueUserNotification; index.ts injects it, as every notifying route does. */
type QueueUserNotificationFn = (input: {
  userId: string;
  title: string;
  body: string;
  payload?: Record<string, unknown>;
  eventType?: string;
  route?: Record<string, unknown>;
  imageUrl?: string;
  idempotencyKey?: string;
}) => Promise<string | null>;

type WantedItemsRouteDependencies = {
  app: FastifyInstance;
  db: Pool;
  readDb: Pool;
  queueUserNotification: QueueUserNotificationFn;
};

const WANTED_QUERY_MIN = 2;
const WANTED_QUERY_MAX = 120;
const WANTED_BROWSE_MAX = 50;
const WANTED_MATCH_MAX = 50;

const createSchema = z.object({
  query: z.string().trim().min(WANTED_QUERY_MIN).max(WANTED_QUERY_MAX),
  category: z.string().trim().max(80).optional(),
  size: z.string().trim().max(40).optional(),
  brand: z.string().trim().max(80).optional(),
  maxPriceGbp: z.coerce.number().nonnegative().max(100000).optional(),
});

const browseSchema = z.object({
  limit: z.coerce.number().int().min(1).max(WANTED_BROWSE_MAX).optional().default(24),
  cursor: z.string().optional(),
  // Optional department narrowing — the browse board can focus on one category
  // without a separate endpoint.
  category: z.string().trim().max(80).optional(),
});

const idParamSchema = z.object({ id: z.string().min(2).max(120) });

type WantedItemRow = {
  id: string;
  query: string;
  category: string | null;
  size: string | null;
  brand: string | null;
  max_price_gbp: string | number | null;
  status: string;
  created_at: string;
};

const WANTED_COLUMNS =
  'id, query, category, size, brand, max_price_gbp, status, created_at';

/** Wire projection — camelCase, money as a number or null, honest status. */
function toWantedItem(row: WantedItemRow) {
  return {
    id: row.id,
    query: row.query,
    category: row.category,
    size: row.size,
    brand: row.brand,
    maxPriceGbp: row.max_price_gbp === null ? null : Number(row.max_price_gbp),
    status: row.status,
    createdAt: row.created_at,
  };
}

function unauthorized(reply: FastifyReply) {
  reply.code(401);
  return { ok: false, error: 'Unauthorized', code: 'UNAUTHORIZED' };
}

export const registerWantedItemsRoutes = ({ app, db, readDb, queueUserNotification }: WantedItemsRouteDependencies) => {
  // ── POST /wanted-items — create a request (authenticated) ────────────────
  app.post('/wanted-items', async (request, reply) => {
    const userId = (request as any).authUser?.userId as string | undefined;
    if (!userId) return unauthorized(reply);

    const parsed = createSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      reply.code(400);
      return {
        ok: false,
        error: 'Describe what you are looking for (2–120 characters).',
        code: 'INVALID_WANTED_ITEM',
        details: parsed.error.flatten(),
      };
    }
    const { query, category, size, brand, maxPriceGbp } = parsed.data;

    const id = `wanted_${crypto.randomUUID()}`;
    await db.query(
      `INSERT INTO wanted_items (id, buyer_id, query, category, size, brand, max_price_gbp)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [id, userId, query, category ?? null, size ?? null, brand ?? null, maxPriceGbp ?? null],
    );

    const created = await readDb.query<WantedItemRow>(
      `SELECT ${WANTED_COLUMNS} FROM wanted_items WHERE id = $1 LIMIT 1`,
      [id],
    );

    // ── Demand push: route this request to the sellers who can fulfil it ──
    // The seller-side mirror of the reply flow. Only a BRAND-level match is
    // pushed — the strongest, least noisy signal (category/size-only matches
    // stay passive on the board, where sellers browse demand on their own
    // schedule). The requester is excluded from their own demand push; the
    // fan-out is capped so one viral request cannot stampede the queue. The
    // queue is best-effort: a notification failure never rolls back the
    // durable request.
    if (brand) {
      try {
        // GROUP BY (not SELECT DISTINCT) so the ORDER BY can rank sellers by
        // their newest matching listing — `SELECT DISTINCT l.seller_id ...
        // ORDER BY l.created_at` is invalid PostgreSQL (ORDER BY expressions
        // must appear in the DISTINCT select list) and would fail the whole
        // push silently. MAX(l.created_at) keeps the "newest stock first"
        // intent the cap uses to pick which 50 sellers are pushed.
        const matchingSellers = await readDb.query<{ seller_id: string }>(
          `SELECT l.seller_id
           FROM listings l
           WHERE l.status = 'active'
             AND l.brand IS NOT NULL
             AND lower(l.brand) = lower($1)
             AND l.seller_id <> $2
           GROUP BY l.seller_id
           ORDER BY MAX(l.created_at) DESC
           LIMIT 50`,
          [brand, userId],
        );
        for (const row of matchingSellers.rows) {
          void queueUserNotification({
            userId: row.seller_id,
            title: 'Someone wants what you sell',
            body: `A buyer is looking for "${query}" — your ${brand} listing may match.`,
            eventType: 'wanted_item_match',
            payload: { wantedItemId: id, brand },
            // The route carries the request id so the board can spotlight the
            // exact request the push is about — not just land on the board.
            route: { screen: 'WantedItems', params: { highlightWantedItemId: id } },
            idempotencyKey: `wanted_match_${id}_${row.seller_id}`,
          }).catch(() => undefined);
        }
      } catch {
        // A demand-push failure is silent by design — the request itself is
        // already durably created and browsable.
      }
    }

    return { ok: true, item: toWantedItem(created.rows[0]!) };
  });

  // ── GET /wanted-items — public browse of open requests (newest first) ────
  // Keyset-paginated on created_at over the partial open-status index. The
  // board is anonymous: no buyer identity is ever selected.
  app.get('/wanted-items', async (request) => {
    const params = browseSchema.parse(request.query ?? {});
    const conditions: string[] = ["status = 'open'"];
    const args: Array<string | number> = [];

    if (params.category) {
      args.push(params.category);
      conditions.push(`category = $${args.length}`);
    }
    if (params.cursor) {
      try {
        const decoded = JSON.parse(Buffer.from(params.cursor, 'base64').toString('utf-8'));
        if (typeof decoded?.createdAt === 'string') {
          args.push(decoded.createdAt);
          conditions.push(`created_at < $${args.length}`);
        }
      } catch {
        // Invalid cursor — serve the first page rather than failing a public read.
      }
    }
    args.push(params.limit + 1);

    const result = await readDb.query<WantedItemRow>(
      `SELECT ${WANTED_COLUMNS}
       FROM wanted_items
       WHERE ${conditions.join(' AND ')}
       ORDER BY created_at DESC
       LIMIT $${args.length}`,
      args,
    );

    const hasMore = result.rows.length > params.limit;
    const page = hasMore ? result.rows.slice(0, params.limit) : result.rows;
    const lastRow = page[page.length - 1];
    const nextCursor =
      hasMore && lastRow
        ? Buffer.from(JSON.stringify({ createdAt: lastRow.created_at })).toString('base64')
        : null;
    return { ok: true, items: page.map(toWantedItem), nextCursor };
  });

  // ── GET /wanted-items/mine — the caller's own requests (any status) ──────
  // offerCount rides the SAME read (batched LEFT JOIN over the responses —
  // no N+1): how many sellers have answered each request. The buyer's private
  // view only — the public board never projects response counts, and the
  // count is what makes a reply visible on the request row instead of hiding
  // behind the Offers disclosure.
  app.get('/wanted-items/mine', async (request, reply) => {
    const userId = (request as any).authUser?.userId as string | undefined;
    if (!userId) return unauthorized(reply);

    const result = await readDb.query<WantedItemRow & { offer_count: number }>(
      `SELECT w.id, w.query, w.category, w.size, w.brand, w.max_price_gbp, w.status, w.created_at,
              COALESCE(rc.offer_count, 0)::int AS offer_count
       FROM wanted_items w
       LEFT JOIN (
         SELECT wanted_item_id, COUNT(*)::int AS offer_count
         FROM wanted_item_responses
         GROUP BY wanted_item_id
       ) rc ON rc.wanted_item_id = w.id
       WHERE w.buyer_id = $1
       ORDER BY w.created_at DESC
       LIMIT 100`,
      [userId],
    );
    return {
      ok: true,
      items: result.rows.map((row) => ({ ...toWantedItem(row), offerCount: row.offer_count })),
    };
  });

  // ── DELETE /wanted-items/:id — withdraw the caller's own request ─────────
  // Soft delete: status → 'withdrawn'. Gated to buyer_id = caller, and only an
  // open request can be withdrawn (a fulfilled/already-withdrawn one 404s).
  app.delete('/wanted-items/:id', async (request, reply) => {
    const userId = (request as any).authUser?.userId as string | undefined;
    if (!userId) return unauthorized(reply);

    const { id } = idParamSchema.parse(request.params);
    const result = await db.query(
      `UPDATE wanted_items
       SET status = 'withdrawn', updated_at = NOW()
       WHERE id = $1 AND buyer_id = $2 AND status = 'open'`,
      [id, userId],
    );
    if (!result.rowCount) {
      reply.code(404);
      return { ok: false, error: 'Request not found', code: 'NOT_FOUND' };
    }
    return { ok: true, withdrawn: true };
  });

  // ── GET /wanted-items/matches-for-me — seller-side demand signal ─────────
  // Open wanted items whose STRUCTURED hints (category/brand/size) match one
  // of the caller's active listings, with the matching listings attached. An
  // exact, explainable match — a query-only request (no structured hints)
  // states no match here rather than a fuzzy guess; the free-text match rides
  // the follow-up search-index wave.
  app.get('/wanted-items/matches-for-me', async (request, reply) => {
    const userId = (request as any).authUser?.userId as string | undefined;
    if (!userId) return unauthorized(reply);

    // `replied` rides the same read (no second round-trip): EXISTS over the
    // (wanted_item_id, seller_id) unique index, correlated on w.id. This keeps
    // the board honest across sessions — a seller who already answered a request
    // sees "Sent" persisted, never a session-only guess.
    const result = await readDb.query<WantedItemRow & { matched_listings: unknown; replied: boolean }>(
      `SELECT w.id, w.query, w.category, w.size, w.brand, w.max_price_gbp, w.status, w.created_at,
              jsonb_agg(
                jsonb_build_object('listingId', l.id, 'title', l.title, 'brand', l.brand)
                ORDER BY l.created_at DESC
              ) AS matched_listings,
              EXISTS (
                SELECT 1 FROM wanted_item_responses r
                WHERE r.wanted_item_id = w.id AND r.seller_id = $1
              ) AS replied
       FROM wanted_items w
       JOIN listings l
         ON l.seller_id = $1
        AND l.status = 'active'
        AND (
              (w.category IS NOT NULL AND w.category = l.category)
           OR (w.brand IS NOT NULL AND l.brand IS NOT NULL AND lower(w.brand) = lower(l.brand))
           OR (w.size IS NOT NULL AND l.size IS NOT NULL AND w.size = l.size)
        )
       WHERE w.status = 'open'
       GROUP BY w.id
       ORDER BY w.created_at DESC
       LIMIT ${WANTED_MATCH_MAX}`,
      [userId],
    );

    const matches = result.rows.map((row) => ({
      ...toWantedItem(row),
      matchedListings: Array.isArray(row.matched_listings)
        ? (row.matched_listings as Array<{ listingId: string; title: string; brand: string | null }>)
        : [],
      replied: Boolean(row.replied),
    }));
    return { ok: true, matches };
  });

  // ── GET /wanted-items/my-responses — the seller's durable "My replies" ─────
  // Every request the caller has answered, with the listing they offered and the
  // request it answers. Backed by wanted_item_responses (migration 422); the
  // UNIQUE(wanted_item_id, seller_id) constraint means one current answer per
  // request. Fail-closed empty list when there are none — never fabricated.
  app.get('/wanted-items/my-responses', async (request, reply) => {
    const userId = (request as any).authUser?.userId as string | undefined;
    if (!userId) return unauthorized(reply);

    const result = await readDb.query<{
      wanted_item_id: string;
      query: string;
      status: string;
      listing_id: string;
      listing_title: string | null;
      created_at: string;
    }>(
      `SELECT r.wanted_item_id, w.query, w.status, r.listing_id, l.title AS listing_title, r.created_at
       FROM wanted_item_responses r
       JOIN wanted_items w ON w.id = r.wanted_item_id
       JOIN listings l ON l.id = r.listing_id
       WHERE r.seller_id = $1
       ORDER BY r.created_at DESC
       LIMIT 100`,
      [userId],
    );

    const responses = result.rows.map((row) => ({
      wantedItemId: row.wanted_item_id,
      query: row.query,
      requestStatus: row.status,
      listingId: row.listing_id,
      listingTitle: row.listing_title,
      createdAt: row.created_at,
    }));
    return { ok: true, responses };
  });

  // ── GET /wanted-items/:id/responses — the buyer's offer inbox ─────────────
  // Every answer to ONE request, for the request's buyer only. The buyer who
  // was notified is otherwise left with a single deep link and no way to
  // compare offers — this is the review surface. Seller identity is projected
  // (username) because the buyer is deciding who to buy from; nobody else can
  // see it (404 for non-buyers — private reads stay private).
  app.get('/wanted-items/:id/responses', async (request, reply) => {
    const userId = (request as any).authUser?.userId as string | undefined;
    if (!userId) return unauthorized(reply);

    const { id } = idParamSchema.parse(request.params);
    const ownerResult = await readDb.query<{ buyer_id: string }>(
      `SELECT buyer_id FROM wanted_items WHERE id = $1 LIMIT 1`,
      [id],
    );
    const owner = ownerResult.rows[0];
    if (!owner || owner.buyer_id !== userId) {
      reply.code(404);
      return { ok: false, error: 'Request not found', code: 'NOT_FOUND' };
    }

    const result = await readDb.query<{
      listing_id: string;
      title: string;
      price_gbp: string | number;
      image_url: string | null;
      seller_username: string;
      created_at: string;
    }>(
      `SELECT r.listing_id, l.title, l.price_gbp::text, l.image_url, u.username AS seller_username, r.created_at
       FROM wanted_item_responses r
       JOIN listings l ON l.id = r.listing_id
       JOIN users u ON u.id = r.seller_id
       WHERE r.wanted_item_id = $1
       ORDER BY r.created_at DESC
       LIMIT 50`,
      [id],
    );

    const offers = result.rows.map((row) => ({
      listingId: row.listing_id,
      title: row.title,
      priceGbp: Number(row.price_gbp),
      imageUrl: row.image_url,
      sellerUsername: row.seller_username,
      createdAt: row.created_at,
    }));
    return { ok: true, offers };
  });

  // ── POST /wanted-items/:id/status — the buyer closes the loop ─────────────
  // Mark a request fulfilled (found what they were hunting) or reopen it.
  // Buyer-gated; open <-> fulfilled only — withdrawn is terminal (the buyer
  // posts a fresh request instead of resurrecting a withdrawn one). Fulfilling
  // removes the request from the public board (browse serves status='open'
  // only); reopening puts it back.
  app.post('/wanted-items/:id/status', async (request, reply) => {
    const userId = (request as any).authUser?.userId as string | undefined;
    if (!userId) return unauthorized(reply);

    const { id } = idParamSchema.parse(request.params);
    const bodySchema = z.object({ status: z.enum(['open', 'fulfilled']) });
    const parsed = bodySchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      reply.code(400);
      return {
        ok: false,
        error: 'Status must be open or fulfilled.',
        code: 'INVALID_STATUS',
      };
    }

    const result = await db.query(
      `UPDATE wanted_items
       SET status = $2, updated_at = NOW()
       WHERE id = $1 AND buyer_id = $3 AND status IN ('open', 'fulfilled')`,
      [id, parsed.data.status, userId],
    );
    if (!result.rowCount) {
      reply.code(404);
      return { ok: false, error: 'Request not found or no longer editable.', code: 'NOT_FOUND' };
    }
    return { ok: true, status: parsed.data.status };
  });

  // ── POST /wanted-items/:id/responses — a seller answers a request ─────────
  // The two-sided completion of "In Search Of": a seller who sees demand
  // matching their own stock offers a listing against the request, and the
  // buyer is notified (wanted_item_response), deep-linked to the offered
  // listing. Ownership + active status are validated server-side — a seller can
  // only answer with a listing they actually have and can sell. One answer per
  // seller per request; a later answer replaces the earlier one.
  app.post('/wanted-items/:id/responses', async (request, reply) => {
    const userId = (request as any).authUser?.userId as string | undefined;
    if (!userId) return unauthorized(reply);

    const { id } = idParamSchema.parse(request.params);
    const bodySchema = z.object({ listingId: z.string().min(2).max(120) });
    const parsed = bodySchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      reply.code(400);
      return { ok: false, error: 'A listing is required.', code: 'INVALID_RESPONSE' };
    }
    const { listingId } = parsed.data;

    // The request must exist and still be open.
    const wantedResult = await readDb.query<{ id: string; buyer_id: string; query: string }>(
      `SELECT id, buyer_id, query FROM wanted_items WHERE id = $1 AND status = 'open' LIMIT 1`,
      [id],
    );
    const wantedItem = wantedResult.rows[0];
    if (!wantedItem) {
      reply.code(404);
      return { ok: false, error: 'Request not found or no longer open.', code: 'NOT_FOUND' };
    }

    // The offered listing must belong to this seller and be active — a seller
    // can only answer with something they can actually sell.
    const listingResult = await readDb.query<{ id: string; seller_id: string }>(
      `SELECT id, seller_id FROM listings WHERE id = $1 AND status = 'active' LIMIT 1`,
      [listingId],
    );
    const listing = listingResult.rows[0];
    if (!listing || listing.seller_id !== userId) {
      reply.code(403);
      return {
        ok: false,
        error: 'You can only answer with one of your active listings.',
        code: 'LISTING_NOT_OWNED',
      };
    }

    // One answer per (request, seller): a later answer replaces the earlier
    // listing rather than stacking a duplicate.
    const responseId = `wresp_${crypto.randomUUID()}`;
    await db.query(
      `INSERT INTO wanted_item_responses (id, wanted_item_id, seller_id, listing_id)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (wanted_item_id, seller_id)
       DO UPDATE SET listing_id = EXCLUDED.listing_id, updated_at = NOW()`,
      [responseId, id, userId, listingId],
    );

    // Notify the buyer — deep-linked to the offered listing. The idempotency
    // key pins (request, seller), so a replaced answer does not re-notify. The
    // queue is best-effort: a notification failure never rolls back the durable
    // answer record.
    void queueUserNotification({
      userId: wantedItem.buyer_id,
      title: 'Someone has a match for your request',
      body: `A seller replied to your "In Search Of" request: "${wantedItem.query}"`,
      eventType: 'wanted_item_response',
      payload: { wantedItemId: id, listingId, sellerId: userId },
      route: { screen: 'ItemDetail', params: { itemId: listingId } },
      idempotencyKey: `wanted_response_${id}_${userId}`,
    }).catch(() => undefined);

    return { ok: true, responded: true };
  });
};