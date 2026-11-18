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
 * Wishlist membership is keyed by the underlying listing shared by feeds
 * and product detail. Collection and sharing flows use the family object ID.
 */
export function useProductSocialState(
  vm: ProductDetailViewModel | null,
  options?: {
    onLikeAnalytics?: () => void;
    onShareAnalytics?: () => void;
  }
): ProductSocialState {
  const isItemSavedAnywhere = useStore((s) => s.isItemSavedAnywhere);
  const { show } = useToast();
  const haptic = useHaptic();
  const wishlist = useWishlist();

  const objectId = vm?.objectId ?? '';
  const listingId = vm?.underlyingListingId ?? '';
  const isLiked = wishlist.includes(listingId);
  const toggleWishlist = useStore((state) => state.toggleWishlist);

  const [collectionModalVisible, setCollectionModalVisible] = useState(false);
  const [shareVisible, setShareVisible] = useState(false);

  const isSavedToCollection = vm ? isItemSavedAnywhere(objectId) : false;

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
      showWishlistChangeOutcome(show, result);
    } catch {
      haptic.error();
      show('Could not update wishlist. Check the wishlist before trying again.', 'error');
    }
  }, [vm, listingId, isLiked, toggleWishlist, haptic, show, options]);

  const openCollectionPicker = useCallback(() => {
    if (!vm || !objectId) return;
    haptic.light();
    setCollectionModalVisible(true);
  }, [vm, objectId, haptic]);

  const closeCollectionPicker = useCallback(() => {
    setCollectionModalVisible(false);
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
    collectionModalVisible,
    shareVisible,
    openCollectionPicker,
    closeCollectionPicker,
    toggleLike,
    openShare,
    closeShare,
  };
}
