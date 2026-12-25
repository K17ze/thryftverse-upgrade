import type {
  Listing,
  ListingCondition,
  ListingEngagementSummaryApi,
  ListingLifecycleStatus,
  ListingSeller,
} from './listingsApi';
import {
  resolveListingCategoryPolicy,
  type ListingFieldKey,
} from '../contracts/listingCategoryPolicy';
import { CONDITION_NAMES } from '../contracts/taxonomy';
import type { ListingMediaRecord } from '../contracts/listingMedia';
import type { ListingAttributes } from './categoryAttributes';
import { filterSellerSustainabilityTags } from '../../../packages/contracts/sustainabilityTags';
import { resolveListingStatus } from '../../../packages/domain/listingStatus';
import { listingHoldOf } from '../../../packages/domain/listingHold';

/**
 * Canonical backend listing → frontend Listing view-model mapper.
 *
 * Every backend row (from /listings, /feed/home, /listings/:id, /search, /related)
 * is normalized through `mapBackendListingToListing` so that the UI always receives
 * a stable visual contract — regardless of which endpoint produced the row.
 *
 * Missing commercial facts stay missing. Rendering layers may explain or
 * omit absent data, but this mapper must never manufacture a product title,
 * brand, size, condition, category, seller, price or timestamp.
 *
 * This is additive hardening. It does not remove any existing field.
 */

export interface BackendListingRow {
  id: string;
  sellerId?: string | null;
  title?: string | null;
  description?: string | null;
  priceGbp?: number | string | null;
  imageUrl?: string | null;
  images?: string[] | null;
  /** Canonical media records (derivatives, blurhash/LQIP, focal point,
   *  poster) served alongside the flat `images` array. */
  media?: ListingMediaRecord[] | null;
  mediaAspectRatio?: number | null;
  mediaWidth?: number | null;
  mediaHeight?: number | null;
  status?: string | null;
  /** `listings.pause_source` (migration 305) as the server resolved it: why a paused row is
   *  paused. Absent on payloads that do not project it, which means no claim, not no hold. */
  holdSource?: string | null;
  pauseSource?: string | null;
  category?: string | null;
  subcategory?: string | null;
  brand?: string | null;
  size?: string | null;
  condition?: string | null;
  originalPriceGbp?: number | string | null;
  createdAt?: string | null;
  /** Live-auction end timestamp served by /listings — present only when the
   *  listing has a live auction. */
  auctionEndsAt?: string | null;
  shippingMethod?: string | null;
  shippingPayer?: string | null;
  seller?: ListingSeller | null;
  likes?: number | null;
  /** Units still purchasable (migration 392). Absent on older payloads. */
  quantityAvailable?: number | null;
  views?: number | null;
  engagement?: ListingEngagementSummaryApi | null;
  /** Pinned/featured listing — shown first in the Shop grid when true. */
  featured?: boolean | null;
  /** Server-stamped paid-placement flag on promoted feed units. */
  promoted?: boolean | null;
  /** Server-generated disclosure label ("Sponsored") — verbatim only. */
  disclosure?: string | null;
  /** Promotion id on promoted units — posted to /promotions/:id/click on
   *  tap-through so seller stats count real taps. Never present organically. */
  promotionId?: string | null;
  /** Active paid bump (migration 423) — server-stamped on feed units whose
   *  listing carries a live bump row. No row ⇒ absent ⇒ no marker. */
  bumped?: boolean | null;
  /** ISO expiry of the active bump — the marker dies with the row. */
  bumpedUntil?: string | null;
  /** Seller-declared postage cost (migration 424) — GBP minor units.
   *  Absent/NULL = undeclared: the tile states posture only. */
  shippingCostMinor?: number | null;
  sustainabilityGrade?: 'A' | 'B' | 'C' | 'D' | null;
  sustainabilityTags?: string[] | null;
  materialComposition?: string | null;
  weightKg?: number | null;
  /** Structured per-category specifics (listings.attributes JSONB) —
   *  schema per services/categoryAttributes.ts. Absent on pre-326 rows. */
  attributes?: ListingAttributes | null;
  /** Seller-declared offer floor as % of list price — null = no floor. */
  minOfferPct?: number | null;
  /** Server-computed floor in GBP (minOfferPct × current price). Emitted
   *  by the detail endpoint so clients never recompute the boundary. */
  offerFloorGbp?: number | null;
  /** Seller offer opt-out (migration 378) — false = Make offer is closed.
   *  Absent on pre-378 rows = platform default (accepting). */
  acceptsOffers?: boolean | null;
  /** Detail endpoints may project the capability under the domain name —
   *  read tolerantly so either wire shape lands. */
  openToOffers?: boolean | null;
  /** Declared colour/material (migration 418) — the list wires project the
   *  generated columns; the detail payload carries them inside `attributes`. */
  colour?: string | null;
  material?: string | null;
  /** Server-computed platform buyer-protection fee at the row's price —
   *  lib/orderPricing.ts owns the formula; the tile never re-derives it. */
  buyerProtectionFeeGbp?: number | string | null;
}

/**
 * Discovery tiles cannot communicate absent commercial facts with the same
 * care as a detail screen. Keep incomplete records available to detail routes,
 * but exclude them from compact feeds instead of filling them with invented
 * values.
 *
 * Category-aware (Phase 5 WP7): brand and size are NOT universally required.
 * A brandless vintage item or a sizeless home good is still display-ready
 * when the category policy says brandless/sizeless is valid. The universal
 * floor is: title, condition, price, sellerId, category, description, createdAt.
 */
export type DisplayReadyListing = Listing & {
  title: string;
  brand: string | null;
  size: string | null;
  condition: ListingCondition;
  price: number;
  sellerId: string;
  category: string;
  description: string;
  createdAt?: string;
};

function toFinitePrice(value: unknown): number | null {
  if (value == null || value === '') return null;
  const n = typeof value === 'string' ? Number(value) : Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function toFiniteOriginalPrice(value: unknown): number | undefined {
  if (value == null) return undefined;
  const n = typeof value === 'string' ? Number(value) : Number(value);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

function normalizeCondition(value: unknown): ListingCondition | null {
  if (typeof value === 'string' && value.length > 0) {
    const match = CONDITION_NAMES.find(
      (c) => c.toLowerCase() === value.toLowerCase()
    ) as ListingCondition | undefined;
    if (match) return match;
  }
  return null;
}

function normalizeAttributes(value: unknown): ListingAttributes | null {
  // Scalar-only map — anything else (arrays, nested objects) is dropped so
  // PDP attribute rows never render fabricated shapes.
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const out: ListingAttributes = {};
  for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
      out[key] = v;
    }
  }
  return Object.keys(out).length > 0 ? out : null;
}

function normalizeStatus(value: unknown): ListingLifecycleStatus {
  // One vocabulary decides what a status claim means (packages/domain/listingStatus.js), and it is
  // asserted against the schema and the API's own command table on every domain run. Backend
  // payloads occasionally arrive capitalized ('Active') or padded — a casing miss must not collapse
  // the row. And the two statuses this boundary used to collapse to 'unknown' are both real:
  // 'risk_pending' is a hold the API returns on purpose so a seller sees "under review", and
  // 'scheduled' is what this app's own Sell flow produces. A row that reads 'unknown' loses its
  // badge, its affordances and its filter membership.
  return resolveListingStatus(value);
}

function collectMedia(row: BackendListingRow): string[] {
  const fromArray = Array.isArray(row.images)
    ? row.images.filter((uri) => typeof uri === 'string' && uri.trim().length > 0)
    : [];
  if (fromArray.length > 0) return fromArray;

  const fromSingle =
    typeof row.imageUrl === 'string' && row.imageUrl.trim().length > 0
      ? row.imageUrl
      : '';
  if (fromSingle) return [fromSingle];

  // Last resort: derive URIs from the canonical media[] records so a
  // payload that only ships media still renders.
  if (Array.isArray(row.media)) {
    return row.media
      .map((m) => (typeof m?.uri === 'string' ? m.uri : typeof m?.url === 'string' ? m.url : ''))
      .filter((uri) => uri.trim().length > 0);
  }

  return [];
}

function collectMediaRecords(row: BackendListingRow): ListingMediaRecord[] | undefined {
  if (!Array.isArray(row.media)) return undefined;
  const records: ListingMediaRecord[] = [];
  for (const raw of row.media) {
    if (!raw || typeof raw !== 'object') continue;
    const uri =
      typeof raw.uri === 'string' && raw.uri.trim().length > 0
        ? raw.uri
        : typeof raw.url === 'string' && raw.url.trim().length > 0
          ? raw.url
          : null;
    if (!uri) continue;
    // Normalize with safe defaults — older payloads may only carry the
    // legacy `{ id, url, sortOrder }` trio. Absent placeholder/derivative
    // data stays absent rather than being fabricated.
    records.push({
      ...raw,
      id: typeof raw.id === 'string' ? raw.id : `${row.id ?? 'listing'}:${records.length}`,
      uri,
      url: typeof raw.url === 'string' && raw.url.trim().length > 0 ? raw.url : uri,
      kind: raw.kind === 'video' ? 'video' : 'image',
      sortOrder: typeof raw.sortOrder === 'number' ? raw.sortOrder : records.length,
      width: typeof raw.width === 'number' ? raw.width : null,
      height: typeof raw.height === 'number' ? raw.height : null,
      focalPoint: raw.focalPoint ?? null,
      poster: typeof raw.poster === 'string' ? raw.poster : null,
      posterVerifiedAt: typeof raw.posterVerifiedAt === 'string' ? raw.posterVerifiedAt : null,
      blurhash: typeof raw.blurhash === 'string' ? raw.blurhash : null,
      lqip: typeof raw.lqip === 'string' ? raw.lqip : null,
      derivatives: Array.isArray(raw.derivatives) ? raw.derivatives : [],
    });
  }
  return records.length > 0 ? records : undefined;
}

function nonBlank(v: unknown): string | null {
  return typeof v === 'string' && v.trim().length > 0 ? v.trim() : null;
}

function normalizeSeller(row: BackendListingRow): ListingSeller | null {
  const seller = row.seller;
  if (seller && typeof seller === 'object' && seller.id) {
    return {
      id: seller.id,
      username: nonBlank(seller.username),
      avatar: nonBlank(seller.avatar),
      rating: typeof seller.rating === 'number' && Number.isFinite(seller.rating) ? seller.rating : null,
      reviewCount: typeof seller.reviewCount === 'number' && Number.isFinite(seller.reviewCount) ? seller.reviewCount : null,
      location: nonBlank(seller.location),
      verified: typeof seller.verified === 'boolean' ? seller.verified : null,
      // Trimmed trust projection emitted by GET /listings/:id — same
      // aggregates as GET /sellers/:id, so the PDP paints real facts on
      // first render instead of waiting for the second fetch.
      completedSales:
        typeof seller.completedSales === 'number' && Number.isFinite(seller.completedSales)
          ? seller.completedSales
          : null,
      responseRate:
        typeof seller.responseRate === 'number' && Number.isFinite(seller.responseRate)
          ? seller.responseRate
          : null,
      memberSince: nonBlank(seller.memberSince),
      reachState: seller.reachState ?? null,
      holidayMode: typeof seller.holidayMode === 'boolean' ? seller.holidayMode : null,
      holidayModeUntil: nonBlank(seller.holidayModeUntil),
      awayMessage: nonBlank(seller.awayMessage),
    };
  }
  return null;
}

export function mapBackendListingToListing(row: BackendListingRow): Listing {
  const id = nonBlank(row.id);
  if (!id) {
    throw new Error('Listing response is missing a stable id');
  }
  const status = normalizeStatus(row.status);
  const holdSource = listingHoldOf({
    status: row.status,
    holdSource: row.holdSource ?? row.pauseSource,
  })?.source ?? null;
  const priceGbp = toFinitePrice(row.priceGbp);
  const protectionFeeGbp = toFinitePrice(row.buyerProtectionFeeGbp);

  return {
    id,
    title: nonBlank(row.title),
    brand: nonBlank(row.brand),
    size: nonBlank(row.size),
    condition: normalizeCondition(row.condition),
    price: priceGbp,
    originalPrice: toFiniteOriginalPrice(row.originalPriceGbp),
    images: collectMedia(row),
    media: collectMediaRecords(row),
    mediaAspectRatio:
      typeof row.mediaAspectRatio === 'number' && Number.isFinite(row.mediaAspectRatio)
        ? row.mediaAspectRatio
        : null,
    mediaWidth:
      typeof row.mediaWidth === 'number' && Number.isFinite(row.mediaWidth)
        ? row.mediaWidth
        : null,
    mediaHeight:
      typeof row.mediaHeight === 'number' && Number.isFinite(row.mediaHeight)
        ? row.mediaHeight
        : null,
    // Engagement counters prefer the top-level fields (feed/search rows
    // and legacy payloads). The PDP detail emit carries them ONLY inside
    // `engagement` (likes = wishlistCount there), so fall back to that
    // object — never fabricate a counter the server did not send.
    likes:
      typeof row.likes === 'number' && row.likes > 0
        ? row.likes
        : typeof row.engagement?.likes === 'number' && row.engagement.likes > 0
          ? row.engagement.likes
          : 0,
    views:
      typeof row.views === 'number' && row.views > 0
        ? row.views
        : typeof row.engagement?.views === 'number' && row.engagement.views > 0
          ? row.engagement.views
          : 0,
    // Units still purchasable (migration 392). Deliberately `null` when the wire
    // omits it rather than defaulting to 1: the item page must not claim a stock
    // count for an older payload it cannot vouch for.
    quantityAvailable:
      typeof row.quantityAvailable === 'number' && Number.isFinite(row.quantityAvailable)
        ? row.quantityAvailable
        : null,
    isSold: status === 'sold',
    sellerId: nonBlank(row.sellerId),
    seller: normalizeSeller(row),
    category: nonBlank(row.category),
    subcategory: nonBlank(row.subcategory),
    description: nonBlank(row.description),
    createdAt: nonBlank(row.createdAt),
    auctionEndsAt: nonBlank(row.auctionEndsAt),
    status,
    holdSource,
    shippingMethod: row.shippingMethod ?? null,
    shippingPayer: row.shippingPayer ?? null,
    engagement: row.engagement ?? null,
    featured: row.featured === true ? true : null,
    promoted: row.promoted === true ? true : undefined,
    disclosure: row.promoted === true ? nonBlank(row.disclosure) : undefined,
    // Fail-closed: the promotion id is only carried on units the server
    // stamped as promoted — an organic row can never leak a tracking id.
    promotionId: row.promoted === true ? nonBlank(row.promotionId) : undefined,
    // Bump marker — fail-closed: only a server-stamped `bumped: true`
    // carries the marker and its expiry; anything else stays undefined.
    isBumped: row.bumped === true ? true : undefined,
    bumpedUntil:
      row.bumped === true ? nonBlank(row.bumpedUntil) ?? undefined : undefined,
    // Declared postage cost — a finite non-negative number only; anything
    // else stays null so no tile paints a figure the seller didn't declare.
    shippingCostMinor:
      typeof row.shippingCostMinor === 'number' &&
      Number.isFinite(row.shippingCostMinor) &&
      row.shippingCostMinor >= 0
        ? row.shippingCostMinor
        : null,
    sustainabilityGrade: row.sustainabilityGrade ?? null,
    sustainabilityTags: filterSellerSustainabilityTags(row.sustainabilityTags),
    materialComposition: row.materialComposition ?? null,
    weightKg: row.weightKg ?? null,
    attributes: normalizeAttributes(row.attributes),
    minOfferPct:
      typeof row.minOfferPct === 'number' && Number.isFinite(row.minOfferPct)
        ? row.minOfferPct
        : null,
    offerFloorGbp:
      typeof row.offerFloorGbp === 'number' && Number.isFinite(row.offerFloorGbp)
        ? row.offerFloorGbp
        : null,
    acceptsOffers:
      typeof row.acceptsOffers === 'boolean'
        ? row.acceptsOffers
        : typeof row.openToOffers === 'boolean'
          ? row.openToOffers
          : null,
    // Declared colour/material — the column projection wins; a detail
    // payload that carries only the attributes map still states the fact.
    colour:
      (typeof row.colour === 'string' && row.colour.trim()) ||
      (typeof row.attributes?.colour === 'string' && row.attributes.colour.trim()) ||
      null,
    material:
      (typeof row.material === 'string' && row.material.trim()) ||
      (typeof row.attributes?.material === 'string' && row.attributes.material.trim()) ||
      null,
    buyerProtectionFeeGbp: protectionFeeGbp,
    // Vinted's compare-time price anatomy (B2): the fee-inclusive total
    // rides beside the base price. Derived from the SERVER's fee (the same
    // formula checkout owns) — never a client-guessed rate; a row with no
    // fee states no total.
    priceWithProtection:
      priceGbp != null && protectionFeeGbp != null
        ? priceGbp + protectionFeeGbp
        : undefined,
  };
}

export function isDisplayReadyListing(listing: Listing): listing is DisplayReadyListing {
  // Universal floor: these fields are always required for a feed tile.
  const hasUniversalFields = listing.title !== null
    && listing.condition !== null
    && listing.price !== null
    && listing.sellerId !== null
    && listing.category !== null
    && listing.description !== null
    && listing.createdAt !== null;

  if (!hasUniversalFields) return false;

  // Category-aware: brand and size are only required when the category
  // policy says they are NOT valid as absent (brandlessValid/sizelessValid
  // = false). For categories where brandless/sizeless is valid, a null
  // brand/size does not disqualify the listing from the feed.
  const policy = resolveListingCategoryPolicy(listing.category, listing.subcategory);
  if (!policy.brandlessValid && listing.brand === null) return false;
  if (!policy.sizelessValid && listing.size === null) return false;

  return true;
}

export function mapBackendListings(
  rows: unknown[] | null | undefined
): DisplayReadyListing[] {
  if (!Array.isArray(rows)) return [];
  const mapped: Listing[] = [];
  for (const row of rows) {
    if (row == null || typeof row !== 'object') continue;
    try {
      mapped.push(mapBackendListingToListing(row as BackendListingRow));
    } catch {
      // A feed cannot render an item without a stable identity. Detail fetches
      // still surface this contract violation through the single-row mapper.
    }
  }
  const displayReady = mapped.filter(isDisplayReadyListing);

  // Telemetry: log when identity fallback is needed for valid listings.
  // This tracks how often brandless/sizeless listings (valid per category
  // policy) enter the feed via the fallback path.
  for (const listing of displayReady) {
    if (listing.brand === null || listing.size === null) {
      logIdentityFallbackTelemetry(listing);
    }
  }

  return displayReady;
}

// ── Identity synthesis ──────────────────────────────────────────────────────

/**
 * Synthesize a display-ready identity line for a listing card.
 *
 * Pattern (per Phase 5 WP7):
 *   1. brand + title  → "Nike · Vintage Jacket"
 *   2. clean title    → "Vintage Levi's 501 Denim Jacket"
 *   3. category fallback → "Home · Vintage Jacket" (when brand is absent
 *      and the title is too generic to be the sole identity)
 *
 * Brandless listings (valid per category policy) still produce a valid
 * identity — they use the clean title or a category-based fallback.
 * Sizeless listings are not part of card identity (size is a PDP fact).
 */
export function synthesizeListingIdentity(listing: Listing): string {
  const title = listing.title ?? 'Untitled listing';
  const brand = listing.brand;
  const category = listing.category;

  if (brand && brand.trim()) {
    return `${brand.trim()} · ${title}`;
  }

  // Brandless: use the clean title. If the title is very short/generic,
  // prepend the category so the card still has a scannable identity.
  if (title.trim().length < 12 && category && category.trim()) {
    return `${category.trim()} · ${title}`;
  }

  return title;
}

/**
 * Log completeness telemetry when identity fallback is needed.
 * Called by feed/search mappers when a listing enters the feed without
 * a brand (and brandless is valid for its category) so we can track
 * how often the fallback path is exercised.
 */
export function logIdentityFallbackTelemetry(listing: Listing): void {
  const policy = resolveListingCategoryPolicy(listing.category, listing.subcategory);
  const missingFields: ListingFieldKey[] = [];
  if (listing.brand === null && policy.brandlessValid) missingFields.push('brand');
  if (listing.size === null && policy.sizelessValid) missingFields.push('size');

  if (missingFields.length > 0) {
    // Telemetry: a valid listing entered the feed using a category-aware
    // fallback. This is expected behaviour, not an error — the warn level
    // makes it visible in dev tooling without alarming production logs.
    console.warn(
      `[listingMapper] Identity fallback used for listing ${listing.id}: ` +
      `missing [${missingFields.join(', ')}] (valid for category "${listing.category}")`,
    );
  }
}

/**
 * Friendly, premium-toned error copy. Never exposes raw fetch URLs or stack.
 * Used by BrowseScreen / UnifiedDiscoveryScreen / sync banners so users never see
 * "Network request failed for http://10.0.2.2:4000/listings?..." style text.
 */
export function friendlyBackendError(error: unknown): string {
  if (!error) return 'Live listings are temporarily unavailable.';
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : 'Live listings are temporarily unavailable.';

  const lower = message.toLowerCase();
  if (lower.includes('offline') || lower.includes('internet connection')) {
    return 'You appear to be offline. Showing what’s already on your device.';
  }
  if (lower.includes('failed to fetch') || lower.includes('network request failed')) {
    return 'We couldn’t reach the live feed. Showing cached listings.';
  }
  if (lower.includes('timeout') || lower.includes('timed out')) {
    return 'The feed took too long to respond. Showing cached listings.';
  }
  if (lower.includes('404') || lower.includes('not found')) {
    return 'This listing is no longer available.';
  }
  if (lower.includes('401') || lower.includes('unauthorized') || lower.includes('forbidden')) {
    return 'Sign in again to see the latest live listings.';
  }
  if (lower.includes('500') || lower.includes('server') || lower.includes('internal')) {
    return 'The server hit a snag. Showing cached listings.';
  }
  if (message.length > 80) {
    return 'Live listings are temporarily unavailable. Showing cached listings.';
  }
  return message;
}
