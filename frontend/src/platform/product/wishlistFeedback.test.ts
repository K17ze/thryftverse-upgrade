import { describe, expect, it, vi } from 'vitest';
import { showWishlistChangeOutcome } from './wishlistFeedback';

describe('showWishlistChangeOutcome', () => {
  it.each([
    [{ state: 'confirmed', present: true }, 'Added to wishlist', 'success'],
    [{ state: 'confirmed', present: false }, 'Removed from wishlist', 'success'],
    [
      { state: 'pending', present: true },
      'Wishlist change is waiting to sync. Check your wishlist to confirm.',
      'info',
    ],
    [
      { state: 'conflict', present: false },
      'Wishlist changed elsewhere. Review it before making another change.',
      'info',
    ],
    [{ state: 'local', present: true }, 'Saved on this device only.', 'info'],
    [{ state: 'unavailable', present: true }, 'This item is no longer available to save.', 'error'],
  ] as const)('communicates %s honestly', (result, message, type) => {
    const show = vi.fn();
    showWishlistChangeOutcome(show, result);
    expect(show).toHaveBeenCalledExactlyOnceWith(message, type);
  });

  it('does not show a stale result for a superseded wishlist intent', () => {
    const show = vi.fn();
    showWishlistChangeOutcome(show, { state: 'superseded', present: true });
    expect(show).not.toHaveBeenCalled();
  });
});
