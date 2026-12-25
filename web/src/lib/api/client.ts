/**
 * Data access layer — one interface, two backends:
 *  - "fixture": bundled design dataset (NEXT_PUBLIC_DATA_MODE=fixture — an
 *    explicit demo choice; production fails closed without an API base or an
 *    explicit mode, and an API base alone selects live — see lib/dataMode)
 *  - "live":    the Thryftverse backend API (backend/api routes, same as mobile)
 *
 * Screens consume hooks from lib/hooks — never fetch directly.
 * Live mode delegates to lib/api/services/* which hit the same versioned
 * endpoints (`{NEXT_PUBLIC_API_BASE_URL}/api/v1/*`) the mobile app uses.
 */

import { resolveDataMode } from '../dataMode';

import type {
  Conversation,
  DiscoveryFeedUnit,
  Listing,
  Order,
  User,
} from '@/lib/contracts/domain';
import { mapListingToDiscoverySummary } from '@/lib/contracts/domain';
import {
  CONVERSATIONS,
  LISTINGS,
  MY_LISTINGS,
  NOTIFICATION_FEED,
  ORDERS,
  STORY_RAIL,
  USERS,
  listingById,
  listingsBySeller,
  userById,
  LOOKS,
  POSTERS,
  MOODBOARDS,
  REVIEWS,
} from '@/lib/data/fixtures';
import * as listingsService from './services/listings';
import type {
  ListingFilters,
  SortKey,
} from '@/components/filters/filterTypes';
import * as feedService from './services/feed';
import * as usersService from './services/users';
import * as chatService from './services/chat';
import * as notificationsService from './services/notifications';
import * as commerceService from './services/commerce';
import * as socialService from './services/social';

export const DATA_MODE = resolveDataMode(
  process.env.NEXT_PUBLIC_DATA_MODE,
  process.env.NEXT_PUBLIC_API_BASE_URL,
);

// Fixture latency — opt-in via NEXT_PUBLIC_SIMULATE_LATENCY=1. It keeps
// skeleton states honest in dev/demo, but the default fixture read must
// not pay a serialized 120ms floor on every query (waterfalls stack it).
const tick = (ms = 120) =>
  process.env.NEXT_PUBLIC_SIMULATE_LATENCY === '1'
    ? new Promise((r) => setTimeout(r, ms))
    : Promise.resolve();

export interface FeedPage {
  units: DiscoveryFeedUnit[];
  nextCursor: string | null;
  /** listingId → composition-serve attribution, present when the live
   *  feed came from /feed/discover (the serve's inspectable decision
   *  block — reason codes flow to FeedExplanationSheet). Fixture mode
   *  omits it — no serve ran. */
  metaByListing?: Record<string, feedService.ComposedFeedMeta>;
}

/** SortKey → wire enum, per endpoint contract. /search/listings ranks by
 *  `relevance`; /listings' nearest equivalent is `recommended`.
 *  `discount-desc` has no backend enum — the fetch keeps the default
 *  ranking and RefinedResults re-sorts the loaded set client-side
 *  (same contract as the colour facet). `delivered-asc` is client-only
 *  too — no backend delivered-price enum exists, so the wire asks for
 *  the nearest honest order (sticker price low→high) and the client
 *  re-sorts by landed cost. */
const SEARCH_SORT_WIRE: Record<SortKey, string> = {
  relevance: 'relevance',
  newest: 'recent',
  'most-liked': 'most_liked',
  'price-asc': 'price_asc',
  'price-desc': 'price_desc',
  'delivered-asc': 'price_asc',
  'discount-desc': 'relevance',
  'ending-soon': 'ending_soon',
};

const BROWSE_SORT_WIRE: Record<SortKey, string> = {
  relevance: 'recommended',
  newest: 'newest',
  'most-liked': 'most_liked',
  'price-asc': 'price_asc',
  'price-desc': 'price_desc',
  'delivered-asc': 'price_asc',
  'discount-desc': 'recommended',
  'ending-soon': 'ending_soon',
};

async function fetchFeedFixture(_cursor?: string): Promise<FeedPage> {
  await tick();
  // Authored feed: interleave listing units with look/poster/moodboard/editorial
  // breaks — the Discover feed is an authored canvas, not a uniform catalogue.
  const listings = LISTINGS.map((l) => mapListingToDiscoverySummary(l));
  const units: DiscoveryFeedUnit[] = [];
  const look = LOOKS[0];
  const poster = POSTERS[0];
  const moodboard = MOODBOARDS[0];

  listings.forEach((listing, i) => {
    units.push({ type: 'listing', id: `listing-${listing.id}`, listing });
    if (i === 5 && look) {
      units.push({
        type: 'look',
        id: `look-${look.id}`,
        lookId: look.id,
        coverImageUri: look.coverImageUri,
        coverAspectRatio: look.coverAspectRatio,
        coverWidth: look.coverWidth ?? null,
        coverHeight: look.coverHeight ?? null,
        creatorUsername: userById(look.creatorId)?.username ?? null,
        creatorAvatarUri: userById(look.creatorId)?.avatar ?? null,
        itemCount: look.itemIds.length,
      });
    }
    if (i === 11 && poster) {
      units.push({
        type: 'poster',
        id: `poster-${poster.id}`,
        storyId: poster.id,
        coverUri: poster.coverUri,
        aspectRatio: poster.aspectRatio,
        coverWidth: poster.coverWidth ?? null,
        coverHeight: poster.coverHeight ?? null,
        authorUsername: userById(poster.authorId)?.username ?? null,
        authorAvatarUri: userById(poster.authorId)?.avatar ?? null,
      });
    }
    if (i === 17 && moodboard) {
      units.push({
        type: 'moodboard',
        id: `mb-${moodboard.id}`,
        moodboardId: moodboard.id,
        coverUri: moodboard.coverUri,
        aspectRatio: moodboard.aspectRatio,
        coverWidth: moodboard.coverWidth ?? null,
        coverHeight: moodboard.coverHeight ?? null,
        title: moodboard.title,
        ownerUsername: userById(moodboard.ownerId)?.username ?? null,
      });
    }
    if (i === 23) {
      units.push({
        type: 'editorial',
        id: 'editorial-galleria-aw',
        mediaUri:
          'https://images.unsplash.com/photo-1539109136881-3be0616acf4b?auto=format&fit=crop&w=900&q=80',
        aspectRatio: 0.75,
        headline: 'The Autumn Issue',
        kicker: 'Galleria',
        href: '/galleria',
      });
    }
    if (i === 28) {
      const picks = [...listings]
        .sort((a, b) => (b.likes ?? 0) - (a.likes ?? 0))
        .slice(0, 4);
      if (picks.length) {
        units.push({
          type: 'recommendation_break',
          id: 'rec-break-most-wanted',
          headline: 'Most wanted this week',
          listings: picks,
        });
      }
    }
  });
  // Featured rhythm — occasional double-width listing breaks the uniform
  // scan pattern (mobile FEATURED_RHYTHM parity; span lands on a media-
  // strong tile so the composition stays editorial, not promotional).
  [7, 15].forEach((idx) => {
    const unit = units[idx];
    if (unit?.type === 'listing') unit.span = 2;
  });
  return { units, nextCursor: null };
}

async function fetchFeedLive(cursor?: string, signal?: AbortSignal): Promise<FeedPage> {
  // GET /feed/discover — the constrained-composition serve (max-3-
  // consecutive-type, 30% seller cap, freshness floor) replaces the
  // chronological /feed/home merge for the guest/baseline read; typed
  // units are the same envelope, keyed on an opaque cursor, and each
  // carries decision.reasonCodes the explanation sheet renders.
  const page = await feedService.fetchDiscoverFeed(signal, { cursor: cursor ?? undefined });
  const units: DiscoveryFeedUnit[] = page.units
    .map((u): DiscoveryFeedUnit | null => {
      if (u.kind === 'listing' && u.listing) {
        return {
          type: 'listing' as const,
          id: `listing-${u.listing.id}`,
          listing: mapListingToDiscoverySummary(u.listing),
        };
      }
      if (u.kind === 'look' && u.look) {
        return {
          type: 'look' as const,
          id: `look-${u.look.id}`,
          lookId: u.look.id,
          coverImageUri: u.look.coverImageUri,
          coverAspectRatio: u.look.coverAspectRatio,
          coverWidth: u.look.coverWidth ?? null,
          coverHeight: u.look.coverHeight ?? null,
          creatorUsername: u.look.creatorUsername ?? null,
          creatorAvatarUri: u.look.creatorAvatar ?? null,
          itemCount: u.look.itemIds.length,
        };
      }
      if (u.kind === 'poster' && u.poster) {
        return {
          type: 'poster' as const,
          // poster.id IS the story id — the feed service resolves the
          // frame row to its parent story before it reaches here.
          id: `poster-${u.poster.id}`,
          storyId: u.poster.id,
          coverUri: u.poster.coverUri,
          aspectRatio: u.poster.aspectRatio,
          coverWidth: u.poster.coverWidth ?? null,
          coverHeight: u.poster.coverHeight ?? null,
          authorUsername: u.poster.authorUsername ?? null,
          authorAvatarUri: u.poster.authorAvatar ?? null,
        };
      }
      if (u.kind === 'moodboard' && u.moodboard) {
        return {
          type: 'moodboard' as const,
          id: `mb-${u.moodboard.id}`,
          moodboardId: u.moodboard.id,
          coverUri: u.moodboard.coverUri,
          aspectRatio: u.moodboard.aspectRatio ?? null,
          coverWidth: u.moodboard.coverWidth ?? null,
          coverHeight: u.moodboard.coverHeight ?? null,
          title: u.moodboard.title ?? null,
          ownerUsername: u.moodboard.curator ?? null,
        };
      }
      return null;
    })
    .filter((u): u is DiscoveryFeedUnit => u !== null);
  return { units, nextCursor: page.nextCursor, metaByListing: page.metaByListing };
}

export const data = {
  /** Catalogue retrieval — one method, two backend contracts:
   *  - a usable query (≥2 chars) → GET /search/listings (ranked, page-
   *    based; the service synthesises the cursor contract)
   *  - browse / category / facets-only / short query → GET /listings
   *    (cursor pagination, slug-tolerant category).
   *  `filters`/`sort` are forwarded server-side so refinement, ordering
   *  and the result count are truthful over the whole catalogue, not the
   *  first page. Fixture mode applies the same predicates locally. */
  async listings(
    params: {
      category?: string;
      query?: string;
      cursor?: string;
      /** Page-number anchor for `?page=N` deep links — only the first
       *  fetch of a run carries it; continuation still walks `cursor`.
       *  Both live contracts support it: /search/listings is page-based
       *  natively, /listings reads it as an OFFSET. */
      page?: number;
      limit?: number;
      filters?: ListingFilters;
      sort?: SortKey;
      subcategory?: string;
      signal?: AbortSignal;
    } = {},
  ): Promise<listingsService.ListingPage> {
    const { category, query, cursor, page, limit, signal, filters, sort, subcategory } = params;
    if (DATA_MODE === 'live') {
      const scopedCategory = category && category !== 'All' ? category : undefined;
      const q = query?.trim();
      if (q && q.length >= 2) {
        return listingsService.searchListings(
          {
            q,
            category: scopedCategory,
            categories: filters?.categories,
            conditions: filters?.conditions,
            brands: filters?.brands,
            sizes: filters?.sizes,
            // Declared colour/material (migration 418) + the seller-rating
            // floor ride the wire now — server truth over the whole
            // catalogue, not a loaded-page narrow.
            colours: filters?.colours,
            materials: filters?.materials,
            priceMin: filters?.priceMin ?? undefined,
            priceMax: filters?.priceMax ?? undefined,
            includeSold: filters?.includeSold || undefined,
            // The ?offers=1 sheet toggle rides the wire now — server
            // truth on listings.accepts_offers, not a loaded-page narrow.
            acceptsOffers: filters?.openToOffers || undefined,
            // "Free delivery" rides the wire now — the server predicate is
            // the SAME `shipping_payer = 'seller'` fact the facet chip count
            // and the tile postage claim read; the page narrows over the
            // whole catalogue, not the loaded page.
            freeDelivery: filters?.freeDelivery || undefined,
            minSellerRating: filters?.minSellerRating ?? undefined,
            sort: sort ? SEARCH_SORT_WIRE[sort] : undefined,
            // /search/listings' `cursor` IS the page number — an anchor
            // is just the first fetch's page index.
            cursor: cursor ?? (page !== undefined && page > 1 ? String(page) : undefined),
            limit,
          },
          signal,
        );
      }
        return listingsService.fetchListings(
          {
            // /listings accepts q≥1 — a one-char browse query still narrows.
            q: q || undefined,
            category: scopedCategory,
            categories: filters?.categories,
            subcategory,
            brands: filters?.brands,
            sizes: filters?.sizes,
            conditions: filters?.conditions,
            colours: filters?.colours,
            materials: filters?.materials,
            minPrice: filters?.priceMin ?? undefined,
            maxPrice: filters?.priceMax ?? undefined,
            includeSold: filters?.includeSold || undefined,
            acceptsOffers: filters?.openToOffers || undefined,
            freeDelivery: filters?.freeDelivery || undefined,
            minSellerRating: filters?.minSellerRating ?? undefined,
            sort: sort ? BROWSE_SORT_WIRE[sort] : undefined,
          cursor,
          page,
          limit,
        },
        signal,
      );
    }
    await tick();
    let out = LISTINGS;
    if (category && category !== 'All') {
      const c = category.toLowerCase();
      out = out.filter(
        (l) => l.category.toLowerCase() === c || l.subcategory?.toLowerCase() === c,
      );
    }
    if (query) {
      const q = query.toLowerCase();
      out = out.filter(
        (l) =>
          l.title.toLowerCase().includes(q) ||
          l.brand?.toLowerCase().includes(q) ||
          l.category.toLowerCase().includes(q) ||
          l.subcategory?.toLowerCase().includes(q),
      );
    }
    if (subcategory) {
      const s = subcategory.toLowerCase();
      out = out.filter((l) => l.subcategory?.toLowerCase() === s);
    }
    // Fixture parity with the live contract — the facet groups the server
    // narrows by are applied here too (OR within a group, AND across).
    if (filters) {
      const cats = filters.categories.map((c) => c.toLowerCase());
      const brands = filters.brands.map((b) => b.toLowerCase());
      const sizes = filters.sizes.map((s) => s.toLowerCase());
      if (!filters.includeSold) {
        out = out.filter((l) => !l.isSold && l.status !== 'sold');
      }
      if (cats.length > 0) out = out.filter((l) => cats.includes(l.category.toLowerCase()));
      if (filters.conditions.length > 0) {
        out = out.filter((l) => filters.conditions.includes(l.condition));
      }
      if (brands.length > 0) {
        out = out.filter((l) =>
          brands.some((b) => (l.brand ?? '').toLowerCase().includes(b)),
        );
      }
      if (sizes.length > 0) {
        out = out.filter((l) =>
          sizes.some((s) => (l.size ?? '').toLowerCase().includes(s)),
        );
      }
      if (filters.priceMin != null) out = out.filter((l) => l.price >= filters.priceMin!);
      if (filters.priceMax != null) out = out.filter((l) => l.price <= filters.priceMax!);
    }
    // Paged reads slice the filtered fixture set — opt-in only: a bare
    // call still returns the whole corpus (fixture /search matches
    // client-side over all of LISTINGS, so default reads can't page).
    // `cursor` is a numeric offset here; `page` mirrors the wire anchor.
    const pageSize = Math.max(1, limit ?? 100);
    const startIndex =
      cursor != null
        ? Math.max(0, Number.parseInt(cursor, 10) || 0)
        : page !== undefined && page > 0
          ? (page - 1) * pageSize
          : null;
    if (startIndex === null) {
      return { items: out, nextCursor: null, total: out.length };
    }
    const items = out.slice(startIndex, startIndex + pageSize);
    const end = startIndex + items.length;
    return {
      items,
      nextCursor: end < out.length ? String(end) : null,
      total: out.length,
    };
  },

  /**
   * Price-histogram facet — GET /search/price-histogram in live mode.
   * The request deliberately omits the price bounds: the histogram IS
   * the domain, so it always describes the set under the non-price
   * facets (the same scope rule the slider's unfiltered span followed
   * before the endpoint existed). Client-only facets (onSale,
   * freeDelivery) have no backend predicate and stay out of scope;
   * colour and material ride the wire since migration 418, so the
   * histogram domain describes the same filtered set the results do.
   * Fixture mode IS the backend — it buckets the fixture corpus under
   * the same predicates with the same integer-pence layout, so the bars
   * are still a real distribution, never a fabricated one.
   */
  async priceHistogram(
    params: {
      query?: string;
      category?: string;
      subcategory?: string;
      filters?: ListingFilters;
      buckets?: number;
    } = {},
    signal?: AbortSignal,
  ): Promise<listingsService.PriceHistogramResult | null> {
    const { query, category, subcategory, filters, buckets = 20 } = params;
    if (DATA_MODE === 'live') {
      return listingsService.fetchPriceHistogram(
        {
          q: query?.trim() || undefined,
          category: category && category !== 'All' ? category : undefined,
          categories: filters?.categories,
          subcategory,
          brands: filters?.brands,
          sizes: filters?.sizes,
          conditions: filters?.conditions,
          colours: filters?.colours,
          materials: filters?.materials,
          includeSold: filters?.includeSold || undefined,
          acceptsOffers: filters?.openToOffers || undefined,
          minSellerRating: filters?.minSellerRating ?? undefined,
          buckets,
        },
        signal,
      );
    }
    await tick();
    // Fixture parity — the same scope predicates data.listings applies,
    // minus the price bounds.
    let pool = LISTINGS;
    if (category && category !== 'All') {
      const c = category.toLowerCase();
      pool = pool.filter(
        (l) => l.category.toLowerCase() === c || l.subcategory?.toLowerCase() === c,
      );
    }
    if (query) {
      const q = query.toLowerCase();
      pool = pool.filter(
        (l) =>
          l.title.toLowerCase().includes(q) ||
          l.brand?.toLowerCase().includes(q) ||
          l.category.toLowerCase().includes(q) ||
          l.subcategory?.toLowerCase().includes(q),
      );
    }
    if (subcategory) {
      const s = subcategory.toLowerCase();
      pool = pool.filter((l) => l.subcategory?.toLowerCase() === s);
    }
    if (filters) {
      const cats = filters.categories.map((c) => c.toLowerCase());
      const brands = filters.brands.map((b) => b.toLowerCase());
      const sizes = filters.sizes.map((s) => s.toLowerCase());
      if (!filters.includeSold) {
        pool = pool.filter((l) => !l.isSold && l.status !== 'sold');
      }
      if (cats.length > 0) {
        pool = pool.filter((l) => cats.includes(l.category.toLowerCase()));
      }
      if (filters.conditions.length > 0) {
        pool = pool.filter((l) => filters.conditions.includes(l.condition));
      }
      if (brands.length > 0) {
        pool = pool.filter((l) =>
          brands.some((b) => (l.brand ?? '').toLowerCase().includes(b)),
        );
      }
      if (sizes.length > 0) {
        pool = pool.filter((l) =>
          sizes.some((s) => (l.size ?? '').toLowerCase().includes(s)),
        );
      }
    }
    const pence = pool
      .map((l) => Math.round(l.price * 100))
      .filter((p) => Number.isFinite(p));
    if (pence.length === 0) {
      return { minPence: null, maxPence: null, bucketWidthPence: null, buckets: [] };
    }
    const minPence = Math.min(...pence);
    const maxPence = Math.max(...pence);
    // Degenerate domain — same honesty rule as the wire contract.
    if (minPence === maxPence) {
      return { minPence, maxPence, bucketWidthPence: null, buckets: [] };
    }
    const positions = maxPence - minPence + 1;
    const wanted = Math.min(Math.max(1, Math.floor(buckets)), 30);
    const widthPence = Math.max(1, Math.ceil(positions / wanted));
    const bucketCount = Math.ceil(positions / widthPence);
    const counts = new Array<number>(bucketCount).fill(0);
    for (const p of pence) {
      const idx = Math.min(bucketCount - 1, Math.floor((p - minPence) / widthPence));
      counts[idx] += 1;
    }
    return {
      minPence,
      maxPence,
      bucketWidthPence: widthPence,
      buckets: counts.map((count, i) => ({
        startPence: minPence + i * widthPence,
        endPence: Math.min(minPence + (i + 1) * widthPence - 1, maxPence),
        count,
      })),
    };
  },

  async feed(cursor?: string, signal?: AbortSignal): Promise<FeedPage> {
    if (DATA_MODE === 'live') {
      return fetchFeedLive(cursor, signal);
    }
    return fetchFeedFixture(cursor);
  },

  async listing(id: string, signal?: AbortSignal): Promise<Listing | null> {
    if (DATA_MODE === 'live') {
      return listingsService.fetchListingById(id, signal);
    }
    await tick();
    return listingById(id) ?? null;
  },

  async sellerListings(sellerId: string, signal?: AbortSignal): Promise<Listing[]> {
    if (DATA_MODE === 'live') {
      // The flat Listing[] contract predates keyset pagination — a
      // one-shot first page silently dropped every listing past the
      // limit. Walk the cursor so consumers (closet collection, seller
      // rails) see the real inventory. Bounded so a looping cursor
      // still terminates.
      const items: Listing[] = [];
      const seenIds = new Set<string>();
      let cursor: string | undefined;
      for (let guard = 0; guard < 25; guard += 1) {
        const page = await listingsService.fetchSellerListings(
          sellerId,
          { cursor, limit: 200 },
          signal,
        );
        for (const item of page.items) {
          if (!seenIds.has(item.id)) {
            seenIds.add(item.id);
            items.push(item);
          }
        }
        // Bail on a non-advancing cursor (server echoing the same token)
        // so the walk can't re-push the same page 25x.
        if (!page.nextCursor || page.nextCursor === cursor) break;
        cursor = page.nextCursor;
      }
      return items;
    }
    await tick();
    return listingsBySeller(sellerId);
  },

  async user(id: string, signal?: AbortSignal): Promise<User | null> {
    if (DATA_MODE === 'live') {
      return usersService.fetchUserProfile(id, signal);
    }
    await tick();
    return userById(id) ?? null;
  },

  async userByUsername(username: string, signal?: AbortSignal): Promise<User | null> {
    if (DATA_MODE === 'live') {
      return usersService.fetchUserByUsername(username, signal);
    }
    await tick();
    return USERS.find((u) => u.username === username) ?? null;
  },

  async reviews(
    userId: string,
    signal?: AbortSignal,
    opts?: { limit?: number; cursor?: string },
  ): Promise<usersService.UserReviewsResult> {
    if (DATA_MODE === 'live') {
      return usersService.fetchUserReviews(userId, { signal, ...opts });
    }
    await tick();
    // Fixture corpus is a single page — no cursor, honest null.
    return { reviews: REVIEWS.filter((r) => r.userId === userId), summary: null };
  },

  async conversations(currentUserId?: string, signal?: AbortSignal): Promise<Conversation[]> {
    if (DATA_MODE === 'live') {
      return chatService.fetchConversations(currentUserId, signal);
    }
    await tick();
    return CONVERSATIONS;
  },

  async conversation(
    id: string,
    currentUserId?: string,
    signal?: AbortSignal,
  ): Promise<Conversation | null> {
    if (DATA_MODE === 'live') {
      return chatService.fetchConversation(id, currentUserId, signal);
    }
    await tick();
    return CONVERSATIONS.find((c) => c.id === id) ?? null;
  },

  /** Badge count — the count-only endpoint; the full feed fetch is for
   *  the /notifications page, not the chrome. */
  async unreadNotificationCount(signal?: AbortSignal): Promise<number> {
    if (DATA_MODE === 'live') {
      return notificationsService.fetchUnreadNotificationCount(signal);
    }
    await tick();
    return NOTIFICATION_FEED.filter((n) => n.unread).length;
  },

  /** Story rail entries — GET /poster-stories, the same id namespace the
   *  /poster/[id] viewer resolves (feed poster units are `posters` rows,
   *  not stories — deriving the rail from them dead-ends every tap). */
  async posterStories(signal?: AbortSignal): Promise<
    { id: string; username: string; avatar: string; coverUri: string; seen?: boolean }[]
  > {
    if (DATA_MODE === 'live') {
      const stories = await socialService.fetchPosterStories(signal);
      return stories.map((s) => ({
        id: s.id,
        username: s.creator.username ?? '',
        avatar: s.creator.avatar ?? '',
        // Rail cover = first frame's media (posterUrl for video frames).
        coverUri: s.frames[0]?.posterUrl ?? s.frames[0]?.mediaUrl ?? '',
        seen: s.seenByViewer,
      }));
    }
    await tick();
    return STORY_RAIL;
  },

  async orders(signal?: AbortSignal): Promise<Order[]> {
    if (DATA_MODE === 'live') {
      const page = await commerceService.fetchOrders({}, signal);
      return page.baseOrders;
    }
    await tick();
    return ORDERS;
  },

  async myListings(signal?: AbortSignal): Promise<Listing[]> {
    if (DATA_MODE === 'live') {
      // Owner inventory is unbounded — walk the keyset cursor so the
      // profile shop count and management surfaces reflect the whole
      // closet, not just the first 200 rows. Bounded so a looping
      // cursor still terminates.
      const items: Listing[] = [];
      const seenIds = new Set<string>();
      let cursor: string | undefined;
      for (let guard = 0; guard < 25; guard += 1) {
        const page = await listingsService.fetchMyListings({ cursor }, signal);
        for (const item of page.items) {
          if (!seenIds.has(item.id)) {
            seenIds.add(item.id);
            items.push(item);
          }
        }
        // Bail on a non-advancing cursor — same guard as sellerListings.
        if (!page.nextCursor || page.nextCursor === cursor) break;
        cursor = page.nextCursor;
      }
      return items;
    }
    await tick();
    return MY_LISTINGS;
  },

  async sendMessage(
    conversationId: string,
    input: { text?: string; mediaUri?: string; mediaType?: 'image' | 'video' },
    currentUserId?: string,
  ): Promise<void> {
    if (DATA_MODE === 'live') {
      await chatService.sendChatMessage(conversationId, input, currentUserId);
      return;
    }
    await tick(60);
    const convo = CONVERSATIONS.find((c) => c.id === conversationId);
    convo?.messages.push({
      id: `local-${Date.now()}`,
      senderId: 'me',
      sender: 'me',
      text: input.text,
      mediaUri: input.mediaUri,
      mediaType: input.mediaType,
      type: input.mediaUri ? 'media' : 'text',
      timestamp: new Date().toISOString(),
      readStatus: 'sent',
    });
  },
};

export { LOOKS, POSTERS, MOODBOARDS };
