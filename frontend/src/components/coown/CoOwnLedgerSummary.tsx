import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { LetterSpacing, Radius, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';

export interface CoOwnLedgerSummaryProps {
  issuedCount: number;
  boughtCount: number;
  soldCount: number;
  pausedCount: number;
  // Phase 6: mark-used + window labels
  /** Mark price used for valuation (e.g. "Last trade"). */
  markUsedLabel?: string;
  /** Valuation window label (e.g. "24h", "7d", "MTD", "All time"). */
  windowLabel?: string;
  /** Mark timestamp (e.g. "as of 14:02"). */
  markTimestamp?: string;
  /** Whether the mark is stale (>24h). */
  isStaleMark?: boolean;
  /** Localized word for a stale mark; shown beside the mark so staleness
   *  is never signalled by colour alone. */
  staleLabel?: string;
}

export function CoOwnLedgerSummary({
  issuedCount,
  boughtCount,
  soldCount,
  pausedCount,
  markUsedLabel,
  windowLabel,
  markTimestamp,
  isStaleMark,
  staleLabel,
}: CoOwnLedgerSummaryProps) {
  const { colors } = useAppTheme();

  const items: Array<{ icon: React.ComponentProps<typeof Ionicons>['name']; label: string; value: number }> = [
    { icon: 'add-circle-outline', label: 'Issued', value: issuedCount },
    { icon: 'arrow-down-circle-outline', label: 'Bought', value: boughtCount },
    { icon: 'arrow-up-circle-outline', label: 'Sold', value: soldCount },
    { icon: 'pause-circle-outline', label: 'Paused', value: pausedCount },
  ];

  const isEmpty = issuedCount === 0 && boughtCount === 0 && soldCount === 0 && pausedCount === 0;

  return (
    <View style={[styles.root, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      {isEmpty ? (
        <View style={styles.emptyWrap}>
          <AppIcon concept="receipt" size="sm" color="textMuted" decorative />
          <Text style={[styles.emptyText, { color: colors.textMuted }]}>
            No activity yet — your trades will appear here.
          </Text>
        </View>
      ) : (
        items.map((item, i) => (
        <View
          key={item.label}
          style={[
            styles.item,
            i < items.length - 1 && { borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: colors.border },
          ]}
        >
          <AppIcon name={item.icon} size="compact" color="textSecondary" decorative />
          <Text
            style={[styles.itemValue, { color: colors.textPrimary }]}
            accessibilityLabel={`${item.label}: ${item.value}`}
          >
            {item.value}
          </Text>
          <Text style={[styles.itemLabel, { color: colors.textMuted }]}>{item.label}</Text>
        </View>
      ))
      )}
      {/* Phase 6: mark-used + window labels */}
      {(markUsedLabel || windowLabel) && (
        <View
          style={[
            styles.metaItem,
            { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: colors.border },
          ]}
          accessibilityLabel={`Valuation mark${isStaleMark ? `, ${staleLabel ?? 'stale mark'}` : ''}${markUsedLabel ? `, ${markUsedLabel}` : ''}${windowLabel ? `, ${windowLabel}` : ''}${markTimestamp ? `, ${markTimestamp}` : ''}`}
        >
          {isStaleMark ? (
            <Text style={[styles.stateText, { color: colors.warningText }]}>
              {staleLabel ?? 'Stale mark'}
            </Text>
          ) : null}
          {windowLabel && (
            <Text style={[styles.windowLabel, { color: colors.textMuted }]}>
              {windowLabel}
            </Text>
          )}
          {markUsedLabel && (
            <Text
              style={[
                styles.markUsedLabel,
                { color: isStaleMark ? colors.warningText : colors.textSecondary },
              ]}
             
            >
              {markUsedLabel}
            </Text>
          )}
          {markTimestamp && (
            <Text
              style={[
                styles.markTimestamp,
                { color: isStaleMark ? colors.warningText : colors.textMuted },
              ]}
             
            >
              {markTimestamp}
            </Text>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flexDirection: 'row',
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: Space.md,
  },
  item: {
    flex: 1,
    alignItems: 'center',
    gap: Space.xs,
  },
  // Empty state
  emptyWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingVertical: Space.sm,
    paddingHorizontal: Space.md,
  },
  emptyText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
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
  },
  stateText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  // Phase 6: mark-used + window
  metaItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.xs,
  },
  windowLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.label.letterSpacing,
    textTransform: 'uppercase',
  },
  markUsedLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    textAlign: 'center',
  },
  markTimestamp: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
});
