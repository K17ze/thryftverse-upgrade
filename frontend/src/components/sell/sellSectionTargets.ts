import type { ListingFieldKey } from '../../contracts/listingCategoryPolicy';

/**
 * sellSectionTargets.ts — the scroll-to-first-error contract for the sell
 * form (Depop: typed validation → targeted scroll, not a generic toast).
 *
 * `errors` is the keyed record F1's publish pipeline writes
 * (`buildPublishErrors` field slots + `minOfferPct`). Each key maps to the
 * section that renders the failing input; `firstErrorSection` resolves the
 * highest one in render order so the screen can scroll that section into
 * view when a publish attempt lands errors.
 */

/** Scroll-target keys, in the order the sections render on screen. */
export type SellSectionKey =
  | 'media'
  | 'title'
  | 'description'
  | 'details'
  | 'specifics'
  | 'price'
  | 'shipping'
  | 'enhance'
  | 'auth';

export const SELL_SECTION_ORDER: readonly SellSectionKey[] = [
  'media',
  'title',
  'description',
  'details',
  'specifics',
  'price',
  'shipping',
  'enhance',
  'auth',
];

/** errors-record key → section that renders the failing input. */
export const SELL_ERROR_FIELD_SECTION: Record<string, SellSectionKey> = {
  photos: 'media',
  title: 'title',
  description: 'description',
  category: 'details',
  subcategory: 'details',
  brand: 'details',
  size: 'details',
  attributes: 'specifics',
  condition: 'price',
  price: 'price',
  startingBid: 'price',
  shareCount: 'price',
  sharePrice: 'price',
  shippingMethod: 'shipping',
  shippingPayer: 'shipping',
  minOfferPct: 'enhance',
  authPhotos: 'auth',
};

/** Completeness field → section that owns its editable control. */
export const SELL_MISSING_FIELD_SECTION: Record<ListingFieldKey, SellSectionKey> = {
  title: 'title',
  description: 'description',
  price: 'price',
  category: 'details',
  subcategory: 'details',
  brand: 'details',
  size: 'details',
  condition: 'price',
  images: 'media',
  shippingMethod: 'shipping',
  shippingPayer: 'shipping',
};

/**
 * Resolve the first missing required field to a scroll command. Coordinates
 * are measured by the owning section's onLayout callback in scroll-content
 * space, so the result is directly consumable by the parent ScrollView.
 */
export function resolveMissingFieldScrollTarget(
  missingRequired: readonly ListingFieldKey[],
  sectionY: Partial<Record<SellSectionKey, number>>,
  leadIn: number,
  reducedMotion: boolean,
): { y: number; animated: boolean } | null {
  const firstMissing = missingRequired[0];
  if (!firstMissing) return null;
  const measuredY = sectionY[SELL_MISSING_FIELD_SECTION[firstMissing]];
  if (measuredY == null) return null;
  return {
    y: Math.max(0, measuredY - leadIn),
    animated: !reducedMotion,
  };
}

/**
 * A one-shot bottom-sheet picker request raised by a section that cannot
 * host its own sheet — RN absolute positioning confines a sheet rendered
 * inside a nested View to that section's bounds, so sections describe
 * what they need and the screen mounts the shared picker at the root.
 * `onSelect` receives the chosen option string; the requester maps it
 * back to its wire value (label → attribute value / ISO instant).
 */
export interface SellSheetPickerRequest {
  title: string;
  options: string[];
  selectedValue?: string;
  onSelect: (value: string) => void;
  /** Long lists (brand, generated day pickers) get the search field. */
  searchable?: boolean;
}

/**
 * The first section (in render order) holding a non-empty error value.
 * Empty-string slots — the per-field "clear on edit" writes — are ignored.
 * Returns null when nothing is failing (also when every value is '').
 */
export function firstErrorSection(errors: Record<string, string>): SellSectionKey | null {
  const failing = new Set(
    Object.keys(errors).filter((key) => Boolean(errors[key])),
  );
  if (failing.size === 0) return null;
  for (const section of SELL_SECTION_ORDER) {
    for (const key of failing) {
      if (SELL_ERROR_FIELD_SECTION[key] === section) return section;
    }
  }
  return null;
}

