import type { WishlistChangeResult } from '../../store/useStore';
import type { ToastOptions, ToastType } from '../../context/ToastContext';
import { namespaceT } from '../../i18n/i18n';

type ShowToast = (message: string, type?: ToastType, options?: ToastOptions) => void;

/** Keep wishlist feedback aligned with the store's persistence outcome.
 *
 *  `options.onUndo` (Pinterest `pin_unsaved` / `one_tap_unsave_pin` grammar,
 *  OBSERVED string keys in the 14.43.0 resource table) attaches an Undo action
 *  to the REMOVAL toast — one quiet CTA, the toast's own 5.6s action window.
 *  Only the two honest removal states carry it: a confirmed removal and a
 *  device-local removal. Every other state keeps today's exact behaviour, and
 *  callers that pass no `onUndo` are byte-identical to before. */
export function showWishlistChangeOutcome(
  show: ShowToast,
  result: WishlistChangeResult,
  options?: { onUndo?: () => void },
): void {
  const t = namespaceT('closet');
  const undoAction = options?.onUndo
    ? { label: t('toasts.undo'), onPress: options.onUndo }
    : undefined;
  switch (result.state) {
    case 'confirmed':
      // No-undo calls stay byte-identical to the historical two-argument form
      // (the pinned test asserts exact call shape).
      if (result.present) {
        show(t('toasts.addedWishlist'), 'success');
      } else if (undoAction) {
        show(t('toasts.removedWishlist'), 'success', { action: undoAction });
      } else {
        show(t('toasts.removedWishlist'), 'success');
      }
      break;
    case 'pending':
      show(t('toasts.wishlistPending'), 'info');
      break;
    case 'conflict':
      show(t('toasts.wishlistConflict'), 'info');
      break;
    case 'local':
      if (result.present) {
        show(t('toasts.wishlistAddedLocally'), 'info');
      } else if (undoAction) {
        show(t('toasts.wishlistRemovedLocally'), 'info', { action: undoAction });
      } else {
        show(t('toasts.wishlistRemovedLocally'), 'info');
      }
      break;
    case 'unavailable':
      show(t('toasts.wishlistUnavailable'), 'error');
      break;
    case 'superseded':
      break;
  }
}
