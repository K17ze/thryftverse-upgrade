/**
 * Web feed service — mirrors frontend/src/services/feedApi.ts.
 * `/feed/home`, `/feed/discover`, `/feed/following`, `/feed/trending`
 * return `{ items, nextCursor }` where units are type-discriminated
 * envelopes (`{ type, rank, data }`; `/feed/discover` additionally stamps
 * `mediaAspectRatio` and an inspectable `decision` block).
 */

import { fetchJson } from '../http';
import {
  mapBackendListingToListing,
  mapBackendListings,
  type BackendListingRow,
} from '../mappers';
import type { Listing, Look, Moodboard, Poster } from '@/lib/contracts/domain';

/** The /feed/discover `decision` block — the composition serve's
 *  inspectable metadata (candidate source, deterministic score in
 *  [0, 1], and the reason codes the SlateOptimizer stamped on the unit). */
export interface FeedUnitDecision {
  /** Which candidate source produced this unit (e.g.
   *  'listing_recent_keyset', 'promotion_slot'). */
  source: string;
  score: number;
  reasonCodes: string[];
}

/**
 * Composition-serve attribution — the discover decision block normalised
 * to the shape FeedExplanationSheet and the feedback writes consume
 * (ServeItemMeta-compatible). Honest fields only: `model` stays empty —
 * no ranker ran — and `policy` is 'composed', not the bandit's
 * explore/exploit; `componentScores` is empty so the sheet renders the
 * real reason codes.
 */
export interface ComposedFeedMeta {
  score: number;
  model: string;
  policy: 'composed';
  position: number;
  reasonCodes: string[];
  componentScores: Record<string, number>;
}

export interface FeedUnit {
  kind: 'listing' | 'poster' | 'look' | 'moodboard';
  listing?: Listing;
  poster?: Poster;
  look?: Look;
  moodboard?: Moodboard;
  /** 1-based composed position when the serve stamps it
   *  (/feed/discover); absent on feeds that don't rank units. */
  rank?: number;
  decision?: FeedUnitDecision;
}

interface FeedRow {
  kind?: string;
  type?: string;
  entityType?: string;
  /** The wire envelope: `{id: 'listing:x', type, rank, data}` —
   *  `/feed/discover` uses `{id, type, rank, mediaAspectRatio, decision,
   *  data}`. `data` carries the entity payload in both; older flat rows
   *  put fields at top level — both unwrap to the same entity. */
  data?: Record<string, unknown> | null;
  rank?: number;
  decision?: {
    source?: unknown;
    score?: unknown;
    reasonCodes?: unknown;
  } | null;
  listing?: BackendListingRow | null;
  poster?: Poster | null;
  look?: Look | null;
  // flat listing rows — the feed may embed listing fields at top level
  id?: string;
  title?: string | null;
  [key: string]: unknown;
}

interface FeedResponse {
  ok?: boolean;
  items?: FeedRow[];
  nextCursor?: string | null;
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v : null;
}

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function mapFeedRow(row: FeedRow): FeedUnit | null {
  const kind = row.kind ?? row.type ?? row.entityType ?? 'listing';
  // The envelope's `data` is the entity — every /feed/home and
  // /feed/discover row wraps its payload there. Reading `row.listing`/
  // `row.look` off the envelope returned null for every unit and
  // silently emptied the live feed.
  const data = (row.data ?? row) as Record<string, unknown>;
  const rank = num(row.rank) ?? undefined;
  const decision: FeedUnitDecision | undefined =
    row.decision && typeof row.decision === 'object'
      ? {
          source: str(row.decision.source) ?? '',
          score: num(row.decision.score) ?? 0,
          reasonCodes: Array.isArray(row.decision.reasonCodes)
            ? (row.decision.reasonCodes.filter(
                (c): c is string => typeof c === 'string',
              ) as string[])
            : [],
        }
      : undefined;
  if (kind === 'listing') {
    const listing = mapBackendListingToListing(
      (row.listing ?? data) as unknown as BackendListingRow,
    );
    return listing ? { kind: 'listing', listing, rank, decision } : null;
  }
  if (kind === 'poster') {
    const src = (row.poster ?? data) as Record<string, unknown>;
    // `posters` is the frames table — `storyId` is the id the poster
    // viewer route resolves; without it the tile has nowhere to go.
    const storyId = str(src.storyId) ?? str(src.story_id) ?? str(src.id);
    const coverUri = str(src.mediaUrl) ?? str(src.coverUri);
    if (!storyId || !coverUri) return null;
    const poster: Poster = {
      id: storyId,
      authorId: str(src.creatorId) ?? str(src.authorId) ?? '',
      coverUri,
      // Authored crop ratio + natural dims — the serve projects these on
      // the unit payload (or the envelope's mediaAspectRatio) when it has
      // them; absent stays absent, never a placeholder number.
      aspectRatio:
        num(src.aspectRatio) ?? num(src.aspect_ratio) ?? num(src.mediaAspectRatio) ?? num(row.mediaAspectRatio),
      coverWidth: num(src.coverWidth) ?? num(src.cover_width) ?? num(src.mediaWidth) ?? num(src.media_width),
      coverHeight: num(src.coverHeight) ?? num(src.cover_height) ?? num(src.mediaHeight) ?? num(src.media_height),
      caption: str(src.caption),
      createdAt: str(src.createdAt) ?? undefined,
      authorUsername: str(src.creatorUsername),
      authorAvatar: str(src.creatorAvatarUrl),
    };
    return { kind: 'poster', poster, rank, decision };
  }
  if (kind === 'look') {
    const src = (row.look ?? data) as Record<string, unknown>;
    const id = str(src.id);
    const coverImageUri = str(src.mediaUrl) ?? str(src.coverImageUri);
    if (!id || !coverImageUri) return null;
    const look: Look = {
      id,
      creatorId: str(src.creatorId) ?? '',
      coverImageUri,
      coverAspectRatio:
        num(src.coverAspectRatio) ?? num(src.cover_aspect_ratio) ?? num(src.mediaAspectRatio) ?? num(row.mediaAspectRatio),
      coverWidth: num(src.coverWidth) ?? num(src.cover_width) ?? num(src.mediaWidth) ?? num(src.media_width),
      coverHeight: num(src.coverHeight) ?? num(src.cover_height) ?? num(src.mediaHeight) ?? num(src.media_height),
      title: str(src.title),
      itemIds: Array.isArray(src.itemIds) ? (src.itemIds as string[]) : [],
      createdAt: str(src.createdAt) ?? undefined,
      creatorUsername: str(src.creatorUsername),
      creatorAvatar: str(src.creatorAvatarUrl),
    };
    return { kind: 'look', look, rank, decision };
  }
  if (kind === 'moodboard') {
    // /feed/discover is the only feed that composes moodboards — the
    // MoodboardSummary payload maps onto the domain board the tile unit
    // consumes (`aspectRatio` stays null: the serve emits a 1.0
    // placeholder, not measured geometry).
    const src = (row.moodboard ?? data) as Record<string, unknown>;
    const id = str(src.id);
    const coverUri = str(src.coverImageUrl) ?? str(src.coverUri);
    if (!id || !coverUri) return null;
    const moodboard: Moodboard = {
      id,
      ownerId: str(src.creatorId) ?? str(src.ownerId) ?? '',
      title: str(src.title) ?? '',
      description: str(src.description),
      coverUri,
      curator: str(src.creatorUsername) ?? str(src.curator),
      curatorAvatar: str(src.creatorAvatarUrl) ?? str(src.curatorAvatar),
      aspectRatio: null,
      // Natural cover dims thread when the payload measures them — the
      // serve's 1.0 aspectRatio stays unread for the same honesty reason.
      coverWidth: num(src.coverWidth) ?? num(src.cover_width) ?? num(src.mediaWidth) ?? num(src.media_width),
      coverHeight: num(src.coverHeight) ?? num(src.cover_height) ?? num(src.mediaHeight) ?? num(src.media_height),
      itemCount: num(src.itemCount),
      createdAt: str(src.createdAt) ?? undefined,
      updatedAt: str(src.updatedAt) ?? undefined,
    };
    return { kind: 'moodboard', moodboard, rank, decision };
  }
  return null;
}

export interface FeedPage {
  units: FeedUnit[];
  listings: Listing[];
  nextCursor: string | null;
  /** listingId → composition meta, present only when the serve stamped a
   *  decision block (/feed/discover). Feeds the "Why am I seeing this?"
   *  sheet — empty for surfaces whose backend doesn't compose. */
  metaByListing: Record<string, ComposedFeedMeta>;
}

async function fetchFeed(path: string, signal?: AbortSignal, params?: { cursor?: string; limit?: number }): Promise<FeedPage> {
  const usp = new URLSearchParams();
  if (params?.cursor) usp.set('cursor', params.cursor);
  if (params?.limit) usp.set('limit', String(params.limit));
  const qs = usp.toString() ? `?${usp.toString()}` : '';
  const payload = await fetchJson<FeedResponse>(`${path}${qs}`, undefined, { signal });
  const units = (payload.items ?? [])
    .map(mapFeedRow)
    .filter((u): u is FeedUnit => u !== null);
  const metaByListing: Record<string, ComposedFeedMeta> = {};
  units.forEach((u, index) => {
    if (u.kind !== 'listing' || !u.listing || !u.decision) return;
    metaByListing[u.listing.id] = {
      score: u.decision.score,
      model: '',
      policy: 'composed',
      position: u.rank ?? index + 1,
      reasonCodes: u.decision.reasonCodes,
      componentScores: {},
    };
  });
  return {
    units,
    listings: units.filter((u): u is FeedUnit & { listing: Listing } => u.kind === 'listing' && !!u.listing).map((u) => u.listing),
    nextCursor: payload.nextCursor ?? null,
    metaByListing,
  };
}

export function fetchHomeFeed(signal?: AbortSignal, params?: { cursor?: string; limit?: number }) {
  return fetchFeed('/feed/home', signal, params);
}

/** GET /feed/discover — the SlateOptimizer-composed discovery serve:
 *  heterogeneous typed units (listings, looks, posters, moodboards)
 *  under max-3-consecutive-type / 30%-seller-cap / freshness-floor
 *  constraints, each carrying an inspectable decision block. */
export function fetchDiscoverFeed(signal?: AbortSignal, params?: { cursor?: string; limit?: number }) {
  return fetchFeed('/feed/discover', signal, params);
}

export function fetchTrendingFeed(signal?: AbortSignal, params?: { cursor?: string; limit?: number }) {
  return fetchFeed('/feed/trending', signal, params);
}

export function fetchFollowingFeed(signal?: AbortSignal, params?: { cursor?: string; limit?: number }) {
  return fetchFeed('/feed/following', signal, params);
}

interface ListingFeedResponse {
  ok?: boolean;
  items?: BackendListingRow[];
  nextCursor?: string | null;
}

/**
 * GET /feed/following/listings — the authoritative Following surface:
 * one query joining user_follows → listings, full listing rows with
 * media + seller context, keyset cursor. Replaces the client-side
 * "filter the for-you units by followed ids" approximation, which could
 * only ever show followed sellers the recommendation serve happened to
 * include. Auth-gated — a 401 propagates to the caller's error state.
 */
export async function fetchFollowingListings(
  signal?: AbortSignal,
  params?: { cursor?: string; limit?: number },
): Promise<{ items: Listing[]; nextCursor: string | null }> {
  const usp = new URLSearchParams();
  if (params?.cursor) usp.set('cursor', params.cursor);
  if (params?.limit) usp.set('limit', String(params.limit));
  const qs = usp.toString() ? `?${usp.toString()}` : '';
  const payload = await fetchJson<ListingFeedResponse>(`/feed/following/listings${qs}`, undefined, { signal });
  return {
    items: mapBackendListings(payload.items ?? []),
    nextCursor: payload.nextCursor ?? null,
  };
}
