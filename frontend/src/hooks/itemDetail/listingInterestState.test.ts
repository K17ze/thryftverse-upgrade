import { describe, expect, it } from 'vitest';
import {
  listingInterestRequestKey,
  selectListingInterestForViewer,
} from './listingInterestState';

describe('listing interest identity', () => {
  const response = {
    listingId: 'listing-a',
    viewerId: 'buyer-a',
    interestSent: true,
    interestCount: 7,
  };

  it('only exposes the response for the current listing and viewer', () => {
    expect(selectListingInterestForViewer(response, 'listing-a', 'buyer-a'))
      .toEqual({ sent: true, count: 7 });
    expect(selectListingInterestForViewer(response, 'listing-b', 'buyer-a')).toBeNull();
    expect(selectListingInterestForViewer(response, 'listing-a', 'buyer-b')).toBeNull();
    expect(selectListingInterestForViewer(response, 'listing-a', null)).toBeNull();
  });

  it('separates pending writes by listing and viewer', () => {
    expect(listingInterestRequestKey('listing-a', 'buyer-a'))
      .not.toBe(listingInterestRequestKey('listing-a', 'buyer-b'));
    expect(listingInterestRequestKey('listing-a', 'buyer-a'))
      .not.toBe(listingInterestRequestKey('listing-b', 'buyer-a'));
    expect(listingInterestRequestKey('listing-a', null))
      .not.toBe(listingInterestRequestKey('listing-a', 'buyer-a'));
  });
});
