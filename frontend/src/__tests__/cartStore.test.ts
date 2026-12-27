/**
 * Cart store slice — the local-first bag.
 *
 * Pins the bag's store behaviour: add files a display-essential snapshot, a
 * repeat add never duplicates a unique listing, remove/clear empty it, and
 * isInCart tracks membership. The bag is device-local (no backend), so these
 * are pure synchronous assertions on the store — no API mocks required.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { useStore } from '../store/useStore';
import type { Listing } from '../services/listingsApi';

function listing(overrides: Partial<Listing> = {}): Listing {
  return {
    id: 'l1',
    title: 'Vintage jacket',
    brand: null,
    size: null,
    condition: null,
    price: 25,
    images: ['https://img/1.jpg'],
    likes: 0,
    sellerId: 's1',
    category: null,
    description: null,
    ...overrides,
  } as Listing;
}

describe('cart store slice', () => {
  beforeEach(() => {
    useStore.getState().clearCart();
  });

  it('adds a display-essential snapshot', () => {
    useStore.getState().addToCart(listing({
      id: 'l1', title: 'Jacket', price: 40, brand: 'Nike', size: 'M',
      images: ['a.jpg'], sellerId: 's9', quantityAvailable: 1,
    }));
    const items = useStore.getState().cartItems;
    expect(items).toHaveLength(1);
    expect(items[0].listingId).toBe('l1');
    expect(items[0].title).toBe('Jacket');
    expect(items[0].priceGbp).toBe(40);
    expect(items[0].brand).toBe('Nike');
    expect(items[0].size).toBe('M');
    expect(items[0].imageUri).toBe('a.jpg');
    expect(items[0].sellerId).toBe('s9');
    expect(items[0].quantityAvailable).toBe(1);
    expect(typeof items[0].addedAt).toBe('string');
  });

  it('is idempotent — a repeat add never duplicates a unique listing', () => {
    useStore.getState().addToCart(listing({ id: 'dup' }));
    useStore.getState().addToCart(listing({ id: 'dup', price: 99 }));
    expect(useStore.getState().cartItems).toHaveLength(1);
    // The first add stands — a replay never overwrites the bagged snapshot.
    expect(useStore.getState().cartItems[0].priceGbp).toBe(25);
  });

  it('removes a single item and keeps the rest', () => {
    useStore.getState().addToCart(listing({ id: 'a' }));
    useStore.getState().addToCart(listing({ id: 'b' }));
    useStore.getState().removeFromCart('a');
    expect(useStore.getState().cartItems.map((i) => i.listingId)).toEqual(['b']);
    expect(useStore.getState().isInCart('a')).toBe(false);
    expect(useStore.getState().isInCart('b')).toBe(true);
  });

  it('clears the whole bag', () => {
    useStore.getState().addToCart(listing({ id: 'a' }));
    useStore.getState().addToCart(listing({ id: 'b' }));
    useStore.getState().clearCart();
    expect(useStore.getState().cartItems).toHaveLength(0);
  });

  it('handles a sparse payload without throwing (defensive defaults)', () => {
    // The PDP gate only offers add-to-cart for priced listings, so this is a
    // robustness pin: a sparse row must not crash the bag.
    useStore.getState().addToCart(listing({ id: 'n', price: null, images: [] }));
    const item = useStore.getState().cartItems[0];
    expect(item.priceGbp).toBe(0);
    expect(item.imageUri).toBeNull();
  });
});
