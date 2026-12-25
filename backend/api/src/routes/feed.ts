import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import {
  loadListingMedia,
  listingImageUrls,
  listingMediaImageUrl,
  type ListingMediaItem,
} from '../lib/media/listingMediaProjection.js';
import {
  composeDiscoveryPage,
  scoreDiscoverListingCandidate,
} from '../lib/discoveryComposition.js';
import { feedDiversity } from '../lib/feedDiversity.js';
import { publishedReviewJoinSql } from '../lib/listingChatCardFacts.js';
import {
  blendPromotedIntoResultsWithServed,
  fetchPromotedListingsForQuery,
  recordPromotionImpressions,
  PROMOTED_DISCLOSURE,
  PROMOTED_REASON_CODE,
  type PromotedListingPlacement,
} from '../lib/promotionServing.js';
import {
  reachExcludedSql,
  reachJoinSql,
  reachRankMultiplierExpr,
} from '../lib/sellerReach.js';
import {
  fetchActiveBumpUnits,
  getActiveBumpsForListings,
  settleBumpLifecycle,
  type ListingBumpRow,
} from '../lib/listingBumps.js';
import { loadWishlistLikeCounts } from '../lib/wishlistLikeCounts.js';
import {
  listingImagePlaceholderByUrlSql,
  mediaAssetPlaceholderByIdSql,
  mediaAssetPlaceholderByUrlSql,
  projectMediaPlaceholder,
  type MediaPlaceholderSource,
} from '../lib/media/mediaPlaceholder.js';
// The look-visibility SQL mirror is owned by the looks routes (which import
// the private-profile policy from users.ts). Feed queries that select looks
// must reuse it — a feed is the widest back door around a private profile,
// so every looks selection here carries the same viewer-scoped gate. The
// moodboard selection carries the same policy's owner-gate leg (a private
// profile hides Boards exactly as it hides Looks).
import { lookVisibilityConditionSql } from './looks.js';
import { privateProfileGateConditionSql } from '../lib/socialPrivacyGate.js';
import { categoryFacetVocabulary } from '../lib/taxonomyValidation.js';
import { calculatePlatformChargeGbp } from '../lib/orderPricing.js';

type FeedRouteDependencies = {
  app: FastifyInstance;
  db: Pool;
  /** Read-replica pool (falls back to primary when no replica is configured). */
  readDb: Pool;
};

// ──────────────────────────────────────────────────────────────────────────
// Heterogeneous discovery contract (§4.6)
//
// A single decision owner for the discovery surface. Unlike /feed/home which
// merges listings/posters/looks chronologically with no composition owner,
// /feed/discover ranks mixed content types through a deterministic,
// inspectable composition pass. The contract is type-discriminated so the
// client can size cells before media loads and render type-specific UIs.
// ──────────────────────────────────────────────────────────────────────────

/** Type-specific summary payloads the client needs to render a unit. */
export type ListingSummary = {
  id: string;
  sellerId: string;
  title: string;
  description: string;
  priceGbp: number;
  /**
   * Platform buyer-protection fee at this price — the SAME derivation
   * GET /listings and /search/listings emit (lib/orderPricing.ts's
   * calculatePlatformChargeGbp), so the feed tile's fee-inclusive caption,
   * the PDP commerce block and the checkout quote can never disagree.
   * Server-computed only; clients never derive a rate client-side.
   */
  buyerProtectionFeeGbp?: number;
  imageUrl: string | null;
  images: string[];
  /** Canonical media records — derivatives, blurhash/LQIP, focal point. */
  media: ListingMediaItem[];
  status: string;
  category: string | null;
  brand: string | null;
  size: string | null;
  condition: string | null;
  originalPriceGbp: number | null;
  createdAt: string;
  /**
   * Live-auction market state + declared postage posture — the same
   * projection GET /listings and /search/listings emit. NULL legs mean
   * "no live auction / undeclared", never zero; the web tile simply
   * doesn't render them.
   */
  auctionEndsAt?: string | null;
  bidCount?: number | null;
  currentBidGbp?: number | null;
  shippingMethod?: string | null;
  shippingPayer?: string | null;
  /** Seller-declared postage cost (migration 424) — GBP minor units.
   *  Absent/NULL = undeclared: the tile states posture only, never a figure. */
  shippingCostMinor?: number | null;
  /**
   * Wishlist ("like") count — the tile's social-proof signal. A real integer:
   * 0 is a true zero (no likes yet). Emitted by every discovery wire so the
   * tile can show demand; absent only on wires that predate this projection,
   * never fabricated.
   */
  likes?: number;
  /**
   * Paid-placement disclosure — present only on units blended from an
   * active, billed promotion. Server-stamped; clients render the
   * `disclosure` label verbatim and never infer sponsorship themselves.
   */
  promoted?: boolean;
  disclosure?: typeof PROMOTED_DISCLOSURE;
  /** Present on promoted units only — the client posts it to /promotions/:id/click on tap-through. */
  promotionId?: string;
  /**
   * Bump marker (migration 423) — present only when the listing carries an
   * active, paid bump. Server-stamped from the bump row; clients render the
   * "Bumped" marker verbatim and never infer it. `bumpedUntil` is the ISO
   * expiry — the marker dies with the row, fail-closed.
   */
  bumped?: boolean;
  bumpedUntil?: string | null;
};

export type LookSummary = {
  id: string;
  creatorId: string;
  title: string;
  mediaUrl: string;
  /** LQIP contract for the cover media — all null when the bound asset
   *  hasn't produced a placeholder (fail-closed, never fabricated). */
  blurhash: string | null;
  lqip: string | null;
  focalPoint: { x: number; y: number } | null;
  createdAt: string;
};

export type PosterSummary = {
  id: string;
  /**
   * `posters` is the FRAMES table — `story_id` (migration 040, backfilled
   * so legacy rows group under their own id) is the id
   * /poster-stories/:storyId resolves. Emitting the frame id alone left
   * every feed poster tap unroutable — same contract as /feed/home.
   */
  storyId: string;
  creatorId: string;
  mediaUrl: string;
  caption: string;
  /** LQIP contract for the cover frame — all null when the frame has no
   *  bound media asset placeholder. */
  blurhash: string | null;
  lqip: string | null;
  focalPoint: { x: number; y: number } | null;
  createdAt: string;
};

export type MoodboardSummary = {
  id: string;
  creatorId: string;
  title: string;
  description: string;
  coverImageUrl: string;
  /** LQIP contract for coverImageUrl — resolved through the asset that
   *  produced the cover URL (or its legacy listing_images row); all null
   *  when the cover predates the pipeline. */
  coverBlurhash: string | null;
  coverLqip: string | null;
  coverFocalPoint: { x: number; y: number } | null;
  theme: string;
  itemCount: number;
  createdAt: string;
  updatedAt: string;
};

export type DiscoveryUnitType = 'listing' | 'look' | 'poster' | 'moodboard';

export type DiscoveryUnit = {
  type: DiscoveryUnitType;
  id: string;
  rank: number;
  /** Intrinsic width / height — lets the client reserve cell space before media loads. */
  mediaAspectRatio: number;
  decision: {
    /** Which candidate source produced this unit. */
    source: string;
    /** Composition score in [0, 1] — deterministic, not an ML confidence. */
    score: number;
    /** Inspectable reason codes explaining why the unit placed where it did. */
    reasonCodes: string[];
  };
  data: ListingSummary | LookSummary | PosterSummary | MoodboardSummary;
};

export type DiscoverResponse = {
  items: DiscoveryUnit[];
  nextCursor: string | null;
};

const followingQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().optional(),
});

const homeQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().optional(),
});

const trendingQuerySchema = z.object({
  window: z.enum(['24h', '7d', '30d']).default('24h'),
  category: z.string().max(64).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

const discoverQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(60).default(20),
  cursor: z.string().optional(),
});

// ── Promoted ("Sponsored") slots ────────────────────────────────────────────
// Flat-fee paid placements (migration 301). `blendPromotedIntoResults`
// interleaves them at a fixed rate without touching organic order, stamping
// promoted+disclosure on each paid unit. Eligibility, lazy daily-fee
// settlement and the fail-closed "no charge → no impressions" rule live in
// lib/promotionServing.ts. Promotions are strictly additive: any failure in
// the promoted path is logged and the organic feed is returned unchanged.

/** Builds the ListingSummary payload for a promoted placement. */
function toPromotedListingSummary(
  placement: PromotedListingPlacement,
  mediaItems: ListingMediaItem[]
): ListingSummary {
  const row = placement.listing;
  return {
    id: row.id,
    sellerId: row.seller_id,
    title: row.title,
    description: row.description ?? '',
    priceGbp: Number(row.price_gbp),
    buyerProtectionFeeGbp: calculatePlatformChargeGbp(Number(row.price_gbp)),
    imageUrl: listingImageUrls(mediaItems, row.image_url)[0] ?? row.image_url,
    images: listingImageUrls(mediaItems, row.image_url),
    media: mediaItems,
    status: row.status,
    category: row.category,
    brand: row.brand,
    size: row.size,
    condition: row.condition,
    originalPriceGbp:
      row.original_price_gbp === null ? null : Number(row.original_price_gbp),
    createdAt: row.created_at,
    auctionEndsAt: row.auction_ends_at ?? null,
    bidCount: row.auction_bid_count ?? null,
    currentBidGbp:
      row.auction_current_bid_gbp == null
        ? null
        : Number(row.auction_current_bid_gbp),
    shippingMethod: row.shipping_method ?? null,
    shippingPayer: row.shipping_payer ?? null,
    promoted: true,
    disclosure: PROMOTED_DISCLOSURE,
    promotionId: placement.promotionId,
  };
}

/**
 * Fetches billed promoted placements, excluding listings already present in
 * the organic page (a listing never occupies two slots at once), loads their
 * media, and returns placements ready to wrap as feed units.
 */
async function fetchPromotedPlacements(
  db: Pool,
  readDb: Pool,
  viewerId: string | null,
  organicListingIds: Set<string>,
  limit: number
): Promise<{ placement: PromotedListingPlacement; data: ListingSummary }[]> {
  const placements = (await fetchPromotedListingsForQuery(db, {
    viewerId,
    limit,
  })).filter((p) => !organicListingIds.has(p.listing.id));

  if (placements.length === 0) return [];

  const mediaByListing = await loadListingMedia(
    readDb,
    placements.map((p) => p.listing.id)
  );
  // Sponsored units carry the same tile social proof as organic ones — one
  // batched like-count read for the whole placement set (GAP-SOCIAL-01).
  const likeCounts = await loadWishlistLikeCounts(
    readDb,
    placements.map((p) => p.listing.id)
  );
  const bumpsByPlacement = await getActiveBumpsForListings(
    readDb,
    placements.map((p) => p.listing.id)
  );
  return placements.map((placement) => ({
    placement,
    data: {
      ...toPromotedListingSummary(
        placement,
        mediaByListing.get(placement.listing.id) ?? []
      ),
      likes: likeCounts.get(placement.listing.id) ?? 0,
      // Sponsored units carry the same server-truth bump marker as organic
      // ones (the search wire stamps its sponsored slots identically) — one
      // batched read over the placement set. No bump row means no marker.
      bumped: bumpsByPlacement.has(placement.listing.id) ? true : undefined,
      bumpedUntil: bumpsByPlacement.get(placement.listing.id)?.expires_at ?? null,
    },
  }));
}

/**
 * Creator/seller identity decoration — one batched users lookup applied to
 * a composed feed page: listing data gains a `seller` block (the tile's
 * seller row), creator content gains `creatorUsername`/`creatorAvatarUrl`.
 * Discovery is people-led — an anonymous tile can't carry "shop this
 * person". Shared by /feed/home and /feed/discover; fail-open: the caller
 * logs and leaves identity null rather than failing the feed.
 */
async function decorateFeedIdentity(
  readDb: Pool,
  items: Array<{ type: string; data: Record<string, unknown> }>
): Promise<void> {
  const identityIds = new Set<string>();
  for (const unit of items) {
    const data = unit.data;
    if (typeof data.sellerId === 'string') identityIds.add(data.sellerId);
    if (typeof data.creatorId === 'string') identityIds.add(data.creatorId);
  }
  if (identityIds.size === 0) return;

  const usersResult = await readDb.query<{
    id: string;
    username: string | null;
    avatar_url: string | null;
    /** Published-review standing from the SAME aggregate the cards project. */
    seller_rating: string | number | null;
    seller_review_count: string | null;
  }>(
    // Column is `avatar` (migration 033), not avatar_url — alias keeps the
    // response-shape name. The old column name 42703'd and the fail-open
    // caller hid it, so live feeds silently shipped seller-less tiles.
    //
    // The standing rides in the same batched read. The local/offline listing
    // snapshot is what the filter sheet counts, so a snapshot without ratings made
    // a "seller rating" floor preview 0 matches while the real backend page had
    // plenty. One lateral per statement, built from the shared published-review
    // pieces so the rule cannot drift from the cards.
    `SELECT u.id, u.username, u.avatar AS avatar_url,
            seller_reviews.avg_rating AS seller_rating,
            seller_reviews.review_count AS seller_review_count
       FROM users u
       ${publishedReviewJoinSql('u.id')}
      WHERE u.id = ANY($1)`,
    [Array.from(identityIds)]
  );
  const byId = new Map(usersResult.rows.map((u) => [u.id, u]));
  for (const unit of items) {
    const data = unit.data;
    if (unit.type === 'listing' && typeof data.sellerId === 'string') {
      const u = byId.get(data.sellerId);
      if (u) {
        data.seller = {
          id: u.id,
          username: u.username,
          avatar: u.avatar_url,
          // Same mapping the listing routes use: one-decimal published average,
          // null (never 0.0) when the seller has no scored review.
          rating:
            u.seller_rating == null ? null : Math.round(Number(u.seller_rating) * 10) / 10,
          reviewCount: Number(u.seller_review_count ?? 0),
        };
      }
    } else if (typeof data.creatorId === 'string') {
      const u = byId.get(data.creatorId);
      if (u) {
        data.creatorUsername = u.username;
        data.creatorAvatarUrl = u.avatar_url;
      }
    }
  }
}

/**
 * Register feed routes on the Fastify instance:
 *   GET /feed/looks      — published looks feed (public)
 *   GET /feed/home       — mixed listings/posters/looks home feed (public)
 *   GET /feed/trending   — trending listings by engagement velocity (public)
 *   GET /feed/following  — social activity feed from followed users (auth)
 *   GET /feed/following/listings — listings from followed sellers, joined and
 *     keyset-paged on (created_at, id) (auth) — the Home "Following" tab
 *   GET /feed/discover   — heterogeneous discovery feed with constrained composition (public)
 */
export const registerFeedRoutes = ({ app, db, readDb }: FeedRouteDependencies): void => {
  app.get('/feed/looks', async (request, reply) => {
    try {
    const now = Date.now();

    // Viewer-scoped visibility: the same SQL mirror GET /looks uses, so
    // followers-tier and private-tier looks — and any private-profile
    // creator's looks — cannot reach a feed through the back door. Public
    // route with optional auth: anonymous callers get the anonymous leg
    // (public looks of public profiles only).
    const feedLooksViewerId = request.authUser?.userId ?? null;
    const feedLooksParams: unknown[] = feedLooksViewerId ? [feedLooksViewerId] : [];
    const feedLooksVisibility = lookVisibilityConditionSql(
      feedLooksViewerId ? feedLooksParams.length : null
    );

    const realLooksResult = await db.query<{
      id: string;
      creator_id: string;
      title: string;
      media_url: string;
      cover_media: MediaPlaceholderSource | null;
      created_at: string;
    }>(
      `
        SELECT l.id, l.creator_id, l.title,
               COALESCE(l.poster_url, l.media_url) AS media_url,
               ${mediaAssetPlaceholderByIdSql('l.media_asset_id')} AS cover_media,
               l.created_at
        FROM looks l
        LEFT JOIN users u ON u.id = l.creator_id
        WHERE l.status = 'published'
          AND ${feedLooksVisibility}
        ORDER BY l.created_at DESC
        LIMIT 12
      `,
      feedLooksParams
    );

    const realLooks = realLooksResult.rows.map((row, idx) => {
      const createdAtMs = new Date(row.created_at).getTime();
      const ageHours = Math.max(1, Math.floor((now - createdAtMs) / (60 * 60 * 1000)));
      const timeAgo = ageHours < 24 ? `${ageHours}h ago` : `${Math.floor(ageHours / 24)}d ago`;
      return {
        id: row.id,
        rank: idx + 1,
        creator: {
          id: row.creator_id,
          name: row.creator_id,
          avatar: '',
          isVerified: false,
        },
        title: row.title,
        description: '',
        coverImage: row.media_url,
        ...projectMediaPlaceholder(row.cover_media),
        items: [] as Array<{ id: string; label: string }>,
        likes: 0,
        comments: 0,
        timeAgo,
      };
    });

    return {
      items: realLooks.sort((a, b) => a.rank - b.rank),
    };
    } catch (err) {
      request.log.error({ err }, 'GET /feed/looks failed');
      reply.code(500);
      return { ok: false, error: 'Failed to fetch looks feed' };
    }
  });

  app.get('/feed/home', async (request, reply) => {
    try {
    const { limit, cursor } = homeQuerySchema.parse(request.query ?? {});

    const viewerUserId = request.authUser?.userId ?? null;
    // Each source query carries its own parameter list: the listings query
    // binds cursor + viewer + limit, posters bind only cursor + limit, and
    // looks bind cursor + (viewer for the visibility gate) + limit. Sharing
    // one array would leave unreferenced $N slots Postgres cannot type
    // (42P18) — and the listings-qualified cursor clause is invalid in the
    // posters/looks FROM scope.
    const listingsParams: unknown[] = cursor ? [cursor] : [];
    const listingsCursorClause = cursor ? `AND listings.created_at < $1::timestamptz` : '';
    // Cursor parameters bind as text (the wire carries ISO strings); every
    // timestamptz comparison below casts the bound value explicitly. Without
    // the cast Postgres rejects `timestamptz < text` (42883) and the whole
    // page 500s — the mobile home's second-page fetch hit exactly this.
    // Bidirectional block exclusion in-SQL (not post-LIMIT, which would
    // shrink pages): hide listings from sellers the viewer blocked AND
    // from sellers who blocked the viewer.
    let blockedClause = '';
    if (viewerUserId) {
      listingsParams.push(viewerUserId);
      const viewerSlot = `$${listingsParams.length}`;
      blockedClause = `
        AND NOT EXISTS (
          SELECT 1 FROM user_blocks
          WHERE (blocker_id = ${viewerSlot} AND blocked_id = listings.seller_id)
             OR (blocked_id = ${viewerSlot} AND blocker_id = listings.seller_id)
        )`;
    }
    // Feed tuning (migration 427) — the viewer's category/brand mutes, in the
    // same in-SQL exclusion shape as the block clause (never post-LIMIT). One
    // batched read per page; a viewer with no mutes (or a guest) adds nothing
    // to the query. Lowercased arrays against lowercased columns mirror the
    // case-insensitive dedupe the mute route owns.
    let feedMutesClause = '';
    if (viewerUserId) {
      const mutesResult = await readDb.query<{ kind: string; value: string }>(
        `SELECT kind, value FROM feed_mutes WHERE user_id = $1`,
        [viewerUserId],
      );
      const mutedCategories = mutesResult.rows
        .filter((m) => m.kind === 'category')
        .map((m) => m.value.trim().toLowerCase());
      const mutedBrands = mutesResult.rows
        .filter((m) => m.kind === 'brand')
        .map((m) => m.value.trim().toLowerCase());
      const predicates: string[] = [];
      if (mutedCategories.length > 0) {
        listingsParams.push(mutedCategories);
        predicates.push(
          `(listings.category IS NULL OR NOT (lower(listings.category) = ANY($${listingsParams.length}::text[])))`,
        );
      }
      if (mutedBrands.length > 0) {
        listingsParams.push(mutedBrands);
        predicates.push(
          `(listings.brand IS NULL OR NOT (lower(listings.brand) = ANY($${listingsParams.length}::text[])))`,
        );
      }
      if (predicates.length > 0) {
        feedMutesClause = `\n          AND ${predicates.join('\n          AND ')}`;
      }
    }
    listingsParams.push(limit);
    const listingsLimitSlot = `$${listingsParams.length}`;

    const tailParams: unknown[] = cursor ? [cursor] : [];
    // The cursor binds as slot $1 (tailParams = [cursor, limit]). Cast $1 — never
    // the LIMIT slot: a cast on $2 would type `LIMIT $2` as timestamptz and
    // Postgres rejects `LIMIT <timestamptz>` (42804).
    const postersCursorClause = cursor ? `AND posters.created_at < $1::timestamptz` : '';
    tailParams.push(limit);
    const tailLimitSlot = `$${tailParams.length}`;

    // Looks bind their own list: cursor, then the viewer slot for the
    // visibility mirror, then the limit.
    const looksParams: unknown[] = cursor ? [cursor] : [];
    // looksParams = [cursor, viewer?, limit] — the cursor is ALWAYS slot $1 here,
    // regardless of how many slots follow. Cast $1, never the LIMIT slot.
    const looksCursorClause = cursor ? `AND l.created_at < $1::timestamptz` : '';
    let looksViewerParam: number | null = null;
    if (viewerUserId) {
      looksParams.push(viewerUserId);
      looksViewerParam = looksParams.length;
    }
    looksParams.push(limit);
    const looksLimitSlot = `$${looksParams.length}`;

    const listingsResult = await readDb.query<{
      id: string;
      seller_id: string;
      title: string;
      description: string;
      price_gbp: number | string;
      image_url: string | null;
      status: string;
      category: string | null;
      brand: string | null;
      size: string | null;
      condition: string | null;
      original_price_gbp: number | string | null;
      shipping_method: string | null;
      shipping_payer: string | null;
      shipping_cost_minor: number | null;
      created_at: string;
      auction_ends_at: string | null;
      auction_bid_count: number | null;
      auction_current_bid_gbp: number | string | null;
    }>(
      `
        SELECT listings.id, listings.seller_id, listings.title, listings.description,
          listings.price_gbp, listings.image_url, listings.status, listings.category,
          listings.brand, listings.size, listings.condition, listings.original_price_gbp,
          listings.shipping_method, listings.shipping_payer, listings.shipping_cost_minor,
          listings.created_at,
          live_a.ends_at AS auction_ends_at,
          live_a.bid_count AS auction_bid_count,
          live_a.current_bid_gbp AS auction_current_bid_gbp
        FROM listings
        LEFT JOIN auctions live_a ON live_a.listing_id = listings.id AND live_a.status = 'live'
        ${reachJoinSql('reach_u', 'listings.seller_id')}
        WHERE listings.status = 'active'
          ${reachExcludedSql('reach_u')}
          ${blockedClause}
          ${feedMutesClause}
          ${listingsCursorClause}
        ORDER BY listings.created_at DESC
        LIMIT ${listingsLimitSlot}
      `,
      listingsParams
    );

    const listingIds = listingsResult.rows.map((r) => r.id);
    const mediaByListing = await loadListingMedia(readDb, listingIds);

    const imagesByListing = new Map<string, string[]>();
    for (const [listingRowId, mediaItems] of mediaByListing) {
      imagesByListing.set(listingRowId, mediaItems.map(listingMediaImageUrl));
    }

    // Tile social proof (GAP-SOCIAL-01): the like counts this wire used to
    // omit. One batched read for the whole page; a listing with no likes
    // simply emits 0, never a fabricated figure.
    const likeCounts = await loadWishlistLikeCounts(readDb, listingIds);

    // Server-truth bump marker (migration 423): a bumped listing that
    // already sits on the organic page must carry the same "Bumped" marker
    // as a prepended bump unit — the search wire stamps its organic rows
    // identically. Batched read; no row means no marker, never inferred.
    const bumpsByListing = await getActiveBumpsForListings(readDb, listingIds);

    const postersResult = await readDb.query<{
      id: string;
      story_id: string | null;
      creator_id: string;
      media_url: string;
      caption: string;
      frame_media: MediaPlaceholderSource | null;
      created_at: string;
    }>(
      `
        SELECT id, story_id, creator_id,
               COALESCE(poster_url, media_url) AS media_url,
               caption,
               ${mediaAssetPlaceholderByIdSql('posters.media_asset_id')} AS frame_media,
               created_at
        FROM posters
        WHERE status = 'published'
          ${postersCursorClause}
        ORDER BY created_at DESC
        LIMIT ${tailLimitSlot}
      `,
      tailParams
    );

    const looksResult = await readDb.query<{
      id: string;
      creator_id: string;
      title: string;
      media_url: string;
      cover_media: MediaPlaceholderSource | null;
      created_at: string;
    }>(
      `
        SELECT l.id, l.creator_id, l.title,
               COALESCE(l.poster_url, l.media_url) AS media_url,
               ${mediaAssetPlaceholderByIdSql('l.media_asset_id')} AS cover_media,
               l.created_at
        FROM looks l
        LEFT JOIN users u ON u.id = l.creator_id
        WHERE l.status = 'published'
          AND ${lookVisibilityConditionSql(looksViewerParam)}
          ${looksCursorClause}
        ORDER BY l.created_at DESC
        LIMIT ${looksLimitSlot}
      `,
      looksParams
    );

    type HomeFeedItemType = 'listing' | 'poster' | 'look';
    type RankedHomeFeedEntry = {
      type: HomeFeedItemType;
      createdAt: string;
      data: Record<string, unknown>;
    };

    const entries: RankedHomeFeedEntry[] = [
      ...listingsResult.rows.map((row) => ({
        type: 'listing' as const,
        createdAt: row.created_at,
        data: {
          id: row.id,
          sellerId: row.seller_id,
          title: row.title,
          description: row.description,
          priceGbp: Number(row.price_gbp),
          buyerProtectionFeeGbp: calculatePlatformChargeGbp(Number(row.price_gbp)),
          imageUrl: listingImageUrls(mediaByListing.get(row.id), row.image_url)[0] ?? row.image_url,
          images: imagesByListing.get(row.id) ?? (row.image_url ? [row.image_url] : []),
          media: mediaByListing.get(row.id) ?? [],
          status: row.status,
          category: row.category,
          brand: row.brand,
          size: row.size,
          condition: row.condition,
          originalPriceGbp: row.original_price_gbp === null ? null : Number(row.original_price_gbp),
          createdAt: row.created_at,
          auctionEndsAt: row.auction_ends_at,
          bidCount: row.auction_bid_count,
          currentBidGbp:
            row.auction_current_bid_gbp === null
              ? null
              : Number(row.auction_current_bid_gbp),
          shippingMethod: row.shipping_method,
          shippingPayer: row.shipping_payer,
          shippingCostMinor: row.shipping_cost_minor,
          likes: likeCounts.get(row.id) ?? 0,
          bumped: bumpsByListing.has(row.id) ? true : undefined,
          bumpedUntil: bumpsByListing.get(row.id)?.expires_at ?? null,
        },
      })),
      ...postersResult.rows.map((row) => ({
        type: 'poster' as const,
        createdAt: row.created_at,
        data: {
          id: row.id,
          // `posters` is the FRAMES table — `story_id` (migration 040,
          // backfilled so legacy rows group under their own id) is the
          // id /poster-stories/:storyId resolves. Emitting the frame id
          // alone left every feed poster tap unroutable.
          storyId: row.story_id ?? row.id,
          creatorId: row.creator_id,
          mediaUrl: row.media_url,
          caption: row.caption,
          ...projectMediaPlaceholder(row.frame_media),
          createdAt: row.created_at,
        },
      })),
      ...looksResult.rows.map((row) => ({
        type: 'look' as const,
        createdAt: row.created_at,
        data: {
          id: row.id,
          creatorId: row.creator_id,
          title: row.title,
          mediaUrl: row.media_url,
          ...projectMediaPlaceholder(row.cover_media),
          createdAt: row.created_at,
        },
      })),
    ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const sliced = entries.slice(0, limit);
    // A source that returned its full LIMIT may still have more rows.
    // `entries.length > limit` alone ends the feed at exactly `limit`
    // organic items whenever the other sources are empty — a saturated
    // listings source with dozens of unserved rows would report
    // nextCursor null and the client would stop paging a live feed.
    const sourcesSaturated =
      listingsResult.rows.length >= limit ||
      postersResult.rows.length >= limit ||
      looksResult.rows.length >= limit;
    const nextCursor =
      entries.length > limit || sourcesSaturated
        ? sliced[sliced.length - 1]?.createdAt ?? null
        : null;

    const items = sliced.map((entry, idx) => ({
      id: `${entry.type}:${entry.data.id}`,
      type: entry.type,
      rank: idx + 1,
      data: entry.data,
    }));

    // ── Bump re-surfacing (migration 423) ─────────────────────────────
    // Active paid bumps lead the FIRST page — Vinted "Bump" semantics: the
    // item goes back to the top of the feed for its paid window, carrying
    // the honest server-stamped marker. The cursor is derived from organic
    // createdAt and is unaffected, so pagination stays honest and later
    // pages never re-serve a bump. Organic ids are excluded so a bumped
    // listing already on this page is not duplicated. Any failure degrades
    // to the organic page — a bump is additive, never load-bearing.
    let baseItems = items;
    if (!cursor) {
      try {
        await settleBumpLifecycle(db);
        const organicListingIdsForBump = new Set(
          sliced
            .filter((entry) => entry.type === 'listing')
            .map((entry) => String(entry.data.id))
        );
        const bumpRows = await fetchActiveBumpUnits(db, {
          excludeListingIds: organicListingIdsForBump,
          viewerUserId,
          limit: 3,
        });
        if (bumpRows.length > 0) {
          const bumpByListing = new Map<string, ListingBumpRow>(
            bumpRows.map((b) => [b.listing_id, b])
          );
          const bumpListingIds = bumpRows.map((b) => b.listing_id);
          const bumpMediaByListing = await loadListingMedia(readDb, bumpListingIds);
          const bumpLikeCounts = await loadWishlistLikeCounts(readDb, bumpListingIds);
          const bumpListingsResult = await readDb.query<{
            id: string;
            seller_id: string;
            title: string;
            description: string;
            price_gbp: number | string;
            image_url: string | null;
            status: string;
            category: string | null;
            brand: string | null;
            size: string | null;
            condition: string | null;
            original_price_gbp: number | string | null;
            shipping_method: string | null;
            shipping_payer: string | null;
            shipping_cost_minor: number | null;
            created_at: string;
            auction_ends_at: string | null;
            auction_bid_count: number | null;
            auction_current_bid_gbp: number | string | null;
          }>(
            `
              SELECT listings.id, listings.seller_id, listings.title, listings.description,
                listings.price_gbp, listings.image_url, listings.status, listings.category,
                listings.brand, listings.size, listings.condition, listings.original_price_gbp,
                listings.shipping_method, listings.shipping_payer, listings.shipping_cost_minor,
                listings.created_at,
                live_a.ends_at AS auction_ends_at,
                live_a.bid_count AS auction_bid_count,
                live_a.current_bid_gbp AS auction_current_bid_gbp
              FROM listings
              LEFT JOIN auctions live_a ON live_a.listing_id = listings.id AND live_a.status = 'live'
              WHERE listings.status = 'active'
                AND listings.id = ANY($1::text[])
            `,
            [bumpListingIds]
          );
          // Serve in the bump rows' charged_at DESC order, skipping any
          // listing whose row vanished between the two reads.
          const bumpUnits = bumpListingsResult.rows
            .map((row) => {
              const bump = bumpByListing.get(row.id);
              if (!bump) return null;
              const media = bumpMediaByListing.get(row.id) ?? [];
              return {
                id: `listing:${row.id}`,
                type: 'listing' as const,
                rank: 0,
                data: {
                  id: row.id,
                  sellerId: row.seller_id,
                  title: row.title,
                  description: row.description,
                  priceGbp: Number(row.price_gbp),
                  buyerProtectionFeeGbp: calculatePlatformChargeGbp(Number(row.price_gbp)),
                  imageUrl: listingImageUrls(media, row.image_url)[0] ?? row.image_url,
                  images: media.length > 0
                    ? media.map(listingMediaImageUrl)
                    : (row.image_url ? [row.image_url] : []),
                  media,
                  status: row.status,
                  category: row.category,
                  brand: row.brand,
                  size: row.size,
                  condition: row.condition,
                  originalPriceGbp: row.original_price_gbp === null ? null : Number(row.original_price_gbp),
                  createdAt: row.created_at,
                  auctionEndsAt: row.auction_ends_at,
                  bidCount: row.auction_bid_count,
                  currentBidGbp:
                    row.auction_current_bid_gbp === null
                      ? null
                      : Number(row.auction_current_bid_gbp),
                  shippingMethod: row.shipping_method,
                  shippingPayer: row.shipping_payer,
                  shippingCostMinor: row.shipping_cost_minor,
                  likes: bumpLikeCounts.get(row.id) ?? 0,
                  bumped: true,
                  bumpedUntil: bump.expires_at,
                },
              };
            })
            .filter((unit): unit is NonNullable<typeof unit> => unit !== null);
          if (bumpUnits.length > 0) {
            baseItems = [
              ...bumpUnits,
              ...items.map((unit, idx) => ({ ...unit, rank: idx + 1 + bumpUnits.length })),
            ];
          }
        }
      } catch (bumpErr) {
        request.log.warn({ err: bumpErr }, 'bump prepend failed for /feed/home');
      }
    }

    // ── Promoted ("Sponsored") slots ──────────────────────────────────
    // Paid placements are blended at a fixed slot rate AFTER the organic
    // page is composed — organic order and the cursor (derived from
    // organic createdAt) are unaffected. Daily-fee settlement happens
    // lazily inside fetchPromotedListingsForQuery.
    let responseItems = baseItems;
    try {
      const organicListingIds = new Set(
        sliced
          .filter((entry) => entry.type === 'listing')
          .map((entry) => String(entry.data.id))
      );
      const promoted = await fetchPromotedPlacements(
        db,
        readDb,
        viewerUserId,
        organicListingIds,
        4
      );
      if (promoted.length > 0) {
        const promotedUnits = promoted.map(({ data }) => ({
          id: `listing:${data.id}`,
          type: 'listing' as const,
          rank: 0,
          data,
        }));
        const blended = blendPromotedIntoResultsWithServed(baseItems, promotedUnits);
        responseItems = blended.items.map((unit, idx) => ({ ...unit, rank: idx + 1 }));
        // Served-impression facts — the blend's SERVED set, never the
        // candidate list. The blend drops every paid unit when the organic
        // page never reaches a slot boundary (organic.length < slotEvery);
        // a dropped candidate logged an impression it never served, which
        // inflates the promotion_impressions stats the seller spend report
        // reads. Fire-and-forget: a logging failure never fails the feed.
        const servedPlacements = blended.served
          .map((unit) => ({
            promotionId: (unit.data as ListingSummary).promotionId,
            listingId: String(unit.data.id),
          }))
          .filter(
            (p): p is { promotionId: string; listingId: string } =>
              typeof p.promotionId === 'string',
          );
        void recordPromotionImpressions(
          db,
          servedPlacements,
          viewerUserId,
          'feed_home'
        ).catch((impressionErr) =>
          request.log.warn({ err: impressionErr }, 'promotion impression logging failed')
        );
      }
    } catch (promotionErr) {
      // Paid placements are additive — never break the organic feed.
      request.log.warn({ err: promotionErr }, 'promoted slot blending failed for /feed/home');
    }

    // ── Creator/seller identity ───────────────────────────────────────
    // One batched lookup decorates the emitted page: listings get a
    // `seller` block (the tile's seller row), posters/looks get
    // `creatorUsername`/`creatorAvatarUrl`. Discovery is people-led —
    // an anonymous tile can't carry "shop this person". Fail-open: a
    // lookup error leaves identity null rather than failing the feed.
    try {
      await decorateFeedIdentity(readDb, responseItems);
    } catch (identityErr) {
      request.log.warn({ err: identityErr }, 'feed identity decoration failed');
    }

    return { items: responseItems, nextCursor };
    } catch (err) {
      request.log.error({ err }, 'GET /feed/home failed');
      reply.code(500);
      return { ok: false, error: 'Failed to fetch home feed' };
    }
  });

  // GET /feed/trending — trending listings based on engagement velocity.
  // Public endpoint. Supports window (24h/7d/30d), category filter, and limit.
  app.get('/feed/trending', async (request) => {
    const { window: timeWindow, category, limit } = trendingQuerySchema.parse(request.query);

    const intervalMap: Record<string, { interval: string; hours: number }> = {
      '24h': { interval: "INTERVAL '24 hours'", hours: 24 },
      '7d': { interval: "INTERVAL '7 days'", hours: 168 },
      '30d': { interval: "INTERVAL '30 days'", hours: 720 },
    };
    const { interval, hours: windowHours } = intervalMap[timeWindow];

    const params: Array<string | number> = [];
    let categoryClause = '';
    if (category) {
      params.push(category);
      categoryClause = `AND l.category = $${params.length}`;
    }
    params.push(windowHours);
    const windowHoursSlot = `$${params.length}`;
    params.push(limit);

    const result = await readDb.query<{
      id: string;
      seller_id: string;
      title: string;
      description: string;
      price_gbp: number | string;
      image_url: string | null;
      status: string;
      category: string | null;
      brand: string | null;
      size: string | null;
      condition: string | null;
      original_price_gbp: number | string | null;
      shipping_method: string | null;
      shipping_payer: string | null;
      created_at: string;
      auction_ends_at: string | null;
      auction_bid_count: number | null;
      auction_current_bid_gbp: number | string | null;
      recent_events: string | number;
      velocity: string | number;
    }>(
      `
        SELECT l.id, l.seller_id, l.title, l.description, l.price_gbp, l.image_url,
               l.status, l.category, l.brand, l.size, l.condition,
               l.original_price_gbp, l.shipping_method, l.shipping_payer, l.created_at,
               live_a.ends_at AS auction_ends_at,
               live_a.bid_count AS auction_bid_count,
               live_a.current_bid_gbp AS auction_current_bid_gbp,
               COALESCE(e.recent_events, 0) AS recent_events,
               -- Velocity = windowed events over WINDOW hours, not lifetime
               -- hours. The numerator only counts events inside the selected
               -- window; dividing by time-since-creation (the old
               -- denominator) made two listings with identical recent
               -- engagement rank up to 30x apart on age alone — a hot
               -- 30-day-old lot scored 50/720 while a same-rate fresh lot
               -- scored 50/24. LEAST keeps the denominator at the observable
               -- window: listings younger than the window use their lifetime
               -- (events cannot predate creation), older ones the full
               -- window.
               COALESCE(e.recent_events, 0)::float /
                 GREATEST(
                   LEAST(EXTRACT(EPOCH FROM (NOW() - l.created_at)) / 3600,
                         ${windowHoursSlot}),
                   1
                 )
                 * ${reachRankMultiplierExpr('reach_u')} AS velocity
        FROM listings l
        ${reachJoinSql('reach_u', 'l.seller_id')}
        LEFT JOIN auctions live_a ON live_a.listing_id = l.id AND live_a.status = 'live'
        LEFT JOIN (
          SELECT listing_id, COUNT(*) AS recent_events
          FROM listing_events
          WHERE created_at > NOW() - ${interval}
          GROUP BY listing_id
        ) e ON e.listing_id = l.id
        WHERE l.status = 'active'
          ${reachExcludedSql('reach_u')}
          ${categoryClause}
          AND l.created_at > NOW() - INTERVAL '30 days'
        ORDER BY velocity DESC, l.created_at DESC
        LIMIT $${params.length}
      `,
      params
    );

    const listingIds = result.rows.map((r) => r.id);
    const mediaByListing = await loadListingMedia(readDb, listingIds);

    const imagesByListing = new Map<string, string[]>();
    for (const [listingRowId, mediaItems] of mediaByListing) {
      imagesByListing.set(listingRowId, mediaItems.map(listingMediaImageUrl));
    }

    return {
      ok: true,
      window: timeWindow,
      items: result.rows.map((row) => ({
        id: row.id,
        sellerId: row.seller_id,
        title: row.title,
        description: row.description,
        priceGbp: Number(row.price_gbp),
        buyerProtectionFeeGbp: calculatePlatformChargeGbp(Number(row.price_gbp)),
        imageUrl: listingImageUrls(mediaByListing.get(row.id), row.image_url)[0] ?? row.image_url,
        images: imagesByListing.get(row.id) ?? (row.image_url ? [row.image_url] : []),
        media: mediaByListing.get(row.id) ?? [],
        status: row.status,
        category: row.category,
        brand: row.brand,
        size: row.size,
        condition: row.condition,
        originalPriceGbp: row.original_price_gbp === null ? null : Number(row.original_price_gbp),
        createdAt: row.created_at,
        auctionEndsAt: row.auction_ends_at,
        bidCount: row.auction_bid_count,
        currentBidGbp:
          row.auction_current_bid_gbp === null
            ? null
            : Number(row.auction_current_bid_gbp),
        shippingMethod: row.shipping_method,
        shippingPayer: row.shipping_payer,
        velocity: Number(row.velocity),
      })),
    };
  });

  // GET /feed/following — social activity feed from followed users.
  // Auth required. Returns recent listings and looks from followed sellers.
  app.get('/feed/following', async (request: FastifyRequest, reply: FastifyReply) => {
    if (!request.authUser) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }

    const { limit, cursor } = followingQuerySchema.parse(request.query);

    const listingsCursorCondition = cursor
      ? `AND l.created_at < $2::timestamptz`
      : `AND l.created_at > NOW() - INTERVAL '7 days'`;
    const looksCursorCondition = cursor
      ? `AND l.created_at < $2::timestamptz`
      : `AND l.created_at > NOW() - INTERVAL '7 days'`;
    const cursorParams = cursor ? [request.authUser.userId, cursor, limit] : [request.authUser.userId, limit];

    // Union of listings and looks from followed users
    const listingsResult = await db.query<{
      id: string;
      seller_id: string;
      title: string;
      price_gbp: number | string;
      image_url: string | null;
      created_at: string;
    }>(
      `
        SELECT l.id, l.seller_id, l.title, l.price_gbp, l.image_url, l.created_at
        FROM listings l
        JOIN user_follows uf ON uf.following_id = l.seller_id
        ${reachJoinSql('reach_u', 'l.seller_id')}
        WHERE uf.follower_id = $1
          AND l.status = 'active'
          ${reachExcludedSql('reach_u')}
          ${listingsCursorCondition}
        ORDER BY l.created_at DESC
        LIMIT $${cursorParams.length}
      `,
      cursorParams
    );

    const looksResult = await db.query<{
      id: string;
      creator_id: string;
      title: string;
      media_url: string | null;
      created_at: string;
    }>(
      `
        SELECT l.id, l.creator_id, l.title,
               COALESCE(l.poster_url, l.media_url) AS media_url,
               l.created_at
        FROM looks l
        LEFT JOIN users u ON u.id = l.creator_id
        JOIN user_follows uf ON uf.following_id = l.creator_id
        WHERE uf.follower_id = $1
          AND l.status = 'published'
          AND ${lookVisibilityConditionSql(1)}
          ${looksCursorCondition}
        ORDER BY l.created_at DESC
        LIMIT $${cursorParams.length}
      `,
      cursorParams
    );

    // Merge and sort by created_at DESC
    const items: Array<{
      activityType: string;
      entityId: string;
      entityTitle: string;
      actorId: string;
      createdAt: string;
      images: string[] | null;
      priceGbpMinor: number | null;
    }> = [
      ...listingsResult.rows.map((r) => ({
        activityType: 'listing',
        entityId: r.id,
        entityTitle: r.title,
        actorId: r.seller_id,
        createdAt: r.created_at,
        images: r.image_url ? [r.image_url] : [],
        priceGbpMinor: Math.round(Number(r.price_gbp) * 100),
      })),
      ...looksResult.rows.map((r) => ({
        activityType: 'look',
        entityId: r.id,
        entityTitle: r.title,
        actorId: r.creator_id,
        createdAt: r.created_at,
        images: r.media_url ? [r.media_url] : null,
        priceGbpMinor: null,
      })),
    ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const sliced = items.slice(0, limit);
    // Same saturation contract as /feed/home: a source that returned its
    // full LIMIT may hold more rows even when the merged page lands exactly
    // on `limit` — `items.length > limit` alone would end a live feed early.
    const sourcesSaturated =
      listingsResult.rows.length >= limit || looksResult.rows.length >= limit;
    const nextCursor =
      items.length > limit || sourcesSaturated
        ? sliced[sliced.length - 1]?.createdAt ?? null
        : null;

    return { ok: true, items: sliced, nextCursor };
  });

  // GET /feed/following/listings — the renderable Following surface.
  // Auth required. One SQL join replaces the mobile N+1 (fetch follows,
  // then each seller's listings): active listings from every followed
  // seller, newest first, in the same row shape GET /listings returns so
  // the web display mapper consumes it unchanged. Keyset cursor on
  // (created_at, id) — created_at alone collides on same-second posts.
  app.get('/feed/following/listings', async (request: FastifyRequest, reply: FastifyReply) => {
    if (!request.authUser) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }

    const { limit, cursor } = followingQuerySchema.parse(request.query);

    let cursorCreatedAt: string | null = null;
    let cursorId: string | null = null;
    if (cursor) {
      try {
        const decoded = JSON.parse(Buffer.from(cursor, 'base64').toString('utf-8'));
        if (typeof decoded.createdAt === 'string' && typeof decoded.id === 'string') {
          cursorCreatedAt = decoded.createdAt;
          cursorId = decoded.id;
        }
      } catch {
        // Invalid cursor — treat as first page
      }
    }

    const args: unknown[] = [request.authUser.userId];
    let cursorClause = '';
    if (cursorCreatedAt && cursorId) {
      args.push(cursorCreatedAt, cursorId);
      cursorClause = `AND (l.created_at, l.id) < ($2::timestamptz, $3)`;
    }
    args.push(limit + 1);
    const limitSlot = `$${args.length}`;

    const result = await readDb.query<{
      id: string;
      seller_id: string;
      title: string;
      description: string;
      price_gbp: number | string;
      image_url: string | null;
      status: string;
      category: string | null;
      subcategory: string | null;
      brand: string | null;
      size: string | null;
      condition: string | null;
      original_price_gbp: number | string | null;
      shipping_method: string | null;
      shipping_payer: string | null;
      created_at: string;
      seller_username: string | null;
      like_count: number;
      auction_ends_at: string | null;
      auction_bid_count: number | null;
      auction_current_bid_gbp: number | string | null;
    }>(
      `
        SELECT l.id, l.seller_id, l.title, l.description, l.price_gbp,
               l.image_url, l.status, l.category, l.subcategory, l.brand,
               l.size, l.condition, l.original_price_gbp,
               l.shipping_method, l.shipping_payer, l.created_at,
               u.username AS seller_username,
               COALESCE(li.like_count, 0) AS like_count,
               a.ends_at AS auction_ends_at,
               a.bid_count AS auction_bid_count,
               a.current_bid_gbp AS auction_current_bid_gbp
        FROM listings l
        JOIN user_follows uf ON uf.following_id = l.seller_id
        LEFT JOIN users u ON u.id = l.seller_id
        ${reachJoinSql('reach_u', 'l.seller_id')}
        LEFT JOIN (
          SELECT listing_id, COUNT(*)::int AS like_count
          FROM interactions
          WHERE action = 'wishlist'
          GROUP BY listing_id
        ) li ON li.listing_id = l.id
        LEFT JOIN auctions a ON a.listing_id = l.id AND a.status = 'live'
        WHERE uf.follower_id = $1
          AND l.status = 'active'
          ${reachExcludedSql('reach_u')}
          ${cursorClause}
        ORDER BY l.created_at DESC, l.id DESC
        LIMIT ${limitSlot}
      `,
      args
    );

    const hasMore = result.rows.length > limit;
    const pageRows = hasMore ? result.rows.slice(0, limit) : result.rows;

    const mediaByListing = await loadListingMedia(
      readDb,
      pageRows.map((r) => r.id),
    );
    const imagesByListing = new Map<string, string[]>();
    const primaryGeometryByListing = new Map<string, { width: number; height: number } | null>();
    for (const [listingRowId, mediaItems] of mediaByListing) {
      imagesByListing.set(listingRowId, mediaItems.map(listingMediaImageUrl));
      const primary = mediaItems[0];
      primaryGeometryByListing.set(
        listingRowId,
        primary && primary.width !== null && primary.height !== null
          ? { width: primary.width, height: primary.height }
          : null,
      );
    }

    const lastRow = pageRows[pageRows.length - 1];
    const nextCursor = hasMore && lastRow
      ? Buffer.from(JSON.stringify({ createdAt: lastRow.created_at, id: lastRow.id })).toString('base64')
      : null;

    return {
      ok: true,
      items: pageRows.map((row) => {
        const primaryGeometry = primaryGeometryByListing.get(row.id);
        return {
          id: row.id,
          sellerId: row.seller_id,
          title: row.title,
          description: row.description,
          priceGbp: Number(row.price_gbp),
          buyerProtectionFeeGbp: calculatePlatformChargeGbp(Number(row.price_gbp)),
          imageUrl: listingImageUrls(mediaByListing.get(row.id), row.image_url)[0] ?? row.image_url,
          images: imagesByListing.get(row.id) ?? (row.image_url ? [row.image_url] : []),
          media: mediaByListing.get(row.id) ?? [],
          mediaWidth: primaryGeometry?.width ?? null,
          mediaHeight: primaryGeometry?.height ?? null,
          mediaAspectRatio: primaryGeometry
            ? primaryGeometry.width / primaryGeometry.height
            : null,
          status: row.status,
          category: row.category,
          subcategory: row.subcategory,
          brand: row.brand,
          size: row.size,
          condition: row.condition,
          originalPriceGbp: row.original_price_gbp === null ? null : Number(row.original_price_gbp),
          createdAt: row.created_at,
          auctionEndsAt: row.auction_ends_at,
          bidCount: row.auction_bid_count,
          currentBidGbp:
            row.auction_current_bid_gbp === null
              ? null
              : Number(row.auction_current_bid_gbp),
          shippingMethod: row.shipping_method,
          shippingPayer: row.shipping_payer,
          // The like count the query already joins (COALESCE(li.like_count, 0));
          // the wire simply never emitted it (GAP-SOCIAL-01).
          likes: row.like_count,
          seller: row.seller_username
            ? {
              id: row.seller_id,
                username: row.seller_username,
                avatar: null,
                rating: null,
                reviewCount: null,
                location: null,
              }
            : null,
        };
      }),
      nextCursor,
    };
  });

  // ────────────────────────────────────────────────────────────────────────
  // GET /feed/discover — heterogeneous discovery feed with constrained
  // composition (§4.6).
  //
  // This is the single decision owner for the discovery surface. It retrieves
  // candidates from four content types (listings, looks, posters, moodboards),
  // scores them on a deterministic freshness+quality curve, then applies
  // inspectable composition constraints:
  //   • Max 3 consecutive same-type units
  //   • Max 30% same-seller listings within a page
  //   • Freshness floor: at least 1 item from the last 24h in the first 10
  //
  // The cursor encodes (createdAt, type, id) so pagination is stable across
  // heterogeneous types. Public endpoint — no auth required.
  // ────────────────────────────────────────────────────────────────────────
  app.get('/feed/discover', async (request) => {
    const { limit, cursor } = discoverQuerySchema.parse(request.query ?? {});

    // Decode cursor: base64-encoded "createdAt|type|id"
    let cursorCreatedAt: string | null = null;
    let cursorType: string | null = null;
    let cursorId: string | null = null;
    if (cursor) {
      try {
        const decoded = Buffer.from(cursor, 'base64').toString('utf-8');
        const parts = decoded.split('|');
        if (parts.length === 3) {
          [cursorCreatedAt, cursorType, cursorId] = parts;
        }
      } catch {
        // Invalid cursor — treat as first page
      }
    }

    // Overfetch factor: we need headroom for composition constraints to work.
    const overfetch = Math.max(limit * 3, 60);

    // ── Candidate retrieval ──────────────────────────────────────────────
    // Each source is queried independently with its own cursor condition so
    // we can paginate across types without skewing one source over another.

    const listingCursorCondition = cursorCreatedAt ? `AND l.created_at < $1::timestamptz` : '';
    // (cursor casts — see the /feed/home note: bound cursor values are text
    //  on the wire and must be cast explicitly or Postgres rejects the compare)
    const listingParams: Array<string | number> = cursorCreatedAt
      ? [cursorCreatedAt, overfetch]
      : [overfetch];
    const listingLimitSlot = `$${listingParams.length}`;

    const listingsResult = await readDb.query<{
      id: string;
      seller_id: string;
      title: string;
      description: string;
      price_gbp: number | string;
      image_url: string | null;
      status: string;
      category: string | null;
      brand: string | null;
      size: string | null;
      condition: string | null;
      original_price_gbp: number | string | null;
      shipping_method: string | null;
      shipping_payer: string | null;
      created_at: string;
      auction_ends_at: string | null;
      auction_bid_count: number | null;
      auction_current_bid_gbp: number | string | null;
      seller_reach_state: string;
    }>(
      `
        SELECT l.id, l.seller_id, l.title, l.description, l.price_gbp,
               l.image_url, l.status, l.category, l.brand, l.size,
               l.condition, l.original_price_gbp,
               l.shipping_method, l.shipping_payer, l.created_at,
               live_a.ends_at AS auction_ends_at,
               live_a.bid_count AS auction_bid_count,
               live_a.current_bid_gbp AS auction_current_bid_gbp,
               COALESCE(reach_u.reach_state, 'normal') AS seller_reach_state
        FROM listings l
        LEFT JOIN auctions live_a ON live_a.listing_id = l.id AND live_a.status = 'live'
        ${reachJoinSql('reach_u', 'l.seller_id')}
        WHERE l.status = 'active'
          ${reachExcludedSql('reach_u')}
          ${listingCursorCondition}
        ORDER BY l.created_at DESC
        LIMIT ${listingLimitSlot}
      `,
      listingParams
    );

    // Fetch listing media (for aspect ratio + image array + media contract)
    const listingIds = listingsResult.rows.map((r) => r.id);
    const mediaByListing = await loadListingMedia(readDb, listingIds);

    const imagesByListing = new Map<
      string,
      { urls: string[]; firstWidth: number | null; firstHeight: number | null }
    >();
    for (const [listingRowId, mediaItems] of mediaByListing) {
      const primary = mediaItems[0];
      imagesByListing.set(listingRowId, {
        urls: mediaItems.map(listingMediaImageUrl),
        firstWidth: primary?.width ?? null,
        firstHeight: primary?.height ?? null,
      });
    }

    // Tile social proof (GAP-SOCIAL-01) — same batched read as /feed/home.
    const likeCounts = await loadWishlistLikeCounts(readDb, listingIds);
    // Same server-truth bump marker as /feed/home — one batched read.
    const bumpsByListing = await getActiveBumpsForListings(readDb, listingIds);

    const genericCursorCondition = cursorCreatedAt ? `AND created_at < $1::timestamptz` : '';

    // posters + moodboards share one parameter list (cursor?, overfetch).
    const sharedSourceParams: Array<string | number> = cursorCreatedAt
      ? [cursorCreatedAt, overfetch]
      : [overfetch];
    const sharedSourceLimitSlot = `$${sharedSourceParams.length}`;

    // Looks bind their own list: cursor, then the viewer slot for the
    // visibility mirror, then the overfetch limit.
    const discoverViewerId = request.authUser?.userId ?? null;
    const looksParams: Array<string | number> = cursorCreatedAt ? [cursorCreatedAt] : [];
    const looksCursorCondition = cursorCreatedAt ? `AND l.created_at < $${looksParams.length + 1}::timestamptz` : '';
    let looksViewerParam: number | null = null;
    if (discoverViewerId) {
      looksParams.push(discoverViewerId);
      looksViewerParam = looksParams.length;
    }
    looksParams.push(overfetch);
    const looksLimitSlot = `$${looksParams.length}`;

    const looksResult = await readDb.query<{
      id: string;
      creator_id: string;
      title: string;
      media_url: string;
      cover_media: MediaPlaceholderSource | null;
      created_at: string;
    }>(
      `
        SELECT l.id, l.creator_id, l.title,
               COALESCE(l.poster_url, l.media_url) AS media_url,
               ${mediaAssetPlaceholderByIdSql('l.media_asset_id')} AS cover_media,
               l.created_at
        FROM looks l
        LEFT JOIN users u ON u.id = l.creator_id
        WHERE l.status = 'published'
          AND ${lookVisibilityConditionSql(looksViewerParam)}
          ${looksCursorCondition}
        ORDER BY l.created_at DESC
        LIMIT ${looksLimitSlot}
      `,
      looksParams
    );

    const postersResult = await readDb.query<{
      id: string;
      story_id: string | null;
      creator_id: string;
      media_url: string;
      caption: string;
      frame_media: MediaPlaceholderSource | null;
      created_at: string;
    }>(
      `
        SELECT id, story_id, creator_id,
               COALESCE(poster_url, media_url) AS media_url,
               caption,
               ${mediaAssetPlaceholderByIdSql('posters.media_asset_id')} AS frame_media,
               created_at
        FROM posters
        WHERE status = 'published'
          ${genericCursorCondition}
        ORDER BY created_at DESC
        LIMIT ${sharedSourceLimitSlot}
      `,
      sharedSourceParams
    );

    // Moodboards bind their own list: cursor, then the viewer slot for the
    // privacy gate, then the overfetch limit. The gate is the shared SQL
    // mirror of canViewPrivateSocialContent — a private-profile creator's
    // boards never surface in discovery for a non-follower (and never for
    // anonymous viewers), exactly as their looks do.
    const moodboardParams: Array<string | number> = cursorCreatedAt ? [cursorCreatedAt] : [];
    let moodboardViewerParam: number | null = null;
    if (discoverViewerId) {
      moodboardParams.push(discoverViewerId);
      moodboardViewerParam = moodboardParams.length;
    }
    moodboardParams.push(overfetch);
    const moodboardLimitSlot = `$${moodboardParams.length}`;

    const moodboardsResult = await readDb.query<{
      id: string;
      creator_id: string;
      title: string;
      description: string;
      cover_image_url: string;
      cover_media: MediaPlaceholderSource | null;
      theme: string;
      created_at: string;
      updated_at: string;
      item_count: string;
    }>(
      `
        SELECT m.id, m.creator_id, m.title, m.description,
               m.cover_image_url, m.theme, m.created_at, m.updated_at,
               COALESCE(
                 ${mediaAssetPlaceholderByUrlSql('m.cover_image_url')},
                 ${listingImagePlaceholderByUrlSql('m.cover_image_url')}
               ) AS cover_media,
               COALESCE(mi_count.c, 0)::text AS item_count
        FROM moodboards m
        LEFT JOIN users u ON u.id = m.creator_id
        LEFT JOIN (
          SELECT moodboard_id, COUNT(*) AS c
          FROM moodboard_items
          GROUP BY moodboard_id
        ) mi_count ON mi_count.moodboard_id = m.id
        WHERE m.visibility = 'public'
          AND m.deleted_at IS NULL
          AND ${privateProfileGateConditionSql({ viewerParamIndex: moodboardViewerParam, creatorIdColumn: 'm.creator_id' })}
          ${genericCursorCondition.replace('created_at', 'm.created_at')}
        ORDER BY m.created_at DESC
        LIMIT ${moodboardLimitSlot}
      `,
      moodboardParams
    );

    // ── Build candidate pool ─────────────────────────────────────────────
    type Candidate = {
      type: DiscoveryUnitType;
      id: string;
      createdAt: string;
      sellerId: string | null;
      mediaAspectRatio: number;
      score: number;
      reasonCodes: string[];
      data: ListingSummary | LookSummary | PosterSummary | MoodboardSummary;
    };

    const now = Date.now();
    const candidates: Candidate[] = [];

    for (const row of listingsResult.rows) {
      const imgEntry = imagesByListing.get(row.id);
      const images = imgEntry?.urls ?? (row.image_url ? [row.image_url] : []);
      const aspectRatio =
        imgEntry?.firstWidth && imgEntry?.firstHeight
          ? imgEntry.firstWidth / imgEntry.firstHeight
          : 1.0;

      const { score, reasonCodes } = scoreDiscoverListingCandidate(
        {
          createdAt: row.created_at,
          hasImages: images.length > 0,
          brand: row.brand,
          category: row.category,
          sellerReachState: row.seller_reach_state,
        },
        now,
      );

      candidates.push({
        type: 'listing',
        id: row.id,
        createdAt: row.created_at,
        sellerId: row.seller_id,
        mediaAspectRatio: aspectRatio,
        score,
        reasonCodes,
        data: {
          id: row.id,
          sellerId: row.seller_id,
          title: row.title,
          description: row.description,
          priceGbp: Number(row.price_gbp),
          buyerProtectionFeeGbp: calculatePlatformChargeGbp(Number(row.price_gbp)),
          imageUrl: images[0] ?? row.image_url,
          images,
          media: mediaByListing.get(row.id) ?? [],
          status: row.status,
          category: row.category,
          brand: row.brand,
          size: row.size,
          condition: row.condition,
          originalPriceGbp:
            row.original_price_gbp === null ? null : Number(row.original_price_gbp),
          createdAt: row.created_at,
          auctionEndsAt: row.auction_ends_at,
          bidCount: row.auction_bid_count,
          currentBidGbp:
            row.auction_current_bid_gbp === null
              ? null
              : Number(row.auction_current_bid_gbp),
          shippingMethod: row.shipping_method,
          shippingPayer: row.shipping_payer,
          likes: likeCounts.get(row.id) ?? 0,
          bumped: bumpsByListing.has(row.id) ? true : undefined,
          bumpedUntil: bumpsByListing.get(row.id)?.expires_at ?? null,
        },
      });
    }

    for (const row of looksResult.rows) {
      const ageHours = Math.max(
        0,
        (now - new Date(row.created_at).getTime()) / (60 * 60 * 1000)
      );
      const freshness = Math.exp(-ageHours / 168);
      const score = Math.min(1, 0.7 * freshness + 0.1);
      const coverPlaceholder = projectMediaPlaceholder(row.cover_media);

      candidates.push({
        type: 'look',
        id: row.id,
        createdAt: row.created_at,
        sellerId: row.creator_id,
        mediaAspectRatio: 1.0,
        score,
        reasonCodes: ['published_look', freshness > 0.5 ? 'fresh' : 'evergreen'],
        data: {
          id: row.id,
          creatorId: row.creator_id,
          title: row.title,
          mediaUrl: row.media_url,
          blurhash: coverPlaceholder.blurhash,
          lqip: coverPlaceholder.lqip,
          focalPoint: coverPlaceholder.focalPoint,
          createdAt: row.created_at,
        },
      });
    }

    for (const row of postersResult.rows) {
      const ageHours = Math.max(
        0,
        (now - new Date(row.created_at).getTime()) / (60 * 60 * 1000)
      );
      const freshness = Math.exp(-ageHours / 48); // posters decay faster (2-day half-life)
      const score = Math.min(1, 0.7 * freshness + 0.1);
      const framePlaceholder = projectMediaPlaceholder(row.frame_media);

      candidates.push({
        type: 'poster',
        id: row.id,
        createdAt: row.created_at,
        sellerId: row.creator_id,
        mediaAspectRatio: 1.0,
        score,
        reasonCodes: ['published_poster', freshness > 0.5 ? 'fresh' : 'decaying'],
        data: {
          id: row.id,
          storyId: row.story_id ?? row.id,
          creatorId: row.creator_id,
          mediaUrl: row.media_url,
          caption: row.caption,
          blurhash: framePlaceholder.blurhash,
          lqip: framePlaceholder.lqip,
          focalPoint: framePlaceholder.focalPoint,
          createdAt: row.created_at,
        },
      });
    }

    for (const row of moodboardsResult.rows) {
      const ageHours = Math.max(
        0,
        (now - new Date(row.created_at).getTime()) / (60 * 60 * 1000)
      );
      const freshness = Math.exp(-ageHours / 336); // moodboards decay slower (2-week half-life)
      const itemCount = Number(row.item_count);
      const richness = Math.min(0.2, itemCount * 0.04);
      const score = Math.min(1, 0.5 * freshness + richness + 0.1);
      const coverPlaceholder = projectMediaPlaceholder(row.cover_media);

      candidates.push({
        type: 'moodboard',
        id: row.id,
        createdAt: row.created_at,
        sellerId: row.creator_id,
        mediaAspectRatio: 1.0,
        score,
        reasonCodes: ['public_moodboard', itemCount > 3 ? 'curated' : 'minimal'],
        data: {
          id: row.id,
          creatorId: row.creator_id,
          title: row.title,
          description: row.description,
          coverImageUrl: row.cover_image_url,
          coverBlurhash: coverPlaceholder.blurhash,
          coverLqip: coverPlaceholder.lqip,
          coverFocalPoint: coverPlaceholder.focalPoint,
          theme: row.theme,
          itemCount,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        },
      });
    }

    // ── Constrained composition ──────────────────────────────────────────
    // Sort by score descending, then by createdAt descending as a tiebreaker;
    // greedily pick while enforcing the composition constraints. The mixer is
    // a pure function in lib/discoveryComposition.ts — the feed-diversity eval
    // (scripts/run-feed-diversity-eval.ts) runs this same code over the
    // fixture corpus so the guardrail measures the real path.
    const placed = composeDiscoveryPage(candidates, { limit, now });

    // ── Rolling-diversity diagnostic (O12) ───────────────────────────────
    // Windowed intra-list diversity of the placed page — logged per serve so
    // a log/metrics sink can alert on monotone collapse (the same numbers
    // eval:feed-diversity guards offline). Non-listing units have no
    // brand/category metadata; their creatorId counts on the seller axis.
    try {
      const diversity = feedDiversity(
        placed.map((c) => ({
          sellerId: c.sellerId,
          brand: c.type === 'listing' ? (c.data as ListingSummary).brand : null,
          category:
            c.type === 'listing' ? (c.data as ListingSummary).category : null,
        })),
      );
      request.log.debug(
        {
          feedDiversity: {
            score: diversity.score,
            worstWindowScore: diversity.worstWindowScore,
            topSellerShare: diversity.topSellerShare,
            maxConsecutiveSameSeller: diversity.maxConsecutiveSameSeller,
          },
        },
        'feed/discover diversity diagnostic',
      );
    } catch (diversityErr) {
      request.log.warn(
        { err: diversityErr },
        'feed diversity diagnostic failed',
      );
    }

    // ── Build response ───────────────────────────────────────────────────
    const items: DiscoveryUnit[] = placed.map((candidate, idx) => ({
      type: candidate.type,
      id: candidate.id,
      rank: idx + 1,
      mediaAspectRatio: candidate.mediaAspectRatio,
      decision: {
        source: `${candidate.type}_recent_keyset`,
        score: Number(candidate.score.toFixed(6)),
        reasonCodes: candidate.reasonCodes,
      },
      data: candidate.data,
    }));

    // Cursor: encode the last organic item's (createdAt, type, id). Paid
    // placements never participate in cursor state — pagination stays
    // anchored to organic candidates.
    //
    // HONEST CONTRACT (verified, with the limitation stated): the per-source
    // queries paginate on createdAt ONLY (`created_at < cursor`), so this is
    // a createdAt-anchored cursor, not a (createdAt, type, id) keyset — the
    // type/id legs are carried for decode compatibility and diagnostics and
    // are deliberately not interpolated into cross-source SQL, where an id
    // from another table's space would be an arbitrary tiebreak. Two
    // consequences, both measured rather than assumed:
    //   • Duplicate-safe under concurrent inserts: newer rows sort above the
    //     cursor and are never re-served;
    //   • Best-effort at the boundary: candidates whose created_at equals
    //     the cursor timestamp exactly (same-millisecond bulk writes) are
    //     skipped by the strict `<`, and candidates the mixer BLOCKED on a
    //     per-page cap while scoring above the cursor are not reconsidered
    //     on later pages. A stateless fix for the latter needs a served-set;
    //     the per-page cap semantics (caps bind per page) make the current
    //     behaviour the documented trade.
    const lastPlaced = placed[placed.length - 1];
    const nextCursor =
      placed.length >= limit && lastPlaced
        ? Buffer.from(
            `${lastPlaced.createdAt}|${lastPlaced.type}|${lastPlaced.id}`,
            'utf-8'
          ).toString('base64')
        : null;

    // ── Promoted ("Sponsored") slots ──────────────────────────────────
    // Same fixed-rate contract as /feed/home. The paid unit's decision
    // block is honest about its origin: source 'promotion_slot' and
    // reasonCode 'paid_placement' — it is not scored by the organic
    // freshness/quality curve.
    let responseItems: DiscoveryUnit[] = items;
    try {
      const organicListingIds = new Set(
        placed.filter((c) => c.type === 'listing').map((c) => c.id)
      );
      const promoted = await fetchPromotedPlacements(
        db,
        readDb,
        discoverViewerId,
        organicListingIds,
        4
      );
      if (promoted.length > 0) {
        const promotedUnits: DiscoveryUnit[] = promoted.map(({ data }) => ({
          type: 'listing',
          id: data.id,
          rank: 0,
          mediaAspectRatio:
            data.media[0]?.width && data.media[0]?.height
              ? data.media[0].width / data.media[0].height
              : 1.0,
          decision: {
            source: 'promotion_slot',
            score: 0,
            reasonCodes: [PROMOTED_REASON_CODE],
          },
          data,
        }));
        const blended = blendPromotedIntoResultsWithServed(items, promotedUnits);
        responseItems = blended.items.map((unit, idx) => ({ ...unit, rank: idx + 1 }));
        // Served set, not candidate set — same contract as /feed/home: a
        // paid unit the blend dropped (organic page shorter than the slot
        // rate) never reached a response payload and must not log an
        // impression.
        const servedPlacements = blended.served
          .map((unit) => ({
            promotionId: (unit.data as ListingSummary).promotionId,
            listingId: String(unit.data.id),
          }))
          .filter(
            (p): p is { promotionId: string; listingId: string } =>
              typeof p.promotionId === 'string',
          );
        void recordPromotionImpressions(
          db,
          servedPlacements,
          discoverViewerId,
          'feed_discover'
        ).catch((impressionErr) =>
          request.log.warn({ err: impressionErr }, 'promotion impression logging failed')
        );
      }
    } catch (promotionErr) {
      request.log.warn({ err: promotionErr }, 'promoted slot blending failed for /feed/discover');
    }

    // ── Creator/seller identity ──────────────────────────────────────
    // Same decoration contract as /feed/home — discovery tiles stay
    // people-led (seller row on listings, creator handle on
    // looks/posters/moodboards). Fail-open, applied after promoted
    // blending so paid units carry seller identity too.
    try {
      await decorateFeedIdentity(readDb, responseItems);
    } catch (identityErr) {
      request.log.warn({ err: identityErr }, 'feed identity decoration failed');
    }

    return { items: responseItems, nextCursor };
  });

  // GET /feed/evergreen — the home's evergreen entry blocks, aggregated
  // over the WHOLE catalogue (Vinted's "Most popular categories" / "Best
  // selling brands" grammar). The home's client-side brand tally described
  // only the loaded feed page — a sample, not the catalogue — and live mode
  // hid its counts rather than misstate them. This endpoint is the honest
  // version: real counts, real covers, real destinations.
  //
  // Coverage semantics are fail-closed and stated in the payload:
  //   - `coverage: 'sampled'` when a leg hit its scan bound — the block may
  //     render, but the client must not present the counts as exhaustive;
  //   - a leg with no active rows returns an empty block (the client drops
  //     it — an entry never links to a dead end);
  //   - brands are NOT vocabulary-resolved: listings.brand is open-market
  //     free text (migration 413's recorded decision) and the brand resolver
  //     canonicalises for WRITES, not for read-side grouping — grouping is
  //     case-folded, first-seen display name wins, exactly like the client
  //     tally it replaces.
  //
  // Public route (registered in isPublicRoute): the home renders for
  // anonymous visitors, and every figure here is an aggregate of public
  // active listings — no viewer-scoped fact leaks.
  app.get('/feed/evergreen', async (_request, reply) => {
    const EVERGREEN_SCAN_LIMIT = 20_000;
    const BRAND_LIMIT = 8;
    const CATEGORY_LIMIT = 10;
    const MIN_DISTINCT_BRANDS = 3;
    // Vinted's block is literally "BEST SELLING brands" — demand-side. The
    // settled-sale definition is the repo's own (sellers.ts completed_sales:
    // every settled order, not just a terminal state, so orders still inside
    // the protection hold count). A brand with no settled sales cannot earn
    // the claim, so it never appears under metric:'sales' — the leg falls
    // back to supply-side listings when the sales pool is too thin, and the
    // payload's `metric` field states which claim the chips actually make.
    const MIN_SALES_BRANDS = 3;

    try {
      // One bounded scan serves both legs — the same active set, the same
      // coverage window. brand/category come back as stored; the merge
      // happens below (brands case-folded, categories through the taxonomy
      // vocabulary so id-stored and display-name-stored rows land on one
      // department).
      const scan = await readDb.query<{ brand: string | null; category: string | null; image_url: string | null; created_at: string }>(
        `
          SELECT l.brand, l.category, l.image_url, l.created_at::text AS created_at
          FROM listings l
          ${reachJoinSql('reach_u', 'l.seller_id')}
          WHERE l.status = 'active'
            ${reachExcludedSql('reach_u')}
          ORDER BY l.created_at DESC
          LIMIT $1
        `,
        [EVERGREEN_SCAN_LIMIT],
      );
      const scanned = scan.rowCount ?? scan.rows.length;
      const coverage = scanned >= EVERGREEN_SCAN_LIMIT ? 'sampled' : 'full';

      // ── Sales leg: settled orders grouped by the brand of the sold
      // listing. The brand comes from the listing row (orders carry
      // listing_id, not brand), case-folded to match the supply-side
      // grouping so the two legs never disagree about what "Nike" is.
      const salesScan = await readDb.query<{ brand: string | null; sales: string | number }>(
        `
          SELECT LOWER(BTRIM(l.brand)) AS brand, COUNT(o.id)::int AS sales
          FROM orders o
          JOIN listings l ON l.id = o.listing_id
          WHERE o.status IN ('paid', 'shipped', 'delivered', 'completed')
            AND l.brand IS NOT NULL AND BTRIM(l.brand) <> ''
          GROUP BY LOWER(BTRIM(l.brand))
          ORDER BY sales DESC
          LIMIT $1
        `,
        [BRAND_LIMIT * 4],
      );
      const salesByBrand = new Map<string, number>();
      for (const row of salesScan.rows) {
        if (!row.brand) continue;
        salesByBrand.set(row.brand, Number(row.sales));
      }
      const salesLegUsable = salesByBrand.size >= MIN_SALES_BRANDS;

      // ── Brands: case-folded tally, first-seen display name ──
      const brandTally = new Map<string, { name: string; count: number; cover: string | null; newest: string }>();
      for (const row of scan.rows) {
        const name = row.brand?.trim();
        if (!name) continue;
        const key = name.toLowerCase();
        const entry = brandTally.get(key);
        if (entry) {
          entry.count += 1;
          // The cover follows the NEWEST listing — a brand tile shows the
          // freshest evidence of it, never a stale one.
          if (row.created_at > entry.newest) {
            entry.newest = row.created_at;
            entry.cover = row.image_url;
          }
        } else {
          brandTally.set(key, { name, count: 1, cover: row.image_url, newest: row.created_at });
        }
      }

      let brands: Array<{ name: string; count: number; cover: string | null; sales?: number }>;
      let brandMetric: 'sales' | 'listings';
      if (salesLegUsable) {
        // Demand-side claim: rank by settled sales. A brand needs BOTH a
        // sale count and an active listing (the destination must resolve to
        // something) — a sold-out brand links to a dead end otherwise.
        const ranked = [...salesByBrand.entries()]
          .map(([key, sales]) => ({ key, sales, supply: brandTally.get(key) }))
          .filter((row) => row.supply !== undefined)
          .sort((a, b) => b.sales - a.sales || a.key.localeCompare(b.key))
          .slice(0, BRAND_LIMIT);
        brands = ranked.map(({ key, sales, supply }) => ({
          name: supply!.name,
          count: supply!.count,
          cover: supply!.cover,
          sales,
        }));
        brandMetric = 'sales';
      } else {
        // Supply-side fallback: the sales pool is too thin to earn "best
        // selling" — rank by active listings and say so in the payload.
        brands = [...brandTally.values()]
          .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
          .slice(0, BRAND_LIMIT)
          .map(({ name, count, cover }) => ({ name, count, cover }));
        brandMetric = 'listings';
      }

      // ── Categories: taxonomy-merged department tally ──
      const vocabulary = await categoryFacetVocabulary(readDb);
      const categoryTally = new Map<string, { count: number; cover: string | null; newest: string }>();
      for (const row of scan.rows) {
        const raw = row.category?.trim();
        if (!raw) continue;
        const entry = vocabulary.get(raw.toLowerCase());
        if (!entry) continue; // unmapped legacy spelling — not a department
        const tally = categoryTally.get(entry.value);
        if (tally) {
          tally.count += 1;
          if (row.created_at > tally.newest) {
            tally.newest = row.created_at;
            tally.cover = row.image_url;
          }
        } else {
          categoryTally.set(entry.value, { count: 1, cover: row.image_url, newest: row.created_at });
        }
      }
      const categories = [...categoryTally.entries()]
        .map(([id, tally]) => ({ id, name: vocabulary.get(id.toLowerCase())?.label ?? id, count: tally.count, cover: tally.cover }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
        .slice(0, CATEGORY_LIMIT);

      return {
        ok: true,
        coverage,
        scanned,
        // Which claim the brand chips make — 'sales' (settled orders, the
        // Vinted "best selling" grammar) or 'listings' (supply-side
        // fallback when the sales pool is too thin). The client reads this
        // so the chip never overstates what the number is.
        brandMetric,
        brands: brands.length >= MIN_DISTINCT_BRANDS ? brands : [],
        categories,
      };
    } catch (err) {
      _request.log.warn({ err }, 'evergreen aggregate failed');
      reply.code(503);
      return { ok: false, error: 'Evergreen entries are temporarily unavailable', code: 'EVERGREEN_UNAVAILABLE' };
    }
  });
};
