/**
 * Discovery Listing Summary Contract — Thryftverse Production Domain
 *
 * Production domain contract for a listing summary used in discovery feed
 * units. This contract is the production source of truth for the listing
 * tile payload — it must NOT depend on `data/mockData` types.
 *
 * The mock-data `Listing` type is a development/demo shape that carries
 * fields not relevant to discovery tiles (full description, shipping
 * details, etc.). This contract captures only the fields a discovery tile
 * needs, with nullable commerce facts (brand/size/condition) so the UI
 * never fabricates values (audit §02, P0.4).
 *
 * Mapper: `mapListingToDiscoverySummary` converts any source listing
 * (mock-data `Listing` or backend listing) into this production contract.
 */

// ============================================================================
// SHARED SELLER SUMMARY
// ============================================================================

/**
 * Minimal seller identity for a discovery tile. Carries only the fields
 * needed to render a seller row — never full profile data.
 */
export interface DiscoverySellerSummary {
  id: string;
  username: string | null;
  avatar: string | null;
  verified?: boolean | null;
}

// ============================================================================
// LISTING CONDITION
// ============================================================================

export type { ListingCondition } from './taxonomy';
import type { ListingCondition } from './taxonomy';
import type { ListingMediaRecord } from './listingMedia';

// ============================================================================
// DISCOVERY LISTING SUMMARY
// ============================================================================

/**
 * Production contract for a listing summary rendered in discovery feeds.
 *
 * Commerce-fact truthfulness (audit P0.4):
 * - `brand`, `size`, `condition` are nullable. The UI must render only
 *   known facts — never fabricate a brand from the title or default
 *   size/condition.
 * - `price` is nullable: discovery/search rows can legitimately lack a
 *   price, and `null` lets the UI omit it instead of fabricating £0.
 * - `originalPrice` is optional and only present when a genuine reference
 *   price exists.
 */
export interface DiscoveryListingSummary {
  /** Stable unique listing id. */
  id: string;
  /** Listing title. */
  title: string;
  /** Brand name — nullable so the UI never fabricates one. */
  brand: string | null;
  /** Size — nullable so the UI never defaults to "One size". */
  size: string | null;
  /** Condition — nullable so the UI never defaults to "Very good". */
  condition: ListingCondition | null;
  /** Current asking price in GBP major units — `null` when the source does
   *  not provide one. Renderers omit the price line rather than showing £0. */
  price: number | null;
  /** Optional original/reference price for discount display. */
  originalPrice?: number;
  /** Price including buyer protection fee, if applicable. */
  priceWithProtection?: number;
  /** Primary media URIs (images and/or video poster frames). */
  images: string[];
  /** Canonical media records (derivatives, blurhash/LQIP, focal point,
   *  poster). Present when the source endpoint serves the media contract —
   *  prefer over `images` for placeholders and sized renditions. */
  media?: ListingMediaRecord[];
  /**
   * Width divided by height for the primary media asset. Backends should
   * provide this so discovery grids can reserve the final frame before the
   * image downloads and avoid visible layout shifts.
   */
  mediaAspectRatio?: number | null;
  mediaWidth?: number | null;
  mediaHeight?: number | null;
  /** Like count for social proof — `null` when the source endpoint does not
   *  return engagement data (unknown, not a factual zero). */
  likes: number | null;
  /** View count (optional). */
  views?: number;
  /** Whether the listing is bumped/boosted. */
  isBumped?: boolean;
  /** Seller-declared postage cost (migration 424) — GBP minor units;
   *  absent/NULL = undeclared (posture-only caption, never a figure). */
  shippingCostMinor?: number | null;
  /**
   * Paid-placement marker — true only when the backend stamped this summary
   * as a promoted ("Sponsored") slot. The client never infers sponsorship;
   * absent/undefined means organic.
   */
  promoted?: boolean;
  /**
   * Server-generated disclosure label for a paid placement (e.g.
   * "Sponsored"). Rendered verbatim only when present — the client must not
   * synthesise this label from `promoted`, `isBumped`, or any local state.
   */
  disclosure?: string | null;
  /**
   * Promotion id for paid-placement units — present only when `promoted` is
   * true. The client posts it to /promotions/:id/click on tap-through so
   * seller stats count real taps; organic units never carry it.
   */
  promotionId?: string | null;
  /** Whether the listing is sold. */
  isSold?: boolean;
  /**
   * Listing lifecycle status. Same vocabulary as every other listing surface, including
   * 'risk_pending' (a hold the API does serve to an authorised viewer) and 'scheduled' (a listing
   * queued to go live) — both were missing here, and this field is assigned by a cast, so a claim
   * the type could not name was simply stored as one it could not mean. Meaning belongs to
   * packages/domain/listingStatus.js.
   */
  status?:
    | 'draft'
    | 'active'
    | 'paused'
    | 'reserved'
    | 'sold'
    | 'deleted'
    | 'removed'
    | 'scheduled'
    | 'risk_pending'
    | 'unknown';
  /** Seller id. */
  sellerId: string;
  /** Minimal seller summary for tile rendering. */
  seller?: DiscoverySellerSummary | null;
  /** Primary category. */
  category: string;
  /** Optional subcategory. */
  subcategory?: string | null;
  /** Creation timestamp (ISO). */
  createdAt?: string;
  /**
   * Who pays postage on this listing — `listings.shipping_payer`, projected on
   * the feed, search, browse, promoted and sync row queries alike.
   *
   * Narrowed at the boundary: the two values the column can hold, or `null`.
   * A summary carries the payer but not the priced services (those live on the
   * detail contract), so a surface may state that the seller covers postage
   * and must state nothing about a buyer-paid row — `buyer` is not "shipping
   * costs extra", it is an amount this projection never carries.
   */
  shippingPayer?: 'buyer' | 'seller' | null;
  /** Backend-computed sustainability grade (A/B/C/D). Null when no impact data available (fail-closed). */
  sustainabilityGrade?: 'A' | 'B' | 'C' | 'D' | null;
}

// ============================================================================
// MAPPER — mock-data Listing → DiscoveryListingSummary
// ============================================================================

/**
 * Source shape that any listing provider can produce. This structural
 * interface matches the mock-data `Listing` and backend listing payloads
 * without importing the mock-data module.
 */
export interface ListingLike {
  id: string;
  title: string;
  brand?: string | null;
  size?: string | null;
  condition?: ListingCondition | null;
  price: number | null;
  originalPrice?: number;
  priceWithProtection?: number;
  /** Declared colour/material (migration 418) — pass through verbatim;
   *  null/absent means the row declares nothing. */
  colour?: string | null;
  material?: string | null;
  /** Server-computed platform buyer-protection fee at the row's price —
   *  the tile's inclusive figure derives from this, never a client rate. */
  buyerProtectionFeeGbp?: number | null;
  images: string[];
  /** Canonical media records, when the source listing carries them. */
  media?: ListingMediaRecord[];
  mediaAspectRatio?: number | null;
  mediaWidth?: number | null;
  mediaHeight?: number | null;
  likes: number | null;
  views?: number;
  isBumped?: boolean;
  /** Seller-declared postage cost (migration 424) — pass through verbatim. */
  shippingCostMinor?: number | null;
  /** Server-stamped paid-placement flag (see DiscoveryListingSummary). */
  promoted?: boolean;
  /** Server-generated disclosure label — pass through verbatim, never invent. */
  disclosure?: string | null;
  /** Promotion id on promoted units — posted to /promotions/:id/click on tap. */
  promotionId?: string | null;
  isSold?: boolean;
  status?: string | null;
  sellerId: string;
  seller?: {
    id: string;
    username: string | null;
    avatar: string | null;
    verified?: boolean | null;
  } | null;
  category: string;
  subcategory?: string | null;
  description?: string;
  createdAt?: string;
  shippingMethod?: string | null;
  shippingPayer?: string | null;
  sustainabilityGrade?: 'A' | 'B' | 'C' | 'D' | null;
}

/**
 * Maps any listing-like source (mock-data `Listing`, backend payload) into
 * the production `DiscoveryListingSummary` contract.
 *
 * Commerce-fact truthfulness: `brand`, `size`, `condition` are passed
 * through as-is (including `null`/`undefined` → `null`). The mapper never
 * fabricates values.
 */
export function mapListingToDiscoverySummary(
  source: ListingLike,
): DiscoveryListingSummary {
  return {
    id: source.id,
    title: source.title,
    brand: source.brand ?? null,
    size: source.size ?? null,
    condition: source.condition ?? null,
    price: source.price ?? null,
    originalPrice: source.originalPrice,
    // The commerce block's verifiable sum wins; the list wires' server-
    // computed fee (migration-418 wave) derives the same figure when the
    // summary was built from a list row. Both are server truth — the tile
    // never re-derives a rate.
    priceWithProtection:
      source.priceWithProtection ??
      (typeof source.buyerProtectionFeeGbp === 'number' && source.price != null
        ? source.price + source.buyerProtectionFeeGbp
        : undefined),
    images: source.images,
    media: source.media,
    mediaAspectRatio: source.mediaAspectRatio ?? null,
    mediaWidth: source.mediaWidth ?? null,
    mediaHeight: source.mediaHeight ?? null,
    likes: source.likes ?? null,
    views: source.views,
    isBumped: source.isBumped,
    shippingCostMinor: source.shippingCostMinor,
    promoted: source.promoted === true ? true : undefined,
    disclosure: source.promoted === true ? (source.disclosure ?? null) : undefined,
    promotionId: source.promoted === true ? (source.promotionId ?? null) : undefined,
    isSold: source.isSold,
    status: (source.status as DiscoveryListingSummary['status']) ?? undefined,
    sellerId: source.sellerId,
    seller: source.seller
      ? {
          id: source.seller.id,
          username: source.seller.username,
          avatar: source.seller.avatar,
          verified: source.seller.verified ?? null,
        }
      : null,
    category: source.category,
    subcategory: source.subcategory ?? null,
    createdAt: source.createdAt,
    // Narrowed here rather than passed through as a loose string: the summary
    // is the contract every card reads, and a card is only allowed to act on
    // the two states the column can actually hold.
    shippingPayer: source.shippingPayer === 'seller' || source.shippingPayer === 'buyer'
      ? source.shippingPayer
      : null,
    sustainabilityGrade: source.sustainabilityGrade ?? null,
  };
}

/**
 * Maps an array of listing-like sources into production summaries.
 */
export function mapListingsToDiscoverySummaries(
  sources: ListingLike[],
): DiscoveryListingSummary[] {
  return sources.map(mapListingToDiscoverySummary);
}
