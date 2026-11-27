export type InventoryFilterTab =
  | 'all'
  | 'active'
  | 'offers'
  | 'paused'
  | 'draft'
  | 'underReview'
  | 'sold';

/**
 * eBay REA (seller_listings_impl_list_sort_*): the sort grammar for seller
 * listings is Newly listed / Oldest listings / Ending soonest / Highest +
 * Lowest price / Most watchers. Only options the backend payload can
 * honestly sort on are offered — 'views' is never emitted by
 * GET /users/:id/listings so a "most viewed" sort would be dead.
 */
export type InventorySortOption =
  | 'recent'
  | 'oldest'
  | 'recently_updated'
  | 'ending_soonest'
  | 'price_high'
  | 'price_low'
  | 'most_watchers';

/** Tab keys in rail order; labels resolve through the `inventory`
 *  i18n namespace (`tabs.<key>`). */
export const INVENTORY_FILTER_TABS: { key: InventoryFilterTab; labelKey: string }[] = [
  { key: 'all', labelKey: 'tabs.all' },
  { key: 'active', labelKey: 'tabs.active' },
  { key: 'offers', labelKey: 'tabs.offers' },
  { key: 'paused', labelKey: 'tabs.paused' },
  { key: 'draft', labelKey: 'tabs.draft' },
  { key: 'underReview', labelKey: 'tabs.underReview' },
  { key: 'sold', labelKey: 'tabs.sold' },
];

export const INVENTORY_SORT_OPTIONS: { key: InventorySortOption; labelKey: string }[] = [
  { key: 'recent', labelKey: 'sort.newlyListed' },
  { key: 'recently_updated', labelKey: 'sort.recentlyUpdated' },
  { key: 'ending_soonest', labelKey: 'sort.endingSoonest' },
  { key: 'most_watchers', labelKey: 'sort.mostWatchers' },
  { key: 'price_high', labelKey: 'sort.priceHigh' },
  { key: 'price_low', labelKey: 'sort.priceLow' },
  { key: 'oldest', labelKey: 'sort.oldest' },
];

/**
 * The Sold bucket's membership predicate — the ONE place the "sold files
 * reserved too" rule lives. A 'reserved' listing is a sale pending payment;
 * eBay files it under Orders/Sold. The filter rail, the fallback summary
 * counts and any future sold-bucket consumer must agree through this helper
 * or the tab count and the revealed rows diverge.
 */
export function isSoldBucketStatus(status: string | undefined | null): boolean {
  return status === 'sold' || status === 'reserved';
}

export interface InventorySummary {
  total: number;
  active: number;
  sold: number;
  paused: number;
  draft: number;
  totalValue: number;
  /**
   * True when the server totals endpoint was unreachable and the figures
   * below are derived from the loaded page window only. The summary strip
   * must label these counts as loaded-scope rather than presenting them as
   * store-wide totals.
   */
  isPartial: boolean;
}

/**
 * Per-tab display counts. `null` = no trustworthy count exists for that
 * bucket (the totals endpoint only serves active/drafts/paused/sold), so
 * the rail renders the label without a number rather than fabricating one.
 * Cross-cutting buckets (offers, underReview) report the loaded-page count.
 */
export type InventoryTabCounts = Partial<Record<InventoryFilterTab, number | null>>;

export interface InventoryConfirmSheetState {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  variant: 'default' | 'danger';
}

/**
 * Client mirror of the backend `LISTING_STATUS_TRANSITIONS` table
 * (backend/api/src/lib/listingCommandService.ts). Row affordances are
 * gated on this so a row never offers a lifecycle action the command
 * service would reject with a 409 (e.g. pausing a held listing, or
 * deleting a sold record which the DELETE route refuses outright).
 */
export function listingRowActions(status: string): {
  canPause: boolean;
  canResume: boolean;
  canDelete: boolean;
} {
  switch (status) {
    case 'active':
      return { canPause: true, canResume: false, canDelete: true };
    case 'paused':
      return { canPause: false, canResume: true, canDelete: true };
    case 'draft':
    case 'reserved':
      // draft → deleted is legal; reserved listings sit under an open
      // order, and the DELETE route only refuses sold records.
      return { canPause: false, canResume: false, canDelete: true };
    case 'sold':
    case 'deleted':
    case 'removed':
    case 'risk_pending':
      // Terminal or owner-locked — no lifecycle action can land.
      return { canPause: false, canResume: false, canDelete: false };
    default:
      return { canPause: false, canResume: false, canDelete: true };
  }
}
