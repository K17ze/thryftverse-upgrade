/**
 * Web live-shopping service — mirrors the mobile liveShoppingApi.
 * `/streaming/sessions` returns BackendStreamRoom rows; map them onto the
 * web LiveSession contract. `reminded` merges from localStorage when the
 * backend does not echo a per-viewer flag (same merge as mobile).
 */

import { ApiRequestError, fetchJson, parseApiError } from '../http';
import type { LiveSession } from '@/lib/data/fixtures-media';

interface BackendStreamRoom {
  roomId: string;
  title: string;
  hostUserId: string;
  status: 'created' | 'live' | 'ended' | 'failed';
  roomUrl: string;
  recordingUrl?: string | null;
  recordingEnabled?: boolean;
  viewerCount: number;
  createdAt: string;
  startedAt?: string;
  endedAt?: string;
  scheduledStartAt?: string | null;
  scheduled_start_at?: string | null;
  hostUsername?: string | null;
  hostAvatarUrl?: string | null;
  hostVerified?: boolean | null;
  /** Wave-38-B room enrichment — the published-review aggregate the
   *  seller profile serves (auto reviews excluded from the mean). NULL
   *  when the host has no visible reviews. */
  hostRating?: number | null;
  hostReviewCount?: number | null;
  /** seller_trust_evidence.tier on the active 'top_rated' claim —
   *  'top_performer' today. NULL when no active claim carries a tier. */
  hostTier?: string | null;
  currentLotTitle?: string | null;
  currentLotPriceMinor?: number | null;
  thumbnailUrl?: string | null;
  /** Natural pixel dims of the thumbnail — projected only when the stream
   *  pipeline measured the file; absent stays absent. */
  thumbnailWidth?: number | null;
  thumbnailHeight?: number | null;
  thumbnail_width?: number | null;
  thumbnail_height?: number | null;
  /** Migration 357 — aggregate like (heart) counter. Absent on
   *  unmigrated schemas; the surface renders it only when present. */
  likeCount?: number | null;
  reminded?: boolean | null;
}

interface BackendStreamSessionsResponse {
  ok: boolean;
  sessions: BackendStreamRoom[];
}

const REMIND_KEY = 'thryftverse.live.reminders.v1';

function readLocalReminders(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(REMIND_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw) as unknown;
    return new Set(Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

function writeLocalReminder(id: string, on: boolean) {
  if (typeof window === 'undefined') return;
  const set = readLocalReminders();
  if (on) set.add(id);
  else set.delete(id);
  try {
    window.localStorage.setItem(REMIND_KEY, JSON.stringify([...set]));
  } catch {
    // best-effort
  }
}

function mapRoom(room: BackendStreamRoom): LiveSession {
  const scheduledStartAt = room.scheduledStartAt ?? room.scheduled_start_at ?? undefined;
  const remindedFlag = room.reminded ?? (readLocalReminders().has(room.roomId) ? true : undefined);
  const startedMs = room.startedAt ? Date.parse(room.startedAt) : NaN;
  const endedMs = room.endedAt ? Date.parse(room.endedAt) : NaN;
  // Replay length is derivable truth — render it only when both stamps
  // resolved, never a placeholder number.
  const durationMinutes =
    Number.isFinite(startedMs) && Number.isFinite(endedMs) && endedMs > startedMs
      ? Math.max(1, Math.round((endedMs - startedMs) / 60_000))
      : undefined;
  return {
    id: room.roomId,
    sellerId: room.hostUserId,
    sellerName: room.hostUsername ?? '',
    sellerAvatar: room.hostAvatarUrl ?? '',
    sellerVerified: room.hostVerified ?? false,
    hostRating: room.hostRating ?? null,
    hostReviewCount:
      room.hostReviewCount != null ? Number(room.hostReviewCount) : null,
    hostTier: room.hostTier ?? null,
    title: room.title,
    // No category field on the room contract — the hub's segment filter
    // stays absent in live mode rather than inventing a taxonomy value.
    category: undefined,
    coverUri: room.thumbnailUrl ?? '',
    aspectRatio: 16 / 10,
    coverWidth: room.thumbnailWidth ?? room.thumbnail_width ?? null,
    coverHeight: room.thumbnailHeight ?? room.thumbnail_height ?? null,
    viewers: room.viewerCount,
    status:
      room.status === 'live' || (room.status as string) === 'ending'
        ? 'live'
        : room.status === 'ended' || room.status === 'failed'
          ? 'ended'
          : 'upcoming',
    startedAt: room.startedAt,
    scheduledAt: scheduledStartAt,
    endedAt: room.endedAt,
    durationMinutes,
    likeCount: room.likeCount != null ? Number(room.likeCount) : undefined,
    currentItemTitle: room.currentLotTitle ?? undefined,
    currentBid: room.currentLotPriceMinor != null ? room.currentLotPriceMinor / 100 : undefined,
    recordingUrl: room.recordingUrl ?? null,
    recordingEnabled: room.recordingEnabled ?? false,
    reminderSet: remindedFlag,
    isDemo: false,
  };
}

export async function fetchLiveSessions(signal?: AbortSignal): Promise<LiveSession[]> {
  const res = await fetchJson<BackendStreamSessionsResponse>(
    '/streaming/sessions',
    undefined,
    { signal },
  );
  return (res.sessions ?? []).map(mapRoom);
}

// ── Host lifecycle — mirrors mobile liveBroadcastApi.ts. Web creates,
//    schedules, starts and ends sessions; the host console at
//    /live/host/[id] publishes camera/mic over a 'host' LiveKit grant. ───

/** GET /streaming/sessions/:id — the session snapshot the host console
 *  resolves before rendering. Returns null when neither the persisted row
 *  nor the provider know the room (the route answers ok:false + null). */
export async function fetchStreamSession(
  sessionId: string,
  signal?: AbortSignal,
): Promise<LiveSession | null> {
  const res = await fetchJson<{ ok: boolean; session?: BackendStreamRoom | null }>(
    `/streaming/sessions/${encodeURIComponent(sessionId)}`,
    undefined,
    { signal },
  );
  return res.session ? mapRoom(res.session) : null;
}

/** POST /streaming/sessions/:id/start — host/admin only; the real go-live.
 *  Flips the session to 'live' (there is no webhook status transition —
 *  this call is the contract), re-creates a provider room that was reaped
 *  while idle, and fans out live_started notifications. */
export async function startStreamSession(sessionId: string): Promise<LiveSession> {
  const res = await fetchJson<{ ok: boolean; session?: BackendStreamRoom }>(
    `/streaming/sessions/${encodeURIComponent(sessionId)}/start`,
    { method: 'POST' },
  );
  if (!res.session) throw new Error('Stream session did not start');
  return mapRoom(res.session);
}

/** POST /streaming/sessions/:id/end — host/admin only. Deletes the provider
 *  room, persists 'ended', and broadcasts `live.session.ended` with the
 *  real totals (viewers, lots sold, sales) on the session topic. */
export async function endStreamSession(sessionId: string): Promise<LiveSession> {
  const res = await fetchJson<{ ok: boolean; session?: BackendStreamRoom }>(
    `/streaming/sessions/${encodeURIComponent(sessionId)}/end`,
    { method: 'POST' },
  );
  if (!res.session) throw new Error('Stream session did not end');
  return mapRoom(res.session);
}

/** POST /streaming/sessions — seller/admin only. When `scheduledStartAt`
 *  is a future ISO the row persists in 'created' status and surfaces under
 *  Coming up on every platform's hub; omitting it creates the provider room
 *  immediately. */
export async function createBroadcastSession(input: {
  title: string;
  recordingEnabled?: boolean;
  maxViewers?: number;
  scheduledStartAt?: string;
}): Promise<LiveSession> {
  const res = await fetchJson<{ ok: boolean; session?: BackendStreamRoom }>(
    '/streaming/sessions',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: input.title,
        recordingEnabled: input.recordingEnabled ?? false,
        maxViewers: input.maxViewers ?? 0,
        ...(input.scheduledStartAt ? { scheduledStartAt: input.scheduledStartAt } : {}),
      }),
    },
  );
  if (!res.session) throw new Error('Stream session was not created');
  return mapRoom(res.session);
}

/** POST /streaming/sessions/:sessionId/lots — schedule one pinned listing as
 *  a lot. Amounts arrive in GBP major units; the wire speaks minor units.
 *
 *  `buyNowPriceGbp` / `reservePriceGbp` are the migration-357 terms the
 *  setup collects (scheduleLotSchema) — omitted keys keep the payload
 *  byte-identical to the historical auction-only shape, so a lot scheduled
 *  without terms never carries a null price the engine would read as a
 *  declaration. */
export async function scheduleStreamLot(
  sessionId: string,
  input: {
    listingId: string;
    lotNumber: number;
    position: number;
    startPriceGbp: number;
    buyNowPriceGbp?: number;
    reservePriceGbp?: number;
  },
): Promise<void> {
  await fetchJson(`/streaming/sessions/${encodeURIComponent(sessionId)}/lots`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      listingId: input.listingId,
      lotNumber: input.lotNumber,
      position: input.position,
      startPriceMinor: Math.round(input.startPriceGbp * 100),
      currency: 'GBP',
      ...(input.buyNowPriceGbp != null
        ? { buyNowPriceMinor: Math.round(input.buyNowPriceGbp * 100) }
        : {}),
      ...(input.reservePriceGbp != null
        ? { reservePriceMinor: Math.round(input.reservePriceGbp * 100) }
        : {}),
    }),
  });
}

// ── Room join / leave — POST /streaming/sessions/:roomId/token mints the
//    LiveKit credentials; the viewer grant is subscribe-only. The backend
//    gates viewer tokens server-side: 401 unauthenticated, 409 while the
//    session is not live (STREAM_NOT_LIVE), 403 for muted viewers
//    (STREAM_VIEWER_MUTED) — callers map those to honest states, never a
//    simulated feed. ────────────────────────────────────────────────────

/** Mirrors the backend StreamTokenResult — wsUrl is the LiveKit websocket
 *  URL the token is scoped to. */
export interface StreamJoinToken {
  token: string;
  wsUrl: string;
  roomId: string;
  identity: string;
}

export async function fetchStreamToken(
  sessionId: string,
  role: 'host' | 'viewer' = 'viewer',
): Promise<StreamJoinToken> {
  const res = await fetchJson<{ ok: boolean; token?: StreamJoinToken }>(
    `/streaming/sessions/${encodeURIComponent(sessionId)}/token`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role }),
    },
  );
  if (!res.ok || !res.token?.token) {
    throw new Error('Stream token was not issued');
  }
  return res.token;
}

/** POST /streaming/sessions/:id/leave — drops the caller from the room's
 *  authoritative viewer set. Fire-and-forget on overlay close; the server
 *  no-ops when the caller was never counted. */
export async function leaveStreamSession(sessionId: string): Promise<void> {
  await fetchJson(`/streaming/sessions/${encodeURIComponent(sessionId)}/leave`, {
    method: 'POST',
  });
}

// ── Live chat — GET returns recent visible messages (block-filtered for
//    signed-in viewers), POST persists + fans out `live.chat.message` on
//    the session's realtime topic. Sends are server-moderated: 403 for
//    muted/blocked viewers, 422 for rejected content, 400 for scam
//    patterns — surface the server's reason verbatim. ───────────────────

export interface StreamChatMessage {
  id: string;
  sessionId: string;
  userId: string;
  userName: string;
  message: string;
  type: string;
  isSeller: boolean;
  moderationState: string;
  createdAt: string;
}

export async function setPinnedStreamChatMessage(sessionId: string, messageId: string | null): Promise<void> {
  await fetchJson(`/streaming/sessions/${encodeURIComponent(sessionId)}/chat/pinned`, messageId == null
    ? { method: 'DELETE' }
    : { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messageId }) });
}

interface BackendChatResponse {
  ok: boolean;
  messages?: StreamChatMessage[];
  message?: StreamChatMessage;
  pinnedMessage?: StreamChatMessage | null;
}

export async function fetchStreamChatSnapshot(sessionId: string, limit = 50, signal?: AbortSignal): Promise<{ messages: StreamChatMessage[]; pinnedMessage: StreamChatMessage | null }> {
  const res = await fetchJson<BackendChatResponse>(`/streaming/sessions/${encodeURIComponent(sessionId)}/chat?limit=${limit}`, undefined, { signal });
  return { messages: res.messages ?? [], pinnedMessage: res.pinnedMessage ?? null };
}

export async function fetchStreamChatMessages(
  sessionId: string,
  limit = 50,
  signal?: AbortSignal,
): Promise<StreamChatMessage[]> {
  return (await fetchStreamChatSnapshot(sessionId, limit, signal)).messages;
}

export async function sendStreamChatMessage(
  sessionId: string,
  message: string,
): Promise<StreamChatMessage> {
  const res = await fetchJson<BackendChatResponse>(
    `/streaming/sessions/${encodeURIComponent(sessionId)}/chat`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message }),
    },
  );
  if (!res.message) throw new Error('Message was not sent');
  return res.message;
}

// ── Stream likes (hearts) — POST /streaming/sessions/:id/like mirrors
//    mobile likeStream: one heart per call, the server rate-limits per
//    viewer (15-tap burst, 4/s sustained refill) and returns the new
//    aggregate. The `live.like` broadcast on the session topic is the
//    authoritative readback for every viewer — the response total is the
//    sender's own immediate confirmation. A rejected heart (rate limit,
//    auth, not-live) is silent: the count simply doesn't move. ─────────

interface BackendLikeResponse {
  ok: boolean;
  totalLikes?: number;
  error?: string;
  code?: string;
}

export async function likeStream(
  sessionId: string,
): Promise<{ success: boolean; totalLikes: number }> {
  try {
    const res = await fetchJson<BackendLikeResponse>(
      `/streaming/sessions/${encodeURIComponent(sessionId)}/like`,
      { method: 'POST' },
    );
    return { success: res.ok === true, totalLikes: res.totalLikes ?? 0 };
  } catch {
    // Never fabricate a bump — a failed send shows no count change.
    return { success: false, totalLikes: 0 };
  }
}

// ── Chat message report — POST /streaming/sessions/:sessionId/chat/
//    :messageId/report, bridged into the safety case graph (subject is the
//    message; severity>=3 reasons can auto-limit the author). Owns its own
//    reason enum — narrower than the consumer-report vocabulary. ─────────

export type StreamChatReportReason =
  | 'spam'
  | 'harassment'
  | 'scam_fraud'
  | 'inappropriate_content'
  | 'off_platform_payment'
  | 'impersonation'
  | 'other';

export async function reportStreamChatMessage(
  sessionId: string,
  messageId: string,
  input: {
    reason: StreamChatReportReason;
    details?: string;
    idempotencyKey?: string;
  },
): Promise<{ reportId: string; duplicated: boolean }> {
  const res = await fetchJson<{
    ok: boolean;
    reportId?: string;
    duplicated?: boolean;
  }>(
    `/streaming/sessions/${encodeURIComponent(sessionId)}/chat/${encodeURIComponent(messageId)}/report`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reason: input.reason,
        details: input.details?.trim() ? input.details.trim() : undefined,
        idempotencyKey: input.idempotencyKey,
      }),
    },
  );
  if (!res.ok || !res.reportId) throw new Error('Report was not submitted');
  return { reportId: res.reportId, duplicated: res.duplicated === true };
}

// ── Host viewer moderation — host/admin only (fail-closed 403). Mute is
//    reversible and blocks chat + fresh viewer tokens; kick ejects the
//    viewer from the in-memory room set now. Consumed by the host console
//    moderation panel at /live/host/[id]. ────────────────────────────────

export interface MutedStreamViewer {
  userId: string;
  mutedAt: string | null;
  mutedBy: string | null;
}

export async function fetchMutedStreamViewers(
  sessionId: string,
  signal?: AbortSignal,
): Promise<MutedStreamViewer[]> {
  const res = await fetchJson<{ ok: boolean; muted?: MutedStreamViewer[] }>(
    `/streaming/sessions/${encodeURIComponent(sessionId)}/moderation/viewers`,
    undefined,
    { signal },
  );
  return res.muted ?? [];
}

export async function setStreamViewerMuted(
  sessionId: string,
  userId: string,
  muted: boolean,
): Promise<void> {
  await fetchJson(
    `/streaming/sessions/${encodeURIComponent(sessionId)}/moderation/${
      muted ? 'mute' : 'unmute'
    }`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId }),
    },
  );
}

/** Kick ejects the viewer now — they may rejoin with a fresh token unless
 *  also muted. Returns the room's post-kick viewer count. */
export async function kickStreamViewer(
  sessionId: string,
  userId: string,
): Promise<number> {
  const res = await fetchJson<{ ok: boolean; viewerCount?: number }>(
    `/streaming/sessions/${encodeURIComponent(sessionId)}/moderation/kick`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId }),
    },
  );
  return res.viewerCount ?? 0;
}

export async function setLiveReminder(sessionId: string, on: boolean): Promise<void> {
  try {
    if (on) {
      await fetchJson(`/streaming/sessions/${encodeURIComponent(sessionId)}/remind`, {
        method: 'POST',
      });
    } else {
      await fetchJson(`/streaming/sessions/${encodeURIComponent(sessionId)}/remind`, {
        method: 'DELETE',
      });
    }
  } finally {
    // Local flag always lands — it merges back on the next fetch when the
    // backend doesn't echo `reminded`.
    writeLocalReminder(sessionId, on);
  }
}

// ── In-show lots — the real lot engine contract, mirrored from
//    frontend/src/services/liveShoppingApi.ts. Viewer side only: the lot
//    queue, the lot on the table, and bidding. No fixture path exists for
//    these — fixture sessions (isDemo) never reach this code.

export type LiveLotStatus =
  | 'scheduled'
  | 'open'
  | 'closing'
  | 'sold'
  | 'passed'
  | 'cancelled';

/** Migration 353 — the per-lot clip egress lifecycle, mirrored from the
 *  backend's live_lots.clip_egress_status: 'none' (no egress ran),
 *  'recording' (started at lot open, in flight), 'ended' | 'failed'
 *  (terminal — written ONLY by the verified egress_ended webhook). */
export type LotClipEgressStatus = 'none' | 'recording' | 'ended' | 'failed';

/** Schema guard for the clip egress status — a value the schema does not
 *  admit (or one the read never stated) becomes null, the same rule the
 *  reservation-status guard follows: an unadmitted string is not evidence. */
export function lotClipEgressStatus(value: unknown): LotClipEgressStatus | null {
  return value === 'none' || value === 'recording' || value === 'ended' || value === 'failed'
    ? value
    : null;
}

/** One row of the show's lot queue — GBP major units at the boundary,
 *  the backend speaks minor units. */
export interface LiveLot {
  id: string;
  sessionId: string;
  listingId: string;
  lotNumber: number;
  position: number;
  status: LiveLotStatus;
  /** Seller's opening price. */
  startPrice: number;
  /** Standing high bid — 0 until the first bid lands. */
  highBid: number;
  /** Entitlement-projected server-side: the queue read states the leader's
   *  id to the leader themself only (the isHighBidder self-check), the
   *  winner's id to the winner and the show's host. The shared lot
   *  lifecycle events carry no identity at all. */
  highBidderId: string | null;
  winnerId: string | null;
  /** The settlement order once one exists — the winner's checkout link
   *  (the order is reservation-bound, so checkout resumes it by id).
   *  Null until settle/buy-now creates it. */
  orderId: string | null;
  /** Bid count where the projection reports it — the queue aggregate has
   *  none, so queue rows carry null rather than a fake zero. */
  bidCount: number | null;
  /** Minimum step the server enforces on the next bid. */
  minIncrement: number;
  /** Reserve floor — never rendered as a number, only met/not-met. */
  reservePrice: number | null;
  /** Migration 357 — the host's fixed buy-now price. Null means
   *  auction-only: absence is a real signal, so no buy-now affordance
   *  renders off a missing field. */
  buyNowPrice: number | null;
  title: string;
  imageUrl: string;
  /** Server-set auto-close deadline. Null means the host closes it by
   *  hand — render no countdown rather than an invented one (the same
   *  honesty rule the mobile dock follows). */
  closesAt: string | null;
  /** Anti-snipe extensions applied so far. */
  extensionCount: number;
  /** Migration 359 — postage posture frozen at schedule time. 'seller'
   *  means the seller covers postage; anything else is buyer-pays and
   *  address-quoted at checkout. */
  postagePayer: string | null;
  /** £0 only when the seller covers postage (payer='seller' or the
   *  seller's free-shipping switch); null when buyer-pays — the figure is
   *  address-quoted at checkout, never estimated here. */
  postageGbp: number | null;
  /** eBay-grammar masked handle for the standing high bidder (`m***e`),
   *  projected server-side (mapCurrentLotRow.bidderHandleMasked). Null
   *  until a bid lands — the dock never renders a raw user id. */
  bidderHandle: string | null;
  /** Migration 353 — the lot's own clip egress state as the aggregate read
   *  states it. 'ended' with a clipUrl is the only playable clip;
   *  'recording' is an honest pending; 'failed' states a terminal failure;
   *  null/'none' mean no clip line. The URL exists only when the verified
   *  webhook persisted one — never assumed at stop time. The current-lot
   *  projection carries no clip facts, so dock rows state null. */
  clipEgressStatus: LotClipEgressStatus | null;
  clipUrl: string | null;
}

interface BackendLotSnapshot {
  title?: string | null;
  imageUrl?: string | null;
  priceGbp?: number | null;
  /** Migration 359 — frozen at schedule time; NULL on snapshots written
   *  before the columns existed. */
  postagePayer?: string | null;
  shippingMethod?: string | null;
  postageGbp?: number | null;
}

interface BackendLotAggregate {
  id: string;
  sessionId: string;
  listingId: string;
  lotNumber: number;
  position: number;
  status: LiveLotStatus;
  startPriceMinor: number;
  reservePriceMinor: number | null;
  /** Migration 357 — host-declared fixed buy-now price (minor units);
   *  null/absent = auction-only. */
  buyNowPriceMinor?: number | null;
  minIncrementMinor: number;
  highBidMinor: number;
  /** Entitlement-projected (routes/liveLotEngine.ts): raw leader/winner ids
   *  to the leader, the winner and the host; null for every other reader. */
  highBidderId: string | null;
  winnerId: string | null;
  orderId?: string | null;
  opensAt: string | null;
  closesAt: string | null;
  extensionCount: number;
  snapshot: BackendLotSnapshot | null;
  /** Migration 353 — the lot's clip egress facts as the read states them.
   *  Absent on a pre-353 backend (the columns do not exist); the terminal
   *  'ended'/'failed' states are written only by the verified webhook. */
  clipEgressStatus?: string | null;
  clipUrl?: string | null;
}

interface BackendLotListResponse {
  ok: boolean;
  lots?: BackendLotAggregate[];
}

function mapBackendLot(lot: BackendLotAggregate): LiveLot {
  return {
    id: lot.id,
    sessionId: lot.sessionId,
    listingId: lot.listingId,
    lotNumber: lot.lotNumber,
    position: lot.position,
    status: lot.status,
    startPrice: lot.startPriceMinor / 100,
    highBid: lot.highBidMinor / 100,
    highBidderId: lot.highBidderId,
    winnerId: lot.winnerId,
    orderId: lot.orderId ?? null,
    bidCount: null,
    minIncrement: lot.minIncrementMinor / 100,
    reservePrice: lot.reservePriceMinor != null ? lot.reservePriceMinor / 100 : null,
    buyNowPrice: lot.buyNowPriceMinor != null ? lot.buyNowPriceMinor / 100 : null,
    title: lot.snapshot?.title ?? '',
    imageUrl: lot.snapshot?.imageUrl ?? '',
    closesAt: lot.closesAt,
    extensionCount: lot.extensionCount ?? 0,
    postagePayer: lot.snapshot?.postagePayer ?? null,
    postageGbp: lot.snapshot?.postageGbp ?? null,
    // The queue aggregate projects no bidder handle — the dock's masked
    // line only renders off the current-lot wire.
    bidderHandle: null,
    // Migration 353 — only what the read stated, through the schema guard:
    // an unadmitted status is not evidence. A URL rides only with the read
    // that carried one; this map never pairs a status with a URL the server
    // did not state.
    clipEgressStatus: lotClipEgressStatus(lot.clipEgressStatus),
    clipUrl:
      typeof lot.clipUrl === 'string' && lot.clipUrl.length > 0 ? lot.clipUrl : null,
  };
}

/** The pinned-lot projection — leaner than the aggregate: no position,
 *  the listing carries the identity. */
/** The `mapCurrentLotRow` projection — also the `lot` payload on
 *  live.bid.placed / live.current_lot.update frames, so the SSE merge
 *  path reuses the same mapper (mapCurrentLotWire below). */
export interface BackendCurrentLot {
  sessionId: string;
  listingId: string;
  lotNumber: number;
  currentPrice: number;
  bidCount: number;
  /** Authoritative live_lots linkage (joined server-side). */
  lotId?: string | null;
  lotStatus?: string | null;
  winnerId?: string | null;
  /** Settlement order link — projected for the winner's checkout path
   *  (lot_order_id on the live_lots join). */
  orderId?: string | null;
  highBidderId?: string | null;
  /** Masked handle for the current high bidder (`m***e`) — stamped on
   *  the event payload's lot for the post-resolution leader too. */
  bidderHandleMasked?: string | null;
  title?: string | null;
  imageUrl?: string | null;
  closesAt?: string | null;
  extensionCount?: number;
  minIncrementMinor?: number | null;
  startPriceMinor?: number | null;
  /** Migration 357 — fixed buy-now price in minor units; null when the
   *  lot is auction-only (mapCurrentLotRow.buyNowPriceMinor). */
  buyNowPriceMinor?: number | null;
  /** Migration 359 — same projection rule as the lot-aggregate snapshot. */
  postagePayer?: string | null;
  shippingMethod?: string | null;
  postageGbp?: number | null;
}

interface BackendCurrentLotResponse {
  ok: boolean;
  lot?: BackendCurrentLot | null;
}

function currentLotStatus(status: string | null | undefined): LiveLotStatus {
  switch (status) {
    case 'open':
    case 'closing':
      return status;
    case 'sold':
      return 'sold';
    case 'passed':
      return 'passed';
    case 'cancelled':
      return 'cancelled';
    case 'scheduled':
      return 'scheduled';
    default:
      // A pinned lot with no engine row is on the table by definition.
      return 'open';
  }
}

/** Maps the `mapCurrentLotRow` wire shape onto the dock's LiveLot —
 *  shared by the REST current-lot read and the `live.bid.placed` /
 *  `live.current_lot.update` event merge (the `lot` payload is the same
 *  projection).
 *
 *  `prev` carry-over: the POST /bids response and `live.bid.placed` lot
 *  frames are the post-resolution projection WITHOUT the live_lots join
 *  (UPDATE … RETURNING * on live_shopping_current_lots only) — lotId,
 *  status, title, increments and postage arrive null even though the lot
 *  has them. A same-lot merge keeps the previous row's settled fields so
 *  identity (`id`), "Free postage" and the title never flicker between
 *  frames; a rotated table (different listingId) or a cold fetch still
 *  reads the wire verbatim — absence stays absence there. */
export function mapCurrentLotWire(
  lot: BackendCurrentLot,
  prev?: LiveLot | null,
): LiveLot {
  const sameLot =
    prev != null &&
    prev.sessionId === lot.sessionId &&
    prev.listingId === lot.listingId;
  return {
    id: lot.lotId ?? (sameLot ? prev.id : `${lot.sessionId}:${lot.lotNumber}`),
    sessionId: lot.sessionId,
    listingId: lot.listingId,
    lotNumber: lot.lotNumber,
    position: sameLot ? prev.position : lot.lotNumber,
    status:
      lot.lotStatus != null
        ? currentLotStatus(lot.lotStatus)
        : sameLot
          ? prev.status
          : 'open',
    startPrice:
      lot.startPriceMinor != null
        ? lot.startPriceMinor / 100
        : sameLot
          ? prev.startPrice
          : 0,
    highBid: lot.currentPrice,
    highBidderId: lot.highBidderId ?? null,
    winnerId: lot.winnerId ?? null,
    orderId: lot.orderId ?? (sameLot ? prev.orderId : null),
    bidCount: lot.bidCount ?? null,
    minIncrement:
      lot.minIncrementMinor != null
        ? lot.minIncrementMinor / 100
        : sameLot
          ? prev.minIncrement
          : 1,
    reservePrice: sameLot ? prev.reservePrice : null,
    // Join-sparse frames (post-bid, live.bid.placed) project null — the
    // same-lot merge keeps the scheduled price; a cold read's null stays
    // null because auction-only is a real state, never a guess.
    buyNowPrice:
      lot.buyNowPriceMinor != null
        ? lot.buyNowPriceMinor / 100
        : sameLot
          ? prev.buyNowPrice
          : null,
    title: lot.title ?? (sameLot ? prev.title : ''),
    imageUrl: lot.imageUrl ?? (sameLot ? prev.imageUrl : ''),
    closesAt: lot.closesAt ?? null,
    extensionCount: lot.extensionCount ?? 0,
    postagePayer: lot.postagePayer ?? (sameLot ? prev.postagePayer : null),
    postageGbp: lot.postageGbp ?? (sameLot ? prev.postageGbp : null),
    // Only carry the previous handle while the leader is unchanged — a
    // new high bidder with no wire handle must not inherit the old one.
    bidderHandle:
      lot.bidderHandleMasked ??
      (sameLot && prev.highBidderId === (lot.highBidderId ?? null)
        ? prev.bidderHandle
        : null),
    // The current-lot projection carries no clip facts (mapCurrentLotRow
    // has none) — the replay reads clips off the lot-aggregate list.
    clipEgressStatus: null,
    clipUrl: null,
  };
}

/** The show's full lot queue — scheduled → open → settled, in position
 *  order. Drives the "Next up" card and the run-of-show rail. */
export async function fetchSessionLots(
  sessionId: string,
  signal?: AbortSignal,
): Promise<LiveLot[]> {
  const res = await fetchJson<BackendLotListResponse>(
    `/streaming/sessions/${encodeURIComponent(sessionId)}/lots`,
    undefined,
    { signal },
  );
  return (res.lots ?? [])
    .map(mapBackendLot)
    .sort((a, b) => a.position - b.position);
}

/** The lot currently on the table — null when nothing is pinned. */
export async function fetchCurrentLot(
  sessionId: string,
  signal?: AbortSignal,
): Promise<LiveLot | null> {
  const res = await fetchJson<BackendCurrentLotResponse>(
    `/streaming/sessions/${encodeURIComponent(sessionId)}/current-lot`,
    undefined,
    { signal },
  );
  return res.lot ? mapCurrentLotWire(res.lot) : null;
}

interface BackendBidResponse {
  ok: boolean;
  bid?: {
    id: string;
    listingId: string;
    bidderId: string;
    bidderName: string;
    bidderHandleMasked?: string | null;
    amount: number;
    /** Migration 358 — the ceiling the durable row carries (null on a
     *  plain bid) and whether proxy defence is armed on it. */
    maxBid?: number | null;
    isProxy?: boolean;
    createdAt: string;
  };
  /** True only while this bid's armed ceiling still leads — an
   *  instantly-outbid ceiling reports false, not "active". */
  maxBidActive?: boolean;
  /** Post-resolution leadership — a plain bid can still land instantly
   *  outbid under the incumbent's armed ceiling. */
  isHighBidder?: boolean;
  lot?: BackendCurrentLot;
  error?: string;
  idempotent?: boolean;
}

export interface StreamBidResult {
  success: boolean;
  /** The lot after the bid — carries the post-extension closesAt when a
   *  snipe bid pushed the close out. Absent on idempotent replays. */
  lot: LiveLot | null;
  /** The unmapped `lot` frame — the post-bid projection is joined-row
   *  sparse (no live_lots columns), so callers merging into the
   *  current-lot cache pass this to `mapCurrentLotWire` with the
   *  previous lot for carry-over instead of writing a degraded row. */
  rawLot?: BackendCurrentLot | null;
  /** The server's rejection reason when the bid didn't land — surfaced
   *  verbatim, never flattened to "Bid failed". */
  error?: string;
  clientBidId: string;
  idempotent?: boolean;
  /** Armed proxy ceiling on the committed row — only meaningful with
   *  maxBidActive; a dead ceiling stays invisible. */
  maxBid?: number | null;
  maxBidActive?: boolean;
  isHighBidder?: boolean;
}

/** Place a bid on the pinned lot — POST /streaming/sessions/:id/bids,
 *  idempotent on clientBidId like the mobile placeStreamBid. `ceilingGbp`
 *  arms the proxy/max-bid engine (migration 358): it must be ≥ amount,
 *  and the response's maxBidActive/isHighBidder carry the post-resolution
 *  truth — an instantly-outbid ceiling is never reported as "active". */
export async function placeStreamBid(
  sessionId: string,
  amountGbp: number,
  clientBidId: string,
  ceilingGbp?: number,
): Promise<StreamBidResult> {
  try {
    const res = await fetchJson<BackendBidResponse>(
      `/streaming/sessions/${encodeURIComponent(sessionId)}/bids`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: amountGbp,
          clientBidId,
          ...(ceilingGbp != null ? { ceiling: ceilingGbp } : {}),
        }),
      },
    );
    const lot = res.lot ? mapCurrentLotWire(res.lot) : null;
    if (!res.ok) {
      return {
        success: false,
        lot,
        error: res.error ?? 'Bid was not accepted',
        clientBidId,
        idempotent: res.idempotent,
      };
    }
    return {
      success: true,
      lot,
      rawLot: res.lot ?? null,
      clientBidId,
      idempotent: res.idempotent,
      maxBid: res.bid?.maxBid ?? null,
      maxBidActive: res.maxBidActive === true,
      isHighBidder: res.isHighBidder,
    };
  } catch (error) {
    return {
      success: false,
      lot: null,
      error: parseApiError(error, 'Bid could not be placed').message,
      clientBidId,
    };
  }
}

// ── Lot bid ledger — GET /streaming/sessions/:sessionId/lots/:lotId/bids
//    (liveLotEngine 6b), the masked public ledger the dock's "N bids"
//    count expands into. Viewer-readable: the only identity on the wire is
//    the eBay-grammar masked handle (first letter + *** + last); the armed
//    ceiling (max_bid_gbp) is withheld — it is the bidder's private
//    commitment, and exposing it would leak the number to beat. `isAuto`
//    rows are server-generated proxy defence/advance steps: honest ledger
//    rows, labelled, never hidden (the visible price already moved through
//    them). ──────────────────────────────────────────────────────────────

export interface LiveLotBidRow {
  id: string;
  /** GBP major units. */
  amount: number;
  /** Masked handle — never a raw bidder id. */
  bidderHandleMasked: string;
  /** Server-generated proxy defence/advance row — renders the ledger's
   *  "Automatic" label so a defence row is never read as a repeat bid. */
  isAuto: boolean;
  /** The row carries an explicit/derived ceiling. */
  isProxy: boolean;
  createdAt: string;
}

/**
 * Fetch one lot's masked bid ledger. Throws on transport or server
 * failure — the sheet renders an honest error state, never an empty
 * ledger pretending the read succeeded.
 *
 * Fail-closed on an absent bids array: the endpoint always states one on
 * a 200, so its absence means the contract was not answered — the caller
 * shows its error state rather than an empty ledger.
 *
 * `lotId` is the live_lots aggregate id (the same identity the bid POST
 * and the broadcast key on).
 */
export async function fetchLotBidHistory(
  sessionId: string,
  lotId: string,
  signal?: AbortSignal,
): Promise<LiveLotBidRow[]> {
  const res = await fetchJson<{ ok: boolean; bids?: LiveLotBidRow[] }>(
    `/streaming/sessions/${encodeURIComponent(sessionId)}/lots/${encodeURIComponent(lotId)}/bids`,
    undefined,
    { signal },
  );
  if (!res.ok || !Array.isArray(res.bids)) {
    throw new ApiRequestError('Bid history could not be loaded.');
  }
  return res.bids;
}

// ── Host lot controls — the same lot-engine contracts the mobile seller
//    console drives (routes/liveLotEngine.ts). Open sends a duration so the
//    server deadline + anti-snipe sweep apply; close decides sold/passed
//    through the shared close path; cancel and settle are their own
//    explicit transitions. All are host/admin only (fail-closed 403). ────

/** Mirrors mobile DEFAULT_LOT_DURATION_SECONDS — the bidding window the
 *  server sets when the host opens a lot. */
export const DEFAULT_LOT_DURATION_SECONDS = 60;

interface BackendLotMutationResponse {
  ok: boolean;
  lot?: BackendLotAggregate;
  /** Action responses carry the snapshot as a sibling (mapLotRow has no
   *  inline snapshot — the list endpoint is the one that joins it). */
  snapshot?: BackendLotSnapshot | null;
  outcome?: 'sold' | 'passed';
  winnerId?: string | null;
}

function mapMutationLot(res: BackendLotMutationResponse): LiveLot {
  if (!res.lot) throw new Error('The lot action returned no lot');
  return mapBackendLot({
    ...res.lot,
    snapshot: res.snapshot ?? res.lot.snapshot ?? null,
  });
}

/** PUT /streaming/sessions/:id/current-lot — pins a lot onto the table so
 *  viewers see it as the thing being sold. Host/admin only. */
export async function setStreamCurrentLot(
  sessionId: string,
  input: { listingId: string; lotNumber: number },
): Promise<LiveLot> {
  const res = await fetchJson<{ ok: boolean; lot?: BackendCurrentLot }>(
    `/streaming/sessions/${encodeURIComponent(sessionId)}/current-lot`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ listingId: input.listingId, lotNumber: input.lotNumber }),
    },
  );
  if (!res.lot) throw new Error('The current lot was not set');
  return mapCurrentLotWire(res.lot);
}

/** POST .../lots/:lotId/open — opens bidding on a scheduled (or passed)
 *  lot. `durationSeconds` sets the server-side closes_at deadline so the
 *  auto-close sweep can finish the lot if the host walks away. */
export async function openStreamLot(
  sessionId: string,
  lotId: string,
  options?: { durationSeconds?: number },
): Promise<LiveLot> {
  const res = await fetchJson<BackendLotMutationResponse>(
    `/streaming/sessions/${encodeURIComponent(sessionId)}/lots/${encodeURIComponent(lotId)}/open`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(
        options?.durationSeconds != null ? { durationSeconds: options.durationSeconds } : {},
      ),
    },
  );
  return mapMutationLot(res);
}

/** POST .../lots/:lotId/close — resolves the open lot: 'sold' when a bid
 *  cleared reserve, 'passed' otherwise. Returns the outcome + winner. */
export async function closeStreamLot(
  sessionId: string,
  lotId: string,
): Promise<{ lot: LiveLot; outcome: 'sold' | 'passed' | null; winnerId: string | null }> {
  const res = await fetchJson<BackendLotMutationResponse>(
    `/streaming/sessions/${encodeURIComponent(sessionId)}/lots/${encodeURIComponent(lotId)}/close`,
    { method: 'POST' },
  );
  return {
    lot: mapMutationLot(res),
    outcome: res.outcome ?? null,
    winnerId: res.winnerId ?? null,
  };
}

/** POST .../lots/:lotId/cancel — pulls a lot out of the show entirely
 *  (anything except already-sold/cancelled). */
export async function cancelStreamLot(sessionId: string, lotId: string): Promise<LiveLot> {
  const res = await fetchJson<BackendLotMutationResponse>(
    `/streaming/sessions/${encodeURIComponent(sessionId)}/lots/${encodeURIComponent(lotId)}/cancel`,
    { method: 'POST' },
  );
  return mapMutationLot(res);
}

interface BackendSettleLotResponse {
  ok: boolean;
  idempotent?: boolean;
  lot?: BackendLotAggregate;
  order?: { id: string; status?: string };
  checkout?: { reservationId?: string };
}

/** POST .../lots/:lotId/settle — creates the winner's order on a sold lot.
 *  Host/admin or the winner; idempotent on an existing order. */
export async function settleStreamLot(
  sessionId: string,
  lotId: string,
): Promise<{ orderId: string | null; reservationId: string | null }> {
  const res = await fetchJson<BackendSettleLotResponse>(
    `/streaming/sessions/${encodeURIComponent(sessionId)}/lots/${encodeURIComponent(lotId)}/settle`,
    { method: 'POST' },
  );
  return {
    orderId: res.order?.id ?? null,
    reservationId: res.checkout?.reservationId ?? null,
  };
}

// ── Buy-now during stream — POST /streaming/sessions/:id/lots/:lotId/
//    buy-now (liveLotEngine.ts §8). Fixed-price purchase of an open lot:
//    the caller pays the host-declared buy_now_price_minor outright, the
//    lot flips to 'sold' with them as winner, and the reservation-bound
//    order is created through the same sold-lot checkout path settle
//    uses — 201 + { lot: mapLotRow, order, checkout:{reservationId,…} }.
//    Mirrors the mobile buyNowDuringStream contract. ─────────────────

interface BackendBuyNowLotResponse {
  ok: boolean;
  /** True when the caller's earlier buy-now already committed — the
   *  route resolves the existing order (winner + order anchored on the
   *  lot) instead of failing LOT_SOLD, so the re-check is a safe read. */
  idempotent?: boolean;
  lot?: BackendLotAggregate;
  order?: { id: string; status?: string };
  checkout?: {
    reservationId?: string;
    expiresAt?: string;
    quoteVersion?: number;
    quoteHash?: string;
  };
}

export interface StreamBuyNowResult {
  success: boolean;
  /** Truthful delta fields from the sold-lot aggregate — merge over the
   *  pinned lot; absent fields keep their previous values (the realtime
   *  lot.sold / lot.order_created frames converge the rest). */
  lot: Partial<LiveLot> | null;
  /** The created order — the checkout hand-off identity (same shape as
   *  winner settlement). */
  orderId: string | null;
  reservationId: string | null;
  idempotent?: boolean;
  /** The server's rejection reason on a definitive refusal — surfaced
   *  verbatim, never flattened to "Purchase failed". */
  error?: string;
}

/** Buy the pinned lot at its fixed price. `lotId` is the live_lots
 *  aggregate id (`currentLot.id` carries it whenever the join projected
 *  one — same identity rule native applies to settle).
 *
 *  Outcome grammar mirrors the other money writes: a 4xx verdict is
 *  definitive (LOT_SOLD, BUY_NOW_NOT_AVAILABLE, window closed, seller
 *  self-buy) and returns its reason; a transport failure or 5xx may
 *  still have committed server-side, so it rethrows for the caller's
 *  unknown-outcome path instead of reporting a false failure. */
export async function buyStreamLotNow(
  sessionId: string,
  lotId: string,
): Promise<StreamBuyNowResult> {
  try {
    const res = await fetchJson<BackendBuyNowLotResponse>(
      `/streaming/sessions/${encodeURIComponent(sessionId)}/lots/${encodeURIComponent(lotId)}/buy-now`,
      { method: 'POST' },
    );
    if (!res.ok) {
      return {
        success: false,
        lot: null,
        orderId: null,
        reservationId: null,
        error: 'Purchase could not be completed',
      };
    }
    const agg = res.lot;
    const lot: Partial<LiveLot> | null = agg
      ? {
          id: agg.id,
          listingId: agg.listingId,
          status: agg.status,
          winnerId: agg.winnerId ?? null,
          orderId: agg.orderId ?? null,
          highBidderId: agg.highBidderId ?? null,
          // The sold lot's committed price is the buy-now price the
          // server wrote into high_bid_minor.
          highBid: agg.highBidMinor / 100,
          ...(agg.snapshot?.title ? { title: agg.snapshot.title } : {}),
          ...(agg.snapshot?.imageUrl ? { imageUrl: agg.snapshot.imageUrl } : {}),
        }
      : null;
    return {
      success: true,
      lot,
      orderId: res.order?.id ?? agg?.orderId ?? null,
      reservationId: res.checkout?.reservationId ?? null,
      idempotent: res.idempotent === true,
    };
  } catch (error) {
    if (
      error instanceof ApiRequestError &&
      error.status !== undefined &&
      error.status < 500
    ) {
      // Deterministic server rejection — a real verdict, safe to surface.
      return {
        success: false,
        lot: null,
        orderId: null,
        reservationId: null,
        error: parseApiError(error, 'Purchase could not be completed').message,
      };
    }
    // The write's fate is indistinguishable — the purchase may have
    // committed before the response was lost. Rethrow so the caller can
    // render the unknown-outcome state; the route's idempotent replay
    // makes the re-check resolve the order rather than double-charge.
    throw error;
  }
}
