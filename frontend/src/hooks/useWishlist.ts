import { useCallback, useEffect } from 'react';
import { useStore, type WishlistChangeResult } from '../store/useStore';

/** Hydrate the account-scoped store through its own merge-safe action. */
export function useWishlist(): string[] {
  const wishlist = useStore((state) => state.wishlist);
  const hydrateWishlist = useStore((state) => state.hydrateWishlist);
  const currentUserId = useStore((state) => state.currentUser?.id ?? null);
  const isAuthenticated = useStore((state) => state.isAuthenticated);

  useEffect(() => {
    if (!isAuthenticated || !currentUserId) return;
    void hydrateWishlist().catch(() => undefined);
  }, [hydrateWishlist, currentUserId, isAuthenticated]);

  return wishlist;
}

export function useIsWishlisted(listingId: string): boolean {
  return useStore((state) => state.isWishlisted(listingId));
}

/** Compatibility helper for callers that need a stable per-listing action. */
export function useToggleWishlist(listingId: string): () => Promise<WishlistChangeResult> {
  const toggleWishlist = useStore((state) => state.toggleWishlist);
  return useCallback(() => toggleWishlist(listingId), [listingId, toggleWishlist]);
}
