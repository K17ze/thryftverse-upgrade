import { useCallback, useEffect, useState } from 'react';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../../navigation/types';
import type { Listing } from '../../services/listingsApi';
import type { SellerTrustSummary } from '../../platform/product';
import { useStore } from '../../store/useStore';
import { useToast } from '../../context/ToastContext';
import { useHaptic } from '../useHaptic';
import { useSignupWall } from '../useSignupWall';
import { createDmConversationOnApi } from '../../services/chatApi';
import { trackListingInteraction } from '../../services/listingsApi';
import { enablePriceAlert, disablePriceAlert, getPriceAlertStatus } from '../../services/priceAlertsApi';
import { ProductAnalytics } from '../../platform/product';
import { track } from '../../analytics/track';
import { openProfile } from '../../navigation/openProfile';

type ItemDetailNav = NativeStackNavigationProp<RootStackParamList>;

export interface ItemDetailActionsContext {
  /** The resolved listing (null while loading). Actions no-op when null. */
  listing: Listing | null;
  /** The route param this screen is displaying. When the listing query is
   *  serving keepPreviousData during an itemId swap, `listing.id` is the
   *  PREVIOUS item — every mutating/navigating action must no-op until the
   *  resolved listing matches the route again. */
  expectedItemId?: string;
  /** Resolved seller trust summary. */
  seller: SellerTrustSummary | null;
  /** Current user id (for owner checks + profile navigation). */
  currentUserId: string | undefined;
  /** Navigation prop from the screen. */
  navigation: ItemDetailNav;
}

export interface ItemDetailActionsResult {
  /** Whether the listing is wishlisted. */
  isFav: boolean;
  /** Whether the listing is saved to any collection. */
  isSavedToCollection: boolean;
  /** Toggle the wishlist (fav) state with auth wall + analytics. */
  handleToggleFav: () => void;
  /**
   * Double-tap gesture: heavy haptic + optimistic fav.
   * Returns true when the save state is genuinely on afterwards (save
   * applied or already saved) — the caller runs the heart animation only
   * then. Returns false when the auth wall intercepted the action (or no
   * item is loaded) so no celebration fires for a blocked save.
   */
  handleDoubleTap: () => boolean;
  /** Open the share sheet + fire share analytics. */
  handleShare: () => void;
  /** Whether the share sheet is visible (owned by the hook). */
  shareVisible: boolean;
  /** Close the share sheet. */
  closeShare: () => void;
  /** Navigate to the seller profile. */
  handleViewSeller: () => void;
  /** Start a DM conversation with the seller, then navigate to Chat. */
  handleMessageSeller: () => Promise<void>;
  /** Enquire (brokered tier) — open a DM with the seller. */
  handleEnquire: () => Promise<void>;
  /** Request viewing (brokered tier) — open a DM with the seller. */
  handleRequestViewing: () => Promise<void>;
  /** True while a DM conversation is being resolved. */
  isResolvingConversation: boolean;
  /** Toggle the price-drop alert for this listing. */
  handleTogglePriceAlert: () => Promise<void>;
  /** Current price-alert enabled state. */
  priceAlertEnabled: boolean;
  /** True while the price-alert toggle is in flight. */
  priceAlertLoading: boolean;
}

/**
 * Owns the action orchestration for the item detail screen: share, save /
 * wishlist, report, navigate-to-seller, message-seller, buy-now, make-offer,
 * and the price-drop alert toggle. Each action wires the auth wall, haptics,
 * analytics and toast feedback so the screen only has to bind handlers to
 * its visual affordances.
 */
export function useItemDetailActions(
  ctx: ItemDetailActionsContext,
): ItemDetailActionsResult {
  const { listing: item, expectedItemId, seller, currentUserId, navigation } = ctx;

  // True when the rendered listing is the one the route asked for. False
  // only while a placeholder (previous listing) is being served during a
  // param swap — acting on it would save/message/checkout the wrong item.
  const listingIsCurrent = !expectedItemId || item?.id === expectedItemId;

  const isFav = useStore((state) => state.isWishlisted(item?.id ?? ''));
  const toggleFav = useStore((state) => state.toggleWishlist);
  const isItemSavedAnywhere = useStore((state) => state.isItemSavedAnywhere);
  const upsertConversation = useStore((state) => state.upsertConversation);
  const { show } = useToast();
  const haptic = useHaptic();
  const { requireAuth } = useSignupWall();

  const [isResolvingConversation, setIsResolvingConversation] = useState(false);
  const [priceAlertEnabled, setPriceAlertEnabled] = useState(false);
  const [priceAlertLoading, setPriceAlertLoading] = useState(false);
  const [shareVisible, setShareVisible] = useState(false);

  // Fetch initial price-alert status from the backend. Default to off if
  // the endpoint is unavailable.
  useEffect(() => {
    if (!item?.id) return;
    let cancelled = false;
    getPriceAlertStatus(item.id)
      .then((enabled) => { if (!cancelled) setPriceAlertEnabled(enabled); })
      .catch(() => { /* endpoint may not exist yet — default to off */ });
    return () => { cancelled = true; };
  }, [item?.id]);

  const handleToggleFav = useCallback(() => {
    if (!item || !listingIsCurrent) return;
    if (!requireAuth('save_item')) return;
    toggleFav(item.id);
    ProductAnalytics.itemSave(item.id);
    track('item_favorited', { listing_id: item.id, action: isFav ? 'unsave' : 'save' });
    if (!isFav) {
      // The engagement 'like' is recorded inside toggleWishlist with a
      // deterministic key — no duplicate call here.
      show('Added to wishlist', 'success');
    }
  }, [item, listingIsCurrent, requireAuth, toggleFav, isFav, show]);

  const handleDoubleTap = useCallback((): boolean => {
    if (!item || !listingIsCurrent) return false;
    // Already saved — the heart state is truthful, allow the animation.
    if (isFav) return true;
    if (!requireAuth('save_item')) return false;
    // 'like' pattern fires only on a committed save — never on a
    // rejected/auth-walled double-tap.
    haptic.patterns.like();
    toggleFav(item.id);
    show('Added to wishlist', 'success');
    return true;
  }, [haptic, item, listingIsCurrent, isFav, requireAuth, toggleFav, show]);

  const handleShare = useCallback(() => {
    if (!listingIsCurrent) return;
    setShareVisible(true);
    if (item) {
      ProductAnalytics.itemShare(item.id);
      trackListingInteraction(item.id, 'share').catch(() => {});
    }
  }, [item, listingIsCurrent]);

  const closeShare = useCallback(() => {
    setShareVisible(false);
  }, []);

  // Seller identity for navigation/messaging resolves from the trust
  // summary when present, but the listing's own sellerId/seller.id are
  // equally authoritative — a missing username must not turn "View
  // seller" and "Message" into silent dead ends.
  const resolveSellerId = useCallback((): string | null => {
    return seller?.id ?? item?.sellerId ?? item?.seller?.id ?? null;
  }, [seller?.id, item?.sellerId, item?.seller?.id]);

  const handleViewSeller = useCallback(() => {
    const sellerId = resolveSellerId();
    if (!item || !sellerId || !listingIsCurrent) return;
    ProductAnalytics.sellerProfileOpen(item.id, sellerId);
    openProfile(navigation, sellerId, currentUserId);
  }, [item, listingIsCurrent, resolveSellerId, navigation, currentUserId]);

  const handleMessageSeller = useCallback(async () => {
    const sellerId = resolveSellerId();
    if (!item || !sellerId || !listingIsCurrent) return;
    if (!requireAuth('message_seller')) return;
    if (isResolvingConversation) return;
    ProductAnalytics.sellerMessageStart(item.id);
    setIsResolvingConversation(true);
    try {
      const conversation = await createDmConversationOnApi({
        recipientUserId: sellerId,
        itemId: item.id,
      });
      upsertConversation(conversation);
      navigation.navigate('Chat', {
        conversationId: conversation.id,
        partnerUserId: sellerId,
      });
    } catch {
      show('Could not start conversation. Try again.', 'error');
    } finally {
      setIsResolvingConversation(false);
    }
  }, [item, listingIsCurrent, resolveSellerId, requireAuth, isResolvingConversation, upsertConversation, navigation, show]);

  // Shared helper for the brokered-tier dock actions (enquire / request
  // viewing). Both open a DM conversation with the seller using the
  // listing's sellerId, following the same createDmConversationOnApi →
  // Chat navigation pattern as handleMessageSeller.
  const startSellerConversation = useCallback(async (sellerId: string) => {
    if (!item || !listingIsCurrent) return;
    if (!requireAuth('message_seller')) return;
    if (isResolvingConversation) return;
    ProductAnalytics.sellerMessageStart(item.id);
    setIsResolvingConversation(true);
    try {
      const conversation = await createDmConversationOnApi({
        recipientUserId: sellerId,
        itemId: item.id,
      });
      upsertConversation(conversation);
      haptic.light();
      navigation.navigate('Chat', {
        conversationId: conversation.id,
        partnerUserId: sellerId,
      });
    } catch {
      show('Could not start conversation. Try again.', 'error');
    } finally {
      setIsResolvingConversation(false);
    }
  }, [item, listingIsCurrent, requireAuth, isResolvingConversation, upsertConversation, haptic, navigation, show]);

  const handleEnquire = useCallback(async () => {
    const sellerId = resolveSellerId();
    if (!sellerId) return;
    await startSellerConversation(sellerId);
  }, [resolveSellerId, startSellerConversation]);

  const handleRequestViewing = useCallback(async () => {
    const sellerId = resolveSellerId();
    if (!sellerId) return;
    await startSellerConversation(sellerId);
  }, [resolveSellerId, startSellerConversation]);

  const handleTogglePriceAlert = useCallback(async () => {
    if (!item?.id || !listingIsCurrent || priceAlertLoading) return;
    // Price alerts are a per-user subscription — the auth wall must gate
    // the toggle before any local state or backend call, same as saving.
    if (!requireAuth('save_item')) return;
    const next = !priceAlertEnabled;
    setPriceAlertLoading(true);
    setPriceAlertEnabled(next);
    try {
      if (next) {
        await enablePriceAlert(item.id);
        show('Price drop alerts enabled for this item', 'success');
      } else {
        await disablePriceAlert(item.id);
        show('Price drop alerts disabled', 'info');
      }
    } catch {
      setPriceAlertEnabled(!next);
      show('Could not update price alert. Try again.', 'error');
    } finally {
      setPriceAlertLoading(false);
    }
  }, [item?.id, listingIsCurrent, priceAlertEnabled, priceAlertLoading, requireAuth, show]);

  return {
    isFav,
    isSavedToCollection: item ? isItemSavedAnywhere(item.id) : false,
    handleToggleFav,
    handleDoubleTap,
    handleShare,
    shareVisible,
    closeShare,
    handleViewSeller,
    handleMessageSeller,
    handleEnquire,
    handleRequestViewing,
    isResolvingConversation,
    handleTogglePriceAlert,
    priceAlertEnabled,
    priceAlertLoading,
  };
}
