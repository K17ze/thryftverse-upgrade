import { describe, expect, it } from 'vitest';
import type { Listing } from '../domain';
import { synthesizeListingIdentity } from '../presentation/homeDiscoveryViewModel';

const listing: Listing = {
  id: 'listing-1', sellerId: 'seller-1', title: '', brand: null,
  category: 'watches', size: null, condition: 'Good', price: 20,
  images: [], likes: 0, description: '',
};

describe('discovery listing identity', () => {
  it.each([
    ['Rolex', 'Vintage Rolex Datejust 36', 'Vintage Rolex Datejust 36'],
    ['Ralph Lauren', 'Polo Ralph Lauren Harrington', 'Polo Ralph Lauren Harrington'],
    ['Yves Saint Laurent', 'Yves Saint Laurent Sweater', 'Yves Saint Laurent Sweater'],
    ['Nike', 'Vintage NIKE — Air Max', 'Vintage NIKE — Air Max'],
    ['Gap', 'Gaping neckline jumper', 'Gap Gaping neckline jumper'],
    ['H&M', 'Vintage H&M knit', 'Vintage H&M knit'],
    ['Acne Studios', 'Acne   Studios wool scarf', 'Acne   Studios wool scarf'],
    ['Rolex', 'Rolex', 'Rolex Watch'],
    ['Rolex', 'Untitled', 'Rolex Watch'],
    [null, 'Vintage leather bag', 'Vintage leather bag'],
  ])('keeps an unambiguous identity for %s / %s', (brand, title, expected) => {
    expect(synthesizeListingIdentity({ ...listing, brand, title }).primary).toBe(expected);
  });
});
