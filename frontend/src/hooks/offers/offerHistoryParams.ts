import type { ListingOffer } from '../../services/listingOffersApi';
import type { RootStackParamList } from '../../navigation/types';

/** Route to the side owned by the signed-in participant. Unknown identity
 * falls back to the unscoped Offers surface instead of guessing a direction. */
export function offerHistoryParams(
  offer: Pick<ListingOffer, 'listingId' | 'buyerId' | 'sellerId'>,
  currentUserId: string | undefined,
): RootStackParamList['Offers'] {
  if (!currentUserId) return undefined;
  if (currentUserId === offer.buyerId) {
    return { listingId: offer.listingId, segment: 'sent' };
  }
  if (currentUserId === offer.sellerId) {
    return { listingId: offer.listingId, segment: 'received' };
  }
  return undefined;
}
