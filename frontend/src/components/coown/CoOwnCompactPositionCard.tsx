import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Motion } from '../../theme/motionTokens';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { LetterSpacing, Radius, Space } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { CachedImage } from '../CachedImage';
import { formatRatePercent, percentNumberToRatio } from '../../utils/currency';
import { formatFullCount } from '../../utils/numberFormat';
import { IconSize } from '../../theme/iconTokens';

// Fixed width so the card snaps cleanly inside a horizontal FlashList rail.
// Kept for backward compatibility with tests and imports.
export const COOWN_POSITION_CARD_WIDTH = 280;

export interface CoOwnCompactPositionCardProps {
  imageUri?: string | null;
  title: string;
  categoryLabel: string;
  unitPriceLabel: string;
  localReferenceLabel: string;
  unitsOwned: number;
  ownershipPct?: number | null;
  positionValueLabel: string;
  gainLossLabel?: string;
  gainLossPct?: number | null;
  portfolioWeightPct?: number;
  /** Backend-backed flag when the position needs the holder — e.g.
   * "Buyout offer — review". Renders a warning-colour line; absent
   * means nothing needs the holder. Never fabricated. */
  attentionLabel?: string;
  focalPoint?: { x: number; y: number };
  onPress: () => void;
}

/**
 * Horizontal rail card for a Co-Own position. Fixed width (280pt) so it
 * snaps inside a horizontal FlashList; vertical composition (image + identity
 * on top, hairline-separated metric row, performance footer). Role: liveMarket
 * — tabular numerics, semantic urgency colours, no fabricated confidence.
 */
export const CoOwnCompactPositionCard = React.memo(function CoOwnCompactPositionCard({
  imageUri,
  title,
  categoryLabel,
  unitPriceLabel,
  localReferenceLabel,
  unitsOwned,
  ownershipPct,
  positionValueLabel,
  gainLossLabel,
  gainLossPct,
  portfolioWeightPct,
  attentionLabel,
  focalPoint,
  onPress,
}: CoOwnCompactPositionCardProps) {
  const { colors } = useAppTheme();
  const hasGainLoss = gainLossPct != null && Number.isFinite(gainLossPct) && gainLossLabel;
  const gainDirection = (gainLossPct ?? 0) > 0 ? 'up' : (gainLossPct ?? 0) < 0 ? 'down' : 'flat';
  const gainColor = gainDirection === 'up'
    ? colors.coownUp
    : gainDirection === 'down'
      ? colors.coownDown
      : colors.textSecondary;
  // Progress tracks portfolio weight when available, otherwise ownership share.
  const share = portfolioWeightPct ?? ownershipPct;
  const progress = share != null && Number.isFinite(share) ? Math.min(100, Math.max(0, share)) : null;

  return (
    <AnimatedPressable
      onPress={onPress}
      style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
      scaleValue={0.985}
      activeOpacity={0.94}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${formatFullCount(unitsOwned)} units, ${ownershipPct != null ? `${formatRatePercent(percentNumberToRatio(ownershipPct), 2)} ownership, ` : ''} position value ${positionValueLabel}${hasGainLoss ? `, ${gainDirection} ${gainLossLabel}, ${formatRatePercent(percentNumberToRatio(Math.abs(gainLossPct ?? 0)), 2)} percent` : ''}${attentionLabel ? `, ${attentionLabel}` : ''}`}
      accessibilityHint="Opens your position"
    >
      <View style={styles.topRow}>
        <View style={styles.imageWrap}>
          <CachedImage
            uri={imageUri ?? ''}
            style={styles.image}
            contentFit="cover"
            transition={Motion.transitions.mediaLoad.duration}
            emptyLabel={categoryLabel}
            emptyIcon="diamond-outline"
            focalPoint={focalPoint}
          />
        </View>
        <View style={styles.identity}>
          <Text style={[styles.category, { color: colors.textMuted }]} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{categoryLabel}</Text>
          <Text style={[styles.title, { color: colors.textPrimary }]} numberOfLines={2} maxFontSizeMultiplier={1.25}>{title}</Text>
          <View style={styles.unitPriceRow}>
            <Text style={[styles.unitPrice, { color: colors.textPrimary }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.86} maxFontSizeMultiplier={1.25}>{unitPriceLabel}</Text>
            <Text style={[styles.localReference, { color: colors.textMuted }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.86} maxFontSizeMultiplier={1.25}>{localReferenceLabel}</Text>
          </View>
        </View>
      </View>

      <View style={[styles.metricsRow, { borderTopColor: colors.border }]}>
        <View style={styles.metric}>
          <Text style={[styles.metricLabel, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>Units</Text>
          <Text style={[styles.metricValue, { color: colors.textPrimary }]} numberOfLines={1} maxFontSizeMultiplier={1.25}>{formatFullCount(unitsOwned)}</Text>
        </View>
        {ownershipPct != null ? <View style={styles.metric}>
          <Text style={[styles.metricLabel, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>Ownership</Text>
          <Text style={[styles.metricValue, { color: colors.textPrimary }]} numberOfLines={1} maxFontSizeMultiplier={1.25}>{formatRatePercent(percentNumberToRatio(ownershipPct), 2)}</Text>
        </View> : null}
        <View style={[styles.metric, styles.valueMetric]}>
          <Text style={[styles.metricLabel, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>Value</Text>
          {/* Position value is a financial total: it reflows at large text
              sizes rather than shrinking (`adjustsFontSizeToFit`) or clipping
              (`numberOfLines`) — the same rule the readability contract sets
              for every dominant money figure. */}
          <Text style={[styles.positionValue, { color: colors.textPrimary }]}>{positionValueLabel}</Text>
        </View>
      </View>

      {attentionLabel ? (
        <View style={styles.attentionRow}>
          <AppIcon concept="error" size={IconSize.xs} color="warningText" decorative />
          <Text style={[styles.attentionText, { color: colors.warningText }]} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{attentionLabel}</Text>
        </View>
      ) : null}

      <View style={styles.footerRow}>
        <View style={styles.performanceWrap}>
          {hasGainLoss ? (
            <View style={styles.performanceRow}>
              <AppIcon
                name={gainDirection === 'up' ? 'arrow-up' : gainDirection === 'down' ? 'arrow-down' : 'remove'}
            variant="filled"
                size="micro"
                color={gainColor}
                decorative
              />
              <Text style={[styles.performanceText, { color: gainColor }]} numberOfLines={1} maxFontSizeMultiplier={1.25}>
                {gainLossLabel} · {formatRatePercent(percentNumberToRatio(gainLossPct!), 2, { signed: true })}
              </Text>
            </View>
          ) : (
            <Text style={[styles.performanceText, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>Performance unavailable</Text>
          )}
          {progress != null ? <View style={[styles.progressTrack, { backgroundColor: colors.surfaceAlt }]}>
            <View style={[styles.progressFill, { width: `${progress}%`, backgroundColor: colors.textSecondary }]} />
          </View> : null}
        </View>
        <View style={styles.viewAffordance}>
          <Text style={[styles.viewText, { color: colors.textSecondary }]} maxFontSizeMultiplier={1.25}>View position</Text>
          <AppIcon concept="forward" size="xs" color="textMuted" decorative />
        </View>
      </View>
    </AnimatedPressable>
  );
});

const styles = StyleSheet.create({
  card: {
    width: COOWN_POSITION_CARD_WIDTH,
    minHeight: 168,
    borderRadius: Radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Space.md,
    gap: Space.sm,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
  },
  imageWrap: {
    width: 60,
    height: 60,
    borderRadius: Radius.md,
    overflow: 'hidden',
    flexShrink: 0,
  },
  image: {
    width: 60,
    height: 60,
  },
  identity: {
    flex: 1,
    minWidth: 0,
    gap: Space.xxs,
  },
  category: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: LetterSpacing.caps,
    textTransform: 'uppercase',
  },
  title: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
  },
  unitPriceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: Space.xs,
    minWidth: 0,
  },
  unitPrice: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'],
    flexShrink: 0,
  },
  localReference: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'],
    flexShrink: 1,
  },
  metricsRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.sm,
    paddingTop: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  metric: {
    minWidth: 48,
    gap: Space.xxs,
  },
  valueMetric: {
    flex: 1,
    alignItems: 'flex-end',
    minWidth: 0,
  },
  metricLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  metricValue: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    fontVariant: ['tabular-nums'],
  },
  positionValue: {
    maxWidth: '100%',
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    fontVariant: ['tabular-nums'],
  },
  attentionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
  },
  attentionText: {
    flex: 1,
    minWidth: 0,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: Space.sm,
  },
  performanceWrap: {
    flex: 1,
    gap: Space.xs,
    minWidth: 0,
  },
  performanceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxsXs,
  },
  performanceText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'],
  },
  progressTrack: {
    height: 2,
    borderRadius: Radius.full,
    overflow: 'hidden',
  },
  progressFill: {
    height: 2,
    borderRadius: Radius.full,
  },
  viewAffordance: {
    height: 28,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxs,
    flexShrink: 0,
  },
  viewText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
  },
});
