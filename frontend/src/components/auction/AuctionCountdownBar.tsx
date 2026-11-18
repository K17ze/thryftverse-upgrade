import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, FontFamily } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { formatCountdownSentence, type AuctionExtensionState } from '../../utils/auctionDetailLogic';
import { useAppTranslation } from '../../i18n/useAppTranslation';

interface Props {
  isLive: boolean;
  liveMsToEnd: number;
  isUpcoming: boolean;
  liveMsToStart: number;
  /** Anti-sniping state — 'may_extend' while a bid inside the trigger
   *  window would push the close, 'extended' once a committed bid
   *  already has. Renders a quiet suffix on the live countdown; no
   *  extra chrome. */
  extensionState?: AuctionExtensionState;
}

/**
 * Prominent countdown timer bar — sits at the top of the content,
 * immediately below the media stage. Red background when < 1 hour
 * remaining (urgency). Shows the server-authoritative countdown so
 * the user always knows the time state without scrolling.
 */
export function AuctionCountdownBar({ isLive, liveMsToEnd, isUpcoming, liveMsToStart, extensionState = 'none' }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('commerce');

  if (isLive && liveMsToEnd > 0) {
    const isUrgent = liveMsToEnd < 60 * 60 * 1000;
    const extensionLabel =
      extensionState === 'extended'
        ? t('auction.extended')
        : extensionState === 'may_extend'
          ? t('auction.mayExtend')
          : null;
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
        accessibilityLabel={
          extensionLabel
            ? t('auction.timeRemainingExtendedA11y', {
              remaining: formatCountdownSentence(liveMsToEnd),
              state: extensionLabel,
            })
            : t('auction.timeRemainingA11y', {
              remaining: formatCountdownSentence(liveMsToEnd),
            })
        }
      >
        <AppIcon
          decorative
          name="time-outline"
          size={IconSize.sm}
          color={isUrgent ? colors.onDanger : colors.textSecondary}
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
          {t('auction.dock.countdown.endsIn', { text: formatCountdownSentence(liveMsToEnd) })}
        </Text>
        {extensionLabel && (
          <Text
            style={[
              styles.countdownBarSuffix,
              { color: isUrgent ? colors.onDanger : colors.textSecondary },
            ]}
            numberOfLines={1}
          >
            {extensionLabel}
          </Text>
        )}
        {isUrgent && (
          <View style={[styles.countdownBarUrgencyDot, { backgroundColor: colors.onDanger }]} />
        )}
      </View>
    );
  }

  if (isUpcoming && liveMsToStart > 0) {
    // Starting-soon escalation: an imminent open is a different state from a
    // lot days away, but the bar previously rendered both identically. Under
    // an hour it takes the warning wash so a bidder can scan it without reading
    // the digits; the countdown text stays the non-colour signal. This mirrors
    // the live bar's meaningful-threshold grammar (warning before danger).
    const startsSoon = liveMsToStart < 60 * 60 * 1000;
    return (
      <View
        style={[
          styles.countdownBar,
          { backgroundColor: startsSoon ? colors.warningSubtle : colors.surface, borderBottomColor: colors.border },
        ]}
        accessibilityLiveRegion="polite"
        accessibilityLabel={t('auction.startsInA11y', { remaining: formatCountdownSentence(liveMsToStart) })}
      >
        <AppIcon name="time-outline" size={IconSize.sm} color={startsSoon ? 'warningText' : 'brand'} decorative />
        <Text
          style={[styles.countdownBarText, { color: colors.textPrimary, fontVariant: ['tabular-nums'] }]}
          numberOfLines={1}
        >
          {t('auction.dock.countdown.startsIn', { text: formatCountdownSentence(liveMsToStart) })}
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
  countdownBarUrgencyDot: {
    width: Space.xsSm,
    height: Space.xsSm,
    borderRadius: (Space.xsSm) / 2,
  },
  countdownBarSuffix: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: FontFamily.regular,
    flexShrink: 0,
  },
});
