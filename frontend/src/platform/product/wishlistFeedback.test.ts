import { describe, expect, it, vi } from 'vitest';
import { showWishlistChangeOutcome } from './wishlistFeedback';

describe('showWishlistChangeOutcome', () => {
  it.each([
    [{ state: 'confirmed', present: true }, 'Added to your wishlist.', 'success'],
    [{ state: 'confirmed', present: false }, 'Removed from your wishlist.', 'success'],
    [
      { state: 'pending', present: true },
      'Wishlist change is waiting to sync. Check your wishlist to confirm.',
      'info',
    ],
    [
      { state: 'conflict', present: false },
      'Wishlist changed elsewhere. Review it in your wishlist.',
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

  // Pinterest `pin_unsaved` grammar (OBSERVED via REA): the removal toast
  // carries an Undo action — but only for the honest removal states, and only
  // when the caller supplies the re-add handler.
  describe('undo on unsave (Pinterest pin_unsaved grammar)', () => {
    it('a confirmed removal carries the Undo action when an onUndo is supplied', () => {
      const show = vi.fn();
      const onUndo = vi.fn();
      showWishlistChangeOutcome(show, { state: 'confirmed', present: false }, { onUndo });
      expect(show).toHaveBeenCalledExactlyOnceWith('Removed from your wishlist.', 'success', {
        action: { label: 'Undo', onPress: onUndo },
      });
    });

    it('a device-local removal carries the Undo action too', () => {
      const show = vi.fn();
      const onUndo = vi.fn();
      showWishlistChangeOutcome(show, { state: 'local', present: false }, { onUndo });
      expect(show).toHaveBeenCalledExactlyOnceWith('Removed on this device only.', 'info', {
        action: { label: 'Undo', onPress: onUndo },
      });
    });

    it.each([
      [{ state: 'confirmed', present: true }, 'a save is never undone'],
      [{ state: 'pending', present: false }, 'a pending write has no honest undo target'],
      [{ state: 'conflict', present: false }, 'a conflict points at the wishlist, not an undo'],
      [{ state: 'unavailable', present: false }, 'an unavailable item cannot be re-added blindly'],
    ] as const)('never carries Undo for %s', (result, _note) => {
      const show = vi.fn();
      showWishlistChangeOutcome(show, result, { onUndo: vi.fn() });
      const call = show.mock.calls[0];
      expect(call[2]).toBeUndefined();
    });

    it('keeps the historical two-argument shape when no onUndo is supplied', () => {
      const show = vi.fn();
      showWishlistChangeOutcome(show, { state: 'confirmed', present: false });
      expect(show).toHaveBeenCalledExactlyOnceWith('Removed from your wishlist.', 'success');
    });
  });
});
