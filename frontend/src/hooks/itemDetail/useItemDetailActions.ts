import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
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
import { getPriceAlertPendingWriteState, usePriceAlertPendingWriteState } from '../../services/priceAlertsApi';
import { showWishlistChangeOutcome } from '../../platform/product/wishlistFeedback';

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
  priceAlertStatusKnown: boolean;
  /** True while the price-alert toggle is in flight. */
  priceAlertLoading: boolean;
  /** Status is unresolved after a load or write could not be confirmed. */
  priceAlertError: boolean;
  priceAlertQueued: boolean;
  priceAlertDeadLetter: boolean;
  priceAlertUnknown: boolean;
  /** Retry the authoritative status lookup for this listing. */
  retryPriceAlertStatus: () => void;
  openPriceAlertSyncRecovery: () => void;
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
  const setWishlisted = useStore((state) => state.setWishlisted);
  const isItemSavedAnywhere = useStore((state) => state.isItemSavedAnywhere);
  const upsertConversation = useStore((state) => state.upsertConversation);
  const { show } = useToast();
  const haptic = useHaptic();
  const { requireAuth } = useSignupWall();

  const [isResolvingConversation, setIsResolvingConversation] = useState(false);
  const alertScope = item?.id && listingIsCurrent && currentUserId ? `${currentUserId}:${item.id}` : null;
  const alertCache = useRef(new Map<string, boolean>());
  const alertRequestGeneration = useRef(0);
  const alertStatusGeneration = useRef(0);
  const alertScopeEpoch = useRef(0);
  const activeAlertScope = useRef(alertScope);
  const alertMutationLocks = useRef(new Set<string>());
  const alertMounted = useRef(false);
  useLayoutEffect(() => {
    if (activeAlertScope.current !== alertScope) {
      activeAlertScope.current = alertScope;
      alertScopeEpoch.current += 1;
      alertRequestGeneration.current += 1;
      alertStatusGeneration.current += 1;
    }
  }, [alertScope]);
  const [alertState, setAlertState] = useState<{
    scope: string | null;
    enabled: boolean | null;
    loading: boolean;
    error: boolean;
    queued: boolean;
    deadLetter: boolean;
    unknownTarget: boolean | null;
  }>({ scope: null, enabled: null, loading: false, error: false, queued: false, deadLetter: false, unknownTarget: null });
  const alertStateRef = useRef(alertState);
  useLayoutEffect(() => {
    alertStateRef.current = alertState;
  }, [alertState]);
  const pendingAlertWrite = usePriceAlertPendingWriteState(item?.id, currentUserId);
  const hasQueuedAlertWrite = pendingAlertWrite.queued || pendingAlertWrite.deadLetter;
  const currentAlertEnabled = alertState.scope === alertScope
    ? alertState.enabled
    : alertScope ? alertCache.current.get(alertScope) ?? null : null;
  const priceAlertEnabled = currentAlertEnabled === true;
  const priceAlertLoading = alertState.scope === alertScope
    ? alertState.loading || pendingAlertWrite.queued
    : Boolean(alertScope) || pendingAlertWrite.queued;
  const priceAlertError = alertState.scope === alertScope && alertState.error;
  const [shareVisible, setShareVisible] = useState(false);

  // Keep status bound to both listing and account. A status request that
  // resolves after either changes must never replace the active switch state.
  useEffect(() => {
    alertMounted.current = true;
    return () => {
      alertMounted.current = false;
      alertStatusGeneration.current += 1;
      alertRequestGeneration.current += 1;
    };
  }, []);

  useEffect(() => {
    const generation = ++alertStatusGeneration.current;
    const epoch = alertScopeEpoch.current;
    if (!alertScope || !item?.id || !currentUserId) return;
    const cached = alertCache.current.get(alertScope) ?? null;
    const currentState = alertStateRef.current;
    const prior = currentState.scope === alertScope ? currentState : null;
    if (hasQueuedAlertWrite) {
      setAlertState({ scope: alertScope, enabled: prior?.enabled ?? cached, loading: false, error: true, queued: pendingAlertWrite.queued, deadLetter: pendingAlertWrite.deadLetter, unknownTarget: prior?.unknownTarget ?? null });
      return;
    }
    setAlertState({ scope: alertScope, enabled: prior?.enabled ?? cached, loading: true, error: false, queued: false, deadLetter: false, unknownTarget: prior?.unknownTarget ?? null });
    let cancelled = false;
    getPriceAlertStatus(item.id)
      .then((enabled) => {
        if (cancelled || generation !== alertStatusGeneration.current || epoch !== alertScopeEpoch.current || activeAlertScope.current !== alertScope || !alertMounted.current) return;
        alertCache.current.set(alertScope, enabled);
        const pendingTarget = prior?.unknownTarget ?? (prior?.queued ? prior.enabled : null);
        const remainsUnknown = pendingTarget !== null && pendingTarget !== enabled && prior?.queued !== true;
        setAlertState({ scope: alertScope, enabled, loading: false, error: remainsUnknown, queued: false, deadLetter: false, unknownTarget: remainsUnknown ? pendingTarget : null });
      })
      .catch(() => {
        if (cancelled || generation !== alertStatusGeneration.current || epoch !== alertScopeEpoch.current || activeAlertScope.current !== alertScope || !alertMounted.current) return;
        setAlertState({ scope: alertScope, enabled: prior?.enabled ?? cached, loading: false, error: true, queued: prior?.queued ?? false, deadLetter: prior?.deadLetter ?? false, unknownTarget: prior?.unknownTarget ?? null });
      });
    return () => { cancelled = true; };
  }, [alertScope, item?.id, currentUserId, hasQueuedAlertWrite, pendingAlertWrite.queued, pendingAlertWrite.deadLetter]);

  const retryPriceAlertStatus = useCallback(() => {
    if (!item?.id || !alertScope || hasQueuedAlertWrite) return;
    const generation = ++alertStatusGeneration.current;
    const epoch = alertScopeEpoch.current;
    const scope = alertScope;
    const beforeRetry = alertStateRef.current.scope === scope ? alertStateRef.current : null;
    setAlertState({
      scope,
      enabled: beforeRetry?.enabled ?? alertCache.current.get(scope) ?? null,
      loading: true,
      error: false,
      queued: false,
      deadLetter: false,
      unknownTarget: beforeRetry?.unknownTarget ?? null,
    });
    getPriceAlertStatus(item.id).then((enabled) => {
      if (!alertMounted.current || generation !== alertStatusGeneration.current || epoch !== alertScopeEpoch.current || activeAlertScope.current !== scope) return;
      alertCache.current.set(scope, enabled);
      const prior = beforeRetry;
      const remainsUnknown = prior?.unknownTarget !== null && prior?.unknownTarget !== undefined && prior.unknownTarget !== enabled;
      setAlertState({ scope, enabled, loading: false, error: remainsUnknown, queued: false, deadLetter: false, unknownTarget: remainsUnknown ? prior!.unknownTarget : null });
    }).catch(() => {
      if (!alertMounted.current || generation !== alertStatusGeneration.current || epoch !== alertScopeEpoch.current || activeAlertScope.current !== scope) return;
      setAlertState((current) => ({ ...current, scope, loading: false, error: true, queued: false, deadLetter: false }));
    });
  }, [item?.id, alertScope, hasQueuedAlertWrite]);
  const openPriceAlertSyncRecovery = useCallback(() => {
    navigation.navigate('Settings');
  }, [navigation]);

  const handleToggleFav = useCallback(async () => {
    if (!item || !listingIsCurrent) return;
    if (!requireAuth('save_item')) return;
    ProductAnalytics.itemSave(item.id);
    track('item_favorited', { listing_id: item.id, action: isFav ? 'unsave' : 'save' });
    try {
      const result = await toggleFav(item.id);
      // Pinterest `pin_unsaved` grammar (OBSERVED via REA): an unsave carries
      // an Undo action — the removal toast's CTA re-adds through the same
      // mutation path, so its own honest outcome (confirmed/pending/conflict)
      // is what the undo shows. Save direction and non-removal outcomes are
      // untouched.
      const wasFav = isFav;
      showWishlistChangeOutcome(show, result, wasFav ? {
        onUndo: () => {
          void setWishlisted(item.id, true)
            .then((undoResult) => { showWishlistChangeOutcome(show, undoResult); })
            .catch(() => {
              show('Could not confirm the wishlist change. Check your wishlist before trying again.', 'error');
            });
        },
      } : undefined);
    } catch {
      show('Could not confirm the wishlist change. Check your wishlist before trying again.', 'error');
    }
  }, [item, listingIsCurrent, requireAuth, toggleFav, isFav, setWishlisted, show]);

  const handleDoubleTap = useCallback((): boolean => {
    if (!item || !listingIsCurrent) return false;
    // Already saved — the heart state is truthful, allow the animation.
    if (isFav) return true;
    if (!requireAuth('save_item')) return false;
    // A double tap expresses add only, even if another tap just added it.
    haptic.patterns.like();
    void setWishlisted(item.id, true).then((result) => {
      showWishlistChangeOutcome(show, result);
    }).catch(() => {
      show('Could not confirm the wishlist change. Check your wishlist before trying again.', 'error');
    });
    return true;
  }, [haptic, item, listingIsCurrent, isFav, requireAuth, setWishlisted, show]);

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
    if (!item?.id || !listingIsCurrent || priceAlertLoading || (alertScope && alertMutationLocks.current.has(alertScope))) return;
    // Price alerts are a per-user subscription — the auth wall must gate
    // the toggle before any local state or backend call, same as saving.
    if (!requireAuth('save_item')) return;
    if (priceAlertError || currentAlertEnabled === null || !alertScope) return;
    const next = !currentAlertEnabled;
    const scope = alertScope;
    const generation = ++alertRequestGeneration.current;
    const epoch = alertScopeEpoch.current;
    alertMutationLocks.current.add(scope);
    setAlertState({ scope, enabled: next, loading: true, error: false, queued: false, deadLetter: false, unknownTarget: null });
    try {
      if (next) {
        await enablePriceAlert(item.id);
      } else {
        await disablePriceAlert(item.id);
      }
      if (!alertMounted.current || generation !== alertRequestGeneration.current || epoch !== alertScopeEpoch.current || activeAlertScope.current !== scope) return;
      alertCache.current.set(scope!, next);
      setAlertState({ scope, enabled: next, loading: false, error: false, queued: false, deadLetter: false, unknownTarget: null });
      show(next ? 'Price drop alerts enabled for this item' : 'Price drop alerts disabled', next ? 'success' : 'info');
    } catch (mutationError) {
      if (!alertMounted.current || generation !== alertRequestGeneration.current || epoch !== alertScopeEpoch.current || activeAlertScope.current !== scope) return;
      // fetchJson may have accepted the intent into its account-owned offline
      // queue. A status GET can still see the old server value while that
      // write is waiting to replay, so retain the intent and block conflicting
      // toggles until the matching queued command drains.
      const pending = getPriceAlertPendingWriteState(item.id, currentUserId);
      if (pending.queued || pending.deadLetter) {
        setAlertState({ scope, enabled: next, loading: false, error: true, queued: pending.queued, deadLetter: pending.deadLetter, unknownTarget: null });
        show(pending.queued ? 'Price alert saved offline. Sync is pending.' : 'Price alert needs review in Settings before another change.', 'info');
        return;
      }
      const responseStatus = (mutationError as { status?: unknown } | null)?.status;
      if (typeof responseStatus === 'number'
        && responseStatus >= 400 && responseStatus < 500 && responseStatus !== 408) {
        // A completed client-error response is a definitive rejection. Keep
        // the last confirmed value and allow a fresh user retry. 408 is
        // excluded because the server may have accepted the request before
        // timing out; 5xx/network failures remain outcome-unknown as well.
        setAlertState({ scope, enabled: currentAlertEnabled, loading: false, error: false, queued: false, deadLetter: false, unknownTarget: null });
        show('Could not update price alert. Try again.', 'error');
        return;
      }
      // The mutation's outcome is unknown (e.g. the request timed out after
      // the server committed) — unknown is neither success nor a confirmed
      // failure. Reconcile against the backend before claiming anything.
      try {
        const confirmed = await getPriceAlertStatus(item.id);
        if (!alertMounted.current || generation !== alertRequestGeneration.current || epoch !== alertScopeEpoch.current || activeAlertScope.current !== scope) return;
        alertCache.current.set(scope!, confirmed);
        setAlertState({ scope, enabled: confirmed, loading: false, error: confirmed !== next, queued: false, deadLetter: false, unknownTarget: confirmed === next ? null : next });
        if (confirmed === next) {
          // The endpoint state matches the requested intent; because this
          // operation is an idempotent upsert/disable, a late completion can
          // only produce this same state.
          show(
            next ? 'Price drop alerts enabled for this item' : 'Price drop alerts disabled',
            next ? 'success' : 'info',
          );
        } else {
          show('Could not confirm the price alert update. Check the status again.', 'error');
        }
      } catch {
        // Status is unavailable too — restore the last server-confirmed
        // state (the pre-toggle value), never the unverified optimistic
        // guess, and say confirmation failed rather than claiming the
        // update itself failed.
        if (!alertMounted.current || generation !== alertRequestGeneration.current || epoch !== alertScopeEpoch.current || activeAlertScope.current !== scope) return;
        setAlertState({ scope, enabled: currentAlertEnabled, loading: false, error: true, queued: false, deadLetter: false, unknownTarget: next });
        show('Could not confirm the price alert update. Try again.', 'error');
      }
      return;
    } finally {
      alertMutationLocks.current.delete(scope!);
    }
  }, [item?.id, listingIsCurrent, priceAlertLoading, priceAlertError, currentAlertEnabled, alertScope, currentUserId, requireAuth, show]);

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
    priceAlertStatusKnown: !currentUserId || currentAlertEnabled !== null,
    priceAlertLoading,
    priceAlertError,
    priceAlertQueued: alertState.scope === alertScope && alertState.queued || pendingAlertWrite.queued,
    priceAlertDeadLetter: alertState.scope === alertScope && alertState.deadLetter || pendingAlertWrite.deadLetter,
    priceAlertUnknown: alertState.scope === alertScope && alertState.unknownTarget !== null && !alertState.queued,
    retryPriceAlertStatus,
    openPriceAlertSyncRecovery,
  };
}
