import { describe, expect, it } from 'vitest';

import { offerHistoryParams } from './offerHistoryParams';

describe('offerHistoryParams', () => {
  const offer = {
    listingId: 'listing-1',
    buyerId: 'buyer-1',
    sellerId: 'seller-1',
    offeredByUserId: 'buyer-1',
  };

  it('opens the sent segment for the buyer who authored the offer', () => {
    expect(offerHistoryParams(offer, 'buyer-1')).toEqual({
      listingId: 'listing-1',
      segment: 'sent',
    });
  });

  it('opens the received segment for the seller the offer was made to', () => {
    expect(offerHistoryParams(offer, 'seller-1')).toEqual({
      listingId: 'listing-1',
      segment: 'received',
    });
  });

  it('keys on authorship, not party role — a seller-authored row is the seller\'s own send', () => {
    // The offer-to-likers fan-out writes one row per liker with the seller
    // as author. Party role would file it under the seller's Received
    // ("offers from buyers") and the buyer's Sent ("offers you make") —
    // both false. Authorship files it correctly for both parties.
    const fanOut = { ...offer, offeredByUserId: 'seller-1' };
    expect(offerHistoryParams(fanOut, 'seller-1')).toEqual({
      listingId: 'listing-1',
      segment: 'sent',
    });
    expect(offerHistoryParams(fanOut, 'buyer-1')).toEqual({
      listingId: 'listing-1',
      segment: 'received',
    });
  });

  it('routes a seller-authored counter to the segment the seller authored it in', () => {
    const counter = { ...offer, offeredByUserId: 'seller-1', buyerId: 'buyer-1' };
    expect(offerHistoryParams(counter, 'seller-1')).toEqual({
      listingId: 'listing-1',
      segment: 'sent',
    });
    expect(offerHistoryParams(counter, 'buyer-1')).toEqual({
      listingId: 'listing-1',
      segment: 'received',
    });
  });

  it('does not guess a direction when identity is unavailable or unrelated', () => {
    expect(offerHistoryParams(offer, undefined)).toBeUndefined();
    expect(offerHistoryParams(offer, 'other-user')).toBeUndefined();
  });
});