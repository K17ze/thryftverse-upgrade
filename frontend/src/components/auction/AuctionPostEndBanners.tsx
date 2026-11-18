import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, FontFamily } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';

interface PaymentDeadlineCountdown {
  text: string;
  isExpired: boolean;
}

interface Props {
  isReserveNotMet: boolean;
  isAwaitingPayment: boolean;
  isPaymentExpired: boolean;
  isSecondChanceOffered: boolean;
  isSeller: boolean;
  viewerState: string;
  isSecondChanceRecipient: boolean;
  paymentDeadlineCountdown: PaymentDeadlineCountdown | null;
}

/**
 * Post-end lifecycle status banners — flat, restrained bars using the
 * same countdownBar geometry. One icon + one line of truthful copy.
 * No decorative chrome. Colour comes from the theme.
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

  if (isReserveNotMet) {
    return (
      <View
        style={[styles.countdownBar, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}
        accessibilityLiveRegion="polite"
        accessibilityLabel="Reserve not met"
      >
        <AppIcon name="information-circle-outline" size={IconSize.sm} color="warningText" decorative />
        <Text
          style={[styles.countdownBarText, { color: colors.textPrimary }]}
          numberOfLines={2}
        >
          {isSeller
            ? 'Reserve not met — accept the highest bid or relist'
            : 'Reserve not met — the seller may accept the highest bid'}
        </Text>
      </View>
    );
  }

  if (isAwaitingPayment && viewerState === 'won' && paymentDeadlineCountdown && !paymentDeadlineCountdown.isExpired) {
    const isUrgent = paymentDeadlineCountdown.text.includes('m left') && !paymentDeadlineCountdown.text.includes('h');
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
        accessibilityLabel={`Payment deadline: ${paymentDeadlineCountdown.text}`}
      >
        {/* onDanger, not textInverse: this is ink on a danger *fill*, and
            textInverse is the inverse-surface text role (black in dark mode),
            which measured ~2:1 on the danger fill. onDanger is the family's
            on-fill white ink (8.74:1) — the same rung the live countdown bar uses. */}
        <AppIcon
          decorative
          name="time-outline"
          size={IconSize.sm}
          color={isUrgent ? colors.onDanger : colors.warningText}
        />
        <Text
          style={[
            styles.countdownBarText,
            {
              color: isUrgent ? colors.onDanger : colors.textPrimary,
              fontVariant: ['tabular-nums'],
            },
          ]}
          numberOfLines={1}
        >
          {`Pay within ${paymentDeadlineCountdown.text}`}
        </Text>
      </View>
    );
  }

  if (isAwaitingPayment && viewerState !== 'won') {
    return (
      <View
        style={[styles.countdownBar, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}
        accessibilityLiveRegion="polite"
        accessibilityLabel="Awaiting buyer payment"
      >
        <AppIcon name="time-outline" size={IconSize.sm} color="warningText" decorative />
        <Text
          style={[styles.countdownBarText, { color: colors.textPrimary }]}
          numberOfLines={1}
        >
          {isSeller ? 'Awaiting buyer payment' : 'Sold · awaiting payment'}
        </Text>
      </View>
    );
  }

  if ((isPaymentExpired || isSecondChanceOffered) && !isSecondChanceRecipient) {
    return (
      <View
        style={[styles.countdownBar, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}
        accessibilityLiveRegion="polite"
        accessibilityLabel="Payment expired"
      >
        <AppIcon name="information-circle-outline" size={IconSize.sm} color="warningText" decorative />
        <Text
          style={[styles.countdownBarText, { color: colors.textPrimary }]}
          numberOfLines={1}
        >
          {isSeller ? 'Payment expired' : 'Payment window closed'}
        </Text>
      </View>
    );
  }

  if ((isPaymentExpired || isSecondChanceOffered) && isSecondChanceRecipient) {
    return (
      <View
        style={[styles.countdownBar, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}
        accessibilityLiveRegion="polite"
        accessibilityLabel="Second chance available"
      >
        <AppIcon name="gift-outline" size={IconSize.sm} color="warningText" decorative />
        <Text
          style={[styles.countdownBarText, { color: colors.textPrimary }]}
          numberOfLines={2}
        >
          {isSecondChanceOffered
            ? 'Second chance offered to you'
            : 'Second chance available'}
          {paymentDeadlineCountdown && !paymentDeadlineCountdown.isExpired
            ? ` · ${paymentDeadlineCountdown.text}`
            : ''}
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
