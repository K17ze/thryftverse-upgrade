/**
 * The local feed snapshot must carry seller standing.
 *
 * The filter sheet counts the `/feed/home` snapshot. Until the feed decorated
 * sellers with a rating, any "seller rating" floor made the sheet preview read
 * **0 matches** while the applied `/listings` page returned the real rated rows —
 * a truthful-looking number that was simply false.
 *
 * The backend now projects the standing in the same batched identity read that
 * already decorates seller id/username/avatar, using the same shared
 * published-review aggregate as every other card surface. This test proves the
 * CLIENT half: a feed row carrying that block maps through the ordinary listing
 * mapper into `Listing.seller.rating` / `reviewCount`, which is what the local
 * predicate and the count hook read.
 */
import { describe, expect, it } from 'vitest';
import { mapBackendListings } from '../services/listingMapper';

const baseRow = {
  id: 'feed-listing-1',
  sellerId: 'seller-1',
  title: 'Wool overcoat',
  description: 'Heavy wool, good condition',
  priceGbp: 64,
  imageUrl: null,
  images: [],
  status: 'active',
  category: 'women',
  brand: null,
  size: 'M',
  condition: 'good',
  originalPriceGbp: null,
  createdAt: '2026-10-01T10:00:00.000Z',
};

describe('feed snapshot seller standing', () => {
  it('maps a decorated seller rating onto the listing', () => {
    const [listing] = mapBackendListings([
      {
        ...baseRow,
        seller: {
          id: 'seller-1',
          username: 'coats_and_co',
          avatar: null,
          rating: 4.8,
          reviewCount: 37,
        },
      },
    ]);

    expect(listing.seller?.rating).toBe(4.8);
    expect(listing.seller?.reviewCount).toBe(37);
  });

  it('keeps an unrated seller unrated — never a fabricated zero', () => {
    const [listing] = mapBackendListings([
      {
        ...baseRow,
        seller: { id: 'seller-1', username: 'new_seller', avatar: null, rating: null, reviewCount: 0 },
      },
    ]);

    // A 0.0 here would read as a terrible seller; null means "unknown", which is
    // exactly what the fail-closed local predicate needs.
    expect(listing.seller?.rating).toBeNull();
    expect(listing.seller?.reviewCount).toBe(0);
  });
});
