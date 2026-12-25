import React from 'react';
import { AppIcon } from '../../common/AppIcon';
import { IconSize } from '../../../theme/iconTokens';
import { View, StyleSheet, Text, type LayoutChangeEvent } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../../theme/ThemeContext';
import { Space, Control } from '../../../theme/designTokens';
import { FontFamily } from '../../../theme/fontFamily';
import { TypographyV2, MAX_FONT_SCALE } from '../../../theme/typography.v2';
import { AnimatedPressable } from '../../AnimatedPressable';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { CommerceDetailIdentity } from './CommerceDetailIdentity';
import type { Listing } from '../../../services/listingsApi';
import { resolveSizeGuide } from '../../../domain/sizeGuide';

/** Item identity and inspectable condition/size facts directly below the photo. */
export interface CommerceIdentityBlockProps {
  onLayout?: (event: LayoutChangeEvent) => void;
  item: Listing;
  displayTitle: string;
  formattedPrice: string;
  formattedOriginal: string | null;
  hasDiscount: boolean;
  discountPercent: number | null;
  priceIzeText: string | null;
  attributeLine: string;
  socialProofLine: string | undefined;
  /** Depop ProductLikersActivity grammar (OBSERVED via REA): when provided,
   *  the social-proof line opens the likers sheet — the people behind the
   *  count. Absent (owners, fixture mode) the line stays plain text. */
  onSocialProofPress?: (() => void) | undefined;
  socialProofA11y?: string | undefined;
  isCompactScreen: boolean;
  onConditionPress: () => void;
  onSizeGuidePress: () => void;
}

export function CommerceIdentityBlock({
  onLayout,
  item,
  displayTitle,
  formattedPrice,
  formattedOriginal,
  hasDiscount,
  discountPercent,
  priceIzeText,
  attributeLine,
  socialProofLine,
  onSocialProofPress,
  socialProofA11y,
  isCompactScreen,
  onConditionPress,
  onSizeGuidePress,
}: CommerceIdentityBlockProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('listing');
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const hasSizeGuide = !!item.size && resolveSizeGuide(item.category) !== null;

  return (
    <View style={styles.editorialIdentityChapter} onLayout={onLayout}>
      <CommerceDetailIdentity
        family="direct"
        tone="canvas"
        density={isCompactScreen ? 'compact' : 'standard'}
        eyebrow={item.brand ?? item.category ?? undefined}
        title={displayTitle}
        primaryValue={formattedPrice}
        originalValue={hasDiscount && formattedOriginal ? formattedOriginal : undefined}
        discountBadge={hasDiscount && discountPercent ? `-${Math.round(discountPercent)}%` : undefined}
      />

      {priceIzeText ? (
        <Text style={styles.izeText} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{priceIzeText}</Text>
      ) : null}

      {(item.condition || attributeLine) ? (
        <View style={styles.attributeRow}>
          <View style={styles.attributeLeftCluster}>
            {item.condition ? (
              <AnimatedPressable
                onPress={onConditionPress}
                style={styles.conditionTarget}
                scaleValue={0.98}
                hapticFeedback="light"
                accessibilityLabel={t('detail.identity.conditionA11y', { condition: item.condition })}
                accessibilityRole="button"
              >
                <Text style={[styles.conditionText, { color: colors.textPrimary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                  {item.condition}
                </Text>
                <AppIcon
                  name="information-circle-outline"
                  size={IconSize.sm}
                  color={colors.textMuted}
                  decorative
                />
              </AnimatedPressable>
            ) : null}
            {attributeLine ? (
              <Text style={[styles.attributeText, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                {attributeLine}
              </Text>
            ) : null}
          </View>
          {hasSizeGuide && (
            <AnimatedPressable
              onPress={onSizeGuidePress}
              style={styles.quietTextTarget}
              scaleValue={0.98}
              hapticFeedback="light"
              accessibilityLabel={t('detail.identity.sizeGuideA11y')}
              accessibilityRole="button"
            >
              <Text style={[styles.sizeGuideLink, { color: colors.brand }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                {t('detail.identity.sizeGuide')}
              </Text>
            </AnimatedPressable>
          )}
        </View>
      ) : null}

      {socialProofLine ? (
        onSocialProofPress ? (
          <AnimatedPressable
            onPress={onSocialProofPress}
            style={styles.socialProofTarget}
            scaleValue={0.99}
            hapticFeedback="light"
            accessibilityRole="button"
            accessibilityLabel={socialProofA11y}
          >
            <Text style={[styles.socialProofInline, { color: colors.textMuted }]}>
              {socialProofLine}
            </Text>
          </AnimatedPressable>
        ) : (
          <Text style={[styles.socialProofInline, { color: colors.textMuted }]}>
            {socialProofLine}
          </Text>
        )
      ) : null}


    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  editorialIdentityChapter: {
    // CommerceDetailIdentity owns the single media-to-text inset.
    paddingTop: 0,
    paddingBottom: Space.sm,
  },
  attributeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderSubtle,
  },
  attributeLeftCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    flex: 1,
    flexWrap: 'wrap',
  },
  conditionTarget: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    minHeight: Control.row,
    paddingVertical: Space.xs,
    flexShrink: 1,
  },
  conditionText: {
    flexShrink: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.semibold,
  },
  attributeText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.regular,
    flexShrink: 1,
    fontVariant: ['tabular-nums'],
  },
  sizeGuideLink: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.semibold,
    flexShrink: 0,
  },
  quietTextTarget: {
    minHeight: Control.row,
    justifyContent: 'center',
  },
  izeText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.medium,
    paddingHorizontal: Space.md,
    paddingBottom: Space.sm,
    color: colors.textSecondary,
    letterSpacing: TypographyV2.meta.letterSpacing,
    fontVariant: ['tabular-nums'],
  },
  // Demand has its own wrapping line so it cannot squeeze product facts.
  socialProofInline: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.regular,
    letterSpacing: TypographyV2.meta.letterSpacing,
    flexShrink: 1,
    paddingHorizontal: Space.md,
    paddingBottom: Space.sm,
  },
  // The pressable wrapper keeps the line's own insets — the hit area and the
  // visible text stay one shape (no inflated grey target).
  socialProofTarget: {
    flexShrink: 1,
  },
});
