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
import {
  formatCountdownSentence,
  announcedCountdownMs,
  splitSentenceAtTime,
  type AuctionExtensionState,
} from '../../utils/auctionDetailLogic';
import { resolveAuctionUrgencyBand } from '../../../../packages/domain/auctionStatus';
import { useAppTranslation } from '../../i18n/useAppTranslation';

interface Props {
  isLive: boolean;
  liveMsToEnd: number;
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
 * Prominent live-close countdown bar — sits below the media stage. One
 * tabular clock is the dominant object; the verb ("Ends in") and any
 * extension note are subordinate copy. Urgency is carried by glyph shape AND
 * the danger wash — never by colour alone. No separate urgency dot: competing
 * announces were the defect.
 *
 * This bar owns the LIVE close only. The scheduled open is the detail
 * screen's own hero treatment (ScheduledStartCountdown in
 * auctiondetail/AuctionDetailStatusBanners) at that surface's figure scale —
 * the bar's former upcoming branch was unreachable from its only consumer and
 * was removed rather than left to drift out of sync with it.
 */
export function AuctionCountdownBar({ isLive, liveMsToEnd, extensionState = 'none' }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('commerce');

  if (isLive && liveMsToEnd > 0) {
    /* Which band this close falls in is the shared authority's answer — the same reading the rails
     * beside this screen use. The bar treats both closing bands identically, because that is its
     * design (danger wash plus an alert glyph, never colour alone); what it must not do is call a
     * lot ordinary that a rail a scroll away is calling closing, which is what two hand-written
     * thresholds did. */
    const isClosing = resolveAuctionUrgencyBand(liveMsToEnd) !== 'none';
    const time = formatCountdownSentence(liveMsToEnd);
    const sentence = t('auction.dock.countdown.endsIn', { text: time });
    const { lead, tail } = splitSentenceAtTime(sentence, time);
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
              remaining: formatCountdownSentence(announcedCountdownMs(liveMsToEnd)),
              state: extensionLabel,
            })
            : t('auction.timeRemainingA11y', {
              remaining: formatCountdownSentence(announcedCountdownMs(liveMsToEnd)),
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
