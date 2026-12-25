import type { Listing, ListingSeller } from '../domain';
import { fetchJson, classifyNetworkError, type NetworkErrorType } from '../lib/apiClient';
import { mapBackendListings, friendlyBackendError } from './listingMapper';
import { appendListingFacetSelections } from './listingFacetParams';

/**
 * Typed failure metadata preserved to the UI boundary.
 *
 * The reference keeps error kind as data (a typed `NoticeType` drives
 * presentation; the RPC bus retains `MessageTimeoutException` /
 * `MessageIsErrorException`). Flattening to a string forced every screen to
 * re-guess the failure from copy. These fields are purely additive: the
 * existing `error?: string` remains the display string for every caller.
 */
export interface FeedErrorInfo {
  /** Classified transport/API category. `'cancelled'` is never a failure the
   *  user needs to recover from — a superseded/unmounted request. */
  errorKind: NetworkErrorType;
  /** True only when an immediate Retry can plausibly succeed. A caller
   *  cancellation, an offline device and a deterministic 4xx are not
   *  immediately retryable; they need a different recovery action. */
  retryable: boolean;
  /** Original error retained for diagnostics; never rendered as copy. */
  cause?: unknown;
}

const RETRYABLE_FEED_ERROR_KINDS: ReadonlySet<NetworkErrorType> = new Set<NetworkErrorType>([
  'timeout',
  'network',
  'server_error',
]);

/** Single classification point for all feed adapters. */
function describeFeedError(error: unknown): { error: string } & FeedErrorInfo {
  const errorKind = classifyNetworkError(error);
  return {
    error: friendlyBackendError(error),
    errorKind,
    retryable: RETRYABLE_FEED_ERROR_KINDS.has(errorKind),
    cause: error,
  };
}
interface FeedListingRow {
  id: string;
  sellerId: string;
  title: string;
  description: string;
  priceGbp: number;
  imageUrl: string | null;
  images: string[];
  status: string;
  category: string | null;
  brand: string | null;
  size: string | null;
  condition: string | null;
  /** Wishlist ("like") count (GAP-SOCIAL-01) — the tile's social-proof signal.
   *  0 is a real zero; absent means the wire didn't project it (never fabricated). */
  likes?: number | null;
  originalPriceGbp: number | null;
  createdAt: string;
  /** Paid-placement flag stamped by the server on sponsored feed units. */
  promoted?: boolean;
  /** Server-generated disclosure label ("Sponsored") — rendered verbatim. */
  disclosure?: string;
  /** Promotion id on promoted units — posted to /promotions/:id/click on
   *  tap-through. Absent on organic rows. */
  promotionId?: string | null;
  /**
   * Seller identity + published-review standing. The backend decorates this block
   * on every feed page (one batched read), including `rating`/`reviewCount`, so the
   * local/offline snapshot can answer a seller-rating floor the same way the live
   * listing routes do — the filter sheet counts this snapshot.
   */
  seller?: {
    id: string;
    username?: string | null;
    avatar?: string | null;
    rating?: number | null;
    reviewCount?: number | null;
    location?: string | null;
    verified?: boolean | null;
  } | null;
}

interface FeedPosterRow {
  id: string;
  creatorId: string;
  mediaUrl: string;
  caption: string;
  createdAt: string;
}

interface FeedLookRow {
  id: string;
  creatorId: string;
  title: string;
  mediaUrl: string;
  createdAt: string;
}

type HomeFeedUnitType = 'listing' | 'poster' | 'look';

interface HomeFeedUnit {
  id: string;
  type: HomeFeedUnitType;
  rank: number;
  data: FeedListingRow | FeedPosterRow | FeedLookRow;
}

interface HomeFeedResponse {
  items: HomeFeedUnit[];
  nextCursor?: string | null;
}

export interface HomeFeedResult {
  listings: Listing[];
  posterIds: string[];
  lookIds: string[];
  source: 'api';
  error?: string;
  /** True only when the request itself failed (transport/API error caught
   *  below). A successful response with zero listings reports the soft
   *  `error` string but is NOT a failure — consumers use this to decide
   *  whether last-good content should be kept (FRESH-02). */
  failed?: boolean;
  nextCursor?: string | null;
  /** Typed failure metadata. Present only on a caught failure; a successful
   *  empty feed carries no errorKind even when `error` holds soft copy. */
  errorKind?: NetworkErrorType;
  retryable?: boolean;
  cause?: unknown;
}

export async function fetchHomeFeed(
  cursor?: string | null,
  limit?: number,
): Promise<HomeFeedResult> {
  try {
    const params = new URLSearchParams();
    if (cursor) params.set('cursor', cursor);
    if (limit) params.set('limit', String(Math.min(Math.max(limit, 1), 100)));
    const qs = params.toString();

    const payload = await fetchJson<HomeFeedResponse>(`/feed/home${qs ? `?${qs}` : ''}`);
    const units = Array.isArray(payload.items) ? payload.items : [];

    const listingRows: FeedListingRow[] = [];
    const posterIds: string[] = [];
    const lookIds: string[] = [];

    for (const unit of units) {
      if (unit.type === 'listing') {
        listingRows.push(unit.data as FeedListingRow);
      } else if (unit.type === 'poster') {
        posterIds.push((unit.data as FeedPosterRow).id);
      } else if (unit.type === 'look') {
        lookIds.push((unit.data as FeedLookRow).id);
      }
    }

    const listings = mapBackendListings(listingRows);

    return {
      listings,
      posterIds,
      lookIds,
      source: 'api',
      nextCursor: payload.nextCursor ?? null,
      error: listings.length === 0 && !cursor ? 'Feed returned zero listings.' : undefined,
    };
  } catch (error) {
    return {
      listings: [],
      posterIds: [],
      lookIds: [],
      source: 'api',
      nextCursor: null,
      ...describeFeedError(error),
      failed: true,
    };
  }
}

export interface SearchApiResult {
  items: Array<{
    id: string;
    sellerId: string;
    title: string;
    description: string;
    /** Asking price in GBP major units — `null` when the search index row
     *  does not carry a price. Adapters must preserve null rather than
     *  fabricating £0. */
    priceGbp: number | null;
    imageUrl: string | null;
    rank: number;
    createdAt: string;
    seller?: ListingSeller | null;
    brand?: string | null;
    size?: string | null;
    condition?: string | null;
    category?: string | null;
    /** Who pays postage — `listings.shipping_payer`, projected by the search
     *  route beside the other row facts. A card may state the seller-covered
     *  promise and must state nothing for a buyer-paid row: the search index
     *  carries no priced delivery service, so an amount would be invented. */
    shippingPayer?: string | null;
    /** Native media pixel width, when the backend exposes it. Used to derive
     *  the tile aspect ratio instead of forcing a square crop. */
    mediaWidth?: number;
    /** Native media pixel height, when the backend exposes it. */
    mediaHeight?: number;
    /** Pre-computed cover aspect ratio (width / height), when the backend
     *  exposes it. Takes precedence over mediaWidth/mediaHeight. */
    aspectRatio?: number;
    /** Full image list when the backend serves it (the postgres search
     *  route returns `images`/`media` alongside the flat `imageUrl`). */
    images?: string[];
    /** Server-stamped paid-placement flag on sponsored result units. */
    promoted?: boolean | null;
    /** Server-generated disclosure label ("Sponsored") — verbatim only. */
    disclosure?: string | null;
    /** Promotion id on promoted units — posted to /promotions/:id/click on
     *  tap-through. Absent on organic rows. */
    promotionId?: string | null;
    /** Declared colour/material (migration 418) — the search route projects
     *  the generated columns; a row that declares neither stays null. */
    colour?: string | null;
    material?: string | null;
    /** Platform buyer-protection fee at the row's price — server-computed
     *  (lib/orderPricing.ts). The card's inclusive figure reads this, never
     *  a client-side rate. */
    buyerProtectionFeeGbp?: number | null;
    /** Wishlist ("like") count (GAP-SOCIAL-01) — the tile's social-proof signal.
     *  0 is a real zero; absent means the wire didn't project it. */
    likes?: number | null;
  }>;
  /** Authoritative count of matching catalogue items before paging. */
  total?: number;
  fallback?: boolean;
  /**
   * Retrieval capability metadata from the backend — which method produced
   * the results and, when a higher-capability method fell back, the honest
   * `fallbackReason`. Absent on client-side failures.
   */
  retrievalMeta?: {
    method: string;
    fallbackReason?: string;
    embedderConfigured?: boolean;
    searchEngineVersion?: string;
  };
  /** Live-index "did you mean" — present only when the server served the
   *  trigram fallback leg and resolved the query to a canonical live term
   *  above its confidence floor. Absent means no confident correction
   *  exists — the zero-result surface renders recovery, never a fabricated
   *  suggestion. */
  correction?: { term: string; similarity: number } | null;
  error?: string;
  errorKind?: NetworkErrorType;
  retryable?: boolean;
  cause?: unknown;
}

export type SearchAutocompleteSuggestionType = 'query' | 'item' | 'brand' | 'category';

export interface SearchAutocompleteSuggestion {
  text: string;
  type: SearchAutocompleteSuggestionType;
  score: number;
}

export interface SearchAutocompleteResult {
  suggestions: SearchAutocompleteSuggestion[];
  fromCache?: boolean;
  responseTimeMs?: number;
  error?: string;
  errorKind?: NetworkErrorType;
  retryable?: boolean;
  cause?: unknown;
}

/**
 * Production autocomplete backed by the search index.
 *
 * Keep this separate from full listing search: typeahead is a small,
 * latency-sensitive contract and must never depend on whichever feed rows
 * happen to be resident on the device.
 */
export async function fetchSearchAutocomplete(
  query: string,
  limit: number = 6,
): Promise<SearchAutocompleteResult> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return { suggestions: [] };

  const params = new URLSearchParams();
  params.set('q', trimmed);
  params.set('limit', String(Math.min(Math.max(limit, 1), 20)));

  try {
    const payload = await fetchJson<{
      ok: boolean;
      query: string;
      // The backend has two /search/autocomplete handlers. The
      // SearchAdapter-backed route (search.ts, registered last) returns
      // `string[]`; the postgres-backed route (searchExtended.ts) returns
      // `Array<{ text, type, score }>`. Normalise both shapes here so the
      // frontend is robust to whichever handler is active at runtime.
      suggestions: Array<string | {
        text: string;
        type?: SearchAutocompleteSuggestionType;
        score?: number;
      }>;
      fromCache?: boolean;
      responseTimeMs?: number;
    }>(`/search/autocomplete?${params.toString()}`);

    return {
      suggestions: (payload.suggestions ?? [])
        .map((suggestion) => {
          if (typeof suggestion === 'string') {
            return { text: suggestion.trim(), type: 'query' as const, score: 0 };
          }
          return {
            text: suggestion.text.trim(),
            type: suggestion.type ?? 'query',
            score: Number.isFinite(suggestion.score) ? Number(suggestion.score) : 0,
          };
        })
        .filter((suggestion) => suggestion.text.length > 0),
      fromCache: payload.fromCache,
      responseTimeMs: payload.responseTimeMs,
    };
  } catch (error) {
    return {
      suggestions: [],
      ...describeFeedError(error),
    };
  }
}

/** Backend sort contract for GET /search/listings — mirrors the zod enum in
 *  backend/api/src/routes/search.ts. `ending_soon` orders by the live
 *  auction end time (nulls last); the UI only offers it in auction
 *  contexts, but the param is honoured for any search. */
export type ListingSearchSort =
  | 'relevance'
  | 'recent'
  | 'price_asc'
  | 'price_desc'
  | 'most_liked'
  | 'ending_soon';

/** Filters accepted by GET /search/listings. All optional; omitted keys are
 *  not serialized into the request. */
export interface ListingSearchFilters {
  category?: string;
  condition?: string;
  /** Single size (legacy contract). Prefer `sizes` for multi-select. */
  size?: string;
  /** Multi-select filters — serialized as comma-separated lists. */
  brands?: string[];
  sizes?: string[];
  /** Multi-select declared colour/material (migration 418) — CSV against
   *  the generated columns; exact match, union semantics like brands. */
  colours?: string[];
  materials?: string[];
  priceMin?: number;
  priceMax?: number;
  /** "Open to offers" facet — true filters to listings whose seller
   *  accepts offers (listings.accepts_offers, migration 378). */
  acceptsOffers?: boolean;
  /** "Free delivery" facet (eBay/Vinted parity) — true filters to
   *  seller-covered postage (`shipping_payer = 'seller'`, the same fact the
   *  card's postage claim reads). Server-side over the whole catalogue. */
  freeDelivery?: boolean;
  /** Seller-rating floor (0–5) — the strict /search/listings predicate:
   *  unrated sellers are excluded even at 0 ("no rating" is not a good
   *  rating). Omitted = no floor. */
  minSellerRating?: number;
  sort?: ListingSearchSort;
  page?: number;
}

export async function searchListingsFromApi(
  query: string,
  limitOrFilters?: number | (ListingSearchFilters & { limit?: number }),
): Promise<SearchApiResult> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return { items: [] };

  const options: ListingSearchFilters & { limit?: number } =
    typeof limitOrFilters === 'number' ? { limit: limitOrFilters } : (limitOrFilters ?? {});

  const params = new URLSearchParams();
  params.set('q', trimmed);
  if (options.limit) params.set('limit', String(Math.min(options.limit, 100)));
  if (options.category) params.set('category', options.category);
  if (options.condition) params.set('condition', options.condition);
  if (options.size) params.set('size', options.size);
  appendListingFacetSelections(params, options);
  if (options.priceMin != null) params.set('priceMin', String(options.priceMin));
  if (options.priceMax != null) params.set('priceMax', String(options.priceMax));
  if (options.acceptsOffers) params.set('acceptsOffers', '1');
  if (options.freeDelivery) params.set('freeDelivery', '1');
  if (options.minSellerRating !== undefined) params.set('minSellerRating', String(options.minSellerRating));
  if (options.sort && options.sort !== 'relevance') params.set('sort', options.sort);
  if (options.page && options.page > 1) params.set('page', String(options.page));

  try {
    const payload = await fetchJson<{
      ok: boolean;
      query: string;
      fallback?: boolean;
      total?: number;
      retrievalMeta?: SearchApiResult['retrievalMeta'];
      correction?: { term?: unknown; similarity?: unknown };
      items: SearchApiResult['items'] }>(
      `/search/listings?${params.toString()}`
    );
    const rawCorrection = payload.correction;
    const correction =
      rawCorrection && typeof rawCorrection.term === 'string' && rawCorrection.term.trim().length > 0
        ? {
            term: rawCorrection.term.trim(),
            similarity: typeof rawCorrection.similarity === 'number' ? rawCorrection.similarity : 0,
          }
        : null;
    return {
      items: payload.items ?? [],
      ...(typeof payload.total === 'number' && Number.isSafeInteger(payload.total) && payload.total >= 0
        ? { total: payload.total } : {}),
      fallback: payload.fallback ?? false,
      retrievalMeta: payload.retrievalMeta,
      correction,
    };
  } catch (error) {
    return {
      items: [],
      ...describeFeedError(error),
    };
  }
}

export interface TrendingSearchItem {
  query: string;
  frequency: number;
}

/**
 * Real trending searches from the backend query-frequency tracker.
 * Returns an empty list when there is no real trend data — callers must
 * not fabricate trends in that case (AGENTS.md §11).
 */
export async function fetchTrendingSearches(
  limit: number = 6,
): Promise<{ items: TrendingSearchItem[]; error?: string } & Partial<FeedErrorInfo>> {
  try {
    const payload = await fetchJson<{ ok: boolean; items: TrendingSearchItem[] }>(
      `/search/trending?limit=${Math.min(Math.max(limit, 1), 20)}`
    );
    return { items: (payload.items ?? []).filter((i) => typeof i.query === 'string' && i.query.length > 0) };
  } catch (error) {
    return { items: [], ...describeFeedError(error) };
  }
}
