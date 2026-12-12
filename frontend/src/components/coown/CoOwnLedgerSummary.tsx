import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { namespaceT } from '../../i18n/i18n';
import { LetterSpacing, Radius, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';

/**
 * A seller's own co-own activity in one row: how many positions are live,
 * paused and closed, plus what the valuation is actually resting on.
 *
 * Every word here comes from the catalogue. The component previously spelled its
 * labels as English literals ('Issued', 'Bought', 'Sold', 'Paused', 'No activity
 * yet…', 'Valuation mark', 'Stale mark'), which is why no locale-carrying screen
 * could mount it: a 13-locale hub cannot import a component that renders English.
 * The labels now resolve through `coOwn.hub.status.*` and `coOwn.hub.labels.*`,
 * the same vocabulary the position rows and the portfolio value hero already use,
 * so one state has one name everywhere it appears.
 *
 * Counts are passed in from the portfolio projection. Nothing here is derived or
 * defaulted: an unpriced portfolio renders the reason, not a zero. With no
 * positions to summarise it renders nothing — the owning screen states why.
 */
export interface CoOwnLedgerSummaryProps {
  /** Positions currently live for this seller. */
  openCount: number;
  /** Positions the issuer paused — live but not tradeable. */
  pausedCount: number;
  /** Settled positions. */
  closedCount: number;
  /** Positions with no current mark, shown as a reason beside the totals. */
  unpricedCount?: number;
  /** Whether any held position is resting on a stale mark. */
  isStaleMark?: boolean;
  /** Valuation window label, if the surface states one (e.g. "24h", "7d"). */
  windowLabel?: string;
  /** Mark timestamp, if the surface states one (e.g. "as of 14:02"). */
  markTimestamp?: string;
}

export function CoOwnLedgerSummary({
  openCount,
  pausedCount,
  closedCount,
  unpricedCount = 0,
  isStaleMark = false,
  windowLabel,
  markTimestamp,
}: CoOwnLedgerSummaryProps) {
  const { colors } = useAppTheme();
  const hubT = namespaceT('coOwn');

  // Same names the rows use for the same states. A seller reading "Trading paused"
  // in a count and "Trading paused" on the row is reading one system.
  const items: Array<{ icon: 'play-circle-outline' | 'pause-circle-outline' | 'checkmark-done-outline'; label: string; value: number }> = [
    { icon: 'play-circle-outline', label: hubT('hub.status.trading'), value: openCount },
    { icon: 'pause-circle-outline', label: hubT('hub.status.tradingPaused'), value: pausedCount },
    { icon: 'checkmark-done-outline', label: hubT('hub.status.closed'), value: closedCount },
  ];

  const total = openCount + pausedCount + closedCount;
  const hasMarkContext = isStaleMark || unpricedCount > 0 || Boolean(windowLabel) || Boolean(markTimestamp);

  // A surface with nothing to summarise renders nothing. The screens that mount
  // this already own their own empty and unavailable states (the hub's positions
  // section says why positions are missing); a second "no activity" panel under
  // them would restate the same message in a weaker voice.
  if (total === 0) return null;

  return (
    <View style={[styles.root, { borderColor: colors.border }]}>
      {items.map((item, i) => (
        <View
          key={item.label}
          style={[
            styles.item,
            // Hairlines between columns only: the row is one surface, not three cards.
            i > 0 && { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: colors.border },
          ]}
        >
          <AppIcon name={item.icon} size="compact" color="textSecondary" decorative />
          <Text
            style={[styles.itemValue, { color: item.value > 0 ? colors.textPrimary : colors.textMuted }]}
            accessibilityLabel={`${item.label}: ${item.value}`}
          >
            {item.value}
          </Text>
          <Text style={[styles.itemLabel, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.meta}>
            {item.label}
          </Text>
        </View>
      ))}

      {/* Valuation context sits beside the counts, never underneath them: what a
          portfolio value is resting on is part of reading the number. */}
      {hasMarkContext ? (
        <View
          style={[styles.metaItem, { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: colors.border }]}
          accessibilityRole="text"
          accessibilityLabel={[
            hubT('hub.labels.referenceValuation'),
            isStaleMark ? hubT('hub.labels.staleMark') : null,
            unpricedCount > 0 ? `${unpricedCount} ${hubT('hub.labels.unpriced')}` : null,
            windowLabel,
            markTimestamp,
          ].filter(Boolean).join(', ')}
        >
          {isStaleMark ? (
            // Staleness is stated in words beside the mark, never by colour alone.
            <Text style={[styles.stateText, { color: colors.warningText }]} maxFontSizeMultiplier={MAX_FONT_SCALE.meta}>
              {hubT('hub.labels.staleMark')}
            </Text>
          ) : null}
          {unpricedCount > 0 ? (
            <Text style={[styles.stateText, { color: colors.warningText }]} maxFontSizeMultiplier={MAX_FONT_SCALE.meta}>
              {`${unpricedCount} ${hubT('hub.labels.unpriced')}`}
            </Text>
          ) : null}
          {windowLabel ? (
            <Text style={[styles.windowLabel, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.meta}>
              {windowLabel}
            </Text>
          ) : null}
          {markTimestamp ? (
            <Text style={[styles.markTimestamp, { color: isStaleMark ? colors.warningText : colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.meta}>
              {markTimestamp}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const MAX_FONT_SCALE = { meta: 1.3 } as const;

const styles = StyleSheet.create({
  root: {
    flexDirection: 'row',
    alignItems: 'stretch',
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: Space.md,
  },
  item: {
    flex: 1,
    alignItems: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.sm,
  },
  itemValue: {
    fontSize: TypographyV2.priceList.size,
    fontFamily: TypographyV2.priceList.fontFamily,
    fontVariant: ['tabular-nums'],
  },
  itemLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: LetterSpacing.caps,
    textTransform: 'uppercase',
    textAlign: 'center',
  },
  stateText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    textAlign: 'center',
  },
  metaItem: {
    flex: 1.2,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.sm,
  },
  windowLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: LetterSpacing.caps,
    textTransform: 'uppercase',
    textAlign: 'center',
  },
  markTimestamp: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    textAlign: 'center',
  },
});
