import { describe, expect, it } from 'vitest';

import { offerHistoryParams } from './offerHistoryParams';

describe('offerHistoryParams', () => {
  const offer = { listingId: 'listing-1', buyerId: 'buyer-1', sellerId: 'seller-1' };

  it('opens the sent segment for the buyer', () => {
    expect(offerHistoryParams(offer, 'buyer-1')).toEqual({
      listingId: 'listing-1',
      segment: 'sent',
    });
  });

  it('opens the received segment for the seller', () => {
    expect(offerHistoryParams(offer, 'seller-1')).toEqual({
      listingId: 'listing-1',
      segment: 'received',
    });
  });

  it('does not guess a direction when identity is unavailable or unrelated', () => {
    expect(offerHistoryParams(offer, undefined)).toBeUndefined();
    expect(offerHistoryParams(offer, 'other-user')).toBeUndefined();
  });
});
