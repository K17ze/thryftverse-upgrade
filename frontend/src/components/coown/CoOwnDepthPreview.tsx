/**
 * CoOwnDepthPreview — mini depth-impact bar for the expanded order ticket.
 *
 * Shows what fraction of ±2% depth the proposed order would consume.
 * Uses DEPTH_COLORS (low-alpha bars) from the Phase 0 color system.
 * If the order would slip beyond visible depth, shows a warning instead.
 *
 * See docs/coown/flagship-exchange-upgrade/05 §1 (Expanded → DEPTH IMPACT).
 */

import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, Radius } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { DEPTH_COLORS } from '../../constants/colors';
import { groupedNumber } from '../../utils/currency';

export interface CoOwnDepthPreviewProps {
  /** Units the order would consume. */
  orderUnits: number;
  /** Total executable units within ±2% band. */
  depthUnits: number;
  /** True if the order would slip beyond visible depth. */
  slippageBeyondDepth: boolean;
  /** Mid price for context. */
  midPrice: number;
}

export function CoOwnDepthPreview({
  orderUnits,
  depthUnits,
  slippageBeyondDepth,
  midPrice,
}: CoOwnDepthPreviewProps) {
  const { colors } = useAppTheme();

  // Consume fraction = orderUnits / depthUnits (capped at 1.0 for the bar).
  const consumePct = depthUnits > 0
    ? Math.min(100, Math.round((orderUnits / depthUnits) * 100))
    : 0;
  const isHighImpact = consumePct >= 50;

  if (slippageBeyondDepth) {
    return (
      <View
        style={styles.container}
        accessible
        accessibilityRole="summary"
        accessibilityLabel="Depth impact: slippage beyond visible depth, use limit order"
      >
        <Text style={[styles.header, { color: colors.textMuted }]}>
          Depth impact
        </Text>
        <View style={[styles.warningRow, { backgroundColor: colors.warningSubtle }]}>
          <AppIcon concept="warning" size="xs" color="warningText" decorative />
          <Text style={[styles.warningText, { color: colors.warningText }]}>
            Slippage beyond visible depth — use limit
          </Text>
        </View>
      </View>
    );
  }

  return (
    <View
      style={styles.container}
      accessible
      accessibilityRole="summary"
      accessibilityLabel={`Depth impact: ${consumePct}% of available depth consumed`}
    >
      <Text style={[styles.header, { color: colors.textMuted }]}>
        Depth impact
      </Text>
      <View style={styles.barRow}>
        <View style={[styles.barBg, { backgroundColor: colors.surfaceAlt }]}>
          <View
            style={[
              styles.barFill,
              {
                width: `${consumePct}%`,
                backgroundColor: isHighImpact ? colors.warning : DEPTH_COLORS.bidBar,
              },
            ]}
          />
        </View>
        <Text
          style={[
            styles.barLabel,
            { color: isHighImpact ? colors.warningText : colors.textSecondary },
          ]}
        >
          {consumePct}%
        </Text>
      </View>
      <Text style={[styles.caption, { color: colors.textMuted }]}>
        consumes {consumePct}% of ±2% depth
        {midPrice > 0 && ` · mid ${groupedNumber(midPrice)} GBP`}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: Space.xs,
  },
  header: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.label.letterSpacing,
    textTransform: 'uppercase',
  },
  barRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
  },
  barBg: {
    flex: 1,
    height: 8,
    borderRadius: Radius.sm,
    overflow: 'hidden',
  },
  barFill: {
    height: 8,
    borderRadius: Radius.sm,
  },
  barLabel: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
    minWidth: 36,
    fontVariant: ['tabular-nums'],
    textAlign: 'right',
  },
  caption: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  warningRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs + 2,
    borderRadius: Radius.sm,
  },
  warningText: {
    flex: 1,
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
  },
});

export default CoOwnDepthPreview;
