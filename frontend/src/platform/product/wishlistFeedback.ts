import type { WishlistChangeResult } from '../../store/useStore';
import type { ToastType } from '../../context/ToastContext';
import { namespaceT } from '../../i18n/i18n';

type ShowToast = (message: string, type?: ToastType) => void;

/** Keep wishlist feedback aligned with the store's persistence outcome. */
export function showWishlistChangeOutcome(show: ShowToast, result: WishlistChangeResult): void {
  const t = namespaceT('closet');
  switch (result.state) {
    case 'confirmed':
      show(t(result.present ? 'toasts.addedWishlist' : 'toasts.removedWishlist'), 'success');
      break;
    case 'pending':
      show(t('toasts.wishlistPending'), 'info');
      break;
    case 'conflict':
      show(t('toasts.wishlistConflict'), 'info');
      break;
    case 'local':
      show(t(result.present ? 'toasts.wishlistAddedLocally' : 'toasts.wishlistRemovedLocally'), 'info');
      break;
    case 'unavailable':
      show(t('toasts.wishlistUnavailable'), 'error');
      break;
    case 'superseded':
      break;
  }
}
