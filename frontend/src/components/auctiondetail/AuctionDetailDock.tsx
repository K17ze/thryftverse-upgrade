import React from 'react';
import { Text, StyleSheet } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useAppTheme } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useConnectivity } from '../../hooks/useConnectivity';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { FontFamily, LetterSpacing } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { haptics } from '../../utils/haptics';
import { formatCountdownSentence } from '../../utils/auctionDetailLogic';
import { CommerceDetailStateDock } from '../commerce/detail';
import { RootStackParamList } from '../../navigation/types';
import type { AuctionDetail } from '../../services/marketApi';
import type { AuctionDetailPresentation } from '../../hooks/auctiondetail/useAuctionDetailPresentation';

type NavT = NativeStackNavigationProp<RootStackParamList>;

export interface AuctionDetailDockTransactions {
  isSubmittingBid: boolean;
  isSubmittingPreBid: boolean;
  watchToggling: boolean;
  isBuyNowLoading: boolean;
  isPayLoading: boolean;
  isAcceptHighestBidLoading: boolean;
  isAcceptSecondChanceLoading: boolean;
  isDeclineSecondChanceLoading: boolean;
  openBidSheet: () => void;
  openPreBidSheet: () => void;
  toggleWatch: () => Promise<void>;
  openBuyNowSheet: () => void;
  acceptHighestBid: () => Promise<void>;
  payNow: () => Promise<void>;
  acceptSecondChance: () => Promise<void>;
  declineSecondChance: () => Promise<void>;
}

interface Props {
  auction: AuctionDetail;
  derived: AuctionDetailPresentation;
  transactions: AuctionDetailDockTransactions;
  onOpenSellerActions: () => void;
}

/**
 * Zone G — sticky action dock. Shared shell dock.
 *
 * Per spec 02_AUCTION §4: the body owns the detailed terminal result;
 * the dock contains the action only. Do not repeat "You won", "Auction
 * closed", "Sold" or "Ended without bids" in both the body and the dock.
 */
export function AuctionDetailDock({
  auction,
  derived,
  transactions,
  onOpenSellerActions,
}: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('commerce');
  const { formatFromFiat } = useFormattedPrice();
  const navigation = useNavigation<NavT>();
  // Money mutations must not attempt while offline — the offline banner
  // communicates state; the dock blocks the action (matches TradeScreen).
  const { isOffline } = useConnectivity();

  const {
    isTerminal,
    viewerState,
    isSeller,
    isPostEnd,
    presentation,
    isReserveNotMet,
    isAwaitingPayment,
    isPaymentExpired,
    isSecondChanceOffered,
    isSecondChanceRecipient,
    isUpcoming,
    isLive,
    showBidControls,
    stateAction,
    buyNowAvailable,
    auctionFulfilment,
    terminalPrimaryText,
    terminalEquivalentText,
    minimumNextBidLockup,
    paymentDeadlineCountdown,
    priceText,
    priceEquivalentText,
    priceLabel,
    liveMsToEnd,
    liveMsToStart,
    auctionMediaItems,
  } = derived;

  const {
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
  } = transactions;

  // Terminal — dock carries the next valid action only.
  // The body terminal result module already shows the result
  // message and value; the dock must not duplicate it.
  if (isTerminal) {
    // Determine the next valid action for each terminal state.
    let terminalAction: { label: string; onPress: () => void; accessibilityLabel: string } | undefined;

    if (viewerState === 'won') {
      // Winner — only expose the backend-backed fulfilment action.
      terminalAction = auctionFulfilment?.orderId
        ? {
            label: auctionFulfilment.buyerNextAction ?? t('auction.dock.terminal.viewOrder'),
            onPress: () => {
              navigation.navigate('OrderDetail', { orderId: auctionFulfilment.orderId! });
            },
            accessibilityLabel: auctionFulfilment.buyerNextAction ?? t('auction.dock.a11y.viewAuctionOrder'),
          }
        : {
            label: t('auction.dock.terminal.viewPurchases'),
            onPress: () => navigation.navigate('MyOrders'),
            accessibilityLabel: t('auction.dock.a11y.purchases'),
          };
    } else if (viewerState === 'lost' || (isSeller && auction.bidCount === 0)) {
      terminalAction = {
        label: t('auction.dock.terminal.discoverSimilar'),
        onPress: () => navigation.navigate('AuctionHome'),
        accessibilityLabel: t('auction.dock.a11y.discoverSimilar'),
      };
    } else if (isSeller && auction.bidCount > 0) {
      // Seller with a sale — fulfilment next step.
      terminalAction = auctionFulfilment?.orderId
        ? {
            label: auctionFulfilment.sellerNextAction ?? t('auction.dock.terminal.viewOrder'),
            onPress: () => {
              navigation.navigate('OrderDetail', { orderId: auctionFulfilment.orderId! });
            },
            accessibilityLabel: auctionFulfilment.sellerNextAction ?? t('auction.dock.a11y.viewSaleOrder'),
          }
        : {
            label: t('auction.dock.terminal.sellerCentre'),
            onPress: () => navigation.navigate('SellerAuctionCentre'),
            accessibilityLabel: t('auction.dock.a11y.sellerCentre'),
          };
    } else {
      // Not participating (or any other terminal state) — offer
      // discovery as the next valid step so the dock is never
      // empty in a terminal state.
      terminalAction = {
        label: t('auction.dock.terminal.discoverSimilar'),
        onPress: () => navigation.navigate('AuctionHome'),
        accessibilityLabel: t('auction.dock.a11y.discoverSimilar'),
      };
    }

    return terminalAction ? (
      <CommerceDetailStateDock
        primaryAction={terminalAction}
      />
    ) : null;
  }

  // ── Post-end lifecycle states ──
  // reserve_not_met, awaiting_payment, payment_expired,
  // second_chance_offered. The body status banner communicates the
  // state; the dock carries the single next valid action. Uses
  // presentation.stateLabel for the dock badge so the dock and
  // banner stay in sync.
  if (isPostEnd) {
    const postEndBadge = presentation ? (
      <Text style={[styles.dockStateBadge, { color: colors.textPrimary }]}>
        {presentation.stateLabel}
      </Text>
    ) : undefined;

    // Reserve not met — seller can accept highest bid or relist (the
    // stateAction model's 'relist' verb was unreachable here: this
    // branch owns the dock and never routed it). Relist takes the
    // secondary slot — eBay's post-unsold grammar — and reuses the same
    // CreateAuction listingId prefill the seller centre's unsold rows
    // already navigate with.
    if (isReserveNotMet) {
      if (isSeller && auction.bidCount > 0) {
        return (
          <CommerceDetailStateDock
            stateBadge={postEndBadge}
            value={terminalPrimaryText}
            valueEquivalent={terminalEquivalentText ?? undefined}
            valueLabel={t('auction.dock.value.highestBid')}
            primaryAction={{
              label: isAcceptHighestBidLoading ? t('auction.dock.actions.accepting') : t('auction.dock.actions.acceptHighestBid'),
              onPress: () => { haptics.press(); void handleAcceptHighestBid(); },
              loading: isAcceptHighestBidLoading,
              disabled: isAcceptHighestBidLoading,
              accessibilityLabel: t('auction.dock.a11y.acceptHighestBid'),
            }}
            secondaryAction={auction.listingId
              ? {
                  label: t('auction.presentation.action.relist'),
                  onPress: () => {
                    haptics.tap();
                    navigation.navigate('CreateAuction', { listingId: auction.listingId! });
                  },
                  accessibilityLabel: t('auction.dock.a11y.relist'),
                  primary: false,
                }
              : undefined}
          />
        );
      }
      // No bids — the seller's honest next step is still relist (there
      // is no highest bid to accept).
      if (isSeller) {
        return (
          <CommerceDetailStateDock
            stateBadge={postEndBadge}
            value={terminalPrimaryText}
            valueEquivalent={terminalEquivalentText ?? undefined}
            valueLabel={t('auction.dock.value.highestBid')}
            primaryAction={auction.listingId
              ? {
                  label: t('auction.presentation.action.relist'),
                  onPress: () => {
                    haptics.tap();
                    navigation.navigate('CreateAuction', { listingId: auction.listingId! });
                  },
                  accessibilityLabel: t('auction.dock.a11y.relist'),
                }
              : {
                  label: t('auction.dock.terminal.sellerCentre'),
                  onPress: () => navigation.navigate('SellerAuctionCentre'),
                  accessibilityLabel: t('auction.dock.a11y.sellerCentre'),
                }}
            secondaryAction={{
              label: t('auction.dock.terminal.discoverSimilar'),
              onPress: () => navigation.navigate('AuctionHome'),
              accessibilityLabel: t('auction.dock.a11y.discoverSimilar'),
              primary: false,
            }}
          />
        );
      }
      return (
        <CommerceDetailStateDock
          stateBadge={postEndBadge}
          value={terminalPrimaryText}
          valueEquivalent={terminalEquivalentText ?? undefined}
          valueLabel={t('auction.dock.value.highestBid')}
          primaryAction={{
            label: t('auction.dock.terminal.discoverSimilar'),
            onPress: () => navigation.navigate('AuctionHome'),
            accessibilityLabel: t('auction.dock.a11y.discoverSimilar'),
          }}
        />
      );
    }

    // Awaiting payment — winner pays; seller/others wait.
    if (isAwaitingPayment) {
      if (viewerState === 'won') {
        return (
          <CommerceDetailStateDock
            stateBadge={postEndBadge}
            value={terminalPrimaryText}
            valueEquivalent={terminalEquivalentText ?? undefined}
            valueLabel={t('auction.dock.value.amountDue')}
            subtitle={paymentDeadlineCountdown && !paymentDeadlineCountdown.isExpired
              ? t('auction.dock.actions.payWithin', { deadline: paymentDeadlineCountdown.text })
              : undefined}
            primaryAction={{
              label: isPayLoading ? t('auction.dock.actions.processing') : t('auction.presentation.action.payNow'),
              onPress: () => { haptics.press(); void handlePayNow(); },
              loading: isPayLoading,
              disabled: isPayLoading || isOffline,
              accessibilityLabel: t('auction.dock.a11y.payNow'),
            }}
            secondaryAction={auctionFulfilment?.orderId
              ? {
                  label: t('auction.dock.terminal.viewOrder'),
                  onPress: () => navigation.navigate('OrderDetail', { orderId: auctionFulfilment.orderId! }),
                  accessibilityLabel: t('auction.dock.a11y.viewAuctionOrder'),
                  primary: false,
                }
              : undefined}
          />
        );
      }
      if (isSeller) {
        return (
          <CommerceDetailStateDock
            stateBadge={postEndBadge}
            value={terminalPrimaryText}
            valueEquivalent={terminalEquivalentText ?? undefined}
            valueLabel={t('auction.dock.value.highestBid')}
            subtitle={t('auction.dock.subtitle.awaitingPayment')}
            primaryAction={auction.listingId
              ? {
                  label: t('auction.dock.actions.manageAuction'),
                  onPress: () => navigation.navigate('ManageListing', { itemId: auction.listingId!, listingKind: 'auction' }),
                  accessibilityLabel: t('auction.dock.a11y.manageAuction'),
                }
              : {
                  label: t('auction.dock.terminal.sellerCentre'),
                  onPress: () => navigation.navigate('SellerAuctionCentre'),
                  accessibilityLabel: t('auction.dock.a11y.sellerCentre'),
                }}
            secondaryAction={{
              label: t('auction.dock.actions.more'),
              onPress: onOpenSellerActions,
              accessibilityLabel: t('auction.dock.a11y.moreActions'),
              primary: false,
            }}
          />
        );
      }
      return (
        <CommerceDetailStateDock
          stateBadge={postEndBadge}
          value={terminalPrimaryText}
          valueEquivalent={terminalEquivalentText ?? undefined}
          valueLabel={t('auction.dock.value.finalBid')}
          primaryAction={{
            label: t('auction.dock.terminal.discoverSimilar'),
            onPress: () => navigation.navigate('AuctionHome'),
            accessibilityLabel: t('auction.dock.a11y.discoverSimilar'),
          }}
        />
      );
    }

    // Payment expired / second chance offered — recipient gets
    // accept/decline; everyone else gets discovery.
    if (isPaymentExpired || isSecondChanceOffered) {
      if (isSecondChanceRecipient) {
        return (
          <CommerceDetailStateDock
            stateBadge={postEndBadge}
            value={terminalPrimaryText}
            valueEquivalent={terminalEquivalentText ?? undefined}
            valueLabel={t('auction.dock.value.secondChance')}
            subtitle={paymentDeadlineCountdown && !paymentDeadlineCountdown.isExpired
              ? t('auction.presentation.msg.secondChanceAcceptBy', { deadline: paymentDeadlineCountdown.text })
              : undefined}
            primaryAction={{
              label: isAcceptSecondChanceLoading ? t('auction.dock.actions.accepting') : t('auction.presentation.action.acceptSecondChance'),
              onPress: () => { haptics.press(); void handleAcceptSecondChance(); },
              loading: isAcceptSecondChanceLoading,
              disabled: isAcceptSecondChanceLoading,
              accessibilityLabel: t('auction.dock.a11y.acceptSecondChance'),
            }}
            secondaryAction={{
              label: isDeclineSecondChanceLoading ? t('auction.dock.actions.processing') : t('auction.presentation.action.decline'),
              onPress: () => { haptics.tap(); void handleDeclineSecondChance(); },
              loading: isDeclineSecondChanceLoading,
              disabled: isDeclineSecondChanceLoading,
              accessibilityLabel: t('auction.dock.a11y.declineSecondChance'),
              primary: false,
            }}
          />
        );
      }
      return (
        <CommerceDetailStateDock
          stateBadge={postEndBadge}
          value={terminalPrimaryText}
          valueEquivalent={terminalEquivalentText ?? undefined}
          valueLabel={t('auction.dock.value.finalBid')}
          primaryAction={{
            label: t('auction.dock.terminal.discoverSimilar'),
            onPress: () => navigation.navigate('AuctionHome'),
            accessibilityLabel: t('auction.dock.a11y.discoverSimilar'),
          }}
        />
      );
    }
  }

  // Seller view — calm state, no primary action.
  if (isSeller) {
    return (
      <CommerceDetailStateDock
        stateBadge={
          <Text style={[styles.dockStateBadge, { color: colors.textPrimary }]}>
            {t('auction.dock.live.sellerView')}
          </Text>
        }
        subtitle={
          isUpcoming
            ? t('auction.dock.live.scheduled')
            : t('auction.dock.live.bidsSoFar', { count: auction.bidCount })
        }
        primaryAction={auction.listingId
          ? {
              label: t('auction.dock.actions.manageAuction'),
              onPress: () => navigation.navigate('ManageListing', { itemId: auction.listingId!, listingKind: 'auction' }),
              accessibilityLabel: t('auction.dock.a11y.manageAuction'),
            }
          : {
              label: t('auction.dock.terminal.sellerCentre'),
              onPress: () => navigation.navigate('SellerAuctionCentre'),
              accessibilityLabel: t('auction.dock.a11y.sellerCentre'),
            }}
        secondaryAction={{
          label: t('auction.dock.actions.more'),
          onPress: onOpenSellerActions,
          accessibilityLabel: t('auction.dock.a11y.moreActions'),
          primary: false,
        }}
      />
    );
  }

  // Live bidder — current/min next bid + Place bid (+ optional Buy now).
  if (showBidControls && stateAction && stateAction.primary.type !== 'none') {
    // Split the dual-currency value: the primary unit keeps the
    // headline slot while the local-currency equivalent demotes to a
    // subordinate line — one oversized "X 1ze · £Y" string would widen
    // the value cluster and push the CTA off the dock row.
    const dockLockup = isLive && minimumNextBidLockup
      ? minimumNextBidLockup
      : { primaryText: priceText, equivalentText: priceEquivalentText };
    const dockValue = dockLockup.primaryText;
    const dockValueEquivalent = dockLockup.equivalentText;
    const dockValueLabel = isLive && auction.minimumNextBidGbp > 0
      ? t('auction.dock.value.minNextBid')
      : priceLabel;
    // Show countdown as subtitle when live so urgency follows the
    // user as they scroll — they don't need to scroll up to see
    // time remaining. Uses the same per-second format as the
    // primary state sentence for consistency.
    const dockSubtitle = isLive && liveMsToEnd > 0
      ? t('auction.dock.countdown.endsIn', { text: formatCountdownSentence(liveMsToEnd) })
      : isUpcoming && liveMsToStart > 0
        ? t('auction.dock.countdown.startsIn', { text: formatCountdownSentence(liveMsToStart) })
        : undefined;
    const primaryType = stateAction.primary.type;
    /* This override asked the dock's own vocabulary for a "Notify me"/"Watching" primary button on a
     * scheduled lot. The model already words those two labels — `presentation.state.watching` and
     * `presentation.action.notifyMe` — and it puts them in the secondary slot, because on a scheduled
     * lot the primary action is the pre-bid. No branch of the table emits a `watchAuction` primary
     * type, so this line could only ever re-label a control the model had already worded, from a
     * second home holding the same words. Removed rather than repointed. */
    const primaryLabel = stateAction.primary.label;
    return (
      <CommerceDetailStateDock
        value={dockValue}
        valueEquivalent={dockValueEquivalent ?? undefined}
        valueLabel={dockValueLabel}
        subtitle={dockSubtitle}
        thumbnailUri={auctionMediaItems[0]?.uri}
        showProtectionStrip={auction.buyerProtection ?? false}
        /* Anti-snipe rides the dock's designed notice slot — one quiet line
           inside the dock surface, directly above the commitment action, where
           the bidder actually decides. REA grounding (eBay 6.280.0.4, sha256
           799f3f3b…): the bid flow states the extension policy as a sentence
           beside the bid control (`txn_bid_bidding_extended_notice_minutes` /
           `txn_bid_extended_bidding_notice_minutes_and_seconds`, "Bids placed
           in the last %1$d minutes reset the time to %2$d minutes", with the
           item page's own education bullet `vi_pages_extended_bidding_education_
           bullet_minutes`) — policy stated where the commitment happens, never
           a coloured urgency ornament. The screen used to float this line above
           the dock region on its own padding; it now shares the dock surface
           and its hairline grammar like every other dock section. Existing
           i18n string — no invented urgency. */
        notice={derived.extensionState === 'may_extend' ? (
          <Text
            accessible
            accessibilityRole="text"
            accessibilityLabel={t('auction.finalWindowNotice')}
            style={[styles.dockRiskNotice, { color: colors.warningText }]}
            numberOfLines={2}
          >
            {t('auction.finalWindowNotice')}
          </Text>
        ) : undefined}
        primaryAction={{
          label: primaryLabel,
          onPress: () => {
            if (primaryType === 'placeBid' || primaryType === 'increaseBid' || primaryType === 'bidAgain') {
              // Sheet-open press ack — bidPlaced is reserved for the
              // confirmed commit inside BidSheet/PreBidSheet.
              haptics.tap();
              openBidSheet();
            } else if (primaryType === 'placePreBid') {
              // Scheduled lot — the commit is an absentee pre-bid; the
              // sheet owns entry/review/submit and the withdraw path.
              haptics.tap();
              openPreBidSheet();
            } else if (primaryType === 'watchAuction') {
              haptics.selection();
              void handleToggleWatch();
            } else if (primaryType === 'viewSimilar') {
              haptics.tap();
              navigation.navigate('MainTabs', { screen: 'Explore' });
            } else if (primaryType === 'viewResult') {
              // Result continuation: won auction → navigate to checkout
              // to complete payment, or to order detail if already paid.
              haptics.tap();
              if (auction.listingId) {
                navigation.navigate('Checkout', { itemId: auction.listingId });
              }
            } else if (primaryType === 'viewOutcome') {
              // Seller result continuation: navigate to seller auction
              // centre to view sale outcome and arrange shipping.
              haptics.tap();
              navigation.navigate('SellerAuctionCentre');
            } else if (primaryType === 'viewPerformance') {
              haptics.tap();
              navigation.navigate('SellerAuctionCentre');
            } else if (primaryType === 'relist') {
              // G-06: the stateAction model can emit 'relist' for an
              // unsold lot — route it to the create flow's listingId
              // prefill so the seller re-lists the same item, not a copy.
              haptics.tap();
              if (auction.listingId) {
                navigation.navigate('CreateAuction', { listingId: auction.listingId });
              } else {
                navigation.navigate('SellerAuctionCentre');
              }
            }
          },
          loading: isSubmittingBid || isSubmittingPreBid || watchToggling,
          disabled: isSubmittingBid || isSubmittingPreBid || watchToggling || isOffline,
          accessibilityLabel: primaryLabel,
        }}
        secondaryAction={
          stateAction.secondary.type === 'watchingToggle'
            ? {
                // Scheduled lots pair the pre-bid verb with the notify
                // toggle — same quiet grammar as the overflow sheet's.
                label: watchToggling ? t('auction.dock.actions.saving') : stateAction.secondary.label,
                onPress: () => { haptics.selection(); void handleToggleWatch(); },
                disabled: watchToggling || isOffline,
                loading: watchToggling,
                primary: false,
                accessibilityLabel: auction.isWatched
                  ? t('auction.dock.a11y.unwatch')
                  : t('auction.dock.a11y.watch'),
              }
            : buyNowAvailable && stateAction.secondary.type === 'buyNow'
            ? {
                // Per spec 02_AUCTION §6: button labels are
                // "Place bid", "Bid again", "Increase bid", "Buy
                // now". Price stays above buttons or inside the
                // transaction surface, not in the button label.
                label: isBuyNowLoading ? t('auction.dock.actions.processing') : t('auction.presentation.action.buyNow'),
                onPress: () => { haptics.press(); openBuyNowSheet(); },
                disabled: isBuyNowLoading || isOffline,
                loading: isBuyNowLoading,
                accessibilityLabel: t('auction.dock.a11y.buyNowFor', { price: formatFromFiat(auction.buyNowPriceGbp ?? 0, 'GBP') }),
              }
            : undefined
        }
      />
    );
  }

  return null;
}

const styles = StyleSheet.create({
  dockStateBadge: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: FontFamily.semibold,
    letterSpacing: LetterSpacing.normal,
    fontVariant: ['tabular-nums'],
  },
  // The anti-snipe notice line — the dock's quiet-notice grammar: caption
  // scale, warning ink, flat on the dock surface. No card, no badge.
  dockRiskNotice: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
  },
});
