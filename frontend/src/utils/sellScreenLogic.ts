import { sanitizeDecimalInput, sanitizeIntegerInput } from './currencyAuthoringFlows';
import type { ListingFieldKey } from '../contracts/listingCategoryPolicy';
import type { ListingMode } from '../components/listing/ListingModeSelector';
import { getListingModeOptions } from '../components/listing/ListingModeSelector';

export type PickerMode = 'Brand' | 'Size' | 'Condition' | 'Category' | 'Subcategory' | 'Format' | null;

export interface PickerTaxonomyOptions {
  category: readonly string[];
  subcategory: readonly string[];
  brand: readonly string[];
  size: readonly string[];
  condition: readonly string[];
}

export function getPickerOptionsForMode(mode: PickerMode, taxonomy: PickerTaxonomyOptions): string[] {
  switch (mode) {
    case 'Category':
      return [...taxonomy.category];
    case 'Subcategory':
      return [...taxonomy.subcategory];
    case 'Brand':
      return [...taxonomy.brand];
    case 'Size':
      return [...taxonomy.size];
    case 'Condition':
      return [...taxonomy.condition];
    case 'Format':
      return getListingModeOptions();
    default:
      return [];
  }
}

export interface CoOwnPricingResult {
  calculatedPrice: string | null;
  calculatedSharePrice: string | null;
}

export function computeCoOwnPricing(
  price: string,
  shareCountInput: string,
  sharePriceInput: string,
): CoOwnPricingResult {
  const listingPrice = Number(sanitizeDecimalInput(price));
  const shareCount = Math.min(20, Math.max(1, Math.floor(Number(shareCountInput))));
  const sharePrice = Number(sanitizeDecimalInput(sharePriceInput));
  if (!Number.isFinite(shareCount) || shareCount <= 0) {
    return { calculatedPrice: null, calculatedSharePrice: null };
  }
  if (Number.isFinite(sharePrice) && sharePrice > 0 && (!Number.isFinite(listingPrice) || listingPrice <= 0)) {
    return {
      calculatedPrice: (sharePrice * shareCount).toFixed(2),
      calculatedSharePrice: null,
    };
  }
  if (Number.isFinite(listingPrice) && listingPrice > 0) {
    return {
      calculatedPrice: null,
      calculatedSharePrice: (listingPrice / shareCount).toFixed(2),
    };
  }
  return { calculatedPrice: null, calculatedSharePrice: null };
}

export type PriceVsMarket = 'below' | 'in_range' | 'above' | null;

export function evaluatePriceVsMarket(
  hasComps: boolean,
  hasValidPrice: boolean,
  numericPrice: number,
  minPrice: number | null | undefined,
  maxPrice: number | null | undefined,
): PriceVsMarket {
  if (!hasComps || !hasValidPrice) return null;
  if (minPrice != null && numericPrice < minPrice * 0.8) return 'below';
  if (maxPrice != null && numericPrice > maxPrice * 1.2) return 'above';
  return 'in_range';
}

export function computeDiscount(originalPrice: string, price: string): { hasDiscount: boolean; discountPercent: number } {
  const orig = Number(originalPrice);
  const curr = Number(price);
  const hasDiscount = orig > 0 && curr > 0 && curr < orig;
  if (!hasDiscount) return { hasDiscount: false, discountPercent: 0 };
  return { hasDiscount: true, discountPercent: Math.round(((orig - curr) / orig) * 100) };
}

export interface PublishErrorInput {
  missingRequired: ListingFieldKey[];
  listingMode: ListingMode;
  trimmedDescription: string;
  numericPrice: number;
  shareCountInput: string;
  sharePriceInput: string;
  authPhotosLength: number;
  startingBid: string;
}

export function buildPublishErrors(input: PublishErrorInput): Record<string, string> {
  const nextErrors: Record<string, string> = {};

  for (const field of input.missingRequired) {
    switch (field) {
      case 'title': nextErrors.title = 'Add a title.'; break;
      case 'category': nextErrors.category = 'Select a category.'; break;
      case 'size': nextErrors.size = 'Choose a size.'; break;
      case 'condition': nextErrors.condition = 'Choose a condition.'; break;
      case 'images': nextErrors.photos = 'Add at least one photo before publishing.'; break;
      case 'description':
        if (!input.trimmedDescription || input.trimmedDescription.length < 10)
          nextErrors.description = 'Add a description with at least 10 characters.';
        break;
      case 'price':
        if (!Number.isFinite(input.numericPrice) || input.numericPrice <= 0)
          nextErrors.price = 'Enter a valid price greater than 0.';
        break;
      default: break;
    }
  }

  if (input.listingMode === 'co_own') {
    const shareCount = Math.floor(Number(input.shareCountInput));
    const sharePrice = Number(sanitizeDecimalInput(input.sharePriceInput));
    if (!Number.isFinite(shareCount) || shareCount <= 0) nextErrors.shareCount = 'Enter a valid share count.';
    if (!Number.isFinite(sharePrice) || sharePrice <= 0) nextErrors.sharePrice = 'Enter a valid share price.';
    if (input.authPhotosLength === 0) nextErrors.authPhotos = 'Attach authentication photos before issuing co-own units.';
  }

  if (input.listingMode === 'auction') {
    const bid = Number(sanitizeDecimalInput(input.startingBid));
    if (!Number.isFinite(bid) || bid <= 0) nextErrors.startingBid = 'Enter a valid starting bid greater than 0.';
  }

  return nextErrors;
}

/**
 * Compose the persisted listing description. The listings contract has no
 * `tags` column — the durable, searchable representation of the collected
 * tags is hashtags in the description body (the same mechanism Depop uses).
 * Tags are already normalized to lowercase whitespace-free tokens at input
 * time (handleTagSubmit splits on commas/whitespace), so `#tag` rendering
 * is safe. Without this, every collected tag was silently dropped at
 * publish.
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
 * Parse the seller-declared minimum-offer field.
 * The contract is `minOfferPct`: an integer 0–100, or null when the seller
 * leaves the field empty (no floor). Rejects non-integers and out-of-range
 * values so a malformed floor never reaches the write path.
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

export function formatShippingSummary(
  shippingMethod: 'standard' | 'express' | null,
  shippingPayer: 'buyer' | 'seller' | null,
): string {
  if (shippingMethod && shippingPayer) {
    return `${shippingMethod === 'standard' ? 'Standard' : 'Express'} · ${shippingPayer === 'buyer' ? 'Buyer pays' : 'Free shipping'}`;
  }
  return 'Choose shipping & payment';
}

export function formatReviewSummary(
  listingMode: ListingMode,
  auctionDurationHours: number,
  numericStartingBid: number,
  reservePrice: string,
  currencySymbol: string,
  parsedShareCount: number,
  parsedSharePrice: number,
  authPhotosLength: number,
): string {
  if (listingMode === 'auction') {
    const duration = auctionDurationHours < 72 ? `${auctionDurationHours}h` : `${auctionDurationHours / 24}d`;
    const reserve = reservePrice ? ` · reserve ${currencySymbol}${Number(sanitizeDecimalInput(reservePrice)).toFixed(0)}` : '';
    return `Auction · ${duration} · starts ${currencySymbol}${numericStartingBid.toFixed(0)}${reserve}`;
  }
  const auth = authPhotosLength > 0 ? ' · auth verified' : '';
  return `Co-Own · ${parsedShareCount || 0} shares · ${currencySymbol}${parsedSharePrice.toFixed(2)}/share${auth}`;
}

export function sanitizeShareCountInput(value: string): string {
  const sanitized = sanitizeIntegerInput(value);
  if (!sanitized) return '';
  const parsed = Math.floor(Number(sanitized));
  if (!Number.isFinite(parsed) || parsed <= 0) return '1';
  return String(Math.min(20, parsed));
}
