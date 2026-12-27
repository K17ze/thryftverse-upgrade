import type { StorefrontPolicies } from './storefrontApi';
import { appendListingFacetSelections } from './listingFacetParams';
import { fetchJson } from '../lib/apiClient';
import {
  mapBackendListingToListing,
  mapBackendListings,
  friendlyBackendError,
} from './listingMapper';
import type { DisplayReadyListing } from './listingMapper';
import type { ListingMediaRecord } from '../contracts/listingMedia';
import type { SupportedCurrencyCode } from '../constants/currencies';
import type { ListingAttributes } from './categoryAttributes';
import {parseSellerSustainabilityTags} from '../../../packages/contracts/sustainabilityTags';
import type { ListingHoldSource } from '../../../packages/domain/listingHold';

export interface ListingSeller {
  id: string;
  username: string | null;
  avatar: string | null;
  rating?: number | null;
  reviewCount?: number | null;
  /** Share of scored 4-5★ reviews, whole percent — null when unrated.
   *  Trimmed trust projection; fail-closed like every other trust field. */
  positiveFeedbackPct?: number | null;
  /** Three-way review decomposition over the same scored set. */
  positiveReviews?: number | null;
  neutralReviews?: number | null;
  negativeReviews?: number | null;
  location?: string | null;
  verified?: boolean | null;
  /** Trimmed trust projection embedded by GET /listings/:id — the same
   *  aggregates GET /sellers/:id computes, so the PDP seller card renders
   *  real facts on first paint instead of waiting for the second fetch.
   *  Absent on feed/search payloads that only carry identity fields. */
  completedSales?: number | null;
  responseRate?: number | null;
  memberSince?: string | null;
  /** Seller transaction gates projected by GET /listings/:id from the same
   * reach and effective-away rules used by commerce writes. Absent on legacy
   * feed/search payloads; absence is unknown, never an eligible default. */
  reachState?: 'normal' | 'limited' | 'suspended' | null;
  holidayMode?: boolean | null;
  holidayModeUntil?: string | null;
  awayMessage?: string | null;
}

/** One priced delivery service inside `shippingOptions.options`
 *  (migration-395 listings.shipping_options JSONB — the GAP wire shape
 *  mirrored by backend/api/src/lib/listingCommerceFields.ts). */
export interface ListingShippingOptionPayload {
  key: string;
  label: string;
  priceGbp: number;
  estimatedDays: string;
}

/** Structured shipping model emitted on the PDP detail payload —
 *  `mode` drives the summary grammar; `options` carries the seller's
 *  declared services; `dispatchDays`/`localPickup` are optional facts. */
export interface ListingShippingOptionsPayload {
  mode: 'flat' | 'calculated' | 'free';
  options: ListingShippingOptionPayload[];
  dispatchDays?: number;
  localPickup?: boolean;
}

/** The same object on the write side (create body / PATCH whitelist).
 *  Validated by backend/api/src/lib/listingCommerceFields.ts, which rejects
 *  unknown keys rather than ignoring them. */
export type ListingShippingOptionsInput = ListingShippingOptionsPayload;

/** Seller-authored return terms on the write side — the stored contract,
 *  not the PDP's resolved `returnPolicy` view above (that one is tri-state
 *  and may carry the statutory fallback). A refused policy carries nothing
 *  else: the server normalises `{ accepted: false }` to exactly that
 *  (lib/listingCommerceFields.ts) because a window, a refund type and a
 *  return-postage payer only exist for returns the seller accepts. */
export type ListingReturnPolicyInput =
  | { accepted: false }
  | {
      accepted: true;
      windowDays: number;
      refundType: 'money_back' | 'money_back_or_replacement';
      returnShippingPayer: 'buyer' | 'seller';
    };

export interface ListingEngagementSummaryApi {
  listingId: string;
  likes: number;
  views?: number;
  saves?: number;
  wishlistCount: number | null;
  collectionSaveCount: number | null;
  activeOfferCount: number | null;
  questionCount: number;
  answeredQuestionCount: number;
  /** Owner-only cockpit facts — emitted solely for the seller's own read
   * (null on every other read). A null means 'not carried', never 'zero'. */
  viewCount?: number | null;
  unitsSold?: number | null;
  generatedAt: string;
}

export type { ListingCondition } from '../contracts/taxonomy';
import type { ListingCondition } from '../contracts/taxonomy';

/**
 * What a payload may claim about a listing's status. The meaning of each claim belongs to
 * packages/domain/listingStatus.js, which `services/listingMapper.ts` applies at this boundary;
 * 'reserved' and 'removed' stay listed because they are spellings payloads have used, and the
 * shared vocabulary resolves them (a sale pending payment belongs in the Sold bucket, 'removed' is
 * the schema's 'deleted'). 'unknown' is this client's sentinel for a claim the schema cannot hold —
 * it is never sent to the API.
 *
 * The set the `listings.status` constraint admits is seven: draft, active, paused, sold, deleted,
 * risk_pending, scheduled (migration 395). 'scheduled' is reachable from this app's own Sell flow —
 * `scheduledAt` is sent, the API lands `status='scheduled'` — so a client that cannot name it
 * renders a queued listing as unknown.
 */
export type ListingLifecycleStatus =
  | 'draft'
  | 'active'
  | 'paused'
  | 'reserved'
  | 'sold'
  | 'deleted'
  | 'removed'
  | 'scheduled'
  // Real server status: a publish/edit held by the risk or text-moderation
  // gate. Owner transitions are refused while held — surfaces must render
  // it as "under review", never collapse it into 'active'/'unknown'.
  | 'risk_pending'
  | 'unknown';

export interface Listing {
  id: string;
  title: string | null;
  brand: string | null;
  size: string | null;
  condition: ListingCondition | null;
  price: number | null;
  originalPrice?: number;
  priceWithProtection?: number;
  images: string[];
  /** Canonical media records (derivatives, blurhash/LQIP, focal point,
   *  poster). Supplements the flat `images` array — prefer this when a
   *  consumer needs placeholders, sized renditions or art direction. */
  media?: ListingMediaRecord[];
  mediaAspectRatio?: number | null;
  mediaWidth?: number | null;
  mediaHeight?: number | null;
  likes: number;
  views?: number;
  /** Units still purchasable (migration 392). `null` when the payload does not
   *  carry it — the item page must not invent a stock count it cannot vouch for;
   *  `1` means a single unique item and hides the quantity stepper. */
  quantityAvailable?: number | null;
  /** Active paid bump (migration 423) — server-stamped from the bump row;
   *  `bumpedUntil` is the ISO expiry. No row ⇒ both absent ⇒ no marker. */
  isBumped?: boolean;
  bumpedUntil?: string | null;
  /** Seller-declared postage cost (migration 424) — GBP minor units.
   *  NULL/absent = undeclared: the tile states postage posture only,
   *  never a figure. 0 = the seller covers postage. */
  shippingCostMinor?: number | null;
  /**
   * Paid-placement marker — true only when the backend stamped this listing
   * as a promoted ("Sponsored") slot. The client never infers sponsorship.
   */
  promoted?: boolean;
  /**
   * Server-generated disclosure label (e.g. "Sponsored"). Rendered verbatim
   * only when present — never synthesised from `promoted` or `isBumped`.
   */
  disclosure?: string | null;
  /**
   * Promotion id on promoted units only — posted to /promotions/:id/click
   * on tap-through so seller stats count real taps. Never present on
   * organic units.
   */
  promotionId?: string | null;
  isSold?: boolean;
  sellerId: string | null;
  seller?: ListingSeller | null;
  category: string | null;
  subcategory?: string | null;
  description: string | null;
  createdAt?: string | null;
  /** Live-auction end timestamp when the listing has one — server-sourced,
   *  drives countdown surfaces; absent on fixed-price listings. */
  auctionEndsAt?: string | null;
  status?: ListingLifecycleStatus;
  /**
   * Why a paused listing is paused, as the API resolved it from `listings.pause_source` through
   * packages/domain/listingHold.js. An item another buyer has taken into checkout, an item its
   * seller has hidden and an item a live auction is running on are all the same `status = 'paused'`
   * row; the saved grid and the seller's shelf both need to tell them apart. Null means the row
   * claims no hold — which includes every listing that is not paused.
   */
  holdSource?: ListingHoldSource | null;
  shippingMethod?: string | null;
  shippingPayer?: string | null;
  engagement?: ListingEngagementSummaryApi | null;
  /** Pinned/featured listing — shown first in the Shop grid when true. */
  featured?: boolean | null;
  sustainabilityGrade?: 'A' | 'B' | 'C' | 'D' | null;
  sustainabilityTags?: string[];
  materialComposition?: string | null;
  weightKg?: number | null;
  /** Structured per-category specifics (listings.attributes) — schema in
   *  services/categoryAttributes.ts. Null when the seller authored none. */
  attributes?: ListingAttributes | null;
  /** Seller-declared offer floor as % of list price — null = no floor. */
  minOfferPct?: number | null;
  /** Server-computed floor in GBP (minOfferPct × current price). */
  offerFloorGbp?: number | null;
  /** Seller offer opt-out — false = the Make-offer path is closed.
   *  WRITE-side key: PATCH /listings/:id (lib/listingPatch.ts) accepts
   *  `acceptsOffers`. The READ wires project the same column as
   *  `openToOffers` below — read that, write this. */
  acceptsOffers?: boolean | null;
  /** Server READ projection of listings.accepts_offers (migration 378) —
   *  emitted by the list and detail wires as `openToOffers`. `false` is a
   *  declared "no offers" state; the PDP gate and the offer settings sheet
   *  read this key (the write side uses `acceptsOffers` above). */
  openToOffers?: boolean | null;
  /** Seller-declared colour — the listings.attributes 'colour' value the
   *  backend projects into listings.colour (migration 418, lowercased).
   *  Null/absent = the row declares no colour; never guessed from text. */
  colour?: string | null;
  /** Seller-declared material — same projection, listings.material. */
  material?: string | null;
  /** Platform buyer-protection fee at the row's price — server-computed by
   *  lib/orderPricing.ts on the list wires (the same formula the PDP
   *  commerce block and checkout quote use). The tile's "incl. protection"
   *  figure reads this (or the commerce block's verifiable sum), never a
   *  client-side rate. Absent when the wire didn't project it. */
  buyerProtectionFeeGbp?: number | null;
}

interface ApiListingRow {
  id: string;
  sellerId: string;
  title: string;
  description: string;
  priceGbp: number;
  imageUrl: string | null;
  images: string[];
  /** Canonical media records served alongside the flat `images` array —
   *  derivatives, blurhash/LQIP placeholders, focal point, poster. */
  media?: ListingMediaRecord[];
  mediaAspectRatio?: number | null;
  mediaWidth?: number | null;
  mediaHeight?: number | null;
  status: string;
  category: string | null;
  subcategory?: string | null;
  brand: string | null;
  size: string | null;
  condition: string | null;
  originalPriceGbp: number | null;
  createdAt: string;
  seller?: ListingSeller | null;
  /** Pinned/featured listing — shown first in the Shop grid when true. */
  featured?: boolean | null;
  /** Server-stamped paid-placement flag on sponsored feed units. */
  promoted?: boolean | null;
  /** Server-generated disclosure label ("Sponsored") — verbatim only. */
  disclosure?: string | null;
  /** Promotion id on promoted units — posted to /promotions/:id/click on
   *  tap-through. Absent on organic rows. */
  promotionId?: string | null;
  sustainabilityGrade?: 'A' | 'B' | 'C' | 'D' | null;
  sustainabilityTags?: string[];
  materialComposition?: string | null;
  weightKg?: number | null;
  attributes?: ListingAttributes | null;
  /** Seller-declared offer floor as % of list price — null = no floor. */
  minOfferPct?: number | null;
  /** Server-computed floor in GBP (minOfferPct × current price). */
  offerFloorGbp?: number | null;
  /** Seller offer opt-out — false = the Make-offer path is closed. */
  acceptsOffers?: boolean | null;
  /** Declared colour/material (migration 418) — the list wires project the
   *  generated columns. */
  colour?: string | null;
  material?: string | null;
  /** Server-computed platform buyer-protection fee at the row's price. */
  buyerProtectionFeeGbp?: number | null;
}

interface ApiListingsResponse {
  items: ApiListingRow[];
  nextCursor?: string;
}

export interface ListingsSyncResult {
  listings: DisplayReadyListing[];
  source: 'api' | 'mock';
  error?: string;
  nextCursor?: string;
}

export async function fetchListingsFromApi(cursor?: string): Promise<ListingsSyncResult> {
  try {
    const qs = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
    const payload = await fetchJson<ApiListingsResponse>(`/listings${qs}`);
    const rows = Array.isArray(payload.items) ? payload.items : [];

    return {
      listings: mapBackendListings(rows),
      source: 'api',
      error: rows.length === 0 ? 'API returned zero listings.' : undefined,
      nextCursor: payload.nextCursor,
    };
  } catch (error) {
    return {
      listings: [],
      source: 'api',
      error: friendlyBackendError(error),
    };
  }
}

export interface ListingSearchResult {
  id: string;
  sellerId: string;
  title: string;
  description: string;
  priceGbp: number;
  imageUrl: string | null;
  rank: number;
  createdAt: string;
  seller: ListingSeller | null;
  brand?: string | null;
  size?: string | null;
  condition?: string | null;
  category?: string | null;
}

export async function searchListingsFromApi(query: string, limit?: number): Promise<{ items: ListingSearchResult[]; fallback: boolean; retrievalMeta?: { method: string; fallbackReason?: string; embedderConfigured: boolean; searchEngineVersion?: string } }> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return { items: [], fallback: false };
  const params = new URLSearchParams();
  params.set('q', trimmed);
  if (limit) params.set('limit', String(Math.min(limit, 100)));
  const payload = await fetchJson<{
    ok: boolean;
    query: string;
    items: ListingSearchResult[];
    fallback?: boolean;
    retrievalMeta?: { method: string; fallbackReason?: string; embedderConfigured: boolean; searchEngineVersion?: string };
  }>(
    `/search/listings?${params.toString()}`
  );
  return {
    items: Array.isArray(payload.items) ? payload.items : [],
    fallback: payload.fallback === true,
    retrievalMeta: payload.retrievalMeta,
  };
}

export async function fetchFilteredListings(options?: {
  query?: string;
  category?: string;
  subcategory?: string;
  brand?: string;
  /** Multi-select brands — serialized as CSV; takes precedence over the
   *  single `brand` value on the backend. */
  brands?: string[];
  size?: string;
  /** Multi-select sizes — serialized as CSV; takes precedence over the
   *  single `size` value on the backend (mirrors `brands`). */
  sizes?: string[];
  condition?: string;
  minPrice?: number;
  maxPrice?: number;
  /** "Open to offers" facet — true sends `acceptsOffers=1`, filtering to
   *  listings where the seller accepts offers (migration 378). */
  acceptsOffers?: boolean;
  /** "Free delivery" facet — true sends `freeDelivery=1`, filtering to
   *  seller-covered postage (`shipping_payer = 'seller'`), the same fact the
   *  tile's postage claim reads. */
  freeDelivery?: boolean;
  /** Seller-rating floor (0–5) — sends `minSellerRating`, the same strict
   *  predicate as /search/listings: unrated sellers are excluded even at 0
   *  ("no rating" is not a good rating). */
  minSellerRating?: number;
  /** Multi-select declared colour/material (migration 418) — CSV against
   *  the generated columns; exact match, union semantics like brands. */
  colours?: string[];
  materials?: string[];
  /** Mirrors the sort enum in backend/api/src/lib/listingSort.ts — 'recommended'
   *  ranks by like_count DESC (same ordering the client-side Recommended
   *  fallback applies). */
  sort?: 'newest' | 'price_asc' | 'price_desc' | 'most_liked' | 'ending_soon' | 'recommended';
  limit?: number;
  cursor?: string;
}): Promise<ListingsSyncResult> {
  const params = new URLSearchParams();
  if (options?.query) params.set('q', options.query.trim());
  if (options?.category) params.set('category', options.category);
  if (options?.subcategory) params.set('subcategory', options.subcategory);
  if (options) appendListingFacetSelections(params, options);
  if (!options?.brands?.length && options?.brand) params.set('brand', options.brand);
  if (!options?.sizes?.length && options?.size) params.set('size', options.size);
  if (options?.condition) params.set('condition', options.condition);
  if (options?.minPrice !== undefined) params.set('minPrice', String(options.minPrice));
  if (options?.maxPrice !== undefined) params.set('maxPrice', String(options.maxPrice));
  if (options?.acceptsOffers) params.set('acceptsOffers', '1');
  if (options?.freeDelivery) params.set('freeDelivery', '1');
  if (options?.minSellerRating !== undefined) params.set('minSellerRating', String(options.minSellerRating));
  if (options?.sort) params.set('sort', options.sort);
  if (options?.limit) params.set('limit', String(options.limit));
  if (options?.cursor) params.set('cursor', options.cursor);
  const qs = params.toString();

  try {
    const payload = await fetchJson<ApiListingsResponse>(`/listings${qs ? `?${qs}` : ''}`);
    const rows = Array.isArray(payload.items) ? payload.items : [];

    return {
      listings: mapBackendListings(rows),
      source: 'api',
      // A successful empty response is an empty state, not a transport error.
      error: undefined,
      nextCursor: payload.nextCursor,
    };
  } catch (error) {
    return {
      listings: [],
      source: 'api',
      error: friendlyBackendError(error),
    };
  }
}

export interface VisualSearchFacetBucket {
  value: string;
  count: number;
}

/**
 * F08: Retrieval-scoped facet metadata returned by POST /visual-search.
 * `colors`/`styles` report how many listings matched each facet value
 * within the current filter scope (each dimension counted under all other
 * filters except itself). `matchCount` is the total under the full scope.
 * Absent when the backend could not compute counts or on client-side
 * fallback.
 */
export interface VisualSearchFacets {
  colors: VisualSearchFacetBucket[];
  styles: VisualSearchFacetBucket[];
}

/**
 * R24 region-of-interest: normalised [0,1] fractions of the query image
 * describing the rect the user framed around the object to match.
 * Backend contract (routes/visualSearch.ts): each edge is a [0,1]
 * fraction, minimum 0.04 linear size, and the rect must fit inside the
 * image bounds.
 */
export interface VisualSearchRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * W26-G: server-derived refinement guides — the dominant facets of the
 * match pool itself (category/brand counts over the candidate set, plus
 * colour-vocabulary hits in the pool's own text). The refinement bar can
 * render these as chips grounded in what actually matched; absent when
 * the pool was empty. Mirrors the web contract
 * (web/src/lib/api/services/visualSearch.ts).
 */
export interface VisualSearchRefinementGuides {
  categories: { value: string; count: number }[];
  brands: { value: string; count: number }[];
  colors: { value: string; count: number }[];
}

/**
 * W26-G: disclosure of the media-embedding ranking leg. `status` names
 * exactly why embedding scores did or did not contribute:
 *   'scored'               — ≥1 candidate ranked on stored embeddings
 *   'no_serving_lineage'   — no 'ready' embeddings on this deploy
 *   'no_query_embedding'   — upload bytes match no embedded asset (there
 *                            is no request-time image encoder)
 *   'no_bound_media'       — candidates carry no bound media assets
 *   'skipped_region_scope' — a region-scoped query can't reuse whole-
 *                            image asset embeddings
 *   'unavailable'          — the lookup failed open to histogram ranking
 * Mirrors the web contract.
 */
export interface VisualSearchEmbeddingRanking {
  status:
    | 'scored'
    | 'no_serving_lineage'
    | 'no_query_embedding'
    | 'no_bound_media'
    | 'skipped_region_scope'
    | 'unavailable';
  scoredCandidates: number;
  /**
   * O27: the candidate-pool size the score count is measured against —
   * scoredCandidates/candidateCount is the embedding leg's coverage.
   * Still the honest denominator on a skipped leg (0 of N scored).
   */
  candidateCount?: number;
  method?: string;
  degraded?: boolean;
  degradedReason?: string;
}

export interface VisualSearchResult {
  listings: DisplayReadyListing[];
  source: 'api' | 'fallback';
  visualMatching: boolean;
  /** Honest label describing how results were matched. */
  similarityMethod?: string;
  /**
   * Structured retrieval capability metadata from the backend. Discloses
   * the actual method used and any fallback reason. Present on API
   * responses; absent on client-side fallback.
   */
  retrievalMeta?: {
    method: string;
    fallbackReason?: string;
    embedderConfigured: boolean;
    searchEngineVersion?: string;
    /**
     * R24: 'region' only when a supplied region rect was actually applied
     * to feature extraction; 'whole_image' otherwise (no region, or a
     * degenerate region that fell back). Never claims 'region' for a crop
     * that did not run.
     */
    queryScope?: 'whole_image' | 'region';
  };
  /** F08: Per-facet-value candidate counts from the retrieval scope. */
  facets?: VisualSearchFacets;
  /** F08: Total listings matching the full filter scope, before the
   *  candidate cap / limit trim. */
  matchCount?: number;
  /** W26-G: dominant facets of the matched pool — refinement chips the
   *  server can honestly ground in "what matched". */
  refinementGuides?: VisualSearchRefinementGuides;
  /** W26-G: the embedding leg's honest outcome, when a query image was
   *  decoded. */
  embeddingRanking?: VisualSearchEmbeddingRanking;
  /**
   * O27: listing id → which retrieval leg produced that item's score
   * ('media_embedding' | 'heuristic_color_features' | 'filter_only').
   * The response-level `similarityMethod` is pool-level ('media_embedding'
   * as soon as one item was embedding-scored); this map is the
   * authoritative per-item truth for provenance labelling.
   */
  matchMethodById?: Record<string, string>;
  /** W26-G multi-object: listing id → index of the request `regions`
   *  entry that produced its best score. The backend only emits it when
   *  the request framed more than one object, so under mobile's current
   *  single-frame `regions: [region]` send it stays absent; the results
   *  hook still carries it and surfaces a quiet provenance line for
   *  secondary-object matches if it ever arrives. */
  objectIndexById?: Record<string, number>;
  note?: string;
  error?: string;
}

/**
 * Visual Search — calls POST /visual-search.
 *
 * When `imageBase64` is supplied, the backend extracts a real colour-and-layout
 * feature vector from the image and ranks candidate listings by visual
 * similarity (`similarityMethod: 'heuristic_color_features'`). This is a
 * deterministic heuristic, NOT an AI/ML model — the `similarityMethod` field
 * lets the UI label results truthfully.
 *
 * Without a usable image the backend falls back to filtered SQL and labels
 * results `similarityMethod: 'filter_only'` with `visualMatching: false`.
 * On any network/server failure the caller is expected to fall back to
 * client-side filtering of cached listings.
 */
export async function visualSearch(params: {
  imageUrl?: string;
  imageBase64?: string;
  query?: string;
  category?: string;
  brand?: string;
  size?: string;
  condition?: string;
  minPrice?: number;
  maxPrice?: number;
  /**
   * F08: Retrieval-scoped facet selections. Sent to the backend so the
   * candidate set itself is narrowed (facet values are matched as
   * case-insensitive substrings against title/description/brand/category)
   * — NOT applied as a post-filter over already-returned results.
   */
  facets?: {
    color?: string;
    style?: string;
  };
  /**
   * R24: region-of-interest crop the user confirmed on the query image.
   * Forwarded verbatim to the backend, which crops feature extraction to
   * that rect and reports `retrievalMeta.queryScope: 'region'`. Sent only
   * when the user actually framed an area — never synthesised.
   * Retained for single-region callers; `regions` wins when both arrive.
   */
  region?: VisualSearchRegion;
  /**
   * W26-G multi-object framing: one normalised rect per framed object
   * (backend cap 4). The backend resolves `regions` over `region` when
   * both arrive, treats an empty array as absent, and scores a
   * single-element array identically to the singular `region` — mobile
   * sends `regions: [region]` so the request shape is the shared
   * multi-object contract even while the cropper UI frames one object.
   * Sent only from user-confirmed frames — never synthesised.
   */
  regions?: VisualSearchRegion[];
  sort?: 'newest' | 'price_asc' | 'price_desc' | 'similarity';
  limit?: number;
  /**
   * Optional `AbortSignal` for request cancellation. When the caller aborts
   * (e.g. component unmount or a newer search supersedes this one), the
   * in-flight request is aborted immediately rather than completing wastefully.
   */
  signal?: AbortSignal;
}): Promise<VisualSearchResult> {
  try {
    const payload = await fetchJson<{
      ok: boolean;
      runtimeAvailable?: boolean;
      visualMatching?: boolean;
      similarityMethod?: string;
      retrievalMeta?: {
        method: string;
        fallbackReason?: string;
        embedderConfigured: boolean;
        searchEngineVersion?: string;
        queryScope?: 'whole_image' | 'region';
      };
      note?: string;
      facets?: VisualSearchFacets;
      matchCount?: number;
      refinementGuides?: VisualSearchRefinementGuides;
      embeddingRanking?: VisualSearchEmbeddingRanking;
      items?: (ApiListingRow & {
        objectIndex?: number;
        objectScores?: (number | null)[];
        /**
         * O27: per-candidate retrieval provenance — which leg produced
         * this item's score ('media_embedding' |
         * 'heuristic_color_features' | 'filter_only'). The response-level
         * similarityMethod is pool-level; this field is the authoritative
         * per-item truth for labelling.
         */
        matchMethod?: string;
      })[];
    }>('/visual-search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageUrl: params.imageUrl,
        imageBase64: params.imageBase64,
        query: params.query,
        category: params.category,
        brand: params.brand,
        size: params.size,
        condition: params.condition,
        minPrice: params.minPrice,
        maxPrice: params.maxPrice,
        facets: params.facets,
        region: params.region,
        regions: params.regions,
        sort: params.sort ?? 'similarity',
        limit: params.limit ?? 48,
      }),
    }, params.signal ? { signal: params.signal } : undefined);

    const rows = Array.isArray(payload.items) ? payload.items : [];
    // Per-candidate annotations arrive on the raw rows, not through the
    // listing mapper — collect them before mapping so the results surface
    // can label each item's real provenance (O27) instead of inheriting
    // the pool-level similarityMethod claim.
    const matchMethodById: Record<string, string> = {};
    const objectIndexById: Record<string, number> = {};
    let hasMatchMethod = false;
    let hasObjectIndex = false;
    for (const row of rows) {
      if (typeof row.matchMethod === 'string') {
        matchMethodById[row.id] = row.matchMethod;
        hasMatchMethod = true;
      }
      if (typeof row.objectIndex === 'number') {
        objectIndexById[row.id] = row.objectIndex;
        hasObjectIndex = true;
      }
    }
    return {
      listings: mapBackendListings(rows),
      source: 'api',
      visualMatching: payload.visualMatching === true,
      similarityMethod: payload.similarityMethod,
      retrievalMeta: payload.retrievalMeta,
      facets: payload.facets,
      matchCount: payload.matchCount,
      refinementGuides: payload.refinementGuides,
      embeddingRanking: payload.embeddingRanking,
      matchMethodById: hasMatchMethod ? matchMethodById : undefined,
      objectIndexById: hasObjectIndex ? objectIndexById : undefined,
      note: payload.note,
      // A successful empty response is an empty state, not an error — with
      // retrieval-scoped facets (F08) a legitimate zero-match scope must
      // render "No matches found", not "Couldn't load results".
      error: payload.ok === false ? 'Visual search request failed.' : undefined,
    };
  } catch (error) {
    return {
      listings: [],
      source: 'fallback',
      visualMatching: false,
      error: friendlyBackendError(error),
    };
  }
}

/* ── Real backend CRUD ─────────────────────────────────────────────── */

export type ListingMediaCommand =
  | { kind: 'existing'; mediaId: string }
  | { kind: 'uploaded'; uploadId: string; imageUrl?: string };

export interface ListingCreateBody {
  id: string;
  sellerId: string;
  title: string;
  description: string;
  priceGbp: number;
  imageUrl?: string;
  coverFinalizationId?: string;
  status?: 'draft' | 'active' | 'paused' | 'sold' | 'deleted';
  category?: string;
  subcategory?: string;
  brand?: string;
  size?: string;
  condition?: string;
  originalPriceGbp?: number;
  shippingMethod?: string;
  shippingPayer?: string;
  /** Structured shipping contract (listings.shipping_options JSONB,
   *  migration 395). The legacy pair above is what checkout pricing reads;
   *  this object is what the PDP advertises to buyers. Both are written
   *  from one decision so they can never disagree. */
  shippingOptions?: ListingShippingOptionsInput;
  /** Per-listing return policy (listings.return_policy JSONB). Absent = the
   *  listing keeps the platform statutory policy on the PDP; a declared
   *  `{ accepted: false }` is the seller refusing returns outright. */
  returnPolicy?: ListingReturnPolicyInput;
  materialComposition?: string;
  weightKg?: number;
  /** Structured per-category specifics — validated server-side against the
   *  category-attribute registry (R30/R31). */
  attributes?: ListingAttributes;
  /** Seller-chosen go-live instant (ISO-8601, migration 395). On create
   *  the server lands status 'scheduled' when present; on PATCH null
   *  clears a pending go-live (the patch schema marks it nullable). */
  scheduledAt?: string | null;
  // No `autoRelistMax` here, honestly: the server still accepts and stores
  // the column (additive tolerance for legacy rows), but the composer's
  // toggle was removed — the relist engine has no terminal-unsold trigger
  // to fire it (§11). No client surface writes the promise anymore.
  attachmentOrder?: string[];
  removedAttachmentIds?: string[];
  media?: ListingMediaCommand[];
  coverMediaId?: string | null;
  /** Seller-declared offer floor — % of list price below which offers are
   *  rejected server-side (OFFER_BELOW_FLOOR). 0/null = no floor. */
  minOfferPct?: number | null;
  /** Seller offer opt-out — false closes the Make-offer path entirely;
   *  omitted defaults to the platform default (accepting). */
  acceptsOffers?: boolean;
  sustainabilityTags?: string[];
}

export interface ListingApiItem {
  id: string;
  sellerId: string;
  title: string;
  description: string;
  priceGbp: number;
  imageUrl: string | null;
  images: string[];
  status: string;
  /**
   * Why a paused row is paused, as the API resolved it from `listings.pause_source` through
   * packages/domain/listingHold.js. The seller's shelf needs this: an item a buyer is checking
   * out and an item the seller hid are the same `status = 'paused'` row, and they mean opposite
   * things to the person looking at the list. Null means the row claims no hold.
   */
  holdSource?: ListingHoldSource | null;
  category: string | null;
  subcategory?: string | null;
  brand: string | null;
  size: string | null;
  condition: string | null;
  originalPriceGbp: number | null;
  shippingMethod: string | null;
  shippingPayer: string | null;
  /** Seller-declared postage cost (migration 424) — GBP minor units;
   *  null/absent = undeclared. */
  shippingCostMinor?: number | null;
  /** Active paid bump (migration 423) — server-stamped from the bump row;
   *  `bumpedUntil` is the ISO expiry. No row ⇒ both absent ⇒ no marker. */
  isBumped?: boolean;
  bumpedUntil?: string | null;
  createdAt: string;
  /**
   * Server-side last-update timestamp. Used by the EditListingScreen for
   * conflict detection — if the value changes between form load and save,
   * another device edited the same listing.
   */
  updatedAt?: string | null;
  /**
   * The queued go-live instant (ISO-8601) — emitted by both the detail and
   * the owner-listings endpoints. Scheduled rows render it and the
   * Reschedule verb preselects from it; null on every non-scheduled row.
   */
  scheduledAt?: string | null;
  /** M07: When media was frozen (cannot be silently swapped). */
  mediaFrozenAt?: string | null;
  seller?: ListingSeller | null;
  engagement?: ListingEngagementSummaryApi | null;
  /** Pinned/featured listing — shown first in the Shop grid when true. */
  featured?: boolean | null;
  /** Canonical media records with stable IDs — used by the edit flow to build
   *  `attachmentOrder` and `removedAttachmentIds` manifests. Carries the
   *  full media contract (derivatives, blurhash/LQIP, focal point, poster). */
  media?: ListingMediaRecord[];
  /** PDP item-detail projection — real `listings` columns selected by the
   *  detail endpoint for the Item Details evidence card. */
  sustainabilityGrade?: 'A' | 'B' | 'C' | 'D' | null;
  sustainabilityTags?: string[];
  materialComposition?: string | null;
  weightKg?: number | null;
  attributes?: ListingAttributes | null;
  /** Seller-declared offer floor as % of list price — null = no floor. */
  minOfferPct?: number | null;
  /** Server-computed floor in GBP (minOfferPct × current price). Emitted
   *  so clients never recompute the enforcement boundary. */
  offerFloorGbp?: number | null;
  /** Seller offer opt-out — false closes the Make-offer path (PDP, feed,
   *  offer sheet). Absent on pre-378 rows = platform default (accepting).
   *  WRITE-side key (PATCH /listings/:id). The detail/list READ wires
   *  project the same column as `openToOffers` below — read that. */
  acceptsOffers?: boolean | null;
  /** Server READ projection of listings.accepts_offers (migration 378) —
   *  emitted by the detail and list wires as `openToOffers`. `false` is a
   *  declared "no offers" state; absent on pre-378 rows = platform default
   *  (accepting). The offer settings sheet and the PDP gate read this key
   *  (the write side uses `acceptsOffers` above). */
  openToOffers?: boolean | null;
  /**
   * Live-auction end timestamp — emitted by the inventory list endpoint
   * (GET /users/:id/listings joins live auctions). Null when the listing
   * has no live auction. Drives the eBay-style "time left" row signal.
   */
  auctionEndsAt?: string | null;
  /** Live-auction bid count — same provenance as `auctionEndsAt`. */
  bidCount?: number | null;
  /** Live-auction current bid in GBP — same provenance as `auctionEndsAt`. */
  currentBidGbp?: number | null;
}

export interface ListingSoldComparables {
  listingId: string;
  category: string | null;
  brand: string | null;
  currency: SupportedCurrencyCode;
  sampleSize: number;
  minPrice: number | null;
  medianPrice: number | null;
  maxPrice: number | null;
  dateFrom: string | null;
  dateTo: string | null;
  generatedAt: string;
}

export interface ListingPriceEvent {
  previousPrice: number;
  newPrice: number;
  currency: SupportedCurrencyCode;
  changedAt: string;
}

export interface ListingQaSummary {
  listingId: string;
  questionCount: number;
  answeredQuestionCount: number;
  latestAnsweredQuestion: string | null;
  latestAnswer: string | null;
  latestActivityAt: string | null;
}

export interface ListingQuestionApi {
  id: string;
  listingId: string;
  askerId: string;
  askerName?: string | null;
  text: string;
  createdAt: string;
  answer: {
    text: string;
    responderName: string | null;
    createdAt: string;
  } | null;
}

export type ListingReportReason =
  | 'spam'
  | 'inappropriate'
  | 'counterfeit'
  | 'unresponsive'
  | 'harassment'
  | 'off_platform'
  | 'hate_speech'
  | 'prohibited'
  | 'scam'
  | 'misinformation'
  | 'privacy'
  | 'impersonation'
  | 'minor_safety'
  | 'other';

export interface ListingCommerceServerContext {
  /** Public seller-authored information, separate from platform return eligibility. */
  sellerPolicies?: StorefrontPolicies | null;
  itemPrice: number;
  buyerProtectionFee: number;
  estimatedTotal: number;
  currency: SupportedCurrencyCode;
  shippingMethod: string | null;
  shippingPayer: string | null;
  /** Structured shipping model (listings.shipping_options JSONB) — the
   *  authoritative shipping facts when present; the legacy
   *  shippingMethod/shippingPayer columns remain the fallback. */
  shippingOptions?: ListingShippingOptionsPayload | null;
  protectionPolicy: {
    available: boolean;
    label: string;
    summary: string;
  } | null;
  returnPolicy: {
    /**
     * Tri-state from the PDP endpoint: `true` = accepted, `false` =
     * explicitly not accepted, `null` = not yet determined (confirmed at
     * checkout). Current emitters resolve a real policy
     * (resolvePdpReturnPolicy) so `accepted` is normally boolean; the
     * null branch stays for older payloads and must never render as
     * "not accepted".
     */
    accepted: boolean | null;
    windowDays?: number | null;
    conditions?: string | null;
    /** Server-authored explanation shown when `accepted` is null. */
    summary?: string | null;
    /** Seller-policy mechanics emitted by resolvePdpReturnPolicy —
     *  refund form and who pays return postage. Null on the statutory
     *  fallback only for refundType/payer (the fallback fixes them). */
    refundType?: 'money_back' | 'money_back_or_replacement' | null;
    returnShippingPayer?: 'buyer' | 'seller' | null;
    /** 'seller' = per-listing policy; 'platform_statutory' = 14-day default. */
    source?: 'seller' | 'platform_statutory' | null;
  } | null;
  authenticity: {
    /**
     * Mirrors the backend authentication pipeline binding
     * (auth:listing:{id}:latest): 'verified' only when a badge is persisted,
     * 'in_progress' while a request is live in the pipeline, 'eligible' when
     * verification is available but not requested, 'not_offered' otherwise.
     */
    status: 'not_offered' | 'eligible' | 'in_progress' | 'verified';
    label?: string;
  } | null;
}

export interface ListingSingleResponse {
  ok: boolean;
  listing?: ListingApiItem;
  commerce?: ListingCommerceServerContext;
  error?: string;
}

export interface ListingsResponse {
  items: ListingApiItem[];
  nextCursor?: string | null;
}

// Idempotency is keyed on the client-generated `body.id` — POST /listings
// upserts with ON CONFLICT (id). No Idempotency-Key header: the backend
// never read it, and sending it implied a header-keyed contract that does
// not exist.
export async function createListingOnApi(
  body: ListingCreateBody
): Promise<{ ok: boolean; listingId: string; status?: string }> {
  // The response carries the real persisted status — a risk/moderation hold
  // lands 'risk_pending', not 'active'. Callers must surface it rather than
  // assuming the requested status was applied.
  return fetchJson<{ ok: boolean; listingId: string; status?: string }>('/listings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({...body,...(body.sustainabilityTags!==undefined?{sustainabilityTags:parseSellerSustainabilityTags(body.sustainabilityTags)}:{})}),
  });
}

export async function fetchListingByIdFromApi(listingId: string): Promise<ListingSingleResponse> {
  return fetchJson<ListingSingleResponse>(`/listings/${encodeURIComponent(listingId)}`);
}

/**
 * Conflict check — fetches the current server-side `updatedAt` timestamp for
 * a listing without loading the full record. Used by EditListingScreen before
 * saving to detect if another device edited the same listing since the form
 * was loaded.
 *
 * Returns `null` when the timestamp cannot be determined (network error,
 * missing field, non-OK response) so callers can fail open rather than
 * blocking a save on an unreliable check.
 */
export async function fetchListingUpdatedAt(listingId: string): Promise<string | null> {
  try {
    const res = await fetchListingByIdFromApi(listingId);
    if (res.ok && res.listing) {
      return res.listing.updatedAt ?? res.listing.createdAt ?? null;
    }
    return null;
  } catch {
    return null;
  }
}

export async function fetchListingSoldComparables(listingId: string): Promise<ListingSoldComparables> {
  const payload = await fetchJson<{ ok: boolean; comparables: ListingSoldComparables }>(
    `/listings/${encodeURIComponent(listingId)}/sold-comparables`
  );
  return payload.comparables;
}

export async function fetchListingPriceHistory(listingId: string): Promise<ListingPriceEvent[]> {
  const payload = await fetchJson<{ ok: boolean; items: ListingPriceEvent[] }>(
    `/listings/${encodeURIComponent(listingId)}/price-history`
  );
  return payload.items;
}

export async function fetchListingQaSummary(listingId: string): Promise<ListingQaSummary> {
  const payload = await fetchJson<{ ok: boolean; summary: ListingQaSummary }>(
    `/listings/${encodeURIComponent(listingId)}/qa-summary`
  );
  return payload.summary;
}

export async function fetchListingQuestions(listingId: string): Promise<ListingQuestionApi[]> {
  const payload = await fetchJson<{ ok: boolean; items: ListingQuestionApi[] }>(
    `/listings/${encodeURIComponent(listingId)}/questions`
  );
  return payload.items;
}

export async function askListingQuestion(listingId: string, text: string): Promise<ListingQuestionApi> {
  const payload = await fetchJson<{ ok: boolean; question: ListingQuestionApi }>(
    `/listings/${encodeURIComponent(listingId)}/questions`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    }
  );
  return payload.question;
}

export async function answerListingQuestion(
  listingId: string,
  questionId: string,
  text: string
): Promise<ListingQuestionApi['answer']> {
  const payload = await fetchJson<{ ok: boolean; answer: NonNullable<ListingQuestionApi['answer']> }>(
    `/listings/${encodeURIComponent(listingId)}/questions/${encodeURIComponent(questionId)}/answer`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    }
  );
  return payload.answer;
}

export async function reportListing(
  listingId: string,
  reason: ListingReportReason,
  details?: string,
  evidenceUris?: string[],
  idempotencyKey?: string
): Promise<{ reportId: string }> {
  return fetchJson<{ ok: boolean; reportId: string }>(
    `/listings/${encodeURIComponent(listingId)}/report`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reason,
        details,
        evidence_uris: evidenceUris,
        idempotencyKey,
      }),
    }
  );
}

/**
 * Stable, session-scoped idempotency key for a listing view beacon.
 *
 * Follows the like-path convention (`like_${id}` in useStore): stable
 * within a session so a double-fired beacon collapses on the server's
 * interactions unique index, with a fresh seed per session so
 * cross-session re-opens remain countable. This key is only the session
 * retry guard — the server-side 24h per-viewer dedupe window
 * (backend lib/analyticsDedupe.ts, migration 406) is the actual
 * anti-inflation guarantee.
 */
export function createListingViewIdempotencyKey(
  listingId: string,
  sessionSeed: string
): string {
  return `view_${listingId}_${sessionSeed}`;
}

/**
 * Client-declared traffic origin of a listing view (backend migration 407).
 * The server validates against the same allow-list and stores NULL for
 * anything unrecognised — an omitted source is the honest "origin unknown",
 * never guessed.
 */
export type ListingTrafficSource =
  | 'search'
  | 'browse'
  | 'recommendations'
  | 'promotion'
  | 'direct'
  | 'deep_link';

/**
 * Record a listing view — feeds the `interactions` table so seller
 * analytics (views, conversion rate, top performers) have real data.
 * Fire-and-forget at call sites.
 *
 * `source` is set ONLY where the calling surface honestly knows where the
 * buyer came from (a recommendation rail, a search result, a browse list).
 * Omitted when unknown — NULL is the truthful state and the server's
 * per-source breakdown reports coverage instead of guessing it.
 *
 * Honest response contract: `recorded: false` with a `reason`
 * ('deduped' inside the server's 24h per-viewer window, 'self_view',
 * 'not_public', 'write_failed') means THIS call did not increment any
 * counter — the call itself succeeded.
 */
export async function trackListingView(
  listingId: string,
  options?: { qualified?: boolean; idempotencyKey?: string; source?: ListingTrafficSource }
): Promise<{ ok: boolean; recorded: boolean; reason?: string }> {
  return fetchJson<{ ok: boolean; recorded: boolean; reason?: string }>(
    `/listings/${encodeURIComponent(listingId)}/view`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        qualified: options?.qualified ?? false,
        idempotencyKey: options?.idempotencyKey,
        // Only serialised when known — an absent source stays absent on the
        // wire so the server's NULL (unknown) is never overwritten with a
        // default.
        ...(options?.source ? { source: options.source } : {}),
      }),
    }
  );
}

/**
 * GET /me/recently-viewed — the account's cross-device browsing history
 * (backend routes/recentlyViewed.ts), read from the same interactions rows
 * trackListingView writes. The projection carries the fields a rail
 * renders because the mobile store holds full entries — the server row IS
 * the truth the seed restores, and its JOIN guarantees every row still
 * resolves to a live listing. Newest first.
 */
export interface RecentlyViewedListing {
  listingId: string;
  sellerId: string;
  title: string;
  priceGbp: number;
  imageUrl: string | null;
  viewedAt: string;
}

export async function fetchRecentlyViewedListings(
  limit = 40,
): Promise<RecentlyViewedListing[]> {
  const payload = await fetchJson<{
    ok: boolean;
    items?: RecentlyViewedListing[];
    error?: string;
  }>(`/me/recently-viewed?limit=${limit}`);
  if (!payload.ok || !Array.isArray(payload.items)) {
    throw new Error(payload.error ?? 'Recently viewed could not be loaded');
  }
  return payload.items;
}

/**
 * Record a listing interaction (like/save/share) — feeds the
 * `interactions` table for seller analytics engagement metrics.
 */
export async function trackListingInteraction(
  listingId: string,
  action: 'like' | 'save' | 'share',
  options?: { idempotencyKey?: string }
): Promise<{ ok: boolean; recorded: boolean }> {
  return fetchJson<{ ok: boolean; recorded: boolean }>(
    `/listings/${encodeURIComponent(listingId)}/interact`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action,
        idempotencyKey: options?.idempotencyKey,
      }),
    }
  );
}

export type ListingPatchInput = Omit<
  Partial<Omit<ListingCreateBody, 'id' | 'sellerId'>>,
  'shippingOptions' | 'returnPolicy'
> & {
    /**
     * Optimistic-concurrency guard — the `updatedAt` read when the listing
     * was loaded. The backend rejects the write with 409 when the stored
     * timestamp has moved on (another device/session edited the listing).
     */
    expectedUpdatedAt?: string | null;
    /**
     * The commerce contracts are nullable on the wire (lib/listingPatch.ts
     * accepts `.nullable().optional()` on both columns): `undefined` means
     * this surface has no control over the column, `null` means the seller
     * removed the promise and the column must be cleared. They are restated
     * here rather than inherited so that distinction survives typing.
     */
    shippingOptions?: ListingShippingOptionsInput | null;
    returnPolicy?: ListingReturnPolicyInput | null;
};

export async function patchListingOnApi(
  listingId: string,
  patch: ListingPatchInput,
  options?: { immediateWrite?: boolean },
): Promise<{ ok: boolean; listingId: string; updatedAt?: string; status?: string }> {
  // `status` is the landing status — a publish transition held by risk or
  // moderation returns 'risk_pending', not the requested 'active'.
  return fetchJson<{ ok: boolean; listingId: string; updatedAt?: string; status?: string }>(`/listings/${listingId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({...patch,...(patch.sustainabilityTags!==undefined?{sustainabilityTags:parseSellerSustainabilityTags(patch.sustainabilityTags)}:{})}),
  }, options);
}

export async function deleteListingOnApi(listingId: string): Promise<{ ok: boolean }> {
  return fetchJson<{ ok: boolean }>(`/listings/${listingId}`, { method: 'DELETE' });
}

/**
 * POST /listings/:id/unschedule — takes a queued listing back out of the queue
 * (routes/listingLifecycle.ts: 'scheduled' → 'draft', clears scheduled_at; any other status 409s,
 * because unscheduling something that was never queued is not a no-op the API pretends succeeded).
 * The app could schedule a listing from Sell and had no way to take it back out of the queue.
 */
export async function unscheduleListingOnApi(
  listingId: string,
): Promise<{ ok: boolean; listingId?: string; status?: string }> {
  return fetchJson<{ ok: boolean; listingId?: string; status?: string }>(
    `/listings/${encodeURIComponent(listingId)}/unschedule`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) },
  );
}

export interface ScheduleListingResult {
  ok: boolean;
  listingId?: string;
  status?: string;
  /** The committed go-live instant (ISO-8601) — trust the server's answer. */
  scheduledAt?: string;
  /** Whether the draft would actually activate when due — the sweep
   *  re-validates on the slot, so the seller deserves to know NOW whether
   *  this listing is publishable (missingRequired names what isn't). */
  activationReady?: boolean;
  missingRequired?: string[];
}

/**
 * POST /listings/:id/schedule — (re)schedules a listing's go-live. The route
 * is an upsert: a 'scheduled' row moves its slot (eBay's editable-while-
 * queued grammar) as well as a 'draft' row entering the queue; any other
 * status 409s LISTING_NOT_SCHEDULABLE. `scheduledAt` must be a valid future
 * instant within the 21-day cap (validateScheduledAt server-side).
 */
export async function scheduleListingOnApi(
  listingId: string,
  scheduledAt: string,
): Promise<ScheduleListingResult> {
  return fetchJson<ScheduleListingResult>(
    `/listings/${encodeURIComponent(listingId)}/schedule`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scheduledAt }),
    },
  );
}

/* ── BE2 clone endpoints (sellflow-v2) ─────────────────────────────
 * POST /listings/:id/relist    — eBay RELIST_ITEM: clones content +
 *   attributes + media bindings into a NEW listing id (watchers/history
 *   do not copy). 201 → {listingId,status,fieldsCopied}; 409 when the
 *   source is not in a terminal (sold/ended) state.
 * POST /listings/:id/duplicate — creates a server-side draft clone.
 *   201 → {listingId}.
 * Both are feature-flag-safe: a 404 means the endpoint is not deployed,
 * so callers fall back to the local seed path instead of failing.
 */

export interface RelistListingResult {
  listingId: string;
  /** Server-committed status of the clone — 'draft' or 'active'. */
  status?: string;
  /** Which fields the server actually copied — the honest provenance of
   *  the clone (watchers/history never travel). */
  fieldsCopied?: string[];
}

export async function relistListingOnApi(listingId: string): Promise<RelistListingResult> {
  return fetchJson<RelistListingResult>(`/listings/${encodeURIComponent(listingId)}/relist`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
}

export interface DuplicateListingResult {
  listingId: string;
  /** Server-committed status of the clone — always 'draft' today (the
   *  duplicate route mints a private draft), reported so callers trust the
   *  server's answer instead of assuming. */
  status?: string;
  /** Which fields the server actually copied — media travels (listing_images
   *  + media_bindings are re-pointed at the same assets, no re-upload),
   *  watchers/history never do. The honest provenance of the clone. */
  fieldsCopied?: string[];
}

/**
 * POST /listings/:id/duplicate — the server-side "Sell similar": clones the
 * row, its listing_images and its media_bindings into a NEW draft listing
 * (NULL lineage — sell-similar claims no continuity). Unlike the local
 * sell-draft seed, media DOES travel: the clone's detail shows the same
 * images without a re-upload. Feature-flag-safe: a 404 means the endpoint
 * is not deployed, so callers fall back to the local seed instead of failing.
 */
export async function duplicateListingOnApi(listingId: string): Promise<DuplicateListingResult> {
  return fetchJson<DuplicateListingResult>(`/listings/${encodeURIComponent(listingId)}/duplicate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
}

/**
 * Browse scopes the seller's own listings endpoint answers.
 *
 * Mirrors `userListingQuerySchema` in backend/api/src/lib/userListingQuery.ts:
 * every status the platform can put a listing in is requestable by its owner
 * (`scheduled` and `risk_pending` included), and every sort the sort engine
 * implements is requestable too. A surface cannot offer a scope the server
 * cannot answer — otherwise it is only ordering the page it already loaded.
 */
export type UserListingSort =
  | 'newest'
  | 'oldest'
  | 'recently_updated'
  | 'price_asc'
  | 'price_desc'
  | 'most_liked'
  | 'ending_soon';

export type UserListingStatusFilter =
  | 'draft'
  | 'active'
  | 'paused'
  | 'sold'
  | 'scheduled'
  | 'risk_pending'
  | 'deleted';

export interface UserListingBrowseOptions { q?: string; sort?: UserListingSort }

export async function fetchUserListingsFromApi(
  userId: string,
  options?: UserListingBrowseOptions & {
    status?: UserListingStatusFilter;
    /** Only listings with a pending offer awaiting the seller's answer. */
    offers?: boolean;
    limit?: number;
    cursor?: string;
    signal?: AbortSignal;
  }
): Promise<ListingsResponse> {
  const params = new URLSearchParams();
  if (options?.status) params.set('status', options.status);
  if (options?.offers) params.set('offers', 'true');
  if (options?.limit) params.set('limit', String(options.limit));
  if (options?.cursor) params.set('cursor', options.cursor);
  if (options?.q?.trim()) params.set('q', options.q.trim());
  if (options?.sort) params.set('sort', options.sort);
  const qs = params.toString();
  return fetchJson<ListingsResponse>(`/users/${encodeURIComponent(userId)}/listings${qs ? `?${qs}` : ''}`, { signal: options?.signal });
}

/* ─── Listing likers (Depop ProductLikersActivity grammar, OBSERVED via REA) ─── */

export interface ListingLiker {
  id: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
  likedAt: string;
}

/**
 * GET /listings/:id/likers — the public "who liked this" social-proof read.
 * Any failure (404/409/network) resolves to null: the caller keeps the plain
 * count line it already shows instead of rendering a control that cannot work.
 */
export async function fetchListingLikers(
  listingId: string,
): Promise<{ total: number; likers: ListingLiker[] } | null> {
  try {
    const payload = await fetchJson<{
      ok: boolean;
      total?: number;
      likers?: unknown[];
    }>(`/listings/${encodeURIComponent(listingId)}/likers`);
    if (!payload.ok) return null;
    const likers = Array.isArray(payload.likers)
      ? payload.likers.flatMap((row) => {
          if (row == null || typeof row !== 'object') return [];
          const r = row as {
            id?: unknown; username?: unknown; displayName?: unknown;
            avatarUrl?: unknown; likedAt?: unknown;
          };
          if (typeof r.id !== 'string' || typeof r.username !== 'string') return [];
          return [{
            id: r.id,
            username: r.username,
            displayName: typeof r.displayName === 'string' ? r.displayName : null,
            avatarUrl: typeof r.avatarUrl === 'string' ? r.avatarUrl : null,
            likedAt: typeof r.likedAt === 'string' ? r.likedAt : '',
          }];
        })
      : [];
    return { total: typeof payload.total === 'number' ? payload.total : likers.length, likers };
  } catch {
    return null;
  }
}

export interface ListingImageInput {
  id: string;
  listingId: string;
  imageUrl: string;
  sortOrder: number;
  mediaWidth?: number;
  mediaHeight?: number;
  mediaType?: 'image' | 'video';
  finalizationId: string;
  posterUrl?: string | null;
  blurhash?: string | null;
  focalX?: number | null;
  focalY?: number | null;
}

export async function createListingImageOnApi(body: ListingImageInput, options?: { immediateWrite?: boolean }): Promise<{ ok: boolean }> {
  return fetchJson<{ ok: boolean }>('/listing-images', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }, options);
}

export async function fetchRelatedListings(listingId: string): Promise<{ ok: boolean; items?: DisplayReadyListing[]; error?: string }> {
  try {
    const payload = await fetchJson<{ ok: boolean; items: ApiListingRow[] }>(`/listings/${listingId}/related`);
    if (!payload.ok) return { ok: false, error: 'Related listings request failed' };
    return {
      ok: true,
      items: mapBackendListings(payload.items),
    };
  } catch (error) {
    return { ok: false, error: friendlyBackendError(error) };
  }
}
