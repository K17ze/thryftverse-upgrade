import React, { useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
} from 'react-native';
import { AppRefreshControl } from '../components/AppRefreshControl';
import { StatusBar } from 'expo-status-bar';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Reanimated, { useSharedValue, useAnimatedScrollHandler, FadeIn } from 'react-native-reanimated';
import { useAppTheme } from '../theme/ThemeContext';
import { RootStackParamList } from '../navigation/types';
import { useA11yAudit } from '../hooks/useA11yAudit';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { useBreakpoint, useWindowGutter } from '../hooks/useBreakpoint';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { Motion } from '../theme/motionTokens';
import { Space } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { CommerceStateCanvas } from '../components/commerce';
import { CommerceDetailHeader } from '../components/commerce/detail';
import {
  buildAuctionViewModel,
  useProductSocialState,
} from '../platform/product';
import { useStore } from '../store/useStore';
import { useSignupWall } from '../hooks/useSignupWall';
import { AuctionBidTermsProvider, AuctionTerminalResult } from '../components/auction';
import {
  AuctionDetailHero,
  AuctionDetailStatusBanners,
  AuctionBidPanel,
  AuctionDetailSellerSection,
  AuctionDetailInfoSections,
  AuctionDetailDiscovery,
  AuctionDetailDock,
  AuctionDetailSheets,
} from '../components/auctiondetail';
import { useAuctionDetail } from '../hooks/useAuctionDetail';
import { useAuctionBidLedger } from '../hooks/auctiondetail/useAuctionBidLedger';
import { useAuctionDetailPresentation } from '../hooks/auctiondetail';
import {
  fetchAuctionBidTerms,
  type AuctionBidTerms,
} from '../services/auctionBidTermsApi';
import { track } from '../analytics/track';

type NavT = NativeStackNavigationProp<RootStackParamList>;
type RouteT = RouteProp<RootStackParamList, 'AuctionDetail'>;

export default function AuctionDetailScreen() {
  const a11yRef = useRef<any>(null);
  useA11yAudit(a11yRef, 'AuctionDetailScreen');
  const navigation = useNavigation<NavT>();
  const route = useRoute<RouteT>();
  const {
    auctionId,
    openBidSheet: shouldOpenBidSheet,
    initialBidAmount,
  } = route.params ?? {};
  const { requireAuth } = useSignupWall();
  const { currencySymbol } = useFormattedPrice();
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useAppTheme();
  const { t } = useAppTranslation('commerce');

  const scrollY = useSharedValue(0);
  const scrollHandler = useAnimatedScrollHandler((event) => {
    scrollY.value = event.contentOffset.y;
  });

  const {
    auction,
    bidActivity,
    loading,
    refreshing,
    error,
    relatedAuctions,
    setLoading,
    serverNowRef,
    secondClock,
    minuteClock,
    needsResync,
    resyncFailed,
    isTransitionRefreshing,
    effectiveState,
    bidSheetVisible,
    setBidSheetVisible,
    preBidSheetVisible,
    buyNowSheetVisible,
    setBuyNowSheetVisible,
    isSubmittingBid,
    isSubmittingPreBid,
    isBuyNowLoading,
    watchToggling,
    isCancelLoading,
    isPayLoading,
    isAcceptHighestBidLoading,
    isAcceptSecondChanceLoading,
    isDeclineSecondChanceLoading,
    fetchDetail,
    handleRefresh,
    handleToggleWatch,
    openBidSheet,
    closeBidSheet,
    handleSubmitBid,
    openPreBidSheet,
    closePreBidSheet,
    handleSubmitPreBid,
    handleWithdrawPreBid,
    openBuyNowSheet,
    closeBuyNowSheet,
    handleSubmitBuyNow,
    handleAcceptHighestBid,
    handlePayNow,
    handleAcceptSecondChance,
    handleDeclineSecondChance,
    handleCancelAuction,
    cancelAuctionConfirmation,
    dismissCancelAuctionConfirmation,
    handleEndEarlyAuction,
    endEarlyAuctionConfirmation,
    dismissEndEarlyAuctionConfirmation,
    isEndEarlyLoading,
    refreshDetailForTransaction,
    retractTarget,
    retractError,
    isRetractingBid,
    requestRetractBid,
    dismissRetractBid,
    confirmRetractBid,
    removeBidTarget,
    removeBidError,
    isRemovingBid,
    requestRemoveBid,
    dismissRemoveBid,
    confirmRemoveBid,
  } = useAuctionDetail(auctionId, {
    openBidSheet: shouldOpenBidSheet,
    initialBidAmount,
  });

  const [bidHistorySheetVisible, setBidHistorySheetVisible] = React.useState(false);
  // The ledger is read when a reader asks for it, not on every detail open. The detail's 20-row window
  // only seeds the sheet's first frame — the read itself is the endpoint the ledger has, and it is what
  // decides what the sheet is allowed to claim about its own completeness.
  const bidLedger = useAuctionBidLedger({
    auctionId,
    active: bidHistorySheetVisible,
    seed: bidActivity,
    revision: auction,
  });
  const [rulesSheetVisible, setRulesSheetVisible] = React.useState(false);
  const [mediaViewerVisible, setMediaViewerVisible] = React.useState(false);
  const [fullscreenMediaIndex, setFullscreenMediaIndex] = React.useState(0);
  const [overflowVisible, setOverflowVisible] = React.useState(false);
  const [sellerActionsVisible, setSellerActionsVisible] = React.useState(false);

  // ── Server-projected bid terms (GET /auctions/:id/bid-terms) ──
  // Advisory read: reserve state, anti-sniping policy + extensions used,
  // and per-viewer retraction eligibility. Re-fetched whenever the detail
  // payload's live facts move (price, bid count, or a shifted close — an
  // extension changes endsAt, a retraction changes bidCount/currentBid)
  // so the retract affordance and reserve badge never lag the lot.
  const [bidTerms, setBidTerms] = React.useState<AuctionBidTerms | null>(null);
  React.useEffect(() => {
    if (!auction?.id) return;
    let cancelled = false;
    void fetchAuctionBidTerms(auction.id).then((terms) => {
      if (!cancelled) setBidTerms(terms);
    });
    return () => { cancelled = true; };
    // Keyed on the lot's live facts, not whole-object identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auction?.id, auction?.bidCount, auction?.currentBidGbp, auction?.endsAt]);

  React.useEffect(() => {
    track('auction_viewed', { auction_id: auctionId });
  }, [auctionId]);

  const currentUser = useStore((state) => state.currentUser);

  const { isCommerceCompact: isCompact } = useBreakpoint();
  // Window-size content gutter (eBay EBAY-003): body children self-pad at
  // the 16pt keyline; the scroll container adds only the delta to the
  // resolved window gutter while the hero counter-margins back to
  // full-bleed — edge-to-edge media stays an existing contract.
  const windowGutter = useWindowGutter();
  const gutterDelta = Math.max(0, windowGutter - Space.md);
  const reducedMotion = useReducedMotion();

  // All derived presentation state — canonical detail input, timing,
  // countdown, price, presentation state, accessibility label, lifecycle
  // and viewer flags, media, terminal fulfilment labels, and dock
  // geometry. Lives in hooks/auctiondetail; relocations are verbatim.
  const derived = useAuctionDetailPresentation({
    auction,
    effectiveState,
    secondClock,
    minuteClock,
    isBuyNowLoading,
    currentUserId: currentUser?.id,
    bottomInset: insets.bottom,
    bidTerms,
  });

  // ── PRODUCT-01: unified view model + shared social state ──
  const viewModel = React.useMemo(() => {
    if (!auction) return null;
    return buildAuctionViewModel({
      auction,
      currentUserId: currentUser?.id,
      currencySymbol,
    });
  }, [auction, currentUser?.id, currencySymbol]);

  const social = useProductSocialState(viewModel);

  // Guest gating: wrap save/like actions with the soft signup wall so
  // guests can browse auctions freely but cannot commit to saving or
  // liking without an account.
  const guardedOpenCollectionPicker = React.useCallback(() => {
    if (!requireAuth('save_item')) return;
    social.openCollectionPicker();
  }, [requireAuth, social]);
  const guardedToggleLike = React.useCallback(() => {
    if (!requireAuth('save_item')) return;
    social.toggleLike();
  }, [requireAuth, social]);

  const handleTrackBid = React.useCallback(
    async (gbpAmount: number, idempotencyKey: string, maxBidGbp?: number) => {
      // The committed bid's own response is the only truthful source for
      // "my bid extended the close" — it rides back to the sheet.
      const result = await handleSubmitBid(gbpAmount, idempotencyKey, maxBidGbp);
      track('auction_bid_placed', { auction_id: auctionId, bid_amount: gbpAmount });
      return result;
    },
    [auctionId, handleSubmitBid],
  );

  if (loading) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        <CommerceStateCanvas
          state="loading"
          family="auction"
          heroFraction={isCompact ? 0.54 : 0.58}
        />
      </View>
    );
  }

  if (error) {
    return (
      <View style={styles.container}>
        <CommerceStateCanvas
          state="error"
          family="auction"
          title={t('stateCopy:variants.error.headline')}
          message={error}
          onRetry={() => {
            setLoading(true);
            void fetchDetail();
          }}
          retryLabel={t('stateCopy:actions.tryAgain')}
          secondaryActionLabel={t('stateCopy:actions.goBack')}
          onSecondaryAction={() => navigation.goBack()}
        />
      </View>
    );
  }

  if (!auction) {
    return (
      <View style={styles.container}>
        <CommerceStateCanvas
          state="unavailable"
          family="auction"
          title={t('stateCopy:variants.unavailable.headline')}
          message={t('stateCopy:variants.unavailable.body')}
          onRetry={() => navigation.navigate('AuctionHome')}
          retryLabel={t('auction.activity.browseAuctions')}
        />
      </View>
    );
  }

  const sheetVisible =
    sellerActionsVisible || bidSheetVisible || preBidSheetVisible || buyNowSheetVisible ||
    overflowVisible || bidHistorySheetVisible || rulesSheetVisible ||
    mediaViewerVisible;

  return (
    // Advisory server terms travel by context so the sheet layer — owned
    // by a different composition boundary — can read reserve state,
    // retraction eligibility, and anti-sniping policy without prop
    // plumbing through components this screen doesn't control.
    <AuctionBidTermsProvider terms={bidTerms}>
    <Reanimated.View
      ref={a11yRef}
      testID="auction-detail-screen"
      entering={reducedMotion ? FadeIn.duration(Motion.duration.instant) : FadeIn.duration(Motion.transitions.mediaLoad.duration)}
      style={[styles.container, { backgroundColor: colors.background }]}
    >
      <StatusBar style={isDark ? 'light' : 'dark'} />

      {/* ── Collapsed scrolling header ──
          Quiet glyph hit targets, no large rounded-square containers.
          Spec 02 shape system: separate hit area from visible shape. */}
      <CommerceDetailHeader
        scrollY={scrollY}
        title={auction.title}
        onBack={() => navigation.goBack()}
        rightAction={{
          icon: 'share-outline',
          label: t('common:buttons.share'),
          onPress: social.openShare,
        }}
      />

      <Reanimated.ScrollView
        showsVerticalScrollIndicator={false}
        onScroll={scrollHandler}
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingBottom: derived.scrollBottomPadding, paddingHorizontal: gutterDelta }}
        accessibilityElementsHidden={sheetVisible}
        importantForAccessibility={sheetVisible ? 'no-hide-descendants' : 'auto'}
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
        {/* ── Zone A — Media stage + collapsed media rail ── */}
        <View style={{ marginHorizontal: -gutterDelta }}>
        <AuctionDetailHero
          auction={auction}
          mediaItems={derived.auctionMediaItems}
          scrollY={scrollY}
          isCompact={isCompact}
          accessibilityLabel={derived.accessibilityLabel}
          isSavedToCollection={social.isSavedToCollection}
          isLiked={social.isLiked}
          activeIndex={fullscreenMediaIndex}
          onBack={() => navigation.goBack()}
          onShare={social.openShare}
          onOpenCollectionPicker={guardedOpenCollectionPicker}
          onToggleLike={guardedToggleLike}
          onActiveIndexChange={setFullscreenMediaIndex}
          playbackSuspended={mediaViewerVisible}
          onOpenFullscreen={(index) => {
            setFullscreenMediaIndex(index);
            setMediaViewerVisible(true);
          }}
          onOverflow={() => setOverflowVisible(true)}
        />
        </View>

        {/* ── Countdown bar + offline/freshness + post-end banners ── */}
        <AuctionDetailStatusBanners
          isLive={derived.isLive}
          liveMsToEnd={derived.liveMsToEnd}
          isUpcoming={derived.isUpcoming}
          liveMsToStart={derived.liveMsToStart}
          extensionState={derived.extensionState}
          isTransitionRefreshing={isTransitionRefreshing}
          refreshing={refreshing}
          needsResync={needsResync}
          resyncFailed={resyncFailed}
          onRetry={handleRefresh}
          isReserveNotMet={derived.isReserveNotMet}
          isAwaitingPayment={derived.isAwaitingPayment}
          isPaymentExpired={derived.isPaymentExpired}
          isSecondChanceOffered={derived.isSecondChanceOffered}
          isSeller={derived.isSeller}
          viewerState={derived.viewerState}
          isSecondChanceRecipient={derived.isSecondChanceRecipient}
          paymentDeadlineCountdown={derived.paymentDeadlineCountdown}
        />

        {/* ── Zone C — Auction transaction surface ── */}
        <AuctionBidPanel
          status={derived.auctionStatus}
          priceLabel={derived.priceLabel}
          priceText={derived.priceText}
          priceEquivalentText={derived.priceEquivalentText}
          primaryState={derived.primaryState}
          reserveStatus={derived.reserveStatus}
          subordinateStateText={derived.subordinateStateText}
          preBidCount={auction.preBidCount ?? 0}
          viewerState={derived.viewerState}
          bidCount={auction.bidCount}
          watcherCount={auction.watcherCount ?? 0}
          minimumNextBidText={derived.minimumNextBidLockup?.primaryText ?? null}
          viewerMaxBidText={derived.viewerMaxBidText}
        />

        {/* ── Terminal result — one compact module, no duplicate title/brand ──
            Spec 04 §7: "Terminal: one result state, one next valid
            action." The result state lives here; the dock carries the
            next valid action. */}
        <AuctionTerminalResult
          isTerminal={derived.isTerminal}
          isCancelled={derived.isCancelled}
          viewerState={derived.viewerState}
          isPaymentConfirmed={derived.isPaymentConfirmed}
          isSettled={derived.isSettled}
          hasValidWinner={derived.hasValidWinner}
          terminalAmountText={derived.terminalAmountText}
          winnerSubtitle={derived.winnerSubtitle}
          sellerSaleTitle={derived.sellerSaleTitle}
          sellerSubtitle={derived.sellerSubtitle}
          onDiscoverSimilar={() => navigation.navigate('AuctionHome')}
        />

        {/* ── Seller identity extension. Cancel/end-early live in the
            seller actions sheet the dock's "More" opens — one home for
            the destructive actions, with the confirmation flow. ── */}
        <AuctionDetailSellerSection
          auction={auction}
          isSeller={derived.isSeller}
        />

        {/* ── Zone E — Item details, bid activity, auction rules ── */}
        <AuctionDetailInfoSections
          auction={auction}
          bidActivity={bidActivity}
          serverNow={serverNowRef.current}
          onViewAllBids={() => setBidHistorySheetVisible(true)}
          onShowRules={() => setRulesSheetVisible(true)}
        />

        {/* ── Zone F — Discovery: related auctions + seen-in-looks rails ── */}
        <AuctionDetailDiscovery
          auction={auction}
          relatedAuctions={relatedAuctions}
          secondClock={secondClock}
        />
      </Reanimated.ScrollView>

      {/* ── Zone G — Sticky action dock ──
          Shared shell dock. Per spec 02_AUCTION §4: the body owns the
          detailed terminal result; the dock contains the action only.
          Do not repeat "You won", "Auction closed", "Sold" or "Ended
          without bids" in both the body and the dock. */}
      <View
        testID="auction-bid-dock-region"
        style={[styles.dockRegion, { backgroundColor: colors.background, borderTopColor: colors.border }]}
      >
        {/* Risk terms before commitment, shown only while the server projects
            an extension. Existing i18n string — no invented urgency. */}
        {derived.extensionState === 'may_extend' && !derived.isTerminal ? (
          <View
            accessible
            accessibilityRole="text"
            accessibilityLabel={t('auction.finalWindowNotice')}
            style={styles.riskNotice}
          >
            <Text style={[styles.riskNoticeText, { color: colors.warningText }]}>
              {t('auction.finalWindowNotice')}
            </Text>
          </View>
        ) : null}
        <AuctionDetailDock
          auction={auction}
          derived={derived}
          transactions={{
            isSubmittingBid,
            isSubmittingPreBid,
            watchToggling,
            isBuyNowLoading,
            isPayLoading,
            isAcceptHighestBidLoading,
            isAcceptSecondChanceLoading,
            isDeclineSecondChanceLoading,
            openBidSheet,
            openPreBidSheet,
            toggleWatch: handleToggleWatch,
            openBuyNowSheet,
            acceptHighestBid: handleAcceptHighestBid,
            payNow: handlePayNow,
            acceptSecondChance: handleAcceptSecondChance,
            declineSecondChance: handleDeclineSecondChance,
          }}
          onOpenSellerActions={() => setSellerActionsVisible(true)}
        />
      </View>

      {/* ── Sheets + modals (rendered outside the a11y-hidden scroll
          content so they stay reachable while open) ── */}
      <AuctionDetailSheets
        auction={auction}
        derived={derived}
        effectiveState={effectiveState}
        social={social}
        minuteClock={minuteClock}
        serverNow={serverNowRef.current}
        bidActivity={bidActivity}
        bidLedger={bidLedger}
        initialBidAmount={initialBidAmount}
        overflowVisible={overflowVisible}
        bidSheetVisible={bidSheetVisible}
        preBidSheetVisible={preBidSheetVisible}
        buyNowSheetVisible={buyNowSheetVisible}
        bidHistorySheetVisible={bidHistorySheetVisible}
        sellerActionsVisible={sellerActionsVisible}
        rulesSheetVisible={rulesSheetVisible}
        mediaViewerVisible={mediaViewerVisible}
        fullscreenMediaIndex={fullscreenMediaIndex}
        onDismissOverflow={() => setOverflowVisible(false)}
        onToggleWatch={handleToggleWatch}
        onOpenCollectionPicker={guardedOpenCollectionPicker}
        onToggleLike={guardedToggleLike}
        onDismissBidSheet={closeBidSheet}
        onSubmitBid={handleTrackBid}
        onDismissPreBidSheet={closePreBidSheet}
        onSubmitPreBid={handleSubmitPreBid}
        onWithdrawPreBid={handleWithdrawPreBid}
        onReviewBuyNow={() => {
          setBidSheetVisible(false);
          setBuyNowSheetVisible(true);
        }}
        onDismissBuyNowSheet={closeBuyNowSheet}
        onSubmitBuyNow={handleSubmitBuyNow}
        onRefreshDetail={refreshDetailForTransaction}
        onDismissBidHistory={() => setBidHistorySheetVisible(false)}
        onDismissSellerActions={() => setSellerActionsVisible(false)}
        onViewBids={() => setBidHistorySheetVisible(true)}
        onCancelAuction={handleCancelAuction}
        isCancelLoading={isCancelLoading}
        onEndEarlyAuction={handleEndEarlyAuction}
        isEndEarlyLoading={isEndEarlyLoading}
        onDismissRules={() => setRulesSheetVisible(false)}
        onMediaIndexChange={setFullscreenMediaIndex}
        onCloseMediaViewer={() => setMediaViewerVisible(false)}
        cancelAuctionConfirmation={cancelAuctionConfirmation}
        endEarlyAuctionConfirmation={endEarlyAuctionConfirmation}
        onDismissConfirmation={dismissCancelAuctionConfirmation}
        onDismissEndEarlyConfirmation={dismissEndEarlyAuctionConfirmation}
        onRetractBid={requestRetractBid}
        retractTarget={retractTarget}
        retractError={retractError}
        isRetractingBid={isRetractingBid}
        onDismissRetract={dismissRetractBid}
        onConfirmRetract={confirmRetractBid}
        onRemoveBid={requestRemoveBid}
        removeBidTarget={removeBidTarget}
        removeBidError={removeBidError}
        isRemovingBid={isRemovingBid}
        onDismissRemove={dismissRemoveBid}
        onConfirmRemove={confirmRemoveBid}
      />
    </Reanimated.View>
    </AuctionBidTermsProvider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  // A bounded dock region: the hairline separates transaction actions from
  // scrolling content. scrollBottomPadding (presentation hook) already clears
  // the dock AND the bottom safe-area inset — geometry is unchanged.
  dockRegion: {
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  riskNotice: {
    paddingHorizontal: Space.md,
    paddingTop: Space.sm,
  },
  riskNoticeText: {
    fontFamily: TypographyV2.meta.fontFamily,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
  },
});
