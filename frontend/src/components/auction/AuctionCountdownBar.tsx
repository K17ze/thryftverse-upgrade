import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space } from '../../theme/designTokens';
import {
  TypographyV2,
  TABULAR_FIGURE_FEATURES,
  type TabularTextStyle,
} from '../../theme/typography.v2';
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

/** One declared figure treatment for the clock on the detail surface.
 *  Size, line box, tracking and both tabular forms come from the same role
 *  so a per-second repaint cannot reflow the row (finance.md CO-2). */
const TIME_FIGURE: TabularTextStyle = {
  fontFamily: TypographyV2.sectionTitle.fontFamily,
  fontVariant: ['tabular-nums'],
  fontFeatureSettings: TABULAR_FIGURE_FEATURES,
};

/**
 * Screen readers must not hear a countdown every second. The visible clock is
 * server-authoritative and ticks per second; the announced value is quantised
 * to minute boundaries and 5-second buckets in the closing minute, rounding
 * DOWN only — announcing 1m 00s at 11s left overstates a binding bid window.
 * DOCUMENTED timer a11y guidance (role=timer / aria-live=polite).
 */
function announcedMs(ms: number): number {
  if (ms <= 0) return 0;
  if (ms < 60_000) return Math.max(1_000, Math.floor(ms / 5_000) * 5_000);
  return Math.floor(ms / 60_000) * 60_000;
}

/** Split a translated "Ends in 12m 08s" around its time token so the digits
 *  alone carry visual weight. Falls back to the whole string when a locale
 *  places the token differently — never drops copy. */
function splitAtTime(sentence: string, time: string): { lead: string; tail: string } {
  const index = sentence.indexOf(time);
  if (index < 0) return { lead: sentence, tail: '' };
  return { lead: sentence.slice(0, index), tail: sentence.slice(index + time.length) };
}

/**
 * Prominent countdown bar — sits below the media stage. One tabular clock is
 * the dominant object; the verb ("Ends in"/"Starts in") and any extension note
 * are subordinate copy. Urgency is carried by glyph shape AND the danger wash
 * — never by colour alone. No separate urgency dot: competing announces were
 * the defect.
 */
export function AuctionCountdownBar({ isLive, liveMsToEnd, isUpcoming, liveMsToStart, extensionState = 'none' }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('commerce');

  if (isLive && liveMsToEnd > 0) {
    const isClosing = liveMsToEnd < 60 * 60 * 1000;
    const time = formatCountdownSentence(liveMsToEnd);
    const sentence = t('auction.dock.countdown.endsIn', { text: time });
    const { lead, tail } = splitAtTime(sentence, time);
    const extensionLabel =
      extensionState === 'extended'
        ? t('auction.extended')
        : extensionState === 'may_extend'
          ? t('auction.mayExtend')
          : null;
    const ink = isClosing ? colors.onDanger : colors.textPrimary;
    const quietInk = isClosing ? colors.onDanger : colors.textSecondary;
    return (
      <View
        style={[
          styles.countdownBar,
          { backgroundColor: isClosing ? colors.danger : colors.surface, borderBottomColor: colors.border },
        ]}
        accessibilityRole="timer"
        accessibilityLiveRegion="polite"
        accessibilityLabel={
          extensionLabel
            ? t('auction.timeRemainingExtendedA11y', {
              remaining: formatCountdownSentence(announcedMs(liveMsToEnd)),
              state: extensionLabel,
            })
            : t('auction.timeRemainingA11y', {
              remaining: formatCountdownSentence(announcedMs(liveMsToEnd)),
            })
        }
      >
        <AppIcon
          decorative
          name={isClosing ? 'alert-circle-outline' : 'time-outline'}
          size={IconSize.sm}
          color={ink}
        />
        <View style={styles.copy}>
          {/* One time run, no numberOfLines: an exact value wraps at 200% scale. */}
          <Text style={styles.line}>
            <Text style={[styles.lead, { color: quietInk }]}>{lead}</Text>
            <Text style={[styles.time, TIME_FIGURE, { color: ink }]}>{time}</Text>
            {tail ? <Text style={[styles.lead, { color: quietInk }]}>{tail}</Text> : null}
          </Text>
          {extensionLabel && (
            <Text style={[styles.suffix, { color: quietInk }]} numberOfLines={1}>
              {extensionLabel}
            </Text>
          )}
        </View>
      </View>
    );
  }

  if (isUpcoming && liveMsToStart > 0) {
    // A scheduled open is a different state from a live close: calendar glyph
    // and "Starts in" copy, not just a different wash.
    const startsSoon = liveMsToStart < 60 * 60 * 1000;
    const time = formatCountdownSentence(liveMsToStart);
    const sentence = t('auction.dock.countdown.startsIn', { text: time });
    const { lead, tail } = splitAtTime(sentence, time);
    return (
      <View
        style={[
          styles.countdownBar,
          { backgroundColor: startsSoon ? colors.warningSubtle : colors.surface, borderBottomColor: colors.border },
        ]}
        accessibilityRole="timer"
        accessibilityLiveRegion="polite"
        accessibilityLabel={t('auction.startsInA11y', { remaining: formatCountdownSentence(announcedMs(liveMsToStart)) })}
      >
        <AppIcon name="calendar-outline" size={IconSize.sm} color={startsSoon ? 'warningText' : 'brand'} decorative />
        <View style={styles.copy}>
          <Text style={styles.line}>
            <Text style={[styles.lead, { color: colors.textSecondary }]}>{lead}</Text>
            <Text style={[styles.time, TIME_FIGURE, { color: colors.textPrimary }]}>{time}</Text>
            {tail ? <Text style={[styles.lead, { color: colors.textSecondary }]}>{tail}</Text> : null}
          </Text>
        </View>
      </View>
    );
  }

  return null;
}

const styles = StyleSheet.create({
  countdownBar: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    flexWrap: 'wrap',
    gap: Space.xsSm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.smPlus,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  copy: {
    flexShrink: 1,
    gap: Space.xxs,
  },
  line: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
  },
  lead: {
    fontFamily: TypographyV2.meta.fontFamily,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  time: {
    // The dominant element: one step above body, with a fixed line box.
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    fontSize: TypographyV2.sectionTitle.size,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing,
  },
  suffix: {
    fontFamily: TypographyV2.meta.fontFamily,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
  },
});
