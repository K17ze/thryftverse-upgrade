import { ApiRequestError, fetchJson } from '../lib/apiClient';
import type { AccountScope } from '../lib/accountScope';
import type { SetWishlistMembershipRequest, WishlistMembership } from '../../../packages/contracts/wishlist';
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

export async function fetchSavedList(list: SavedListKind, scope?: AccountScope): Promise<SavedListResult> {
  const res = await fetchJson<SavedListResponse>(`/users/me/${list}`, undefined, { accountScope: scope });
  return {
    itemIds: confirmedItemIds(res),
    items: mapBackendListings(res.items),
  };
}

/** Set a bookmark. Wishlist hearts use the ordered membership route. */
export async function setSavedListItem(
  list: 'saved',
  listingId: string,
  action: 'add' | 'remove',
): Promise<string[]> {
  const res = await fetchJson<SavedListResponse>(`/users/me/${list}`, {
    method: 'POST',
    body: JSON.stringify({ listingId, action }),
  });
  return confirmedItemIds(res);
}

function parseWishlistMembership(value: unknown, expectedListingId: string): WishlistMembership {
  const item = value as Partial<WishlistMembership> | null;
  if (item?.listingId !== expectedListingId || typeof item.present !== 'boolean'
    || typeof item.revision !== 'string' || !/^(0|[1-9]\d{0,18})$/.test(item.revision)
    || (item.revision.length === 19 && item.revision > '9223372036854775807')) {
    throw new Error('The wishlist change could not be verified.');
  }
  return { listingId: item.listingId, present: item.present, revision: item.revision };
}

function membershipPath(listingId: string): string {
  return `/users/me/wishlist/items/${encodeURIComponent(listingId)}`;
}

export async function fetchWishlistMembership(listingId: string, scope: AccountScope): Promise<WishlistMembership> {
  const result = await fetchJson<unknown>(membershipPath(listingId), undefined, { accountScope: scope, skipDedup: true });
  if ((result as { ok?: unknown } | null)?.ok !== true) throw new Error('The wishlist state is unavailable.');
  return parseWishlistMembership(result, listingId);
}

export async function writeWishlistMembership(
  listingId: string,
  command: SetWishlistMembershipRequest,
  scope: AccountScope,
): Promise<{ item: WishlistMembership; conflict: boolean }> {
  try {
    const result = await fetchJson<unknown>(membershipPath(listingId), {
      method: 'PUT',
      body: JSON.stringify(command),
    }, { accountScope: scope, maxRetries: 0 });
    if ((result as { ok?: unknown } | null)?.ok !== true) throw new Error('The wishlist change could not be verified.');
    const item = parseWishlistMembership(result, listingId);
    if (item.present !== command.present || BigInt(item.revision) <= BigInt(command.expectedRevision)) {
      throw new Error('The wishlist change could not be verified.');
    }
    return { item, conflict: false };
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 409) {
      const details = error.details as { code?: string; item?: unknown } | null;
      if (details?.code === 'WISHLIST_CONFLICT') {
        return { item: parseWishlistMembership(details.item, listingId), conflict: true };
      }
    }
    throw error;
  }
}
