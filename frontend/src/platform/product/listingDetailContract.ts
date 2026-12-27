import type { StorefrontPolicies } from '../../services/storefrontApi';
import type { Listing, ListingSeller, ListingShippingOptionsPayload } from '../../services/listingsApi';
import { listingHoldOf, type ListingHoldSource } from '../../../../packages/domain/listingHold';
import {
  isOfferableListing,
  isSoldListing,
  resolveListingCapabilityReason,
  type ListingCapabilityReason,
} from '../../../../packages/domain/listingCapabilities';

export interface SellerTrustSummary {
  id: string;
  username: string;
  avatar?: string | null;
  verified?: boolean;
  /** Tiered verification: 'email' (basic), 'id' (KYC document), 'seller' (full seller standards). */
  verificationTier?: VerificationTier;
  rating?: number | null;
  reviewCount?: number | null;
  /** Share of scored 4-5★ reviews, whole percent — null when the seller has
   *  no scored review (GET /sellers/:id + the GET /listings/:id trimmed
   *  projection). eBay's "N% positive" claim; fail-closed: no value, no claim. */
  positiveFeedbackPct?: number | null;
  /** Three-way review decomposition (Vinted vocabulary) over the same scored
   *  set the percentage uses — surfaces render only non-zero segments. */
  positiveReviews?: number | null;
  neutralReviews?: number | null;
  negativeReviews?: number | null;
  completedSales?: number | null;
  responseRate?: number | null;
  responseTimeLabel?: string | null;
  /** G8: Real median response time in hours, computed from chat_messages. */
  avgResponseHours?: number | null;
  dispatchTimeLabel?: string | null;
  memberSince?: string | null;
  location?: string | null;
  activeListingCount?: number | null;
  badges?: string[];
  /** Live presence (Vinted seller card) — TTL-honest server projection.
   *  `isOnline` true ⇒ "Active now"; else `lastSeenAt` (null ⇒ state
   *  nothing). Fail-closed: no heartbeat, no claim. */
  isOnline?: boolean | null;
  lastSeenAt?: string | null;
  isFollowing?: boolean;
  /** Holiday/away mode — when true, the seller's shop is paused:
   *  checkout and new offers are rejected server-side (409 SELLER_AWAY). */
  holidayMode?: boolean | null;
  /** Optional away message set by the seller for buyers. */
  awayMessage?: string | null;
  /** Seller-declared return instant (ISO-8601). Present only while the
   *  seller is effectively away and a real return date was published —
   *  render "back on {date}" only when non-null, never fabricate. */
  holidayModeUntil?: string | null;
  /**
   * Seller reach state emitted by GET /sellers/:userId
   * (`users.reach_state`, defaults to 'normal'). 'suspended' sellers must
   * surface no purchase affordance on any of their listings.
   */
  reachState?: 'normal' | 'limited' | 'suspended' | null;
}

/** True only when the seller projection carries both commerce gates. Older
 * feed payloads omit them; those remain unknown until the seller query resolves. */
export function canTransactWithSeller(seller: SellerTrustSummary | null | undefined): boolean {
  return hasKnownSellerTransactionState(seller)
    && (seller!.reachState === 'normal' || seller!.reachState === 'limited')
    && seller!.holidayMode === false;
}

export function hasKnownSellerTransactionState(seller: SellerTrustSummary | null | undefined): boolean {
  return !!seller
    && (seller.reachState === 'normal' || seller.reachState === 'limited' || seller.reachState === 'suspended')
    && typeof seller.holidayMode === 'boolean';
}

export type VerificationTier = 'email' | 'id' | 'seller';

export interface VerificationTierInfo {
  tier: VerificationTier;
  label: string;
  icon: string;
  color: string;
  description: string;
}

export const VERIFICATION_TIERS: Record<VerificationTier, VerificationTierInfo> = {
  email: {
    tier: 'email',
    label: 'Verified',
    icon: 'checkmark-circle',
    color: 'success',
    description: 'Email address confirmed',
  },
  id: {
    tier: 'id',
    label: 'ID Verified',
    icon: 'card-outline',
    color: 'brand',
    description: 'Identity document verified',
  },
  seller: {
    tier: 'seller',
    label: 'Trusted Seller',
    icon: 'checkmark-circle',
    color: 'success',
    description: 'Meets seller standards programme',
  },
};

// ── Seller Standards Badge Programme ──
// Badges are fail-closed: they are ONLY rendered when the backend provides
// an explicit, persisted programme decision via the `badges` field on
// SellerTrustSummary. The previous client-side derivation (regex over
// human-readable time labels, threshold checks on mutable summary values)
// was a P0 trust defect — a badge is a backend decision, not a client
// calculation. Text parsing is not evidence and cannot encode exclusions,
// expiry, or appeals.
//
// Until a persisted seller_standards_evaluations table feeds the API,
// `trust.badges` will be undefined/null and NO badges render. This is the
// correct fail-closed behaviour per AGENTS.md §11.

export type SellerBadgeType = 'topSeller' | 'fastShipper' | 'responsive' | 'superSeller';

export interface SellerBadgeInfo {
  type: SellerBadgeType;
  label: string;
  icon: string;
  description: string;
}

export const SELLER_BADGES: Record<SellerBadgeType, SellerBadgeInfo> = {
  topSeller: {
    type: 'topSeller',
    label: 'Top Seller',
    icon: 'ribbon',
    // Matches the backend TOP_PERFORMER programme criteria
    // (sellerPerformance.ts: topPerformerLifetimeOrders 100,
    // topPerformerMaxShipTimeHours 24, topPerformerMaxCancellationRate 0.01).
    // The old copy ("50+ completed sales with a 4.5+ rating") claimed a
    // rating criterion the programme does not measure.
    description: '100+ lifetime dispatches with top-tier dispatch speed',
  },
  fastShipper: {
    type: 'fastShipper',
    label: 'Fast Shipper',
    icon: 'flash-outline',
    // Matches PROGRAM_CRITERIA.maxShipTimeHours = 48. The old copy
    // ("Dispatches within 1 day") over-claimed against the real criterion.
    description: 'Average dispatch within 2 days',
  },
  responsive: {
    type: 'responsive',
    label: 'Responsive',
    icon: 'chatbubble-ellipses',
    description: 'Replies within 2 hours, 90%+ response rate',
  },
  superSeller: {
    type: 'superSeller',
    label: 'Super Seller',
    icon: 'star',
    description: '200+ completed sales with a 4.8+ rating',
  },
};

/**
 * Returns seller standards badges from the backend-provided `badges` field.
 *
 * FAIL-CLOSED: if `trust.badges` is null/undefined/empty, returns [].
 * No client-side derivation, no regex, no threshold checks. A badge is a
 * persisted backend programme decision, not a client calculation.
 */
export function deriveSellerBadges(trust: SellerTrustSummary | null): SellerBadgeType[] {
  if (!trust?.badges) return [];
  return trust.badges.filter((b): b is SellerBadgeType =>
    Object.keys(SELLER_BADGES).includes(b),
  ) as SellerBadgeType[];
}

export interface ListingCommerceContext {
  /** Published shop text; never interpreted as eligibility or a delivery guarantee. */
  sellerPolicies?: StorefrontPolicies | null;
  itemPrice: number | null;
  buyerProtectionFee?: number;
  shippingPrice?: number;
  estimatedTotal?: number;
  currency: string;
  shippingMethod?: string | null;
  shippingPayer?: 'buyer' | 'seller' | null;
  /** Seller-declared postage cost (migration 424) — GBP minor units.
   *  Null/absent = undeclared: the PDP states posture/quote only. The
   *  figure is seller-stated; the checkout quote stays authoritative. */
  shippingCostMinor?: number | null;
  /**
   * Structured shipping model (listings.shipping_options JSONB) emitted
   * by the PDP endpoint — the authoritative shipping facts when present.
   * The legacy shippingMethod/shippingPayer columns remain the fallback
   * for payloads predating migration 395.
   */
  shippingOptions?: ListingShippingOptionsPayload | null;
  /**
   * DEAD — the PDP commerce endpoint never emits an estimated-delivery
   * window (no dispatch/courier signal is persisted). Declared only so
   * non-PDP consumers keep compiling; always undefined in practice and
   * must not be populated client-side.
   */
  estimatedDeliveryStart?: string | null;
  estimatedDeliveryEnd?: string | null;
  returnPolicy?: {
    /** Tri-state: true = accepted, false = not accepted, null = confirmed
     *  at checkout. resolvePdpReturnPolicy resolves a real policy so
     *  `accepted` is normally boolean; null stays honest for older
     *  payloads and must never render as "not accepted". */
    accepted: boolean | null;
    windowDays?: number | null;
    conditions?: string | null;
    /** Server-authored summary shown when `accepted` is null. */
    summary?: string | null;
    /** Seller-policy mechanics from resolvePdpReturnPolicy — refund form
     *  and return-postage payer. Both may be null on the statutory
     *  fallback; render only when present. */
    refundType?: 'money_back' | 'money_back_or_replacement' | null;
    returnShippingPayer?: 'buyer' | 'seller' | null;
    /** 'seller' = per-listing policy; 'platform_statutory' = platform
     *  14-day default. Provenance only — never rendered as a claim. */
    source?: 'seller' | 'platform_statutory' | null;
  } | null;
  protectionPolicy?: {
    available: boolean;
    label: string;
    summary: string;
  } | null;
  authenticity?: {
    /**
     * Mirrors the backend authentication pipeline binding
     * (auth:listing:{id}:latest): 'verified' only when a badge is persisted,
     * 'in_progress' while a request is live in the pipeline, 'eligible' when
     * verification is available but not requested, 'not_offered' otherwise —
     * including terminal non-verified outcomes, which carry no public claim.
     */
    status: 'not_offered' | 'eligible' | 'in_progress' | 'verified';
    label?: string;
  } | null;
}

export interface ListingEngagementSummary {
  listingId?: string;
  likes?: number;
  views?: number;
  saves?: number;
  offers?: number;
  wishlistCount?: number | null;
  collectionSaveCount?: number | null;
  activeOfferCount?: number | null;
  /** Per spec 04_DIRECT §5: backend-backed question count. The
   * frontend must not fabricate this value. */
  questionCount?: number;
  answeredQuestionCount?: number;
  /** Owner-only cockpit facts — the detail endpoint emits these solely for
   * the seller's own read (null on every other read). Canonical vocabulary:
   * views = interaction rows; unitsSold = settled orders. A null means
   * 'not carried', never 'zero'. */
  viewCount?: number | null;
  unitsSold?: number | null;
  generatedAt?: string;
}

export interface ListingCapabilities {
  canBuy: boolean;
  canOffer: boolean;
  canEdit: boolean;
  canManage: boolean;
  canMessage: boolean;
  /** For brokered assets (cars, yachts) — replaces direct buy with an enquiry flow. */
  canEnquire?: boolean;
  /** For brokered assets — request an in-person or sea-trial viewing. */
  canRequestViewing?: boolean;
  /** Detected commerce tier for category-adaptive CTA logic. */
  commerceTier?: CommerceTier;
  isOwner: boolean;
  isSold: boolean;
  isAvailable: boolean;
  /**
   * Which of migration 305's provenances is holding a paused listing, whenever the row carries one —
   * including `seller`, which is the pause that is not a hold. A surface needs the provenance to say
   * the true thing about an unavailability: "reserved for another buyer's checkout" is true for one of
   * them and false for the rest, and a surface that cannot see the difference attributes the pause to
   * the wrong person.
   */
  holdSource?: ListingHoldSource | null;
  /**
   * Why this listing cannot be bought — `packages/domain/listingCapabilities.js`, the same answer the
   * browser client and the API's own detail gate give. This surface adds no reason of its own and
   * renames none: a reason added to `listings.status` arrives here through the shared resolver, and a
   * surface that could name one state differently is a surface that will describe it differently.
   */
  unavailableReason: ListingCapabilityReason | null;
}

export interface ListingDetail {
  listing: Listing;
  seller: SellerTrustSummary | null;
  commerce: ListingCommerceContext;
  engagement: ListingEngagementSummary;
  capabilities: ListingCapabilities;
}

export function buildSellerTrustSummary(
  seller: ListingSeller | null | undefined,
  extras?: Partial<SellerTrustSummary>
): SellerTrustSummary | null {
  if (!seller || !seller.username) return null;
  return {
    id: seller.id,
    username: seller.username,
    avatar: seller.avatar ?? null,
    rating: seller.rating ?? null,
    reviewCount: seller.reviewCount ?? null,
    location: seller.location ?? null,
    // Trimmed trust aggregates embedded by GET /listings/:id — real
    // backend counts, never client-derived. The richer /sellers/:id
    // response still wins via extras when it resolves.
    positiveFeedbackPct: seller.positiveFeedbackPct ?? null,
    positiveReviews: seller.positiveReviews ?? null,
    neutralReviews: seller.neutralReviews ?? null,
    negativeReviews: seller.negativeReviews ?? null,
    completedSales: seller.completedSales ?? null,
    responseRate: seller.responseRate ?? null,
    memberSince: seller.memberSince ?? null,
    reachState: seller.reachState ?? null,
    holidayMode: seller.holidayMode ?? null,
    holidayModeUntil: seller.holidayModeUntil ?? null,
    awayMessage: seller.awayMessage ?? null,
    ...extras,
  };
}

export function buildCommerceContext(
  listing: Listing,
  extras?: Partial<ListingCommerceContext>
): ListingCommerceContext {
  const itemPrice = listing.price;

  return {
    itemPrice,
    buyerProtectionFee: extras?.buyerProtectionFee,
    estimatedTotal: extras?.estimatedTotal,
    currency: 'GBP',
    shippingPrice: extras?.shippingPrice,
    shippingMethod: extras?.shippingMethod !== undefined ? extras.shippingMethod : listing.shippingMethod ?? null,
    shippingPayer: extras?.shippingPayer !== undefined
      ? extras.shippingPayer
      : listing.shippingPayer === 'seller' || listing.shippingPayer === 'buyer' ? listing.shippingPayer : null,
    // Declared postage (migration 424) — the detail row carries it; extras
    // may override for non-PDP consumers. Absent everywhere = undeclared.
    shippingCostMinor: extras?.shippingCostMinor ?? listing.shippingCostMinor ?? null,
    shippingOptions: extras?.shippingOptions ?? null,
    estimatedDeliveryStart: extras?.estimatedDeliveryStart ?? null,
    estimatedDeliveryEnd: extras?.estimatedDeliveryEnd ?? null,
    sellerPolicies: extras?.sellerPolicies ?? null,
    returnPolicy: extras?.returnPolicy ?? null,
    protectionPolicy: extras?.protectionPolicy ?? null,
    authenticity: extras?.authenticity ?? null,
  };
}

export function buildEngagementSummary(
  listing: Listing
): ListingEngagementSummary {
  const engagement: ListingEngagementSummary = listing.engagement
    ? { ...listing.engagement }
    : {};
  if (listing.likes && listing.likes > 0 && engagement.likes === undefined) engagement.likes = listing.likes;
  if (listing.views && listing.views > 0) engagement.views = listing.views;
  return engagement;
}

// ── Commerce tier detection ────────────────────────────────────────────────
//
// Phase 6 Wave 5: High-value commerce ladder. The tier drives category-adaptive
// CTA logic so that brokered assets (cars, yachts) surface "Enquire" and
// "Request viewing" instead of a direct "Buy now".

export type CommerceTier = 'standard' | 'authenticated_luxury' | 'specialist' | 'brokered';

/**
 * Detect the commerce tier for a listing based on its category and price.
 *
 * - brokered: cars, yachts, boats — transaction is handled off-platform via enquiry
 * - specialist: art, collectibles — buy enabled but with inspection note
 * - authenticated_luxury: bags, watches, jewellery at high value — buy + offer with authentication note
 * - standard: everything else — current buy + offer behaviour
 *
 * Note: priceGbp is in GBP major units (e.g. 20000 = £20,000), matching
 * `listing.price` which is stored in major units, not minor/pence.
 */
export function detectCommerceTier(
  category: string,
  priceGbp: number,
  _currency?: string,
): CommerceTier {
  const normalized = category.toLowerCase();

  // Tier 4 — brokered: cars, yachts, boats
  if (normalized.includes('car') || normalized.includes('yacht') || normalized.includes('boat')) {
    return 'brokered';
  }

  // Tier 3 — specialist: art, collectibles (regardless of price)
  if (normalized.includes('art') || normalized.includes('collect')) {
    return 'specialist';
  }

  // Tier 2 — authenticated luxury: bags, watches, jewellery at high value
  // listing.price is in GBP major units (e.g. 20000 = £20,000)
  const highValueThresholdGbp = 10_000;
  if (
    priceGbp >= highValueThresholdGbp &&
    (normalized.includes('bag') || normalized.includes('watch') || normalized.includes('jewel'))
  ) {
    return 'authenticated_luxury';
  }

  // Tier 1 — standard
  return 'standard';
}

export function buildCapabilities(
  listing: Listing,
  currentUserId?: string
): ListingCapabilities {
  const isOwner = !!currentUserId && listing.sellerId === currentUserId;
  // The status claim and the reason a listing cannot be bought both come from the shared vocabulary,
  // so this surface cannot disagree with the inventory row, the Manage surface, the browser client or
  // the API's own detail gate about what a state means — or about who caused it.
  const isSold = isSoldListing(listing);
  const unavailableReason = resolveListingCapabilityReason(listing);
  // The provenance stays a separate field. `on_hold` says someone other than the seller is holding
  // this listing; only the provenance says which of them, and only that says whether the sentence is
  // "reserved for another buyer's checkout" or simply "not on sale right now".
  const hold = listingHoldOf(listing);

  const isAvailable = unavailableReason === null;

  // ── Category-adaptive CTA logic (Phase 6 Wave 5) ──
  const category = listing.category ?? '';
  const priceGbp = listing.price ?? 0;
  const commerceTier = detectCommerceTier(category, priceGbp);

  let canBuy = !isOwner && isAvailable;
  // Seller opt-out (listings.accepts_offers, migration 378) read through the same gate the offer
  // route enforces with 409 OFFERS_DISABLED: an explicit false closes the path whatever the tier,
  // and a flag the wire never projected is not a decision the seller made.
  let canOffer = !isOwner && isOfferableListing(listing);
  let canEnquire = false;
  let canRequestViewing = false;

  switch (commerceTier) {
    case 'brokered':
      // Cars, yachts — no direct buy/offer; enquire and request viewing instead
      canBuy = false;
      canOffer = false;
      canEnquire = !isOwner && listing.sellerId !== null;
      canRequestViewing = !isOwner && listing.sellerId !== null;
      break;
    case 'specialist':
      // Art, collectibles — buy enabled with inspection note
      canEnquire = !isOwner && listing.sellerId !== null;
      break;
    case 'authenticated_luxury':
      // High-value bags, watches, jewellery — buy + offer with authentication note
      break;
    case 'standard':
    default:
      // Current behaviour: buy + offer
      break;
  }

  return {
    canBuy,
    canOffer,
    canEdit: isOwner,
    canManage: isOwner,
    canMessage: !isOwner && listing.sellerId !== null,
    canEnquire,
    canRequestViewing,
    commerceTier,
    isOwner,
    isSold,
    isAvailable,
    unavailableReason,
    holdSource: hold?.source ?? null,
  };
}

export function buildListingDetail(
  listing: Listing,
  currentUserId?: string,
  commerceExtras?: Partial<ListingCommerceContext>,
  sellerExtras?: Partial<SellerTrustSummary>
): ListingDetail {
  return {
    listing,
    seller: buildSellerTrustSummary(listing.seller, sellerExtras),
    commerce: buildCommerceContext(listing, commerceExtras),
    engagement: buildEngagementSummary(listing),
    capabilities: buildCapabilities(listing, currentUserId),
  };
}
