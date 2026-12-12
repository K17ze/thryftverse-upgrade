import { fetchJson } from '../lib/apiClient';

/**
 * Listing interest ("ask to buy") — demand capture on sold listings.
 *
 * The write is idempotent by schema (unique listing+user): a double tap,
 * a replayed request, or two devices write exactly one row, and the
 * response says so (`alreadyInterested`). Interest is only meaningful on
 * sold listings — the backend gates the write, and the sold dock is the
 * only surface that renders the action.
 */

export interface ListingInterestState {
  interestSent: boolean;
  interestCount: number;
}

export async function getListingInterest(
  listingId: string,
): Promise<ListingInterestState> {
  const res = await fetchJson<ListingInterestState & { ok: boolean }>(
    `/listings/${encodeURIComponent(listingId)}/interest`,
  );
  return { interestSent: res.interestSent, interestCount: res.interestCount };
}

export async function postListingInterest(
  listingId: string,
): Promise<ListingInterestState & { alreadyInterested?: boolean }> {
  const res = await fetchJson<
    ListingInterestState & { ok: boolean; alreadyInterested?: boolean }
  >(`/listings/${encodeURIComponent(listingId)}/interest`, { method: 'POST' });
  return {
    interestSent: res.interestSent,
    interestCount: res.interestCount,
    alreadyInterested: res.alreadyInterested,
  };
}