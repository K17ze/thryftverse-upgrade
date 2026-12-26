/**
 * PRODUCT-01 — Shared social state for the unified product-detail shell.
 *
 * Gives all three listing families one consistent source of truth for
 * like/wishlist, save-to-collection and share, with optimistic update +
 * rollback semantics. Auction watchlist is intentionally NOT handled here —
 * it remains an auction-specific action because it controls participation /
 * notifications, not social saving.
 *
 * The account-scoped store owns optimistic membership, server revisions,
 * and recovery for pending wishlist changes.
 */
import { useCallback, useState } from 'react';
import { useStore } from '../../store/useStore';
import { useToast } from '../../context/ToastContext';
import { useHaptic } from '../../hooks/useHaptic';
import { useWishlist } from '../../hooks/useWishlist';
import { showWishlistChangeOutcome } from './wishlistFeedback';
import type { ProductDetailViewModel } from './productDetailViewModel';

export interface ProductSocialState {
  isLiked: boolean;
  isSavedToCollection: boolean;
  collectionModalVisible: boolean;
  shareVisible: boolean;
  openCollectionPicker: () => void;
  closeCollectionPicker: () => void;
  toggleLike: () => void;
  openShare: () => void;
  closeShare: () => void;
}

/**
 * Wishlist and collection membership belong to the underlying listing.
 * Sharing stays on the auction or asset route that opened the sheet.
 */
export function useProductSocialState(
  vm: ProductDetailViewModel | null,
  options?: {
    onLikeAnalytics?: () => void;
    onShareAnalytics?: () => void;
  }
): ProductSocialState {
  const { show } = useToast();
  const haptic = useHaptic();
  const wishlist = useWishlist();

  const listingId = vm?.underlyingListingId ?? '';
  const isLiked = wishlist.includes(listingId);
  const toggleWishlist = useStore((state) => state.toggleWishlist);
  // Pinterest `pin_unsaved` grammar (OBSERVED via REA): the unsave toast
  // carries an Undo action that re-adds through the explicit set path.
  const setWishlisted = useStore((state) => state.setWishlisted);
  const isSavedToCollection = useStore(state => !!listingId && state.isItemSavedAnywhere(listingId));

  const [collectionItemId, setCollectionItemId] = useState<string | null>(null);
  const [shareVisible, setShareVisible] = useState(false);

  const toggleLike = useCallback(async () => {
    if (!vm || !listingId) return;
    const wasLiked = isLiked;
    // Directional haptic — 'like' pattern on save, light tap on unsave.
    if (wasLiked) haptic.light(); else haptic.patterns.like();
    try {
      const result = await toggleWishlist(listingId);
      if (result.state === 'confirmed') {
        options?.onLikeAnalytics?.();
      }
      // The removal direction carries Undo — the re-add goes through the
      // explicit set path (never a blind toggle), and its own honest outcome
      // is what the undo shows. Save direction keeps today's behaviour.
      showWishlistChangeOutcome(show, result, wasLiked ? {
        onUndo: () => {
          void setWishlisted(listingId, true)
            .then((undoResult) => { showWishlistChangeOutcome(show, undoResult); })
            .catch(() => {
              haptic.error();
              show('Could not update wishlist. Check the wishlist before trying again.', 'error');
            });
        },
      } : undefined);
    } catch {
      haptic.error();
      show('Could not update wishlist. Check the wishlist before trying again.', 'error');
    }
  }, [vm, listingId, isLiked, toggleWishlist, setWishlisted, haptic, show, options]);

  const openCollectionPicker = useCallback(() => {
    if (!listingId) return;
    haptic.light();
    setCollectionItemId(listingId);
  }, [listingId, haptic]);

  const closeCollectionPicker = useCallback(() => {
    setCollectionItemId(null);
  }, []);

  const openShare = useCallback(() => {
    if (!vm) return;
    setShareVisible(true);
    options?.onShareAnalytics?.();
  }, [vm, options]);

  const closeShare = useCallback(() => {
    setShareVisible(false);
  }, []);

  return {
    isLiked,
    isSavedToCollection,
    collectionModalVisible: collectionItemId === listingId,
    shareVisible,
    openCollectionPicker,
    closeCollectionPicker,
    toggleLike,
    openShare,
    closeShare,
  };
}
