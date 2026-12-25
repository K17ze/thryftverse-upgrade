import type { ListingCondition } from '../contracts/taxonomy';
import type { ListingMediaRecord } from '../contracts/listingMedia';
import type { ListingHoldSource } from '../../../packages/domain/listingHold';

export interface ListingSeller {
  id: string;
  username: string | null;
  avatar: string | null;
  rating?: number | null;
  reviewCount?: number | null;
  location?: string | null;
  verified?: boolean | null;
}

export interface Listing {
  id: string;
  title: string;
  brand: string | null;
  size: string | null;
  condition: ListingCondition;
  price: number;
  originalPrice?: number;
  priceWithProtection?: number;
  images: string[];
  /** Canonical media records (derivatives, blurhash/LQIP, focal point,
   *  poster). Present when the source endpoint serves the media contract —
   *  prefer over `images` for placeholders and sized renditions. */
  media?: ListingMediaRecord[];
  /**
   * Width divided by height for the primary media asset. Backends should
   * provide this when known so discovery grids can reserve the final frame
   * before the image downloads and avoid visible layout shifts.
   */
  mediaAspectRatio?: number | null;
  mediaWidth?: number | null;
  mediaHeight?: number | null;
  likes: number;
  views?: number;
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
   * Promotion id on promoted units only — posted to /promotions/:id/click on
   * tap-through so seller stats count real taps. Never present organically.
   */
  promotionId?: string | null;
  isSold?: boolean;
  /**
   * The same lifecycle vocabulary as every other listing surface — the states the `listings.status`
   * constraint admits plus the two spellings payloads have used and the client's 'unknown' sentinel.
   * Meaning (which state is public, terminal, held, or queued) belongs to
   * packages/domain/listingStatus.js; this is only the shape of what a payload may claim. 'scheduled'
   * was missing here while the Sell flow could produce it, so a queued listing had no representation
   * at all on the surfaces that read this type.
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
  /**
   * Why this listing is unavailable, when it is unavailable for a reason the app can name.
   * `status` answers what a listing is and cannot answer why: an item another buyer has taken into
   * checkout, an item its seller has unpublished, an item a live auction is running on and an item
   * held by a co-own asset are all the same `status = 'paused'` row. `listings.pause_source`
   * (migration 305) is what separates them, and the server now reads it through
   * packages/domain/listingHold.js rather than leaving each surface to guess.
   *
   * Null means the row does not claim a hold — which includes a listing that is not paused at all.
   * A surface may render "Reserved" only for `checkout_reservation`, because that is the only hold
   * the database states an end for (305 restores the listing when no active reservation remains).
   * This field is why `status === 'reserved'` is no longer a thing a surface can branch on: no
   * migration admits 'reserved' to `listings.status`, so the claim was always unreadable.
   */
  holdSource?: ListingHoldSource | null;
  sellerId: string;
  seller?: ListingSeller | null;
  category: string;
  subcategory?: string | null;
  description: string;
  createdAt?: string;
  /** Live-auction end timestamp when the listing has one — server-sourced,
   *  drives truthful 'Ending soon' ordering. Null/absent otherwise. */
  auctionEndsAt?: string | null;
  shippingMethod?: string | null;
  shippingPayer?: string | null;
  /** Pinned/featured listing — shown first in the Shop grid when true. */
  featured?: boolean | null;
  /** Backend-computed sustainability grade (A/B/C/D). Null when no impact data available (fail-closed). */
  sustainabilityGrade?: 'A' | 'B' | 'C' | 'D' | null;
  /** Seller-declared sustainability tags; distinct from the computed grade. */
  sustainabilityTags?: string[];
  /** Material composition (e.g. "cotton") — drives impact calculations when present. */
  materialComposition?: string | null;
  /** Item weight in kg — drives impact calculations when present. */
  weightKg?: number | null;
  /** Seller offer opt-out (migration 378) — false closes the Make-offer
   *  path (PDP CTA, offer sheet, filter facet). Absent = platform
   *  default (accepting); never a bare-truthy check — read
   *  `=== false`. */
  acceptsOffers?: boolean | null;
  /** Seller-declared colour — the listings.attributes 'colour' value the
   *  backend projects into listings.colour (migration 418, lowercased).
   *  Null/absent = the row declares no colour; never guessed from text. */
  colour?: string | null;
  /** Seller-declared material — same projection, listings.material. */
  material?: string | null;
  /** Platform buyer-protection fee at the row's price — server-computed by
   *  lib/orderPricing.ts on the list wires. The tile's "incl. protection"
   *  figure reads this (or `priceWithProtection` when the commerce block
   *  stated the verifiable sum), never a client-side rate. */
  buyerProtectionFeeGbp?: number | null;
}
