/**
 * Web listings service — mirrors frontend/src/services/listingsApi.ts.
 * All rows flow through `mapBackendListingToListing`; rows failing the
 * display floor are filtered (same as mobile `mapBackendListings`).
 */

import { fetchJson, getAuthSession } from '../http';
import {parseSellerSustainabilityTags} from '../../../../../packages/contracts/sustainabilityTags';
import { encodeFacetCsv } from '../encodedFacetCsv';
import {
  mapBackendListingToListing,
  mapBackendListings,
  mapInventoryListings,
  normalizeReturnPolicy,
  type BackendListingRow,
} from '../mappers';
import type { Listing, ListingQuestion } from '@/lib/contracts/domain';
import type { StorefrontPolicies } from './storefront';

/** Shop-inventory browse options — GET /users/:id/listings accepts `q`
 *  (title/brand/category/description ILIKE) and `sort` server-side
 *  (userListingQuery.ts). Mirrors mobile UserListingBrowseOptions. */
export type UserListingSort = 'newest' | 'price_asc' | 'price_desc';
export interface UserListingBrowseOptions { q?: string; sort?: UserListingSort }

interface ListResponse {
  ok?: boolean;
  items?: BackendListingRow[];
  listings?: BackendListingRow[];
  nextCursor?: string | null;
}

export interface ListingPage {
  items: Listing[];
  nextCursor: string | null;
  /** Catalogue-wide match count when the backend reports it — absent
   *  (null) means the surface falls back to the loaded count. */
  total?: number | null;
  /** Live-index "did you mean" — present only when the server served the
   *  trigram fallback leg and resolved the query to a canonical live term
   *  above its confidence floor. Absent (undefined) means no confident
   *  correction exists — surfaces render honest zero-result recovery,
   *  never a fixture-vocabulary suggestion. */
  correction?: { term: string; similarity: number } | null;
}

function toQuery(params: Record<string, string | number | boolean | undefined | null>) {
  const usp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue;
    usp.set(k, String(v));
  }
  const s = usp.toString();
  return s ? `?${s}` : '';
}

function extractRows(payload: ListResponse): BackendListingRow[] {
  return payload.items ?? payload.listings ?? [];
}

interface ListingsQueryParams {
  q?: string;
  category?: string;
  /** Multi-select facets — CSV on the wire (backend `ANY` semantics). */
  categories?: string[];
  subcategory?: string;
  brand?: string;
  brands?: string[];
  size?: string;
  sizes?: string[];
  condition?: string;
  conditions?: string[];
  /** Multi-select declared colour/material — CSV against the migration-418
   *  generated columns (exact match, union semantics like brands/sizes). */
  colours?: string[];
  materials?: string[];
  includeSold?: boolean;
  minPrice?: number;
  maxPrice?: number;
  sustainableOnly?: boolean;
  /** eBay "Accepts offers" — listings.accepts_offers (migration 378). */
  acceptsOffers?: boolean;
  /** eBay/Vinted "Free delivery" — seller-covered postage
   *  (`shipping_payer = 'seller'`); server-side over the whole catalogue. */
  freeDelivery?: boolean;
  /** eBay "Seller rating" floor (0-5) — unrated sellers never pass. */
  minSellerRating?: number;
  sort?: string;
  cursor?: string;
  /** Bookmarkable page anchor (`?page=N` deep links) — the server reads
   *  it as an OFFSET; the keyset `nextCursor` still drives forward
   *  continuation. Never sent together with `cursor`. */
  page?: number;
  limit?: number;
  sellerId?: string;
}

/** GET /listings — the browse contract: cursor pagination, slug-tolerant
 *  category, CSV facets, richer rows. Handles queryless browse AND short
 *  queries (q min 1) that /search/listings would reject. */
export async function fetchListings(
  params: ListingsQueryParams = {},
  signal?: AbortSignal,
): Promise<ListingPage> {
  const { categories, brands, sizes, conditions, colours, materials, includeSold, sustainableOnly, acceptsOffers, freeDelivery, minSellerRating, page, ...rest } = params;
  const payload = await fetchJson<ListResponse & { total?: number | null }>(
    `/listings${toQuery({
      facetEncoding: 'uri',
      ...rest,
      page: page && page > 1 ? page : undefined,
      categories: encodeFacetCsv(categories),
      brands: encodeFacetCsv(brands),
      sizes: encodeFacetCsv(sizes),
      conditions: encodeFacetCsv(conditions),
      colours: encodeFacetCsv(colours),
      materials: encodeFacetCsv(materials),
      includeSold: includeSold || undefined,
      sustainableOnly: sustainableOnly || undefined,
      acceptsOffers: acceptsOffers || undefined,
      freeDelivery: freeDelivery || undefined,
      minSellerRating,
    })}`,
    undefined,
    { signal },
  );
  return {
    items: mapBackendListings(extractRows(payload)),
    nextCursor: payload.nextCursor ?? null,
    total: typeof payload.total === 'number' ? payload.total : null,
  };
}

/** GET /search/listings — the text-search contract (q min 2, ranked).
 *  Page-based on the wire; the `cursor` param IS the page number as a
 *  string, so `useInfiniteQuery` and the sentinel stay untouched. A full
 *  page implies another page — the same hasMore rule native applies. */
export async function searchListings(
  params: {
    q?: string;
    category?: string;
    categories?: string[];
    conditions?: string[];
    brands?: string[];
    sizes?: string[];
    colours?: string[];
    materials?: string[];
    priceMin?: number;
    priceMax?: number;
    includeSold?: boolean;
    sustainableOnly?: boolean;
    acceptsOffers?: boolean;
    freeDelivery?: boolean;
    minSellerRating?: number;
    sort?: string;
    cursor?: string;
    limit?: number;
  } = {},
  signal?: AbortSignal,
): Promise<ListingPage> {
  const page = params.cursor ? Math.max(1, Number.parseInt(params.cursor, 10) || 1) : 1;
  const limit = params.limit ?? 24;
  const payload = await fetchJson<ListResponse & { total?: number | null }>(
    `/search/listings${toQuery({
      facetEncoding: 'uri',
      q: params.q,
      category: params.category,
      categories: encodeFacetCsv(params.categories),
      conditions: encodeFacetCsv(params.conditions),
      brands: encodeFacetCsv(params.brands),
      sizes: encodeFacetCsv(params.sizes),
      colours: encodeFacetCsv(params.colours),
      materials: encodeFacetCsv(params.materials),
      priceMin: params.priceMin,
      priceMax: params.priceMax,
      includeSold: params.includeSold || undefined,
      sustainableOnly: params.sustainableOnly || undefined,
      acceptsOffers: params.acceptsOffers || undefined,
      freeDelivery: params.freeDelivery || undefined,
      minSellerRating: params.minSellerRating,
      sort: params.sort,
      page,
      limit,
    })}`,
    undefined,
    { signal },
  );
  const items = mapBackendListings(extractRows(payload));
  const rawCorrection = (payload as { correction?: { term?: unknown; similarity?: unknown } }).correction;
  const correction =
    rawCorrection && typeof rawCorrection.term === 'string' && rawCorrection.term.trim().length > 0
      ? { term: rawCorrection.term.trim(), similarity: typeof rawCorrection.similarity === 'number' ? rawCorrection.similarity : 0 }
      : null;
  return {
    items,
    nextCursor: items.length >= limit ? String(page + 1) : null,
    total: typeof payload.total === 'number' ? payload.total : null,
    correction,
  };
}

/**
 * GET /search/price-histogram — the price facet's real distribution
 * (W29-B): integer-pence buckets over the filtered set, so the range
 * slider can draw the spread instead of a bare track. Accepts the union
 * of the /listings and /search/listings filter params; the caller strips
 * the price bounds so the domain never collapses while a bound is
 * applied. An empty or degenerate set returns `buckets: []` — the honest
 * signal to render the plain slider; nothing is fabricated client-side.
 */
export interface PriceHistogramBucket {
  /** Inclusive integer-pence bounds — /100 for the pound domain. */
  startPence: number;
  endPence: number;
  count: number;
}

export interface PriceHistogramResult {
  minPence: number | null;
  maxPence: number | null;
  bucketWidthPence: number | null;
  buckets: PriceHistogramBucket[];
  /** Present when the trgm/substring leg served the distribution. */
  fallback?: boolean;
}

export async function fetchPriceHistogram(
  params: {
    q?: string;
    category?: string;
    categories?: string[];
    subcategory?: string;
    brands?: string[];
    sizes?: string[];
    conditions?: string[];
    colours?: string[];
    materials?: string[];
    minPrice?: number;
    maxPrice?: number;
    includeSold?: boolean;
    sustainableOnly?: boolean;
    acceptsOffers?: boolean;
    minSellerRating?: number;
    buckets?: number;
  } = {},
  signal?: AbortSignal,
): Promise<PriceHistogramResult | null> {
  const payload = await fetchJson<{
    ok?: boolean;
    minPence?: number | null;
    maxPence?: number | null;
    bucketWidthPence?: number | null;
    buckets?: { startPence?: unknown; endPence?: unknown; count?: unknown }[];
    fallback?: boolean;
  }>(
    `/search/price-histogram${toQuery({
      facetEncoding: 'uri',
      q: params.q,
      category: params.category,
      categories: encodeFacetCsv(params.categories),
      subcategory: params.subcategory,
      brands: encodeFacetCsv(params.brands),
      sizes: encodeFacetCsv(params.sizes),
      conditions: encodeFacetCsv(params.conditions),
      colours: encodeFacetCsv(params.colours),
      materials: encodeFacetCsv(params.materials),
      minPrice: params.minPrice,
      maxPrice: params.maxPrice,
      includeSold: params.includeSold || undefined,
      sustainableOnly: params.sustainableOnly || undefined,
      acceptsOffers: params.acceptsOffers || undefined,
      minSellerRating: params.minSellerRating,
      buckets: params.buckets,
    })}`,
    undefined,
    { signal },
  );
  if (!payload.ok || !Array.isArray(payload.buckets)) return null;
  const buckets = payload.buckets
    .map((b) => ({
      startPence: Number(b.startPence),
      endPence: Number(b.endPence),
      count: Number(b.count),
    }))
    .filter(
      (b) =>
        Number.isInteger(b.startPence) &&
        Number.isInteger(b.endPence) &&
        Number.isInteger(b.count) &&
        b.count >= 0,
    );
  return {
    minPence: typeof payload.minPence === 'number' ? payload.minPence : null,
    maxPence: typeof payload.maxPence === 'number' ? payload.maxPence : null,
    bucketWidthPence:
      typeof payload.bucketWidthPence === 'number' ? payload.bucketWidthPence : null,
    buckets,
    fallback: payload.fallback === true ? true : undefined,
  };
}

/** GET /search/trending — real trending queries from the backend's
 *  query-frequency tracker (searchExtended.ts). Mirrors mobile
 *  feedApi.fetchTrendingSearches — returns [] when there is no real
 *  trend data; callers must not fabricate trends in that case.
 *  `frequency` is the observed search volume the tracker measured —
 *  surfaces may render it as demand evidence (Depop's "+8.8k searches"
 *  grammar); absent or non-positive counts stay omitted, never zeroed. */
export interface TrendingTerm {
  query: string;
  frequency?: number;
}

export async function fetchTrendingSearches(
  limit = 6,
  signal?: AbortSignal,
): Promise<TrendingTerm[]> {
  const payload = await fetchJson<{
    ok: boolean;
    items?: { query?: string; frequency?: number }[];
  }>(
    `/search/trending?limit=${Math.min(Math.max(limit, 1), 20)}`,
    undefined,
    { signal },
  );
  return (payload.items ?? [])
    .filter((i): i is { query: string; frequency?: number } =>
      typeof i.query === 'string' && i.query.length > 0,
    )
    .map((i) => ({
      query: i.query,
      frequency:
        typeof i.frequency === 'number' && i.frequency > 0
          ? i.frequency
          : undefined,
    }));
}

export interface ListingDetailResponse {
  listing: Listing | null;
  commerce?: unknown;
}

/** The commerce block on GET /listings/:id — same payload the mobile PDP
 *  reads via listingDetailContract.ts. Every field stays optional; absent
 *  facts stay absent on the mapped Listing. */
interface ListingCommerceWire {
  itemPrice?: number | null;
  buyerProtectionFee?: number | null;
  estimatedTotal?: number | null;
  shippingPrice?: number | null;
  shippingMethod?: string | null;
  shippingPayer?: string | null;
  estimatedDeliveryStart?: string | null;
  estimatedDeliveryEnd?: string | null;
  returnPolicy?: unknown;
  dispatchSlaDays?: number | null;
  /** Public seller-authored shop text, separate from platform return
   *  eligibility (listingsApi.ts ListingCommerceServerContext). */
  sellerPolicies?: StorefrontPolicies | null;
  /** Real authentication pipeline state — the detail route resolves it
   *  from the auth-request projection; absent claim = no claim. */
  authenticity?: {
    status?: 'not_offered' | 'eligible' | 'in_progress' | 'verified' | null;
    label?: string | null;
  } | null;
  /** The platform policy the PDP discloses — server-authored copy. */
  protectionPolicy?: {
    available?: boolean | null;
    label?: string | null;
    summary?: string | null;
  } | null;
}

function finiteNumber(value: unknown): number | null {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function isoDate(value: unknown): string | null {
  if (typeof value !== 'string' || value.trim().length === 0) return null;
  return Number.isFinite(Date.parse(value)) ? value : null;
}

/** Merge the commerce block onto the mapped listing — fills only fields the
 *  row didn't already carry (row truth wins), and never invents missing
 *  delivery/returns facts. */
function mergeListingCommerce(listing: Listing, commerce: unknown): Listing {
  if (!commerce || typeof commerce !== 'object') return listing;
  const c = commerce as ListingCommerceWire;
  const merged: Listing = { ...listing };

  if (merged.shippingPrice == null) {
    merged.shippingPrice = finiteNumber(c.shippingPrice);
  }
  if (!merged.shippingMethod && typeof c.shippingMethod === 'string' && c.shippingMethod) {
    merged.shippingMethod = c.shippingMethod;
  }
  if (!merged.shippingPayer && typeof c.shippingPayer === 'string' && c.shippingPayer) {
    merged.shippingPayer = c.shippingPayer;
  }
  if (!merged.estimatedDeliveryStart) {
    merged.estimatedDeliveryStart = isoDate(c.estimatedDeliveryStart);
  }
  if (!merged.estimatedDeliveryEnd) {
    merged.estimatedDeliveryEnd = isoDate(c.estimatedDeliveryEnd);
  }
  if (!merged.returnPolicy) {
    merged.returnPolicy = normalizeReturnPolicy(c.returnPolicy);
  }
  if (merged.dispatchSlaDays == null) {
    merged.dispatchSlaDays = finiteNumber(c.dispatchSlaDays);
  }

  // Full price incl. Buyer Protection — the price row's secondary figure.
  // Only the verifiable sum (item + fee) is used; an estimatedTotal that may
  // fold postage in would silently overstate it.
  const item = finiteNumber(c.itemPrice);
  const fee = finiteNumber(c.buyerProtectionFee);
  if (merged.priceWithProtection == null && item !== null && fee !== null) {
    merged.priceWithProtection = Math.round((item + fee) * 100) / 100;
  }

  // Authenticity + protection policy — the backend's claims, verbatim.
  const authStatus = c.authenticity?.status;
  if (
    merged.authenticity == null &&
    (authStatus === 'not_offered' ||
      authStatus === 'eligible' ||
      authStatus === 'in_progress' ||
      authStatus === 'verified')
  ) {
    merged.authenticity = {
      status: authStatus,
      label:
        typeof c.authenticity?.label === 'string' && c.authenticity.label
          ? c.authenticity.label
          : undefined,
    };
  }
  if (merged.protectionPolicy == null && c.protectionPolicy?.available === true) {
    merged.protectionPolicy = {
      available: true,
      label: c.protectionPolicy.label ?? null,
      summary: c.protectionPolicy.summary ?? null,
    };
  }
  // Seller-authored shop text — carried verbatim, trimmed; never merged
  // with platform policy fields.
  if (merged.sellerPolicies == null && c.sellerPolicies != null) {
    const p = c.sellerPolicies;
    const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
    const policies = { shipping: text(p.shipping), returns: text(p.returns), additional: text(p.additional) };
    if (policies.shipping || policies.returns || policies.additional) merged.sellerPolicies = policies;
  }
  return merged;
}

/**
 * POST /listings/:id/view — qualified detail view → the interactions
 * table feeding seller analytics (mobile useItemDetailData fires the
 * same write on item resolve). Fire-and-forget at call sites; the
 * server is idempotent and skips self-views/non-public listings.
 */
export async function trackListingView(
  listingId: string,
  options?: { qualified?: boolean; idempotencyKey?: string },
): Promise<void> {
  try {
    await fetchJson(`/listings/${encodeURIComponent(listingId)}/view`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ qualified: options?.qualified ?? true }),
    });
  } catch {
    // Analytics must never break the viewing flow.
  }
}

/**
 * GET /me/recently-viewed — the account's cross-device browsing history,
 * read from the same interactions rows trackListingView writes (backend
 * routes/recentlyViewed.ts). Newest first; deleted listings are excluded
 * server-side. The store seeds its device-local rails from this once per
 * session; a failure degrades honestly to the local-only rail (never a
 * fabricated history).
 */
export async function fetchRecentlyViewedListingIds(
  limit = 40,
): Promise<string[]> {
  const payload = await fetchJson<{
    ok: boolean;
    items?: { listingId: string; viewedAt?: string }[];
    error?: string;
  }>(`/me/recently-viewed?limit=${limit}`);
  if (!payload.ok || !Array.isArray(payload.items)) {
    throw new Error(payload.error ?? 'Recently viewed could not be loaded');
  }
  return payload.items.map((item) => item.listingId);
}

/**
 * POST /listings/:id/interact — the engagement write native fires from the
 * PDP (mobile trackListingInteraction). `action` is the public vocabulary —
 * the backend stores 'like' as 'wishlist', which is what seller analytics
 * count. Auth-required server-side; call sites fire it only on real member
 * intent, so a guest's local toggle never burns a guaranteed 401. Errors
 * are swallowed — engagement telemetry must never break the action it rode
 * in on.
 */
export async function trackListingInteraction(
  listingId: string,
  action: 'like' | 'save' | 'share',
  options?: { idempotencyKey?: string },
): Promise<void> {
  try {
    await fetchJson(`/listings/${encodeURIComponent(listingId)}/interact`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action,
        idempotencyKey: options?.idempotencyKey,
      }),
    });
  } catch {
    // Best-effort analytics write — the backend reports recorded:false on
    // its own failure paths too; the UI never blocks on it.
  }
}

/** GET /listings/:id/qa-summary — the aggregate Q&A summary native reads
 *  for the PDP "View all questions" affordance (questionCount,
 *  answeredQuestionCount, latest answered exchange). Counts cover only
 *  publicly-visible rows — quarantined/held content never leaks (§332). */
export interface ListingQaSummary {
  listingId: string;
  questionCount: number;
  answeredQuestionCount: number;
  latestAnsweredQuestion: string | null;
  latestAnswer: string | null;
  latestActivityAt: string | null;
}

export async function fetchListingQaSummary(
  listingId: string,
  signal?: AbortSignal,
): Promise<ListingQaSummary | null> {
  const payload = await fetchJson<{ ok?: boolean; summary?: ListingQaSummary }>(
    `/listings/${encodeURIComponent(listingId)}/qa-summary`,
    undefined,
    { signal },
  );
  return payload.ok && payload.summary ? payload.summary : null;
}

export async function fetchListingById(
  id: string,
  signal?: AbortSignal,
): Promise<Listing | null> {
  const payload = await fetchJson<{
    ok: boolean;
    listing?: BackendListingRow | null;
    commerce?: ListingCommerceWire | null;
    error?: string;
  }>(`/listings/${encodeURIComponent(id)}`, undefined, { signal });
  if (!payload.ok || !payload.listing) return null;
  const listing = mapBackendListingToListing(payload.listing);
  return listing ? mergeListingCommerce(listing, payload.commerce) : null;
}

/** Server-computed market position for a related set — the resale-analytics
 *  reading of the comparable set (Vinted's similar-items carousel carries the
 *  same statistics). `null` from the server when fewer than three comparables
 *  exist — a thin set is not a market, and no surface may quote a median from
 *  one. */
export interface RelatedMarketContext {
  comparableCount: number;
  lowGbp: number | null;
  medianGbp: number;
  highGbp: number | null;
  /** This listing's delta vs the median, whole percent (negative = under). */
  deltaVsMedianPct: number | null;
}

export async function fetchRelatedListings(
  id: string,
  limit = 12,
  signal?: AbortSignal,
): Promise<{ items: Listing[]; market: RelatedMarketContext | null }> {
  const payload = await fetchJson<ListResponse & { market?: RelatedMarketContext | null }>(
    `/listings/${encodeURIComponent(id)}/related${toQuery({ limit })}`,
    undefined,
    { signal },
  );
  return {
    items: mapBackendListings(extractRows(payload)),
    market: payload.market ?? null,
  };
}

export async function fetchSellerListings(
  sellerId: string,
  params: UserListingBrowseOptions & { cursor?: string; limit?: number; status?: string } = {},
  signal?: AbortSignal,
): Promise<ListingPage> {
  const payload = await fetchJson<ListResponse>(
    `/users/${encodeURIComponent(sellerId)}/listings${toQuery({ ...params, q: params.q?.trim() || undefined })}`,
    undefined,
    { signal },
  );
  return {
    items: mapBackendListings(extractRows(payload)),
    nextCursor: payload.nextCursor ?? null,
  };
}

/** The seller's own inventory — GET /users/:id/listings (mobile
 *  fetchUserListingsFromApi). No status filter: the owner reads drafts,
 *  paused and sold rows, not just the public 'active' set. */
export async function fetchMyListings(
  params: { cursor?: string; limit?: number; status?: string } = {},
  signal?: AbortSignal,
): Promise<ListingPage> {
  const session = await getAuthSession();
  if (!session?.userId) throw new Error('No authenticated user');
  const payload = await fetchJson<ListResponse>(
    `/users/${encodeURIComponent(session.userId)}/listings${toQuery({ limit: 200, ...params })}`,
    undefined,
    { signal },
  );
  return {
    items: mapInventoryListings(extractRows(payload)),
    nextCursor: payload.nextCursor ?? null,
  };
}

// ── Listing likers (Depop ProductLikersActivity grammar, OBSERVED via REA) ──
// GET /listings/:id/likers — the public "who liked this" social-proof read.
// A missing or non-active listing (404/409) resolves to null: the PDP keeps
// its plain count instead of rendering a control that cannot work.

export interface ListingLiker {
  id: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
  likedAt: string;
}

export async function fetchListingLikers(
  listingId: string,
  signal?: AbortSignal,
): Promise<{ total: number; likers: ListingLiker[] } | null> {
  try {
    const payload = await fetchJson<{
      ok: boolean;
      total?: number;
      likers?: unknown[];
    }>(`/listings/${encodeURIComponent(listingId)}/likers`, undefined, { signal });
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
    // 404/409/network — absence, not an error surface. The caller falls back
    // to the plain count it already had.
    return null;
  }
}

/**
 * POST /listings — the backend schema (index.ts) requires `id`, `sellerId`,
 * `title`, `description`, `priceGbp` and accepts the field set below. The
 * client mints `id` once per publish attempt (a stable UUID) so a retried
 * create is a byte-identical idempotent replay — the backend upserts by id
 * instead of producing a duplicate listing.
 *
 * `images` is NOT a schema field: media attaches through POST
 * /listing-images after the row exists (see {@link attachListingImage}).
 * The cover rides as `imageUrl` + `coverFinalizationId` — a cover URL the
 * backend can't match to a verified upload finalization is refused (422).
 */
export interface CreateListingInput {
  /** Client-minted stable id — reused verbatim across retries. */
  id: string;
  sellerId: string;
  title: string;
  description: string;
  priceGbp: number;
  /** Cover media's verified public URL. */
  imageUrl?: string;
  /** Finalization id proving the cover upload — required with imageUrl. */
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
  /** Structured shipping contract (the mobile grammar's wire shape —
   *  validated server-side by lib/listingCommerceFields). Carries the
   *  local-pickup declaration; built by buildWebShippingOptions, which
   *  only produces one when the composer can state it honestly. */
  shippingOptions?: {
    mode: 'free' | 'flat' | 'calculated';
    options: { key: string; label: string; priceGbp: number; estimatedDays: string }[];
    localPickup: boolean;
    dispatchDays?: number;
  };
  /** Seller-declared offer floor — % of list price (0-100); omit/0 = no
   *  floor (backend create schema accepts it, migration 362). */
  minOfferPct?: number | null;
  /** Seller offer opt-out (migration 378) — false declares "no offers". */
  acceptsOffers?: boolean;
  /** Seller-declared tags, independent of platform-verified grade. */
  sustainabilityTags?: string[];
}

export interface CreateListingResult {
  /** The listing id — echoed back from the client-supplied id. */
  listingId: string;
  /** Truthful landing status — 'risk_pending' when the publish gate held
   *  the listing for review rather than activating it. */
  status?: string;
}

export async function createListing(input: CreateListingInput): Promise<CreateListingResult> {
  const payload = await fetchJson<{
    ok: boolean;
    listingId?: string;
    status?: string;
    error?: string;
  }>('/listings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({...input,...(input.sustainabilityTags!==undefined?{sustainabilityTags:parseSellerSustainabilityTags(input.sustainabilityTags)}:{})}),
  });
  if (!payload.ok || !payload.listingId) {
    throw new Error(payload.error ?? 'Listing created but no id returned');
  }
  return { listingId: payload.listingId, status: payload.status };
}

/**
 * PATCH /listings/:id — the listingPatchSchema field whitelist
 * (backend/api/src/lib/listingPatch.ts) plus `status` transitions and the
 * `expectedUpdatedAt` optimistic-concurrency token: the `updatedAt` the
 * editor read. The write is refused with 409 LISTING_STALE when the row
 * moved since — pass the value from fetchListingById whenever editing a
 * loaded listing. `attachmentOrder`/`coverMediaId`/`removedAttachmentIds`
 * are NOT in the schema — cover changes carry via imageUrl +
 * coverFinalizationId, and media add/remove goes through /listing-images.
 */
export interface ListingPatchInput {
  title?: string;
  description?: string;
  priceGbp?: number;
  imageUrl?: string;
  coverFinalizationId?: string;
  status?: string;
  category?: string;
  brand?: string;
  size?: string;
  condition?: string;
  originalPriceGbp?: number;
  shippingMethod?: string;
  shippingPayer?: string;
  /** Structured shipping contract — same wire shape as the create input;
   *  the backend patch whitelist (lib/listingPatch.ts) accepts it. An
   *  explicit `null` CLEARS the declaration (the backend stores SQL NULL,
   *  never a jsonb 'null' literal); `undefined` leaves the column alone.
   *  The edit flow sends null when it can no longer restate a contract it
   *  authored — see useSellPublish's stale-contract guard. */
  shippingOptions?: {
    mode: 'free' | 'flat' | 'calculated';
    options: { key: string; label: string; priceGbp: number; estimatedDays: string }[];
    localPickup: boolean;
    dispatchDays?: number;
  } | null;
  /** Seller-declared offer floor — % of list price (0-100); null clears. */
  minOfferPct?: number | null;
  /** Seller offer opt-out (migration 378) — false declares "no offers". */
  acceptsOffers?: boolean;
  sustainabilityTags?: string[];
  /** Seller-declared per-category specifics (listings.attributes JSONB) —
   *  the composer's colour/material fields fold into this map; the write
   *  path validates it against the category registry and converges the
   *  vocabulary keys (migration 419). */
  attributes?: Record<string, string | number | boolean>;
  expectedUpdatedAt?: string;
}

export interface PatchListingResult {
  listingId: string;
  status?: string;
  /** The row's new updatedAt — the next save's expectedUpdatedAt. */
  updatedAt?: string;
}

export async function patchListing(
  id: string,
  patch: ListingPatchInput,
): Promise<PatchListingResult> {
  const payload = await fetchJson<{
    ok: boolean;
    listingId?: string;
    status?: string;
    updatedAt?: string;
    error?: string;
  }>(`/listings/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({...patch,...(patch.sustainabilityTags!==undefined?{sustainabilityTags:parseSellerSustainabilityTags(patch.sustainabilityTags)}:{})}),
  });
  return {
    listingId: payload.listingId ?? id,
    status: payload.status,
    updatedAt: payload.updatedAt,
  };
}

/**
 * POST /listing-images — attach one verified upload to a listing row.
 * The backend re-checks the finalization (ownership, finalized status and
 * that `imageUrl` matches the upload's public/canonical URL), so callers
 * must send the same publicUrl the finalize receipt returned.
 * Idempotent on `id` — mint a deterministic id per (listing, slot) so a
 * publish retry re-drives the same upsert instead of duplicating rows.
 */
export interface ListingImageAttachInput {
  /** Attachment row id — stable per (listingId, position) for retries. */
  id: string;
  listingId: string;
  imageUrl: string;
  sortOrder: number;
  mediaType?: 'image' | 'video';
  finalizationId: string;
  /** Post-orientation pixel dims — the backend prefers its own
   *  pipeline-measured values when present. */
  mediaWidth?: number;
  mediaHeight?: number;
  /** Poster still for video media — a client-rendered frame upload. */
  posterUrl?: string | null;
  blurhash?: string | null;
  focalX?: number | null;
  focalY?: number | null;
}

export async function attachListingImage(
  body: ListingImageAttachInput,
): Promise<{ ok: boolean }> {
  return fetchJson<{ ok: boolean }>('/listing-images', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

/** DELETE /listings/:id — mobile deleteListingOnApi. Owner-scoped; the
 *  canonical lifecycle allows it from active/paused/draft and rejects
 *  from terminal states, so callers get a truthful error, not a fake ok. */
export async function deleteListing(id: string): Promise<void> {
  await fetchJson<{ ok: boolean }>(`/listings/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

/**
 * POST /listings/:id/unschedule — the only owner action a queued listing accepts
 * (routes/listingLifecycle.ts: 'scheduled' → 'draft', clears `scheduled_at`; any
 * other status 409s, because unscheduling something that was never queued is not a
 * no-op the API pretends succeeded). Non-owners 403.
 *
 * `status` is the landing status the server actually moved the row to — trust it
 * over the expectation, the same rule the patch verb above follows.
 */
export interface UnscheduleListingResult {
  listingId: string;
  status?: string;
}

export async function unscheduleListing(id: string): Promise<UnscheduleListingResult> {
  const payload = await fetchJson<{
    ok: boolean;
    listingId?: string;
    status?: string;
    error?: string;
  }>(`/listings/${encodeURIComponent(id)}/unschedule`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  return { listingId: payload.listingId ?? id, status: payload.status };
}

/**
 * POST /listings/:id/schedule — (re)schedules a listing's go-live. The
 * route is an upsert (backend/api/src/routes/listingLifecycle.ts): a
 * 'scheduled' row moves its slot (eBay's editable-while-queued grammar)
 * as well as a 'draft' row entering the queue; any other status 409s
 * LISTING_NOT_SCHEDULABLE. `scheduledAt` must be a valid future instant
 * within the 21-day cap (validateScheduledAt server-side) — an
 * 'Immediately' pick is not an owner action; the activation sweep owns
 * putting a queued row live.
 */
export interface ScheduleListingResult {
  ok: boolean;
  listingId?: string;
  status?: string;
  /** The committed go-live instant (ISO-8601) — trust the server's
   *  answer, not the request's. */
  scheduledAt?: string;
  /** Whether the draft would actually activate when due — the sweep
   *  re-validates on the slot, so the seller deserves to know NOW whether
   *  this listing is publishable (missingRequired names what isn't). */
  activationReady?: boolean;
  missingRequired?: string[];
}

export async function scheduleListing(
  id: string,
  scheduledAt: string,
): Promise<ScheduleListingResult> {
  const payload = await fetchJson<{
    ok: boolean;
    listingId?: string;
    status?: string;
    scheduledAt?: string;
    activationReady?: boolean;
    missingRequired?: string[];
    error?: string;
  }>(`/listings/${encodeURIComponent(id)}/schedule`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ scheduledAt }),
  });
  return {
    ok: payload.ok,
    listingId: payload.listingId ?? id,
    status: payload.status,
    scheduledAt: payload.scheduledAt,
    activationReady: payload.activationReady,
    missingRequired: payload.missingRequired,
  };
}

/**
 * POST /listings/:id/relist — a command, not a status transition. It clones
 * content, attributes and media bindings into a NEW listing id (watchers and
 * listing history do not travel), from a `sold` or `paused` source only:
 * `sold` is the canonical unsold/ended relist, `paused` is the seller-hidden
 * equivalent, and any other source 409s with `LISTING_NOT_RELISTABLE`.
 *
 * The clone's status is the server's decision, not the caller's: the category
 * checks and the publish-risk gate choose between `active`, `draft` and
 * `risk_pending`. A client that assumed the relist came back live would report a
 * listing as live on a surface where the risk gate is holding it — so the landing
 * status is read from the response, exactly as the native caller does
 * (`relistListingOnApi` in frontend/src/services/listingsApi.ts).
 */
export interface RelistListingResult {
  listingId: string;
  status?: string;
  fieldsCopied?: string[];
}

export async function relistListing(id: string): Promise<RelistListingResult> {
  const payload = await fetchJson<{
    ok: boolean;
    listingId?: string;
    status?: string;
    fieldsCopied?: string[];
    error?: string;
  }>(`/listings/${encodeURIComponent(id)}/relist`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  return {
    listingId: payload.listingId ?? id,
    status: payload.status,
    fieldsCopied: payload.fieldsCopied,
  };
}

// ── Q&A (listing questions) ──────────────────────────────────────────────────

interface QuestionAnswerRow {
  text?: string;
  responderName?: string | null;
  createdAt?: string;
  moderationState?: string | null;
}

interface QuestionRow {
  id: string | number;
  listingId?: string;
  /** Live wire name (GET /listings/:id/questions). */
  text?: string;
  /** Legacy aliases some rows may carry. */
  question?: string;
  body?: string;
  askerName?: string | null;
  askerUsername?: string;
  askerId?: string;
  createdAt?: string;
  /** 'quarantined' marks an author-visible held row (migration 332). */
  moderationState?: string | null;
  answer?: QuestionAnswerRow | string | null;
  answerBody?: string | null;
  answeredAt?: string | null;
  answererId?: string | null;
  answerModerationState?: string | null;
}

/** Wire 'visible'/'quarantined' → contract 'published'/'pending_review'. */
function toModerationState(value: unknown): 'published' | 'pending_review' | null {
  if (value === 'quarantined' || value === 'pending_review') return 'pending_review';
  if (value === 'visible' || value === 'published') return 'published';
  return null;
}

function mapQuestionRow(r: QuestionRow, listingId: string): ListingQuestion {
  const answerObj = r.answer && typeof r.answer === 'object' ? r.answer : null;
  const answerText =
    typeof r.answer === 'string' && r.answer
      ? r.answer
      : answerObj?.text ?? r.answerBody ?? null;
  return {
    id: String(r.id),
    listingId: r.listingId ?? listingId,
    askerId: r.askerId,
    askerName: r.askerName ?? r.askerUsername ?? 'Member',
    text: r.text ?? r.question ?? r.body ?? '',
    createdAt: r.createdAt,
    moderationState: toModerationState(r.moderationState),
    answer: answerText
      ? {
          text: answerText,
          responderName: answerObj?.responderName ?? '',
          createdAt: answerObj?.createdAt ?? r.answeredAt ?? undefined,
          moderationState: toModerationState(
            answerObj?.moderationState ?? r.answerModerationState,
          ),
        }
      : null,
  };
}

export async function fetchListingQuestions(
  listingId: string,
  signal?: AbortSignal,
): Promise<ListingQuestion[]> {
  const payload = await fetchJson<{ ok?: boolean; items?: QuestionRow[]; questions?: QuestionRow[] }>(
    `/listings/${encodeURIComponent(listingId)}/questions`,
    undefined,
    { signal },
  );
  const rows = payload.items ?? payload.questions ?? [];
  return rows.map((r) => mapQuestionRow(r, listingId));
}

/**
 * POST /listings/:id/questions — persists a buyer question. The returned row
 * may be moderation-held ('pending_review'): it is persisted and visible to
 * its author, and filtered from public reads until review (backend §332).
 */
export async function postListingQuestion(
  listingId: string,
  text: string,
): Promise<ListingQuestion> {
  const payload = await fetchJson<{ ok: boolean; question?: QuestionRow }>(
    `/listings/${encodeURIComponent(listingId)}/questions`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    },
  );
  if (!payload.question) throw new Error('Question was not created');
  return mapQuestionRow(payload.question, listingId);
}

/**
 * POST /listings/:listingId/questions/:questionId/answer — seller-only write.
 * Returns the answer payload; the question row itself is unchanged.
 */
export async function answerListingQuestion(
  listingId: string,
  questionId: string,
  text: string,
): Promise<NonNullable<ListingQuestion['answer']>> {
  const payload = await fetchJson<{ ok: boolean; answer?: QuestionAnswerRow }>(
    `/listings/${encodeURIComponent(listingId)}/questions/${encodeURIComponent(questionId)}/answer`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    },
  );
  if (!payload.answer?.text) throw new Error('Answer was not recorded');
  return {
    text: payload.answer.text,
    responderName: payload.answer.responderName ?? '',
    createdAt: payload.answer.createdAt,
    moderationState: toModerationState(payload.answer.moderationState),
  };
}

// ── Report listing (listingsApi.ts reportListing) ──────────────────────────
// POST /listings/:listingId/report — the consumer-report write bridged into
// the safety case graph via recordConsumerReport (routes/listings.ts).
// Shared 14-value reason enum; `details` is capped at 500 chars server-side;
// `idempotencyKey` resolves a retried submit to the original report row.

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

export async function reportListing(
  listingId: string,
  input: {
    reason: ListingReportReason;
    details?: string;
    idempotencyKey?: string;
  },
): Promise<{ reportId: string; noticeId?: string }> {
  const payload = await fetchJson<{
    ok: boolean;
    reportId?: string;
    noticeId?: string;
  }>(`/listings/${encodeURIComponent(listingId)}/report`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      reason: input.reason,
      details: input.details?.trim() ? input.details.trim() : undefined,
      idempotencyKey: input.idempotencyKey,
    }),
  });
  if (!payload.ok || !payload.reportId) {
    throw new Error('Report was not submitted');
  }
  return { reportId: payload.reportId, noticeId: payload.noticeId };
}
