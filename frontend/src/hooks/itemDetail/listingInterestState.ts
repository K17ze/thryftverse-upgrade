import type { ListingInterestState } from '../../services/listingInterestApi';

export interface KeyedListingInterestState extends ListingInterestState {
  listingId: string;
  viewerId: string | null;
}

/** Interest is both listing-specific and viewer-specific. Never display a
 * cached response from the previous route or signed-in account. */
export function selectListingInterestForViewer(
  snapshot: KeyedListingInterestState | null,
  listingId: string,
  viewerId: string | null,
): { sent: boolean; count: number } | null {
  if (!snapshot || snapshot.listingId !== listingId || snapshot.viewerId !== viewerId) return null;
  return { sent: snapshot.interestSent, count: snapshot.interestCount };
}

export function listingInterestRequestKey(listingId: string, viewerId: string | null): string {
  return `${viewerId ?? 'anonymous'}\u0000${listingId}`;
}
