import { fetchJson } from '../lib/apiClient';
import { mapBackendListings } from './listingMapper';
import type { Listing } from '../domain';

/**
 * Saved-lists contract — the server source of truth for the heart (wishlist)
 * and bookmark (saved) surfaces. `GET` returns the id list plus hydrated
 * listing summaries (feed `ListingSummary` shape) so saved surfaces render
 * real items instead of intersecting ids with resident feed pages.
 *
 * The backend `fetchSavedListingItems` projection carries the same
 * `LEFT JOIN auctions … status = 'live'` legs feed.ts/searchExtended.ts
 * emit — `auctionEndsAt` (plus `bidCount`/`currentBidGbp`, currently
 * unused by the saved tile contract). NULL legs mean "no live auction",
 * never zero, so the "Ending soon" axis is reliable on saved surfaces.
 *
 * Known payload gaps:
 *  - `engagement` (wishlistCount/saves/views) is NOT projected — honest
 *    watcher-count metadata is impossible on saved tiles until it is.
 *  - No stock/quantity field exists anywhere in the contract — scarcity
 *    pills ("Almost gone"/"Last one") cannot be rendered honestly.
 */
export type SavedListKind = 'wishlist' | 'saved';

interface SavedListResponse {
  ok: true;
  itemIds: string[];
  items?: unknown[];
}

export interface SavedListResult {
  itemIds: string[];
  items: Listing[];
}

function confirmedItemIds(response: SavedListResponse): string[] {
  if (!response || response.ok !== true || !Array.isArray(response.itemIds)
    || !response.itemIds.every((id) => typeof id === 'string' && id.length > 0)) {
    throw new Error('The saved list response could not be confirmed.');
  }
  return response.itemIds;
}

export async function fetchSavedList(list: SavedListKind): Promise<SavedListResult> {
  const res = await fetchJson<SavedListResponse>(`/users/me/${list}`);
  return {
    itemIds: confirmedItemIds(res),
    items: mapBackendListings(res.items),
  };
}

/** Toggle a listing in a saved list. Returns the authoritative id list. */
export async function setSavedListItem(
  list: SavedListKind,
  listingId: string,
  action: 'add' | 'remove',
): Promise<string[]> {
  const res = await fetchJson<SavedListResponse>(`/users/me/${list}`, {
    method: 'POST',
    body: JSON.stringify({ listingId, action }),
  });
  return confirmedItemIds(res);
}
