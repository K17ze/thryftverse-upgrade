/**
 * Home Discovery View Model — Phase 5 visual regression recovery
 *
 * Transforms a domain `Listing` into a presentation-ready view model
 * that carries enough identity (title/brand) for the Home feed to read
 * as visual commerce instead of "Pinterest with prices".
 *
 * The view model is the single source of truth for `HomeDiscoveryCard`.
 * It pre-resolves:
 *   - media URI + kind + aspect ratio (so the card never re-derives geometry)
 *   - a synthesised identity string (brand + product description)
 *   - price (current + optional original for price-drop display)
 *   - at most ONE context fact (price drop, size match, followed seller, etc.)
 *   - badges (boosted, authenticated)
 *
 * Identity synthesis follows doc 46 precedence:
 *   1. brand + productType/title  → "Acne Studios wool scarf"
 *   2. Clean listing title (if descriptive)
 *   3. Category-specific fallback  → "Vintage leather shoulder bag"
 *
 * NEVER produces "Unknown" or "Untitled listing" for an active card.
 */

import type { Listing } from '../domain';
import type { ListingMediaDerivative } from '../contracts/listingMedia';
import { findListingMediaRecord, isVideoUri, getCategoryFocalPoint } from '../utils/media';
import { DEFAULT_LISTING_MEDIA_ASPECT_RATIO, resolvePrimaryListingMediaAspectRatio } from '../utils/listingMediaGeometry';
import { namespaceT } from '../i18n/i18n';
import { describeListingCardPostage } from '../platform/product/listingPurchaseTerms';
import { discoveryGallery, type DiscoveryPhoto } from './discoveryGallery';
import { measuredMediaRatioKey } from '../utils/measuredMediaRatio';

// ============================================================================
// VIEW MODEL INTERFACE
// ============================================================================

export interface HomeDiscoveryItemVM {
  id: string;
  media: {
    uri: string;
    kind: 'image' | 'video';
    posterUri?: string;
    width?: number;
    height?: number;
    /** Absent when the chosen cover already has geometry or is a video. */
    measurementKey?: string;
    focalPoint?: { x: number; y: number };
    /**
     * Decodable BlurHash placeholder from the media pipeline — rendered by
     * CachedImage while the cover loads so the tile never flashes a bare
     * surfaceAlt rectangle (Pinterest dominant_color parity).
     */
    blurhash?: string;
    /** 20px blurred-JPEG data URI — placeholder fallback when no blurhash exists. */
    lqip?: string;
    /**
     * Pre-rendered rendition ladder (`media[].derivatives`) — image tiles
     * only. Never populated for video tiles: a sized image rendition must
     * not replace the playable source.
     */
    derivatives?: ListingMediaDerivative[];
  };
  /** Real, ordered stills for in-feed inspection; no duplicate/video entries. */
  gallery?: DiscoveryPhoto[];
  identity: {
    primary: string; // e.g. "Acne Studios wool scarf"
    secondary?: string; // e.g. size or condition if useful
  };
  price: {
    currentMinor: number;
    originalMinor?: number;
    /** Fee-inclusive total in minor units — the server-stated figure
     *  (commerce block sum or the list wire's buyerProtectionFeeGbp
     *  derivation). Present only when the row states one; the tile's
     *  "incl. protection" caption reads it, never a client-side rate. */
    protectionIncludedMinor?: number;
    currency: string;
  };
  context?:
    | { kind: 'price_drop'; text: string }
    | { kind: 'size_match'; text: string }
    | { kind: 'followed_seller'; text: string; avatarUrl?: string }
    | { kind: 'free_delivery'; text: string }
    | { kind: 'ending_soon'; text: string }
    | { kind: 'reason'; text: string };
  badges: Array<'boosted' | 'authenticated'>;
  saved: boolean;
  routeId: string;
  sellerId: string;
  likes: number;
  /**
   * Reserved media height as a multiple of the tile width (height ÷ width), for
   * this card's explicit-height layout. NOTE the inversion relative to the
   * `AspectRatio` tokens and `DiscoveryFeedUnit.aspectRatio`, which are width ÷
   * height: this field is deliberately named for what it holds so a caller never
   * applies one convention to the other. A real decoded ratio (via
   * `media.measurementKey`) replaces this reservation at render time.
   */
  mediaHeightRatio: number;
  category: string;
  /** When true, this tile spans both columns as a wider editorial card. */
  featured?: boolean;
  /** Whether the primary media is a video (controls price placement). */
  isVideo: boolean;
  /** Seller display info for Following-mode context. */
  sellerUsername?: string | null;
  sellerAvatar?: string | null;
  /**
   * Paid-placement marker — true only when the backend stamped this unit as
   * a promoted ("Sponsored") slot. The card never infers sponsorship.
   */
  promoted?: boolean;
  /**
   * Server-generated disclosure label (e.g. "Sponsored") — rendered verbatim
   * only when present; never synthesised from `promoted` or `isBumped`.
   */
  disclosure?: string | null;
  /**
   * Promotion id on promoted units — posted to /promotions/:id/click on
   * tap-through so seller stats count real taps. Organic tiles never carry it.
   */
  promotionId?: string | null;
}

// ============================================================================
// IDENTITY SYNTHESIS
// ============================================================================

/**
 * Category-based fallback descriptions for brandless / generic listings.
 * Maps subcategory keywords to a human-readable product noun.
 */
const CATEGORY_NOUN_MAP: Record<string, string> = {
  shoes: 'Sneakers',
  bags: 'Bag',
  clothing: 'Item',
  jewellery: 'Jewellery',
  jewelry: 'Jewellery',
  watches: 'Watch',
  accessories: 'Accessory',
  outerwear: 'Jacket',
  knitwear: 'Knitwear',
  denim: 'Jeans',
  dresses: 'Dress',
  tops: 'Top',
  bottoms: 'Trousers',
  fragrance: 'Fragrance',
  beauty: 'Beauty product',
  home: 'Home item',
  art: 'Artwork',
};

/**
 * Extracts a product noun from a subcategory or category string.
 */
function categoryNoun(subcategory?: string | null, category?: string | null): string {
  const sub = subcategory?.toLowerCase().trim();
  if (sub && CATEGORY_NOUN_MAP[sub]) {
    return CATEGORY_NOUN_MAP[sub];
  }
  // Try partial match on subcategory
  if (sub) {
    for (const key of Object.keys(CATEGORY_NOUN_MAP)) {
      if (sub.includes(key)) {
        return CATEGORY_NOUN_MAP[key];
      }
    }
  }
  const cat = category?.toLowerCase().trim();
  if (cat) {
    for (const key of Object.keys(CATEGORY_NOUN_MAP)) {
      if (cat.includes(key)) {
        return CATEGORY_NOUN_MAP[key];
      }
    }
  }
  return 'Item';
}

/**
 * Checks whether a title is descriptive enough to stand alone as identity.
 * Generic titles like "Item", "Listing", "New", or very short strings
 * are not descriptive enough.
 */
function isTitleDescriptive(title: string): boolean {
  const trimmed = title.trim();
  if (trimmed.length < 3) return false;
  const lower = trimmed.toLowerCase();
  const generic = ['item', 'listing', 'new', 'untitled', 'unknown', 'product', 'n/a', 'test'];
  return !generic.includes(lower);
}

/**
 * Finds the brand as complete words, including after an authored qualifier
 * such as "Vintage". Substrings such as Gap in "Gaping" are not matches.
 */
function titleContainsBrand(title: string, brand: string): boolean {
  const normalizedTitle = title.toLowerCase().replace(/\s+/g, ' ');
  const normalizedBrand = brand.toLowerCase().replace(/\s+/g, ' ');
  let index = normalizedTitle.indexOf(normalizedBrand);
  while (index !== -1) {
    const before = normalizedTitle.slice(0, index).at(-1) ?? '';
    const after = normalizedTitle.slice(index + normalizedBrand.length, index + normalizedBrand.length + 1);
    if (!/[\p{L}\p{N}]/u.test(before) && !/[\p{L}\p{N}]/u.test(after)) return true;
    index = normalizedTitle.indexOf(normalizedBrand, index + 1);
  }
  return false;
}

/**
 * Synthesises a human-readable identity for a listing card.
 *
 * Precedence (doc 46):
 *   1. brand + product description  → "Acne Studios wool scarf"
 *   2. Clean listing title          → "Vintage leather shoulder bag"
 *   3. Category-based fallback      → "Leather bag"
 *
 * NEVER returns "Unknown" or "Untitled listing".
 */
export function synthesizeListingIdentity(listing: Listing): { primary: string; secondary?: string } {
  const brand = listing.brand?.trim() ?? '';
  const title = listing.title?.trim() ?? '';
  const subcategory = listing.subcategory ?? null;
  const category = listing.category ?? null;

  // Strategy 1: brand + title (deduplicated)
  if (brand && isTitleDescriptive(title)) {
    if (title.toLowerCase() === brand.toLowerCase()) {
      return { primary: `${brand} ${categoryNoun(subcategory, category)}` };
    }
    return { primary: titleContainsBrand(title, brand) ? title : `${brand} ${title}` };
  }

  // Strategy 2: brand exists but title is generic — brand + category noun
  if (brand) {
    return { primary: `${brand} ${categoryNoun(subcategory, category)}` };
  }

  // Strategy 3: no brand but title is descriptive
  if (isTitleDescriptive(title)) {
    return { primary: title };
  }

  // Strategy 4: no brand, generic title — category-based fallback
  const noun = categoryNoun(subcategory, category);
  return { primary: noun };
}

// ============================================================================
// CONTEXT DERIVATION
// ============================================================================

interface ToVMOptions {
  isSaved: boolean;
  currency: string;
  userSize?: string;
  followedSellerIds?: Set<string>;
  /** Declared-postage amount formatter (migration 424) — the host's
   *  fiat formatter, so the card's "£X postage" states the same figure in
   *  the same voice as the browse walls. Absent = posture-only caption. */
  formatPostageAmount?: (gbp: number) => string;
}

/**
 * Derives at most ONE context fact for a discovery card.
 * Priority: price_drop > size_match > followed_seller > free_delivery
 */
function deriveContext(
  listing: Listing,
  opts: ToVMOptions,
): HomeDiscoveryItemVM['context'] {
  // The fact badge is rendered copy — resolve it through the home catalogue.
  const t = namespaceT('home');
  // Price drop: only when both current and original exist and original > current
  if (
    typeof listing.originalPrice === 'number' &&
    listing.originalPrice > listing.price &&
    listing.price > 0
  ) {
    return { kind: 'price_drop', text: t('context.priceDrop') };
  }

  // Size match: user's size matches listing size
  if (opts.userSize && listing.size && opts.userSize.toLowerCase() === listing.size.toLowerCase()) {
    return { kind: 'size_match', text: t('context.sizeMatch', { size: listing.size }) };
  }

  // Followed seller
  if (opts.followedSellerIds && opts.followedSellerIds.has(listing.sellerId)) {
    const username = listing.seller?.username;
    return {
      kind: 'followed_seller',
      text: username ? `@${username}` : t('context.following'),
      avatarUrl: listing.seller?.avatar ?? undefined,
    };
  }

  // Postage: the seller's own stated fact — a declared figure (migration
  // 424, "£X postage" / 0 = "Free delivery") when declared, else the payer
  // promise from `shipping_payer`. It sits below every personalisation
  // reason on purpose — on a personalised wall "because you follow this
  // seller" outranks a fact that is true of the item for everyone. It is
  // stated, not inferred: an undeclared buyer-paid row renders nothing.
  // (components/ProductCard.tsx states the same fact on the browse walls,
  // through this same owner.)
  const postage = describeListingCardPostage(
    listing.shippingPayer,
    listing.shippingCostMinor,
    opts.formatPostageAmount,
  );
  if (postage) return { kind: 'free_delivery', text: postage };

  return undefined;
}

// ============================================================================
// MAPPER
// ============================================================================

/**
 * Converts a domain Listing into a HomeDiscoveryItemVM for the Home feed card.
 */
export function toHomeDiscoveryItemVM(
  listing: Listing,
  opts: ToVMOptions,
): HomeDiscoveryItemVM {
  const primaryMediaUri = listing.images?.find((uri) => typeof uri === 'string' && uri.trim().length > 0) ?? '';
  const coverRecord = findListingMediaRecord(listing.media, primaryMediaUri);
  const isVideo = coverRecord ? coverRecord.kind === 'video' : isVideoUri(primaryMediaUri);
  const posterUri = isVideo
    ? coverRecord?.poster ?? listing.images?.find((uri) => {
      const record = findListingMediaRecord(listing.media, uri);
      return record ? record.kind === 'image' : !isVideoUri(uri);
    })
    : undefined;

  // Canonical media record for the rendered cover — supplies the pipeline
  // blurhash/LQIP placeholder, the authored focal point and the derivative
  // ladder. Use only the record for this URI, including a video record when
  // the cover is video; unrelated image metadata can show the wrong asset.
  const primaryMedia = coverRecord;

  const identity = synthesizeListingIdentity(listing);
  const context = deriveContext(listing, opts);

  const badges: Array<'boosted' | 'authenticated'> = [];
  if (listing.isBumped) {
    badges.push('boosted');
  }

  const serverRatio = resolvePrimaryListingMediaAspectRatio(listing, primaryMediaUri);
  /* Height ÷ width for this card's explicit-height layout. The inverse of the
     width ÷ height `AspectRatio` tokens — hence the separate field name above. */
  const mediaHeightRatio = primaryMediaUri ? 1 / (serverRatio ?? DEFAULT_LISTING_MEDIA_ASPECT_RATIO) : 0.78;

  return {
    id: `item_${listing.id}`,
    media: {
      uri: primaryMediaUri,
      kind: isVideo ? 'video' : 'image',
      posterUri,
      width: primaryMedia?.width ?? (serverRatio != null ? listing.mediaWidth ?? undefined : undefined),
      height: primaryMedia?.height ?? (serverRatio != null ? listing.mediaHeight ?? undefined : undefined),
      measurementKey: serverRatio == null && !isVideo
        ? measuredMediaRatioKey('listing', listing.id, primaryMedia?.id, primaryMediaUri) ?? undefined
        : undefined,
      // Authored focal point from the media contract wins over the
      // category heuristic; the heuristic is the honest fallback when the
      // record carries none.
      focalPoint: primaryMedia?.focalPoint ?? getCategoryFocalPoint(listing.subcategory || listing.category),
      blurhash: primaryMedia?.blurhash ?? undefined,
      lqip: primaryMedia?.lqip ?? undefined,
      // The rendition ladder serves image tiles only — a video tile must
      // never swap its playable source for a sized image rendition.
      derivatives: isVideo ? undefined : primaryMedia?.derivatives,
    },
    gallery: isVideo ? undefined : discoveryGallery(listing),
    identity,
    price: {
      currentMinor: Math.round(listing.price * 100),
      originalMinor:
        typeof listing.originalPrice === 'number'
          ? Math.round(listing.originalPrice * 100)
          : undefined,
      protectionIncludedMinor:
        typeof listing.priceWithProtection === 'number' &&
        listing.priceWithProtection > listing.price
          ? Math.round(listing.priceWithProtection * 100)
          : undefined,
      currency: opts.currency,
    },
    context,
    badges,
    saved: opts.isSaved,
    routeId: listing.id,
    sellerId: listing.sellerId,
    likes: listing.likes,
    mediaHeightRatio,
    category: listing.subcategory || listing.category,
    isVideo,
    sellerUsername: listing.seller?.username ?? null,
    sellerAvatar: listing.seller?.avatar ?? null,
    // Paid placement — fail-closed: only units the server stamped promoted
    // carry the flag, the verbatim disclosure and the click-tracking id.
    promoted: listing.promoted === true ? true : undefined,
    disclosure: listing.promoted === true ? (listing.disclosure ?? null) : undefined,
    promotionId: listing.promoted === true ? (listing.promotionId ?? null) : undefined,
  };
}

/**
 * Converts an array of domain Listings into HomeDiscoveryItemVMs.
 */
export function toHomeDiscoveryItemVMs(
  listings: Listing[],
  opts: { isSaved: (id: string) => boolean; currency: string; userSize?: string; followedSellerIds?: Set<string> },
): HomeDiscoveryItemVM[] {
  return listings.map((listing) =>
    toHomeDiscoveryItemVM(listing, {
      isSaved: opts.isSaved(listing.id),
      currency: opts.currency,
      userSize: opts.userSize,
      followedSellerIds: opts.followedSellerIds,
    }),
  );
}
