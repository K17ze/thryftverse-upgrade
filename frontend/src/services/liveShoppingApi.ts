/**
 * Live Shopping API — discovery & session layer
 *
 * This service provides the data contract and mock implementation for the
 * Thryftverse live-stream auction discovery surface (Whatnot/Tilt-style live
 * commerce). The full interface mirrors what a real RTMP/WebRTC backend would
 * expose; the functions currently return clearly-labelled mock data so the UI
 * can be built and validated before streaming infrastructure is wired.
 *
 * Per AGENTS.md §11 (Truthful UI): the mock data is flagged via
 * `LIVE_SHOPPING_DEMO_MODE` and every session carries `isDemo: true` so the UI
 * can show an honest "Demo mode" banner. We never fabricate that a stream is
 * genuinely live.
 */

import { formatFiatAmount } from '../utils/currency';
import type { ChatReportReason } from '../utils/reportLogic';
import { DEFAULT_CURRENCY_CODE } from '../constants/currencies';
import { fetchJson, fetchWithAuth, ApiRequestError, parseApiError } from '../lib/apiClient';
import { getRealtimeClient, type RealtimeEnvelope } from '../platform/realtime';
import { createStableId } from '../utils/createStableId';
// The hold facts (status + ISO deadline) are read the same way on every surface
// that renders one: these two guards are the ones the offers boundary already
// uses, and a hold parsed differently in two services is two holds.
import { checkoutReservationStatus, readHoldDeadline, type CheckoutReservationStatus } from './listingOffersApi';
// liveBroadcastApi lives in services/ — a pure API module —
// it owns the remind endpoints and their on-device persistence.
import { loadLocalReminderIds } from './liveBroadcastApi';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type LiveSessionStatus = 'live' | 'upcoming' | 'ended';

export interface LiveSession {
  id: string;
  sellerId: string;
  sellerName: string;
  sellerAvatar: string;
  sellerVerified: boolean;
  title: string;
  thumbnail: string;
  category: string;
  viewerCount: number;
  likeCount: number;
  status: LiveSessionStatus;
  startedAt?: string;
  scheduledAt?: string;
  endedAt?: string;
  currentItemId?: string;
  currentItemTitle?: string;
  currentItemImage?: string;
  currentBid?: number;
  bidCount?: number;
  /** Seconds remaining for the current item auction (live sessions only). */
  itemTimeRemainingSec?: number;
  watchers: number;
  isFollowing: boolean;
  /** Whether the viewer asked to be reminded when this scheduled show starts.
   *  Sourced from the backend `reminded` flag when present, else merged from
   *  on-device persistence. Undefined = backend did not report it. */
  reminderSet?: boolean;
  /**
   * VOD replay URL for ended sessions — populated from the backend
   * `recording_url` column once the LiveKit egress has persisted it. Null
   * while the recording is still processing, or when none was captured.
   */
  recordingUrl?: string | null;
  /** Whether the host enabled recording for this session (`recording_enabled`). */
  recordingEnabled?: boolean;
  /** Honest flag — true while this session comes from mock data, not a real stream. */
  isDemo: boolean;
}

export interface LiveSessionSummary {
  sessions: LiveSession[];
  featured: LiveSession | null;
  cursor: string | null;
}

export interface LiveChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderAvatar: string;
  text: string;
  isSeller?: boolean;
  isSystem?: boolean;
  timestamp: string;
}

export interface LiveJoinToken {
  sessionId: string;
  token: string;
  /** Mock-only — the UI uses this to show the demo banner. */
  isDemo: boolean;
}

// ---------------------------------------------------------------------------
// Demo flag — the UI reads this to decide whether to show a "Demo mode" banner.
// When a real backend is wired, set this to false (or remove the mock branch).
//
// Environment-aware (AGENTS.md §11 — Truthful UI):
//   - In production builds Metro strips `__DEV__` to `false` and the
//     `EXPO_PUBLIC_MOCK_MODE` env var is not set, so demo mode is OFF and the
//     mock data is unreachable.
//   - In dev (`__DEV__`) demo mode is ON so the UI can be built and validated.
//   - QA can force demo mode in a production-shaped build by setting
//     `EXPO_PUBLIC_MOCK_MODE=fixture-design` at build time.
// The `isDemo` flag on every mock session remains truthful: it is only `true`
// when the data actually comes from this mock branch.
// ---------------------------------------------------------------------------
export const LIVE_SHOPPING_DEMO_MODE =
  __DEV__ || process.env.EXPO_PUBLIC_MOCK_MODE === 'fixture-design';

/**
 * Default bidding window (seconds) applied when a host opens a lot without
 * an explicit duration. Mirrors LIVE_LOT_DURATION_SECONDS on the backend —
 * the server is authoritative; this only seeds the open request.
 */
export const DEFAULT_LOT_DURATION_SECONDS = 60;

// ---------------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------------

export const LIVE_CATEGORIES = [
  'All',
  'Fashion',
  'Sneakers',
  'Collectibles',
  'Vintage',
  'Art',
] as const;

export type LiveCategory = (typeof LIVE_CATEGORIES)[number];

// ---------------------------------------------------------------------------
// Mock data
// ---------------------------------------------------------------------------
// Thumbnails use Unsplash source URLs (the same pattern as marketApi mock
// assets). Seller avatars use UI-avatars.com so they render without a backend.

const NOW = Date.now();
const isoMinutesFromNow = (mins: number) => new Date(NOW + mins * 60_000).toISOString();
const isoMinutesAgo = (mins: number) => new Date(NOW - mins * 60_000).toISOString();

const MOCK_SESSIONS: LiveSession[] = [
  {
    id: 'live-1',
    sellerId: 'u3',
    sellerName: 'dankdunksuk',
    sellerAvatar: 'https://ui-avatars.com/api/?name=Dank+Dunks&background=1C5631&color=fff&size=128',
    sellerVerified: true,
    title: 'Friday Night Heat — Rare Sneaker Drop',
    thumbnail: 'https://images.unsplash.com/photo-1542291026-7eec264c27ff?w=800',
    category: 'Sneakers',
    viewerCount: 1284,
    likeCount: 3420,
    status: 'live',
    startedAt: isoMinutesAgo(18),
    currentItemId: 'l6',
    currentItemTitle: 'Nike Air Max 90 White',
    currentItemImage: 'https://images.unsplash.com/photo-1606107557195-0e29a4b5b4aa?w=800',
    currentBid: 92,
    bidCount: 14,
    itemTimeRemainingSec: 47,
    watchers: 318,
    isFollowing: false,
    isDemo: LIVE_SHOPPING_DEMO_MODE,
  },
  {
    id: 'live-2',
    sellerId: 'u1',
    sellerName: 'mariefullery',
    sellerAvatar: 'https://ui-avatars.com/api/?name=Marie+F&background=7B0E1E&color=fff&size=128',
    sellerVerified: true,
    title: 'Vintage Archive Sale — Curated Pieces',
    thumbnail: 'https://images.unsplash.com/photo-1551232864-3f32cf812878?w=800',
    category: 'Vintage',
    viewerCount: 642,
    likeCount: 1890,
    status: 'live',
    startedAt: isoMinutesAgo(6),
    currentItemId: 'l1',
    currentItemTitle: 'Yves Saint Laurent Sweater',
    currentItemImage: 'https://images.unsplash.com/photo-1551028719-00167b16eac5?w=800',
    currentBid: 210,
    bidCount: 8,
    itemTimeRemainingSec: 92,
    watchers: 156,
    isFollowing: true,
    isDemo: LIVE_SHOPPING_DEMO_MODE,
  },
  {
    id: 'live-3',
    sellerId: 'u2',
    sellerName: 'scott_art',
    sellerAvatar: 'https://ui-avatars.com/api/?name=Scott+Art&background=06489A&color=fff&size=128',
    sellerVerified: true,
    title: 'Streetwear Bidding Wars — Live',
    thumbnail: 'https://images.unsplash.com/photo-1521572163474-6864f9cf17ab?w=800',
    category: 'Fashion',
    viewerCount: 389,
    likeCount: 760,
    status: 'live',
    startedAt: isoMinutesAgo(32),
    currentItemId: 'l4',
    currentItemTitle: 'Stüssy Logo Tee',
    currentItemImage: 'https://images.unsplash.com/photo-1583743814966-8936f5b7be1a?w=800',
    currentBid: 68,
    bidCount: 21,
    itemTimeRemainingSec: 12,
    watchers: 94,
    isFollowing: false,
    isDemo: LIVE_SHOPPING_DEMO_MODE,
  },
  {
    id: 'upcoming-1',
    sellerId: 'u3',
    sellerName: 'dankdunksuk',
    sellerAvatar: 'https://ui-avatars.com/api/?name=Dank+Dunks&background=1C5631&color=fff&size=128',
    sellerVerified: true,
    title: 'Saturday Sneaker Grail Auction',
    thumbnail: 'https://images.unsplash.com/photo-1600269452121-4f241c7e958d?w=800',
    category: 'Sneakers',
    viewerCount: 0,
    likeCount: 540,
    status: 'upcoming',
    scheduledAt: isoMinutesFromNow(180),
    watchers: 412,
    isFollowing: false,
    isDemo: LIVE_SHOPPING_DEMO_MODE,
  },
  {
    id: 'upcoming-2',
    sellerId: 'u2',
    sellerName: 'scott_art',
    sellerAvatar: 'https://ui-avatars.com/api/?name=Scott+Art&background=06489A&color=fff&size=128',
    sellerVerified: true,
    title: 'Art & Collectibles Showcase',
    thumbnail: 'https://images.unsplash.com/photo-1513519245088-0e12902e5a38?w=800',
    category: 'Art',
    viewerCount: 0,
    likeCount: 230,
    status: 'upcoming',
    scheduledAt: isoMinutesFromNow(1440),
    watchers: 87,
    isFollowing: false,
    isDemo: LIVE_SHOPPING_DEMO_MODE,
  },
  {
    id: 'upcoming-3',
    sellerId: 'u1',
    sellerName: 'mariefullery',
    sellerAvatar: 'https://ui-avatars.com/api/?name=Marie+F&background=7B0E1E&color=fff&size=128',
    sellerVerified: true,
    title: 'Designer Handbag Live Auction',
    thumbnail: 'https://images.unsplash.com/photo-1584917865442-de89df76afd3?w=800',
    category: 'Fashion',
    viewerCount: 0,
    likeCount: 910,
    status: 'upcoming',
    scheduledAt: isoMinutesFromNow(60),
    watchers: 203,
    isFollowing: true,
    isDemo: LIVE_SHOPPING_DEMO_MODE,
  },
  {
    id: 'ended-1',
    sellerId: 'u3',
    sellerName: 'dankdunksuk',
    sellerAvatar: 'https://ui-avatars.com/api/?name=Dank+Dunks&background=1C5631&color=fff&size=128',
    sellerVerified: true,
    title: 'Wednesday Night Heat — Sold Out',
    thumbnail: 'https://images.unsplash.com/photo-1595950653106-6c9ebd614d3a?w=800',
    category: 'Sneakers',
    viewerCount: 0,
    likeCount: 2100,
    status: 'ended',
    startedAt: isoMinutesAgo(180),
    endedAt: isoMinutesAgo(120),
    // Fixture replay so fixture-design builds can exercise the VOD path —
    // a well-known public HLS test stream, flagged isDemo like the rest.
    recordingEnabled: true,
    recordingUrl: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
    watchers: 0,
    isFollowing: false,
    isDemo: LIVE_SHOPPING_DEMO_MODE,
  },
  {
    id: 'ended-2',
    sellerId: 'u1',
    sellerName: 'mariefullery',
    sellerAvatar: 'https://ui-avatars.com/api/?name=Marie+F&background=7B0E1E&color=fff&size=128',
    sellerVerified: true,
    title: 'Midweek Vintage Drop',
    thumbnail: 'https://images.unsplash.com/photo-1441986300917-64674bd600d8?w=800',
    category: 'Vintage',
    viewerCount: 0,
    likeCount: 830,
    status: 'ended',
    startedAt: isoMinutesAgo(400),
    endedAt: isoMinutesAgo(340),
    // Recording was enabled but the egress has not persisted a URL yet —
    // exercises the honest "processing" state instead of a dead player.
    recordingEnabled: true,
    recordingUrl: null,
    watchers: 0,
    isFollowing: false,
    isDemo: LIVE_SHOPPING_DEMO_MODE,
  },
];

const MOCK_CHAT_SEED: Omit<LiveChatMessage, 'id' | 'timestamp'>[] = [
  { senderId: 'viewer-1', senderName: 'sophie_k', senderAvatar: 'https://ui-avatars.com/api/?name=SK&background=4A7AC4&color=fff&size=64', text: 'These are fire 🔥' },
  { senderId: 'viewer-2', senderName: 'jordan_b', senderAvatar: 'https://ui-avatars.com/api/?name=JB&background=8A6A3F&color=fff&size=64', text: 'What size is the current item?' },
  { senderId: 'u3', senderName: 'dankdunksuk', senderAvatar: 'https://ui-avatars.com/api/?name=Dank+Dunks&background=1C5631&color=fff&size=64', text: 'Size 10 UK! Bidding open now', isSeller: true },
  { senderId: 'viewer-3', senderName: 'mike_thrfts', senderAvatar: 'https://ui-avatars.com/api/?name=MT&background=9A6B7A&color=fff&size=64', text: '£95' },
  { senderId: 'viewer-4', senderName: 'amelia_v', senderAvatar: 'https://ui-avatars.com/api/?name=AV&background=C9A46A&color=fff&size=64', text: 'Going for the win 💪' },
  { senderId: 'viewer-5', senderName: 'chris_p', senderAvatar: 'https://ui-avatars.com/api/?name=CP&background=5F1616&color=fff&size=64', text: 'Last chance!' },
];

const MOCK_CHAT_FOLLOWUPS: Omit<LiveChatMessage, 'id' | 'timestamp'>[] = [
  { senderId: 'viewer-6', senderName: 'nora_b', senderAvatar: 'https://ui-avatars.com/api/?name=NB&background=06489A&color=fff&size=64', text: 'Nice pickup!' },
  { senderId: 'viewer-7', senderName: 'leo_d', senderAvatar: 'https://ui-avatars.com/api/?name=LD&background=1C5631&color=fff&size=64', text: '£100' },
  { senderId: 'viewer-8', senderName: 'kai_w', senderAvatar: 'https://ui-avatars.com/api/?name=KW&background=7B0E1E&color=fff&size=64', text: 'These are clean' },
  { senderId: 'viewer-9', senderName: 'ruby_s', senderAvatar: 'https://ui-avatars.com/api/?name=RS&background=8A6A3F&color=fff&size=64', text: 'Following! 🙌' },
  { senderId: 'u3', senderName: 'dankdunksuk', senderAvatar: 'https://ui-avatars.com/api/?name=Dank+Dunks&background=1C5631&color=fff&size=64', text: 'Next item coming up — stay tuned', isSeller: true },
  { senderId: 'viewer-10', senderName: 'finn_m', senderAvatar: 'https://ui-avatars.com/api/?name=FM&background=4A7AC4&color=fff&size=64', text: '£110' },
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function filterByCategory(sessions: LiveSession[], category?: string): LiveSession[] {
  if (!category || category === 'All') return sessions;
  return sessions.filter((s) => s.category === category);
}

let chatMessageCounter = 0;
function makeChatMessage(
  base: Omit<LiveChatMessage, 'id' | 'timestamp'>,
  offsetSec: number,
): LiveChatMessage {
  chatMessageCounter += 1;
  return {
    ...base,
    id: `chat-${chatMessageCounter}`,
    timestamp: new Date(Date.now() - offsetSec * 1000).toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

interface BackendStreamRoom {
  roomId: string;
  title: string;
  hostUserId: string;
  status: 'created' | 'live' | 'ended' | 'failed';
  roomUrl: string;
  /** VOD replay URL (live_shopping_sessions.recording_url) — populated after
   *  the LiveKit egress persists it; null while processing or when the
   *  session was not recorded. */
  recordingUrl?: string | null;
  /** Whether the host enabled recording at session creation. */
  recordingEnabled?: boolean;
  viewerCount: number;
  createdAt: string;
  startedAt?: string;
  endedAt?: string;
  // Scheduled shows + discovery enrichment — all nullable; render gracefully
  // when absent. Both camelCase and snake_case scheduled-start keys are
  // accepted while the backend contract settles.
  scheduledStartAt?: string | null;
  scheduled_start_at?: string | null;
  hostUsername?: string | null;
  hostAvatarUrl?: string | null;
  hostVerified?: boolean | null;
  currentLotTitle?: string | null;
  currentLotPriceMinor?: number | null;
  currentLotCurrency?: string | null;
  thumbnailUrl?: string | null;
  /** Per-viewer reminder flag for scheduled sessions (auth'd responses). */
  reminded?: boolean | null;
  /** Aggregate like counter (live_shopping_sessions.like_count). Absent on
   *  provider-only rows that carry no DB row — honest absence, not a fake 0. */
  likeCount?: number | null;
  /** Category of the session's pinned/current lot (lot snapshot or listing).
   *  Null when the session has no lot context — the card honestly omits it. */
  category?: string | null;
}

interface BackendStreamSessionsResponse {
  ok: boolean;
  sessions: BackendStreamRoom[];
  /** Opaque keyset cursor for the next page — null when the list is
   *  exhausted. Present only on the paginated discovery endpoint. */
  nextCursor?: string | null;
}

interface BackendStreamTokenResponse {
  ok: boolean;
  token: {
    token: string;
    wsUrl: string;
    roomId: string;
    identity: string;
  };
  error?: string;
}

const mapBackendSessionToLiveSession = (room: BackendStreamRoom): LiveSession => {
  const scheduledStartAt = room.scheduledStartAt ?? room.scheduled_start_at ?? undefined;
  return {
    id: room.roomId,
    sellerId: room.hostUserId,
    sellerName: room.hostUsername ?? '',
    sellerAvatar: room.hostAvatarUrl ?? '',
    sellerVerified: room.hostVerified ?? false,
    title: room.title,
    thumbnail: room.thumbnailUrl ?? '',
    category: room.category ?? 'All',
    viewerCount: room.viewerCount,
    likeCount: room.likeCount ?? 0,
    // 'created' sessions (incl. scheduled shows) surface as upcoming;
    // 'ending' is still live; 'failed' is honestly ended.
    status:
      room.status === 'live' || (room.status as string) === 'ending'
        ? 'live'
        : room.status === 'ended' || room.status === 'failed'
          ? 'ended'
          : 'upcoming',
    startedAt: room.startedAt,
    scheduledAt: scheduledStartAt,
    endedAt: room.endedAt,
    currentItemTitle: room.currentLotTitle ?? undefined,
    currentBid: room.currentLotPriceMinor != null ? room.currentLotPriceMinor / 100 : undefined,
    recordingUrl: room.recordingUrl ?? null,
    recordingEnabled: room.recordingEnabled ?? false,
    watchers: room.viewerCount,
    isFollowing: false,
    reminderSet: room.reminded ?? undefined,
    isDemo: false,
  };
};

/**
 * Fetch live sessions from the real backend streaming API.
 * The list carries live rows, scheduled shows (coming up) and ended
 * replays in the server's keyset order. `cursor` and `category` are part
 * of the contract — pagination walks the merged ordering and the server
 * filters on session category across the full set, not just page one.
 */
async function fetchLiveSessionsFromBackend(
  opts: {
    cursor?: string | null;
    category?: string;
    limit?: number;
    status?: 'live' | 'upcoming' | 'ended';
  } = {},
): Promise<LiveSessionSummary> {
  // Errors propagate — swallowing them renders a fake "No live sessions"
  // empty state on a real outage instead of the error/retry state.
  const params = new URLSearchParams();
  if (opts.cursor) params.set('cursor', opts.cursor);
  if (opts.category && opts.category !== 'All') params.set('category', opts.category);
  if (opts.status) params.set('status', opts.status);
  if (opts.limit != null) params.set('limit', String(opts.limit));
  const query = params.toString();
  const response = await fetchJson<BackendStreamSessionsResponse>(
    `/streaming/sessions${query ? `?${query}` : ''}`,
  );
  const sessions = (response.sessions ?? []).map(mapBackendSessionToLiveSession);

  // When the backend does not echo a per-viewer `reminded` flag, merge the
  // on-device reminder state so the toggle survives reloads. A reported
  // flag always wins. Reminder-merge failure must not break the load.
  try {
    const localReminders = await loadLocalReminderIds();
    for (const session of sessions) {
      if (session.reminderSet == null) {
        session.reminderSet = localReminders.has(session.id);
      }
    }
  } catch {
    // Local reminder state is best-effort.
  }

  sessions.sort((a, b) => {
    const order = { live: 0, upcoming: 1, ended: 2 };
    if (order[a.status] !== order[b.status]) {
      return order[a.status] - order[b.status];
    }
    if (a.status === 'live') {
      return b.viewerCount - a.viewerCount;
    }
    if (a.status === 'upcoming') {
      return new Date(a.scheduledAt ?? 0).getTime() - new Date(b.scheduledAt ?? 0).getTime();
    }
    return new Date(b.endedAt ?? 0).getTime() - new Date(a.endedAt ?? 0).getTime();
  });

  const featured = sessions.find((s) => s.status === 'live') ?? null;
  return { sessions, featured, cursor: response.nextCursor ?? null };
}

/**
 * Join a live session by requesting a connection token from the backend.
 */
async function joinLiveSessionFromBackend(id: string): Promise<LiveJoinToken> {
  try {
    const response = await fetchJson<BackendStreamTokenResponse>(
      `/streaming/sessions/${encodeURIComponent(id)}/token`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'viewer' }),
      },
    );
    if (!response.ok || !response.token) {
      return { sessionId: id, token: '', isDemo: false };
    }
    return {
      sessionId: id,
      token: response.token.token,
      isDemo: false,
    };
  } catch {
    return { sessionId: id, token: '', isDemo: false };
  }
}

// ---------------------------------------------------------------------------
// Backend API — live chat, current lot, in-stream bids (P0 #6)
// ---------------------------------------------------------------------------
// These functions call the real backend streaming endpoints and are used
// when LIVE_SHOPPING_DEMO_MODE is false. The mock branches above remain
// for dev/fixture builds.

interface BackendChatMessage {
  id: string;
  sessionId: string;
  /** Privacy projection — the author's raw id is sent only to entitled
   *  readers (the author on their own rows, the host for moderation).
   *  Null means "not entitled to this identity"; it is never a raw-id
   *  passthrough. `userName` is the server's masked handle, never a raw id. */
  userId: string | null;
  userName: string;
  message: string;
  type: string;
  isSeller: boolean;
  /** Server verdict, straight from live_shopping_chat_messages.moderation_state
   *  (migration 322). 'quarantined' means the row is stored and reads back for
   *  its author only — it was never broadcast to the room. */
  moderationState?: string | null;
  createdAt: string;
}

interface BackendChatResponse {
  ok: boolean;
  messages: BackendChatMessage[];
  message?: BackendChatMessage;
  /** Server-pinned message resolved through the same visible-only predicate —
   *  null when nothing is pinned or the pinned row was quarantined. */
  pinnedMessage?: BackendChatMessage | null;
}

interface BackendCurrentLot {
  sessionId: string;
  listingId: string;
  lotNumber: number;
  currentPrice: number;
  bidCount: number;
  updatedAt: string;
  /** Authoritative live_lots linkage (joined server-side). */
  lotId?: string | null;
  lotStatus?: string | null;
  /** Entitlement-projected server-side (mapCurrentLotRow): the winner's id
   *  and order link are stated to the winner themself, null to every other
   *  reader — this read is the per-user answer to "did I win?". */
  winnerId?: string | null;
  orderId?: string | null;
  highBidderId?: string | null;
  /** Pinned-product identity. */
  title?: string | null;
  imageUrl?: string | null;
  /** The hold the lot's order owns, as the current-lot projection states it:
   *  status, ISO deadline, and the database's own judgement of whether it has
   *  lapsed. Absent/null means the lot has no reservation — a different fact
   *  from "the hold is live". */
  reservationStatus?: string | null;
  reservationExpiresAt?: string | null;
  reservationExpired?: boolean | null;
  /** Server-set auto-close deadline (null when the lot is host-closed only). */
  closesAt?: string | null;
  /** Anti-snipe extensions applied so far. */
  extensionCount?: number;
  /** Minimum bid increment and floor price in minor units. */
  minIncrementMinor?: number | null;
  startPriceMinor?: number | null;
  /** Fixed buy-now price in minor units — null/absent means auction-only. */
  buyNowPriceMinor?: number | null;
}

/** Backend lot status → viewer LotStatus. An unknown or absent status maps
 *  to 'upcoming' — never 'active', so an unrecognised lot can never render
 *  bid/buy-now affordances that would fabricate an open auction. Exported
 *  for the contract test (services/liveShoppingApi.test.ts). */
export function backendLotStatusToLive(status: string | null | undefined): LiveLot['status'] {
  switch (status) {
    case 'open':
    case 'closing':
      return 'active';
    case 'sold':
      return 'sold';
    case 'passed':
    case 'cancelled':
      return 'passed';
    case 'scheduled':
      return 'upcoming';
    default:
      return 'upcoming';
  }
}

/** Map the enriched current-lot projection → LiveLot. Shared by connect,
 *  realtime lot-change and bid responses so the pinned product, winner and
 *  settle identity stay consistent everywhere. */
function mapBackendCurrentLot(lot: BackendCurrentLot): LiveLot {
  return {
    id: lot.lotId ?? lot.listingId,
    lotId: lot.lotId ?? null,
    listingId: lot.listingId,
    title: lot.title ?? '',
    imageUri: lot.imageUrl ?? '',
    startingPrice: lot.currentPrice,
    currentPrice: lot.currentPrice,
    bidCount: lot.bidCount,
    status: backendLotStatusToLive(lot.lotStatus),
    winnerId: lot.winnerId ?? null,
    orderId: lot.orderId ?? null,
    highBidderId: lot.highBidderId ?? null,
    // The hold facts come through the same guards the offers boundary uses: an
    // unrecognised status is null (no hold line), a non-timestamp deadline is
    // null (no deadline), and a missing `expired` stays null so the surface knows
    // the server did not answer that question rather than answering "no".
    reservationStatus: checkoutReservationStatus(lot.reservationStatus),
    reservationExpiresAt: readHoldDeadline(lot.reservationExpiresAt),
    reservationExpired: typeof lot.reservationExpired === 'boolean' ? lot.reservationExpired : null,
    closesAt: lot.closesAt ?? null,
    extensionCount: lot.extensionCount ?? 0,
    minIncrementMinor: lot.minIncrementMinor ?? null,
    // Fixed purchase price (major units). Only present when the lot was
    // scheduled with buyNowPriceMinor — auction-only lots omit it and the
    // dock shows no buy-now affordance.
    buyNowPrice: lot.buyNowPriceMinor != null ? lot.buyNowPriceMinor / 100 : undefined,
  };
}

interface BackendCurrentLotResponse {
  ok: boolean;
  lot: BackendCurrentLot | null;
}

interface BackendBidResponse {
  ok: boolean;
  bid?: {
    id: string;
    sessionId: string;
    listingId: string;
    lotNumber: number;
    bidderId: string;
    bidderName: string;
    /** Masked handle (eBay grammar) — present on the bidder's own response
     *  and on the clientBidId replay; the only bidder identity the wire
     *  states to this caller beyond their own id. */
    bidderHandleMasked?: string | null;
    amount: number;
    /** Migration 358 — the stored row's armed ceiling in GBP major units;
     *  null on a plain bid. A leader's plain re-bid can still be
     *  proxy-armed via ceiling carry-over, so this echoes the RESOLVED row,
     *  not the request field. */
    maxBid?: number | null;
    /** Migration 358 — the stored row carries an explicit/derived ceiling. */
    isProxy?: boolean;
    createdAt: string;
  };
  lot?: BackendCurrentLot;
  error?: string;
  code?: string | null;
  success?: boolean;
  idempotent?: boolean;
  currentBid?: number;
  bidCount?: number;
  isHighBidder?: boolean;
  /** Migration 358 — the contract flag the dock's max-bid affordance reads:
   *  the caller's ceiling is armed AND they still lead. An instantly-outbid
   *  ceiling reports false (dead), never true; the replay answers the same
   *  rule against the durable row. */
  maxBidActive?: boolean;
}

interface BackendViewerCountResponse {
  ok: boolean;
  viewerCount: number;
}

const mapBackendChatMessage = (msg: BackendChatMessage): LiveStreamChatMessage => ({
  id: msg.id,
  streamId: msg.sessionId,
  userId: msg.userId,
  userName: msg.userName,
  message: msg.message,
  type: msg.type as LiveStreamChatMessage['type'],
  isSeller: msg.isSeller,
  moderationState: msg.moderationState === 'quarantined' ? 'quarantined' : undefined,
  timestamp: msg.createdAt,
});

export interface StreamChatSnapshot {
  messages: LiveStreamChatMessage[];
  /** Host-pinned message (live_shopping_sessions.metadata.pinnedMessage,
   *  resolved through the visible-only predicate). Null when nothing is
   *  pinned — the UI renders nothing rather than a placeholder. */
  pinnedMessage: LiveStreamChatMessage | null;
}

/** Fetch recent chat messages + the pinned message from the backend.
 *  Throws on failure — callers decide whether an empty list or the
 *  last-known messages are honest for their context (a resnapshot refetch
 *  must never wipe live chat on a transient error). */
async function fetchChatSnapshotFromBackend(
  sessionId: string,
  limit = 50,
): Promise<StreamChatSnapshot> {
  const response = await fetchJson<BackendChatResponse>(
    `/streaming/sessions/${encodeURIComponent(sessionId)}/chat?limit=${limit}`,
  );
  return {
    messages: (response.messages ?? []).map(mapBackendChatMessage),
    pinnedMessage: response.pinnedMessage ? mapBackendChatMessage(response.pinnedMessage) : null,
  };
}

/** Send a chat message via the backend. */
async function sendChatMessageToBackend(
  sessionId: string,
  message: string,
): Promise<{ success: boolean; message: LiveStreamChatMessage | null }> {
  try {
    const response = await fetchJson<BackendChatResponse>(
      `/streaming/sessions/${encodeURIComponent(sessionId)}/chat`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message }),
      },
    );
    if (!response.ok || !response.message) {
      return { success: false, message: null };
    }
    return { success: true, message: mapBackendChatMessage(response.message) };
  } catch {
    return { success: false, message: null };
  }
}

/**
 * Reasons the live-chat report endpoint accepts: the chat-meaningful safety
 * codes the reason sheet offers, plus the three chat-era aliases and the
 * generic bucket older clients still send. The aliases resolve to their
 * taxonomy code at safety intake; the codes are what the safety graph can act
 * on.
 */
export type LiveChatReportReason =
  | ChatReportReason
  | 'inappropriate'
  | 'scam_fraud'
  | 'inappropriate_content'
  | 'off_platform_payment';

/** Report a live chat message — bridged into the safety case graph. */
export async function reportLiveChatMessage(
  sessionId: string,
  messageId: string,
  reason: LiveChatReportReason,
  details?: string,
  idempotencyKey?: string,
): Promise<{ ok: boolean }> {
  try {
    const response = await fetchJson<{ ok: boolean }>(
      `/streaming/sessions/${encodeURIComponent(sessionId)}/chat/${encodeURIComponent(messageId)}/report`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason, details, idempotencyKey }),
      },
    );
    return { ok: response.ok === true };
  } catch {
    return { ok: false };
  }
}

/**
 * Host viewer moderation — mute / unmute / kick scoped to one stream
 * (host only; the server re-checks session ownership). Semantics:
 *   mute   — the viewer cannot chat and cannot obtain a new viewer token
 *   unmute — restores chat + rejoin
 *   kick   — ejects now; they can rejoin unless also muted
 */
export async function moderateLiveStreamViewer(
  sessionId: string,
  action: 'mute' | 'unmute' | 'kick',
  userId: string,
): Promise<{ ok: boolean }> {
  try {
    const response = await fetchJson<{ ok: boolean }>(
      `/streaming/sessions/${encodeURIComponent(sessionId)}/moderation/${action}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId }),
      },
    );
    return { ok: response.ok === true };
  } catch {
    return { ok: false };
  }
}

/** Pin (or clear) the session's pinned chat message — host only.
 *  Pass the message id to pin; null clears. State converges through the
 *  `live.chat.pinned` / `live.chat.unpinned` realtime events on the
 *  session topic, which this client's subscriptions already consume. */
export async function setLiveChatPinnedMessage(
  sessionId: string,
  messageId: string | null,
): Promise<{ ok: boolean }> {
  try {
    const response = await fetchJson<{ ok: boolean }>(
      `/streaming/sessions/${encodeURIComponent(sessionId)}/chat/pinned`,
      messageId == null
        ? { method: 'DELETE' }
        : {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ messageId }),
          },
    );
    return { ok: response.ok === true };
  } catch {
    return { ok: false };
  }
}

/** Fetch the muted-viewer set for a session (host only) — seeds the host
 *  console so already-muted viewers offer "Unmute". */
export async function fetchLiveStreamMutedViewers(
  sessionId: string,
): Promise<{ ok: boolean; muted: { userId: string; mutedAt: string | null }[] }> {
  try {
    const response = await fetchJson<{
      ok: boolean;
      muted?: { userId: string; mutedAt: string | null }[];
    }>(
      `/streaming/sessions/${encodeURIComponent(sessionId)}/moderation/viewers`,
    );
    return { ok: response.ok === true, muted: response.muted ?? [] };
  } catch {
    return { ok: false, muted: [] };
  }
}

/** Fetch the current lot for a session from the backend. */
async function fetchCurrentLotFromBackend(
  sessionId: string,
): Promise<BackendCurrentLot | null> {
  try {
    const response = await fetchJson<BackendCurrentLotResponse>(
      `/streaming/sessions/${encodeURIComponent(sessionId)}/current-lot`,
    );
    return response.lot ?? null;
  } catch {
    return null;
  }
}

/** Set the current lot (host action) via the backend. */
async function setCurrentLotOnBackend(
  sessionId: string,
  listingId: string,
  lotNumber: number,
): Promise<BackendCurrentLot | null> {
  try {
    const response = await fetchJson<BackendCurrentLotResponse>(
      `/streaming/sessions/${encodeURIComponent(sessionId)}/current-lot`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ listingId, lotNumber }),
      },
    );
    return response.lot ?? null;
  } catch {
    return null;
  }
}

/** Map the bid POST/replay row → LiveBid. The bidder's own response states
 *  their id, masked handle and the resolved ceiling contract — the same row
 *  shape the clientBidId replay answers, so both paths map identically. */
function mapBackendBid(bid: {
  id: string;
  listingId: string;
  bidderId: string;
  bidderName: string;
  bidderHandleMasked?: string | null;
  amount: number;
  maxBid?: number | null;
  isProxy?: boolean;
  createdAt: string;
}): LiveBid {
  return {
    id: bid.id,
    lotId: bid.listingId,
    bidderId: bid.bidderId,
    bidderName: bid.bidderName,
    bidderHandleMasked: bid.bidderHandleMasked ?? undefined,
    amount: bid.amount,
    maxBid: bid.maxBid ?? null,
    isProxy: bid.isProxy === true,
    timestamp: bid.createdAt,
  };
}

/**
 * Place a bid via the backend. `lotId` pins the attempt to the lot it was
 * created for — the server rejects the POST with LOT_MISMATCH when the
 * pinned lot has since rolled over, so a retry can never land on a
 * different item than the one the user bid on.
 *
 * `ceiling` (optional, GBP major units) is the armed proxy max — the most
 * the bidder authorises the engine to defend up to (migration 358; the
 * schema requires ceiling >= amount). Omitted entirely on a plain bid:
 * the field's absence, not a null, is what the server reads as "no
 * ceiling", and a same-key retry re-sends the attempt's persisted ceiling
 * so the replayed contract matches the one committed.
 */
async function placeBidOnBackend(
  sessionId: string,
  lotId: string,
  amount: number,
  clientBidId?: string,
  ceiling?: number,
): Promise<BidResult> {
  const bidId = clientBidId ?? createStableId();
  try {
    const response = await fetchJson<BackendBidResponse>(
      `/streaming/sessions/${encodeURIComponent(sessionId)}/bids`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount,
          lotId,
          clientBidId: bidId,
          ...(ceiling != null ? { ceiling } : {}),
        }),
      },
    );

    if (response.idempotent && response.success) {
      const lot: LiveLot | null = response.lot ? mapBackendCurrentLot(response.lot) : null;
      // The replay carries the committed row's contract — including its
      // armed ceiling and the maxBidActive flag — so a retried ceiling bid
      // reports the same state the original response would have.
      return {
        success: true,
        lot,
        bid: response.bid ? mapBackendBid(response.bid) : null,
        clientBidId: bidId,
        idempotent: true,
        maxBidActive: response.maxBidActive,
        isHighBidder: response.isHighBidder,
      };
    }

    if (!response.ok || !response.bid) {
      return {
        success: false,
        lot: null,
        bid: null,
        error: response.error ?? 'Bid failed',
        code: response.code ?? null,
        clientBidId: bidId,
      };
    }
    const bid: LiveBid = mapBackendBid(response.bid);
    const lot: LiveLot = mapBackendCurrentLot(response.lot!);
    return {
      success: true,
      lot,
      bid,
      clientBidId: bidId,
      maxBidActive: response.maxBidActive,
      isHighBidder: response.isHighBidder,
    };
  } catch (error) {
    if (error instanceof ApiRequestError && error.status !== undefined) {
      const parsed = parseApiError(error, 'Bid failed');
      return {
        success: false,
        lot: null,
        bid: null,
        error: parsed.message,
        code: parsed.code ?? null,
        clientBidId: bidId,
      };
    }
    throw error;
  }
}

/** Notify the backend that a viewer has left the session. */
async function leaveSessionOnBackend(sessionId: string): Promise<void> {
  try {
    await fetchJson<BackendViewerCountResponse>(
      `/streaming/sessions/${encodeURIComponent(sessionId)}/leave`,
      { method: 'POST' },
    );
  } catch {
    // Best-effort — viewer count will reconcile on session end.
  }
}

/** Connect to a live stream from the backend: fetch the session, request
 *  a viewer token, and load the current lot. Returns a LiveStream
 *  snapshot suitable for the viewer screen. */
async function connectToStreamFromBackend(streamId: string): Promise<LiveStream | null> {
  try {
    // Fetch the session metadata FIRST — the viewer-token endpoint 409s on
    // ended/scheduled sessions, which previously surfaced as a generic
    // connection error instead of the truthful ended/scheduled state.
    const sessionResponse = await fetchJson<{
      ok: boolean;
      session: BackendStreamRoom | null;
    }>(`/streaming/sessions/${encodeURIComponent(streamId)}`);
    const session = sessionResponse.session;
    if (!session) return null;

    // 'ending' is a real backend status not yet in the declared union.
    const rawStatus = session.status as string;
    const mappedStatus: LiveStream['status'] =
      rawStatus === 'live' || rawStatus === 'ending'
        ? 'live'
        : rawStatus === 'ended' || rawStatus === 'failed'
          ? 'ended'
          : 'scheduled';

    // Request a viewer token only for live sessions — ended/scheduled
    // sessions render their own states without one.
    let tokenData: { token: string; wsUrl?: string } | null = null;
    if (mappedStatus === 'live') {
      try {
        const tokenResponse = await fetchJson<BackendStreamTokenResponse>(
          `/streaming/sessions/${encodeURIComponent(streamId)}/token`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ role: 'viewer' }),
          },
        );
        tokenData = tokenResponse.ok ? tokenResponse.token : null;
      } catch {
        // A token failure still lets the viewer render the stream shell —
        // the stage degrades to "video unavailable" instead of erroring.
        tokenData = null;
      }
    }

    // Fetch the current lot (if set).
    const currentLot = await fetchCurrentLotFromBackend(streamId);
    const lots: LiveLot[] = currentLot ? [mapBackendCurrentLot(currentLot)] : [];

    const stream: LiveStream = {
      id: session.roomId,
      sellerId: session.hostUserId,
      sellerName: session.hostUsername ?? '',
      sellerAvatar: session.hostAvatarUrl ?? undefined,
      sellerVerified: session.hostVerified ?? undefined,
      title: session.title,
      status: mappedStatus,
      startedAt: session.startedAt,
      scheduledStartAt: session.scheduledStartAt ?? session.scheduled_start_at ?? undefined,
      endedAt: session.endedAt,
      viewerCount: session.viewerCount,
      likeCount: session.likeCount ?? 0,
      currentLotIndex: 0,
      lots,
      chatEnabled: mappedStatus === 'live',
      recordingUrl: session.recordingUrl ?? null,
      recordingEnabled: session.recordingEnabled ?? false,
      isDemo: false,
      token: tokenData?.token,
      wsUrl: tokenData?.wsUrl,
    };
    return stream;
  } catch {
    return null;
  }
}

// ── Realtime topic + event type constants ──

const LIVE_SESSION_TOPIC_PREFIX = 'live.session:';

/** Realtime topic for a live session — exported so consumers (e.g. the
 *  viewer session hook) can match resnapshot signals for this topic. */
export function liveSessionTopic(sessionId: string): string {
  return `${LIVE_SESSION_TOPIC_PREFIX}${sessionId}`;
}

const LIVE_CHAT_EVENT = 'live.chat.message';
const LIVE_CHAT_PINNED_EVENT = 'live.chat.pinned';
const LIVE_CHAT_UNPINNED_EVENT = 'live.chat.unpinned';
const LIVE_BID_EVENT = 'live.bid.placed';
const LIVE_LIKE_EVENT = 'live.like';
const LIVE_CURRENT_LOT_EVENT = 'live.current_lot.update';
const LIVE_VIEWER_COUNT_EVENT = 'live.viewer_count.update';
// Host moderation (R48): the server is authoritative — these events tell a
// connected viewer their chat is muted or that they must leave.
const LIVE_VIEWER_MUTED_EVENT = 'live.viewer.muted';
const LIVE_VIEWER_UNMUTED_EVENT = 'live.viewer.unmuted';
const LIVE_VIEWER_KICKED_EVENT = 'live.viewer.kicked';

/** Subscribe to a live session realtime topic. Returns an unsubscribe
 *  function. Returns a no-op if the realtime client is not available. */
function subscribeToLiveSessionTopic(
  sessionId: string,
  eventType: string,
  handler: (payload: Record<string, unknown>, envelope: RealtimeEnvelope) => void,
): () => void {
  const client = getRealtimeClient();
  if (!client) return () => {};

  const topic = liveSessionTopic(sessionId);
  client.subscribe([topic]);
  const unsubscribe = client.on(topic, (envelope) => {
    if (envelope.type !== eventType) return;
    handler(envelope.payload as Record<string, unknown>, envelope as RealtimeEnvelope);
  });

  return () => {
    unsubscribe();
    client.unsubscribe([topic]);
  };
}

/** Map backend realtime event types to the frontend StreamEventType union. */
function backendToStreamEventType(type: string): StreamEventType | null {
  switch (type) {
    case LIVE_CHAT_EVENT:
      return 'chat';
    case LIVE_CHAT_PINNED_EVENT:
      return 'chat_pinned';
    case LIVE_CHAT_UNPINNED_EVENT:
      return 'chat_unpinned';
    case LIVE_BID_EVENT:
      return 'bid';
    case LIVE_LIKE_EVENT:
      return 'like';
    case LIVE_CURRENT_LOT_EVENT:
      return 'lot_change';
    case LIVE_VIEWER_COUNT_EVENT:
      return 'viewer_count';
    // Authoritative lot-engine events — lifecycle transitions and the
    // anti-snipe extension. Viewers merge these into the current lot so the
    // countdown and sold/passed states track the server.
    case 'lot.scheduled':
    case 'lot.opened':
    case 'lot.closed':
    case 'lot.sold':
    case 'lot.passed':
    case 'lot.cancelled':
    case 'lot.extension':
    case 'lot.settlement_started':
    case 'lot.order_created':
      return 'lot_update';
    case 'live.session.ended':
      return 'stream_end';
    case 'live.session.started':
      return 'stream_start';
    case LIVE_VIEWER_MUTED_EVENT:
      return 'viewer_muted';
    case LIVE_VIEWER_UNMUTED_EVENT:
      return 'viewer_unmuted';
    case LIVE_VIEWER_KICKED_EVENT:
      return 'viewer_kicked';
    default:
      return null;
  }
}

/**
 * Fetch live + upcoming sessions for the discovery surface.
 * Supports cursor pagination (`opts.cursor` + `LiveSessionSummary.cursor`)
 * and server-side category/status filtering over the full session set.
 */
export async function fetchLiveSessions(
  opts: {
    cursor?: string | null;
    category?: string;
    limit?: number;
    status?: 'live' | 'upcoming' | 'ended';
  } = {},
): Promise<LiveSessionSummary> {
  if (!LIVE_SHOPPING_DEMO_MODE) {
    return fetchLiveSessionsFromBackend(opts);
  }
  await delay(420); // simulate network latency for honest loading states

  let sessions = [...MOCK_SESSIONS];
  if (opts.status) {
    sessions = sessions.filter((s) => s.status === opts.status);
  }
  sessions = filterByCategory(sessions, opts.category);

  // Sort: live first (by viewer count desc), then upcoming (by scheduled time),
  // then ended (most recent first).
  sessions.sort((a, b) => {
    const order = { live: 0, upcoming: 1, ended: 2 };
    if (order[a.status] !== order[b.status]) {
      return order[a.status] - order[b.status];
    }
    if (a.status === 'live' && b.status === 'live') {
      return b.viewerCount - a.viewerCount;
    }
    if (a.status === 'upcoming' && b.status === 'upcoming') {
      return new Date(a.scheduledAt!).getTime() - new Date(b.scheduledAt!).getTime();
    }
    return new Date(b.endedAt ?? 0).getTime() - new Date(a.endedAt ?? 0).getTime();
  });

  // Cursor pagination — mock returns the whole fixture in one page.
  const cursor: string | null = null;
  const featured = sessions.find((s) => s.status === 'live') ?? null;

  return { sessions, featured, cursor };
}

// ---------------------------------------------------------------------------
// Replays (VOD) — ended-session recordings (R101)
// ---------------------------------------------------------------------------
// Real backend contract (backend/api/src/routes/streaming.ts, read-only):
//   GET /streaming/sessions?limit=N&status=ended&cursor=…&category=…
//     → { ok, sessions: StreamRoom[], nextCursor }. The list merges
//       provider-live rooms, scheduled shows, and ended rows in a stable
//       keyset order (live → upcoming → ended). Ended rows carry
//       `recordingUrl` (recording_url), `recordingEnabled` and the
//       discovery enrichment. `status` restricts the merge to one bucket.
//   GET /streaming/sessions/:roomId
//     → { ok, session: StreamRoom | null } (200 even when absent).
// There is no dedicated /replays route — do not fabricate one.

export interface LiveSessionReplay {
  sessionId: string;
  title: string;
  hostUserId: string;
  hostUsername: string | null;
  hostAvatarUrl: string | null;
  hostVerified: boolean;
  status: 'scheduled' | 'live' | 'ended';
  startedAt: string | null;
  endedAt: string | null;
  /** Session card thumbnail from the discovery enrichment — null when the
   *  session had no current-lot image. Not a recording cover; the backend
   *  does not expose one. */
  thumbnailUrl: string | null;
  /** Playable VOD URL. Null while the egress is still processing, or when
   *  the session was not recorded — render an honest state, never a dead
   *  player. */
  recordingUrl: string | null;
  /** Whether the host enabled recording for this session. */
  recordingEnabled: boolean;
  /** Honest flag — true while this replay comes from mock data. */
  isDemo: boolean;
}

function mapBackendRoomToReplay(room: BackendStreamRoom): LiveSessionReplay {
  const rawStatus = room.status as string;
  return {
    sessionId: room.roomId,
    title: room.title,
    hostUserId: room.hostUserId,
    hostUsername: room.hostUsername ?? null,
    hostAvatarUrl: room.hostAvatarUrl ?? null,
    hostVerified: room.hostVerified ?? false,
    status:
      rawStatus === 'ended' || rawStatus === 'failed'
        ? 'ended'
        : rawStatus === 'live' || rawStatus === 'ending'
          ? 'live'
          : 'scheduled',
    startedAt: room.startedAt ?? null,
    endedAt: room.endedAt ?? null,
    thumbnailUrl: room.thumbnailUrl ?? null,
    recordingUrl: room.recordingUrl ?? null,
    recordingEnabled: room.recordingEnabled ?? false,
    isDemo: false,
  };
}

/**
 * Fetch ended sessions for the replay surface. Over the real
 * `GET /streaming/sessions` list — the backend already merges recent ended
 * rows in, so this filters + sorts them client-side. Errors propagate so
 * the surface can render its error/retry state instead of a fake empty.
 */
export async function fetchPastStreams(
  opts: { limit?: number } = {},
): Promise<LiveSession[]> {
  if (!LIVE_SHOPPING_DEMO_MODE) {
    const limit = Math.min(Math.max(opts.limit ?? 20, 1), 100);
    // `status=ended` is part of the discovery contract — a replay page is
    // all replays rather than whatever live/upcoming rows happen to be
    // ahead of them in the merged ordering.
    const response = await fetchJson<BackendStreamSessionsResponse>(
      `/streaming/sessions?limit=${limit}&status=ended`,
    );
    return (response.sessions ?? [])
      .map(mapBackendSessionToLiveSession)
      .filter((session) => session.status === 'ended')
      .sort(
        (a, b) =>
          new Date(b.endedAt ?? 0).getTime() - new Date(a.endedAt ?? 0).getTime(),
      );
  }
  await delay(240);
  return MOCK_SESSIONS
    .filter((session) => session.status === 'ended')
    .map((session) => ({ ...session }))
    .sort(
      (a, b) =>
        new Date(b.endedAt ?? 0).getTime() - new Date(a.endedAt ?? 0).getTime(),
    );
}

/**
 * Fetch the replay payload for a single ended session. Returns null when
 * the session does not exist; throws on transport/HTTP failure so the
 * screen can distinguish "not found" from "couldn't load" and offer retry.
 */
export async function fetchSessionReplay(
  sessionId: string,
): Promise<LiveSessionReplay | null> {
  if (!LIVE_SHOPPING_DEMO_MODE) {
    const response = await fetchJson<{ ok: boolean; session: BackendStreamRoom | null }>(
      `/streaming/sessions/${encodeURIComponent(sessionId)}`,
    );
    return response.session ? mapBackendRoomToReplay(response.session) : null;
  }
  await delay(280);
  const session = MOCK_SESSIONS.find((s) => s.id === sessionId);
  if (!session) return null;
  return {
    sessionId: session.id,
    title: session.title,
    hostUserId: session.sellerId,
    hostUsername: session.sellerName || null,
    hostAvatarUrl: session.sellerAvatar || null,
    hostVerified: session.sellerVerified,
    status: session.status === 'ended' ? 'ended' : session.status === 'live' ? 'live' : 'scheduled',
    startedAt: session.startedAt ?? null,
    endedAt: session.endedAt ?? null,
    thumbnailUrl: session.thumbnail || null,
    recordingUrl: session.recordingUrl ?? null,
    recordingEnabled: session.recordingEnabled ?? false,
    isDemo: session.isDemo,
  };
}

/**
 * Fetch a single live session with full detail (including chat seed).
 */
export async function fetchLiveSession(id: string): Promise<LiveSession | null> {
  if (!LIVE_SHOPPING_DEMO_MODE) {
    // Backend not yet available — return empty result (AGENTS.md §truthful-UI)
    return null;
  }
  await delay(360);
  const session = MOCK_SESSIONS.find((s) => s.id === id) ?? null;
  return session;
}

/**
 * Fetch the initial chat messages for a session.
 */
export async function fetchLiveChatMessages(sessionId: string): Promise<LiveChatMessage[]> {
  if (!LIVE_SHOPPING_DEMO_MODE) {
    // Backend not yet available — return empty result (AGENTS.md §truthful-UI)
    return [];
  }
  await delay(200);
  // Both params acknowledged — sessionId selects the room in a real backend.
  void sessionId;
  return MOCK_CHAT_SEED.map((base, i) => makeChatMessage(base, (MOCK_CHAT_SEED.length - i) * 8));
}

/**
 * Generate the next mock chat message (simulates a live viewer chatting).
 * Returns null when the cycle is exhausted — the UI can restart from seed.
 */
export function nextMockChatMessage(): LiveChatMessage | null {
  const pool = MOCK_CHAT_FOLLOWUPS;
  const idx = chatMessageCounter % pool.length;
  const base = pool[idx];
  return makeChatMessage(base, 0);
}

/**
 * Join a live session — returns a mock join token.
 * In production this would negotiate an RTMP/WebRTC viewer token.
 */
export async function joinLiveSession(id: string): Promise<LiveJoinToken> {
  if (!LIVE_SHOPPING_DEMO_MODE) {
    return joinLiveSessionFromBackend(id);
  }
  await delay(180);
  return {
    sessionId: id,
    token: `mock-join-${id}-${Date.now()}`,
    isDemo: LIVE_SHOPPING_DEMO_MODE,
  };
}

/**
 * Leave a live session — cleanup hook for analytics / viewer-count decrement.
 * Mock: resolves immediately.
 */
export async function leaveLiveSession(id: string): Promise<void> {
  if (!LIVE_SHOPPING_DEMO_MODE) {
    // Backend not yet available — return empty result (AGENTS.md §truthful-UI)
    return;
  }
  void id;
  await delay(80);
}

/**
 * Place a bid on the current item in a live session.
 * Mock: simulates network round-trip and returns the updated bid state.
 */
export async function placeLiveBid(
  sessionId: string,
  amount: number,
): Promise<{ success: boolean; currentBid: number; bidCount: number; isHighBidder: boolean }> {
  if (!LIVE_SHOPPING_DEMO_MODE) {
    // Backend not yet available — return empty result (AGENTS.md §truthful-UI)
    return { success: false, currentBid: 0, bidCount: 0, isHighBidder: false };
  }
  await delay(520);
  const session = MOCK_SESSIONS.find((s) => s.id === sessionId);
  if (!session) {
    return { success: false, currentBid: 0, bidCount: 0, isHighBidder: false };
  }
  const newBid = Math.max(session.currentBid ?? 0, amount);
  const newCount = (session.bidCount ?? 0) + 1;
  session.currentBid = newBid;
  session.bidCount = newCount;
  return { success: true, currentBid: newBid, bidCount: newCount, isHighBidder: true };
}

// ---------------------------------------------------------------------------
// REAL-TIME LIVE STREAM INFRASTRUCTURE (2026 upgrade)
// ---------------------------------------------------------------------------
// Three-plane architecture: video stream + real-time chat + synced product
// catalog. In production these are delivered over a WebSocket side-channel
// (metadata sync) with WebRTC for active bidders and LL-HLS for spectators.
//
// Per AGENTS.md §11 (Truthful UI): the mock implementation simulates real-time
// events with timers and is clearly labelled via `isDemo`. We never fabricate
// that a stream is genuinely live — every simulated stream carries the Demo
// badge in the UI.
// ---------------------------------------------------------------------------

// ── Stream types ──

export interface LiveStream {
  id: string;
  sellerId: string;
  sellerName: string;
  sellerAvatar?: string;
  sellerVerified?: boolean;
  title: string;
  status: 'scheduled' | 'live' | 'ended';
  startedAt?: string;
  scheduledStartAt?: string;
  endedAt?: string;
  viewerCount: number;
  likeCount: number;
  currentLotIndex: number;
  lots: LiveLot[];
  chatEnabled: boolean;
  /** VOD replay URL for ended sessions (live_shopping_sessions.recording_url).
   *  Null while the egress is still processing or when recording was off. */
  recordingUrl?: string | null;
  /** Whether recording was enabled for this session. */
  recordingEnabled?: boolean;
  /** Truthful flag — true while this stream comes from mock data. */
  isDemo: boolean;
  /** Viewer connection token issued by the backend (non-demo only). */
  token?: string;
  /** WebSocket URL for the realtime side-channel (non-demo only). */
  wsUrl?: string;
}

export interface LiveLot {
  id: string;
  listingId: string;
  /** Authoritative live_lots aggregate id — the identity the settle
   *  endpoint needs. Null on demo/mock lots. */
  lotId?: string | null;
  title: string;
  imageUri: string;
  startingPrice: number;
  currentPrice: number;
  currentHighBidder?: string;
  bidCount: number;
  status: 'upcoming' | 'active' | 'sold' | 'passed';
  /** Winner of a sold lot — entitlement-projected: the per-user current-lot
   *  read and the buyer's own buy-now/settle response state the winner's id
   *  to the winner themself, null to everyone else. The shared lot lifecycle
   *  events carry NO winner identity (a public topic cannot know its
   *  subscriber), so a lot that just sold learns this through the session
   *  hook's bounded entitled re-read, not through the event. */
  winnerId?: string | null;
  /** Order bound to the lot after settlement begins. The shared
   *  lot.order_created frame keeps this reference (the lot's commerce fact —
   *  the order read itself is party-gated); the entitled reads state it to
   *  the winner. */
  orderId?: string | null;
  /** Current high bidder's user id — entitlement-projected (own id only,
   *  from the per-user reads); absent on shared events. */
  highBidderId?: string | null;
  /** Minimum bid increment in minor units — bids below
   *  currentPrice + minIncrement are rejected server-side. */
  minIncrementMinor?: number | null;
  /** Seconds remaining for the active auction (null when not active). */
  timeRemaining?: number;
  buyNowPrice?: number;
  /** Server-set auto-close deadline for the active lot. Drives the dock
   *  countdown when present; null means the lot closes host-manually and no
   *  countdown is rendered. */
  closesAt?: string | null;
  /** The checkout hold this lot's order owns, stated by the server: the
   *  reservation status, its ISO deadline, and whether the authority that
   *  enforces it already considers it lapsed. Null on a lot whose order has no
   *  reservation (or that has no order yet) — the lot surface renders no hold
   *  line in that case rather than guessing one from the device clock. */
  reservationStatus?: CheckoutReservationStatus | null;
  reservationExpiresAt?: string | null;
  reservationExpired?: boolean | null;
  /** Anti-snipe extensions applied so far. */
  extensionCount?: number;
}

export type LotStatus = 'scheduled' | 'open' | 'closing' | 'sold' | 'passed' | 'cancelled';

export type LotSettlementStatus = 'none' | 'settling' | 'order_created' | 'payment_reserved' | 'payment_failed' | 'completed';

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

export interface LotSnapshot {
  lotId: string;
  listingId: string;
  sellerId: string;
  title: string;
  description: string | null;
  condition: string | null;
  category: string | null;
  brand: string | null;
  size: string | null;
  priceGbp: number;
  imageUrl: string | null;
  images: string[];
}

export interface LiveLotAggregate {
  /** The checkout hold this lot's order owns, carried from the lot-list read so
   *  the host's panel can state the buyer's window. Optional in the strongest
   *  sense: a lot whose read stated nothing stays silent here, and demo lots
   *  state nothing. `resolveLotCheckoutHold` renders no line without them. */
  reservationStatus?: CheckoutReservationStatus | null;
  reservationExpiresAt?: string | null;
  reservationExpired?: boolean | null;
  id: string;
  sessionId: string;
  listingId: string;
  lotNumber: number;
  position: number;
  status: LotStatus;
  currency: string;
  startPriceMinor: number;
  reservePriceMinor: number | null;
  minIncrementMinor: number;
  highBidMinor: number;
  highBidderId: string | null;
  winnerId: string | null;
  orderId: string | null;
  version: number;
  opensAt: string | null;
  closesAt: string | null;
  closedAt: string | null;
  extensionCount: number;
  snapshot: LotSnapshot | null;
  /** Migration 353 — the lot's own clip egress state. 'ended' with a
   *  clipUrl is the only playable clip; 'recording' is an honest pending;
   *  'failed' states a terminal failure; null/'none' mean no clip line.
   *  The URL exists only when the verified webhook persisted one — never
   *  assumed at stop time. */
  clipEgressStatus?: LotClipEgressStatus | null;
  clipUrl?: string | null;
  /** Realtime-only telemetry: cumulative accepted bids on this lot, from
   *  `live.bid.placed` (`newBidCount`). The REST aggregate has no bid
   *  count — this stays undefined until the first bid event lands. */
  bidCount?: number;
  /** Realtime-only close reason from `lot.closed`/`lot.passed`
   *  ('host' | 'auto_close' | 'reserve_not_met' | 'no_bids' | 'buy_now'). */
  closeReason?: string | null;
  /** Fixed buy-now price from the lot schedule (null = auction-only). */
  buyNowPriceMinor?: number | null;
}

export interface LiveBid {
  id: string;
  lotId: string;
  /** Privacy projection: the `live.bid.placed` broadcast carries NO raw
   *  bidder identity — only `bidderHandleMasked`. These fields are present
   *  solely on the bidder's own POST/replay REST response (their own id);
   *  they are absent on realtime events and must never be assumed. */
  bidderId?: string;
  bidderName?: string;
  /** Masked bidder handle from the server (eBay grammar) — the only bidder
   *  identity the realtime wire emits. */
  bidderHandleMasked?: string;
  amount: number;
  /** Migration 358 — the row's armed ceiling in GBP major units (null on a
   *  plain bid). Stated on the bidder's own POST/replay response and on the
   *  `live.bid.placed` broadcast (the incoming row only — server-generated
   *  defence/advance rows are ledger-only, never broadcast). */
  maxBid?: number | null;
  /** Migration 358 — the row carries an explicit/derived ceiling. */
  isProxy?: boolean;
  timestamp: string;
}

export interface BidResult {
  success: boolean;
  lot: LiveLot | null;
  bid: LiveBid | null;
  error?: string;
  /** Machine failure code from the server (e.g. LOT_MISMATCH, BID_TOO_LOW). */
  code?: string | null;
  clientBidId: string;
  idempotent?: boolean;
  /** Migration 358 — the contract flag the dock's max-bid affordance reads:
   *  the caller's ceiling is armed AND they still lead. Absent on a plain
   *  bid, false on an instantly-outbid ceiling (dead), true only while the
   *  ceiling defends. Never inferred on-device. */
  maxBidActive?: boolean;
  /** Post-resolution leadership — a ceiling bid can be instantly outbid by
   *  the incumbent's armed max; the response must not imply the caller
   *  leads. */
  isHighBidder?: boolean;
}

export type BidCheckStatus = 'accepted' | 'rejected' | 'unknown';

export interface BidCheckResult {
  status: BidCheckStatus;
  lot: LiveLot | null;
  error?: string;
  /** Machine failure code when the check resolved to 'rejected'. */
  code?: string | null;
}

/**
 * One row of a lot's masked bid ledger — GET
 * /streaming/sessions/:sessionId/lots/:lotId/bids (liveLotEngine 6b). The
 * only identity on the wire is the eBay-grammar masked handle; the armed
 * ceiling (max_bid_gbp) is withheld — it is the bidder's private
 * commitment, and exposing it would leak the number to beat. `isAuto` rows
 * are server-generated proxy defence/advance steps: honest ledger rows,
 * labelled, never hidden (the visible price already moved through them).
 */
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
 * Immutable identity of a bid attempt — the only key recovery may use.
 * Mirrors the durable record persisted by liveBidAttemptStore BEFORE the
 * POST is issued: the attempt is pinned to the lot it was created for,
 * never to whatever lot happens to be displayed when recovery runs.
 *
 * `maxBid` is the armed ceiling the attempt was created with (GBP major
 * units, null on a plain bid) — part of the attempt's identity, so the
 * same-key retry in checkBidStatus re-sends the ceiling the original POST
 * carried. The server's replay-mismatch check compares lot and amount
 * only; the committed row's ceiling is authoritative and its echo
 * (bid.maxBid / maxBidActive) corrects any divergence.
 */
export interface LiveBidAttemptRef {
  sessionId: string;
  lotId: string;
  amount: number;
  clientBidId: string;
  maxBid?: number | null;
}

export interface LiveStreamChatMessage {
  id: string;
  streamId: string;
  /** Server privacy projection: the author's raw id, present only for rows
   *  this viewer is entitled to see it on (their own message, or a host's
   *  moderation view). Null means the server withheld the identity — render
   *  the masked `userName` and take no id-based action on the row. */
  userId: string | null;
  /** Masked handle from the server (eBay grammar, e.g. "m***e") — the only
   *  author identity this surface renders. Never a raw user id. */
  userName: string;
  userAvatar?: string;
  message: string;
  timestamp: string;
  type: 'message' | 'system' | 'bid' | 'purchase';
  isSeller?: boolean;
  /** Server verdict only — never inferred on-device. A held message is real,
   *  it belongs to this author, and no other participant received it. */
  moderationState?: 'quarantined';
}

// ── Real-time event types ──

export type StreamEventType =
  | 'bid'
  | 'chat'
  /** Host pinned a chat message (live.chat.pinned) / cleared it
   *  (live.chat.unpinned). The pin is session metadata — the payload
   *  carries the resolved message row on pin, the messageId on unpin. */
  | 'chat_pinned'
  | 'chat_unpinned'
  | 'lot_change'
  | 'viewer_count'
  | 'like'
  | 'purchase'
  | 'stream_end'
  /** Go-live signal (live.session.started) — the mirror of stream_end. The
   *  session's first broadcast fact: a viewer parked on the scheduled screen
   *  transitions to the live stage on this event instead of waiting for a
   *  pull. Payload carries the session's facts only (no identity), exactly
   *  like the ended event. */
  | 'stream_start'
  | 'lot_sold'
  | 'lot_passed'
  /** Authoritative lot-engine lifecycle/update event (lot.opened, lot.closed,
   *  lot.sold, lot.passed, lot.cancelled, lot.extension). Payload carries the
   *  lot aggregate when the engine has one, or top-level lot fields for the
   *  anti-snipe extension event. */
  | 'lot_update'
  // Host viewer moderation (R48) — payload { sessionId, userId }. The kicked
  // viewer must eject; a muted viewer's composer is disabled (the server
  // also rejects their sends and new tokens, so this is enforcement UX, not
  // the security boundary).
  | 'viewer_muted'
  | 'viewer_unmuted'
  | 'viewer_kicked';

export interface StreamEvent<T = unknown> {
  type: StreamEventType;
  streamId: string;
  payload: T;
  timestamp: string;
}

export type BidEventPayload = {
  lotId: string;
  bid: LiveBid;
  newCurrentPrice: number;
  newBidCount: number;
  /** Authoritative lot deadline after this bid — carries the post-extension
   *  closes_at when a snipe bid extended the window. */
  closesAt?: string | null;
  extensionCount?: number;
  /** Post-resolution leadership, masked only — proxy defence/advance can
   *  move the lead beyond the submitted amount or straight past the
   *  bidder. The bidder's own armed-ceiling state clears when this names a
   *  different leader (a displaced ceiling is dead, never active). */
  leadingBidderHandleMasked?: string | null;
  /** The incumbent's armed ceiling auto-defended this bid. */
  defenceFired?: boolean;
};

export type ChatEventPayload = {
  message: LiveStreamChatMessage;
};

export type LotChangeEventPayload = {
  previousLotIndex: number;
  newLotIndex: number;
  lot: LiveLot;
};

export type ViewerCountEventPayload = {
  count: number;
};

/** Host viewer-moderation event payload — `userId` is the moderated viewer.
 *  The server delivers these ONLY to that viewer (privileged, unsequenced
 *  delivery — never to the room, never via replay), so a client only ever
 *  sees the event about itself; the `userId` check below is defense in
 *  depth, not the privacy boundary. */
export type ViewerModerationEventPayload = {
  sessionId: string;
  userId: string;
};

export type LikeEventPayload = {
  /** Session the like aggregate belongs to — forwarded from the backend
   *  envelope payload so subscribers can guard cross-topic events. */
  sessionId?: string;
  totalLikes: number;
};

export type PurchaseEventPayload = {
  lotId: string;
  buyerId: string;
  buyerName: string;
  price: number;
};

export type StreamEndEventPayload = {
  endedAt: string;
  /** Optional — absent when the viewer joined after the stream ended and
   *  the backend summary was never received. The ended screen hides
   *  metrics it does not have rather than showing zeros. */
  totalViewers?: number;
  totalSales?: number;
  lotsSold?: number;
};

/** Go-live event payload — the mirror of StreamEndEventPayload's grammar:
 *  the session's own facts and nothing else. The shared session topic
 *  cannot know its subscriber, so no identity ever rides this event; the
 *  transitioned viewer re-connects and fetches the full live snapshot
 *  (token, current lot, chat) from the reads. */
export type StreamStartEventPayload = {
  sessionId: string;
  /** The instant the session went live (server-stated); null on a schema
   *  that never recorded it — the transition does not depend on it. */
  startedAt: string | null;
};

export type LotSoldEventPayload = {
  lotId: string;
  finalPrice: number;
  winnerId: string;
  winnerName: string;
};

export type LotPassedEventPayload = {
  lotId: string;
};

// ── Subscription manager ──

type Listener<T = unknown> = (event: StreamEvent<T>) => void;

interface StreamConnection {
  streamId: string;
  listeners: Set<Listener>;
  timers: ReturnType<typeof setInterval>[];
  chatFollowupIndex: number;
  viewerCount: number;
  likeCount: number;
  stream: LiveStream;
  isActive: boolean;
}

// In-memory connection registry (mock). In production this would be a
// WebSocket connection pool keyed by streamId.
const connections = new Map<string, StreamConnection>();

// ── Mock stream data (lots) ──

const MOCK_LOTS: LiveLot[] = [
  {
    id: 'lot-1',
    listingId: 'l1',
    title: 'Yves Saint Laurent Sweater',
    imageUri: 'https://images.unsplash.com/photo-1551028719-00167b16eac5?w=800',
    startingPrice: 150,
    currentPrice: 210,
    currentHighBidder: 'mariefullery',
    bidCount: 8,
    status: 'active',
    timeRemaining: 92,
    buyNowPrice: 320,
  },
  {
    id: 'lot-2',
    listingId: 'l6',
    title: 'Nike Air Max 90 White',
    imageUri: 'https://images.unsplash.com/photo-1606107557195-0e29a4b5b4aa?w=800',
    startingPrice: 60,
    currentPrice: 92,
    currentHighBidder: 'sophie_k',
    bidCount: 14,
    status: 'upcoming',
    buyNowPrice: 140,
  },
  {
    id: 'lot-3',
    listingId: 'l4',
    title: 'Stüssy Logo Tee',
    imageUri: 'https://images.unsplash.com/photo-1583743814966-8936f5b7be1a?w=800',
    startingPrice: 30,
    currentPrice: 68,
    currentHighBidder: 'jordan_b',
    bidCount: 21,
    status: 'upcoming',
    buyNowPrice: 95,
  },
  {
    id: 'lot-4',
    listingId: 'l2',
    title: 'Vintage Levi\'s Denim Jacket',
    imageUri: 'https://images.unsplash.com/photo-1551028719-00167b16eac5?w=800',
    startingPrice: 80,
    currentPrice: 80,
    bidCount: 0,
    status: 'upcoming',
    buyNowPrice: 180,
  },
  {
    id: 'lot-5',
    listingId: 'l3',
    title: 'Supreme Box Logo Hoodie',
    imageUri: 'https://images.unsplash.com/photo-1521572163474-6864f9cf17ab?w=800',
    startingPrice: 120,
    currentPrice: 120,
    bidCount: 0,
    status: 'upcoming',
    buyNowPrice: 250,
  },
];

const MOCK_STREAMS: Record<string, LiveStream> = {
  'live-1': {
    id: 'live-1',
    sellerId: 'u3',
    sellerName: 'dankdunksuk',
    sellerAvatar: 'https://ui-avatars.com/api/?name=Dank+Dunks&background=1C5631&color=fff&size=128',
    sellerVerified: true,
    title: 'Friday Night Heat — Rare Sneaker Drop',
    status: 'live',
    startedAt: isoMinutesAgo(18),
    viewerCount: 1284,
    likeCount: 3420,
    currentLotIndex: 1,
    lots: MOCK_LOTS,
    chatEnabled: true,
    isDemo: LIVE_SHOPPING_DEMO_MODE,
  },
  'live-2': {
    id: 'live-2',
    sellerId: 'u1',
    sellerName: 'mariefullery',
    sellerAvatar: 'https://ui-avatars.com/api/?name=Marie+F&background=7B0E1E&color=fff&size=128',
    sellerVerified: true,
    title: 'Vintage Archive Sale — Curated Pieces',
    status: 'live',
    startedAt: isoMinutesAgo(6),
    viewerCount: 642,
    likeCount: 1890,
    currentLotIndex: 0,
    lots: MOCK_LOTS,
    chatEnabled: true,
    isDemo: LIVE_SHOPPING_DEMO_MODE,
  },
  'live-3': {
    id: 'live-3',
    sellerId: 'u2',
    sellerName: 'scott_art',
    sellerAvatar: 'https://ui-avatars.com/api/?name=Scott+Art&background=06489A&color=fff&size=128',
    sellerVerified: true,
    title: 'Streetwear Bidding Wars — Live',
    status: 'live',
    startedAt: isoMinutesAgo(32),
    viewerCount: 389,
    likeCount: 760,
    currentLotIndex: 2,
    lots: MOCK_LOTS,
    chatEnabled: true,
    isDemo: LIVE_SHOPPING_DEMO_MODE,
  },
};

// ── Mock chat followup pool (for simulated real-time chat) ──
const STREAM_CHAT_FOLLOWUPS: Omit<LiveStreamChatMessage, 'id' | 'timestamp'>[] = [
  { streamId: 'live-1', userId: 'viewer-6', userName: 'nora_b', userAvatar: 'https://ui-avatars.com/api/?name=NB&background=06489A&color=fff&size=64', message: 'Nice pickup!', type: 'message' },
  { streamId: 'live-1', userId: 'viewer-7', userName: 'leo_d', userAvatar: 'https://ui-avatars.com/api/?name=LD&background=1C5631&color=fff&size=64', message: '£100', type: 'message' },
  { streamId: 'live-1', userId: 'viewer-8', userName: 'kai_w', userAvatar: 'https://ui-avatars.com/api/?name=KW&background=7B0E1E&color=fff&size=64', message: 'These are clean', type: 'message' },
  { streamId: 'live-1', userId: 'viewer-9', userName: 'ruby_s', userAvatar: 'https://ui-avatars.com/api/?name=RS&background=8A6A3F&color=fff&size=64', message: 'Following! 🙌', type: 'message' },
  { streamId: 'live-1', userId: 'viewer-10', userName: 'finn_m', userAvatar: 'https://ui-avatars.com/api/?name=FM&background=4A7AC4&color=fff&size=64', message: '£110', type: 'message' },
  { streamId: 'live-1', userId: 'viewer-11', userName: 'ava_t', userAvatar: 'https://ui-avatars.com/api/?name=AT&background=9A6B7A&color=fff&size=64', message: 'Got my eye on the next lot', type: 'message' },
];

let streamChatCounter = 0;
function makeStreamChatMessage(
  base: Omit<LiveStreamChatMessage, 'id' | 'timestamp'>,
): LiveStreamChatMessage {
  streamChatCounter += 1;
  return {
    ...base,
    id: `stream-chat-${streamChatCounter}`,
    timestamp: new Date().toISOString(),
  };
}

let bidCounter = 0;
function makeBid(
  lotId: string,
  bidderId: string,
  bidderName: string,
  amount: number,
): LiveBid {
  bidCounter += 1;
  return {
    id: `bid-${bidCounter}`,
    lotId,
    bidderId,
    bidderName,
    amount,
    timestamp: new Date().toISOString(),
  };
}

// ── Seed chat messages for a stream ──
const STREAM_CHAT_SEED: Omit<LiveStreamChatMessage, 'id' | 'timestamp'>[] = [
  { streamId: 'live-1', userId: 'viewer-1', userName: 'sophie_k', userAvatar: 'https://ui-avatars.com/api/?name=SK&background=4A7AC4&color=fff&size=64', message: 'These are fire 🔥', type: 'message' },
  { streamId: 'live-1', userId: 'viewer-2', userName: 'jordan_b', userAvatar: 'https://ui-avatars.com/api/?name=JB&background=8A6A3F&color=fff&size=64', message: 'What size is the current item?', type: 'message' },
  { streamId: 'live-1', userId: 'u3', userName: 'dankdunksuk', userAvatar: 'https://ui-avatars.com/api/?name=Dank+Dunks&background=1C5631&color=fff&size=64', message: 'Size 10 UK! Bidding open now', type: 'message', isSeller: true },
  { streamId: 'live-1', userId: 'viewer-3', userName: 'mike_thrfts', userAvatar: 'https://ui-avatars.com/api/?name=MT&background=9A6B7A&color=fff&size=64', message: '£95', type: 'bid' },
  { streamId: 'live-1', userId: 'viewer-4', userName: 'amelia_v', userAvatar: 'https://ui-avatars.com/api/?name=AV&background=C9A46A&color=fff&size=64', message: 'Going for the win 💪', type: 'message' },
  { streamId: 'live-1', userId: 'viewer-5', userName: 'chris_p', userAvatar: 'https://ui-avatars.com/api/?name=CP&background=5F1616&color=fff&size=64', message: 'Last chance!', type: 'message' },
];

/**
 * Fetch the chat snapshot for a stream — recent messages plus the
 * host-pinned message reference the session metadata carries.
 */
export async function fetchStreamChatSnapshot(streamId: string): Promise<StreamChatSnapshot> {
  if (!LIVE_SHOPPING_DEMO_MODE) {
    return fetchChatSnapshotFromBackend(streamId);
  }
  await delay(200);
  return {
    messages: STREAM_CHAT_SEED.map((base) => makeStreamChatMessage(base)),
    // Demo mode has no pin contract — honest absence.
    pinnedMessage: null,
  };
}

/**
 * Fetch the initial seed chat messages for a stream (pre-realtime history).
 */
export async function fetchStreamChatHistory(streamId: string): Promise<LiveStreamChatMessage[]> {
  return (await fetchStreamChatSnapshot(streamId)).messages;
}

/**
 * Fetch a full LiveStream object by ID (with lots and real-time state).
 */
export async function fetchLiveStream(streamId: string): Promise<LiveStream | null> {
  if (!LIVE_SHOPPING_DEMO_MODE) {
    // Backend not yet available — return empty result (AGENTS.md §truthful-UI)
    return null;
  }
  await delay(300);
  const stream = MOCK_STREAMS[streamId];
  if (!stream) return null;
  // Return a deep copy so callers can't mutate the mock source
  return {
    ...stream,
    lots: stream.lots.map((lot) => ({ ...lot })),
  };
}

// ── Real-time connection management ──

/**
 * Connect to a live stream's real-time channel.
 * In production this opens a WebSocket to the streaming server.
 * In demo mode, this sets up timer-based event simulation.
 *
 * Returns the LiveStream snapshot at connection time.
 */
export async function connectToStream(streamId: string): Promise<LiveStream | null> {
  if (!LIVE_SHOPPING_DEMO_MODE) {
    return connectToStreamFromBackend(streamId);
  }
  await delay(150);
  const stream = MOCK_STREAMS[streamId];
  if (!stream) return null;

  // Don't double-connect
  if (connections.has(streamId)) {
    return { ...stream, lots: stream.lots.map((l) => ({ ...l })) };
  }

  const connection: StreamConnection = {
    streamId,
    listeners: new Set(),
    timers: [],
    chatFollowupIndex: 0,
    viewerCount: stream.viewerCount,
    likeCount: stream.likeCount,
    stream: { ...stream, lots: stream.lots.map((l) => ({ ...l })) },
    isActive: true,
  };

  // ── Simulate real-time events (demo mode only) ──
  if (LIVE_SHOPPING_DEMO_MODE) {
    // Chat messages every 4-8 seconds
    const chatTimer = setInterval(() => {
      if (!connection.isActive) return;
      const pool = STREAM_CHAT_FOLLOWUPS;
      const base = pool[connection.chatFollowupIndex % pool.length];
      connection.chatFollowupIndex += 1;
      const msg = makeStreamChatMessage({ ...base, streamId });
      emitEvent(connection, 'chat', { message: msg });
    }, 6000);
    connection.timers.push(chatTimer);

    // Emit the initial viewer count once — no fabricated drift (AGENTS.md §11).
    // The demo mode banner already tells users this is simulated; the count
    // stays static at the session's initial value rather than fabricating
    // engagement with random changes.
    emitEvent(connection, 'viewer_count', { count: connection.viewerCount });

    // Lot timer countdown every 1 second (for the active lot)
    const lotTimer = setInterval(() => {
      if (!connection.isActive) return;
      const lot = connection.stream.lots[connection.stream.currentLotIndex];
      if (lot && lot.status === 'active' && lot.timeRemaining != null) {
        lot.timeRemaining -= 1;
        if (lot.timeRemaining <= 0) {
          // Auto-sell the lot when time runs out
          lot.status = 'sold';
          lot.timeRemaining = undefined;
          const winnerName = lot.currentHighBidder ?? 'No bidder';
          emitEvent(connection, 'lot_sold', {
            lotId: lot.id,
            finalPrice: lot.currentPrice,
            winnerId: lot.currentHighBidder ? 'mock-winner' : '',
            winnerName,
          });
          // Emit a system chat message
          const sysMsg = makeStreamChatMessage({
            streamId,
            userId: 'system',
            userName: 'Thryftverse',
            message: `Sold! ${lot.title} — ${winnerName} at ${formatFiatAmount(lot.currentPrice, DEFAULT_CURRENCY_CODE, 0)}`,
            type: 'system',
          });
          emitEvent(connection, 'chat', { message: sysMsg });
        }
      }
    }, 1000);
    connection.timers.push(lotTimer);
  }

  connections.set(streamId, connection);
  return { ...connection.stream, lots: connection.stream.lots.map((l) => ({ ...l })) };
}

/**
 * Subscribe to all real-time events for a stream.
 * Returns an unsubscribe function.
 */
export function subscribeToStreamEvents(streamId: string, callback: Listener): () => void {
  if (!LIVE_SHOPPING_DEMO_MODE) {
    // Subscribe to all live.session events via the realtime client.
    const client = getRealtimeClient();
    if (!client) return () => {};

    const topic = liveSessionTopic(streamId);
    client.subscribe([topic]);
    const unsubscribe = client.on(topic, (envelope) => {
      const streamEventType = backendToStreamEventType(envelope.type);
      if (!streamEventType) return;
      const event: StreamEvent = {
        type: streamEventType,
        streamId,
        payload: envelope.payload,
        timestamp: envelope.timestamp,
      };
      callback(event);
    });

    return () => {
      unsubscribe();
      client.unsubscribe([topic]);
    };
  }

  const conn = connections.get(streamId);
  if (!conn) {
    // No active connection — return a no-op unsubscribe
    return () => {};
  }
  conn.listeners.add(callback);
  return () => {
    conn.listeners.delete(callback);
  };
}

/**
 * Subscribe to real-time bid updates for a stream.
 */
export function subscribeToBids(
  streamId: string,
  callback: (payload: BidEventPayload) => void,
): () => void {
  return subscribeToStreamEvents(streamId, (event) => {
    if (event.type === 'bid') {
      const raw = event.payload as Record<string, unknown>;
      // Backend sends lot: BackendCurrentLot — map lotId from the top-level
      // field or from bid.listingId for compatibility.
      const lotId = (raw.lotId as string) ?? (raw.bid as Record<string, unknown>)?.listingId as string;
      const rawBid = raw.bid as Record<string, unknown>;
      // The broadcast's bid row carries the wire names (bidderHandleMasked,
      // maxBid, isProxy, createdAt); LiveBid's identity is `timestamp`, so
      // the timestamp is normalised here instead of every consumer
      // re-deriving it. Server-generated defence/advance rows are
      // ledger-only — the broadcast carries the incoming row only.
      const bid: LiveBid = {
        ...(rawBid as unknown as LiveBid),
        bidderHandleMasked: rawBid.bidderHandleMasked as string | undefined,
        amount: rawBid.amount as number,
        maxBid: (rawBid.maxBid as number | null | undefined) ?? null,
        isProxy: rawBid.isProxy === true,
        timestamp: (rawBid.createdAt as string | undefined)
          ?? (rawBid.timestamp as string | undefined)
          ?? '',
      };
      const lotState = raw.lot as BackendCurrentLot | undefined;
      callback({
        lotId,
        bid,
        newCurrentPrice: raw.newCurrentPrice as number,
        newBidCount: raw.newBidCount as number,
        closesAt: lotState?.closesAt,
        extensionCount: lotState?.extensionCount,
        leadingBidderHandleMasked:
          (raw.leadingBidderHandleMasked as string | null | undefined) ?? null,
        defenceFired: raw.defenceFired === true,
      });
    }
  });
}

/**
 * Subscribe to real-time chat messages for a stream.
 */
export function subscribeToChat(
  streamId: string,
  callback: (payload: ChatEventPayload) => void,
): () => void {
  return subscribeToStreamEvents(streamId, (event) => {
    if (event.type === 'chat') {
      const raw = event.payload as Record<string, unknown>;
      const msg = raw.message as LiveStreamChatMessage;
      // Backend sends createdAt; demo sends timestamp. Normalise.
      if (msg && !msg.timestamp && (raw.message as Record<string, unknown>)?.createdAt) {
        msg.timestamp = (raw.message as Record<string, unknown>).createdAt as string;
      }
      callback({ message: msg });
    }
  });
}

/**
 * Subscribe to lot status changes (active lot switching, sold, passed).
 */
export function subscribeToLotChanges(
  streamId: string,
  callback: (payload: LotChangeEventPayload) => void,
): () => void {
  return subscribeToStreamEvents(streamId, (event) => {
    if (event.type === 'lot_change') {
      const raw = event.payload as Record<string, unknown>;
      const backendLot = raw.lot as BackendCurrentLot | undefined;
      // Map BackendCurrentLot → LiveLot for the frontend contract.
      const lot: LiveLot = backendLot ? mapBackendCurrentLot(backendLot) : (raw.lot as LiveLot);
      callback({
        previousLotIndex: raw.previousLotIndex as number,
        newLotIndex: raw.newLotIndex as number,
        lot,
      });
    }
  });
}

/**
 * Subscribe to viewer count updates.
 */
export function subscribeToViewerCount(
  streamId: string,
  callback: (payload: ViewerCountEventPayload) => void,
): () => void {
  return subscribeToStreamEvents(streamId, (event) => {
    if (event.type === 'viewer_count') {
      callback(event.payload as ViewerCountEventPayload);
    }
  });
}

/**
 * Subscribe to like count updates.
 */
export function subscribeToLikes(
  streamId: string,
  callback: (payload: LikeEventPayload) => void,
): () => void {
  return subscribeToStreamEvents(streamId, (event) => {
    if (event.type === 'like') {
      // Backend live.like carries { sessionId, totalLikes } — forward the
      // aggregate the UI renders, keeping the session identity for guards.
      const raw = event.payload as { sessionId?: unknown; totalLikes?: unknown };
      if (typeof raw?.totalLikes === 'number') {
        callback({
          sessionId: typeof raw.sessionId === 'string' ? raw.sessionId : undefined,
          totalLikes: raw.totalLikes,
        });
      }
    }
  });
}

/**
 * Subscribe to the host-pinned chat message for a stream.
 * `live.chat.pinned` resolves to the pinned message; `live.chat.unpinned`
 * resolves to null. Converges regardless of which fire order arrives.
 */
export function subscribeToPinnedMessage(
  streamId: string,
  callback: (message: LiveStreamChatMessage | null) => void,
): () => void {
  return subscribeToStreamEvents(streamId, (event) => {
    if (event.type === 'chat_pinned') {
      const raw = event.payload as { sessionId?: string; message?: BackendChatMessage | null };
      callback(raw?.message ? mapBackendChatMessage(raw.message) : null);
    } else if (event.type === 'chat_unpinned') {
      callback(null);
    }
  });
}

// ── Real-time actions ──

/**
 * Place a bid on a lot during a live stream.
 * In production this sends a bid message over the WebSocket and awaits
 * confirmation from the auction engine.
 *
 * `ceiling` (optional, GBP major units) arms the proxy max the engine
 * defends up to (migration 358). The demo branch has no proxy engine and
 * ignores it — demo sessions are flagged `isDemo` either way.
 */
export async function placeStreamBid(
  streamId: string,
  lotId: string,
  amount: number,
  clientBidId?: string,
  ceiling?: number,
): Promise<BidResult> {
  if (!LIVE_SHOPPING_DEMO_MODE) {
    // lotId pins the attempt: the server applies the bid only while that
    // lot is still the session's pinned lot, and rejects LOT_MISMATCH
    // after a rollover instead of silently retargeting the new lot.
    return placeBidOnBackend(streamId, lotId, amount, clientBidId, ceiling);
  }
  const bidId = clientBidId ?? createStableId();
  await delay(400);
  const conn = connections.get(streamId);
  if (!conn) {
    return { success: false, lot: null, bid: null, error: 'Not connected to stream', clientBidId: bidId };
  }
  const lot = conn.stream.lots.find((l) => l.id === lotId);
  if (!lot) {
    return { success: false, lot: null, bid: null, error: 'Lot not found', clientBidId: bidId };
  }
  if (lot.status !== 'active') {
    return { success: false, lot, bid: null, error: 'Lot is not active', clientBidId: bidId };
  }
  if (amount <= lot.currentPrice) {
    return { success: false, lot, bid: null, error: 'Bid must be higher than current price', clientBidId: bidId };
  }

  const bid = makeBid(lotId, 'me', 'You', amount);
  lot.currentPrice = amount;
  lot.currentHighBidder = 'You';
  lot.bidCount += 1;

  emitEvent(conn, 'bid', {
    lotId,
    bid,
    newCurrentPrice: lot.currentPrice,
    newBidCount: lot.bidCount,
  });

  const bidMsg = makeStreamChatMessage({
    streamId,
    userId: 'me',
    userName: 'You',
    userAvatar: 'https://ui-avatars.com/api/?name=You&background=4A7AC4&color=fff&size=64',
    message: `Bid ${formatFiatAmount(amount, DEFAULT_CURRENCY_CODE, 0)} on ${lot.title}`,
    type: 'bid',
  });
  emitEvent(conn, 'chat', { message: bidMsg });

  return { success: true, lot, bid, clientBidId: bidId };
}

// ── Bid attempt recovery (R2) ──

interface BackendBidLookupBid {
  id: string;
  sessionId: string;
  listingId: string;
  lotNumber: number;
  lotId: string | null;
  bidderId: string;
  bidderHandleMasked: string;
  amount: number;
  maxBid: number | null;
  isProxy: boolean;
  status: string;
  rejectionCode: string | null;
  createdAt: string;
}

interface BackendBidLookupResponse {
  ok: boolean;
  status?: 'acknowledged';
  bid?: BackendBidLookupBid;
  lot?: BackendCurrentLot | null;
}

type ReadOutcome =
  | { kind: 'acknowledged'; bid: BackendBidLookupBid; lot: BackendCurrentLot | null }
  | { kind: 'safe_to_retry' }
  | { kind: 'unavailable' };

/**
 * Read-only outcome lookup — GETs the bid row bound to this attempt's
 * `clientBidId`. Never mutates state, so it is safe to run on mount,
 * after relaunch, or repeatedly while the outcome is unknown.
 *
 * Returns 'safe_to_retry' when the server holds no row for the key and
 * 'unavailable' when the endpoint is absent (older deploy) so the caller
 * can fall back to the same-key POST.
 *
 * The 404 behind 'safe_to_retry' is NOT the payout-class defect (an
 * invisible row is not proof the bid never lands — the live bid POST can
 * stall behind the lot lock and commit late). This path is sound because
 * no caller ever discards the clientBidId: checkBidStatus answers the
 * 404 by re-POSTing the SAME key, which the bid table's unique index plus
 * the 23505 replay dedupe against the original in either ordering. A
 * fresh-key bid from this 404 would re-open the defect — see the route
 * contract in backend streaming.ts.
 */
async function readBidOutcome(attempt: LiveBidAttemptRef): Promise<ReadOutcome> {
  const response = await fetchWithAuth(
    `/streaming/sessions/${encodeURIComponent(attempt.sessionId)}/bids/lookup-by-key/${encodeURIComponent(attempt.clientBidId)}`,
  );
  let body: Omit<BackendBidLookupResponse, 'status'> & { status?: string };
  try {
    body = (await response.json()) as Omit<BackendBidLookupResponse, 'status'> & { status?: string };
  } catch {
    body = { ok: false };
  }
  if (response.ok && body.status === 'acknowledged' && body.bid) {
    return { kind: 'acknowledged', bid: body.bid, lot: body.lot ?? null };
  }
  if (response.status === 404 && body.status === 'safe_to_retry') {
    return { kind: 'safe_to_retry' };
  }
  // Non-2xx without the contract marker (or an unexpected 200 shape) — the
  // lookup did not resolve anything; treat the endpoint as unavailable so
  // the caller can fall through to the same-key POST path.
  return { kind: 'unavailable' };
}

/**
 * Resolve an attempt's outcome WITHOUT mutating anything — used on
 * remount/relaunch to restore the banner state. 'unknown' is returned
 * whenever the server cannot be reached or holds no committed row: a bid
 * that never landed stays recoverable via `checkBidStatus`.
 */
export async function lookupBidOutcome(
  attempt: LiveBidAttemptRef,
): Promise<BidCheckResult> {
  if (LIVE_SHOPPING_DEMO_MODE) {
    return { status: 'unknown', lot: null };
  }
  try {
    const outcome = await readBidOutcome(attempt);
    if (outcome.kind === 'acknowledged') {
      const lot = outcome.lot ? mapBackendCurrentLot(outcome.lot) : null;
      if (outcome.bid.status === 'rejected') {
        return {
          status: 'rejected',
          lot,
          error: outcome.bid.rejectionCode ?? 'Bid was rejected',
          code: outcome.bid.rejectionCode,
        };
      }
      return { status: 'accepted', lot };
    }
    // No committed row (or the lookup endpoint is unavailable): the
    // outcome is still unknown — never fabricate success or failure.
    return { status: 'unknown', lot: null };
  } catch {
    return { status: 'unknown', lot: null };
  }
}

/**
 * Check the outcome of a bid attempt whose response was lost.
 *
 * Per the live-signs-convergence-loop workflow: "Unknown outcome means the
 * request may have committed but the response was lost. It is neither success
 * nor failure. Preserve the operation key, provide 'Check result,' and retry
 * only through the same idempotent contract. Never fabricate confirmation."
 *
 * The attempt — not the currently displayed lot — is the recovery identity:
 * `attempt.lotId` is the lot the bid was created for, persisted before the
 * original POST.
 *
 * Resolution order:
 *   1. Read-only outcome lookup. If the bid committed, its row answers
 *      'accepted' (or a durable 'rejected') without any further writes.
 *   2. When no row exists (safe_to_retry) or the lookup is unavailable
 *      (older deploy), re-POST the attempt with the SAME clientBidId and
 *      the SAME lotId. The backend deduplicates on the key and rejects a
 *      mismatched lot with LOT_MISMATCH — an old attempt can never be
 *      applied to a newly pinned lot.
 *   3. A transport failure anywhere returns 'unknown' so the UI can keep
 *      offering "Check result" rather than fabricating an outcome.
 */
export async function checkBidStatus(
  attempt: LiveBidAttemptRef,
): Promise<BidCheckResult> {
  if (!LIVE_SHOPPING_DEMO_MODE) {
    try {
      const outcome = await readBidOutcome(attempt);
      if (outcome.kind === 'acknowledged') {
        const lot = outcome.lot ? mapBackendCurrentLot(outcome.lot) : null;
        if (outcome.bid.status === 'rejected') {
          return {
            status: 'rejected',
            lot,
            error: outcome.bid.rejectionCode ?? 'Bid was rejected',
            code: outcome.bid.rejectionCode,
          };
        }
        return { status: 'accepted', lot };
      }
      // safe_to_retry / unavailable → the same-key, same-lot retry below.
    } catch {
      // The lookup itself failed to reach the server — a re-POST would hit
      // the same transport failure. Stay honestly unknown.
      return { status: 'unknown', lot: null };
    }
  }
  try {
    const result = await placeStreamBid(
      attempt.sessionId,
      attempt.lotId,
      attempt.amount,
      attempt.clientBidId,
      // The attempt's ceiling rides the same-key retry — the attempt is the
      // identity, ceiling included, so the replayed contract matches the
      // one the original POST carried.
      attempt.maxBid ?? undefined,
    );
    if (result.success) {
      return { status: 'accepted', lot: result.lot };
    }
    return { status: 'rejected', lot: result.lot, error: result.error, code: result.code };
  } catch {
    return { status: 'unknown', lot: null };
  }
}

/**
 * Fetch one lot's masked bid ledger — the rows the live dock's "N bids"
 * count expands into. Viewer-readable (lots are public show content); the
 * server masks every handle and withholds the armed ceiling, so the row
 * contract here is privacy-locked at the source. Throws on transport or
 * server failure — the sheet renders an honest error state, never an empty
 * ledger pretending the read succeeded.
 *
 * `lotId` is the live_lots aggregate id (the same identity the bid attempt
 * pins); the demo branch has no durable ledger and answers an empty list —
 * an honest "no bids recorded", not a fabricated history.
 */
export async function fetchLotBidHistory(
  sessionId: string,
  lotId: string,
): Promise<LiveLotBidRow[]> {
  if (LIVE_SHOPPING_DEMO_MODE) {
    return [];
  }
  const response = await fetchJson<{ ok: boolean; bids?: LiveLotBidRow[] }>(
    `/streaming/sessions/${encodeURIComponent(sessionId)}/lots/${encodeURIComponent(lotId)}/bids`,
  );
  // Fail-closed on an absent bids array: the endpoint always states one on
  // a 200, so its absence means the contract was not answered — the caller
  // shows its error state rather than an empty ledger.
  if (!response.ok || !Array.isArray(response.bids)) {
    throw new ApiRequestError('Bid history could not be loaded.');
  }
  return response.bids;
}

/**
 * Send a chat message to a live stream.
 */
export async function sendStreamChatMessage(
  streamId: string,
  message: string,
): Promise<{ success: boolean; message: LiveStreamChatMessage | null }> {
  if (!LIVE_SHOPPING_DEMO_MODE) {
    return sendChatMessageToBackend(streamId, message);
  }
  await delay(100);
  const conn = connections.get(streamId);
  if (!conn) {
    return { success: false, message: null };
  }
  const msg = makeStreamChatMessage({
    streamId,
    userId: 'me',
    userName: 'You',
    userAvatar: 'https://ui-avatars.com/api/?name=You&background=4A7AC4&color=fff&size=64',
    message,
    type: 'message',
  });
  emitEvent(conn, 'chat', { message: msg });
  return { success: true, message: msg };
}

/**
 * Fetch the current lot for a live session. Returns null if no lot is set.
 */
export async function fetchCurrentLot(
  streamId: string,
): Promise<LiveLot | null> {
  if (!LIVE_SHOPPING_DEMO_MODE) {
    const lot = await fetchCurrentLotFromBackend(streamId);
    return lot ? mapBackendCurrentLot(lot) : null;
  }
  const conn = connections.get(streamId);
  if (!conn) return null;
  const lot = conn.stream.lots[conn.stream.currentLotIndex];
  return lot ? { ...lot } : null;
}

/** Alias for fetchStreamChatHistory — fetch recent chat messages. */
export async function fetchChatMessages(
  streamId: string,
): Promise<LiveStreamChatMessage[]> {
  return fetchStreamChatHistory(streamId);
}

/** Alias for sendStreamChatMessage — send a chat message. */
export async function sendChatMessage(
  streamId: string,
  message: string,
): Promise<{ success: boolean; message: LiveStreamChatMessage | null }> {
  return sendStreamChatMessage(streamId, message);
}

/**
 * Set the current lot for a live session (host action).
 */
export async function setCurrentLot(
  streamId: string,
  listingId: string,
  lotNumber: number,
): Promise<{ success: boolean; lot: LiveLot | null; error?: string }> {
  if (!LIVE_SHOPPING_DEMO_MODE) {
    const lot = await setCurrentLotOnBackend(streamId, listingId, lotNumber);
    if (!lot) return { success: false, lot: null, error: 'Could not set current lot' };
    return {
      success: true,
      lot: {
        id: lot.listingId,
        listingId: lot.listingId,
        title: '',
        imageUri: '',
        startingPrice: lot.currentPrice,
        currentPrice: lot.currentPrice,
        bidCount: lot.bidCount,
        status: 'active',
      },
    };
  }
  // Demo mode: no-op (lot management is handled via advanceToNextLot)
  return { success: false, lot: null, error: 'Not available in demo mode' };
}

interface BackendBuyNowResponse {
  ok: boolean;
  /** True when the caller's earlier buy-now already committed — the same
   *  idempotent-replay contract as bids (clientBidId). */
  idempotent?: boolean;
  lot?: BackendLotAggregate;
  order?: { id: string; status?: string };
  /** The hold this purchase created. The lot-settle and buy-now routes both
   *  state it, and since the idempotent-replay read joins the reservation, a
   *  replay states it too. `expired` is present only where the database was
   *  asked — the replay read — and is absent, not false, on a hold that was just
   *  created. */
  checkout?: {
    reservationId?: string;
    reservationStatus?: string;
    expiresAt?: string;
    expired?: boolean;
    quoteVersion?: string;
    quoteHash?: string;
  };
}

export interface BuyNowResult {
  success: boolean;
  /** Truthful delta fields from the sold lot aggregate — merge over the
   *  current lot; absent fields keep their previous values. */
  lot: Partial<LiveLot> | null;
  /** The created order — the Checkout hand-off identity (same order shape
   *  as winner settlement). */
  orderId: string | null;
  reservationId: string | null;
  /** The window the buyer has to finish checkout, stated by the server that
   *  created it. Absent when no purchase was made — including every rejection
   *  path and demo mode — because there is no hold to state. */
  reservationStatus?: CheckoutReservationStatus | null;
  reservationExpiresAt?: string | null;
  reservationExpired?: boolean | null;
  idempotent?: boolean;
  error?: string;
}

/**
 * Buy now during a stream — instant purchase at the buy-now price.
 * `lotId` is the live_lots aggregate id (`currentLot.lotId`, with `id` as
 * the demo fallback). On success the server has already transitioned the
 * lot to sold and created the reservation-bound order; realtime
 * lot.sold/lot.order_created events converge the rest of the UI.
 */
export async function buyNowDuringStream(
  streamId: string,
  lotId: string,
): Promise<BuyNowResult> {
  if (!LIVE_SHOPPING_DEMO_MODE) {
    try {
      const response = await fetchJson<BackendBuyNowResponse>(
        `/streaming/sessions/${encodeURIComponent(streamId)}/lots/${encodeURIComponent(lotId)}/buy-now`,
        { method: 'POST' },
      );
      if (!response.ok) {
        return {
          success: false, lot: null, orderId: null, reservationId: null,
          error: 'Purchase failed',
        };
      }
      const agg = response.lot;
      const lot: Partial<LiveLot> | null = agg
        ? {
            id: agg.id,
            lotId: agg.id,
            listingId: agg.listingId,
            status: backendLotStatusToLive(agg.status),
            winnerId: agg.winnerId ?? null,
            orderId: agg.orderId ?? null,
            // The hold this purchase states, carried on the lot delta the caller
            // merges into the current lot. The lot surface needs it even when the
            // buyer never reaches Checkout: a phone that walks away mid-checkout
            // and comes back must still be able to say what the window is. A null
            // here is the server saying there is no hold, not an absence to keep.
            reservationStatus: checkoutReservationStatus(response.checkout?.reservationStatus),
            reservationExpiresAt: readHoldDeadline(response.checkout?.expiresAt),
            reservationExpired:
              typeof response.checkout?.expired === 'boolean' ? response.checkout.expired : null,
            highBidderId: agg.highBidderId ?? null,
            // The sold lot's committed price is the buy-now price the
            // server wrote into high_bid_minor.
            currentPrice: agg.highBidMinor / 100,
            ...(agg.snapshot?.title ? { title: agg.snapshot.title } : {}),
            ...(agg.snapshot?.imageUrl ? { imageUri: agg.snapshot.imageUrl } : {}),
          }
        : null;
      return {
        success: true,
        lot,
        orderId: response.order?.id ?? agg?.orderId ?? null,
        reservationId: response.checkout?.reservationId ?? null,
        reservationStatus: checkoutReservationStatus(response.checkout?.reservationStatus),
        reservationExpiresAt: readHoldDeadline(response.checkout?.expiresAt),
        reservationExpired:
          typeof response.checkout?.expired === 'boolean' ? response.checkout.expired : null,
        idempotent: response.idempotent === true,
      };
    } catch (error) {
      if (error instanceof ApiRequestError && error.status !== undefined) {
        // Deterministic server rejection (409 LOT_SOLD / NOT_PURCHASABLE /
        // BUY_NOW_NOT_AVAILABLE / window closed, 403 self-buy) — a real
        // answer, safe to surface.
        const parsed = parseApiError(error, 'Purchase failed');
        return {
          success: false, lot: null, orderId: null, reservationId: null,
          error: parsed.message,
        };
      }
      // Network-class failure: the request may have committed. Rethrow so
      // the caller can treat it as an unknown outcome rather than a
      // rejection — realtime lot.sold events reconcile the truth.
      throw error;
    }
  }
  await delay(350);
  const conn = connections.get(streamId);
  if (!conn) {
    return { success: false, lot: null, orderId: null, reservationId: null, error: 'Not connected to stream' };
  }
  const lot = conn.stream.lots.find((l) => l.id === lotId);
  if (!lot) {
    return { success: false, lot: null, orderId: null, reservationId: null, error: 'Lot not found' };
  }
  if (lot.status !== 'active') {
    return { success: false, lot, orderId: null, reservationId: null, error: 'Lot is not active' };
  }
  if (lot.buyNowPrice == null) {
    return { success: false, lot, orderId: null, reservationId: null, error: 'Buy now not available' };
  }

  lot.status = 'sold';
  lot.currentPrice = lot.buyNowPrice;
  lot.currentHighBidder = 'You';
  const finalPrice = lot.buyNowPrice;

  // Emit purchase event
  emitEvent(conn, 'purchase', {
    lotId,
    buyerId: 'me',
    buyerName: 'You',
    price: finalPrice,
  });

  // Emit lot sold
  emitEvent(conn, 'lot_sold', {
    lotId,
    finalPrice,
    winnerId: 'me',
    winnerName: 'You',
  });

  // System chat message
  const sysMsg = makeStreamChatMessage({
    streamId,
    userId: 'system',
    userName: 'Thryftverse',
    message: `Sold! ${lot.title} — You bought it now at ${formatFiatAmount(finalPrice, DEFAULT_CURRENCY_CODE, 0)}`,
    type: 'purchase',
  });
  emitEvent(conn, 'chat', { message: sysMsg });

  // Demo lots create no order — the honest result carries no Checkout id.
  return { success: true, lot, orderId: null, reservationId: null };
}

interface BackendLikeResponse {
  ok: boolean;
  totalLikes?: number;
}

/**
 * Like a live stream. Returns the new total like count.
 * The backend rate-limits per viewer (15 burst / 4 per second sustained);
 * callers pace taps client-side so the bucket is never hit in normal use.
 * The `live.like` broadcast is the authoritative readback — the response
 * total is a convenience for the sender's own immediate feedback.
 */
export async function likeStream(streamId: string): Promise<{ success: boolean; totalLikes: number }> {
  if (!LIVE_SHOPPING_DEMO_MODE) {
    try {
      const response = await fetchJson<BackendLikeResponse>(
        `/streaming/sessions/${encodeURIComponent(streamId)}/like`,
        { method: 'POST' },
      );
      return { success: response.ok === true, totalLikes: response.totalLikes ?? 0 };
    } catch {
      // Rate-limit and auth rejections land here — a failed heart is
      // silent: the count simply doesn't move. Never fabricate a bump.
      return { success: false, totalLikes: 0 };
    }
  }
  await delay(80);
  const conn = connections.get(streamId);
  if (!conn) {
    return { success: false, totalLikes: 0 };
  }
  conn.likeCount += 1;
  emitEvent(conn, 'like', { totalLikes: conn.likeCount });
  return { success: true, totalLikes: conn.likeCount };
}

// ── Seller actions ──

/**
 * Advance to the next lot in the stream (seller action).
 */
export async function advanceToNextLot(
  streamId: string,
): Promise<{ success: boolean; lot: LiveLot | null; error?: string }> {
  if (!LIVE_SHOPPING_DEMO_MODE) {
    // Backend not yet available — return empty result (AGENTS.md §truthful-UI)
    return { success: false, lot: null, error: 'Live Shopping not available' };
  }
  await delay(200);
  const conn = connections.get(streamId);
  if (!conn) {
    return { success: false, lot: null, error: 'Not connected to stream' };
  }
  const currentIndex = conn.stream.currentLotIndex;
  const nextIndex = currentIndex + 1;
  if (nextIndex >= conn.stream.lots.length) {
    return { success: false, lot: null, error: 'No more lots' };
  }

  // Mark current lot as passed if still active
  const currentLot = conn.stream.lots[currentIndex];
  if (currentLot && currentLot.status === 'active') {
    currentLot.status = 'passed';
    currentLot.timeRemaining = undefined;
    emitEvent(conn, 'lot_passed', { lotId: currentLot.id });
  }

  // Activate next lot
  const nextLot = conn.stream.lots[nextIndex];
  nextLot.status = 'active';
  nextLot.timeRemaining = 120; // 2 minute default
  conn.stream.currentLotIndex = nextIndex;

  emitEvent(conn, 'lot_change', {
    previousLotIndex: currentIndex,
    newLotIndex: nextIndex,
    lot: { ...nextLot },
  });

  // System chat message
  const sysMsg = makeStreamChatMessage({
    streamId,
    userId: 'system',
    userName: 'Thryftverse',
    message: `Now showing: ${nextLot.title} — Starting at ${formatFiatAmount(nextLot.startingPrice, DEFAULT_CURRENCY_CODE, 0)}`,
    type: 'system',
  });
  emitEvent(conn, 'chat', { message: sysMsg });

  return { success: true, lot: { ...nextLot } };
}

/**
 * Skip the current lot without selling (seller action).
 */
export async function skipCurrentLot(
  streamId: string,
): Promise<{ success: boolean; error?: string }> {
  return advanceToNextLot(streamId);
}

/**
 * End the current lot's auction early and sell to the current high bidder
 * (seller action).
 */
export async function endCurrentLot(
  streamId: string,
): Promise<{ success: boolean; lot: LiveLot | null; error?: string }> {
  if (!LIVE_SHOPPING_DEMO_MODE) {
    // Backend not yet available — return empty result (AGENTS.md §truthful-UI)
    return { success: false, lot: null, error: 'Live Shopping not available' };
  }
  await delay(200);
  const conn = connections.get(streamId);
  if (!conn) {
    return { success: false, lot: null, error: 'Not connected to stream' };
  }
  const lot = conn.stream.lots[conn.stream.currentLotIndex];
  if (!lot || lot.status !== 'active') {
    return { success: false, lot: lot ?? null, error: 'No active lot' };
  }

  lot.status = 'sold';
  lot.timeRemaining = undefined;
  const winnerName = lot.currentHighBidder ?? 'No bidder';

  emitEvent(conn, 'lot_sold', {
    lotId: lot.id,
    finalPrice: lot.currentPrice,
    winnerId: lot.currentHighBidder ? 'mock-winner' : '',
    winnerName,
  });

  const sysMsg = makeStreamChatMessage({
    streamId,
    userId: 'system',
    userName: 'Thryftverse',
    message: `Sold! ${lot.title} — ${winnerName} at ${formatFiatAmount(lot.currentPrice, DEFAULT_CURRENCY_CODE, 0)}`,
    type: 'system',
  });
  emitEvent(conn, 'chat', { message: sysMsg });

  return { success: true, lot };
}

/**
 * End the live stream (seller action).
 */
export async function endLiveStream(
  streamId: string,
): Promise<{ success: boolean; summary: StreamEndEventPayload | null }> {
  if (!LIVE_SHOPPING_DEMO_MODE) {
    // Backend not yet available — return empty result (AGENTS.md §truthful-UI)
    return { success: false, summary: null };
  }
  await delay(300);
  const conn = connections.get(streamId);
  if (!conn) {
    return { success: false, summary: null };
  }

  conn.stream.status = 'ended';
  conn.stream.endedAt = new Date().toISOString();
  const lotsSold = conn.stream.lots.filter((l) => l.status === 'sold').length;
  const totalSales = conn.stream.lots
    .filter((l) => l.status === 'sold')
    .reduce((sum, l) => sum + l.currentPrice, 0);

  const summary: StreamEndEventPayload = {
    endedAt: conn.stream.endedAt,
    totalViewers: conn.viewerCount,
    totalSales,
    lotsSold,
  };

  emitEvent(conn, 'stream_end', summary);
  return { success: true, summary };
}

/**
 * Create a new live stream (seller pre-stream setup).
 * In production this would register the stream with the streaming server
 * and return RTMP ingest credentials.
 */
export async function createLiveStream(params: {
  sellerId: string;
  sellerName: string;
  title: string;
  lotListingIds: string[];
  scheduledStartAt?: string;
}): Promise<{ success: boolean; stream: LiveStream | null; error?: string }> {
  if (!LIVE_SHOPPING_DEMO_MODE) {
    // Backend not yet available — return empty result (AGENTS.md §truthful-UI)
    return { success: false, stream: null, error: 'Live Shopping not available' };
  }
  await delay(500);
  if (!params.title.trim()) {
    return { success: false, stream: null, error: 'Title is required' };
  }
  if (params.lotListingIds.length === 0) {
    return { success: false, stream: null, error: 'Select at least one lot' };
  }

  const streamId = `stream-${Date.now()}`;
  const lots: LiveLot[] = params.lotListingIds.map((listingId, i) => ({
    id: `lot-${streamId}-${i}`,
    listingId,
    title: `Lot ${i + 1}`,
    imageUri: 'https://images.unsplash.com/photo-1551232864-3f32cf812878?w=800',
    startingPrice: 50,
    currentPrice: 50,
    bidCount: 0,
    status: i === 0 ? 'active' : 'upcoming',
    timeRemaining: i === 0 ? 120 : undefined,
    buyNowPrice: 100,
  }));

  const stream: LiveStream = {
    id: streamId,
    sellerId: params.sellerId,
    sellerName: params.sellerName,
    sellerAvatar: 'https://ui-avatars.com/api/?name=You&background=4A7AC4&color=fff&size=128',
    title: params.title,
    status: params.scheduledStartAt ? 'scheduled' : 'live',
    scheduledStartAt: params.scheduledStartAt,
    startedAt: params.scheduledStartAt ? undefined : new Date().toISOString(),
    viewerCount: 0,
    likeCount: 0,
    currentLotIndex: 0,
    lots,
    chatEnabled: true,
    isDemo: LIVE_SHOPPING_DEMO_MODE,
  };

  MOCK_STREAMS[streamId] = stream;
  return { success: true, stream };
}

/**
 * Disconnect from a live stream — cleans up all timers and listeners.
 */
export function disconnectFromStream(streamId: string): void {
  if (!LIVE_SHOPPING_DEMO_MODE) {
    // Best-effort viewer count decrement on the backend.
    void leaveSessionOnBackend(streamId);
    return;
  }
  const conn = connections.get(streamId);
  if (!conn) return;
  conn.isActive = false;
  conn.timers.forEach((t) => clearInterval(t));
  conn.timers = [];
  conn.listeners.clear();
  connections.delete(streamId);
}

// ── Internal event emitter ──

function emitEvent<T>(conn: StreamConnection, type: StreamEventType, payload: T): void {
  const event: StreamEvent<T> = {
    type,
    streamId: conn.streamId,
    payload,
    timestamp: new Date().toISOString(),
  };
  // Clone listeners to avoid mutation during iteration
  const listeners = Array.from(conn.listeners);
  for (const listener of listeners) {
    try {
      listener(event as StreamEvent<unknown>);
    } catch {
      // Listener errors don't crash the stream
    }
  }
}

// ---------------------------------------------------------------------------
// Lot engine API — schedule, open, close, cancel, list, settle
// ---------------------------------------------------------------------------
// These functions call the backend lot engine route and return
// LiveLotAggregate snapshots. In demo mode they return mock data that
// follows the same types so the UI can be built and validated.
// ---------------------------------------------------------------------------

interface BackendLotAggregate {
  /** The checkout hold this lot's order owns, as stated by the lot-list read:
   *  the reservation status, its ISO deadline, and the database's own judgement
   *  of whether that window has already closed. Absent — not null — when the lot
   *  has no order, or its order owns no reservation row: the read looked, found
   *  nothing, and says nothing. */
  reservationStatus?: CheckoutReservationStatus | null;
  reservationExpiresAt?: string | null;
  reservationExpired?: boolean | null;
  id: string;
  sessionId: string;
  listingId: string;
  lotNumber: number;
  position: number;
  status: LotStatus;
  currency: string;
  startPriceMinor: number;
  reservePriceMinor: number | null;
  minIncrementMinor: number;
  /** Fixed buy-now price set at schedule time (migration 357) — null
   *  means the lot is auction-only. */
  buyNowPriceMinor?: number | null;
  highBidMinor: number;
  highBidderId: string | null;
  /** Entitlement-projected server-side: the lot-list read states the raw
   *  winner/leader ids to the host (who runs the sale) and the named person
   *  only — null for every other reader. The shared lot lifecycle events
   *  carry no identity at all. */
  winnerId: string | null;
  orderId: string | null;
  version: number;
  opensAt: string | null;
  closesAt: string | null;
  closedAt: string | null;
  extensionCount: number;
  snapshot: LotSnapshot | null;
  settlementStatus?: LotSettlementStatus;
  /** Migration 353 — the lot's clip egress facts as the read states them.
   *  Absent on a pre-353 backend (the columns do not exist); the terminal
   *  'ended'/'failed' states are written only by the verified webhook. */
  clipEgressStatus?: string;
  clipUrl?: string | null;
}

interface BackendLotListResponse {
  ok: boolean;
  lots: BackendLotAggregate[];
}

interface BackendLotActionResponse {
  ok: boolean;
  lot: BackendLotAggregate;
  settlementStatus?: LotSettlementStatus;
}

interface BackendSettleLotResponse {
  ok: boolean;
  idempotent?: boolean;
  lot?: BackendLotAggregate;
  order?: { id: string; status?: string };
  /** The hold this purchase created. The lot-settle and buy-now routes both
   *  state it, and since the idempotent-replay read joins the reservation, a
   *  replay states it too. `expired` is present only where the database was
   *  asked — the replay read — and is absent, not false, on a hold that was just
   *  created. */
  checkout?: {
    reservationId?: string;
    reservationStatus?: string;
    expiresAt?: string;
    expired?: boolean;
    quoteVersion?: string;
    quoteHash?: string;
  };
}

const mapBackendLotToAggregate = (lot: BackendLotAggregate): LiveLotAggregate => ({
  // Only what the read stated. A lot whose order owns no reservation carries no
  // hold keys at all and this map adds none, so the host's panel renders no hold
  // line instead of a window worked out on the phone. Where the read did state
  // them, the same guards every other surface uses apply: a status the schema
  // does not admit becomes null, and a deadline is parsed by the one reader
  // `readHoldDeadline` that all of them share.
  ...(lot.reservationStatus !== undefined
    || lot.reservationExpiresAt !== undefined
    || lot.reservationExpired !== undefined
    ? {
      reservationStatus: checkoutReservationStatus(lot.reservationStatus),
      reservationExpiresAt: readHoldDeadline(lot.reservationExpiresAt),
      reservationExpired: typeof lot.reservationExpired === 'boolean' ? lot.reservationExpired : null,
    }
    : {}),
  id: lot.id,
  sessionId: lot.sessionId,
  listingId: lot.listingId,
  lotNumber: lot.lotNumber,
  position: lot.position,
  status: lot.status,
  currency: lot.currency,
  startPriceMinor: lot.startPriceMinor,
  reservePriceMinor: lot.reservePriceMinor,
  minIncrementMinor: lot.minIncrementMinor,
  buyNowPriceMinor: lot.buyNowPriceMinor ?? null,
  highBidMinor: lot.highBidMinor,
  highBidderId: lot.highBidderId,
  winnerId: lot.winnerId,
  orderId: lot.orderId,
  version: lot.version,
  opensAt: lot.opensAt,
  closesAt: lot.closesAt,
  closedAt: lot.closedAt,
  extensionCount: lot.extensionCount,
  snapshot: lot.snapshot,
  // Migration 353 — only what the read stated, through the same schema
  // guard the reservation facts use: an unadmitted status is not evidence.
  // A URL rides only with the read that carried one; this map never pairs a
  // status with a URL the server did not state.
  clipEgressStatus: lotClipEgressStatus(lot.clipEgressStatus),
  clipUrl: typeof lot.clipUrl === 'string' && lot.clipUrl.length > 0 ? lot.clipUrl : null,
});

const mockLotAggregate = (
  sessionId: string,
  lotId: string,
  listingId: string,
  lotNumber: number,
  status: LotStatus,
  highBidMinor: number,
  startPriceMinor: number,
): LiveLotAggregate => ({
  id: lotId,
  sessionId,
  listingId,
  lotNumber,
  position: lotNumber,
  status,
  currency: 'GBP',
  startPriceMinor,
  reservePriceMinor: startPriceMinor,
  minIncrementMinor: 500,
  highBidMinor,
  highBidderId: status === 'sold' || status === 'open' || status === 'closing' ? 'me' : null,
  winnerId: status === 'sold' ? 'me' : null,
  orderId: null,
  version: 1,
  opensAt: status === 'open' || status === 'closing' || status === 'sold' || status === 'passed'
    ? new Date(Date.now() - 60000).toISOString()
    : null,
  closesAt: status === 'closing' ? new Date(Date.now() + 15000).toISOString() : null,
  closedAt: status === 'sold' || status === 'passed' || status === 'cancelled'
    ? new Date().toISOString()
    : null,
  extensionCount: 0,
  snapshot: {
    lotId,
    listingId,
    sellerId: 'me',
    title: `Lot ${lotNumber}`,
    description: null,
    condition: null,
    category: null,
    brand: null,
    size: null,
    priceGbp: startPriceMinor / 100,
    imageUrl: null,
    images: [],
  },
});

export async function scheduleLot(
  sessionId: string,
  params: {
    listingId: string;
    lotNumber: number;
    /** The queue slot this lot takes (schedule-time order). The engine's
     *  lot-list read orders by `position ASC, lot_number ASC`; a mid-stream
     *  add schedules the append slot so it never renumbers the lots already
     *  in the session — lot_number stays the identity the current-lot
     *  pointer and bid lotIds carry. Omitted → the schema default (0), the
     *  historical shape where lot_number alone decided the order. */
    position?: number;
    startPriceMinor?: number;
    reservePriceMinor?: number;
    /** Fixed buy-now price in minor units — omit for auction-only lots. */
    buyNowPriceMinor?: number;
  },
): Promise<LiveLotAggregate> {
  if (!LIVE_SHOPPING_DEMO_MODE) {
    const response = await fetchJson<BackendLotActionResponse>(
      `/streaming/sessions/${encodeURIComponent(sessionId)}/lots`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
      },
    );
    return mapBackendLotToAggregate(response.lot);
  }
  await delay(200);
  return mockLotAggregate(
    sessionId,
    `lot-${sessionId}-${params.lotNumber}`,
    params.listingId,
    params.lotNumber,
    'scheduled',
    0,
    params.startPriceMinor ?? 5000,
  );
}

export async function openLot(
  sessionId: string,
  lotId: string,
  options?: { durationSeconds?: number },
): Promise<LiveLotAggregate> {
  if (!LIVE_SHOPPING_DEMO_MODE) {
    const response = await fetchJson<BackendLotActionResponse>(
      `/streaming/sessions/${encodeURIComponent(sessionId)}/lots/${encodeURIComponent(lotId)}/open`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          options?.durationSeconds != null
            ? { durationSeconds: options.durationSeconds }
            : {},
        ),
      },
    );
    return mapBackendLotToAggregate(response.lot);
  }
  await delay(150);
  return mockLotAggregate(sessionId, lotId, 'listing-1', 1, 'open', 5000, 5000);
}

export async function closeLot(
  sessionId: string,
  lotId: string,
): Promise<LiveLotAggregate & { settlementStatus: LotSettlementStatus }> {
  if (!LIVE_SHOPPING_DEMO_MODE) {
    const response = await fetchJson<BackendLotActionResponse>(
      `/streaming/sessions/${encodeURIComponent(sessionId)}/lots/${encodeURIComponent(lotId)}/close`,
      { method: 'POST' },
    );
    return {
      ...mapBackendLotToAggregate(response.lot),
      settlementStatus: response.settlementStatus ?? 'none',
    };
  }
  await delay(200);
  return {
    ...mockLotAggregate(sessionId, lotId, 'listing-1', 1, 'sold', 9500, 5000),
    settlementStatus: 'none',
  };
}

export async function cancelLot(
  sessionId: string,
  lotId: string,
): Promise<LiveLotAggregate> {
  if (!LIVE_SHOPPING_DEMO_MODE) {
    const response = await fetchJson<BackendLotActionResponse>(
      `/streaming/sessions/${encodeURIComponent(sessionId)}/lots/${encodeURIComponent(lotId)}/cancel`,
      { method: 'POST' },
    );
    return mapBackendLotToAggregate(response.lot);
  }
  await delay(150);
  return mockLotAggregate(sessionId, lotId, 'listing-1', 1, 'cancelled', 0, 5000);
}

export async function fetchSessionLots(
  sessionId: string,
): Promise<{ lots: LiveLotAggregate[] }> {
  if (!LIVE_SHOPPING_DEMO_MODE) {
    const response = await fetchJson<BackendLotListResponse>(
      `/streaming/sessions/${encodeURIComponent(sessionId)}/lots`,
    );
    return { lots: (response.lots ?? []).map(mapBackendLotToAggregate) };
  }
  await delay(200);
  return {
    lots: [
      mockLotAggregate(sessionId, 'lot-1', 'l1', 1, 'open', 21000, 15000),
      mockLotAggregate(sessionId, 'lot-2', 'l6', 2, 'scheduled', 0, 6000),
      mockLotAggregate(sessionId, 'lot-3', 'l4', 3, 'scheduled', 0, 3000),
    ],
  };
}

export async function settleLot(
  sessionId: string,
  lotId: string,
): Promise<{
  orderId: string | null;
  reservationId: string | null;
  /** The hold the settlement created (or the one an earlier attempt created and
   *  this replay re-reads), stated by the server. Absent when the settlement
   *  produced no order, and demo mode never states one. */
  reservationStatus?: CheckoutReservationStatus | null;
  reservationExpiresAt?: string | null;
  reservationExpired?: boolean | null;
  status: LotSettlementStatus;
}> {
  if (!LIVE_SHOPPING_DEMO_MODE) {
    const response = await fetchJson<BackendSettleLotResponse>(
      `/streaming/sessions/${encodeURIComponent(sessionId)}/lots/${encodeURIComponent(lotId)}/settle`,
      { method: 'POST' },
    );
    // Backend contract: { ok, lot, order: {id}, checkout: {reservationId,
    // reservationStatus, expiresAt, expired?} }. An order id means settlement
    // created the order — 'order_created' is the honest status for the seller
    // panel, and the hold facts are what the winner's lot surface renders.
    return {
      orderId: response.order?.id ?? null,
      reservationId: response.checkout?.reservationId ?? null,
      reservationStatus: checkoutReservationStatus(response.checkout?.reservationStatus),
      reservationExpiresAt: readHoldDeadline(response.checkout?.expiresAt),
      reservationExpired:
        typeof response.checkout?.expired === 'boolean' ? response.checkout.expired : null,
      status: response.order?.id ? 'order_created' : 'none',
    };
  }
  await delay(300);
  return {
    orderId: `order-${lotId}-${Date.now()}`,
    reservationId: `rsv-${lotId}`,
    status: 'order_created',
  };
}
