import type { Listing, User } from '@/lib/contracts/domain';
import {
  canonicalCategoryId,
  canonicalCondition,
  canonicalSubcategoryId,
  isKnownCategoryId,
  isSizeRequiredCategory,
} from '../taxonomy';
import {
  type SellDraft,
  type ListingWithSellExtras,
  listingSustainabilityTags,
  isShippingMethod,
  isShippingPayer,
  DESCRIPTION_MIN,
} from './sellDraftTypes';
import { parsePriceInput, parseShippingCostMinor, protectionFeeGbp } from './sellPricing';

/**
 * Compose the persisted listing description — verbatim port of the mobile
 * `composeDescriptionWithTags` (utils/sellScreenLogic.ts). The listings
 * contract has no `tags` column: the durable, searchable representation of
 * collected tags (and seller-asserted sustainability labels, folded the
 * same way in the native AI-listing flow) is hashtags in the description
 * body. Without this every collected tag was silently dropped at publish.
 */
export function composeDescriptionWithTags(description: string, tags: string[]): string {
  const cleaned = tags
    .map((tag) =>
      tag
        .trim()
        .toLowerCase()
        .replace(/^#+/, '')
        .replace(/\s+/g, '_')
        // Hashtag charset — punctuation like hyphens would split the token.
        .replace(/[^a-z0-9_]+/g, ''))
    .filter(Boolean);
  if (cleaned.length === 0) return description;
  const hashtags = cleaned.map((tag) => `#${tag}`).join(' ');
  return description ? `${description}\n\n${hashtags}` : hashtags;
}

/**
 * Parse the seller-declared minimum-offer field — verbatim port of the
 * mobile `parseMinOfferPct`. The contract is an integer 0–100, or null
 * when the seller leaves the field empty (no floor). Rejects non-integers
 * and out-of-range values so a malformed floor never reaches the write
 * path.
 */
export function parseMinOfferPct(
  raw: string,
): { ok: true; value: number | null } | { ok: false } {
  const trimmed = raw.trim();
  if (trimmed === '') return { ok: true, value: null };
  const n = Number(trimmed);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0 || n > 100) {
    return { ok: false };
  }
  // 0 is preserved verbatim — the contract treats 0 and null alike
  // ("no floor"), so the value the seller typed is what gets sent.
  return { ok: true, value: n };
}

/**
 * Prefill the draft from an existing listing — the ?edit=<id> path.
 * Taxonomy values are canonicalised on the way in: the draft only ever
 * carries ids the pickers can emit, so re-publishing an edited listing
 * can't leak a dead fixture slug or a display-name subcategory. Values
 * with no honest canonical equivalent come back empty — the picker shows
 * unselected and the completeness gate asks for a re-pick.
 */
export function draftFromListing(listing: Listing): SellDraft {
  const category = canonicalCategoryId(listing.category);
  // Media rows carry the authoritative order + kind — images[] alone
  // collapses video slots to their poster still, which would re-attach a
  // video slot as a plain image on save. Prefer media uris when present.
  const stagedUris = listing.media?.length
    ? listing.media.map((m) => m.uri)
    : listing.images;
  return {
    // Editing an existing listing can't change its sale format — the
    // auction/Co-Own surfaces manage their own state, so edits always
    // compose as sell_now.
    listingMode: 'sell_now',
    photos: stagedUris.filter(Boolean),
    title: listing.title ?? '',
    brand: listing.brand ?? '',
    category,
    subcategory: canonicalSubcategoryId(category, listing.subcategory),
    condition: canonicalCondition(listing.condition),
    size: listing.size ?? '',
    description: listing.description ?? '',
    // Listings published through this flow carry tags forward.
    tags: (listing as Listing & { tags?: string[] }).tags ?? [],
    price: listing.price ? String(listing.price) : '',
    originalPrice: listing.originalPrice ? String(listing.originalPrice) : '',
    // Same extension-field pattern as `tags` — seller-asserted claims that
    // ride on the record outside the shared contract.
    sustainabilityTags: listingSustainabilityTags(listing),
    shippingMethod: isShippingMethod(listing.shippingMethod) ? listing.shippingMethod : '',
    shippingPayer: isShippingPayer(listing.shippingPayer) ? listing.shippingPayer : '',
    // Declared postage (migration 424) — minor units back to the pounds the
    // input shows; an undeclared row hydrates empty, never "0".
    shippingCostText:
      typeof listing.shippingCostMinor === 'number' && listing.shippingCostMinor >= 0
        ? String(listing.shippingCostMinor / 100)
        : '',
    // Pre-378 rows carry no flag — absent reads as the platform default
    // (accepting), never a synthesized "off".
    acceptsOffers: listing.openToOffers !== false,
    minOfferPct: listing.minOfferPct != null ? String(listing.minOfferPct) : '',
    // Declared colour/material — the attributes map's vocabulary keys, the
    // same facts mobile's specifics section owns. String values only; a
    // legacy non-scalar value reads as undeclared rather than coerced.
    colour:
      typeof listing.attributes?.colour === 'string' ? listing.attributes.colour : '',
    material:
      typeof listing.attributes?.material === 'string' ? listing.attributes.material : '',
    // Declared local pickup (mobile sell-sheet parity) — the Listing
    // contract's localPickup derives from shipping_options.localPickup
    // (literal true only), so the edit flow restores the toggle from the
    // same fact the PDP reads.
    localPickup: listing.localPickup === true,
  };
}

/**
 * The wire `shippingOptions` projection for THIS composer's authoring set —
 * the web mirror of mobile's buildListingShippingContract
 * (components/sell/shippingOptionsModel.ts, the single owner of that
 * grammar; this port covers the fields the web composer actually authors).
 *
 * The shared rules hold: mode derives from the payer choice (seller covers
 * → 'free', buyer pays → 'calculated'), and 'calculated' requires a stated
 * transit estimate the schema will not accept empty. The web composer does
 * not author delivery estimates, so a buyer-pays listing produces NO
 * structured contract here — the PDP describes such a listing from
 * shipping_method + shipping_payer, exactly as before. The local-pickup
 * declaration therefore persists on seller-pays listings, where the
 * 'free' contract carries it honestly; the toggle in PostageSection follows
 * the same gate rather than offering a control whose words would not stick.
 */
export function buildWebShippingOptions(
  draft: SellDraft,
): { mode: 'free'; options: []; localPickup: boolean } | undefined {
  if (!draft.shippingMethod || draft.shippingPayer !== 'seller') return undefined;
  return {
    mode: 'free',
    options: [],
    localPickup: draft.localPickup === true,
  };
}

/**
 * Prefill a NEW draft "like this" listing — the ?from=<id> path (eBay's
 * sell-similar grammar). Unlike `draftFromListing` this never produces a
 * publish-over target, and it withholds what is the source's rather than
 * the seller's: no photos (a photo of someone else's item isn't yours to
 * sell from), no price (a market decision, not a copy), no title (the
 * seller's words). What carries is the honest taxonomy and logistics:
 * brand, category, subcategory, condition, size, description as a
 * starting point, tags, and the shipping setup — the same fields eBay
 * copies forward on "Sell one like this".
 */
export function draftFromSimilarListing(listing: Listing): SellDraft {
  const seeded = draftFromListing(listing);
  return {
    ...seeded,
    photos: [],
    title: '',
    price: '',
    originalPrice: '',
  };
}

/**
 * Seed a NEW draft from one of the seller's OWN listings — the
 * ?similar=<id> path, the native "Sell similar" on your own piece (sold
 * one, listing another like it). Same ownership gate the auction
 * ?relist= prefill runs: because the source is the seller's own record,
 * the full `draftFromListing` field set is honest to carry — title,
 * description, price as a starting hint (editable, never republished
 * untouched), taxonomy, tags, sustainability claims, shipping and the
 * offer prefs.
 *
 * Two deliberate differences from ?edit=: there is no publish-over
 * target (this composes a new listing, always), and the photos stage as
 * unverified remote seeds — `attachListingImage` requires a fresh
 * finalization the source listing's media rows can't supply, so publish
 * re-fetches each URI through the verified presign→finalize pipeline
 * rather than borrowing another listing's attachments.
 */
export function draftFromOwnSimilarListing(listing: Listing): SellDraft {
  return draftFromListing(listing);
}

/**
 * The draft projected as a Listing — feeds the real PDP gallery on the
 * preview surface so sellers see the same media treatment buyers get.
 * Never published; the preview id never resolves outside this screen.
 */
export function draftToPreviewListing(
  draft: SellDraft,
  seller: User,
  /** Staged-media lookup (kind + poster) keyed by the draft's preview URL —
   *  video slots project as their poster still, never a playable-source uri
   *  into an <img> slot. */
  mediaOf?: (src: string) => { kind?: 'image' | 'video'; poster?: string | null } | undefined,
): Listing {
  const price = parsePriceInput(draft.price);
  // RRP only rides the preview when it's an honest "was" price — a value
  // at or under the ask would fake a discount, so it never reaches the
  // projection (the composer validates the same rule before publish).
  const originalPrice = parsePriceInput(draft.originalPrice);
  const honestRrp =
    originalPrice != null && price != null && originalPrice > price
      ? originalPrice
      : undefined;
  return {
    id: 'sell-preview',
    title: draft.title.trim() || 'Untitled listing',
    brand: draft.brand.trim() || null,
    size: draft.size || null,
    condition: draft.condition || 'Good',
    price: price ?? 0,
    originalPrice: honestRrp,
    priceWithProtection:
      price != null ? Math.round((price + protectionFeeGbp(price)) * 100) / 100 : undefined,
    // Video slots project their poster still into images[] (the backend's
    // own listingImageUrls semantics — media[] carries the real uri).
    images: draft.photos
      .map((src) => {
        const m = mediaOf?.(src);
        return m?.kind === 'video' ? (m.poster ?? src) : src;
      })
      .filter(Boolean),
    media: draft.photos.length
      ? draft.photos.map((src) => {
          const m = mediaOf?.(src);
          return {
            kind: (m?.kind === 'video' ? 'video' : 'image') as 'image' | 'video',
            uri: src,
            poster: m?.poster ?? null,
          };
        })
      : undefined,
    ...({ sustainabilityTags: [...draft.sustainabilityTags] } as Partial<ListingWithSellExtras>),
    likes: 0,
    views: 0,
    sellerId: seller.id,
    seller: {
      id: seller.id,
      username: seller.username,
      avatar: seller.avatar,
      rating: seller.rating,
      reviewCount: seller.reviewCount,
      location: seller.location,
      verified: seller.isVerified,
    },
    category: draft.category,
    subcategory: draft.subcategory || null,
    description: draft.description.trim(),
    status: 'draft',
    shippingMethod: draft.shippingMethod || null,
    shippingPayer: draft.shippingPayer || null,
    // Declared postage (migration 424) — the preview tile states the same
    // figure the published tile will ("£X postage"); undeclared stays null.
    shippingCostMinor: parseShippingCostMinor(draft.shippingCostText),
  };
}

/**
 * What the draft still needs before publish — label grammar mirrors the
 * mobile completeness line ("Still needs: photos, price"). Order matches
 * the composer step order so it reads as a checklist.
 */
export function missingPublishFields(draft: SellDraft): string[] {
  const missing: string[] = [];
  if (!draft.photos.length) missing.push('photos');
  if (draft.title.trim().length < 3) missing.push('title');
  // Category is universally required — and must be a canonical root id a
  // picker could have emitted (a dead fixture slug can't activate).
  if (!draft.category || !isKnownCategoryId(draft.category)) missing.push('category');
  // Condition is universally required (UNIVERSAL_REQUIRED in the policy).
  if (!draft.condition) missing.push('condition');
  // Size is category-policy dependent: required under the shoes policy
  // (subcategory *-shoes), recommended/hidden elsewhere.
  if (isSizeRequiredCategory(draft.category, draft.subcategory) && !draft.size) {
    missing.push('size');
  }
  if (draft.description.trim().length < DESCRIPTION_MIN) missing.push('description');
  if (parsePriceInput(draft.price) == null) missing.push('price');
  return missing;
}
