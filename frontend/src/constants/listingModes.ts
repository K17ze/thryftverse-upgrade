/**
 * Listing-mode vocabulary and its display catalog.
 *
 * Moved out of components/listing/ListingModeSelector.tsx (GAP-MOD-01 queue):
 * the type and helpers are consumed by sell hooks, utils, screens and tests
 * across feature boundaries, while the selector component itself has exactly
 * one consumer (components/sell/SellPricingSection.tsx). Shared vocabulary
 * lives in the declared shared layer; the component lives with its consumer.
 *
 * Display metadata (label/description/icon) is English module data — the
 * same shape as constants/currencies.ts. Localising it is tracked separately;
 * this move changes no rendered output.
 */

export type ListingMode = 'sell_now' | 'co_own' | 'auction';

const MODES: { key: ListingMode; label: string; icon: string; description: string }[] = [
  { key: 'sell_now', label: 'Sell now', icon: 'cash-outline', description: 'List at a fixed price for immediate purchase.' },
  { key: 'auction', label: 'Auction', icon: 'hammer-outline', description: 'Let buyers bid over a set duration.' },
  { key: 'co_own', label: 'Co-Own', icon: 'people-outline', description: 'Offer fractional shares to investors.' },
];

/**
 * Returns the display label for a listing mode.
 */
export function getListingModeLabel(mode: ListingMode): string {
  return MODES.find((m) => m.key === mode)?.label ?? 'Sell now';
}

/**
 * Returns the mode labels for use by the parent's bottom sheet picker.
 */
export function getListingModeOptions(): string[] {
  return MODES.map((m) => m.label);
}

/**
 * Maps a display label back to a ListingMode.
 */
export function getListingModeFromLabel(label: string): ListingMode {
  return MODES.find((m) => m.label === label)?.key ?? 'sell_now';
}

/**
 * Returns the description for a listing mode.
 */
export function getListingModeDescription(mode: ListingMode): string {
  return MODES.find((m) => m.key === mode)?.description ?? '';
}

/**
 * Returns the icon name for a listing mode.
 */
export function getListingModeIcon(mode: ListingMode): string {
  return MODES.find((m) => m.key === mode)?.icon ?? 'cash-outline';
}

