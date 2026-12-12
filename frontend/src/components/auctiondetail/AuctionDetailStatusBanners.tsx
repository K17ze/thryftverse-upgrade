import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space } from '../../theme/designTokens';
import {
  TypographyV2,
  TABULAR_FIGURE_FEATURES,
  type TabularTextStyle,
} from '../../theme/typography.v2';
import { useConnectivity } from '../../hooks/useConnectivity';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { CommerceDetailOfflineBanner, CommerceDetailFreshnessBanner } from '../commerce/detail';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { AuctionCountdownBar } from '../auction/AuctionCountdownBar';
import { AuctionPostEndBanners } from '../auction/AuctionPostEndBanners';
import {
  formatCountdownSentence,
  announcedCountdownMs,
  splitSentenceAtTime,
  type AuctionExtensionState,
  type PaymentDeadlineReading,
} from '../../utils/auctionDetailLogic';
import { resolveAuctionUrgencyBand } from '../../../../packages/domain/auctionStatus';

interface Props {
  // Countdown bar
  isLive: boolean;
  liveMsToEnd: number;
  isUpcoming: boolean;
  liveMsToStart: number;
  // Extended bidding — quiet suffix on the countdown bar
  extensionState?: AuctionExtensionState;
  // Freshness
  isTransitionRefreshing: boolean;
  refreshing: boolean;
  needsResync: boolean;
  resyncFailed: boolean;
  onRetry: () => void;
  // Post-end lifecycle banners
  isReserveNotMet: boolean;
  isAwaitingPayment: boolean;
  isPaymentExpired: boolean;
  isSecondChanceOffered: boolean;
  isSeller: boolean;
  viewerState: string;
  isSecondChanceRecipient: boolean;
  paymentDeadlineCountdown: PaymentDeadlineReading | null;
}

/** One declared figure treatment for the scheduled clock — the countdown bar's
 * tabular grammar (same family, both tabular forms) carried at the priceList
 * scale. For a lot that has not opened, the start time is the dominant object;
 * the starting price below it is context, so the digits get the confident
 * treatment the live close's clock gets in the bar. */
const SCHEDULED_TIME_FIGURE: TabularTextStyle = {
  fontFamily: TypographyV2.priceList.fontFamily,
  fontSize: TypographyV2.priceList.size,
  lineHeight: TypographyV2.priceList.lineHeight,
  letterSpacing: TypographyV2.priceList.letterSpacing,
  fontVariant: ['tabular-nums'],
  fontFeatureSettings: TABULAR_FIGURE_FEATURES,
};

/**
 * The scheduled state's countdown — the hero moment of an upcoming lot.
 *
 * Same grammar the bar declares for its clock (calendar glyph, quiet "Starts
 * in" lead, one tabular time run, timer role with a polite live region, the
 * shared urgency band read against the open), at the priceList figure scale
 * instead of the bar's. The two never render together: `isLive` and
 * `isUpcoming` are one resolved status, and the bar keeps the live close.
 */
function ScheduledStartCountdown({ liveMsToStart }: { liveMsToStart: number }) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('commerce');

  // A scheduled open is a different state from a live close: calendar glyph
  // and "Starts in" copy, not just a different wash. The threshold is the same
  // closing band, read against the open instead of the close.
  const startsSoon = resolveAuctionUrgencyBand(liveMsToStart) !== 'none';
  const time = formatCountdownSentence(liveMsToStart);
  const sentence = t('auction.dock.countdown.startsIn', { text: time });
  const { lead, tail } = splitSentenceAtTime(sentence, time);

  return (
    <View
      style={[
        styles.scheduledBanner,
        {
          backgroundColor: startsSoon ? colors.warningSubtle : colors.surface,
          borderBottomColor: colors.border,
        },
      ]}
      accessibilityRole="timer"
      accessibilityLiveRegion="polite"
      accessibilityLabel={t('auction.startsInA11y', {
        remaining: formatCountdownSentence(announcedCountdownMs(liveMsToStart)),
      })}
    >
      <AppIcon name="calendar-outline" size={IconSize.sm} color={startsSoon ? 'warningText' : 'brand'} decorative />
      {/* One time run, no numberOfLines: an exact value wraps at 200% scale. */}
      <Text style={styles.scheduledLine}>
        <Text style={[styles.scheduledLead, { color: colors.textSecondary }]}>{lead}</Text>
        <Text style={[SCHEDULED_TIME_FIGURE, { color: colors.textPrimary }]}>{time}</Text>
        {tail ? <Text style={[styles.scheduledLead, { color: colors.textSecondary }]}>{tail}</Text> : null}
      </Text>
    </View>
  );
}

/**
 * Status strip between the media stage and the transaction surface:
 * prominent countdown, offline banner, freshness indicator and
 * post-end lifecycle banners.
 *
 * - Countdown: the live close renders in the prominent bar; a scheduled
 *   open renders in this file's own treatment — the start countdown is the
 *   hero of that state, so it takes the zone's confident figure scale
 *   instead of the bar's live-close row.
 * - Offline banner: per spec 05 §14 the offline state must be designed,
 *   not a blank screen. Cached auction data may still be visible.
 * - Freshness: surfaces stale, reconnecting and refresh-failed states so
 *   the user never sees a live countdown that is silently disconnected.
 *   R02: realtime screens expose freshness, not just data.
 * - Post-end banners: flat, restrained bars. One icon + one line of
 *   truthful copy. No decorative chrome.
 */
export function AuctionDetailStatusBanners({
  isLive,
  liveMsToEnd,
  isUpcoming,
  liveMsToStart,
  extensionState,
  isTransitionRefreshing,
  refreshing,
  needsResync,
  resyncFailed,
  onRetry,
  isReserveNotMet,
  isAwaitingPayment,
  isPaymentExpired,
  isSecondChanceOffered,
  isSeller,
  viewerState,
  isSecondChanceRecipient,
  paymentDeadlineCountdown,
}: Props) {
  const { isOffline } = useConnectivity();

  // The scheduled start and the live close are mutually exclusive readings of
  // one resolved status. The bar owns the live close only (its former upcoming
  // branch was unreachable from here and was removed); a lot with no
  // computable start time renders neither — ScheduledStartCountdown is skipped
  // and the bar's live gate fails.
  const showScheduledStart = isUpcoming && liveMsToStart > 0;

  return (
    <>
      {showScheduledStart ? (
        <ScheduledStartCountdown liveMsToStart={liveMsToStart} />
      ) : (
        <AuctionCountdownBar
          isLive={isLive}
          liveMsToEnd={liveMsToEnd}
          extensionState={extensionState}
        />
      )}
      <CommerceDetailOfflineBanner isOffline={isOffline} />
      <CommerceDetailFreshnessBanner
        isRefreshing={isTransitionRefreshing || refreshing}
        isStale={needsResync && !isTransitionRefreshing}
        refreshFailed={resyncFailed}
        onRetry={onRetry}
      />
      <AuctionPostEndBanners
        isReserveNotMet={isReserveNotMet}
        isAwaitingPayment={isAwaitingPayment}
        isPaymentExpired={isPaymentExpired}
        isSecondChanceOffered={isSecondChanceOffered}
        isSeller={isSeller}
        viewerState={viewerState}
        isSecondChanceRecipient={isSecondChanceRecipient}
        paymentDeadlineCountdown={paymentDeadlineCountdown}
      />
    </>
  );
}

const styles = StyleSheet.create({
  // Same strip rhythm as the countdown bar — the treatment differs in figure
  // scale, not in containment: flat canvas, one hairline below.
  scheduledBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: Space.xsSm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.smPlus,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  scheduledLine: {
    flexShrink: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
  },
  // The verb stays subordinate copy — the digits carry the weight.
  scheduledLead: {
    fontFamily: TypographyV2.meta.fontFamily,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
});