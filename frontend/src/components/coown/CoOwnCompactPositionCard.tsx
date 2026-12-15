import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Motion } from '../../theme/motionTokens';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { LetterSpacing, PressScale, Radius, Space, ThumbSize } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { CachedImage } from '../CachedImage';
import { formatRatePercent, percentNumberToRatio } from '../../utils/currency';
import { formatFullCount } from '../../utils/numberFormat';
import { IconSize } from '../../theme/iconTokens';

// Retained for backward compatibility with imports and existing tests. The
// position surface is a flat comparable list now, not a snapping rail.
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
  /** Backend-backed flag when the position needs the holder. Never fabricated. */
  attentionLabel?: string;
  focalPoint?: { x: number; y: number };
  /** Explicit valuation state from the owner's projection. Absence of a
   *  number is a state, not a zero and not a colour: 'pending' (mark in
   *  flight), 'unknown' (no mark), 'failed' (mark fetch failed). */
  valueState?: 'available' | 'pending' | 'unknown' | 'failed';
  /** Localized state word supplied by the owner. Falls back to English when
   *  the caller has no translation context. */
  valueStateLabel?: string;
  /** Localized direction word (up / down / unchanged) supplied by the owner
   *  so the change never relies on colour or an arrow alone. */
  directionWord?: string;
  onPress: () => void;
}

const DEFAULT_STATE_LABEL: Record<Exclude<CoOwnCompactPositionCardProps['valueState'], undefined>, string> = {
  available: '',
  pending: 'Pending',
  unknown: 'Valuation unavailable',
  failed: 'Valuation failed',
};

/**
 * One comparable position row. Coinbase-grade portfolio grammar: a flat,
 * full-width row with the identity on the left and a right-aligned tabular
 * value + change on the right. No card border, no progress track, no
 * duplicated "View position" affordance — the whole row is the button.
 *
 * Money figures reflow at 200% text scaling: no `adjustsFontSizeToFit`,
 * no `numberOfLines` on the value or the change. The value state is written
 * as a word, never signalled by colour alone.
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
  attentionLabel,
  focalPoint,
  valueState,
  valueStateLabel,
  directionWord,
  onPress,
}: CoOwnCompactPositionCardProps) {
  const { colors } = useAppTheme();
  const hasNumber = Boolean(positionValueLabel) && positionValueLabel !== '\u2014';
  const state = valueState ?? (hasNumber ? 'available' : 'unknown');
  const valueText = state === 'available'
    ? positionValueLabel
    : (valueStateLabel ?? DEFAULT_STATE_LABEL[state]);

  const hasGainLoss = gainLossPct != null && Number.isFinite(gainLossPct) && Boolean(gainLossLabel);
  const gainDirection = (gainLossPct ?? 0) > 0 ? 'up' : (gainLossPct ?? 0) < 0 ? 'down' : 'flat';
  const gainColor = gainDirection === 'up'
    ? colors.coownUp
    : gainDirection === 'down'
      ? colors.coownDown
      : colors.textSecondary;
  const changeText = hasGainLoss
    ? `${gainLossLabel} \u00b7 ${formatRatePercent(percentNumberToRatio(Math.abs(gainLossPct ?? 0)), 2, { signed: false })}${directionWord ? ` \u00b7 ${directionWord}` : ''}`
    : null;

  return (
    <AnimatedPressable
      onPress={onPress}
      style={[styles.row, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}
      scaleValue={PressScale.standard}
      activeOpacity={0.92}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${formatFullCount(unitsOwned)} units, ${ownershipPct != null ? `${formatRatePercent(percentNumberToRatio(ownershipPct), 2)} ownership, ` : ''}${state === 'available' ? `value ${valueText}` : `${state} ${valueText}`}${changeText ? `, ${gainDirection} ${changeText}` : ''}${attentionLabel ? `, ${attentionLabel}` : ''}`}
      accessibilityHint="Opens your position"
    >
      <View style={styles.thumb}>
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
        <View style={styles.metaRow}>
          <Text style={[styles.meta, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
            {formatFullCount(unitsOwned)} {localReferenceLabel ? `units \u00b7 ${unitPriceLabel}` : 'units'}
          </Text>
          {ownershipPct != null ? <Text style={[styles.meta, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
            {formatRatePercent(percentNumberToRatio(ownershipPct), 2)}
          </Text> : null}
        </View>
      </View>

      <View style={styles.valueColumn}>
        <Text style={[styles.value, { color: state === 'available' ? colors.textPrimary : colors.textSecondary }]}>{valueText}</Text>
        {changeText ? (
          <Text style={[styles.change, { color: gainColor }]}>{changeText}</Text>
        ) : null}
        {attentionLabel ? (
          <View style={styles.attentionRow}>
            <AppIcon concept="error" size={IconSize.xs} color="warningText" decorative />
            <Text style={[styles.attention, { color: colors.warningText }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{attentionLabel}</Text>
          </View>
        ) : null}
      </View>
    </AnimatedPressable>
  );
});

const styles = StyleSheet.create({
  row: {
    width: '100%',
    minHeight: 76,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    paddingVertical: Space.sm,
    paddingHorizontal: Space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  thumb: {
    width: ThumbSize.row,
    height: ThumbSize.row,
    borderRadius: Radius.sm,
    overflow: 'hidden',
    flexShrink: 0,
  },
  image: {
    width: ThumbSize.row,
    height: ThumbSize.row,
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
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Space.sm,
  },
  meta: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'],
  },
  valueColumn: {
    minWidth: 96,
    maxWidth: '46%',
    flexShrink: 1,
    alignItems: 'flex-end',
    gap: Space.xxs,
  },
  value: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    fontVariant: ['tabular-nums'],
    textAlign: 'right',
  },
  change: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'],
    textAlign: 'right',
  },
  attentionRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.xxs,
  },
  attention: {
    flexShrink: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
  },
});
