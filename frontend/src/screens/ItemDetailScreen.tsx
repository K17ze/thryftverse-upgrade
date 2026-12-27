import React, { useState, useCallback } from 'react';
import {
  View,
  StyleSheet,
  StatusBar,
  type LayoutChangeEvent,
} from 'react-native';
import { AppRefreshControl } from '../components/AppRefreshControl';
import Reanimated, { FadeIn } from 'react-native-reanimated';
import { GestureDetector } from 'react-native-gesture-handler';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQueryClient } from '@tanstack/react-query';
import { RootStackParamList } from '../navigation/types';
import { openProductDetail } from '../platform/product/openProductDetail';
import { openProfile } from '../navigation/openProfile';
import { ListingLikersSheet } from '../components/product/ListingLikersSheet';
import { AppButton } from '../components/ui/AppButton';
import { useAppTheme } from '../theme/ThemeContext';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStore } from '../store/useStore';
import { useToast } from '../context/ToastContext';
import { useProductSave } from '../hooks/useProductSave';
import { useHaptic } from '../hooks/useHaptic';
import { useSignupWall } from '../hooks/useSignupWall';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { useConnectivity } from '../hooks/useConnectivity';
import { usePendingListingOffer } from '../hooks/offers/useListingOfferAttempt';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { useMotionConfig } from '../hooks/useMotionConfig';
import { useBreakpoint, useWindowGutter } from '../hooks/useBreakpoint';
import { Motion } from '../theme/motionTokens';
import { useBackendData } from '../context/BackendDataContext';
import {
  BundleUpsellRow,
  SeenInLooksRail,
  RecommendationRail,
  ContinueExploringRail,
  ListingQA,
} from '../components/product';
import {
  CommerceDetailSection,
  CommerceDetailUnavailableInline,
  CommerceDetailOfflineBanner,
  CommerceMediaHero,
  CommerceIdentityBlock,
  CommerceTrustDossier,
  CommerceActionDock,
  commerceDetailMediaStageFraction,
} from '../components/commerce/detail';
import {
  ItemDetailStateCanvas,
  ItemDetailHeader,
  ItemDetailItemDetails,
  ItemDetailSellerSection,
  ItemDetailBuyingSection,
  ItemDetailPriceMarket,
  ItemDetailSimilarGrid,
  ItemDetailFooterNotices,
  ItemDetailRecentlyViewed,
  ItemDetailSheets,
  ItemDetailTrustBlock,
  ItemDetailReviewsSection,
} from '../components/itemdetail';
import { buildRelatedBrowseParams } from '../components/itemdetail/relatedBrowseRoute';
import { useAppTranslation } from '../i18n/useAppTranslation';
import {
  ProductAnalytics,
  isRecommendationLook,
  canTransactWithSeller,
  usePdpRecommendationImpressions,
  type ProductMediaItem,
} from '../platform/product';
import { LISTING_VISIBILITY_REASONS, isSoldListing } from '../../../packages/domain/listingCapabilities';
import { useVisuallyComplete } from '../performance/visuallyComplete';
import { Space } from '../theme/designTokens';
import { RadiusRoleValue } from '../theme/surfaceRadiusRules';
import { t } from '../i18n';
import { useItemDetailData } from '../hooks/itemDetail/useItemDetailData';
import { getListingInterest, postListingInterest } from '../services/listingInterestApi';
import { listingInterestRequestKey, selectListingInterestForViewer, type KeyedListingInterestState } from '../hooks/itemDetail/listingInterestState';
import { useItemDetailActions } from '../hooks/itemDetail/useItemDetailActions';
import { useItemDetailMedia } from '../hooks/itemDetail/useItemDetailMedia';
import { useItemDetailDismiss } from '../hooks/itemDetail/useItemDetailDismiss';
import { useItemDetailOverlays } from '../hooks/itemDetail/useItemDetailOverlays';
import { buildItemDetailDerived } from '../hooks/itemDetail/itemDetailDerived';
import { useRefetchOnFocus } from '../hooks/useRefetchOnFocus';
import { useRecentlyViewedListings, useRecentlyViewedServerSync, type RecentListingEntry } from '../hooks/useRecentlyViewed';
import { queryKeys } from '../platform/server/queryKeys';

type ItemDetailRoute = RouteProp<RootStackParamList, 'ItemDetail'>;
type ItemDetailNav = NativeStackNavigationProp<RootStackParamList>;

export default function ItemDetailScreen() {
  const { isDark, colors } = useAppTheme();
  const route = useRoute<ItemDetailRoute>();
  const navigation = useNavigation<ItemDetailNav>();
  const { t: tListing } = useAppTranslation('listing');
  // The auction board's action vocabulary lives in the commerce namespace —
  // the in-auction state's "View auction" verb must read as the same words
  // the auction surfaces use, not a paraphrase.
  const { t: tCommerce } = useAppTranslation('commerce');
  const insets = useSafeAreaInsets();
  const { height: screenHeight, isCommerceCompact: isCompactScreen } = useBreakpoint();
  // The media stage is the first viewport's dominant object, and the
  // fraction is the detail family's owned geometry contract (REA-grounded:
  // eBay's item gallery runs the top half of the page, Depop's carousel
  // ~half the viewport — see COMMERCE_DETAIL_MEDIA_STAGE_FRACTION). A
  // batch sweep once shaved a 44pt hit-target offset off this fraction and
  // dropped the stage under its dominance bar; the same value feeds the
  // loading skeleton's `heroFraction`, so the loading→populated swap never
  // shifts geometry.
  const galleryHeightFraction = commerceDetailMediaStageFraction(isCompactScreen);
  // Window-size content gutter (eBay EBAY-003): body sections self-pad at
  // the 16pt keyline (Space.md); the scroll container adds only the DELTA
  // to the resolved window gutter so every padded child lands on the
  // widened rail, while the hero counter-margins back to full-bleed —
  // edge-to-edge media is an existing layout contract and stays intact.
  const windowGutter = useWindowGutter();
  const gutterDelta = Math.max(0, windowGutter - Space.md);
  const { isOffline } = useConnectivity();
  const reducedMotion = useReducedMotion();
  const { spring } = useMotionConfig();
  const reportReady = useVisuallyComplete('ItemDetail');
  const [descriptionExpanded, setDescriptionExpanded] = useState(false);
  const [priceHistoryExpanded, setPriceHistoryExpanded] = useState(false);
  // Depop ProductLikersActivity grammar (OBSERVED via REA): the social-proof
  // line opens the likers sheet for buyers. Owners never see the affordance.
  const [likersOpen, setLikersOpen] = useState(false);
  // The media page a long-press actually touched — the pager index can lag
  // a frame behind the finger, so "Search image" seeds from this, not from
  // activeIndex. Cleared when the overflow opens via the ⋯ rail button so
  // that path falls back to the currently displayed page.
  const [pressedMediaItem, setPressedMediaItem] = useState<ProductMediaItem | null>(null);
  // ── Overlay visibility (collection modal, size guide, Q&A, purchase
  // details, overflow, make offer, condition info) — independent flags
  // grouped by the overlays hook. Share + fullscreen live in the
  // actions/media hooks. ──
  const overlay = useItemDetailOverlays();

  const currentUser = useStore((state) => state.currentUser);
  const [refreshing, setRefreshing] = useState(false);
  const { isSyncing, lastError, refreshListings } = useBackendData();

  const { itemId, initialMediaUri, sectionKey, position, reasonCode, personalised, trafficSource } = route.params || {};
  const [identityLayout, setIdentityLayout] = useState<{ itemId: string | undefined; bottom: number } | null>(null);
  const handleIdentityLayout = useCallback(({ nativeEvent }: LayoutChangeEvent) => {
    const bottom = nativeEvent.layout.y + nativeEvent.layout.height;
    setIdentityLayout((current) => current?.itemId === itemId && current?.bottom === bottom
      ? current
      : { itemId, bottom });
  }, [itemId]);
  const { pending: pendingOffer } = usePendingListingOffer(itemId ?? '');

  // ── Product-query domain (listing, seller, recommendations, comparables,
  // price history, Q&A, analytics session) ──
  const data = useItemDetailData({
    itemId,
    sectionKey,
    position,
    reasonCode,
    personalised,
    trafficSource,
  });

  const item = data.listing;
  // Units still purchasable (migration 392). `null` when the payload predates the
  // field, so the page says nothing about stock rather than inventing a count.
  const quantityAvailable =
    typeof item?.quantityAvailable === 'number' && item.quantityAvailable > 0
      ? Math.floor(item.quantityAvailable)
      : null;
  // Checkout consumes the chosen quantity, so the selection is keyed to the
  // route listing. A reused detail screen must never carry one item's quantity
  // into another item's checkout. The derived value resets synchronously when
  // the route changes, before the effect below commits the new selection.
  const [quantitySelection, setQuantitySelection] = React.useState({
    itemId: itemId ?? null,
    quantity: 1,
  });
  const selectedQuantity = quantitySelection.itemId === (itemId ?? null)
    ? Math.min(quantitySelection.quantity, quantityAvailable ?? 1)
    : 1;
  const setSelectedQuantity = React.useCallback((quantity: number) => {
    setQuantitySelection({ itemId: itemId ?? null, quantity });
  }, [itemId]);
  React.useEffect(() => {
    setQuantitySelection((current) => {
      if (current.itemId !== (itemId ?? null)) {
        return { itemId: itemId ?? null, quantity: 1 };
      }
      const ceiling = quantityAvailable == null ? 1 : Math.max(1, quantityAvailable);
      return {
        itemId: itemId ?? null,
        quantity: Math.min(Math.max(current.quantity, 1), ceiling),
      };
    });
  }, [itemId, quantityAvailable]);
  // Refetch the listing on screen focus. React Navigation keeps pushed
  // screens mounted, so refetchOnMount never refires on back-navigation —
  // without this, price edits, sales, or offer-count changes made while
  // the user was away would be served from cache for up to `staleTime`.
  // Debounced (5s) inside the hook; keepPreviousData prevents flicker.
  useRefetchOnFocus(
    itemId ? queryKeys.listing.detail(itemId) : ['listing', 'detail', 'none'],
    Boolean(itemId),
  );
  const serverCommerce = data.commerce;
  const seller = data.seller;
  const sellerCanTransact = canTransactWithSeller(seller);
  const sellerFollowMutation = data.sellerFollow;
  // Viewer-relationship truth: a blocked seller must surface no purchase,
  // offer, message or follow affordance anywhere on the PDP — every one of
  // those paths fails server-side anyway, so showing live CTAs is a lie.
  const sellerId = item?.sellerId ?? item?.seller?.id ?? null;
  const isSellerBlocked = useStore((state) =>
    sellerId ? state.blockedUsers.includes(sellerId) : false);
  const recommendationSections = data.recommendationSections;
  const recsError = data.recommendationsError;
  // Recommendations live in their own query — the footer error state
  // retries it directly rather than piggybacking on the listing refetch
  // (which would not re-run the failed request).
  const queryClient = useQueryClient();
  const handleRecsRetry = useCallback(() => {
    if (!itemId) return;
    void queryClient.invalidateQueries({
      queryKey: queryKeys.listing.recommendations(itemId),
    });
  }, [queryClient, itemId]);
  const soldComps = data.soldComparables;
  const priceHistory = data.priceHistory;
  const qaSummary = data.qaSummary;

  // Readiness milestones: 'data-ready' when the listing query settles
  // (success, error, or not-found are all terminal for readiness);
  // 'interaction-ready' once an item is actually rendered with its
  // actionable controls. Mount alone never completes the visit.
  React.useEffect(() => {
    if (!data.isLoading) reportReady('data-ready');
    if (item) reportReady('interaction-ready');
  }, [data.isLoading, item, reportReady]);

  // ── Action orchestration (share, save, report, seller nav, buy-now,
  // make-offer, price-alert toggle, enquire / request viewing) ──
  const actions = useItemDetailActions({
    listing: item,
    expectedItemId: itemId,
    seller,
    currentUserId: currentUser?.id,
    navigation,
  });
  const {
    isFav,
    handleShare,
    shareVisible,
    closeShare: setShareVisible,
    handleToggleFav,
    handleViewSeller,
    handleMessageSeller,
    handleEnquire,
    handleRequestViewing,
    handleTogglePriceAlert,
    priceAlertEnabled,
    priceAlertStatusKnown,
    priceAlertLoading,
    priceAlertError,
    priceAlertQueued,
    priceAlertDeadLetter,
    priceAlertUnknown,
    retryPriceAlertStatus,
    openPriceAlertSyncRecovery,
  } = actions;
  const isItemSavedAnywhere = useStore((state) => state.isItemSavedAnywhere);
  const savedProduct = useProductSave(itemId ?? '', () => overlay.open.collection());
  // Shared recently-viewed history — the PDP records into it (see
  // useItemDetailData) and the tail rail reads it back. Same store Home
  // mounts, so visits stay consistent across surfaces.
  const recentlyViewed = useRecentlyViewedListings();
  // Cross-device history seeds the tail rail once per signed-in session —
  // covers buyers who land straight on a PDP (per-user guard makes this a
  // no-op after the first seed).
  useRecentlyViewedServerSync(currentUser?.id);

  // ── Media stage (active image index + full-screen viewer) ──
  const media = useItemDetailMedia({ listing: item, listingId: itemId, initialMediaUri });
  const fullscreenVisible = media.isViewerVisible;

  const { formatFromFiat, fxRates, displayMode } = useFormattedPrice();
  const { show } = useToast();
  const haptic = useHaptic();
  const { requireAuth } = useSignupWall();

  // ── Bag (local-first cart) ──
  // File this listing into the device-local bag. The buyable gate is
  // evaluated at the call site (where `capabilities` is in scope); the
  // handler only moves, and an item already in the bag opens the bag.
  const addToCart = useStore((state) => state.addToCart);
  const inCart = useStore((state) =>
    itemId ? state.cartItems.some((entry) => entry.listingId === itemId) : false,
  );
  const handleAddToCart = useCallback(() => {
    if (!item) return;
    if (inCart) {
      navigation.navigate('Cart');
      return;
    }
    addToCart(item);
    haptic.light();
    show(tListing('detail.addedToCart'), 'success', {
      action: { label: tListing('detail.viewCart'), onPress: () => navigation.navigate('Cart') },
    });
  }, [item, inCart, addToCart, haptic, show, tListing, navigation]);

  // ── Gesture/worklet domain ──
  // Scroll offset, swipe-to-dismiss pan, chrome-fade styles, and the
  // double-tap big-heart values all live in the dismiss hook — the screen
  // only binds them to the tree.
  const {
    scrollY, scrollHandler, dismissPan,
    dismissContainerStyle, dismissChromeStyle,
    bigHeartScale, bigHeartOpacity, handleDoubleTap,
  } = useItemDetailDismiss({
    navigation, screenHeight, reducedMotion, spring,
    onDoubleTap: actions.handleDoubleTap,
  });

  // Pull-to-refresh — refetches the listing and backend data in parallel.
  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.allSettled([
        data.refetch(),
        refreshListings(),
      ]);
    } finally {
      setRefreshing(false);
    }
  }, [data, refreshListings]);

  const listingEngagement = item?.engagement ?? null;

  // 403 — the listing exists but is not public for this viewer. That is a terminal state, not a
  // transient failure, so it gets the unavailable canvas and never the retry canvas (the query
  // itself refuses to retry 403s). The API names which state it is, so the canvas can say what is
  // actually true instead of guessing "maybe a draft", and it says it with the same words the
  // seller's own surfaces use for the same state.
  // The reason code rides in the error payload (`ApiRequestError.details`), not on the error itself.
  const listingError = data.error as {
    status?: number;
    details?: { code?: unknown; auctionId?: unknown };
  } | null;
  const listingNotPublic = listingError?.status === 403;
  const listingReasonCode = typeof listingError?.details?.code === 'string'
    ? listingError.details.code
    : null;
  // The 403 names the lot's live auction when one exists (the server's own
  // lookup, not a client guess). Present, the in-auction state deep-links the
  // bid surface; absent, the board remains the truthful fallback.
  const listingAuctionId = typeof listingError?.details?.auctionId === 'string'
    ? listingError.details.auctionId
    : null;
  const notPublicCopy = (() => {
    switch (listingReasonCode) {
      case LISTING_VISIBILITY_REASONS.onHold:
        return {
          title: tListing('status.reserved.label'),
          message: tListing('status.reserved.explanation'),
        };
      case LISTING_VISIBILITY_REASONS.inAuction:
        // The row says what is holding this item, so the page says it. "The seller paused this
        // listing" would name the wrong cause, and a bare "no longer available" would hide the one
        // thing the buyer could act on: this item is being sold, just not by buying it.
        return {
          title: tListing('status.inAuction.label'),
          message: tListing('status.inAuction.explanation'),
        };
      case LISTING_VISIBILITY_REASONS.draft:
        return {
          title: tListing('detail.dock.unavailableDraft'),
          message: tListing('detail.dock.unavailableDraftBody'),
        };
      case LISTING_VISIBILITY_REASONS.scheduled:
        return {
          title: tListing('status.scheduled.label'),
          message: tListing('status.scheduled.explanation'),
        };
      case LISTING_VISIBILITY_REASONS.underReview:
        return {
          title: tListing('status.risk_pending.label'),
          message: tListing('status.risk_pending.explanation'),
        };
      case LISTING_VISIBILITY_REASONS.pausedBySeller:
        return {
          title: tListing('detail.dock.unavailablePaused'),
          message: tListing('detail.dock.unavailablePausedBody'),
        };
      case LISTING_VISIBILITY_REASONS.removed:
        return {
          title: tListing('status.deleted.label'),
          message: tListing('detail.dock.unavailableGenericBody'),
        };
      default:
        return null;
    }
  })();

  // ── Hook block below MUST stay above every early return ──
  // Rules of Hooks: the loading/error/unavailable canvases below return
  // before the main tree, so every hook this screen owns has to run on
  // every render path or the hook count changes between the skeleton and
  // the loaded tree ("Rendered more hooks than during the previous
  // render").

  // True while the listing query is serving keepPreviousData for a
  // previous itemId — rendered content is stale, so commerce/save CTAs
  // must no-op rather than act on the wrong listing.
  const listingIsCurrent = item?.id === itemId;

  // ── Interest ("ask to buy") on sold listings ──
  // The state query runs only for a sold, non-owned listing — the one
  // surface the backend gates the write to. A failed query leaves the
  // action absent (fail-closed: no state, no button), never a stale one.
  // Eligibility reads the shared sold-status vocabulary directly (the
  // same source buildCapabilities uses) because the derived capability
  // model is only built once `item` exists — after the early returns.
  const interestEligible = !!item
    && isSoldListing(item)
    && !(!!currentUser && item.sellerId === currentUser.id);
  const [interestState, setInterestState] = React.useState<KeyedListingInterestState | null>(null);
  const [interestPendingKey, setInterestPendingKey] = React.useState<string | null>(null);
  const interestRequestKey = listingInterestRequestKey(itemId ?? '', currentUser?.id ?? null);
  const activeInterestKey = React.useRef(interestRequestKey);
  activeInterestKey.current = interestRequestKey;
  const visibleInterestState = interestEligible
    ? selectListingInterestForViewer(interestState, itemId ?? '', currentUser?.id ?? null)
    : null;
  const interestPending = interestPendingKey === interestRequestKey;

  React.useEffect(() => {
    if (!interestEligible || !listingIsCurrent) {
      setInterestState(null);
      return;
    }
    let cancelled = false;
    getListingInterest(itemId)
      .then((state) => {
        if (!cancelled) setInterestState({
          listingId: itemId,
          viewerId: currentUser?.id ?? null,
          interestSent: state.interestSent,
          interestCount: state.interestCount,
        });
      })
      .catch(() => { /* fail-closed: the action stays absent */ });
    return () => { cancelled = true; };
  }, [interestEligible, listingIsCurrent, itemId, currentUser?.id]);

  const handleShowInterest = React.useCallback(async () => {
    if (!listingIsCurrent || interestPending) return;
    if (!requireAuth('save_item')) return;
    const requestKey = interestRequestKey;
    setInterestPendingKey(requestKey);
    try {
      const res = await postListingInterest(itemId);
      if (activeInterestKey.current !== requestKey) return;
      // The response is the authority — the state comes from the row,
      // never from a client increment.
      setInterestState({
        listingId: itemId,
        viewerId: currentUser?.id ?? null,
        interestSent: res.interestSent,
        interestCount: res.interestCount,
      });
    } catch {
      if (activeInterestKey.current === requestKey) show(tListing('detail.interest.failed'), 'error');
    } finally {
      setInterestPendingKey((current) => current === requestKey ? null : current);
    }
  }, [listingIsCurrent, interestPending, requireAuth, itemId, currentUser?.id, interestRequestKey, show, tListing]);

  /* Impression confirmation for everything this screen recommends. The serve that
     produced these sections wrote an impression row per item; confirming the ones
     this person actually reached is what lets "Not for me" and "Show fewer" be
     attributed to the recommendation that produced the item instead of arriving as
     an unattributed interaction the tuning pipeline cannot learn from. */
  const {
    onViewableItemsChanged: onRecommendationViewableItemsChanged,
    markRendered: markRecommendationsRendered,
    reset: resetRecommendationImpressions } = usePdpRecommendationImpressions(data.recommendationServe);

  React.useEffect(() => {
    resetRecommendationImpressions();
  }, [data.recommendationServe.requestId, resetRecommendationImpressions]);

  if (data.isLoading && !item) {
    return (
      <ItemDetailStateCanvas
        onBack={() => navigation.goBack()}
        state="loading"
        family="direct"
        heroFraction={galleryHeightFraction}
      />
    );
  }

  if (data.isError && !item) {
    if (listingNotPublic) {
      // The fallback is the vocabulary's own answer for "availability could not be classified" —
      // the same one the action dock gives — rather than a sentence written here about causes this
      // screen cannot see.
      const fallbackTitle = tListing('detail.dock.unavailableGeneric');
      const fallbackBody = tListing('detail.dock.unavailableGenericBody');
      return (
        <ItemDetailStateCanvas
          onBack={() => navigation.goBack()}
          state="unavailable"
          title={notPublicCopy?.title ?? fallbackTitle}
          message={notPublicCopy?.message ?? fallbackBody}
          onRetry={() => navigation.navigate('MainTabs', { screen: 'Explore' })}
          retryLabel={t('product.browseSimilar')}
          {...(listingReasonCode === LISTING_VISIBILITY_REASONS.inAuction
            ? {
                // The copy in this state names the one thing the buyer can act
                // on: the item is being sold, just not by buying it. Without
                // this action the canvas states the auction and then offers
                // only "browse similar" — a dead end for the person the copy
                // addresses. The board is where the run lives; the lot's own
                // auction id is not on the listing row, so the deep link would
                // be a guess.
                secondaryActionLabel: tCommerce(
                  'auction.presentation.action.viewAuction',
                ),
                onSecondaryAction: () =>
                  listingAuctionId
                    ? navigation.navigate('AuctionDetail', {
                        auctionId: listingAuctionId,
                      })
                    : navigation.navigate('AuctionHome'),
              }
            : {})}
        />
      );
    }
    return (
      <ItemDetailStateCanvas
        onBack={() => navigation.goBack()}
        state="error"
        title={isOffline ? tListing('pdpStates.offlineTitle') : undefined}
        message={isOffline
          ? tListing('pdpStates.offlineMessage')
          : undefined}
        onRetry={() => data.refetch()}
      />
    );
  }

  if (!item) {
    return (
      <ItemDetailStateCanvas
        onBack={() => navigation.goBack()}
        state="unavailable"
        title={tListing('pdpStates.notFoundTitle')}
        message={tListing('pdpStates.notFoundMessage')}
        onRetry={() => navigation.navigate('MainTabs', { screen: 'Explore' })}
        retryLabel={t('product.browseSimilar')}
      />
    );
  }

  // ── Derived display model ──
  // Every display string, flag and dock-geometry constant is built once
  // from the resolved listing by the pure derived builder.
  const {
    displayTitle, hasPrice, hasDiscount, formattedPrice, formattedOriginal,
    discountPercent, formattedProtectionTotal, priceIzeText, capabilities,
    commerce, bundleItems, seenInLooksItems, socialProofLine,
    attributeLine, conditionMeta, mediaItems, captionCard,
    scrollBottomPadding, priceInsightRows, priceInsightSummary,
  } = buildItemDetailDerived({
    item, seller, listingEngagement, serverCommerce,
    currentUserId: currentUser?.id, isFav, isItemSavedAnywhere,
    recommendationSections, soldComps, priceHistory,
    insetsBottom: insets.bottom, colors, formatFromFiat, fxRates, displayMode,
  });

  // ── Two-tier save (Pinterest pattern) ──
  // Tap = instant quick-save toggle on the generic Saved list — low
  // commitment, reversible with a second tap. Long-press = "file to
  // board" — opens the collection picker. Both tiers are gated by the
  // save auth wall.

  const handleQuickSave = () => {
    if (!listingIsCurrent) return;
    if (!requireAuth('save_item')) return;
    void savedProduct.toggle();
  };

  const handleSaveToCollection = () => {
    // Same stale-swap guard as quick-save: during keepPreviousData the
    // rendered listing is the previous item — filing it to a board would
    // save the wrong listing.
    if (!listingIsCurrent) return;
    if (!requireAuth('save_item')) return;
    haptic.selection();
    overlay.open.collection();
  };

  // ── Media context-menu tier (O8 long-press parity) ──
  // Long-pressing a still media page opens the same overflow sheet the ⋯
  // rail opens; the pressed page is remembered so "Search image" seeds
  // VisualSearch with the photo actually touched. Only image pages fire
  // the gesture — video pages keep their playback chrome (VideoPage has
  // no long-press), and the stage races it against tap/double-tap/pan so
  // it never steals paging or pinch.
  const handleMediaLongPress = (mediaItem: ProductMediaItem) => {
    haptic.selection();
    setPressedMediaItem(mediaItem);
    overlay.open.overflow();
  };

  // Seed for "Search image": the long-pressed page wins; the ⋯ path uses
  // the currently displayed page. A video page only seeds when a poster
  // frame exists — the backend cannot decode a stream URI — and a page
  // with no scorable still omits the row entirely.
  const searchSeedTarget = pressedMediaItem ?? mediaItems[media.activeIndex] ?? null;
  const searchImageSeedUri = searchSeedTarget
    ? searchSeedTarget.kind === 'video'
      ? searchSeedTarget.posterUri ?? null
      : searchSeedTarget.uri || null
    : null;

  const handleSearchImage = () => {
    if (!searchImageSeedUri) return;
    haptic.selection();
    navigation.navigate('VisualSearch', { initialImageUri: searchImageSeedUri });
  };

  // "More like this" deep link — the truthful destination for both the grid's
  // "See all" and the action dock's "Browse similar". The scope matches the
  // section the recommendation surface actually drew from (the item's own
  // category, or its brand when no category scope exists), so the buyer lands
  // on a genuinely filtered browse — never the generic Explore tab.
  const openRelatedBrowse = (params: ReturnType<typeof buildRelatedBrowseParams>) => {
    if (!params) return;
    haptic.selection();
    navigation.navigate('Browse', params);
  };

  const handleSeeSimilar = (params: NonNullable<ReturnType<typeof buildRelatedBrowseParams>>) => {
    openRelatedBrowse(params);
  };

  const handleBrowseSimilar = () => {
    const category = item?.category ?? null;
    const brand = item?.brand ?? null;
    const relatedTitle = brand
      ? tListing('detail.similar.moreFromBrand', { brand })
      : category
        ? tListing('detail.similar.moreCategory', { category: category.toLowerCase() })
        : tListing('detail.similar.moreLikeThis');
    const params = buildRelatedBrowseParams({
      category,
      brand,
      title: relatedTitle,
    });
    // No category or brand to scope by: fall back to the real Explore surface
    // rather than an unfiltered "related" browse that would be a lie.
    if (!params) {
      navigation.navigate('MainTabs', { screen: 'Explore' });
      return;
    }
    openRelatedBrowse(params);
  };


  const handlePressRecommendation = (
    recItem: { id: string },
    recSectionKey?: string,
    recPosition?: number,
    recReasonCode?: string,
    recPersonalised?: boolean,
  ) => {
    // A rail item that is the current listing must not push a duplicate PDP.
    if (recItem.id === itemId) return;
    openProductDetail(navigation, {
      referenceKind: 'listing',
      canonicalId: recItem.id,
      sourceSurface: 'ItemDetailRecommendation',
      sectionKey: recSectionKey,
      position: recPosition,
      reasonCode: recReasonCode,
      personalised: recPersonalised,
    });
  };

  // ── Recommendation rail ownership ──
  // Every backend-computed section mounts exactly once. Three sections
  // already have dedicated richer surfaces on this screen and are
  // excluded here so impressions are never double-attributed:
  //   more_from_seller → BundleUpsellRow (bundle framing + BundleBag)
  //   seen_in_looks    → SeenInLooksRail (look cards, not listings)
  //   similar_style / same_brand → ItemDetailSimilarGrid — but only when
  //     the grid will actually render (its >=3-item gate). When it
  //     self-omits, the section flows into the generic rails below so
  //     real backend items are never hidden by a dedup rule.
  const gridCandidate = recommendationSections.find((s) => s.key === 'similar_style')
    ?? recommendationSections.find((s) => s.key === 'same_brand');
  const gridRenders = !!gridCandidate
    && gridCandidate.items.length >= 3
    && gridCandidate.items.filter((i) => !isRecommendationLook(i)).length >= 3;
  const gridOwnedKey = gridRenders ? gridCandidate!.key : null;
  const dedicatedSectionKeys = new Set<string>(['more_from_seller', 'seen_in_looks']);
  if (gridOwnedKey) dedicatedSectionKeys.add(gridOwnedKey);
  // Remaining computed sections render as honest horizontal rails in
  // backend order (same_size_condition, better_price, complete_the_look,
  // inspired_by_saves, continue_exploring, …). RecommendationRail
  // self-omits on empty sections, so nothing renders without real items.
  const pdpRecommendationRails = recommendationSections.filter(
    (s) => !dedicatedSectionKeys.has(s.key),
  );

  const handlePressRecentlyViewed = (entry: RecentListingEntry, index: number) => {
    handlePressRecommendation({ id: entry.id }, 'recently_viewed', index);
  };

  // When any sheet/overlay is open, the whole screen content behind it is
  // hidden from screen readers. This must live on a container that wraps ALL
  // behind-the-sheet chrome (header, scroll content, action dock) — not just
  // the ScrollView — so TalkBack cannot reach Buy now / Make offer while a
  // sheet covers them. The sheets themselves stay OUTSIDE this container:
  // BottomSheet renders in-tree, so hiding an ancestor would hide the sheet
  // too (audit M2).
  const anyOverlayVisible = overlay.visibility.collection || actions.shareVisible || fullscreenVisible || overlay.visibility.sizeGuide || overlay.visibility.qa || overlay.visibility.purchaseDetails || overlay.visibility.overflow || overlay.visibility.makeOffer || overlay.visibility.conditionInfo;

  return (
    <GestureDetector gesture={dismissPan}>
    <Reanimated.View
      testID="item-detail-screen"
      entering={reducedMotion ? FadeIn.duration(0) : FadeIn.duration(Motion.transitions.mediaLoad.duration)}
      style={[styles.container, { backgroundColor: colors.background }, dismissContainerStyle]}
    >
      <StatusBar translucent backgroundColor="transparent" barStyle={isDark ? 'light-content' : 'dark-content'} />

      <View
        style={styles.a11yContentWrap}
        accessibilityElementsHidden={anyOverlayVisible}
        importantForAccessibility={anyOverlayVisible ? 'no-hide-descendants' : 'auto'}
      >
      <ItemDetailHeader
        chromeStyle={dismissChromeStyle}
        scrollY={scrollY}
        title={displayTitle}
        titleAfter={listingIsCurrent && identityLayout?.itemId === itemId ? identityLayout?.bottom ?? null : null}
        onBack={() => navigation.goBack()}
        onShare={actions.handleShare}
        onSave={handleQuickSave}
        onSaveLongPress={handleSaveToCollection}
        isSaved={savedProduct.saved}
        savePending={savedProduct.pending}
        isCurrent={listingIsCurrent}
        onOverflow={() => { setPressedMediaItem(null); overlay.open.overflow(); }}
      />

      <Reanimated.ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: scrollBottomPadding, paddingHorizontal: gutterDelta }}
        onScroll={scrollHandler}
        scrollEventThrottle={16}
        refreshControl={
          <AppRefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={colors.brand}
            colors={[colors.brand]}
            progressBackgroundColor={colors.surfaceAlt}
          />
        }
      >
        <View style={[styles.heroMediaClip, { marginHorizontal: -gutterDelta }]}>
          <CommerceMediaHero
            media={mediaItems}
            category={item.category ?? undefined}
            objectId={item.id}
            isSold={!!item.isSold}
            scrollY={scrollY}
            onDoubleTap={handleDoubleTap}
            onMediaLongPress={handleMediaLongPress}
            onZoomStart={() => { if (item) ProductAnalytics.mediaZoom(item.id); }}
            onOpenFullscreen={media.openViewer}
            playbackSuspended={anyOverlayVisible}
            mediaLabel={displayTitle}
            captionCard={captionCard}
            heightFraction={galleryHeightFraction}
            initialIndex={media.activeIndex}
            onActiveIndexChange={media.setActiveIndex}
            bigHeartOpacity={bigHeartOpacity}
            bigHeartScale={bigHeartScale}
            showThumbnailStrip={mediaItems.length > 1}
          />
        </View>

        <CommerceDetailOfflineBanner isOffline={isOffline} />

        {/* ── Stale-data notice ──
            The listing query failed while a previously resolved listing
            is on screen (background refetch error, dropped connection).
            The rendered content is still the last authoritative read —
            say so plainly and offer retry instead of silently presenting
            potentially stale price/availability as current. */}
        {data.isError ? (
          <View style={styles.staleNoticeWrap}>
            <CommerceDetailUnavailableInline
              title={tListing('pdpStates.refreshFailedTitle')}
              body={isOffline
                ? tListing('pdpStates.staleOfflineBody')
                : tListing('pdpStates.staleBody')}
              icon="refresh-outline"
              onRetry={() => data.refetch()}
            />
          </View>
        ) : null}

        {/* ── Zone B — Identity seam ──
            Direct keeps critical copy off arbitrary seller photography.
            Media establishes desire first; the stable editorial canvas
            then owns brand, identity and price. The dock is the only
            actionable repetition of that price. Per 2026 PDP research:
            the buyer sees *what* and *how much* before *who*. */}
        <CommerceIdentityBlock
          key={item.id}
          onLayout={handleIdentityLayout}
          item={item}
          displayTitle={displayTitle}
          formattedPrice={formattedPrice}
          formattedOriginal={formattedOriginal}
          hasDiscount={hasDiscount}
          discountPercent={discountPercent}
          priceIzeText={priceIzeText}
          attributeLine={attributeLine}
          socialProofLine={socialProofLine}
          onSocialProofPress={
            !capabilities.isOwner && typeof item.likes === 'number' && item.likes > 0
              ? () => setLikersOpen(true)
              : undefined
          }
          socialProofA11y={
            typeof item.likes === 'number' && item.likes > 0
              ? tListing('likers.lineA11y', { count: item.likes })
              : undefined
          }
          isCompactScreen={isCompactScreen}
          onConditionPress={() => overlay.open.conditionInfo()}
          onSizeGuidePress={() => overlay.open.sizeGuide()}
        />

        {/* The people behind the like count — fetched on open, honest on
            failure, boundedness stated. Owners never trigger it. */}
        <ListingLikersSheet
          visible={likersOpen}
          listingId={item.id}
          onClose={() => setLikersOpen(false)}
        />

        {/* Seller identity belongs in the first decision seam: the buyer should
            know who stands behind the listing before reading trust promises or
            reaching the sticky purchase action. This is the existing canonical
            seller strip (with its real follow/message/shop handlers), moved up
            from below the description so source and price are read together. */}
        <ItemDetailSellerSection
          seller={seller}
          isOwner={capabilities.isOwner}
          isSellerBlocked={isSellerBlocked}
          isFollowing={seller?.isFollowing ?? false}
          isFollowPending={sellerFollowMutation.isPending}
          onFollow={() => {
            if (!requireAuth('follow_seller')) return;
            sellerFollowMutation.mutate(!(seller?.isFollowing ?? false), {
              onSuccess: (data) => {
                show(data.isFollowing ? tListing('pdpStates.followedSeller') : tListing('pdpStates.unfollowedSeller'), 'success');
              },
              onError: () => {
                show(tListing('pdpStates.followFailed'), 'error');
              },
            });
          }}
          onMessage={handleMessageSeller}
          onViewShop={handleViewSeller}
        />

        {/* ── Zone B2 — Transactional trust, BEFORE commitment ──
            The fully backend-gated trust band (Buyer Protection / Secure
            checkout / Member since / Reviews) sits directly under price and
            title, ahead of every commercial term and ahead of the always-on
            Buy-now dock. A buyer can read what covers the trade before they
            can act on the primary CTA, instead of meeting these facts only
            at the bottom of the page. Single mount — this band is no longer
            duplicated in the footer tail. Every row self-omits without a
            backing server field; no badge is fabricated. */}
        <ItemDetailTrustBlock
          seller={seller}
          commerce={commerce}
          canTransact={
            (capabilities.canBuy || capabilities.canOffer)
            && seller?.reachState !== 'suspended'
            && !isSellerBlocked
          }
          onShowPurchaseDetails={() => overlay.open.purchaseDetails()}
        />

        {/* Costs, delivery and protection terms follow the trust band —
            the buyer has already seen what covers the trade. */}
        <ItemDetailBuyingSection
          commerce={commerce}
          listingId={item.id}
          quantityAvailable={quantityAvailable}
          selectedQuantity={selectedQuantity}
          onSelectQuantity={setSelectedQuantity}
          onShowPurchaseDetails={() => overlay.open.purchaseDetails()}
        />

        {/* ── Bag (local-first cart) ──
            Collect-this-listing purchase intent, beside the purchase-intent
            block. The dock's Buy now stays the primary commitment; this is the
            restrained secondary that files the item for later. Hidden unless
            the listing is actually buyable — a dead add-to-cart is worse than
            none. */}
        {item && listingIsCurrent && capabilities.isAvailable && !capabilities.isOwner
          && capabilities.canBuy && sellerCanTransact && !isSellerBlocked
          && typeof item.price === 'number' ? (
          <View style={{ marginTop: Space.md, marginBottom: Space.sm }}>
            <AppButton
              title={inCart ? tListing('detail.viewCart') : tListing('detail.addToCart')}
              variant="secondary"
              size="lg"
              onPress={handleAddToCart}
              accessibilityLabel={inCart ? tListing('detail.viewCart') : tListing('detail.addToCart')}
            />
          </View>
        ) : null}

        <CommerceTrustDossier seller={seller} />

        {/* ── Description (progressive disclosure) ──
            The listing story follows the first useful purchase facts. */}
        <ItemDetailItemDetails
          item={item}
          conditionMeta={conditionMeta}
          descriptionExpanded={descriptionExpanded}
          setDescriptionExpanded={setDescriptionExpanded}
          onOpenViewer={media.openViewer}
        />

        {/* ── Price history & market ──
            Consolidated disclosure: one inline insight surfaces the
            most material fact (price drop, sold comparables, etc.);
            the full breakdown expands on tap. */}
        <ItemDetailPriceMarket
          rows={priceInsightRows}
          summary={priceInsightSummary}
          expanded={priceHistoryExpanded}
          onToggleExpanded={() => setPriceHistoryExpanded((prev) => !prev)}
          showPriceAlert={
            // Price alerts apply to anything a buyer could still purchase —
            // not only discounted listings. Excluded for owners (no point
            // alerting on your own listing) and suspended sellers (the
            // listing cannot transact).
            capabilities.isAvailable
            && !capabilities.isOwner
            && seller?.reachState !== 'suspended'
          }
          priceAlertEnabled={priceAlertEnabled}
          priceAlertStatusKnown={priceAlertStatusKnown}
          priceAlertLoading={priceAlertLoading}
          priceAlertError={priceAlertError}
          priceAlertQueued={priceAlertQueued}
          priceAlertDeadLetter={priceAlertDeadLetter}
          priceAlertUnknown={priceAlertUnknown}
          onRetryPriceAlertStatus={retryPriceAlertStatus}
          onReviewPriceAlertSync={openPriceAlertSyncRecovery}
          onTogglePriceAlert={handleTogglePriceAlert}
        />

        {/* ── Questions & answers — inline public Q&A (web parity) ──
            The ask composer posts to the PUBLIC Q&A archive
            (/listings/:id/questions), not a DM — matching the web PDP.
            The newest threads render inline (maxItems) with a "View all"
            escape into the Q&A sheet, which remains the full archive +
            seller answer surface. The whole section keeps the existing
            honesty gate: buyers who cannot transact, owners with zero
            public questions, suspended-seller viewers and blocked
            viewers only see the section when real questions exist. */}
        {(capabilities.isAvailable && !capabilities.isOwner && seller?.reachState !== 'suspended' && !isSellerBlocked)
          || (qaSummary?.questionCount ?? listingEngagement?.questionCount) ? (
        <CommerceDetailSection variant="compact" divider>
          <ListingQA
            listingId={item.id}
            currentUserName={currentUser?.username ?? 'You'}
            isSeller={(item.sellerId ?? item.seller?.id) === currentUser?.id}
            isSellerBlocked={isSellerBlocked}
            flat
            maxItems={3}
            onViewAll={() => overlay.open.qa()}
          />
        </CommerceDetailSection>
        ) : null}

        {/* ── Seller reviews — reputation evidence, on the page ──
            The audit's PDP finding: mobile sent buyers off-page for the most
            conversion-relevant evidence block (the trust band's reviews row
            navigated away). This keeps the rating breakdown and a sample of
            real reviews here — the same Vinted/eBay construction — with the
            full paginated list one tap away. Gated on the listing's own seller
            review count, the same fact the trust band's reviews row keys on,
            so a seller with no reviews paints nothing, never a fabricated
            empty. Placed after Q&A and before the discovery surfaces: social
            proof follows the item story and precedes "you might also like". */}
        {(item.sellerId ?? seller?.id) && seller?.reviewCount != null && seller.reviewCount > 0 ? (
          <ItemDetailReviewsSection
            sellerId={(item.sellerId ?? seller?.id) as string}
            sellerLabel={seller?.username ?? null}
            onSeeAll={() => navigation.navigate('SellerReviews', {
              sellerId: (item.sellerId ?? seller?.id) as string,
              sellerName: seller?.username || undefined,
            })}
            onOpenReviewer={(userId) => openProfile(navigation, userId, currentUser?.id)}
            onOpenListing={(listingId) => openProductDetail(navigation, {
              referenceKind: 'listing',
              canonicalId: listingId,
              sourceSurface: 'ItemDetailReviews',
            })}
          />
        ) : null}

        {/* ── Zone G — Related / recommended (below fold) ──
            Bundle upsell + visual-similar grid. These are discovery
            surfaces that extend the session — they belong below all
            item-critical content. */}
        <BundleUpsellRow
          items={isSellerBlocked ? [] : bundleItems}
          currentListingId={item.id}
          shippingPayer={commerce.shippingPayer}
          onPressItem={handlePressRecommendation}
          sellerId={item.seller?.id ?? undefined}
          sellerName={item.seller?.username ?? undefined}
          onOpenBundleBag={(sellerId, sellerName) => navigation.navigate('BundleBag', { sellerId, sellerName })}
        />

        {/* More like this — backend-driven recommendations.
            Uses the similar_style section from GET /listings/:id/recommendations,
            falling back to same_brand. Per 2026 PDP research: show only when
            >=3 items are available; hide silently when fewer. */}
        <ItemDetailSimilarGrid
          sections={recommendationSections}
          itemBrand={item.brand}
          itemCategory={item.category}
          formatFromFiat={formatFromFiat}
          onPressItem={handlePressRecommendation}
          loading={data.recommendationsLoading}
          onSeeMore={handleSeeSimilar}
          onImpressionsRendered={markRecommendationsRendered}
        />

        {/* Seen in Looks — community-styled outfits featuring this item.
            Per Design.md: "Seen in Looks" below core decision info.
            Only rendered when the backend supplies real look data. */}
        {seenInLooksItems.length > 0 ? (
          <SeenInLooksRail
            items={seenInLooksItems}
            onPressItem={(look) => navigation.navigate('LookDetail', { lookId: look.id })}
          />
        ) : null}

        {/* ── Remaining backend-computed recommendation sections ──
            Every section GET /listings/:id/recommendations computes that
            is not already owned by a dedicated surface above mounts here
            as an honest horizontal rail (same_size_condition,
            better_price, complete_the_look, inspired_by_saves,
            continue_exploring, …). RecommendationRail self-omits on
            empty item lists, so a section with no real results renders
            nothing — never a padded or fabricated rail. */}
        {pdpRecommendationRails.map((section) => (
          // continue_exploring is the one section the backend keyset-pages and
          // hands a nextCursor for, so it renders as a rail that genuinely
          // continues on swipe. Every other section is a fixed rail — the
          // backend returns a bounded set for them and inventing a "more"
          // affordance there would be a lie.
          section.key === 'continue_exploring' ? (
            <ContinueExploringRail
              key={section.key}
              section={section}
              listingId={item.id}
              onPressItem={handlePressRecommendation}
              initialRequestId={data.recommendationServe.requestId}
            />
          ) : (
            <RecommendationRail
              key={section.key}
              section={section}
              listingId={item.id}
              onPressItem={handlePressRecommendation}
              onViewableItemsChanged={onRecommendationViewableItemsChanged}
            />
          )
        ))}

        {/* Recently viewed — continue-browsing module fed by the shared
            visit history this screen records into. Self-omits when the
            only entry is the current listing. */}
        <ItemDetailRecentlyViewed
          entries={recentlyViewed.entries}
          currentListingId={item.id}
          onPressItem={handlePressRecentlyViewed}
        />

        {/* Footer notices: quiet recovery rows for recommendation/sync failures.
            Transactional trust already owns its rows above; this footer must
            not be described as a second trust surface. */}
        <ItemDetailFooterNotices
          showRecsError={recsError && recommendationSections.length === 0}
          onRecsRetry={handleRecsRetry}
          hasSyncError={!!lastError}
          isSyncing={isSyncing}
          onSyncRetry={() => void refreshListings()}
        />
      </Reanimated.ScrollView>

      {/* ── Zone I — Sticky action dock ──
          Buyer: price + Buy now + Make offer.
          Seller: Manage listing.
          Sold/unavailable: factual state + one next action.
          Hidden while placeholder data is on screen — a dock quoting the
          previous listing's price with dead CTAs is worse than no dock
          for the brief swap window. */}
      {listingIsCurrent ? (
      <CommerceActionDock
        item={item}
        capabilities={capabilities}
        commerce={commerce}
        seller={seller}
        onRetrySellerEligibility={() => {
          void Promise.all([data.refetch(), data.refetchSellerTrust()]);
        }}
        sellerEligibilityRetrying={data.isFetching || data.isSellerTrustFetching}
        isSellerBlocked={isSellerBlocked}
        formattedPrice={formattedPrice}
        formattedOriginal={formattedOriginal}
        hasDiscount={hasDiscount}
        offerPending={pendingOffer != null}
        onManageListing={() => {
          if (!listingIsCurrent) return;
          navigation.navigate('ManageListing', { itemId: item.id });
        }}
        onBrowseSimilar={handleBrowseSimilar}
        interest={visibleInterestState}
        onShowInterest={interestEligible ? handleShowInterest : undefined}
        interestPending={interestPending}
        onBuyNow={() => {
          if (!listingIsCurrent) return;
          if (!sellerCanTransact || !capabilities.canBuy || isSellerBlocked) return;
          if (!requireAuth('purchase')) return;
          if (item) ProductAnalytics.checkoutStart(item.id);
          // Do not fire a success haptic before the purchase has
          // actually completed. "Buy now" navigates to checkout — it
          // does not complete the purchase. A medium impact acknowledges
          // the primary-action press; the success pattern belongs in the
          // Checkout confirmation flow.
          haptic.medium();
          navigation.navigate('Checkout', {
          itemId: item.id,
          // Only send a count when the buyer actually chose more than one: a
          // unique second-hand listing must keep the plain { itemId } route so
          // nothing downstream changes for it.
          quantity: selectedQuantity > 1 ? selectedQuantity : undefined,
        });
        }}
        onMakeOffer={() => {
          if (!listingIsCurrent) return;
          // An existing uncertain attempt must remain reviewable even when
          // fresh seller eligibility is unknown or has since closed.
          if (!pendingOffer && (!sellerCanTransact || !capabilities.canOffer || isSellerBlocked)) return;
          if (!requireAuth('purchase')) return;
          if (!pendingOffer) ProductAnalytics.offerStart(item.id);
          overlay.open.makeOffer();
        }}
        onEnquire={handleEnquire}
        onRequestViewing={handleRequestViewing}
      />
      ) : null}
      </View>

      {/* ── Sheets & modals ──
          Rendered outside the a11y-hidden content wrap so the sheet
          itself stays reachable while the content behind it is hidden. */}
      <ItemDetailSheets
        item={item}
        displayTitle={displayTitle}
        formattedPrice={formattedPrice}
        hasPrice={hasPrice}
        commerce={commerce}
        canSubmitOffer={capabilities.canOffer && capabilities.isAvailable && !isSellerBlocked
          && sellerCanTransact}
        formattedProtectionTotal={formattedProtectionTotal}
        selectedQuantity={selectedQuantity}
        conditionMeta={conditionMeta}
        isFav={isFav}
        isSeller={(item.sellerId ?? item.seller?.id) === currentUser?.id}
        currentUserName={currentUser?.username ?? 'You'}
        isSellerBlocked={isSellerBlocked}
        formatFromFiat={formatFromFiat}
        mediaItems={mediaItems}
        media={media}
        visibility={overlay.visibility}
        dismiss={overlay.dismiss}
        shareVisible={shareVisible}
        onShareDismiss={setShareVisible}
        onShare={handleShare}
        onToggleFav={handleToggleFav}
        onSearchImage={searchImageSeedUri ? handleSearchImage : undefined}
        onReport={() => navigation.navigate('Report', { type: 'item', targetId: item.id })}
        onOfferSent={(payload) => {
          overlay.dismiss.makeOffer();
          show(tListing('pdpStates.offerSent'), 'success');
          // Only navigate to Chat if the backend provisioned a real conversation.
          // If conversationId is null, the offer was created but no conversation
          // exists — stay on the detail screen rather than navigating to a dead route.
          if (payload.conversationId) {
            navigation.navigate('Chat', {
              conversationId: payload.conversationId,
              partnerUserId: payload.partnerUserId,
            });
          }
        }}
      />
    </Reanimated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  // Pin-closeup media shape (`pin_closeup_rounded_image` = 8dp →
  // `RadiusRoleValue.heroMedia`). The shared stage owns the media container
  // itself; this screen-level clip applies the closeup radius without
  // reaching into another surface's component. Bottom corners land on the
  // transparent thumbnail-strip zone, so the drawn rounding is the image's
  // top edge — the visible closeup cue.
  heroMediaClip: {
    borderRadius: RadiusRoleValue.heroMedia,
    overflow: 'hidden',
  },
  // Wraps everything behind the sheets (header, scroll content, dock) so a
  // single accessibilityElementsHidden flag covers all of it. flex:1 keeps
  // the geometry identical to the screen root it fills.
  a11yContentWrap: { flex: 1 },
  // ── Stale-data notice ──
  // Horizontal padding matches the section rhythm; the inline
  // component supplies its own vertical spacing.
  staleNoticeWrap: {
    paddingHorizontal: Space.md,
  },
});
