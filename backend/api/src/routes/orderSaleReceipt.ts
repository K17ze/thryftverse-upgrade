/**
 * Order sale receipt — GET /orders/:orderId/sale-receipt.
 *
 * W28-A (VideoReceipt parity): every purchase made during a live show
 * exposes the sale moment back to the parties — the lot's bid→sold event
 * sequence plus the clip of the moment inside the show recording, behind a
 * bounded retention window (config.saleReceiptRetentionDays, default 60d).
 *
 * Linkage: orders.id ← live_lots.order_id (set by the lot engine's
 * settlement path) → live_lots.session_id → live_shopping_sessions.
 *
 * Honesty contract — nothing here is fabricated:
 *  - The timeline is derived live from the two append-only ledgers
 *    (live_lot_events lifecycle rows + live_shopping_bids for the lot).
 *  - The only real recording artifact today is the whole-show
 *    live_shopping_sessions.recording_url, persisted by the LiveKit
 *    'egress_ended' webhook (routes/streaming.ts). No per-lot clip egress
 *    exists — clip.startSeconds/endSeconds carry the honest segment
 *    bounds inside that recording so clients can seek, and
 *    clip.source 'session_recording' says exactly what the URL is.
 *  - When no recording exists the clip reports an honest reason
 *    ('recording_disabled' | 'pending' | 'no_recording' | 'expired') and
 *    url is always null — the UI renders "no recording captured".
 *
 * Access: buyer, seller, or admin only. The clip URL never leaves this
 * party-gated response — it is not embedded in the order payload, list
 * feeds, or any public serialization.
 *
 * Persistence: each read upserts order_sale_receipts (migration 349) so the
 * receipt has a durable issued record (audit + a seam for a future real
 * per-lot clip object). clip_url is intentionally never written — the
 * authoritative URL is re-derived from the session row on every request so
 * a revoked/rotated recording can't be served stale. The upsert is
 * best-effort: on an unmigrated schema the computed receipt still returns.
 */
import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { config } from '../config.js';
import { logger } from '../lib/logger.js';
import { lotEgressConfigured } from '../lib/streaming/lotEgress.js';
import type { LotClipEgressStatus } from '../lib/streaming/lotEgress.js';

type OrderRow = {
  id: string;
  buyer_id: string;
  seller_id: string;
  created_at: string;
};

type LotSessionRow = {
  lot_id: string;
  session_id: string;
  listing_id: string;
  lot_number: number;
  lot_status: string;
  currency: string;
  high_bid_minor: string;
  winner_id: string | null;
  lot_opens_at: string | null;
  lot_closed_at: string | null;
  session_title: string;
  session_status: string;
  host_user_id: string;
  recording_url: string | null;
  recording_enabled: boolean;
  session_started_at: string | null;
  session_ended_at: string | null;
  /** Per-lot clip artifact URL persisted by the egress_ended webhook
   *  (migration 353). NULL on pre-353 schemas and whenever no confirmed
   *  clip exists — the read path only ever serves this, never a guess. */
  lot_clip_url: string | null;
  clip_egress_status: LotClipEgressStatus | null;
};

type LotEventRow = {
  event_type: string;
  event_version: number;
  actor_id: string | null;
  payload: Record<string, unknown> | null;
  created_at: string;
};

type LotBidRow = {
  id: string;
  bidder_id: string;
  amount: string;
  created_at: string;
};

/** Timeline entry the receipt surfaces — a sanitized projection of the
 *  ledger rows, never the raw payload blob (payloads can carry internal
 *  fields like reservePriceMinor the parties don't need). */
type ReceiptTimelineEntry = {
  type: string;
  at: string;
  actorId?: string | null;
  amountGbp?: number | null;
  orderId?: string | null;
  extensionCount?: number | null;
};

/** Clip verdict — each non-'available' state is an honest reason, never a
 *  fabricated clip. */
export type SaleReceiptClipStatus =
  | 'available'
  | 'pending'
  | 'no_recording'
  | 'recording_disabled'
  | 'expired';

const paramsSchema = z.object({ orderId: z.string().min(4).max(64) });

const asNumber = (value: unknown): number | null => {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

/** Seconds between two ISO timestamps, clamped at 0; null when either end
 *  is missing or unparseable — never a guessed offset. */
const secondsBetween = (from: string | null, to: string | null): number | null => {
  if (!from || !to) return null;
  const start = Date.parse(from);
  const end = Date.parse(to);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return Math.max(0, Math.round((end - start) / 1000));
};

async function saleReceiptTableAvailable(db: Pool): Promise<boolean> {
  const result = await db.query<{ ready: boolean }>(
    `SELECT to_regclass('public.order_sale_receipts') IS NOT NULL AS ready`,
  );
  return result.rows[0]?.ready === true;
}

/** Whether migration 353's per-lot clip columns exist on live_lots. When
 *  they don't, the lot query runs without them and clip state stays at the
 *  honest defaults (no clip URL, egress 'none'). */
async function liveLotClipColumnsAvailable(db: Pool): Promise<boolean> {
  const result = await db.query<{ ready: boolean }>(
    `SELECT COUNT(*) = 2 AS ready
       FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'live_lots'
        AND column_name IN ('clip_url', 'clip_egress_status')`,
  );
  return result.rows[0]?.ready === true;
}

/** Whitelisted projection of a live_lot_events row onto the receipt
 *  timeline. Internal payload fields (reserve, closeReason, settlement
 *  internals) stay server-side. */
function mapLotEvent(row: LotEventRow): ReceiptTimelineEntry {
  const entry: ReceiptTimelineEntry = {
    type: row.event_type,
    at: row.created_at,
    actorId: row.actor_id,
  };
  const payload = row.payload ?? {};
  switch (row.event_type) {
    case 'lot.sold': {
      const amountMinor = asNumber(payload.highBidMinor);
      if (amountMinor !== null) entry.amountGbp = amountMinor / 100;
      break;
    }
    case 'lot.closed': {
      const amountMinor = asNumber(payload.highBidMinor);
      if (amountMinor !== null) entry.amountGbp = amountMinor / 100;
      break;
    }
    case 'lot.extension': {
      const count = asNumber(payload.extensionCount);
      if (count !== null) entry.extensionCount = count;
      break;
    }
    case 'lot.order_created':
    case 'lot.payment_reserved': {
      if (typeof payload.orderId === 'string') entry.orderId = payload.orderId;
      break;
    }
    default:
      break;
  }
  return entry;
}

export interface OrderSaleReceiptRouteDeps {
  app: FastifyInstance;
  db: Pool;
}

export function registerOrderSaleReceiptRoutes({ app, db }: OrderSaleReceiptRouteDeps): void {
  app.get('/orders/:orderId/sale-receipt', async (request, reply) => {
    const { orderId } = paramsSchema.parse(request.params);
    const userId = request.authUser?.userId;
    const isAdmin = request.authUser?.role === 'admin';

    if (!userId) {
      reply.code(401);
      return { ok: false, error: 'Authentication required', code: 'UNAUTHORIZED' };
    }

    const orderResult = await db.query<OrderRow>(
      `SELECT id, buyer_id, seller_id, created_at::text
         FROM orders
        WHERE id = $1
        LIMIT 1`,
      [orderId],
    );
    const order = orderResult.rows[0];
    if (!order) {
      reply.code(404);
      return { ok: false, error: 'Order not found', code: 'ORDER_NOT_FOUND' };
    }
    if (order.buyer_id !== userId && order.seller_id !== userId && !isAdmin) {
      reply.code(403);
      return {
        ok: false,
        error: 'Forbidden: sale receipts are only available to the order parties',
        code: 'FORBIDDEN',
      };
    }

    // Order → lot → session. live_lots.order_id is stamped by the lot
    // engine's settlement path; a plain (non-live) order has no lot row and
    // gets an honest null receipt rather than a fabricated one.
    // The per-lot clip columns arrive with migration 353 — probe once and
    // project NULLs on older schemas so the receipt still computes.
    const clipColumnsReady = await liveLotClipColumnsAvailable(db);
    const lotResult = await db.query<LotSessionRow>(
      `SELECT
         l.id            AS lot_id,
         l.session_id    AS session_id,
         l.listing_id    AS listing_id,
         l.lot_number    AS lot_number,
         l.status        AS lot_status,
         l.currency      AS currency,
         l.high_bid_minor AS high_bid_minor,
         l.winner_id     AS winner_id,
         l.opens_at::text AS lot_opens_at,
         l.closed_at::text AS lot_closed_at,
         s.title         AS session_title,
         s.status        AS session_status,
         s.host_user_id  AS host_user_id,
         s.recording_url AS recording_url,
         s.recording_enabled AS recording_enabled,
         s.started_at::text AS session_started_at,
         s.ended_at::text   AS session_ended_at,
         ${clipColumnsReady ? 'l.clip_url' : 'NULL'} AS lot_clip_url,
         ${clipColumnsReady ? 'l.clip_egress_status' : 'NULL'} AS clip_egress_status
       FROM live_lots l
       JOIN live_shopping_sessions s ON s.id = l.session_id
      WHERE l.order_id = $1
      ORDER BY l.updated_at DESC
      LIMIT 1`,
      [orderId],
    );
    const lot = lotResult.rows[0];
    if (!lot) {
      // Not a live-sale order — the honest absence. Not an error.
      return { ok: true, receipt: null };
    }

    // The two real ledgers, merged into one sale-moment sequence.
    const [eventsResult, bidsResult] = await Promise.all([
      db.query<LotEventRow>(
        `SELECT event_type, event_version, actor_id, payload, created_at::text
           FROM live_lot_events
          WHERE lot_id = $1
          ORDER BY created_at ASC, event_version ASC`,
        [lot.lot_id],
      ),
      db.query<LotBidRow>(
        `SELECT id, bidder_id, amount::text, created_at::text
           FROM live_shopping_bids
          WHERE lot_id = $1
          ORDER BY created_at ASC, id ASC`,
        [lot.lot_id],
      ),
    ]);

    const timeline: ReceiptTimelineEntry[] = [
      ...bidsResult.rows.map((bid): ReceiptTimelineEntry => ({
        type: 'bid',
        at: bid.created_at,
        actorId: bid.bidder_id,
        amountGbp: asNumber(bid.amount),
      })),
      ...eventsResult.rows.map(mapLotEvent),
    ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));

    // Sale moment + retention window. The 'lot.sold' event timestamp is the
    // authoritative sale instant; closed_at/order created_at are fallbacks
    // for rows that predate the event log.
    const soldEvent = eventsResult.rows.find((row) => row.event_type === 'lot.sold');
    const soldAt = soldEvent?.created_at ?? lot.lot_closed_at ?? order.created_at;
    const retentionDays = config.saleReceiptRetentionDays;
    const soldAtMs = Date.parse(soldAt);
    const receiptExpiresAt = Number.isFinite(soldAtMs)
      ? new Date(soldAtMs + retentionDays * 24 * 60 * 60 * 1000).toISOString()
      : null;
    const expired = receiptExpiresAt !== null && Date.now() > Date.parse(receiptExpiresAt);

    // Segment bounds inside the session recording — the real moments, not
    // estimates. session_started_at anchors the recording timeline.
    const openedEvent = eventsResult.rows.find((row) => row.event_type === 'lot.opened');
    const clipStartSeconds = secondsBetween(
      lot.session_started_at,
      openedEvent?.created_at ?? lot.lot_opens_at,
    );
    const clipEndSeconds = secondsBetween(
      lot.session_started_at,
      lot.lot_closed_at,
    );

    // Clip verdict — ordered so expiry always wins over availability.
    // Both candidate URLs must be webhook-persisted http(s) locations; a
    // bare filename or a computed guess is never served.
    const isFetchableUrl = (value: unknown): value is string =>
      typeof value === 'string' && /^https?:\/\//.test(value);
    const lotClipUrl = isFetchableUrl(lot.lot_clip_url) ? lot.lot_clip_url : null;
    const sessionRecordingUrl = isFetchableUrl(lot.recording_url) ? lot.recording_url : null;
    const egressConfigured = lotEgressConfigured();
    const clipEgressStatus: LotClipEgressStatus = lot.clip_egress_status ?? 'none';

    let clipStatus: SaleReceiptClipStatus;
    let clipUrl: string | null = null;
    let clipSource: 'lot_clip' | 'session_recording' | null = null;
    if (expired) {
      clipStatus = 'expired';
    } else if (lotClipUrl) {
      // The per-lot clip is the exact sale-moment artifact — prefer it.
      clipStatus = 'available';
      clipUrl = lotClipUrl;
      clipSource = 'lot_clip';
    } else if (sessionRecordingUrl) {
      clipStatus = 'available';
      clipUrl = sessionRecordingUrl;
      clipSource = 'session_recording';
    } else if (!lot.recording_enabled && !egressConfigured) {
      // Neither the session recording nor per-lot egress could have
      // produced an artifact — the honest "nothing was capturing" state.
      clipStatus = 'recording_disabled';
    } else if (clipEgressStatus === 'recording' || lot.session_status !== 'ended') {
      // A lot egress is still in flight (webhook confirmation pending) or
      // the show is still on air.
      clipStatus = 'pending';
    } else {
      clipStatus = 'no_recording';
    }

    // Durable issued record — best-effort; the computed receipt is the
    // response either way. clip_url is persisted only when the served clip
    // is a real per-lot egress artifact (source 'lot_clip') — the
    // session-recording URL stays re-derived per request so a rotated show
    // recording can't be served stale from a stored copy.
    const durableClipUrl = clipSource === 'lot_clip' ? clipUrl : null;
    let issuedAt: string | null = null;
    try {
      if (await saleReceiptTableAvailable(db)) {
        const upsert = await db.query<{ issued_at: string }>(
          `INSERT INTO order_sale_receipts
             (id, order_id, lot_id, session_id, buyer_id, seller_id,
              sold_at, sale_price_minor, currency,
              clip_url, clip_start_seconds, clip_end_seconds, clip_status,
              receipt_expires_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
           ON CONFLICT (order_id) DO UPDATE SET
             clip_url = EXCLUDED.clip_url,
             clip_start_seconds = EXCLUDED.clip_start_seconds,
             clip_end_seconds = EXCLUDED.clip_end_seconds,
             clip_status = EXCLUDED.clip_status,
             updated_at = NOW()
           RETURNING issued_at::text`,
          [
            `osr_${orderId}`,
            orderId,
            lot.lot_id,
            lot.session_id,
            order.buyer_id,
            order.seller_id,
            soldAt,
            Math.trunc(asNumber(lot.high_bid_minor) ?? 0),
            lot.currency,
            durableClipUrl,
            clipStartSeconds,
            clipEndSeconds,
            clipStatus,
            receiptExpiresAt ?? soldAt,
          ],
        );
        issuedAt = upsert.rows[0]?.issued_at ?? null;
      }
    } catch (error) {
      // A receipt-read must never fail on the audit write — log and serve.
      logger.warn({ err: error, orderId }, '[sale-receipt] receipt upsert failed; serving computed receipt');
    }

    return {
      ok: true,
      receipt: {
        orderId,
        lotId: lot.lot_id,
        sessionId: lot.session_id,
        sessionTitle: lot.session_title,
        listingId: lot.listing_id,
        lotNumber: lot.lot_number,
        soldAt,
        salePriceGbp: (asNumber(lot.high_bid_minor) ?? 0) / 100,
        currency: lot.currency,
        receiptExpiresAt,
        expired,
        issuedAt,
        clip: {
          status: clipStatus,
          url: clipUrl,
          startSeconds: clipStartSeconds,
          endSeconds: clipEndSeconds,
          source: clipSource,
          // Truthful egress metadata: whether per-lot clip capture is
          // configured at all, and the lot's persisted egress lifecycle.
          // 'pending'/'no_recording'/'recording_disabled' verdicts stay
          // explainable from these two fields alone.
          egress: {
            configured: egressConfigured,
            status: clipEgressStatus,
          },
        },
        timeline,
      },
    };
  });
}
