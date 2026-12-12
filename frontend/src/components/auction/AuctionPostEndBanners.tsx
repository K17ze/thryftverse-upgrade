import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, FontFamily } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { PaymentDeadlineReading } from '../../utils/auctionDetailLogic';

interface Props {
  isReserveNotMet: boolean;
  isAwaitingPayment: boolean;
  isPaymentExpired: boolean;
  isSecondChanceOffered: boolean;
  isSeller: boolean;
  viewerState: string;
  isSecondChanceRecipient: boolean;
  paymentDeadlineCountdown: PaymentDeadlineReading | null;
}

/**
 * Post-end lifecycle status banners — flat, restrained bars using the same countdownBar geometry.
 * One icon + one line of copy. No decorative chrome. Colour comes from the theme.
 *
 * Each branch resolves its copy once and renders that same string as both the visible line and the
 * accessibility label. The label used to be a shorter paraphrase written beside it — "Reserve not
 * met" beside "Reserve not met — the seller may accept the highest bid", "Payment deadline: 2h 14m
 * left" beside "Pay within 2h 14m left" — and a container with an accessibility label is what a
 * screen reader reads, so the sentence on the screen was the part that got lost.
 *
 * Urgency comes from `paymentDeadlineCountdown.urgency`, the band the shared clock authority
 * resolved. It used to be read off the formatted text (`includes('m left')` and no `'h'`), which is
 * a decision about English: in any other language the danger treatment silently stopped firing.
 */
export function AuctionPostEndBanners({
  isReserveNotMet,
  isAwaitingPayment,
  isPaymentExpired,
  isSecondChanceOffered,
  isSeller,
  viewerState,
  isSecondChanceRecipient,
  paymentDeadlineCountdown,
}: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('commerce');

  if (isReserveNotMet) {
    const line = isSeller
      ? t('auction.presentation.msg.reserveNotMetDetail')
      /* No shipped entry states this to the person who bid and lost to a reserve. The seller's two
       * options are catalogued (`msg.reserveNotMetDetail`), and every other entry stops at the state
       * word — which would only restate the badge the dock already carries and say nothing new. This
       * line stays English until the copy pass writes the bidder's reading of it. */
      : 'Reserve not met — the seller may accept the highest bid';
    return (
      <View
        style={[styles.countdownBar, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}
        accessibilityLiveRegion="polite"
        accessibilityLabel={line}
      >
        <AppIcon concept="info" size={IconSize.sm} color="warningText" decorative />
        <Text
          style={[styles.countdownBarText, { color: colors.textPrimary }]}
          numberOfLines={2}
        >
          {line}
        </Text>
      </View>
    );
  }

  if (isAwaitingPayment && viewerState === 'won') {
    const open = paymentDeadlineCountdown && !paymentDeadlineCountdown.isExpired;
    /* A winner with no readable payment window is still a winner who has to pay. This branch used to
     * render nothing at all in that case — the banner only existed when a deadline could be counted
     * down — so the state with the least information was the one with no statement of it. */
    const line = open
      ? t('auction.dock.actions.payWithin', { deadline: paymentDeadlineCountdown.text })
      : t('auction.presentation.msg.wonAwaiting');
    const isUrgent = open && paymentDeadlineCountdown.urgency !== 'none';
    return (
      <View
        style={[
          styles.countdownBar,
          {
            backgroundColor: isUrgent ? colors.danger : colors.surface,
            borderBottomColor: colors.border,
          },
        ]}
        accessibilityLiveRegion="polite"
        accessibilityLabel={line}
      >
        {/* onDanger, not textInverse: this is ink on a danger *fill*, and
            textInverse is the inverse-surface text role (black in dark mode),
            which measured ~2:1 on the danger fill. onDanger is the family's
            on-fill white ink (8.74:1) — the same rung the live countdown bar uses. */}
        <AppIcon
          decorative
          concept="clock"
          size={IconSize.sm}
          color={isUrgent ? colors.onDanger : colors.warningText}
        />
        <Text
          style={[
            styles.countdownBarText,
            {
              color: isUrgent ? colors.onDanger : colors.textPrimary,
              fontVariant: open ? ['tabular-nums'] : [],
            },
          ]}
          numberOfLines={2}
        >
          {line}
        </Text>
      </View>
    );
  }

  if (isAwaitingPayment && viewerState !== 'won') {
    const line = isSeller
      ? t('auction.presentation.msg.awaitingBuyerPayment')
      : t('auction.presentation.misc.soldAwaiting');
    return (
      <View
        style={[styles.countdownBar, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}
        accessibilityLiveRegion="polite"
        accessibilityLabel={line}
      >
        <AppIcon concept="clock" size={IconSize.sm} color="warningText" decorative />
        <Text
          style={[styles.countdownBarText, { color: colors.textPrimary }]}
          numberOfLines={1}
        >
          {line}
        </Text>
      </View>
    );
  }

  if ((isPaymentExpired || isSecondChanceOffered) && !isSecondChanceRecipient) {
    /* Both readings name the same fact from the two sides: the seller's own lot, and the bidder
     * waiting on someone else's payment. */
    const line = isSeller
      ? t('auction.presentation.state.paymentExpired')
      : t('auction.presentation.msg.paymentWindowClosed');
    return (
      <View
        style={[styles.countdownBar, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}
        accessibilityLiveRegion="polite"
        accessibilityLabel={line}
      >
        <AppIcon concept="info" size={IconSize.sm} color="warningText" decorative />
        <Text
          style={[styles.countdownBarText, { color: colors.textPrimary }]}
          numberOfLines={1}
        >
          {line}
        </Text>
      </View>
    );
  }

  if ((isPaymentExpired || isSecondChanceOffered) && isSecondChanceRecipient) {
    /* Reached only when the row names this viewer as the recipient, so the copy may say what to do
     * rather than describe an opportunity that may not exist. The two wordings this branch used to
     * build by hand — "offered to you" or "available", with `' · '` joining a countdown onto the end —
     * are one shipped frame. The deadline is deliberately not restated here: the accept control is in
     * the dock, which is reachable without scrolling back to this strip, and a person deciding has to
     * see the window beside the button they are pressing. The dock carries it. */
    const line = t('auction.presentation.msg.secondChanceAccept');
    return (
      <View
        style={[styles.countdownBar, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}
        accessibilityLiveRegion="polite"
        accessibilityLabel={line}
      >
        <AppIcon name="gift-outline" size={IconSize.sm} color="warningText" decorative />
        <Text
          style={[styles.countdownBarText, { color: colors.textPrimary }]}
          numberOfLines={2}
        >
          {line}
        </Text>
      </View>
    );
  }

  return null;
}

const styles = StyleSheet.create({
  countdownBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.smPlus,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  countdownBarText: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: FontFamily.bold,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
    flex: 1,
  },
});
