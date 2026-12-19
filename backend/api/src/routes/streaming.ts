import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool } from "pg";
import { z } from "zod";
import {
  getStreamProvider,
  type StreamRoom,
} from "../lib/streaming/index.js";
import { publishRealtimeEvent } from "../lib/realtime.js";
import { config } from "../config.js";
import { logger } from "../lib/logger.js";
import {
  LIVE_LOT_ANTI_SNIPE_EXTENSION_SECONDS,
  LIVE_LOT_ANTI_SNIPE_MAX_EXTENSIONS,
  LIVE_LOT_ANTI_SNIPE_WINDOW_MS,
  sweepDueLiveLots,
} from "./liveLotEngine.js";
import { moderateListingText } from "../lib/moderation/moderationService.js";
import { scanMessageForScamPatterns } from "../lib/messageScamScanner.js";
import { recordConsumerReport } from "../lib/safetyCaseService.js";
import { writeAuditEvent } from "../lib/immutableAudit.js";
import { createRuntimeId, roundTo } from "../lib/workerHelpers.js";
import { resolveProxyBidPlan } from "../lib/auctionProxyBidding.js";
import { maskBidderHandle } from "../lib/bidderHandle.js";

/**
 * Signature of the notification queueing seam — mirrors `queueUserNotification`
 * in src/index.ts / lib/workerRuntime.ts. Injected by the caller when available;
 * otherwise the go-live fan-out lazily falls back to the worker-runtime copy
 * (which binds the same db/redis singletons the API process uses).
 */
type QueueUserNotification = (input: {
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

type StreamingRouteDependencies = {
  app: FastifyInstance;
  db: Pool;
  createApiError: (code: string, message: string, details?: Record<string, unknown>) => Error;
  resolveAuthenticatedUserId: (request: FastifyRequest) => string;
  /** Optional injected notification producer (the index.ts copy). */
  queueUserNotification?: QueueUserNotification;
};

type LiveShoppingSessionRow = {
  id: string;
  title: string;
  host_user_id: string;
  status: string;
  room_url: string;
  recording_url: string | null;
  recording_enabled: boolean;
  max_viewers: number;
  viewer_count: number;
  metadata: Record<string, unknown>;
  created_at: string;
  started_at: string | null;
  ended_at: string | null;
  /** Migration 297 — host-declared go-live time for scheduled shows. */
  scheduled_start_at?: string | null;
  /** Migration 357 — aggregate like (heart) counter. Optional so a
   *  pre-357 schema simply maps 0. */
  like_count?: string | null;
};

type LiveShoppingChatMessageRow = {
  id: string;
  session_id: string;
  user_id: string;
  user_name: string;
  message: string;
  type: string;
  is_seller: boolean;
  moderation_state: string;
  created_at: string;
};

type LiveShoppingBidRow = {
  id: string;
  session_id: string;
  listing_id: string;
  lot_number: number;
  bidder_id: string;
  amount: string;
  created_at: string;
};

type LiveShoppingCurrentLotRow = {
  session_id: string;
  listing_id: string;
  lot_number: number;
  current_price: string;
  bid_count: number;
  updated_at: string;
  /** From migration 186 — the current high bidder on the projection row
   *  (TEXT since migration 360 — the original UUID column could never hold
   *  a users.id and every bid's projection UPDATE failed 22P02). */
  high_bidder_id?: string | null;
  /** Projection-row lifecycle fields — cleared on a cross-lot re-pin so a
   *  new lot never inherits the previous lot's leader/winner/countdown. */
  status?: string;
  opens_at?: string | null;
  closes_at?: string | null;
  winner_id?: string | null;
  /** Joined from users for the current high bidder only (1 row) — the raw
   *  material for the eBay-grammar `bidderHandleMasked` projection. Never
   *  emitted itself. */
  high_bidder_username?: string | null;
  /** Joined from the authoritative live_lots row (NULL when no lot row is
   *  linked). Preferred order: open/closing, then the most recently
   *  updated terminal lot so a winner can still settle after reload. */
  lot_id?: string | null;
  lot_status?: string | null;
  lot_winner_id?: string | null;
  lot_order_id?: string | null;
  /** The hold the lot's order owns, judged by the database at the instant this
   *  projection is read. Absent/null when the lot has no order or the order has
   *  no reservation — "no hold" and "the hold is live" are different facts, and
   *  the mobile lot surface renders a line only when it is given one. */
  lot_reservation_status?: string | null;
  lot_reservation_expires_at?: string | null;
  lot_reservation_expired?: boolean | null;
  lot_closes_at?: string | null;
  lot_extension_count?: number | null;
  lot_min_increment_minor?: string | null;
  lot_start_price_minor?: string | null;
  /** Listing identity for the pinned-product surface (title/image). */
  lot_title?: string | null;
  lot_image_url?: string | null;
  /** Migration 357 — host-declared fixed buy-now price (minor units);
   *  NULL means the lot is auction-only. */
  lot_buy_now_price_minor?: string | null;
  /** Migration 359 — postage posture captured on the lot snapshot at
   *  schedule time (NULL on snapshots written before the columns). */
  lot_shipping_payer?: string | null;
  lot_shipping_method?: string | null;
  lot_postage_free_shipping?: boolean | null;
};

type LiveLotRow = {
  id: string;
  session_id: string;
  listing_id: string;
  position: number;
  status: string;
  currency: string;
  start_price_minor: string;
  reserve_price_minor: string | null;
  min_increment_minor: string;
  opens_at: string | null;
  closes_at: string | null;
  version: number;
  high_bid_id: string | null;
  high_bid_minor: string;
  high_bidder_id: string | null;
  winner_id: string | null;
  order_id: string | null;
  extension_count: number;
  /** Migration 357 — host-declared fixed buy-now price (minor units);
   *  NULL means the lot is auction-only. */
  buy_now_price_minor?: string | null;
  /** Joined from live_lot_snapshots (seller captured at schedule time). */
  seller_id?: string | null;
  /** Joined from listings — the live status re-checked before a bid lands. */
  listing_status?: string | null;
  /** Snapshot-first title for the lot — notification/outbid copy context. */
  lot_title?: string | null;
};

/** Row shape returned by the clientBidId replay lookup. */
type LiveShoppingBidReplayRow = {
  id: string;
  session_id: string;
  listing_id: string;
  lot_number: number;
  lot_id: string | null;
  bidder_id: string;
  amount: string;
  /** Migration 358 — armed ceiling / proxy flag echoed on replay so a
   *  retried ceiling bid reports the same contract as the original. */
  max_bid_gbp: string | null;
  is_proxy: boolean;
  /** Migration 186 — durable outcome fields; the read-only lookup reports
   *  a committed 'rejected' row honestly instead of implying acceptance. */
  status?: string;
  rejection_code?: string | null;
  created_at: string;
};

const createSessionSchema = z.object({
  title: z.string().trim().min(1).max(200),
  recordingEnabled: z.boolean().optional().default(false),
  maxViewers: z.number().int().min(0).max(100_000).optional().default(0),
  // Optional scheduled go-live time (ISO 8601). When present and in the
  // future, the provider room is deferred until /start — a LiveKit room
  // created now would sit empty and be reaped by emptyTimeout (300s) long
  // before the scheduled start.
  scheduledStartAt: z
    .string()
    .datetime({ offset: true })
    .refine((value) => Date.parse(value) > Date.now(), {
      message: "scheduledStartAt must be in the future",
    })
    .optional(),
});

const roomIdParamsSchema = z.object({
  roomId: z.string().min(2).max(200),
});

const tokenBodySchema = z.object({
  role: z.enum(["host", "viewer"]),
});

const sessionIdParamsSchema = z.object({
  sessionId: z.string().min(2).max(200),
});

const sendChatSchema = z.object({
  message: z.string().trim().min(1).max(500),
});

const chatQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  before: z.string().optional(),
});

const setCurrentLotSchema = z.object({
  listingId: z.string().trim().min(1).max(200),
  lotNumber: z.number().int().min(0),
});

const viewerModerationSchema = z.object({
  userId: z.string().min(2).max(200),
});

const placeBidSchema = z
  .object({
    amount: z.coerce.number().positive().max(1_000_000),
    clientBidId: z.string().uuid().optional(),
    /** The lot the bid attempt was created for (live_lots aggregate id or
     *  its listing_id — the client pins whichever identity it holds). When
     *  present the bid is applied ONLY while that lot is still the
     *  session's pinned lot: after a rollover the request 409s with
     *  LOT_MISMATCH rather than retargeting whatever lot is now on screen.
     *  Optional so older clients keep working, but the viewer app always
     *  sends it — an attempt's lot is part of its identity. */
    lotId: z.string().trim().min(1).max(200).optional(),
    /** Optional proxy ceiling in the same GBP-major units as `amount` — the
     *  max the bidder authorises the engine to defend up to. Migration 358
     *  persists it as live_shopping_bids.max_bid_gbp; resolution reuses the
     *  auction proxy engine (lib/auctionProxyBidding.ts). */
    ceiling: z.coerce.number().positive().max(1_000_000).optional(),
  })
  .refine(
    (value) => value.ceiling === undefined || value.ceiling >= value.amount,
    { message: "ceiling must be greater than or equal to amount" },
  );

const unauthorized = (reply: FastifyReply) => {
  reply.code(401);
  return { ok: false, error: "Unauthorized", code: "UNAUTHORIZED" };
};

const mapRowToStreamRoom = (
  row: LiveShoppingSessionRow,
): StreamRoom & { likeCount: number } => ({
  roomId: row.id,
  title: row.title,
  hostUserId: row.host_user_id,
  status: row.status as StreamRoom["status"],
  roomUrl: row.room_url,
  recordingUrl: row.recording_url ?? undefined,
  recordingEnabled: row.recording_enabled,
  viewerCount: row.viewer_count,
  createdAt: row.created_at,
  startedAt: row.started_at ?? undefined,
  endedAt: row.ended_at ?? undefined,
  scheduledStartAt: row.scheduled_start_at ?? undefined,
  // Migration 357 — aggregate like counter. Absent on unmigrated schemas
  // (SELECT * never returns the column) so it maps to an honest 0.
  likeCount: Number(row.like_count ?? 0),
});

const persistSession = async (
  db: Pool,
  room: StreamRoom,
  recordingEnabled: boolean,
  maxViewers: number,
  scheduledStartAt?: string | null,
): Promise<LiveShoppingSessionRow> => {
  const result = await db.query<LiveShoppingSessionRow>(
    `INSERT INTO live_shopping_sessions
       (id, title, host_user_id, status, room_url, recording_enabled, max_viewers, viewer_count, created_at, started_at, ended_at, scheduled_start_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
     ON CONFLICT (id) DO UPDATE SET
       title = EXCLUDED.title,
       status = EXCLUDED.status,
       room_url = EXCLUDED.room_url,
       recording_enabled = EXCLUDED.recording_enabled,
       max_viewers = EXCLUDED.max_viewers,
       viewer_count = EXCLUDED.viewer_count,
       started_at = EXCLUDED.started_at,
       ended_at = EXCLUDED.ended_at,
       scheduled_start_at = EXCLUDED.scheduled_start_at
     RETURNING *`,
    [
      room.roomId,
      room.title,
      room.hostUserId,
      room.status,
      room.roomUrl,
      recordingEnabled,
      maxViewers,
      room.viewerCount,
      room.createdAt,
      room.startedAt ?? null,
      room.endedAt ?? null,
      scheduledStartAt ?? null,
    ],
  );
  return result.rows[0];
};

const fetchSessionRow = async (
  db: Pool,
  roomId: string,
): Promise<LiveShoppingSessionRow | null> => {
  const result = await db.query<LiveShoppingSessionRow>(
    `SELECT * FROM live_shopping_sessions WHERE id = $1 LIMIT 1`,
    [roomId],
  );
  return result.rows[0] ?? null;
};

const liveSessionTopic = (sessionId: string) => `live.session:${sessionId}`;

// ── Session summary reads (migration 412) ────────────────────────────
//
// The persisted per-session performance record. The title/identity comes
// from the session row (single source of truth — the summary table
// denormalises nothing but host_user_id, which exists so the host-scoped
// history filter needs no join predicate). peak_viewers stays NULL when no
// peak was evidenced at end; the mapper passes it through so the surface
// can fail closed on it.

type LiveSessionSummaryRow = {
  session_id: string;
  title: string;
  ended_at: string;
  viewer_count_at_end: string | number;
  peak_viewers: string | number | null;
  lots_shown: string | number;
  lots_sold: string | number;
  gmv_minor: string | number;
  clips_requested: string | number;
  clips_ended: string | number;
  clips_failed: string | number;
};

const mapSessionSummaryRow = (row: LiveSessionSummaryRow) => ({
  sessionId: row.session_id,
  title: row.title,
  endedAt: row.ended_at,
  viewerCountAtEnd: Number(row.viewer_count_at_end),
  // Fail-closed: null is "no peak evidence" — never coerced to 0.
  peakViewers: row.peak_viewers == null ? null : Number(row.peak_viewers),
  lotsShown: Number(row.lots_shown),
  lotsSold: Number(row.lots_sold),
  gmvMinor: Number(row.gmv_minor),
  clipsRequested: Number(row.clips_requested),
  clipsEnded: Number(row.clips_ended),
  clipsFailed: Number(row.clips_failed),
});

const readSessionSummaries = async (
  db: Pool,
  args: { hostUserId: string; sessionId?: string; limit: number },
) => {
  const conditions = ["sm.host_user_id = $1"];
  const params: unknown[] = [args.hostUserId];
  if (args.sessionId) {
    params.push(args.sessionId);
    conditions.push(`sm.session_id = $${params.length}`);
  }
  params.push(args.limit);
  const result = await db.query<LiveSessionSummaryRow>(
    `SELECT sm.session_id, s.title, sm.ended_at, sm.viewer_count_at_end, sm.peak_viewers,
            sm.lots_shown, sm.lots_sold, sm.gmv_minor,
            sm.clips_requested, sm.clips_ended, sm.clips_failed
       FROM live_session_summaries sm
       JOIN live_shopping_sessions s ON s.id = sm.session_id
      WHERE ${conditions.join(" AND ")}
      ORDER BY sm.ended_at DESC, sm.session_id ASC
      LIMIT $${params.length}`,
    params,
  );
  return result.rows.map(mapSessionSummaryRow);
};

const activeViewersBySession = new Map<string, Set<string>>();

// ── Peak viewer tracking (migration 412) ─────────────────────────────
//
// The peak tracked concurrent viewers per session — updated on every viewer
// token issuance, where the in-memory membership set is the authoritative
// live count (the viewer_count column is deliberately never incremented —
// bidTransaction.test.ts pins that). This is the ONLY place peak viewership
// exists: the set dies with the process, so a session ended by a process
// that never issued a viewer token for it has no peak evidence — the
// summary record keeps peak_viewers NULL (fail-closed, §37.5) and the
// seller surface renders no peak line rather than a fabricated zero.
//
// Entries are consumed at end (the session is over) and the map is bounded
// in insertion order — the same single-instance convention as the like
// bucket above. Pruning a live session's entry costs only a NULL peak at
// its end; it never fabricates a number.
const peakViewersBySession = new Map<string, number>();
const LIVE_PEAK_TRACK_MAX_KEYS = 5_000;

const trackPeakViewers = (sessionId: string, concurrent: number): void => {
  if (peakViewersBySession.size >= LIVE_PEAK_TRACK_MAX_KEYS) {
    // Bound the map: drop the oldest ~10% (insertion order) — those are the
    // longest-running sessions, and losing a peak entry only means an
    // honest NULL at end, never a wrong number.
    const overflow = Math.max(1, Math.floor(LIVE_PEAK_TRACK_MAX_KEYS * 0.1));
    const iterator = peakViewersBySession.keys();
    for (let i = 0; i < overflow; i += 1) {
      const next = iterator.next();
      if (next.done) break;
      peakViewersBySession.delete(next.value);
    }
  }
  const previous = peakViewersBySession.get(sessionId) ?? 0;
  if (concurrent > previous) {
    peakViewersBySession.set(sessionId, concurrent);
  }
};

// ── Host viewer moderation ───────────────────────────────────────────
//
// Per-stream moderation state lives on live_shopping_sessions.metadata
// (JSONB, migration 113) under `viewerModeration.muted` — a map of
// userId → { mutedAt, mutedBy }. No live-shopping participant/member
// table exists, and the state is small and session-scoped, so the
// metadata column holds it without a new migration. persistSession's
// ON CONFLICT clause never touches metadata, so moderation state survives
// start/end lifecycle writes.
//
// Semantics:
//   mute   — the viewer cannot send chat messages in this stream and
//            cannot obtain a new viewer token (a kicked-and-muted viewer
//            stays out). Reversible via unmute.
//   kick   — ejects the viewer now: they are dropped from the in-memory
//            viewer set and a live.viewer.kicked event tells connected
//            clients to remove them. A kicked viewer may rejoin with a
//            fresh viewer token unless they are also muted.
//   unmute — clears the mute entry; chat and rejoin are restored.
//
// Every action is host-or-admin only (fail-closed 403), the host can
// never be a target, and each action lands on the immutable audit chain
// (principalType 'consumer') plus the session realtime topic so all
// connected clients converge on the new state.

type LiveViewerMuteEntry = {
  mutedAt: string;
  mutedBy: string;
};

const readMutedViewers = (
  row: LiveShoppingSessionRow,
): Record<string, LiveViewerMuteEntry> => {
  const metadata = row.metadata;
  if (!metadata || typeof metadata !== "object") return {};
  const moderation = (metadata as Record<string, unknown>).viewerModeration;
  if (!moderation || typeof moderation !== "object") return {};
  const muted = (moderation as Record<string, unknown>).muted;
  if (!muted || typeof muted !== "object") return {};
  return muted as Record<string, LiveViewerMuteEntry>;
};

const isSessionHostOrAdmin = (
  row: LiveShoppingSessionRow,
  userId: string,
  request: FastifyRequest,
): boolean => row.host_user_id === userId || request.authUser?.role === "admin";

/**
 * Fire-and-forget audit write for host viewer moderation. The immutable
 * audit chain is the durable record; a write failure is logged for ops
 * follow-up but must never fail the moderation action itself.
 */
const auditViewerModeration = (
  db: Pool,
  input: {
    action: "live_stream.viewer_muted" | "live_stream.viewer_unmuted" | "live_stream.viewer_kicked";
    sessionId: string;
    actorUserId: string;
    targetUserId: string;
  },
): void => {
  void writeAuditEvent(db, {
    principalType: "consumer",
    principalId: input.actorUserId,
    action: input.action,
    resourceType: "live_session",
    resourceId: input.sessionId,
    reason: `host moderation on viewer ${input.targetUserId}`,
    outcome: "success",
    retentionClass: "standard",
  }).catch((error) => {
    logger.warn(
      {
        err: error,
        action: input.action,
        sessionId: input.sessionId,
        targetUserId: input.targetUserId,
      },
      "[streaming] viewer moderation audit write failed",
    );
  });
};

// ── Stream likes (hearts) ─────────────────────────────────────────────
//
// The like aggregate lives on live_shopping_sessions.like_count
// (migration 357) and is incremented atomically per POST. Hearts are a
// high-frequency engagement signal — a viewer may tap several times a
// second in bursts — so the write is guarded by a per-viewer token
// bucket rather than a global route limit. Mirrors the in-memory bucket
// convention from routes/creatorAnalytics.ts (single-instance correct;
// per-key, so one abusive viewer cannot starve the room).
//
// Capacity 15 absorbs a genuine tap burst; the 4/sec refill caps the
// sustained per-viewer write rate well below chat's 30/min.

interface LiveLikeTokenBucket {
  tokens: number;
  lastRefill: number;
}

const LIVE_LIKE_BUCKET_CAPACITY = 15;
const LIVE_LIKE_BUCKET_REFILL_PER_SEC = 4;
const LIVE_LIKE_BUCKET_MAX_KEYS = 50_000;
const liveLikeBuckets = new Map<string, LiveLikeTokenBucket>();

const checkLiveLikeRateLimit = (key: string): boolean => {
  const now = Date.now();
  if (liveLikeBuckets.size >= LIVE_LIKE_BUCKET_MAX_KEYS) {
    // Bound the map: drop every entry idle for over an hour — those
    // viewers' streams have almost certainly ended.
    for (const [bucketKey, bucket] of liveLikeBuckets) {
      if (now - bucket.lastRefill > 60 * 60_000) liveLikeBuckets.delete(bucketKey);
    }
  }
  const bucket = liveLikeBuckets.get(key);
  if (!bucket) {
    liveLikeBuckets.set(key, {
      tokens: LIVE_LIKE_BUCKET_CAPACITY - 1,
      lastRefill: now,
    });
    return true;
  }
  const elapsedSec = (now - bucket.lastRefill) / 1000;
  bucket.tokens = Math.min(
    LIVE_LIKE_BUCKET_CAPACITY,
    bucket.tokens + elapsedSec * LIVE_LIKE_BUCKET_REFILL_PER_SEC,
  );
  bucket.lastRefill = now;
  if (bucket.tokens < 1) {
    return false;
  }
  bucket.tokens -= 1;
  return true;
};

// ── Pinned chat message ────────────────────────────────────────────────
//
// The pinned message lives on live_shopping_sessions.metadata
// (JSONB, migration 113) under `pinnedMessage` — the same
// session-scoped metadata convention as viewerModeration above. The
// pinned row is a *reference* to a live_shopping_chat_messages row, not
// a copy, so pin/unpin writes stay O(1) and the resolved message always
// reflects its current moderation_state when read back.
//
// Semantics:
//   pin   — host/admin only; the target must be a visible chat message
//           in this session. Emits live.chat.pinned with the resolved
//           message so every connected viewer renders the pin.
//   unpin — host/admin only; clears the reference and emits
//           live.chat.unpinned. Idempotent — unpinning nothing is a
//           no-op that still emits (clients converge on "no pin").

type LivePinnedMessageRef = {
  messageId: string;
  pinnedAt: string;
  pinnedBy: string;
};

const readPinnedMessage = (
  row: LiveShoppingSessionRow,
): LivePinnedMessageRef | null => {
  const metadata = row.metadata;
  if (!metadata || typeof metadata !== "object") return null;
  const pinned = (metadata as Record<string, unknown>).pinnedMessage;
  if (!pinned || typeof pinned !== "object") return null;
  const ref = pinned as Record<string, unknown>;
  return typeof ref.messageId === "string"
    ? (ref as unknown as LivePinnedMessageRef)
    : null;
};

const pinChatSchema = z.object({
  messageId: z.string().min(2).max(200),
});

const fetchCurrentLotRow = async (
  db: Pool,
  sessionId: string,
): Promise<LiveShoppingCurrentLotRow | null> => {
  const result = await db.query<LiveShoppingCurrentLotRow>(
    `SELECT c.*,
            l.id AS lot_id,
            l.status AS lot_status,
            l.winner_id AS lot_winner_id,
            l.order_id AS lot_order_id,
             lot_hold.reservation_status AS lot_reservation_status,
             lot_hold.reservation_expires_at AS lot_reservation_expires_at,
             lot_hold.reservation_expired AS lot_reservation_expired,
            l.closes_at AS lot_closes_at,
            l.extension_count AS lot_extension_count,
            l.min_increment_minor AS lot_min_increment_minor,
            l.start_price_minor AS lot_start_price_minor,
            l.buy_now_price_minor AS lot_buy_now_price_minor,
            snap.shipping_payer AS lot_shipping_payer,
            snap.shipping_method AS lot_shipping_method,
            snap.postage_free_shipping AS lot_postage_free_shipping,
            COALESCE(snap.title, li.title) AS lot_title,
            COALESCE(snap.image_url, li.image_url) AS lot_image_url,
            hb.username AS high_bidder_username
       FROM live_shopping_current_lots c
       LEFT JOIN live_lots l
         ON l.session_id = c.session_id
        AND l.listing_id = c.listing_id
       LEFT JOIN live_lot_snapshots snap ON snap.lot_id = l.id
       LEFT JOIN listings li ON li.id = c.listing_id
       LEFT JOIN users hb ON hb.id = c.high_bidder_id
       LEFT JOIN LATERAL (
         -- The hold the lot's order owns, if it has one. order_id is NOT NULL
         -- UNIQUE on listing_checkout_reservations
         -- (db/migrations/067_backend_workflow_closure.sql:10), so this can add at
         -- most one row and never duplicates the lot. expired is judged here, at
         -- the same NOW() this projection reads, rather than by a device clock.
         SELECT r.status AS reservation_status,
                TO_CHAR(r.expires_at AT TIME ZONE 'UTC',
                        'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS reservation_expires_at,
                (r.status = 'active' AND r.expires_at <= NOW()) AS reservation_expired
           FROM listing_checkout_reservations r
          WHERE r.order_id = l.order_id
       ) lot_hold ON TRUE
      WHERE c.session_id = $1
      ORDER BY CASE WHEN l.status IN ('open', 'closing') THEN 0
                    WHEN l.status = 'sold' THEN 1 ELSE 2 END,
               l.updated_at DESC NULLS LAST
      LIMIT 1`,
    [sessionId],
  );
  return result.rows[0] ?? null;
};

/** Wire projection options for a live-chat row.
 *
 *  Privacy contract: the stored `user_name` column is NOT wire-safe — the
 *  send path has always written the author's raw user id into it, so it must
 *  never be emitted. The display handle is the eBay-grammar mask computed
 *  from the author's real username (the same contract as the bid wire), and
 *  the raw author id is revealed only to an entitled reader: the author
 *  themselves (own-row detection, held-row rendering) or a moderation
 *  entitlement holder (host/admin, who needs the id to mute/kick). */
type ChatRowProjectionOptions = {
  /** The author's username joined from users — the raw material for the
   *  masked handle. Missing degrades to 'u***', never to a raw id. */
  username?: string | null;
  /** The requesting viewer's id — the row keeps the author id only when it
   *  matches (self-detection for the author's own rows). */
  selfUserId?: string | null;
  /** True for a reader entitled to moderate the room (host/admin) — every
   *  row keeps its author id so the host console can target mute/kick. */
  revealAuthorId?: boolean;
};

const mapChatRow = (
  row: LiveShoppingChatMessageRow,
  opts: ChatRowProjectionOptions = {},
) => ({
  id: row.id,
  sessionId: row.session_id,
  // Fail-closed: null means "not entitled to this identity", never a raw-id
  // passthrough. Subscribers use the null for nothing — the wire never emits
  // a user id as an enumeration channel.
  userId:
    opts.revealAuthorId === true ||
    (opts.selfUserId != null && row.user_id === opts.selfUserId)
      ? row.user_id
      : null,
  userName: maskBidderHandle(opts.username),
  message: row.message,
  type: row.type,
  isSeller: row.is_seller,
  moderationState: row.moderation_state ?? 'visible',
  createdAt: row.created_at,
});

/** The author usernames for a set of chat rows — one bounded users read.
 *  The masked-handle raw material; a missing row simply masks as 'u***'. */
const fetchUsernamesByIds = async (
  db: Pool,
  userIds: readonly string[],
): Promise<Map<string, string | null>> => {
  const unique = [...new Set(userIds)];
  if (unique.length === 0) return new Map();
  const result = await db.query<{ id: string; username: string | null }>(
    `SELECT id, username FROM users WHERE id = ANY($1::text[])`,
    [unique],
  );
  return new Map(result.rows.map((row) => [row.id, row.username]));
};

/** A single author username — the send-path and pin-path lookup. */
const fetchUsernameById = async (
  db: Pool,
  userId: string,
): Promise<string | null> => {
  const result = await db.query<{ username: string | null }>(
    `SELECT username FROM users WHERE id = $1 LIMIT 1`,
    [userId],
  );
  return result.rows[0]?.username ?? null;
};

/** Entitlement projection for the current-lot read — the same fail-closed
 *  rule mapChatRow applies: the raw winner/leader/order ids reveal only to
 *  the person they name. The checkout path (winner's order link) and the
 *  "am I leading" self-check read the id ON THE CALLER'S OWN entitled
 *  response, so every call site passes the requesting user as `selfUserId`;
 *  every other reader gets null and the masked handle for identity. */
type CurrentLotProjectionOptions = {
  selfUserId?: string | null;
};

const mapCurrentLotRow = (
  row: LiveShoppingCurrentLotRow,
  opts: CurrentLotProjectionOptions = {},
) => {
  const selfId = opts.selfUserId ?? null;
  // The order link belongs to the winner's checkout — entitlement rides the
  // winner identity (an order id can never equal a user id, so gating the
  // order on the winner check is the only honest self-test).
  const isWinner =
    row.lot_winner_id != null && row.lot_winner_id === selfId;
  return {
  sessionId: row.session_id,
  listingId: row.listing_id,
  lotNumber: row.lot_number,
  currentPrice: Number(row.current_price),
  bidCount: row.bid_count,
  updatedAt: row.updated_at,
  // Authoritative live_lots linkage — the pinned-product identity. The
  // winner/settlement ids are entitlement-projected (see options above);
  // lotId is a lot identity, not a user identity, and stays public.
  lotId: row.lot_id ?? null,
  lotStatus: row.lot_status ?? null,
  winnerId: isWinner ? row.lot_winner_id : null,
  orderId: isWinner ? row.lot_order_id : null,
  highBidderId:
    row.high_bidder_id != null && row.high_bidder_id === selfId
      ? row.high_bidder_id
      : null,
  // eBay-grammar masked handle for the CURRENT high bidder — the dock's
  // "· bidder m***e" line. NULL until a bid lands; 'u***' when the bidder
  // has no username row (never the raw user id).
  bidderHandleMasked:
    row.high_bidder_id == null
      ? null
      : maskBidderHandle(row.high_bidder_username),
  title: row.lot_title ?? null,
  imageUrl: row.lot_image_url ?? null,
  closesAt: row.lot_closes_at ?? null,
  extensionCount: row.lot_extension_count ?? 0,
  minIncrementMinor: row.lot_min_increment_minor == null ? null : Number(row.lot_min_increment_minor),
  startPriceMinor: row.lot_start_price_minor == null ? null : Number(row.lot_start_price_minor),
  // Migration 357 — fixed buy-now price in minor units; null when the lot
  // is auction-only. Mobile maps this onto LiveLot.buyNowPrice.
  buyNowPriceMinor: row.lot_buy_now_price_minor == null ? null : Number(row.lot_buy_now_price_minor),
  // The hold the lot's order owns, stated by the database that enforces it.
  // A lot purchase reserves the listing for the buyer, and the window in which
  // the winner must finish checkout is the fact the winner's surface does not
  // state today. This is the projection every viewer and the host panel read on
  // connect and on every lot change, so the hold reaches a phone that walked away
  // mid-checkout and came back, not only the client that made the purchase.
  // Nulls here mean "there is no hold", never "the hold is live".
  reservationStatus: row.lot_reservation_status ?? null,
  reservationExpiresAt: row.lot_reservation_expires_at ?? null,
  reservationExpired: row.lot_reservation_expired ?? null,
  // Migration 359 — the dock's postage line. £0 only when the schedule-time
  // snapshot says the seller covers postage; a buyer-pays figure is
  // address-quoted at checkout, so the field stays NULL rather than a
  // fabricated estimate. Same projection rule as the lot-aggregate snapshot.
  postagePayer: row.lot_shipping_payer ?? null,
  shippingMethod: row.lot_shipping_method ?? null,
  postageGbp:
    row.lot_shipping_payer === 'seller' || row.lot_postage_free_shipping === true
      ? 0
      : null,
  };
};

// ── Discovery enrichment ─────────────────────────────────────────────

/** Fields joined onto each session card for the discovery surfaces. */
type SessionDiscoveryEnrichment = {
  hostUsername: string | null;
  hostAvatarUrl: string | null;
  hostVerified: boolean;
  /** Public rating aggregate — the same published-review projection
   *  routes/sellers.ts serves the seller profile (auto reviews excluded
   *  from the mean, counted in the total). NULL when the host has no
   *  visible reviews. */
  hostRating: number | null;
  hostReviewCount: number;
  /** Seller-programme tier from seller_trust_evidence.tier on the active
   *  'top_rated' claim ('top_performer' today). NULL when no active claim
   *  carries a tier — no tier is fabricated from other evidence codes. */
  hostTier: string | null;
  currentLotTitle: string | null;
  /** Current high bid / start price in integer minor units (e.g. pence). */
  currentLotPriceMinor: number | null;
  currentLotCurrency: string | null;
  thumbnailUrl: string | null;
  /** Category for the session card — the pinned lot's immutable snapshot
   *  category, falling back to its listing's. NULL when the session has
   *  no lot context. Also what `?category=` matches server-side (any lot
   *  snapshot OR the pinned listing). */
  category: string | null;
};

const EMPTY_ENRICHMENT: SessionDiscoveryEnrichment = {
  hostUsername: null,
  hostAvatarUrl: null,
  hostVerified: false,
  hostRating: null,
  hostReviewCount: 0,
  hostTier: null,
  currentLotTitle: null,
  currentLotPriceMinor: null,
  currentLotCurrency: null,
  thumbnailUrl: null,
  category: null,
};

/**
 * One batched query for every session card field the list endpoint can't get
 * from the provider: host identity (users), the verified badge (active,
 * non-expired seller_trust_evidence — same evidence-backed rule the public
 * profile projection uses), and the current lot's listing title/price/
 * thumbnail (listing_images primary image, falling back to the legacy
 * listings.image_url column — the same precedence as the feed projection).
 */
const loadSessionDiscoveryEnrichment = async (
  db: Pool,
  sessionIds: readonly string[],
): Promise<Map<string, SessionDiscoveryEnrichment>> => {
  const bySession = new Map<string, SessionDiscoveryEnrichment>();
  if (sessionIds.length === 0) return bySession;

  try {
    const result = await db.query<{
      session_id: string;
      host_username: string | null;
      host_avatar_url: string | null;
      host_verified: boolean;
      host_avg_rating: string | null;
      host_review_count: string | number | null;
      host_tier: string | null;
      current_lot_title: string | null;
      current_lot_price_major: string | null;
      current_lot_currency: string | null;
      thumbnail_url: string | null;
      category: string | null;
    }>(
      `SELECT
         s.id AS session_id,
         u.username AS host_username,
         u.avatar AS host_avatar_url,
         EXISTS (
           SELECT 1
           FROM seller_trust_evidence ste
           WHERE ste.seller_id = s.host_user_id
             AND ste.state = 'active'
             AND ste.code IN ('identity_checked', 'trader_verified', 'top_rated')
             AND (ste.expires_at IS NULL OR ste.expires_at > NOW())
         ) AS host_verified,
         rev.avg_rating AS host_avg_rating,
         rev.review_count AS host_review_count,
         tr.tier AS host_tier,
         li.title AS current_lot_title,
         cl.current_price AS current_lot_price_major,
         COALESCE(lot.currency, 'GBP') AS current_lot_currency,
         COALESCE(img.image_url, li.image_url) AS thumbnail_url,
         -- Card category: the lot snapshot wins (immutable at open), then
         -- the pinned listing's own category for lots without snapshots.
         COALESCE(snap.category, li.category) AS category
       FROM live_shopping_sessions s
       LEFT JOIN users u ON u.id = s.host_user_id
       LEFT JOIN LATERAL (
         -- The same published-review projection routes/sellers.ts serves:
         -- published/restored reviews only, auto reviews excluded from the
         -- mean but counted in the total.
         SELECT AVG(r.rating) FILTER (WHERE NOT r.is_auto)::numeric(3,2) AS avg_rating,
                COUNT(*) AS review_count
         FROM order_reviews r
         LEFT JOIN review_publication_state ps ON ps.review_id = r.id
         WHERE r.seller_id = s.host_user_id
           AND COALESCE(ps.state, 'published') IN ('published', 'restored')
       ) rev ON true
       LEFT JOIN LATERAL (
         -- The programme tier behind the 'top_rated' claim ('top_performer'
         -- is the only tier writer today — see lib/sellerPerformance.ts).
         -- Projected, never derived client-side.
         SELECT ste.tier
         FROM seller_trust_evidence ste
         WHERE ste.seller_id = s.host_user_id
           AND ste.state = 'active'
           AND ste.code = 'top_rated'
           AND ste.tier IS NOT NULL
           AND (ste.expires_at IS NULL OR ste.expires_at > NOW())
         LIMIT 1
       ) tr ON true
       LEFT JOIN live_shopping_current_lots cl ON cl.session_id = s.id
       LEFT JOIN listings li ON li.id = cl.listing_id
       LEFT JOIN live_lots lot
         ON lot.session_id = s.id
        AND lot.listing_id = cl.listing_id
        AND lot.status IN ('open', 'closing')
       LEFT JOIN live_lot_snapshots snap ON snap.lot_id = lot.id
       LEFT JOIN LATERAL (
         SELECT COALESCE(
                  CASE WHEN i.media_type = 'video' THEN i.poster_url END,
                  i.image_url
                ) AS image_url
         FROM listing_images i
         WHERE i.listing_id = li.id
         ORDER BY i.sort_order, i.created_at, i.id
         LIMIT 1
       ) img ON true
       WHERE s.id = ANY($1)`,
      [[...sessionIds]],
    );

    for (const row of result.rows) {
      bySession.set(row.session_id, {
        hostUsername: row.host_username,
        hostAvatarUrl: row.host_avatar_url,
        hostVerified: Boolean(row.host_verified),
        hostRating:
          row.host_avg_rating == null ? null : Number(row.host_avg_rating),
        hostReviewCount: Number(row.host_review_count ?? 0),
        hostTier: row.host_tier ?? null,
        currentLotTitle: row.current_lot_title,
        currentLotPriceMinor:
          row.current_lot_price_major === null
            ? null
            : Math.round(Number(row.current_lot_price_major) * 100),
        currentLotCurrency:
          row.current_lot_price_major === null ? null : row.current_lot_currency,
        thumbnailUrl: row.thumbnail_url,
        category: row.category,
      });
    }
  } catch (error) {
    // Enrichment must never break the session list — older schemas may lack
    // seller_trust_evidence / listing_images / live_lots. Degrade to the
    // host-identity join (users predates every live-shopping migration).
    logger.warn(
      { err: error },
      "[streaming] session discovery enrichment degraded to host-only",
    );
    try {
      const fallback = await db.query<{
        session_id: string;
        host_username: string | null;
        host_avatar_url: string | null;
      }>(
        `SELECT s.id AS session_id, u.username AS host_username, u.avatar AS host_avatar_url
           FROM live_shopping_sessions s
           LEFT JOIN users u ON u.id = s.host_user_id
          WHERE s.id = ANY($1)`,
        [[...sessionIds]],
      );
      for (const row of fallback.rows) {
        bySession.set(row.session_id, {
          ...EMPTY_ENRICHMENT,
          hostUsername: row.host_username,
          hostAvatarUrl: row.host_avatar_url,
        });
      }
    } catch (fallbackError) {
      logger.warn(
        { err: fallbackError },
        "[streaming] session discovery enrichment unavailable",
      );
    }
  }

  return bySession;
};

// ── Go-live fan-out ──────────────────────────────────────────────────

/** Hard cap on live_started fan-out recipients per go-live. */
const LIVE_STARTED_FANOUT_CAP = 5_000;

let cachedRuntimeNotify: QueueUserNotification | null = null;

/**
 * Resolve the notification producer: the injected copy (index.ts) when the
 * caller wires it, else the verbatim worker-runtime copy bound to the shared
 * db/redis singletons. Returns null when neither is available so the fan-out
 * degrades to a logged no-op instead of breaking /start.
 */
const resolveNotify = async (
  injected: QueueUserNotification | undefined,
): Promise<QueueUserNotification | null> => {
  if (injected) return injected;
  if (cachedRuntimeNotify) return cachedRuntimeNotify;
  try {
    const mod = await import("../lib/workerRuntime.js");
    cachedRuntimeNotify = mod.queueUserNotification;
    return cachedRuntimeNotify;
  } catch (error) {
    logger.warn(
      { err: error },
      "[streaming] queueUserNotification unavailable — skipping live_started fan-out",
    );
    return null;
  }
};

/**
 * Fan out `live_started` to the host's followers ∪ reminder-holders after a
 * session goes live. Runs fire-and-forget after the /start commit — failures
 * are logged, never propagated. Idempotency keys make restarts and double
 * taps collapse instead of duplicating pushes.
 */
const fanOutLiveStarted = async (
  db: Pool,
  injected: QueueUserNotification | undefined,
  session: {
    roomId: string;
    title: string;
    hostUserId: string;
    scheduledStartAt?: string;
    /** Fresh timestamp on every /start — discriminates restarts so an
     *  end→re-live cycle re-notifies instead of colliding with the prior
     *  run's idempotency keys. */
    startedAt?: string | null;
  },
): Promise<void> => {
  const recipients = new Set<string>();

  try {
    const followerResult = await db.query<{ follower_id: string }>(
      `SELECT follower_id FROM user_follows WHERE following_id = $1 LIMIT $2`,
      [session.hostUserId, LIVE_STARTED_FANOUT_CAP],
    );
    for (const row of followerResult.rows) {
      recipients.add(row.follower_id);
    }
  } catch (error) {
    logger.warn(
      { err: error, sessionId: session.roomId },
      "[streaming] follower lookup failed — fanning out to reminders only",
    );
  }

  try {
    const reminderResult = await db.query<{ user_id: string }>(
      `SELECT user_id FROM live_session_reminders WHERE session_id = $1`,
      [session.roomId],
    );
    for (const row of reminderResult.rows) {
      recipients.add(row.user_id);
    }
  } catch (error) {
    // live_session_reminders is a 297 table — an unmigrated schema must not
    // block go-live pushes to followers.
    logger.warn(
      { err: error, sessionId: session.roomId },
      "[streaming] live_session_reminders lookup failed — fanning out to followers only",
    );
  }

  // The host never needs a "you are live" push.
  recipients.delete(session.hostUserId);
  if (recipients.size === 0) return;

  // Hard cap the total recipient set — reminders sit on top of the follower
  // LIMIT and could push recipients past the bound.
  if (recipients.size > LIVE_STARTED_FANOUT_CAP) {
    const capped = [...recipients].slice(0, LIVE_STARTED_FANOUT_CAP);
    recipients.clear();
    for (const id of capped) recipients.add(id);
  }

  if (recipients.size >= LIVE_STARTED_FANOUT_CAP) {
    logger.warn(
      { sessionId: session.roomId, hostUserId: session.hostUserId, recipients: recipients.size },
      "[streaming] live_started fan-out hit the recipient cap",
    );
  }

  const notify = await resolveNotify(injected);
  if (!notify) return;

  const hostResult = await db.query<{ username: string | null; avatar: string | null }>(
    `SELECT username, avatar FROM users WHERE id = $1 LIMIT 1`,
    [session.hostUserId],
  );
  const host = hostResult.rows[0];
  const hostLabel = host?.username?.trim() || "A seller you follow";

  // Bounded-concurrency send: batches keep latency sane without hammering the
  // pool with thousands of concurrent inserts.
  const recipientIds = [...recipients];
  const BATCH = 50;
  let delivered = 0;
  let failed = 0;
  for (let i = 0; i < recipientIds.length; i += BATCH) {
    const batch = recipientIds.slice(i, i + BATCH);
    await Promise.all(
      batch.map(async (recipientId) => {
        try {
          await notify({
            userId: recipientId,
            title: `${hostLabel} is live`,
            body: session.title
              ? `${session.title} — tap to watch and bid`
              : "Tap to watch and bid",
            eventType: "live_started",
            actorUserId: session.hostUserId,
            imageUrl: host?.avatar ?? undefined,
            payload: {
              event: "live_started",
              sessionId: session.roomId,
              roomId: session.roomId,
              sessionTitle: session.title,
              hostUserId: session.hostUserId,
              hostUsername: host?.username ?? null,
              scheduledStartAt: session.scheduledStartAt ?? null,
            },
            route: {
              screen: "LiveStreamViewer",
              params: { sessionId: session.roomId },
            },
            idempotencyKey: `live_started:${session.roomId}:${session.startedAt ?? "initial"}:${recipientId}`,
          });
          delivered += 1;
        } catch (error) {
          failed += 1;
          logger.warn(
            { err: error, sessionId: session.roomId, recipientId },
            "[streaming] live_started notification failed for recipient",
          );
        }
      }),
    );
  }

  if (failed > 0) {
    logger.warn(
      { sessionId: session.roomId, delivered, failed },
      "[streaming] live_started fan-out completed with failures",
    );
  }
};

// ── Session directory pagination (R6) ─────────────────────────────────

/**
 * Stable keyset ordering over the merged directory. The merged list is a
 * strict bucket sequence — live first (viewerCount DESC, roomId ASC),
 * then upcoming (scheduled_start_at ASC, id ASC), then replays
 * (ended_at ?? created_at DESC, id ASC). The cursor is an opaque
 * base64url token carrying the bucket and the last emitted item's sort
 * key + id:
 *
 *   { v: 1, b: 'live' | 'upcoming' | 'ended', k: string, id: string }
 *
 * A cursor in a later bucket means earlier buckets are fully consumed —
 * resumption skips them rather than resending the page's prefix (the
 * client still dedupes by session id for cross-page races).
 */
type SessionListBucket = "live" | "upcoming" | "ended";

type SessionListCursor = {
  v: 1;
  b: SessionListBucket;
  k: string;
  id: string;
};

/** Per-request scan bound per bucket — generous headroom so a page never
 *  underfills while keeping the merge a bounded read. */
const STREAM_LIST_SCAN_LIMIT = 500;

const encodeSessionCursor = (
  bucket: SessionListBucket,
  key: string,
  id: string,
): string =>
  Buffer.from(JSON.stringify({ v: 1, b: bucket, k: key, id }), "utf8").toString(
    "base64url",
  );

const decodeSessionCursor = (raw: string | undefined): SessionListCursor | null => {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(raw.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"),
    ) as Partial<SessionListCursor>;
    if (
      parsed?.v === 1
      && (parsed.b === "live" || parsed.b === "upcoming" || parsed.b === "ended")
      && typeof parsed.k === "string"
      && typeof parsed.id === "string"
    ) {
      return parsed as SessionListCursor;
    }
  } catch {
    // Malformed cursors restart at the first page — the feed convention.
  }
  return null;
};

type SessionPageEntry = {
  room: StreamRoom;
  bucket: SessionListBucket;
  /** Bucket sort key — viewerCount for live, scheduled_start_at for
   *  upcoming, ended_at ?? created_at for ended. */
  key: string;
  id: string;
};

const BUCKET_ORDER: Record<SessionListBucket, number> = {
  live: 0,
  upcoming: 1,
  ended: 2,
};

/** Is `entry` strictly after the cursor in the merged ordering? */
const isAfterSessionCursor = (
  entry: SessionPageEntry,
  cursor: SessionListCursor | null,
): boolean => {
  if (!cursor) return true;
  const entryOrder = BUCKET_ORDER[entry.bucket];
  const cursorOrder = BUCKET_ORDER[cursor.b];
  // Earlier buckets are fully consumed; later buckets are untouched.
  if (entryOrder !== cursorOrder) return entryOrder > cursorOrder;
  switch (entry.bucket) {
    case "live": {
      // viewerCount DESC, id ASC
      const value = Number(entry.key);
      const cursorValue = Number(cursor.k);
      return value < cursorValue || (value === cursorValue && entry.id > cursor.id);
    }
    case "upcoming":
      // scheduled_start_at ASC, id ASC — ISO strings compare lexically.
      return entry.key > cursor.k || (entry.key === cursor.k && entry.id > cursor.id);
    default:
      // ended: key DESC, id ASC
      return entry.key < cursor.k || (entry.key === cursor.k && entry.id > cursor.id);
  }
};

/**
 * Category membership — a session matches when ANY of its scheduled lots
 * (immutable live_lot_snapshots.category captured when each lot opened)
 * or its pinned current lot's listing carries the category. One batched
 * query for the provider-live bucket and as belt-and-suspenders for the
 * SQL-filtered buckets.
 */
const loadSessionCategoryMembership = async (
  db: Pool,
  sessionIds: readonly string[],
  category: string,
): Promise<Set<string>> => {
  const matching = new Set<string>();
  if (sessionIds.length === 0) return matching;
  try {
    const result = await db.query<{ session_id: string }>(
      `SELECT DISTINCT s.id AS session_id
         FROM live_shopping_sessions s
        WHERE s.id = ANY($1)
          AND (
            EXISTS (
              SELECT 1 FROM live_lots l
              JOIN live_lot_snapshots snap ON snap.lot_id = l.id
              WHERE l.session_id = s.id AND snap.category = $2
            )
            OR EXISTS (
              SELECT 1 FROM live_shopping_current_lots c
              JOIN listings li ON li.id = c.listing_id
              WHERE c.session_id = s.id AND li.category = $2
            )
          )`,
      [[...sessionIds], category],
    );
    for (const row of result.rows) matching.add(row.session_id);
  } catch (error) {
    // live_lots / live_lot_snapshots are 188-era tables — an unmigrated
    // schema degrades the filter to "no matches" rather than erroring the
    // whole directory.
    logger.warn(
      { err: error },
      "[streaming] session category filter unavailable",
    );
  }
  return matching;
};

/**
 * Register LiveKit streaming routes for live shopping session lifecycle
 * management and connection token generation.
 */
export const registerStreamingRoutes = ({
  app,
  db,
  createApiError,
  resolveAuthenticatedUserId,
  queueUserNotification,
}: StreamingRouteDependencies) => {
  app.post("/streaming/sessions", async (request, reply) => {
    const userId = resolveAuthenticatedUserId(request);
    if (request.authUser?.role !== "seller" && request.authUser?.role !== "admin") {
      reply.code(403);
      return { ok: false, error: "Forbidden: seller role required", code: "FORBIDDEN" };
    }

    const payload = createSessionSchema.parse(request.body);
    const scheduledStartAt = payload.scheduledStartAt ?? null;
    const provider = getStreamProvider();

    let room: StreamRoom;
    if (scheduledStartAt) {
      // Scheduled show: persist the row now, but do NOT create the provider
      // room — it would sit empty and be reaped by emptyTimeout (300s) long
      // before the scheduled start. POST /sessions/:roomId/start re-creates
      // the room on demand via StartStreamOptions (verified for both the
      // LiveKit and mock providers), so a scheduled session with no provider
      // room starts cleanly. The roomId follows the provider's format.
      room = {
        roomId: `stream_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`,
        title: payload.title,
        hostUserId: userId,
        status: "created",
        roomUrl: "",
        viewerCount: 0,
        createdAt: new Date().toISOString(),
        scheduledStartAt,
      };
    } else {
      room = await provider.createStream({
        title: payload.title,
        hostUserId: userId,
        recordingEnabled: payload.recordingEnabled,
        maxViewers: payload.maxViewers,
      });
    }

    const row = await persistSession(
      db,
      room,
      payload.recordingEnabled,
      payload.maxViewers,
      scheduledStartAt,
    );
    reply.code(201);
    return { ok: true, session: mapRowToStreamRoom(row) };
  });

  app.post("/streaming/sessions/:roomId/start", async (request, reply) => {
    const userId = resolveAuthenticatedUserId(request);
    const { roomId } = roomIdParamsSchema.parse(request.params);

    const row = await fetchSessionRow(db, roomId);
    if (!row) {
      throw createApiError("STREAM_NOT_FOUND", `Stream session ${roomId} not found`);
    }
    if (row.host_user_id !== userId && request.authUser?.role !== "admin") {
      reply.code(403);
      return { ok: false, error: "Forbidden: only the host can start this stream", code: "FORBIDDEN" };
    }

    const provider = getStreamProvider();
    // Pass the persisted session fields so the provider can re-create a room
    // that was reaped while idle (emptyTimeout) instead of leaving this row
    // stuck in a pre-live status forever.
    const updated = await provider.startStream(roomId, {
      title: row.title,
      hostUserId: row.host_user_id,
      recordingEnabled: row.recording_enabled,
      maxViewers: row.max_viewers,
    });
    const persisted = await persistSession(
      db,
      updated,
      row.recording_enabled,
      row.max_viewers,
      row.scheduled_start_at ?? null,
    );

    // Go-live fan-out: notify the host's followers ∪ reminder-holders with a
    // live_started notification. Fire-and-forget post-commit — a notification
    // failure must never fail or delay the start response. Idempotency keys
    // (`live_started:{roomId}:{userId}`) collapse retried starts.
    void fanOutLiveStarted(db, queueUserNotification, {
      roomId: persisted.id,
      title: persisted.title,
      hostUserId: persisted.host_user_id,
      scheduledStartAt: persisted.scheduled_start_at ?? undefined,
      startedAt: persisted.started_at ?? null,
    }).catch((error) => {
      logger.warn(
        { err: error, sessionId: roomId },
        "[streaming] live_started fan-out failed",
      );
    });

    // Go-live signal on the shared session topic — the mirror of
    // live.session.ended above: the session's own facts (id + the instant it
    // went live), no identity, sequenced and versioned like every other event
    // on the topic. Without it a viewer parked on the scheduled screen has no
    // way to learn the show started — the push fan-out only reaches followers
    // and reminder-holders, and only after they left. The event is the
    // transition signal; the viewer's re-connect fetches the full live
    // snapshot (token, current lot, chat) from the reads.
    void publishRealtimeEvent({
      topic: liveSessionTopic(roomId),
      type: "live.session.started",
      payload: {
        sessionId: roomId,
        startedAt: persisted.started_at ?? null,
      },
      seq: true,
      version: 1,
    });

    return { ok: true, session: mapRowToStreamRoom(persisted) };
  });

  app.post("/streaming/sessions/:roomId/end", async (request, reply) => {
    const userId = resolveAuthenticatedUserId(request);
    const { roomId } = roomIdParamsSchema.parse(request.params);

    const row = await fetchSessionRow(db, roomId);
    if (!row) {
      throw createApiError("STREAM_NOT_FOUND", `Stream session ${roomId} not found`);
    }
    if (row.host_user_id !== userId && request.authUser?.role !== "admin") {
      reply.code(403);
      return { ok: false, error: "Forbidden: only the host can end this stream", code: "FORBIDDEN" };
    }

    const provider = getStreamProvider();
    const updated = await provider.endStream(roomId);
    const persisted = await persistSession(
      db,
      updated,
      row.recording_enabled,
      row.max_viewers,
      row.scheduled_start_at ?? null,
    );

    // Notify subscribers — without this, viewers strand on "Waiting for
    // host video" forever; the ended screen is unreachable otherwise.
    // The sales tally comes from the lot engine, not estimates.
    const finalViewerCount = activeViewersBySession.get(roomId)?.size ?? 0;
    activeViewersBySession.delete(roomId);
    // Peak viewership evidence for this end (migration 412) — consumed here;
    // the session is over and the entry has no further use. Absent = this
    // process never issued a viewer token for the session, so there is no
    // peak evidence to record and the summary keeps peak_viewers NULL
    // (fail-closed — the surface renders no peak line).
    const trackedPeakViewers = peakViewersBySession.get(roomId) ?? null;
    peakViewersBySession.delete(roomId);
    // One aggregate read feeds BOTH the end event and the persisted summary —
    // the record and the broadcast can never disagree about the show's
    // numbers. `lots_shown` counts the lots that actually opened on air
    // (the engine stamps opens_at at open time); the clip counters read the
    // per-lot egress states (migration 353 — terminal values written only by
    // the verified webhook).
    const salesRow = await db.query<{
      lots_shown: string;
      lots_sold: string;
      total_sales_minor: string;
      clips_requested: string;
      clips_ended: string;
      clips_failed: string;
    }>(
      `SELECT COUNT(*) FILTER (WHERE opens_at IS NOT NULL)::text AS lots_shown,
              COUNT(*) FILTER (WHERE status = 'sold')::text AS lots_sold,
              COALESCE(SUM(high_bid_minor) FILTER (WHERE status = 'sold'), 0)::text AS total_sales_minor,
              COUNT(*) FILTER (WHERE clip_egress_id IS NOT NULL)::text AS clips_requested,
              COUNT(*) FILTER (WHERE clip_egress_status = 'ended')::text AS clips_ended,
              COUNT(*) FILTER (WHERE clip_egress_status = 'failed')::text AS clips_failed
         FROM live_lots
        WHERE session_id = $1`,
      [roomId],
    );

    // Persist the per-session performance record at the natural end point —
    // the seller's summary becomes a surface (re-openable from their show
    // history), not an ephemeral moment. Best-effort: a summary write
    // failure must not fail or delay the end response (the seller surface
    // falls back to the end event's ephemeral numbers, which are honest).
    // First record wins (ON CONFLICT DO NOTHING) — the end route is
    // retryable (the client's unknown-outcome retry posts the same end
    // again), and a retried end can never rewrite the show's record or
    // regress a recorded peak to NULL.
    try {
      const aggregates = salesRow.rows[0];
      await db.query(
        `INSERT INTO live_session_summaries
           (session_id, host_user_id, ended_at, viewer_count_at_end, peak_viewers,
            lots_shown, lots_sold, gmv_minor,
            clips_requested, clips_ended, clips_failed)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (session_id) DO NOTHING`,
        [
          roomId,
          persisted.host_user_id,
          persisted.ended_at ?? new Date().toISOString(),
          finalViewerCount,
          trackedPeakViewers,
          Number(aggregates?.lots_shown ?? 0),
          Number(aggregates?.lots_sold ?? 0),
          Number(aggregates?.total_sales_minor ?? 0),
          Number(aggregates?.clips_requested ?? 0),
          Number(aggregates?.clips_ended ?? 0),
          Number(aggregates?.clips_failed ?? 0),
        ],
      );
    } catch (error) {
      logger.warn(
        { err: error, sessionId: roomId },
        "[streaming] session summary persist failed",
      );
    }

    void publishRealtimeEvent({
      topic: liveSessionTopic(roomId),
      type: "live.session.ended",
      payload: {
        sessionId: roomId,
        endedAt: persisted.ended_at ?? null,
        totalViewers: finalViewerCount,
        lotsSold: Number(salesRow.rows[0]?.lots_sold ?? 0),
        totalSales: Number(salesRow.rows[0]?.total_sales_minor ?? 0) / 100,
      },
      seq: true,
      version: 1,
    });

    return { ok: true, session: mapRowToStreamRoom(persisted) };
  });

  // ── Host session summaries (migration 412) ────────────────────────
  //
  // GET /streaming/summaries — the authenticated host's own persisted show
  // records (most recent first), or the record for one session via
  // `sessionId`. Host-scoped fail-closed: the list is WHERE host_user_id =
  // the caller (there is no cross-user parameter to probe), and the
  // single-session read 404s an unknown session and 403s another host's
  // session — the same grammar as the end route's host gate. Admin keeps
  // the operator view on the single-session read, mirroring the settlements
  // precedent (routes/coOwn.ts). A session with no persisted record (ended
  // before migration 412) simply has no row — the surface renders the
  // ephemeral numbers it has or an honest empty, never a fabricated record.
  app.get("/streaming/summaries", async (request, reply) => {
    const userId = resolveAuthenticatedUserId(request);
    const querySchema = z.object({
      sessionId: z.string().trim().min(2).max(200).optional(),
      limit: z.coerce.number().int().min(1).max(50).default(20),
    });
    const { sessionId, limit } = querySchema.parse(request.query ?? {});

    if (sessionId) {
      const sessionRow = await fetchSessionRow(db, sessionId);
      if (!sessionRow) {
        throw createApiError("STREAM_NOT_FOUND", `Stream session ${sessionId} not found`);
      }
      if (sessionRow.host_user_id !== userId && request.authUser?.role !== "admin") {
        reply.code(403);
        return {
          ok: false,
          error: "Forbidden: only the host can read this session's summary",
          code: "FORBIDDEN",
        };
      }
      const summaries = await readSessionSummaries(db, {
        hostUserId: sessionRow.host_user_id,
        sessionId,
        limit: 1,
      });
      return { ok: true, summaries };
    }

    const summaries = await readSessionSummaries(db, { hostUserId: userId, limit });
    return { ok: true, summaries };
  });

  app.get("/streaming/sessions", async (request) => {
    const querySchema = z.object({
      limit: z.coerce.number().int().min(1).max(100).default(50),
      /** Opaque keyset cursor from a previous page's `nextCursor`. */
      cursor: z.string().max(500).optional(),
      /** Case-insensitive session category — matches when ANY scheduled
       *  lot snapshot or the pinned lot's listing carries it. */
      category: z.string().trim().min(1).max(100).optional(),
      /** Restrict the merge to one section of the directory. */
      status: z.enum(["live", "upcoming", "ended"]).optional(),
    });
    const { limit, cursor, category, status } = querySchema.parse(
      request.query ?? {},
    );
    const after = decodeSessionCursor(cursor);
    const wantLive = !status || status === "live";
    const wantUpcoming = !status || status === "upcoming";
    const wantEnded = !status || status === "ended";
    // A cursor inside a later bucket means earlier buckets were fully
    // consumed — resumption never revisits them.
    const skipLive = after?.b === "upcoming" || after?.b === "ended";
    const skipUpcoming = after?.b === "ended";

    const entries: SessionPageEntry[] = [];
    const seen = new Set<string>();

    // ── Live bucket (provider-active rooms) ──
    if (wantLive && !skipLive) {
      const provider = getStreamProvider();
      const streams = await provider.listActiveStreams(STREAM_LIST_SCAN_LIMIT);

      // One batched lookup for the provider streams' persisted rows — the
      // previous per-stream fetchSessionRow loop was an N+1 on every list call.
      const rowsById = new Map<string, LiveShoppingSessionRow>();
      if (streams.length > 0) {
        const rowsResult = await db.query<LiveShoppingSessionRow>(
          `SELECT * FROM live_shopping_sessions WHERE id = ANY($1)`,
          [streams.map((stream) => stream.roomId)],
        );
        for (const row of rowsResult.rows) {
          rowsById.set(row.id, row);
        }
      }

      for (const stream of streams) {
        if (seen.has(stream.roomId)) continue;
        seen.add(stream.roomId);
        const row = rowsById.get(stream.roomId);
        const room: SessionPageEntry["room"] = row
          ? {
              ...mapRowToStreamRoom(row),
              viewerCount: stream.viewerCount,
              status: stream.status,
            }
          : stream;
        entries.push({
          room,
          bucket: "live",
          key: String(room.viewerCount ?? 0),
          id: stream.roomId,
        });
      }
      // viewerCount DESC, roomId ASC — enforced in JS so the ordering is
      // identical regardless of provider ordering guarantees.
      entries.sort((a, b) => Number(b.key) - Number(a.key) || a.id.localeCompare(b.id));
    }

    // ── Upcoming bucket (scheduled shows, soonest first) ──
    // Pre-live sessions with a scheduled_start_at in the near future
    // (next 7 days). A modest lookback keeps late-starting shows
    // discoverable instead of vanishing the moment their time passes.
    if (wantUpcoming && !skipUpcoming) {
      const args: unknown[] = [];
      const conditions = [
        `s.scheduled_start_at IS NOT NULL`,
        `s.status IN ('created', 'draft', 'backstage')`,
        `s.scheduled_start_at BETWEEN NOW() - interval '6 hours' AND NOW() + interval '7 days'`,
      ];
      if (category) {
        args.push(category);
        conditions.push(
          `(EXISTS (
             SELECT 1 FROM live_lots l
             JOIN live_lot_snapshots snap ON snap.lot_id = l.id
             WHERE l.session_id = s.id AND snap.category = $${args.length}
           ) OR EXISTS (
             SELECT 1 FROM live_shopping_current_lots c
             JOIN listings li ON li.id = c.listing_id
             WHERE c.session_id = s.id AND li.category = $${args.length}
           ))`,
        );
      }
      if (after?.b === "upcoming") {
        args.push(after.k, after.id);
        conditions.push(
          `(s.scheduled_start_at > $${args.length - 1}::timestamptz
            OR (s.scheduled_start_at = $${args.length - 1}::timestamptz
                AND s.id > $${args.length}))`,
        );
      }
      args.push(STREAM_LIST_SCAN_LIMIT);
      try {
        const scheduled = await db.query<LiveShoppingSessionRow>(
          `SELECT s.* FROM live_shopping_sessions s
            WHERE ${conditions.join("\n            AND ")}
            ORDER BY s.scheduled_start_at ASC, s.id ASC
            LIMIT $${args.length}`,
          args,
        );
        const upcoming: SessionPageEntry[] = [];
        for (const row of scheduled.rows) {
          if (seen.has(row.id)) continue;
          seen.add(row.id);
          upcoming.push({
            room: mapRowToStreamRoom(row),
            bucket: "upcoming",
            key: row.scheduled_start_at ?? row.created_at,
            id: row.id,
          });
        }
        upcoming.sort(
          (a, b) => a.key.localeCompare(b.key) || a.id.localeCompare(b.id),
        );
        entries.push(...upcoming);
      } catch (error) {
        // scheduled_start_at is a 297 column — an unmigrated schema must not
        // break the session list.
        logger.warn(
          { err: error },
          "[streaming] scheduled-session merge skipped (scheduled_start_at unavailable)",
        );
      }
    }

    // ── Ended bucket (replays, most recent first) ──
    // Ended sessions never appear in provider.listActiveStreams — the room
    // is deleted on end. Recent ended rows keep replays (recording_url /
    // recording_enabled) and post-stream state discoverable.
    if (wantEnded) {
      const args: unknown[] = [];
      const conditions = [`s.status = 'ended'`];
      if (category) {
        args.push(category);
        conditions.push(
          `(EXISTS (
             SELECT 1 FROM live_lots l
             JOIN live_lot_snapshots snap ON snap.lot_id = l.id
             WHERE l.session_id = s.id AND snap.category = $${args.length}
           ) OR EXISTS (
             SELECT 1 FROM live_shopping_current_lots c
             JOIN listings li ON li.id = c.listing_id
             WHERE c.session_id = s.id AND li.category = $${args.length}
           ))`,
        );
      }
      if (after?.b === "ended") {
        args.push(after.k, after.id);
        conditions.push(
          `(COALESCE(s.ended_at, s.created_at) < $${args.length - 1}::timestamptz
            OR (COALESCE(s.ended_at, s.created_at) = $${args.length - 1}::timestamptz
                AND s.id > $${args.length}))`,
        );
      }
      args.push(STREAM_LIST_SCAN_LIMIT);
      const ended = await db.query<LiveShoppingSessionRow>(
        `SELECT s.* FROM live_shopping_sessions s
          WHERE ${conditions.join("\n            AND ")}
          ORDER BY COALESCE(s.ended_at, s.created_at) DESC, s.id ASC
          LIMIT $${args.length}`,
        args,
      );
      const replays: SessionPageEntry[] = [];
      for (const row of ended.rows) {
        if (seen.has(row.id)) continue;
        seen.add(row.id);
        replays.push({
          room: mapRowToStreamRoom(row),
          bucket: "ended",
          key: row.ended_at ?? row.created_at,
          id: row.id,
        });
      }
      replays.sort(
        (a, b) => b.key.localeCompare(a.key) || a.id.localeCompare(b.id),
      );
      entries.push(...replays);
    }

    // Category filter over the provider-live bucket (DB buckets are already
    // filtered in SQL; one batched membership query keeps this uniform).
    const inOrder = after
      ? entries.filter((entry) => isAfterSessionCursor(entry, after))
      : entries;
    let filtered = inOrder;
    if (category && wantLive && !skipLive) {
      const matching = await loadSessionCategoryMembership(
        db,
        inOrder
          .filter((entry) => entry.bucket === "live")
          .map((entry) => entry.id),
        category,
      );
      filtered = inOrder.filter(
        (entry) => entry.bucket !== "live" || matching.has(entry.id),
      );
    }

    const page = filtered.slice(0, limit);
    const hasMore = filtered.length > limit;
    const last = page[page.length - 1];
    const nextCursor =
      hasMore && last ? encodeSessionCursor(last.bucket, last.key, last.id) : null;

    // Discovery-card enrichment: host identity/verified badge plus current-lot
    // title/price/thumbnail — one batched query, no N+1. Fields are additive;
    // sessions without a DB row or a current lot get nulls.
    const enrichment = await loadSessionDiscoveryEnrichment(
      db,
      page.map((entry) => entry.id),
    );
    const sessions = page.map((entry) => ({
      ...entry.room,
      ...(enrichment.get(entry.id) ?? EMPTY_ENRICHMENT),
    }));

    return { ok: true, sessions, nextCursor };
  });

  app.get("/streaming/sessions/:roomId", async (request) => {
    const { roomId } = roomIdParamsSchema.parse(request.params);

    const row = await fetchSessionRow(db, roomId);
    if (!row) {
      const provider = getStreamProvider();
      const stream = await provider.getStream(roomId);
      if (!stream) {
        return { ok: false, session: null };
      }
      return { ok: true, session: stream };
    }
    // The room payload gets the same host-trust projection as the list
    // cards — the viewer's room screen reads this row, not the list.
    const enrichment = await loadSessionDiscoveryEnrichment(db, [row.id]);
    return {
      ok: true,
      session: {
        ...mapRowToStreamRoom(row),
        ...(enrichment.get(row.id) ?? EMPTY_ENRICHMENT),
      },
    };
  });

  // ── "Remind me" for scheduled shows ──
  // Opts the authenticated user into the live_started fan-out for a pre-live
  // session (the live_session_reminders table, migration 297). Idempotent —
  // re-posting is a no-op via the (session_id, user_id) primary key.
  app.post("/streaming/sessions/:sessionId/remind", async (request, reply) => {
    const userId = resolveAuthenticatedUserId(request);
    const { sessionId } = sessionIdParamsSchema.parse(request.params);

    const row = await fetchSessionRow(db, sessionId);
    if (!row) {
      throw createApiError("STREAM_NOT_FOUND", `Stream session ${sessionId} not found`);
    }
    if (row.status !== "created" && row.status !== "draft" && row.status !== "backstage") {
      reply.code(409);
      return {
        ok: false,
        error: "Reminders are only available for upcoming sessions",
        code: "REMINDER_NOT_AVAILABLE",
      };
    }
    if (row.host_user_id === userId) {
      reply.code(409);
      return {
        ok: false,
        error: "The host does not need a reminder for their own session",
        code: "REMINDER_NOT_AVAILABLE",
      };
    }

    await db.query(
      `INSERT INTO live_session_reminders (session_id, user_id)
       VALUES ($1, $2)
       ON CONFLICT (session_id, user_id) DO NOTHING`,
      [sessionId, userId],
    );

    return { ok: true, reminding: true };
  });

  app.delete("/streaming/sessions/:sessionId/remind", async (request) => {
    const userId = resolveAuthenticatedUserId(request);
    const { sessionId } = sessionIdParamsSchema.parse(request.params);

    await db.query(
      `DELETE FROM live_session_reminders WHERE session_id = $1 AND user_id = $2`,
      [sessionId, userId],
    );

    return { ok: true, reminding: false };
  });

  app.post("/streaming/sessions/:roomId/token", async (request, reply) => {
    const userId = resolveAuthenticatedUserId(request);
    const { roomId } = roomIdParamsSchema.parse(request.params);
    const { role } = tokenBodySchema.parse(request.body);

    const row = await fetchSessionRow(db, roomId);
    if (!row) {
      throw createApiError("STREAM_NOT_FOUND", `Stream session ${roomId} not found`);
    }

    const isHost = row.host_user_id === userId || request.authUser?.role === "admin";

    if (role === "host" && !isHost) {
      reply.code(403);
      return { ok: false, error: "Forbidden: only the host can request a host token", code: "FORBIDDEN" };
    }

    // Viewer tokens are only issued once the session is actually live —
    // mirrors the realtime topic policy (pre-live = host-only). Without this
    // gate a viewer token would also materialize a scheduled session's
    // LiveKit room early (LiveKit auto-creates rooms on first join),
    // defeating deferred room creation, and could expose backstage media.
    if (role === "viewer" && !isHost && row.status !== "live" && row.status !== "ending") {
      reply.code(409);
      return {
        ok: false,
        error: "Session is not live yet",
        code: "STREAM_NOT_LIVE",
      };
    }

    // A muted viewer cannot (re-)enter the room — kick+mute is the host's
    // "remove and keep out" combination. Checked after the not-live gate so
    // pre-live semantics stay unchanged for everyone else.
    if (role === "viewer" && !isHost && readMutedViewers(row)[userId]) {
      reply.code(403);
      return {
        ok: false,
        error: "You have been removed from this stream",
        code: "STREAM_VIEWER_MUTED",
      };
    }

    const displayName = request.authUser?.userId ?? userId;
    const provider = getStreamProvider();
    const result = await provider.generateToken({
      roomId,
      userId,
      role,
      displayName,
    });

    if (result.error) {
      reply.code(503);
      return { ok: false, error: result.error, code: "STREAM_TOKEN_FAILED" };
    }

    // Viewer count broadcast: increment when a viewer joins and publish
    // a realtime event so all subscribers see the updated count.
    if (role === "viewer") {
      let viewers = activeViewersBySession.get(roomId);
      if (!viewers) {
        viewers = new Set<string>();
        activeViewersBySession.set(roomId, viewers);
      }
      viewers.add(userId);

      // Peak viewership evidence (migration 412) — the membership set is
      // the authoritative live count, so the peak observed here is a tracked
      // fact the end route persists on the session's summary record.
      trackPeakViewers(roomId, viewers.size);

      // The viewer_count column is deliberately never incremented on token
      // issuance (pinned by bidTransaction.test.ts), so it is always stale.
      // The in-memory membership set is the authoritative live count — emit
      // its post-insert size on the canonical viewer-count event so the
      // broadcast reflects reality and can go up.
      void publishRealtimeEvent({
        topic: liveSessionTopic(roomId),
        type: "live.viewer_count.update",
        payload: { count: viewers.size },
        seq: true,
        version: 1,
      });
    }

    return { ok: true, token: result };
  });

  // ── Viewer leave: decrement viewer count and broadcast ──
  app.post("/streaming/sessions/:sessionId/leave", async (request, reply) => {
    const userId = resolveAuthenticatedUserId(request);
    const { sessionId } = sessionIdParamsSchema.parse(request.params);

    const row = await fetchSessionRow(db, sessionId);
    if (!row) {
      throw createApiError("STREAM_NOT_FOUND", `Stream session ${sessionId} not found`);
    }

    if (row.host_user_id === userId) {
      return {
        ok: true,
        viewerCount: activeViewersBySession.get(sessionId)?.size ?? row.viewer_count,
      };
    }

    const viewers = activeViewersBySession.get(sessionId);
    if (!viewers || !viewers.has(userId)) {
      return { ok: true, viewerCount: viewers?.size ?? row.viewer_count };
    }

    viewers.delete(userId);
    if (viewers.size === 0) {
      activeViewersBySession.delete(sessionId);
    }

    // Keep the floor-guarded decrement for the persisted column (pinned by
    // bidTransaction.test.ts), but the in-memory set is the authoritative
    // live count — emit and return its post-delete size.
    await db.query<LiveShoppingSessionRow>(
      `UPDATE live_shopping_sessions
         SET viewer_count = GREATEST(0, viewer_count - 1)
       WHERE id = $1
       RETURNING *`,
      [sessionId],
    );
    void publishRealtimeEvent({
      topic: liveSessionTopic(sessionId),
      type: "live.viewer_count.update",
      payload: { count: viewers.size },
      seq: true,
      version: 1,
    });

    return { ok: true, viewerCount: viewers.size };
  });

  // ── Stream likes (hearts): tap a like on a live session ──
  // The aggregate lives on live_shopping_sessions.like_count (migration
  // 357). Each accepted POST increments it atomically, returns the new
  // total, and fans `live.like` out on the session topic — the same
  // broadcast mechanism bids/chat use — so every subscriber's counter
  // tracks the server total. Hearts are engagement telemetry, not a
  // per-user ledger, so no dedupe: repeated taps all count, bounded by
  // the per-viewer token bucket above (429 past the sustained rate).
  app.post("/streaming/sessions/:sessionId/like", async (request, reply) => {
    const userId = resolveAuthenticatedUserId(request);
    const { sessionId } = sessionIdParamsSchema.parse(request.params);

    const row = await fetchSessionRow(db, sessionId);
    if (!row) {
      throw createApiError("STREAM_NOT_FOUND", `Stream session ${sessionId} not found`);
    }

    // Likes only exist while the stream is on air — the same gate chat
    // enforces, so an ended or not-yet-live room cannot silently
    // accumulate engagement nobody sees.
    if (row.status !== "live" && row.status !== "ending") {
      reply.code(409);
      return {
        ok: false,
        error: "Session is not live",
        code: "STREAM_NOT_LIVE",
      };
    }

    if (!checkLiveLikeRateLimit(`${sessionId}:${userId}`)) {
      reply.code(429);
      return {
        ok: false,
        error: "Like rate limit exceeded. Please retry shortly.",
        code: "LIVE_LIKE_RATE_LIMITED",
      };
    }

    const updated = await db.query<{ like_count: string }>(
      `UPDATE live_shopping_sessions
         SET like_count = like_count + 1
       WHERE id = $1
       RETURNING like_count`,
      [sessionId],
    );
    const totalLikes = Number(updated.rows[0]?.like_count ?? 0);

    void publishRealtimeEvent({
      topic: liveSessionTopic(sessionId),
      type: "live.like",
      payload: { sessionId, totalLikes },
      seq: true,
      version: 1,
    });

    return { ok: true, totalLikes };
  });

  // ── Live chat: send a message ──
  app.post(
    "/streaming/sessions/:sessionId/chat",
    {
      config: {
        rateLimit: {
          max: 30,
          timeWindow: "1 minute",
        },
      },
    },
    async (request, reply) => {
      const userId = resolveAuthenticatedUserId(request);
      const { sessionId } = sessionIdParamsSchema.parse(request.params);
      const { message } = sendChatSchema.parse(request.body);

      const row = await fetchSessionRow(db, sessionId);
      if (!row) {
        throw createApiError("STREAM_NOT_FOUND", `Stream session ${sessionId} not found`);
      }

      // Chat only exists while the stream is live — an ended or not-yet-live
      // room must not silently accumulate messages nobody will see.
      if (row.status !== "live" && row.status !== "ending") {
        reply.code(409);
        return {
          ok: false,
          error: "Session is not live",
          code: "STREAM_NOT_LIVE",
        };
      }

      // Any authenticated user may chat (viewer or host). The host's
      // messages are flagged with isSeller so the UI can badge them.
      const isHost = row.host_user_id === userId;

      // UGC safety (Apple 1.2): a user blocked in either direction by the
      // host cannot participate in the room's chat.
      if (!isHost) {
        const blockCheck = await db.query<{ id: string }>(
          `SELECT id FROM user_blocks
           WHERE (blocker_id = $1 AND blocked_id = $2)
              OR (blocker_id = $2 AND blocked_id = $1)
           LIMIT 1`,
          [userId, row.host_user_id],
        );
        if (blockCheck.rowCount) {
          reply.code(403);
          return {
            ok: false,
            error: "You cannot chat in this stream",
            code: "STREAM_CHAT_BLOCKED",
          };
        }

        // Host moderation: a viewer muted in this stream cannot send chat.
        // The host's own sends skip every viewer gate (isHost branch above).
        if (readMutedViewers(row)[userId]) {
          reply.code(403);
          return {
            ok: false,
            error: "You have been muted in this stream",
            code: "STREAM_CHAT_MUTED",
          };
        }
      }

      // Deterministic scam-pattern gate — same classifier as DMs so live
      // chat cannot be used to move payments off-platform.
      const scamScan = scanMessageForScamPatterns(message);
      if (scamScan.severity === "high") {
        reply.code(400);
        return {
          ok: false,
          error: "This message contains patterns associated with scams. Please keep payments on the platform.",
          code: "STREAM_CHAT_SCAM_PATTERN",
        };
      }

      // Provider text moderation: 'rejected' never persists; 'review'
      // persists quarantined (visible to the sender, filtered from the room)
      // so a human reviewer sees the flagged text in context.
      const moderation = await moderateListingText(`live_chat_${sessionId}`, message);
      if (moderation.status === "rejected") {
        reply.code(422);
        return {
          ok: false,
          error: "Message rejected by content moderation",
          code: "MODERATION_REJECTED",
          labels: moderation.labels,
        };
      }
      const moderationState = moderation.status === "review" ? "quarantined" : "visible";

      const messageId = randomUUID();
      const userName = request.authUser?.userId ?? userId;
      const isSeller = isHost;

      const result = await db.query<LiveShoppingChatMessageRow>(
        `INSERT INTO live_shopping_chat_messages
           (id, session_id, user_id, user_name, message, type, is_seller, moderation_state)
         VALUES ($1, $2, $3, $4, $5, 'message', $6, $7)
         RETURNING *`,
        [messageId, sessionId, userId, userName, message, isSeller, moderationState],
      );

      // The author's username is the masked-handle raw material — one bounded
      // users read. The stored user_name (a raw user id) never reaches the
      // wire; see mapChatRow.
      const senderUsername = await fetchUsernameById(db, userId);
      // The send response belongs to the author — their own row keeps their
      // own id (held-row rendering and self-detection read it).
      const chatMessage = mapChatRow(result.rows[0], {
        username: senderUsername,
        selfUserId: userId,
      });

      // Quarantined messages are not broadcast to the room — they exist for
      // review but must not reach viewers before that review completes.
      if (moderationState === "visible") {
        // Privacy projection split: the room copy carries NO author id (the
        // host is excluded from it), while the host — the one subscriber
        // entitled to moderate — receives the same row through a targeted
        // delivery with the author id intact (mute/kick need it). The host
        // copy is unsequenced on purpose: the per-topic replay buffer is
        // readable by every session subscriber via /realtime/replay, so a
        // sequenced id-bearing copy there would re-leak what the room copy
        // hides. The host recovers any missed row from the chat snapshot
        // refetch on reconnect.
        const roomMessage = mapChatRow(result.rows[0], {
          username: senderUsername,
        });
        const hostMessage = mapChatRow(result.rows[0], {
          username: senderUsername,
          revealAuthorId: true,
        });
        void publishRealtimeEvent({
          topic: liveSessionTopic(sessionId),
          type: "live.chat.message",
          payload: { message: roomMessage },
          excludeUserIds: [row.host_user_id],
          seq: true,
          version: 1,
        });
        void publishRealtimeEvent({
          topic: liveSessionTopic(sessionId),
          type: "live.chat.message",
          payload: { message: hostMessage },
          userId: row.host_user_id,
          seq: false,
          version: 1,
        });
      } else {
        logger.warn(
          { sessionId, messageId, labels: moderation.labels },
          "Live chat message quarantined for review",
        );
      }

      reply.code(201);
      return { ok: true, message: chatMessage };
    },
  );

  // ── Live chat: fetch recent messages (paginated) ──
  app.get("/streaming/sessions/:sessionId/chat", async (request) => {
    const { sessionId } = sessionIdParamsSchema.parse(request.params);
    const { limit, before } = chatQuerySchema.parse(request.query ?? {});
    const viewerId = request.authUser?.userId ?? null;

    // For signed-in viewers, hide messages where a block exists between the
    // viewer and the author in either direction — the same predicate the
    // send path enforces between sender and host.
    const blockFilter = viewerId
      ? `AND NOT EXISTS (
           SELECT 1 FROM user_blocks ub
           WHERE (ub.blocker_id = ${"$v"} AND ub.blocked_id = m.user_id)
              OR (ub.blocker_id = m.user_id AND ub.blocked_id = ${"$v"})
         )`
      : '';
    // A quarantined live-chat row is held from the room until a reviewer
    // clears it, but the person who wrote it keeps their own row — the same
    // projection chat_messages applies to held DM text. Without it the author's
    // message vanishes with no trace, because the room broadcast is
    // deliberately suppressed for held text and this query was its only path
    // back to the author.
    const heldAuthorFilter = viewerId
      ? `OR (m.moderation_state = 'quarantined' AND m.user_id = ${"$v"})`
      : '';
    const baseSelect = `SELECT m.* FROM live_shopping_chat_messages m
            WHERE m.session_id = $1
              AND (m.moderation_state = 'visible' ${heldAuthorFilter})`;

    const result = await db.query<LiveShoppingChatMessageRow>(
      before
        ? `${baseSelect} AND m.created_at < $2 ${blockFilter}
            ORDER BY m.created_at DESC
            LIMIT $3`.replaceAll('$v', '$4')
        : `${baseSelect} ${blockFilter}
            ORDER BY m.created_at DESC
            LIMIT $2`.replaceAll('$v', '$3'),
      before
        ? viewerId ? [sessionId, before, limit, viewerId] : [sessionId, before, limit]
        : viewerId ? [sessionId, limit, viewerId] : [sessionId, limit],
    );

    // Privacy projection context: the session row is read first so the
    // author-id reveal follows the same moderation entitlement the
    // moderation routes enforce — the host (or an admin) needs author ids
    // to act on viewer rows; every other reader gets the null projection.
    const sessionRow = await fetchSessionRow(db, sessionId);
    const mayRevealAuthorIds =
      sessionRow != null &&
      viewerId != null &&
      isSessionHostOrAdmin(sessionRow, viewerId, request);
    const usernames = await fetchUsernamesByIds(
      db,
      result.rows.map((row) => row.user_id),
    );
    const projectRow = (row: LiveShoppingChatMessageRow) =>
      mapChatRow(row, {
        username: usernames.get(row.user_id) ?? null,
        selfUserId: viewerId,
        revealAuthorId: mayRevealAuthorIds,
      });

    const messages = result.rows.map(projectRow).reverse();

    // Pinned message (host-set, session metadata) — resolve the
    // referenced row so clients receive the same mapped shape the
    // live.chat.pinned event carries. A message quarantined after being
    // pinned no longer resolves: the reference stays stored but reads
    // back null rather than surfacing unreviewed content.
    const pinnedRef = sessionRow ? readPinnedMessage(sessionRow) : null;
    let pinnedMessage: ReturnType<typeof mapChatRow> | null = null;
    if (pinnedRef) {
      const pinnedResult = await db.query<LiveShoppingChatMessageRow>(
        `SELECT * FROM live_shopping_chat_messages
         WHERE id = $1 AND session_id = $2 AND moderation_state = 'visible'
         LIMIT 1`,
        [pinnedRef.messageId, sessionId],
      );
      pinnedMessage = pinnedResult.rows[0]
        ? projectRow(pinnedResult.rows[0])
        : null;
    }

    return { ok: true, messages, pinnedMessage };
  });

  // ── Live chat: report a message ──
  // UGC report path bridged into the safety case graph — the subject is the
  // message, so severity>=3 reports can auto-limit the author's reach.
  app.post(
    "/streaming/sessions/:sessionId/chat/:messageId/report",
    async (request, reply) => {
      const reporterId = resolveAuthenticatedUserId(request);
      const { sessionId, messageId } = z
        .object({
          sessionId: z.string().min(2).max(200),
          messageId: z.string().min(2).max(200),
        })
        .parse(request.params);
      const payload = z
        .object({
          // The safety intake reads severity, legality and the minor flag from
          // safety_reason_codes by code, so a live-chat report has to be able
          // to name the harm rather than file everything as 'other' (severity
          // 1, which can never reach the auto-limit or an elevated SLA).
          // Item-only and seller-only codes are not offered here — a live chat
          // row is speech, not a listing or a service. The three chat-era
          // aliases remain accepted; the intake map folds them onto the same
          // codes.
          reason: z.enum([
            'spam', 'harassment', 'hate_speech', 'scam', 'off_platform',
            'impersonation', 'minor_safety', 'inappropriate', 'other',
            'scam_fraud', 'inappropriate_content', 'off_platform_payment',
          ]),
          details: z.string().trim().max(2000).optional(),
          idempotencyKey: z.string().min(2).optional(),
        })
        .parse(request.body ?? {});

      const messageResult = await db.query<LiveShoppingChatMessageRow>(
        `SELECT * FROM live_shopping_chat_messages
         WHERE id = $1 AND session_id = $2
         LIMIT 1`,
        [messageId, sessionId],
      );
      const target = messageResult.rows[0];
      if (!target) {
        reply.code(404);
        return { ok: false, error: "Chat message not found", code: "STREAM_CHAT_MESSAGE_NOT_FOUND" };
      }
      if (target.user_id === reporterId) {
        reply.code(400);
        return { ok: false, error: "You cannot report your own message", code: "STREAM_CHAT_REPORT_SELF" };
      }

      const { reportId: effectiveReportId, duplicated } = await recordConsumerReport(db, {
        kind: 'live_chat',
        reportId: createRuntimeId('lcrpt'),
        reporterId,
        subjectId: messageId,
        reason: payload.reason,
        details: payload.details ?? null,
        evidenceMessageId: messageId,
        idempotencyKey: payload.idempotencyKey ?? null,
        subjectSnapshot: {
          sessionId,
          authorUserId: target.user_id,
          messageExcerpt: target.message.slice(0, 280),
        },
      });

      reply.code(duplicated ? 200 : 201);
      return { ok: true, reportId: effectiveReportId, duplicated };
    },
  );

  // ── Host chat pinning: pin a message for every viewer ──
  // Host/admin only. The pin is a session-metadata reference
  // (metadata.pinnedMessage) resolved through the same visible-message
  // predicate as the chat feed — a quarantined or cross-session message
  // can never be pinned, and a message quarantined *after* pinning stops
  // resolving. Emits live.chat.pinned with the resolved message so all
  // connected viewers converge without a refetch.
  app.put(
    "/streaming/sessions/:sessionId/chat/pinned",
    async (request, reply) => {
      const userId = resolveAuthenticatedUserId(request);
      const { sessionId } = sessionIdParamsSchema.parse(request.params);
      const { messageId } = pinChatSchema.parse(request.body ?? {});

      const row = await fetchSessionRow(db, sessionId);
      if (!row) {
        throw createApiError("STREAM_NOT_FOUND", `Stream session ${sessionId} not found`);
      }
      if (!isSessionHostOrAdmin(row, userId, request)) {
        reply.code(403);
        return {
          ok: false,
          error: "Forbidden: only the host can pin chat messages",
          code: "FORBIDDEN",
        };
      }

      const messageResult = await db.query<LiveShoppingChatMessageRow>(
        `SELECT * FROM live_shopping_chat_messages
         WHERE id = $1 AND session_id = $2
         LIMIT 1`,
        [messageId, sessionId],
      );
      const target = messageResult.rows[0];
      if (!target) {
        reply.code(404);
        return {
          ok: false,
          error: "Chat message not found in this session",
          code: "STREAM_CHAT_MESSAGE_NOT_FOUND",
        };
      }
      if (target.moderation_state !== "visible") {
        reply.code(409);
        return {
          ok: false,
          error: "Only visible chat messages can be pinned",
          code: "STREAM_CHAT_MESSAGE_NOT_PINNABLE",
        };
      }

      await db.query(
        `UPDATE live_shopping_sessions
           SET metadata = jsonb_set(
                 COALESCE(metadata, '{}'::jsonb),
                 ARRAY['pinnedMessage'],
                 $2::jsonb,
                 true)
         WHERE id = $1`,
        [
          sessionId,
          JSON.stringify({
            messageId,
            pinnedAt: new Date().toISOString(),
            pinnedBy: userId,
          } satisfies LivePinnedMessageRef),
        ],
      );

      // The pin broadcast reaches every subscriber — masked-handle
      // projection, no author id (the pin banner is display-only; the host
      // moderates from the chat list, whose rows carry ids under the
      // host-scoped chat projection).
      const pinnedAuthorUsername = await fetchUsernameById(db, target.user_id);
      const pinnedMessage = mapChatRow(target, {
        username: pinnedAuthorUsername,
      });

      void publishRealtimeEvent({
        topic: liveSessionTopic(sessionId),
        type: "live.chat.pinned",
        payload: { sessionId, message: pinnedMessage },
        seq: true,
        version: 1,
      });

      return { ok: true, pinnedMessage };
    },
  );

  // ── Host chat pinning: clear the pinned message ──
  // Idempotent — clearing when nothing is pinned still emits
  // live.chat.unpinned so any divergent client converges on "no pin".
  app.delete(
    "/streaming/sessions/:sessionId/chat/pinned",
    async (request, reply) => {
      const userId = resolveAuthenticatedUserId(request);
      const { sessionId } = sessionIdParamsSchema.parse(request.params);

      const row = await fetchSessionRow(db, sessionId);
      if (!row) {
        throw createApiError("STREAM_NOT_FOUND", `Stream session ${sessionId} not found`);
      }
      if (!isSessionHostOrAdmin(row, userId, request)) {
        reply.code(403);
        return {
          ok: false,
          error: "Forbidden: only the host can unpin chat messages",
          code: "FORBIDDEN",
        };
      }

      const previous = readPinnedMessage(row);

      await db.query(
        `UPDATE live_shopping_sessions
           SET metadata = COALESCE(metadata, '{}'::jsonb)
                 #- ARRAY['pinnedMessage']
         WHERE id = $1`,
        [sessionId],
      );

      void publishRealtimeEvent({
        topic: liveSessionTopic(sessionId),
        type: "live.chat.unpinned",
        payload: {
          sessionId,
          messageId: previous?.messageId ?? null,
        },
        seq: true,
        version: 1,
      });

      return { ok: true, pinnedMessage: null };
    },
  );

  // ── Host viewer moderation: list muted viewers ──
  // Host/admin only — the host console needs the muted set to offer
  // "Unmute" on viewers already silenced in this stream.
  app.get(
    "/streaming/sessions/:sessionId/moderation/viewers",
    async (request, reply) => {
      const userId = resolveAuthenticatedUserId(request);
      const { sessionId } = sessionIdParamsSchema.parse(request.params);

      const row = await fetchSessionRow(db, sessionId);
      if (!row) {
        throw createApiError("STREAM_NOT_FOUND", `Stream session ${sessionId} not found`);
      }
      if (!isSessionHostOrAdmin(row, userId, request)) {
        reply.code(403);
        return {
          ok: false,
          error: "Forbidden: only the host can view stream moderation state",
          code: "FORBIDDEN",
        };
      }

      const muted = Object.entries(readMutedViewers(row)).map(
        ([mutedUserId, entry]) => ({
          userId: mutedUserId,
          mutedAt: entry?.mutedAt ?? null,
          mutedBy: entry?.mutedBy ?? null,
        }),
      );
      return { ok: true, muted };
    },
  );

  // ── Host viewer moderation: mute a viewer ──
  // The viewer can keep watching but cannot send chat in this stream and
  // cannot obtain a new viewer token (a kick + mute keeps them out).
  // Idempotent — re-muting refreshes the entry.
  app.post(
    "/streaming/sessions/:sessionId/moderation/mute",
    async (request, reply) => {
      const userId = resolveAuthenticatedUserId(request);
      const { sessionId } = sessionIdParamsSchema.parse(request.params);
      const { userId: targetUserId } = viewerModerationSchema.parse(request.body);

      const row = await fetchSessionRow(db, sessionId);
      if (!row) {
        throw createApiError("STREAM_NOT_FOUND", `Stream session ${sessionId} not found`);
      }
      if (!isSessionHostOrAdmin(row, userId, request)) {
        reply.code(403);
        return {
          ok: false,
          error: "Forbidden: only the host can mute viewers",
          code: "FORBIDDEN",
        };
      }
      if (targetUserId === row.host_user_id) {
        reply.code(400);
        return {
          ok: false,
          error: "The host cannot be moderated in their own stream",
          code: "CANNOT_MODERATE_HOST",
        };
      }

      // Atomic per-key JSONB write — concurrent host/admin actions merge
      // instead of a read-modify-write losing one of them.
      await db.query(
        `UPDATE live_shopping_sessions
           SET metadata = jsonb_set(
                 COALESCE(metadata, '{}'::jsonb),
                 ARRAY['viewerModeration', 'muted', $2],
                 $3::jsonb,
                 true)
         WHERE id = $1`,
        [
          sessionId,
          targetUserId,
          JSON.stringify({
            mutedAt: new Date().toISOString(),
            mutedBy: userId,
          } satisfies LiveViewerMuteEntry),
        ],
      );

      // Privileged delivery: the moderated viewer is the only recipient —
      // the room copy would let any subscriber enumerate who gets moderated.
      // Unsequenced on purpose so the id-bearing payload never lands in the
      // per-topic replay buffer that /realtime/replay exposes to every
      // session subscriber.
      void publishRealtimeEvent({
        topic: liveSessionTopic(sessionId),
        type: "live.viewer.muted",
        payload: { sessionId, userId: targetUserId },
        userId: targetUserId,
        seq: false,
        version: 1,
      });
      auditViewerModeration(db, {
        action: "live_stream.viewer_muted",
        sessionId,
        actorUserId: userId,
        targetUserId,
      });

      return { ok: true, userId: targetUserId, muted: true };
    },
  );

  // ── Host viewer moderation: unmute a viewer ──
  // Idempotent — unmuting a viewer who is not muted is a no-op.
  app.post(
    "/streaming/sessions/:sessionId/moderation/unmute",
    async (request, reply) => {
      const userId = resolveAuthenticatedUserId(request);
      const { sessionId } = sessionIdParamsSchema.parse(request.params);
      const { userId: targetUserId } = viewerModerationSchema.parse(request.body);

      const row = await fetchSessionRow(db, sessionId);
      if (!row) {
        throw createApiError("STREAM_NOT_FOUND", `Stream session ${sessionId} not found`);
      }
      if (!isSessionHostOrAdmin(row, userId, request)) {
        reply.code(403);
        return {
          ok: false,
          error: "Forbidden: only the host can unmute viewers",
          code: "FORBIDDEN",
        };
      }

      await db.query(
        `UPDATE live_shopping_sessions
           SET metadata = COALESCE(metadata, '{}'::jsonb)
                 #- ARRAY['viewerModeration', 'muted', $2]
         WHERE id = $1`,
        [sessionId, targetUserId],
      );

      // Privileged delivery to the acted-upon viewer only, unsequenced so
      // the payload never enters the subscriber-readable replay buffer —
      // same rule as the mute/kick events.
      void publishRealtimeEvent({
        topic: liveSessionTopic(sessionId),
        type: "live.viewer.unmuted",
        payload: { sessionId, userId: targetUserId },
        userId: targetUserId,
        seq: false,
        version: 1,
      });
      auditViewerModeration(db, {
        action: "live_stream.viewer_unmuted",
        sessionId,
        actorUserId: userId,
        targetUserId,
      });

      return { ok: true, userId: targetUserId, muted: false };
    },
  );

  // ── Host viewer moderation: kick a viewer ──
  // Ejects the viewer from the live room now. The kick is deliberately not
  // persisted: a kicked viewer may rejoin with a fresh viewer token unless
  // they are also muted (viewer-token issuance denies muted users — see
  // the /token route). The live.viewer.kicked event is how connected
  // clients learn to eject the viewer; the viewer-count event keeps the
  // broadcast count honest when the kicked user was in the live set.
  app.post(
    "/streaming/sessions/:sessionId/moderation/kick",
    async (request, reply) => {
      const userId = resolveAuthenticatedUserId(request);
      const { sessionId } = sessionIdParamsSchema.parse(request.params);
      const { userId: targetUserId } = viewerModerationSchema.parse(request.body);

      const row = await fetchSessionRow(db, sessionId);
      if (!row) {
        throw createApiError("STREAM_NOT_FOUND", `Stream session ${sessionId} not found`);
      }
      if (!isSessionHostOrAdmin(row, userId, request)) {
        reply.code(403);
        return {
          ok: false,
          error: "Forbidden: only the host can remove viewers",
          code: "FORBIDDEN",
        };
      }
      if (targetUserId === row.host_user_id) {
        reply.code(400);
        return {
          ok: false,
          error: "The host cannot be removed from their own stream",
          code: "CANNOT_MODERATE_HOST",
        };
      }

      const viewers = activeViewersBySession.get(sessionId);
      const wasPresent = viewers?.delete(targetUserId) ?? false;
      if (viewers && viewers.size === 0) {
        activeViewersBySession.delete(sessionId);
      }

      // Privileged delivery: the kicked viewer is the only recipient — the
      // ejection beat is theirs, and a room-wide copy would publish who was
      // removed. Unsequenced so the payload never enters the
      // subscriber-readable replay buffer (same rule as mute/unmute).
      void publishRealtimeEvent({
        topic: liveSessionTopic(sessionId),
        type: "live.viewer.kicked",
        payload: { sessionId, userId: targetUserId },
        userId: targetUserId,
        seq: false,
        version: 1,
      });
      if (wasPresent) {
        void publishRealtimeEvent({
          topic: liveSessionTopic(sessionId),
          type: "live.viewer_count.update",
          payload: { count: viewers?.size ?? 0 },
          seq: true,
          version: 1,
        });
      }
      auditViewerModeration(db, {
        action: "live_stream.viewer_kicked",
        sessionId,
        actorUserId: userId,
        targetUserId,
      });

      return {
        ok: true,
        userId: targetUserId,
        kicked: true,
        viewerCount: viewers?.size ?? 0,
      };
    },
  );

  // ── Current lot: host sets the current lot ──
  app.put("/streaming/sessions/:sessionId/current-lot", async (request, reply) => {
    const userId = resolveAuthenticatedUserId(request);
    const { sessionId } = sessionIdParamsSchema.parse(request.params);
    const { listingId, lotNumber } = setCurrentLotSchema.parse(request.body);

    const row = await fetchSessionRow(db, sessionId);
    if (!row) {
      throw createApiError("STREAM_NOT_FOUND", `Stream session ${sessionId} not found`);
    }
    if (row.host_user_id !== userId && request.authUser?.role !== "admin") {
      reply.code(403);
      return { ok: false, error: "Forbidden: only the host can set the current lot", code: "FORBIDDEN" };
    }

    const existing = await fetchCurrentLotRow(db, sessionId);
    // A re-pin of the SAME lot preserves its bidding state (host re-asserts
    // the pointer); a pin to a DIFFERENT lot fully resets — a new lot must
    // never inherit the previous lot's leader, winner, status or countdown
    // (re-pin residue: high_bidder_id survived while current_price zeroed,
    // leaving a ghost "high bidder at £0.00" on the wire).
    const sameLot =
      existing !== null &&
      existing.listing_id === listingId &&
      existing.lot_number === lotNumber;
    const result = await db.query<LiveShoppingCurrentLotRow>(
      `INSERT INTO live_shopping_current_lots
         (session_id, listing_id, lot_number, current_price, bid_count,
          status, opens_at, closes_at, high_bidder_id, winner_id, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
       ON CONFLICT (session_id) DO UPDATE SET
         listing_id = EXCLUDED.listing_id,
         lot_number = EXCLUDED.lot_number,
         current_price = EXCLUDED.current_price,
         bid_count = EXCLUDED.bid_count,
         status = EXCLUDED.status,
         opens_at = EXCLUDED.opens_at,
         closes_at = EXCLUDED.closes_at,
         high_bidder_id = EXCLUDED.high_bidder_id,
         winner_id = EXCLUDED.winner_id,
         updated_at = NOW()
       RETURNING *`,
      [
        sessionId,
        listingId,
        lotNumber,
        sameLot ? existing!.current_price : "0",
        sameLot ? existing!.bid_count : 0,
        sameLot ? existing!.status : "open",
        sameLot ? existing!.opens_at : null,
        sameLot ? existing!.closes_at : null,
        sameLot ? existing!.high_bidder_id : null,
        sameLot ? existing!.winner_id : null,
      ],
    );

    // Re-read through the live_lots join so the emitted current-lot state
    // carries the authoritative closes_at/extension_count countdown fields.
    const refreshed = await fetchCurrentLotRow(db, sessionId);
    // The host's own response keeps the entitled projection (the host is the
    // requester); the room broadcast is the anonymous projection — a re-pin
    // event must not publish the outgoing lot's winner/leader ids to every
    // subscriber.
    const hostLot = refreshed
      ? mapCurrentLotRow(refreshed, { selfUserId: userId })
      : mapCurrentLotRow(result.rows[0], { selfUserId: userId });
    const roomLot = {
      ...hostLot,
      winnerId: null,
      orderId: null,
      highBidderId: null,
    };
    const previousLotNumber = existing?.lot_number ?? -1;

    void publishRealtimeEvent({
      topic: liveSessionTopic(sessionId),
      type: "live.current_lot.update",
      payload: {
        previousLotIndex: previousLotNumber,
        newLotIndex: lotNumber,
        lot: roomLot,
      },
      seq: true,
      version: 1,
    });

    return { ok: true, lot: hostLot };
  });

  // ── Current lot: get current lot state ──
  app.get("/streaming/sessions/:sessionId/current-lot", async (request) => {
    const { sessionId } = sessionIdParamsSchema.parse(request.params);

    const row = await fetchCurrentLotRow(db, sessionId);
    if (!row) {
      return { ok: true, lot: null };
    }
    // Entitlement projection: the winner/leader read their OWN ids back
    // (checkout link, self lead-check); every other reader — including
    // anonymous — gets the null projection plus the masked handle.
    return {
      ok: true,
      lot: mapCurrentLotRow(row, {
        selfUserId: request.authUser?.userId ?? null,
      }),
    };
  });

  // ── In-stream bids: place a bid on the current lot ──
  app.post("/streaming/sessions/:sessionId/bids", async (request, reply) => {
    const userId = resolveAuthenticatedUserId(request);
    const { sessionId } = sessionIdParamsSchema.parse(request.params);
    const { amount, clientBidId, lotId, ceiling } = placeBidSchema.parse(request.body);

    // Idempotent replay, resolved for the authenticated bidder BEFORE any
    // session/lot-state gate: a retried bid whose original insert committed
    // must replay its accepted row even when the lot has since closed or the
    // stream has ended — otherwise a legitimate retry would see
    // NO_CURRENT_LOT / STREAM_NOT_LIVE instead of its own success.
    //
    // The dedupe key is `client_bid_id` scoped to `bidder_id` (the partial
    // unique index from migration 186), never the bid `id` — one bidder's
    // clientBidId can neither replay nor collide with another bidder's bid.
    const findPriorBid = async (): Promise<LiveShoppingBidReplayRow | null> => {
      if (!clientBidId) return null;
      const prior = await db.query<LiveShoppingBidReplayRow>(
        `SELECT id, session_id, listing_id, lot_number, lot_id, bidder_id,
                amount, max_bid_gbp, is_proxy, created_at::text
           FROM live_shopping_bids
          WHERE bidder_id = $1 AND client_bid_id = $2
          LIMIT 1`,
        [userId, clientBidId],
      );
      return prior.rows[0] ?? null;
    };
    const replayResponse = async (priorBid: LiveShoppingBidReplayRow) => {
      const lotRow = await fetchCurrentLotRow(db, sessionId);
      // The replay is the bidder's own response — the entitled projection
      // (their own winner/lead ids), never another user's.
      const lotState = lotRow
        ? mapCurrentLotRow(lotRow, { selfUserId: userId })
        : null;
      // The replayed bid echoes the same masked-handle contract the live
      // path emits — a retried bid must not read back as a raw user id.
      const handleRow = await db.query<{ username: string | null }>(
        `SELECT username FROM users WHERE id = $1 LIMIT 1`,
        [priorBid.bidder_id],
      );
      return {
        ok: true,
        success: true,
        idempotent: true,
        bid: {
          id: priorBid.id,
          sessionId: priorBid.session_id,
          listingId: priorBid.listing_id,
          lotNumber: priorBid.lot_number,
          bidderId: priorBid.bidder_id,
          bidderHandleMasked: maskBidderHandle(handleRow.rows[0]?.username),
          amount: Number(priorBid.amount),
          // Echo the armed ceiling the durable row actually carries — a
          // retried ceiling bid replays the same contract it committed.
          maxBid: priorBid.max_bid_gbp === null ? null : Number(priorBid.max_bid_gbp),
          isProxy: priorBid.is_proxy === true,
          createdAt: priorBid.created_at,
        },
        // Armed only while the row's bidder still leads — a displaced
        // bidder's ceiling is dead (same rule as the live resolution).
        maxBidActive:
          priorBid.is_proxy === true && lotRow?.high_bidder_id === userId,
        // The replayed lot projection — a retried bid reports the same
        // current state the original response carried.
        lot: lotState,
        ...(lotState && lotRow
          ? {
              currentBid: lotState.currentPrice,
              bidCount: lotState.bidCount,
              isHighBidder: lotRow.high_bidder_id === userId,
            }
          : {}),
      };
    };

    /**
     * A replay must carry the SAME payload the committed row holds — the
     * attempt's lot and amount are part of its identity. A key replayed
     * with a different lot (e.g. an old attempt resubmitted against a
     * newly pinned lot after rollover, or a hand-edited retry) is a
     * payload mismatch, not a successful replay.
     */
    const replayPayloadMismatch = (
      priorBid: LiveShoppingBidReplayRow,
    ): boolean =>
      (lotId !== undefined
        && priorBid.lot_id !== lotId
        && priorBid.listing_id !== lotId)
      || Math.abs(Number(priorBid.amount) - amount) > 0.005;

    if (clientBidId) {
      const priorBid = await findPriorBid();
      if (priorBid) {
        if (priorBid.session_id !== sessionId) {
          reply.code(409);
          return {
            ok: false,
            error: "clientBidId was already used for a bid in another session",
            code: "CLIENT_BID_ID_REUSED",
          };
        }
        if (replayPayloadMismatch(priorBid)) {
          reply.code(409);
          return {
            ok: false,
            error: "clientBidId was already used for a bid on a different lot or amount",
            code: "IDEMPOTENCY_PAYLOAD_MISMATCH",
          };
        }
        return replayResponse(priorBid);
      }
    }

    const sessionRow = await fetchSessionRow(db, sessionId);
    if (!sessionRow) {
      throw createApiError("STREAM_NOT_FOUND", `Stream session ${sessionId} not found`);
    }
    if (sessionRow.status !== "live") {
      reply.code(409);
      return { ok: false, error: "Stream is not live", code: "STREAM_NOT_LIVE" };
    }

    const bidderName = request.authUser?.userId ?? userId;
    // Server-generated bid id — `clientBidId` is a dedupe key, not the row id.
    const bidId = randomUUID();
    const amountMinor = Math.round(amount * 100);

    const client = await db.connect();
    try {
      await client.query("BEGIN");

      // Lock the PINNED lot — not just any open lot. A host who advanced
      // the pin without closing the previous lot could otherwise let a bid
      // land on a lot that isn't on screen.
      const lotResult = await client.query<LiveLotRow & { due_now: boolean }>(
        `SELECT l.*, COALESCE(s.seller_id, li.seller_id) AS seller_id,
                li.status AS listing_status,
                COALESCE(s.title, li.title) AS lot_title,
                (l.closes_at IS NOT NULL AND l.closes_at <= NOW()) AS due_now
           FROM live_lots l
           JOIN live_shopping_current_lots c
             ON c.session_id = l.session_id
            AND c.listing_id = l.listing_id
           LEFT JOIN live_lot_snapshots s ON s.lot_id = l.id
           LEFT JOIN listings li ON li.id = l.listing_id
          WHERE l.session_id = $1 AND l.status = 'open'
          FOR UPDATE OF l`,
        [sessionId],
      );
      const lockedLot = lotResult.rows[0];
      if (!lockedLot) {
        await client.query("ROLLBACK");
        reply.code(409);
        return { ok: false, error: "No current lot set for this session", code: "NO_CURRENT_LOT" };
      }

      // R2: the bid attempt is pinned to the lot it was created for. When
      // the request carries `lotId` and the session's pinned lot has since
      // moved on (rollover between submit and retry), the attempt must
      // NOT silently apply to whatever lot is now on screen. The client
      // may send either the live_lots aggregate id or the listing id —
      // both identify the same pinned lot.
      if (
        lotId !== undefined
        && lockedLot.id !== lotId
        && lockedLot.listing_id !== lotId
      ) {
        await client.query("ROLLBACK");
        reply.code(409);
        return {
          ok: false,
          error: "This lot has moved on — refresh before bidding again",
          code: "LOT_MISMATCH",
        };
      }

      // The lot's listing must still be biddable — the same eligibility set
      // lot scheduling and settlement enforce ('active' | 'paused'). A
      // listing held at 'risk_pending' mid-stream (risk decision or
      // visibility enforcement), sold, deleted or missing must not keep
      // collecting bids on a lot that can never settle.
      if (
        lockedLot.listing_status !== 'active'
        && lockedLot.listing_status !== 'paused'
      ) {
        await client.query("ROLLBACK");
        reply.code(409);
        return {
          ok: false,
          error: "This lot's listing is no longer available for bidding",
          code: "LISTING_NOT_BIDDABLE",
        };
      }

      // The lot's seller (immutable snapshot taken at schedule time) can
      // never bid on their own lot — same SELLER_RESTRICTED rule the
      // auctions engine enforces.
      if (lockedLot.seller_id === userId) {
        await client.query("ROLLBACK");
        reply.code(403);
        return {
          ok: false,
          error: "Seller cannot bid on their own lot",
          code: "SELLER_RESTRICTED",
        };
      }

      const projectionResult = await client.query<LiveShoppingCurrentLotRow>(
        `SELECT * FROM live_shopping_current_lots WHERE session_id = $1 LIMIT 1`,
        [sessionId],
      );
      const projection = projectionResult.rows[0];
      const lotNumber = projection?.lot_number ?? lockedLot.position;

      // The server deadline is authoritative: a *new* bid landing at/after
      // closes_at is rejected even though the sweep has not flipped the lot
      // to closed yet — otherwise the deadline would be cosmetic. Idempotent
      // replays are resolved above so a retried accepted bid still reports
      // success rather than lying about a rejection. "At or after" is decided
      // by the same due_now expression the engine's own close path uses, in the
      // statement that locked this row, instead of comparing the stored instant
      // against this Node process's clock (lib/auctionClock.ts).
      if (lockedLot.due_now) {
        await client.query("ROLLBACK");
        reply.code(409);
        return {
          ok: false,
          error: "Bidding window for this lot has closed",
          code: "LOT_BIDDING_CLOSED",
        };
      }

      const highBidMinor = Number(lockedLot.high_bid_minor ?? 0);
      const minIncrement = Number(lockedLot.min_increment_minor ?? 0);
      const startPriceMinor = Number(lockedLot.start_price_minor ?? 0);
      // Floor: the first bid must clear the lot's start price; every bid
      // must clear high bid + min increment. A zero host increment still
      // requires a strictly higher bid — a same-price bid must not be able
      // to steal the high-bidder position.
      const requiredMinor = Math.max(startPriceMinor, highBidMinor + Math.max(minIncrement, 1));
      if (amountMinor < requiredMinor) {
        await client.query("ROLLBACK");
        reply.code(422);
        return {
          ok: false,
          error: `Bid must be at least ${(requiredMinor / 100).toFixed(2)} (start price ${(startPriceMinor / 100).toFixed(2)}, current high bid ${(highBidMinor / 100).toFixed(2)} plus increment ${(minIncrement / 100).toFixed(2)})`,
          code: "BID_TOO_LOW",
          currentPrice: highBidMinor / 100,
          bidCount: projection?.bid_count ?? 0,
        };
      }

      // The bidder's true commitment is the armed ceiling when supplied —
      // bound it by the same buy-now rule the auctions engine enforces so
      // auto-resolution can never push the standing price into buy-now
      // territory. A bidder willing to pay the fixed price uses the
      // dedicated buy-now path.
      const buyNowMinor =
        lockedLot.buy_now_price_minor === null || lockedLot.buy_now_price_minor === undefined
          ? null
          : Number(lockedLot.buy_now_price_minor);
      const ceilingMinor = ceiling === undefined ? null : Math.round(ceiling * 100);
      if (buyNowMinor !== null && (ceilingMinor ?? amountMinor) >= buyNowMinor) {
        await client.query("ROLLBACK");
        reply.code(409);
        return {
          ok: false,
          error: "Your bid meets or exceeds the Buy Now price. Use Buy Now to purchase this lot immediately.",
          code: "BUY_NOW_REVIEW_REQUIRED",
          buyNowPriceMinor: buyNowMinor,
        };
      }

      // The incumbent's armed ceiling: COALESCE(max_bid_gbp, amount) of the
      // top accepted ledger row on this lot — only the leader's max is
      // armed; every displaced bidder's ceiling died when they were outbid
      // (same rule as auction_bids, migration 342 → 358).
      const topBidRow = await client.query<{
        bidder_id: string;
        amount: string;
        max_bid_gbp: string | null;
      }>(
        `SELECT bidder_id, amount, max_bid_gbp
           FROM live_shopping_bids
          WHERE lot_id = $1 AND status = 'accepted'
          ORDER BY amount DESC, created_at ASC
          LIMIT 1`,
        [lockedLot.id],
      );
      const topBid = topBidRow.rows[0] ?? null;
      const topBidderId = topBid?.bidder_id ?? lockedLot.high_bidder_id;
      const topCeilingGbp = topBid
        ? Number(topBid.max_bid_gbp ?? topBid.amount)
        : null;

      // Second-price proxy resolution (lib/auctionProxyBidding.ts): the
      // incoming bid lands at its submitted amount, then armed ceilings
      // fire — the incumbent auto-defends and/or the challenger's proxy
      // advances to the winning increment. Every resolved step is a real
      // ledger row counted in bid_count; only the first row carries the
      // caller's client_bid_id dedupe key.
      const proxyPlan = resolveProxyBidPlan({
        bidderId: userId,
        amountGbp: roundTo(amount, 2),
        maxBidGbp: ceiling === undefined ? null : roundTo(ceiling, 2),
        incrementGbp: minIncrement / 100,
        topBidderId,
        topCeilingGbp,
      });

      const insertedBidIds: string[] = [];
      for (const [index, planRow] of proxyPlan.rows.entries()) {
        const rowId = index === 0 ? bidId : randomUUID();
        insertedBidIds.push(rowId);
        await client.query(
          `INSERT INTO live_shopping_bids
             (id, session_id, listing_id, lot_number, bidder_id, amount, lot_id, client_bid_id, status,
              max_bid_gbp, is_proxy, is_auto)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'accepted', $9, $10, $11)`,
          [
            rowId,
            sessionId,
            lockedLot.listing_id,
            lotNumber,
            planRow.bidderId,
            planRow.amountGbp,
            lockedLot.id,
            index === 0 ? clientBidId ?? null : null,
            planRow.maxBidGbp,
            planRow.isProxy,
            planRow.isAuto,
          ],
        );
      }

      // The row that owns the resolved top price anchors high_bid_id — on
      // a defence win that's the incumbent's auto row, on a takeover the
      // challenger's auto-advance (or their own row when no advance ran).
      let leadingBidRowId: string = bidId;
      const resolvedMinor = Math.round(proxyPlan.currentBidGbp * 100);
      for (const [index, planRow] of proxyPlan.rows.entries()) {
        if (
          planRow.bidderId === proxyPlan.leadingBidderId
          && Math.round(planRow.amountGbp * 100) === resolvedMinor
        ) {
          leadingBidRowId = insertedBidIds[index];
        }
      }

      await client.query(
        `UPDATE live_lots
           SET high_bid_minor = GREATEST(high_bid_minor, $2),
               high_bidder_id = $3,
               high_bid_id = $4,
               version = version + 1
         WHERE id = $1`,
        [lockedLot.id, resolvedMinor, proxyPlan.leadingBidderId, leadingBidRowId],
      );

      // Anti-snipe: a bid landing inside the closing window pushes closes_at
      // out, capped at MAX_EXTENSIONS so the lot cannot be extended forever.
      // The extension is written to live_lot_events and broadcast after commit
      // so every viewer's countdown re-syncs to the server deadline.
      let extension: { closes_at: string; extension_count: number; version: number } | null = null;
      if (lockedLot.closes_at) {
        const closeTime = Date.parse(lockedLot.closes_at);
        const now = Date.now();
        // Extend only for bids strictly before the deadline that land inside
        // the window; each extension adds a fixed amount to the prior
        // deadline, capped so the lot cannot be extended forever.
        if (
          now < closeTime
          && closeTime - now <= LIVE_LOT_ANTI_SNIPE_WINDOW_MS
          && lockedLot.extension_count < LIVE_LOT_ANTI_SNIPE_MAX_EXTENSIONS
        ) {
          const extensionResult = await client.query<{
            closes_at: string;
            extension_count: number;
            version: number;
          }>(
            `UPDATE live_lots
                SET closes_at = closes_at + make_interval(secs => $2),
                    extension_count = extension_count + 1,
                    version = version + 1,
                    updated_at = NOW()
              WHERE id = $1
              RETURNING closes_at::text, extension_count, version`,
            [lockedLot.id, LIVE_LOT_ANTI_SNIPE_EXTENSION_SECONDS],
          );
          extension = extensionResult.rows[0] ?? null;
          if (extension) {
            await client.query(
              `INSERT INTO live_lot_events
                 (id, lot_id, session_id, event_type, event_version, actor_id, payload)
               VALUES ($1, $2, $3, 'lot.extension', $4, $5, $6::jsonb)`,
              [
                randomUUID(),
                lockedLot.id,
                sessionId,
                extension.version,
                userId,
                JSON.stringify({
                  lotId: lockedLot.id,
                  closesAt: extension.closes_at,
                  extensionCount: extension.extension_count,
                  trigger: 'anti_snipe_bid',
                }),
              ],
            );
          }
        }
      }

      // The projection row is session-keyed, but the bid belongs to ONE lot.
      // The locking SELECT above takes FOR UPDATE OF l — it locks the
      // live_lots row, NOT the projection — and the pin route
      // (PUT /current-lot) commits without touching live_lots, so a host
      // re-pin can land between that lock and this write. Binding the
      // locked lot's listing_id makes a mid-flight re-pin a harmless no-op
      // — the same guard the buy-now path documents (liveLotEngine.ts,
      // "Harmless no-op when the pin has already moved on") — instead of
      // stamping the outgoing lot's price, bid count and high bidder onto
      // the freshly pinned lot's row. Money is never at stake here either
      // way (gates and settlement read the live_shopping_bids ledger), but
      // every cold reader of the projection (GET /current-lot, resnapshots,
      // entitled re-reads, same-lot re-pins) would render the phantom
      // price/leader this predicate refuses to write. A no-op falls through
      // to the in-transaction `projection` read below: the bidder's own
      // response describes the lot their bid was placed against, and the
      // shared row keeps the new pin's truth.
      const updated = await client.query<LiveShoppingCurrentLotRow>(
        `UPDATE live_shopping_current_lots
           SET current_price = GREATEST(current_price, $2),
               bid_count = bid_count + $3,
               high_bidder_id = $4,
               updated_at = NOW()
         WHERE session_id = $1
           AND listing_id = $5
         RETURNING *`,
        [
          sessionId,
          proxyPlan.currentBidGbp,
          proxyPlan.rows.length,
          proxyPlan.leadingBidderId,
          lockedLot.listing_id,
        ],
      );

      await client.query("COMMIT");

      const updatedLot = updated.rows[0] ?? projection;
      // The bidder's own response — entitled projection (their own ids).
      // The room broadcast below strips the id fields separately.
      const lotState = updatedLot ? mapCurrentLotRow(updatedLot, { selfUserId: userId }) : {
        sessionId,
        listingId: lockedLot.listing_id,
        lotNumber,
        currentPrice: proxyPlan.currentBidGbp,
        bidCount: (projection?.bid_count ?? 0) + proxyPlan.rows.length,
        updatedAt: new Date().toISOString(),
        closesAt: null as string | null,
        extensionCount: 0,
        bidderHandleMasked: null as string | null,
      };
      // Surface the authoritative deadline — the projection row itself does
      // not carry closes_at, so stamp the live_lots value (post-extension
      // when a snipe bid just extended the window).
      lotState.closesAt = extension?.closes_at ?? lockedLot.closes_at ?? null;
      lotState.extensionCount =
        extension?.extension_count ?? lockedLot.extension_count ?? 0;
      const createdAt = new Date().toISOString();

      // Masked handles — one bounded users read covering the placer and
      // the resolved leader (the same row when the bid takes the lead, a
      // second id when the incumbent's armed ceiling defended). The dock
      // renders eBay-grammar masks ("m***e"), never a raw user id.
      const handleRows = await db.query<{ id: string; username: string | null }>(
        `SELECT id, username FROM users WHERE id = ANY($1::text[])`,
        [[...new Set([userId, proxyPlan.leadingBidderId])]],
      );
      const usernameById = new Map(
        handleRows.rows.map((row) => [row.id, row.username]),
      );
      const bidderHandleMasked = maskBidderHandle(usernameById.get(userId));
      lotState.bidderHandleMasked = maskBidderHandle(
        usernameById.get(proxyPlan.leadingBidderId),
      );

      // Wire contract: the broadcast carries the masked-handle projection
      // ONLY — no raw bidder/leader/outbid user ids. The room is public to
      // every subscriber, and an id on this event is an enumeration channel;
      // the bidder's own id travels solely in their POST/replay response.
      // The outbid notification below still addresses the displaced party
      // server-side — it reads proxyPlan directly, not this payload.
      void publishRealtimeEvent({
        topic: liveSessionTopic(sessionId),
        type: "live.bid.placed",
        payload: {
          lotId: lockedLot.id,
          bid: {
            id: bidId,
            sessionId,
            listingId: lockedLot.listing_id,
            lotNumber,
            bidderHandleMasked,
            amount,
            maxBid: proxyPlan.rows[0].maxBidGbp,
            isProxy: proxyPlan.rows[0].isProxy,
            createdAt,
          },
          // The room's lot aggregate drops the raw id fields — the masked
          // leader handle carries the identity, and the ids belong to the
          // bidder's own response only. undefined serializes away, so a
          // client's `!== undefined` merge reads them as absent.
          lot: {
            ...lotState,
            highBidderId: undefined,
            winnerId: undefined,
            orderId: undefined,
          },
          newCurrentPrice: lotState.currentPrice,
          newBidCount: lotState.bidCount,
          // Post-resolution leadership — proxy defence/advance can move the
          // lead beyond the submitted amount or straight past the bidder.
          // Masked only, for the same reason the placer's handle is.
          leadingBidderHandleMasked: lotState.bidderHandleMasked,
          defenceFired: proxyPlan.defenceFired,
        },
        seq: true,
        version: 1,
      });

      // live_outbid — the displaced party gets the auctions engine's
      // "you've been outbid" beat: the previous leader on a takeover, or
      // the incoming bidder when the incumbent's armed ceiling instantly
      // outbid them (outbidUserId carries both). Failure is logged, never
      // propagated — a notification must not fail a committed bid.
      //
      // Bidder-identity policy for the auction notification family (one
      // rule, three emitters — auction_bid, auction_outbid, live_outbid):
      // identity rides only with the ENTITLED reader. The recipient here is
      // a displaced bidder — a third party to the new leader, exactly the
      // reader the masked ledger and the live.bid.placed broadcast exist to
      // protect identity FROM (lib/bidderHandle.ts: "a leaked id is what
      // this exists to prevent" — a raw actor id resolves back to a full
      // profile through the public user read). So this notification carries
      // no actorUserId: the family's sibling auction_outbid says "Someone
      // outbid you" with no actor, and this row must not disagree with it
      // or name the outbidder in its a11y label while its body says
      // "Someone". The seller's entitlement (auction_bid's private
      // bidderId) is a different reader class and stays where it is.
      if (proxyPlan.outbidUserId) {
        try {
          const notify = await resolveNotify(queueUserNotification);
          if (notify) {
            const lotTitle = lockedLot.lot_title?.trim() || "a live lot";
            await notify({
              userId: proxyPlan.outbidUserId,
              title: "You've been outbid",
              body: `Someone outbid you with ${proxyPlan.currentBidGbp.toFixed(2)} GBP on ${lotTitle}. Place a new bid to reclaim the top spot.`,
              eventType: "live_outbid",
              payload: {
                event: "live_outbid",
                sessionId,
                lotId: lockedLot.id,
                listingId: lockedLot.listing_id,
                lotNumber,
                lotTitle: lockedLot.lot_title ?? null,
                sessionTitle: sessionRow.title,
                newBidAmountGbp: proxyPlan.currentBidGbp,
                // The next bid must beat the resolved top price — mirrors
                // the auctions payload the bid sheet prefills from.
                minimumNextBidGbp: roundTo(
                  proxyPlan.currentBidGbp + minIncrement / 100,
                  2,
                ),
                openBidSheet: true,
              },
              route: {
                screen: "LiveStreamViewer",
                params: { sessionId, lotId: lockedLot.id },
              },
              metadata: { source: "live_outbid_route" },
              idempotencyKey: `live_outbid:${bidId}:${proxyPlan.outbidUserId}`,
            });
          }
        } catch (error) {
          logger.warn(
            { err: error, sessionId, lotId: lockedLot.id },
            "[streaming] live_outbid notification failed",
          );
        }
      }

      // Anti-snipe extension — separate event so viewers' countdowns re-sync
      // even if they missed which bid triggered it.
      if (extension) {
        void publishRealtimeEvent({
          topic: liveSessionTopic(sessionId),
          type: "lot.extension",
          payload: {
            lotId: lockedLot.id,
            listingId: lockedLot.listing_id,
            closesAt: extension.closes_at,
            extensionCount: extension.extension_count,
            maxExtensions: LIVE_LOT_ANTI_SNIPE_MAX_EXTENSIONS,
          },
          seq: true,
          version: 1,
        });
      }

      reply.code(201);
      return {
        ok: true,
        bid: {
          id: bidId,
          sessionId,
          listingId: lockedLot.listing_id,
          lotNumber,
          bidderId: userId,
          bidderName,
          bidderHandleMasked,
          amount,
          // The stored row's ceiling — a leader's plain re-bid can still be
          // proxy-armed via ceiling carry-over (resolveProxyBidPlan
          // same-bidder rule), so the echo reads the resolved row, not the
          // request field.
          maxBid: proxyPlan.rows[0].maxBidGbp,
          isProxy: proxyPlan.rows[0].isProxy,
          createdAt,
        },
        // Contract flag the dock's max-bid affordance reads. Armed only
        // while the bidder still leads — an instantly-outbid ceiling is
        // dead, not active.
        maxBidActive:
          proxyPlan.rows[0].isProxy && proxyPlan.leadingBidderId === userId,
        // A ceiling bid can be instantly outbid by the incumbent's armed
        // max — the response must not imply the caller leads.
        isHighBidder: proxyPlan.leadingBidderId === userId,
        lot: lotState,
      };
    } catch (err) {
      // Never release a client mid-transaction back into the pool.
      await client.query("ROLLBACK").catch(() => {});
      const code = (err as { code?: string })?.code;
      if (code === "23505" && clientBidId) {
        // Unique-violation on idx_live_bids_client_bid_id: a concurrent
        // request already committed this bidder's bid under the same
        // clientBidId between our pre-check and the INSERT. Resolve the
        // durable row and replay it.
        const priorBid = await findPriorBid();
        if (priorBid) {
          if (priorBid.session_id !== sessionId) {
            reply.code(409);
            return {
              ok: false,
              error: "clientBidId was already used for a bid in another session",
              code: "CLIENT_BID_ID_REUSED",
            };
          }
          if (replayPayloadMismatch(priorBid)) {
            reply.code(409);
            return {
              ok: false,
              error: "clientBidId was already used for a bid on a different lot or amount",
              code: "IDEMPOTENCY_PAYLOAD_MISMATCH",
            };
          }
          return replayResponse(priorBid);
        }
      }
      if (code === "40001" || code === "40P01") {
        reply.code(409);
        return {
          ok: false,
          error: "BID_CONFLICT",
          code: "BID_CONFLICT",
          message: "Another bid was placed simultaneously. Please retry.",
        };
      }
      throw err;
    } finally {
      client.release();
    }
  });

  // ── Bid outcome lookup (R2) ──
  // Read-only recovery for a bid whose response was lost. The clientBidId
  // is the attempt's immutable identity, scoped to the bidder; a committed
  // row answers `acknowledged` (with its durable status, so a recorded
  // rejection stays a rejection), and no row answers `safe_to_retry`. It
  // NEVER mutates state, so it can run on mount, after relaunch, or on
  // every "Check result" tap — an attempt can only be re-placed through
  // the same-key POST path, which the lotId pin above keeps honest across
  // a lot rollover.
  //
  // Unlike the auction-engine lookups, this 404 does NOT carry the
  // "absence is never proof" obligation (payout/bid/buy-now grammar) —
  // deliberately, and only because of how its clients are built:
  // useLiveBidActions never discards the clientBidId on a lost response
  // (the attempt record is durable before the POST, and every recovery
  // path — remount lookup, "Check result" — re-issues the SAME key, which
  // the idx_live_bids_client_bid_id unique index plus the 23505 replay
  // dedupe against a still-committing original in either ordering). A
  // 404 here can never trigger a fresh-key bid; it only chooses between
  // "resolve from the row" and "re-POST the same key", both safe. If a
  // future client ever mints a fresh clientBidId from this 404, this
  // route must join the processing-grammar family instead.
  app.get(
    "/streaming/sessions/:sessionId/bids/lookup-by-key/:clientBidId",
    async (request, reply) => {
      const userId = resolveAuthenticatedUserId(request);
      const params = z
        .object({
          sessionId: z.string().min(2).max(200),
          clientBidId: z.string().min(2).max(200),
        })
        .parse(request.params);
      const { sessionId, clientBidId } = params;

      const prior = await db.query<LiveShoppingBidReplayRow>(
        `SELECT id, session_id, listing_id, lot_number, lot_id, bidder_id,
                amount, max_bid_gbp, is_proxy, status, rejection_code,
                created_at::text
           FROM live_shopping_bids
          WHERE bidder_id = $1 AND client_bid_id = $2
          LIMIT 1`,
        [userId, clientBidId],
      );
      const bid = prior.rows[0];
      if (!bid || bid.session_id !== sessionId) {
        // No committed attempt under this key in this session. This is
        // not a proof that the original POST never landed (a still-
        // committing one is invisible here too) — see the route contract
        // above for why this 404 needs no processing grammar: clients
        // only ever answer it with a SAME-key re-POST, which the unique
        // index dedupes against the original in either ordering.
        reply.code(404);
        return { ok: false, status: "safe_to_retry" };
      }

      const handleRow = await db.query<{ username: string | null }>(
        `SELECT username FROM users WHERE id = $1 LIMIT 1`,
        [bid.bidder_id],
      );
      const lotRow = await fetchCurrentLotRow(db, sessionId);

      return {
        ok: true,
        status: "acknowledged" as const,
        // Bidder-scoped recovery read — the lot rides the caller's entitled
        // projection (their own ids only).
        bid: {
          id: bid.id,
          sessionId: bid.session_id,
          listingId: bid.listing_id,
          lotNumber: bid.lot_number,
          lotId: bid.lot_id,
          bidderId: bid.bidder_id,
          bidderHandleMasked: maskBidderHandle(handleRow.rows[0]?.username),
          amount: Number(bid.amount),
          maxBid: bid.max_bid_gbp === null ? null : Number(bid.max_bid_gbp),
          isProxy: bid.is_proxy === true,
          status: bid.status ?? "accepted",
          rejectionCode: bid.rejection_code ?? null,
          createdAt: bid.created_at,
        },
        lot: lotRow
          ? mapCurrentLotRow(lotRow, { selfUserId: userId })
          : null,
      };
    },
  );

  // Auto-close pass for one session — the sweep worker runs the same path
  // globally; this endpoint exists for manual/integration invocations. Each
  // due lot closes through the shared engine close path (same lifecycle
  // transition, live_lot_events entries and realtime fan-out as a host
  // close), so no divergent close semantics live here.
  app.post("/streaming/sessions/:sessionId/lots/auto-close", async (request, reply) => {
    const userId = resolveAuthenticatedUserId(request);
    const { sessionId } = sessionIdParamsSchema.parse(request.params);

    const sessionRow = await fetchSessionRow(db, sessionId);
    if (!sessionRow) {
      throw createApiError("STREAM_NOT_FOUND", `Stream session ${sessionId} not found`);
    }

    // Host/admin only — the sweep is also driven by the 5s worker tick, so
    // this endpoint is a manual trigger, not a public surface.
    if (sessionRow.host_user_id !== userId && request.authUser?.role !== "admin") {
      reply.code(403);
      return { ok: false, error: "Forbidden: only the host can trigger a lot sweep", code: "FORBIDDEN" };
    }

    const { closedLots, failedLots } = await sweepDueLiveLots(db, { sessionId });
    return { ok: true, closedLots, failedLots };
  });

  // ── LiveKit webhook receiver ──
  // Mount point for LiveKit server events. The /webhooks/* prefix is already
  // public in the consumer-auth allowlist and is covered by the
  // fastify-raw-body registration in index.ts, so request.rawBody carries the
  // exact bytes the signature was computed over. 'egress_ended' persists the
  // recording URL onto the session row; every other verified event no-ops 200.
  app.post("/webhooks/livekit", async (request, reply) => {
    const apiKey = config.livekitApiKey;
    const apiSecret = config.livekitApiSecret;
    if (!apiKey || !apiSecret) {
      reply.code(503);
      return {
        ok: false,
        error: "LiveKit webhook receiver is not configured",
        code: "LIVEKIT_NOT_CONFIGURED",
      };
    }

    const rawBody =
      typeof request.rawBody === "string"
        ? request.rawBody
        : request.rawBody
          ? request.rawBody.toString("utf8")
          : JSON.stringify(request.body ?? {});
    const authHeader = request.headers.authorization;
    const authorization = Array.isArray(authHeader) ? authHeader[0] : authHeader;

    try {
      const { WebhookReceiver } = await import("livekit-server-sdk");
      const receiver = new WebhookReceiver(apiKey, apiSecret);
      const event = await receiver.receive(rawBody, authorization);
      const eventType = event.event || "unknown";

      // egress_ended — a recording finished. The LiveKit room name is the
      // live_shopping_sessions.id (persistSession writes room.roomId as
      // the row id), so egressInfo.roomName locates the session directly.
      // The replayable URL arrives on whichever output the egress ran:
      // cloud-uploaded files carry fileResults[].location, segmented/HLS
      // carries segmentResults[].playlistLocation, stream outputs carry
      // streamResults[].url; manifestLocation is the backup-storage
      // fallback. Only a real URL persists — a bare filename is a local
      // egress path the web can never fetch.
      if (eventType === "egress_ended" && event.egressInfo) {
        const info = event.egressInfo;
        const recordingUrl =
          info.fileResults.find((f) => f.location)?.location ??
          info.segmentResults.find((s) => s.playlistLocation)?.playlistLocation ??
          info.streamResults.find((s) => s.url)?.url ??
          info.manifestLocation ??
          null;
        const looksFetchable =
          typeof recordingUrl === "string" && /^https?:\/\//.test(recordingUrl);
        if (info.roomName && looksFetchable) {
          await db.query(
            `UPDATE live_shopping_sessions
               SET recording_url = $2
             WHERE id = $1 AND (recording_url IS NULL OR recording_url <> $2)`,
            [info.roomName, recordingUrl],
          );
        }

        // Per-lot clip attribution (W29-F, W30-C): the egressId persisted on
        // live_lots.clip_egress_id at lot-open ties this result back to
        // exactly one lot. A confirmed file result's http(s) location — the
        // S3-uploaded clip's URL — is the only clip_url ever written. An
        // errored egress or a non-fetchable result marks the lot 'failed'
        // so receipts don't wait 'pending' forever. Best-effort: a pre-353
        // schema lacks the clip columns, and a missing-column failure must
        // not turn a verified webhook into a 401.
        if (info.egressId) {
          try {
            const clipUrl = info.error
              ? null
              : (info.fileResults
                    .find((f) => /^https?:\/\//.test(f.location))
                    ?.location ?? null);
            await db.query(
              `UPDATE live_lots
                 SET clip_egress_status = $2,
                     clip_url = $3,
                     updated_at = NOW()
               WHERE clip_egress_id = $1`,
              [info.egressId, clipUrl ? "ended" : "failed", clipUrl],
            );
          } catch (error) {
            logger.warn(
              { err: error, egressId: info.egressId, roomName: info.roomName },
              "[streaming] per-lot egress attribution failed",
            );
          }
        }

        if (info.error) {
          console.warn(
            `[streaming] egress ${info.egressId} ended with error for room ${info.roomName}: ${info.error}`,
          );
        }
      }

      return { ok: true, event: eventType };
    } catch {
      reply.code(401);
      return {
        ok: false,
        error: "Invalid LiveKit webhook signature",
        code: "WEBHOOK_SIGNATURE_INVALID",
      };
    }
  });
};
