import React from 'react';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { useCurrencyContext } from '../../context/CurrencyContext';
import { formatCountdownSentence } from '../../utils/auctionDetailLogic';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { openProductDetail } from '../../platform/product/openProductDetail';
import { RootStackParamList } from '../../navigation/types';
import { BidSheet } from '../ui/BidSheet';
import { PreBidSheet } from '../ui/PreBidSheet';
import { BuyNowSheet } from '../ui/BuyNowSheet';
import { FullscreenMediaViewer } from '../product/FullscreenMediaViewer';
import { SaveToCollectionModal } from '../ui/SaveToCollectionModal';
import { ShareSheet } from '../ShareSheet';
import { ConfirmationSheet } from '../ConfirmationSheet';
import { AuctionOverflowSheet } from '../auction/AuctionOverflowSheet';
import { AuctionBidHistorySheet } from '../auction/AuctionBidHistorySheet';
import { AuctionRetractBidSheet } from '../auction/AuctionRetractBidSheet';
import { AuctionRemoveBidSheet } from '../auction/AuctionRemoveBidSheet';
import { AuctionRulesSheet } from '../auction/AuctionRulesSheet';
import { AuctionSellerActions } from '../auction/AuctionSellerActions';
import { useAuctionBidTerms } from '../auction/AuctionBidTermsContext';
import type { AuctionConfirmationRequest } from '../../hooks/useAuctionDetail';
import type { ProductSocialState } from '../../platform/product';
import type { AuctionEffectiveState } from '../../hooks/useServerClock';
import type {
  AuctionBidActivity,
  AuctionDetail,
  AuctionDetailResponse,
  BidRetractionReason,
  BuyNowResult,
  MarketAuctionBidResult,
  PlaceAuctionPreBidResult,
} from '../../services/marketApi';
import type { AuctionDetailPresentation } from '../../hooks/auctiondetail/useAuctionDetailPresentation';
import type { AuctionBidLedgerState } from '../../hooks/auctiondetail/useAuctionBidLedger';

type NavT = NativeStackNavigationProp<RootStackParamList>;

interface Props {
  auction: AuctionDetail;
  derived: AuctionDetailPresentation;
  effectiveState: AuctionEffectiveState | null;
  social: ProductSocialState;
  // Clocks / activity
  minuteClock: number;
  serverNow: string | null;
  bidActivity: AuctionBidActivity[];
  /** The ledger the bid-history sheet reads, with what that read can claim about itself. Owned by the
   *  screen: this component passes it to a surface that only draws it. */
  bidLedger: AuctionBidLedgerState;
  initialBidAmount?: number;
  // Sheet visibility
  overflowVisible: boolean;
  bidSheetVisible: boolean;
  preBidSheetVisible: boolean;
  buyNowSheetVisible: boolean;
  bidHistorySheetVisible: boolean;
  sellerActionsVisible: boolean;
  rulesSheetVisible: boolean;
  mediaViewerVisible: boolean;
  fullscreenMediaIndex: number;
  // Handlers
  onDismissOverflow: () => void;
  onToggleWatch: () => void;
  onOpenCollectionPicker: () => void;
  onToggleLike: () => void;
  onDismissBidSheet: () => void;
  /** Returns the committed bid's own response — `auction.extended` is
   *  the truthful per-bid extension signal the sheet renders. */
  onSubmitBid: (gbpAmount: number, idempotencyKey: string, maxBidGbp?: number) => Promise<MarketAuctionBidResult>;
  // Scheduled-auction pre-bid — the sheet owns its own stage machine;
  // these perform the write + authoritative refresh (useAuctionDetail).
  onDismissPreBidSheet: () => void;
  onSubmitPreBid: (gbpAmount: number, idempotencyKey: string, maxBidGbp?: number) => Promise<PlaceAuctionPreBidResult>;
  onWithdrawPreBid: () => Promise<{ ok: true; preBidCount: number }>;
  onReviewBuyNow: () => void;
  onDismissBuyNowSheet: () => void;
  onSubmitBuyNow: (gbpAmount: number, idempotencyKey: string) => Promise<BuyNowResult>;
  onRefreshDetail: () => Promise<AuctionDetailResponse | null>;
  onDismissBidHistory: () => void;
  onDismissSellerActions: () => void;
  onViewBids: () => void;
  onCancelAuction: () => void;
  isCancelLoading: boolean;
  /** G-07 end-early — sells a live auction to its high bidder. */
  onEndEarlyAuction: () => void;
  isEndEarlyLoading: boolean;
  onDismissRules: () => void;
  onMediaIndexChange: (index: number) => void;
  onCloseMediaViewer: () => void;
  cancelAuctionConfirmation: AuctionConfirmationRequest | null;
  endEarlyAuctionConfirmation: AuctionConfirmationRequest | null;
  onDismissConfirmation: () => void;
  onDismissEndEarlyConfirmation: () => void;
  // Bidder retract — reason-sheet state owned by useAuctionDetail.
  onRetractBid: (bid: AuctionBidActivity) => void;
  retractTarget: AuctionBidActivity | null;
  retractError: string | null;
  isRetractingBid: boolean;
  onDismissRetract: () => void;
  onConfirmRetract: (reason: BidRetractionReason) => void;
  // Seller bid removal — the seller's act on a bidder's row, with the
  // same sheet-owned error grammar.
  onRemoveBid: (bid: AuctionBidActivity) => void;
  removeBidTarget: AuctionBidActivity | null;
  removeBidError: string | null;
  isRemovingBid: boolean;
  onDismissRemove: () => void;
  onConfirmRemove: (note?: string) => void;
}

/**
 * All auction-detail sheets and modals in one place — rendered outside
 * the a11y-hidden scroll content so they stay reachable while open.
 * Order preserved from the screen: overflow, bid, buy-now, bid history,
 * seller actions, rules, fullscreen media, collection picker, share,
 * and the destructive-action confirmation sheet.
 */
export function AuctionDetailSheets({
  auction,
  derived,
  effectiveState,
  social,
  minuteClock,
  serverNow,
  bidActivity,
  bidLedger,
  initialBidAmount,
  overflowVisible,
  bidSheetVisible,
  preBidSheetVisible,
  buyNowSheetVisible,
  bidHistorySheetVisible,
  sellerActionsVisible,
  rulesSheetVisible,
  mediaViewerVisible,
  fullscreenMediaIndex,
  onDismissOverflow,
  onToggleWatch,
  onOpenCollectionPicker,
  onToggleLike,
  onDismissBidSheet,
  onSubmitBid,
  onDismissPreBidSheet,
  onSubmitPreBid,
  onWithdrawPreBid,
  onReviewBuyNow,
  onDismissBuyNowSheet,
  onSubmitBuyNow,
  onRefreshDetail,
  onDismissBidHistory,
  onDismissSellerActions,
  onViewBids,
  onCancelAuction,
  isCancelLoading,
  onEndEarlyAuction,
  isEndEarlyLoading,
  onDismissRules,
  onMediaIndexChange,
  onCloseMediaViewer,
  cancelAuctionConfirmation,
  endEarlyAuctionConfirmation,
  onDismissConfirmation,
  onDismissEndEarlyConfirmation,
  onRetractBid,
  retractTarget,
  retractError,
  isRetractingBid,
  onDismissRetract,
  onConfirmRetract,
  onRemoveBid,
  removeBidTarget,
  removeBidError,
  isRemovingBid,
  onDismissRemove,
  onConfirmRemove,
}: Props) {
  const navigation = useNavigation<NavT>();
  const { t } = useAppTranslation('commerce');
  const { formatFromFiat } = useFormattedPrice();
  const { currencyCode, fxRates } = useCurrencyContext();
  // Server-projected effective bid step — the bid sheet's increment
  // chips multiply THIS so they can never promise a step the route
  // refuses (G-14/G-25).
  const bidTerms = useAuctionBidTerms();
  const minIncrementGbp = bidTerms?.auction.minIncrementGbp;

  const {
    isSeller,
    isLive,
    auctionStatus,
    isUpcoming,
    liveMsToEnd,
    liveMsToStart,
    countdown,
    auctionFulfilment,
    auctionMediaItems,
  } = derived;

  return (
    <>
      {/* ── Overflow sheet — Watchlist, Save to collection, wishlist (lower-frequency
          actions kept off the hero per spec 04 §1). ── */}
      <AuctionOverflowSheet
        visible={overflowVisible}
        onDismiss={onDismissOverflow}
        isWatched={auction.isWatched}
        isUpcoming={isUpcoming}
        isSavedToCollection={social.isSavedToCollection}
        isLiked={social.isLiked}
        onToggleWatch={onToggleWatch}
        onShare={social.openShare}
        onOpenCollectionPicker={onOpenCollectionPicker}
        onToggleLike={onToggleLike}
      />

      {/* ── Bid transaction sheet ── */}
      <BidSheet
        visible={bidSheetVisible}
        onDismiss={onDismissBidSheet}
        auction={{
          id: auction.id,
          title: auction.title,
          imageUrl: auction.imageUrl,
          currentBidGbp: auction.currentBidGbp,
          minimumNextBidGbp: auction.minimumNextBidGbp,
          minIncrementGbp,
          endsAt: auction.endsAt,
          sellerName: auction.seller.displayName ?? auction.seller.username,
          effectiveState: effectiveState ?? 'upcoming',
          isSeller,
          extensionState: derived.extensionState,
          countdownText: isLive && liveMsToEnd > 0
            ? t('auction.dock.countdown.endsIn', { text: formatCountdownSentence(liveMsToEnd) })
            : isUpcoming && liveMsToStart > 0
              ? t('auction.dock.countdown.startsIn', { text: formatCountdownSentence(liveMsToStart) })
              : countdown.text,
        }}
        currencyCode={currencyCode}
        fxRates={fxRates}
        formatFromFiat={formatFromFiat}
        onSubmitBid={onSubmitBid}
        onRefreshDetail={onRefreshDetail}
        onReviewBuyNow={onReviewBuyNow}
        serverClockMs={minuteClock}
        initialBidAmount={initialBidAmount}
      />

      {/* ── Scheduled-auction pre-bid sheet — the wire serves the
          opening floor as minimumNextBidGbp while the lot is
          scheduled (current_bid seeds at the starting price). ── */}
      <PreBidSheet
        visible={preBidSheetVisible}
        onDismiss={onDismissPreBidSheet}
        auction={{
          id: auction.id,
          title: auction.title,
          imageUrl: auction.imageUrl,
          minimumPreBidGbp: auction.minimumNextBidGbp,
          sellerName: auction.seller.displayName ?? auction.seller.username,
          effectiveState: effectiveState ?? 'upcoming',
          isSeller,
          preBidCount: auction.preBidCount ?? 0,
          viewerPreBid: auction.viewerPreBid ?? null,
          countdownText: isUpcoming && liveMsToStart > 0
            ? t('auction.dock.countdown.startsIn', { text: formatCountdownSentence(liveMsToStart) })
            : countdown.text,
        }}
        currencyCode={currencyCode}
        fxRates={fxRates}
        formatFromFiat={formatFromFiat}
        onSubmitPreBid={onSubmitPreBid}
        onWithdrawPreBid={onWithdrawPreBid}
        onRefreshDetail={onRefreshDetail}
        serverClockMs={minuteClock}
      />

      {/* ── Buy Now transaction sheet ── */}
      <BuyNowSheet
        visible={buyNowSheetVisible}
        onDismiss={onDismissBuyNowSheet}
        auction={{
          id: auction.id,
          title: auction.title,
          imageUrl: auction.imageUrl,
          buyNowPriceGbp: auction.buyNowPriceGbp,
          sellerName: auction.seller.displayName ?? auction.seller.username,
          effectiveState: effectiveState ?? 'upcoming',
          isSeller,
        }}
        currencyCode={currencyCode}
        fxRates={fxRates}
        formatFromFiat={formatFromFiat}
        onSubmitBuyNow={onSubmitBuyNow}
        onRefreshDetail={onRefreshDetail}
        onViewOrder={(orderId) => {
          // The win provisions an order that still needs payment — route
          // the winner straight to it instead of stranding them on the
          // auction screen with a "Done" button.
          onDismissBuyNowSheet();
          navigation.navigate('OrderDetail', { orderId });
        }}
      />

      {/* ── Bid history bottom sheet ── */}
      <AuctionBidHistorySheet
        visible={bidHistorySheetVisible}
        onDismiss={onDismissBidHistory}
        ledger={bidLedger}
        serverNow={serverNow}
        formatFromFiat={formatFromFiat}
        status={auctionStatus}
        viewerIsSeller={isSeller}
        onRetractBid={onRetractBid}
        onRemoveBid={onRemoveBid}
      />

      {/* ── Retract confirm — rendered after the history sheet so it
          stacks on top while the ledger stays beneath. ── */}
      <AuctionRetractBidSheet
        bid={retractTarget}
        pending={isRetractingBid}
        error={retractError}
        formatFromFiat={formatFromFiat}
        onDismiss={onDismissRetract}
        onConfirm={onConfirmRetract}
      />

      {/* ── Seller remove-bid confirm — same stacking as the bidder's
          retract sheet; the two acts can never target the same row (the
          seller is not a bidder on their own lot). ── */}
      <AuctionRemoveBidSheet
        bid={removeBidTarget}
        pending={isRemovingBid}
        error={removeBidError}
        formatFromFiat={formatFromFiat}
        onDismiss={onDismissRemove}
        onConfirm={onConfirmRemove}
      />

      <AuctionSellerActions
        visible={sellerActionsVisible && isSeller}
        title={auction.title}
        bidCount={auction.bidCount}
        onDismiss={onDismissSellerActions}
        onViewBids={onViewBids}
        onViewListing={auction.listingId ? () => openProductDetail(navigation, {
          referenceKind: 'listing', canonicalId: auction.listingId!, sourceSurface: 'AuctionSellerActions',
        }) : undefined}
        onViewOrder={auctionFulfilment?.orderId ? () => navigation.navigate('OrderDetail', { orderId: auctionFulfilment.orderId! }) : undefined}

        onCancel={isLive || isUpcoming ? onCancelAuction : undefined}
        cancelPending={isCancelLoading}
        // G-07: end-early sells to the high bidder — only meaningful on a
        // live lot that already has bids; a bidless lot's honest end is
        // cancel (the route refuses NO_BIDS regardless).
        onEndEarly={isLive && auction.bidCount > 0 ? onEndEarlyAuction : undefined}
        endEarlyPending={isEndEarlyLoading}
      />

      {/* ── How bidding works bottom sheet ── */}
      <AuctionRulesSheet
        visible={rulesSheetVisible}
        onDismiss={onDismissRules}
      />

      {/* ── Fullscreen media viewer ── */}
      <FullscreenMediaViewer
        media={auctionMediaItems}
        initialIndex={fullscreenMediaIndex}
        visible={mediaViewerVisible}
        onActiveIndexChange={onMediaIndexChange}
        onClose={onCloseMediaViewer}
      />

      {/* ── PRODUCT-01: Save to collection + share (shared social actions) ── */}
      <SaveToCollectionModal
        visible={social.collectionModalVisible}
        itemId={auction.listingId}
        itemPreview={{ title: auction.title, imageUri: auction.imageUrl ?? undefined }}
        onClose={social.closeCollectionPicker}
      />
      <ShareSheet
        visible={social.shareVisible}
        onDismiss={social.closeShare}
        url={`https://thryftverse.com/auction/${auction.id}`}
        title={auction.title}
        contentType="auction"
        contentId={auction.id}
      />

      <ConfirmationSheet
        visible={!!cancelAuctionConfirmation}
        onDismiss={onDismissConfirmation}
        title={cancelAuctionConfirmation?.title ?? ''}
        message={cancelAuctionConfirmation?.message}
        confirmLabel={cancelAuctionConfirmation?.confirmLabel}
        cancelLabel={cancelAuctionConfirmation?.cancelLabel}
        onConfirm={() => {
          const req = cancelAuctionConfirmation;
          onDismissConfirmation();
          if (req) void req.onConfirm();
        }}
        variant={cancelAuctionConfirmation?.variant ?? 'danger'}
      />

      <ConfirmationSheet
        visible={!!endEarlyAuctionConfirmation}
        onDismiss={onDismissEndEarlyConfirmation}
        title={endEarlyAuctionConfirmation?.title ?? ''}
        message={endEarlyAuctionConfirmation?.message}
        confirmLabel={endEarlyAuctionConfirmation?.confirmLabel}
        cancelLabel={endEarlyAuctionConfirmation?.cancelLabel}
        onConfirm={() => {
          const req = endEarlyAuctionConfirmation;
          onDismissEndEarlyConfirmation();
          if (req) void req.onConfirm();
        }}
        variant={endEarlyAuctionConfirmation?.variant ?? 'danger'}
      />
    </>
  );
}
