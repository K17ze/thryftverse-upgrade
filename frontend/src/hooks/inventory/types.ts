import type {
  ListingOwnerActions,
  PersistedListingStatus,
} from '../../../../packages/domain/listingStatus';
import {
  isSoldBucketStatus as isSoldListingStatus,
  listingStatusLabelKey,
  resolveListingOwnerActions,
  resolveListingStatus,
} from '../../../../packages/domain/listingStatus';
import type { UserListingSort, UserListingStatusFilter } from '../../services/listingsApi';

export type InventoryFilterTab =
  | 'all'
  | 'active'
  | 'offers'
  | 'scheduled'
  | 'paused'
  | 'draft'
  | 'underReview'
  | 'sold';

/** A tab is either a listing-status bucket or a cross-cutting bucket. */
export interface InventoryFilterTabDefinition {
  key: InventoryFilterTab;
  /**
   * The status this tab is the filter for, in the shared vocabulary's own spelling. `null` marks a
   * bucket that is not a status — 'all' (every row) and 'offers' (an engagement state a listing can
   * hold while it is active).
   */
  statusKey: PersistedListingStatus | null;
  /**
   * Whether this tab is the pending-offer filter. A listing can hold a pending offer while it sits in
   * a status bucket, so this is not a status and cannot be spelled as one; naming it here is what
   * lets the tab be answered by the server — rows *and* its count — instead of picked out of
   * whatever page the client happened to load.
   */
  offersFilter: boolean;
}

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

/**
 * The filter rail, in rail order. Every status tab names the status it filters with the shared
 * vocabulary's own spelling (`packages/domain/listingStatus.js`), so the tab, the filter and the
 * word on the row are one answer. It used to be a hand-written list of labels under
 * `inventory.tabs.*` that duplicated the status words already held in `listing.status.*` — and the
 * duplication had consequences: the status words were authored in all thirteen languages this app
 * ships while the tab words existed only in English, so a seller's own rail was the one part of
 * this surface that could not be read in their language. 'scheduled' was missing outright, although
 * the platform genuinely schedules listings, which left a seller unable to find an item they had
 * queued.
 */
export const INVENTORY_FILTER_TABS: readonly InventoryFilterTabDefinition[] = [
  { key: 'all', statusKey: null, offersFilter: false },
  { key: 'active', statusKey: 'active', offersFilter: false },
  { key: 'offers', statusKey: null, offersFilter: true },
  { key: 'scheduled', statusKey: 'scheduled', offersFilter: false },
  { key: 'paused', statusKey: 'paused', offersFilter: false },
  { key: 'draft', statusKey: 'draft', offersFilter: false },
  { key: 'underReview', statusKey: 'risk_pending', offersFilter: false },
  { key: 'sold', statusKey: 'sold', offersFilter: false },
];

/**
 * The word for one tab. A status tab borrows the shared status word, which is the same word the
 * row's own badge uses — a rail that said "Active" above rows labelled "Live" (or the reverse) is
 * two vocabularies for one fact. Only the two buckets that are not statuses carry copy of their
 * own, in the `inventory` namespace.
 *
 * Returns a key plus the namespace it belongs to, because the two are genuinely different
 * namespaces and pretending otherwise hid where the authority was.
 */
export function inventoryTabLabel(tab: InventoryFilterTab): {
  namespace: 'listing' | 'inventory';
  key: string;
} {
  const definition = INVENTORY_FILTER_TABS.find((candidate) => candidate.key === tab);
  if (definition?.statusKey) {
    return { namespace: 'listing', key: listingStatusLabelKey(definition.statusKey) };
  }
  return { namespace: 'inventory', key: tab === 'offers' ? 'tabs.offers' : 'tabs.all' };
}

/**
 * Does this row belong to this tab? One function, used by the filter and by every count that claims
 * to describe it, so a tab's number can never disagree with the rows the tab reveals.
 *
 * The row's claimed status is resolved first: a legacy `reserved` row is filed under Sold because
 * that is where its own badge and the Sold bucket both put it, and a status this vocabulary does
 * not recognise belongs to no status tab at all — it is shown under All rather than being guessed
 * into a bucket it may not be in.
 */
export function listingMatchesFilterTab(
  status: string | undefined | null,
  tab: InventoryFilterTab,
): boolean {
  if (tab === 'all') return true;
  const definition = INVENTORY_FILTER_TABS.find((candidate) => candidate.key === tab);
  if (!definition || definition.statusKey === null) return false;
  if (definition.statusKey === 'sold') return isSoldBucketStatus(status);
  return resolveListingStatus(status) === definition.statusKey;
}

/**
 * The sort menu, in menu order. Each option names the **server's** scope for it.
 *
 * That mapping is the whole point of the field. The menu used to promise
 * "Recently updated", "Ending soonest", "Most wanted" and "Oldest first" while
 * the code sorted whatever page happened to be loaded — four of the seven options
 * re-ordered the seller's first 50 rows and left the rest of their shelf where it
 * was. A sort the app offers has to be a sort the server can answer; the sort
 * engine (`backend/api/src/lib/listingSort.ts`) implements all of them, and the
 * endpoint now accepts all of them.
 */
export interface InventorySortOptionDefinition {
  key: InventorySortOption;
  labelKey: string;
  /** The server's own name for this ordering, in `UserListingSort`'s spelling. */
  serverSort: UserListingSort;
}

export const INVENTORY_SORT_OPTIONS: readonly InventorySortOptionDefinition[] = [
  { key: 'recent', labelKey: 'sort.newlyListed', serverSort: 'newest' },
  { key: 'recently_updated', labelKey: 'sort.recentlyUpdated', serverSort: 'recently_updated' },
  { key: 'ending_soonest', labelKey: 'sort.endingSoonest', serverSort: 'ending_soon' },
  // The served "watchers" signal on this endpoint is the wishlist count, and the
  // server ranks by the same ledger (interactions action 'wishlist') — so the
  // order and the number printed on the row agree.
  { key: 'most_watchers', labelKey: 'sort.mostWatchers', serverSort: 'most_liked' },
  { key: 'price_high', labelKey: 'sort.priceHigh', serverSort: 'price_desc' },
  { key: 'price_low', labelKey: 'sort.priceLow', serverSort: 'price_asc' },
  { key: 'oldest', labelKey: 'sort.oldest', serverSort: 'oldest' },
];

export function inventorySortServerKey(option: InventorySortOption): UserListingSort {
  return INVENTORY_SORT_OPTIONS.find((candidate) => candidate.key === option)?.serverSort ?? 'newest';
}

/**
 * What this tab asks the server for. Same declaration the labels and the
 * membership test read, so the request, the count and the badge come from one
 * source: a tab cannot ask for one set of rows and count another.
 */
export function inventoryTabRequest(tab: InventoryFilterTab): {
  status: UserListingStatusFilter | null;
  offers: boolean;
} {
  const definition = INVENTORY_FILTER_TABS.find((candidate) => candidate.key === tab);
  return {
    status: definition?.statusKey ?? null,
    offers: definition?.offersFilter ?? false,
  };
}

/**
 * What the seller is currently looking at. This is a request, not a filter: it is
 * handed to the data owner, which asks the server for exactly those rows in
 * exactly that order, and paginates them with the server's cursor.
 */
export interface InventoryBrowseScope {
  status: UserListingStatusFilter | null;
  /** Only rows with a pending offer on them. */
  offers: boolean;
  sort: UserListingSort;
  /** Committed search text. Empty means no search term applied. */
  q: string;
}

/**
 * The Sold bucket's membership predicate — the ONE place the rule lives, and it is the shared
 * vocabulary's own answer (packages/domain/listingStatus.js). A sale awaiting payment is what the
 * platform spells 'sold', so the bucket is a status test rather than a two-spelling exception.
 * The filter rail, the fallback summary counts and every sold-bucket consumer must agree through
 * this helper or the tab count and the revealed rows diverge.
 */
export function isSoldBucketStatus(status: string | undefined | null): boolean {
  return isSoldListingStatus(status);
}

export interface InventorySummary {
  total: number;
  active: number;
  sold: number;
  paused: number;
  draft: number;
  /**
   * Held by review and queued for a future date. Both are real states a seller's own listings sit
   * in, both are non-public, and neither used to be counted anywhere — which made the "All" figure
   * smaller than the rows the All tab actually showed.
   */
  underReview: number;
  scheduled: number;
  /**
   * Listings with a pending offer awaiting the seller's answer. Counted by the same
   * aggregate as the status buckets and with the same definition the Offers tab filters on, so the
   * number on the tab and the rows under it are one set.
   */
  offers: number;
  totalValue: number;
  /**
   * True when the server totals endpoint was unreachable and the figures
   * below are derived from the loaded page window only. The summary strip
   * must label these counts as loaded-scope rather than presenting them as
   * store-wide totals. Only an unfiltered read of the shelf can produce them.
   */
  isPartial: boolean;
}

/**
 * Per-tab display counts. `null` = no trustworthy count exists for that bucket, so the rail renders
 * the label without a number rather than fabricating one. The totals aggregate answers every bucket
 * the rail offers — status buckets (active, drafts, paused, sold, risk_pending, scheduled) and the
 * pending-offer filter — each with the same definition the tab's rows are served with.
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
 * Row affordances for one listing. These are the shared vocabulary's answers
 * (packages/domain/listingStatus.js), which assert themselves against the API's
 * `LISTING_STATUS_TRANSITIONS` table (backend/api/src/lib/listingCommandService.ts) on every domain
 * run — the hand-copy this function used to be could drift, and it had: a status it did not
 * recognise fell through to a default that offered Delete, 'scheduled' included, which the command
 * service refuses outright. A row now offers an action only where the API accepts one, and a status
 * nobody recognises offers none.
 */
export function listingRowActions(status: string): ListingOwnerActions {
  return resolveListingOwnerActions(status);
}
