import type { ListingOffer } from '../../services/listingOffersApi';
import type { RootStackParamList } from '../../navigation/types';
import { offerAuthorId } from '../../components/offers/offerChains';

/** Route to the segment that actually contains this offer for the
 *  signed-in participant, keyed on authorship: the author lands on Sent
 *  (their own send — an offer, a counter, or an offer-to-likers fan-out
 *  row), the counterparty on Received. Party role is not the key — a
 *  seller's fan-out row is not a row they received. Unknown identity or
 *  an unrelated viewer falls back to the unscoped Offers surface instead
 *  of guessing a direction. */
export function offerHistoryParams(
  offer: Pick<ListingOffer, 'listingId' | 'offeredByUserId' | 'buyerId' | 'sellerId'>,
  currentUserId: string | undefined,
): RootStackParamList['Offers'] {
  if (!currentUserId) return undefined;
  if (currentUserId !== offer.buyerId && currentUserId !== offer.sellerId) {
    return undefined;
  }
  const authored = offerAuthorId(offer) === currentUserId;
  return { listingId: offer.listingId, segment: authored ? 'sent' : 'received' };
}