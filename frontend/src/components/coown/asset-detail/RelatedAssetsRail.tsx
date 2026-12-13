/**
 * RelatedAssetsRail — "More from {issuer}" horizontal discovery rail.
 *
 * Flat horizontal scroll showing image, title, price, and availability
 * state. No card chrome per item — flat canvas, spacing, and press
 * feedback carry the structure.
 *
 * State coverage: loading (heading + rail skeleton), empty (hidden —
 * caller omits the rail), error (hidden — discovery enhancement),
 * populated.
 */
import React from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable } from 'react-native';
import { useAppTheme } from '../../../theme/ThemeContext';
import { ExchangeLayout, Space, Radius } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { FontFamily } from '../../../theme/fontFamily';
import { CachedImage } from '../../CachedImage';
import { CoOwnRelatedAssetsRailSkeleton } from '../CoOwnSkeletons';
import { formatCoOwnGbp } from '../../../utils/currency';
import type { MarketCoOwnAsset } from '../../../services/marketApi';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

export interface RelatedAssetsRailProps {
  assets: MarketCoOwnAsset[];
  loading: boolean;
  issuerUsername: string;
  onPressAsset: (assetId: string) => void;
}

export function RelatedAssetsRail({
  assets,
  loading,
  issuerUsername,
  onPressAsset,
}: RelatedAssetsRailProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('coOwn');

  if (assets.length === 0 && !loading) return null;

  return (
    <View style={styles.section}>
      <Text style={[styles.heading, { color: colors.textPrimary }]}>
        {t('detail.related.moreFrom', { issuer: issuerUsername })}
      </Text>
      {loading ? (
        <CoOwnRelatedAssetsRailSkeleton />
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.rail}
        >
          {assets.map((relAsset) => {
            const relAvailable = relAsset.availableUnits > 0;
            const relPriceLabel = relAsset.marketSnapshot?.lastExecutionPriceGbp != null
              ? formatCoOwnGbp(relAsset.marketSnapshot.lastExecutionPriceGbp)
              : formatCoOwnGbp(relAsset.unitPriceGbp);
            return (
              <Pressable
                key={relAsset.id}
                onPress={() => onPressAsset(relAsset.id)}
                style={({ pressed }) => [styles.chip, pressed && { opacity: 0.7 }]}
                accessibilityRole="button"
                accessibilityLabel={t('detail.related.itemA11y', {
                  title: relAsset.title,
                  price: relPriceLabel,
                  availability: relAvailable
                    ? t('detail.related.unitsAvailable')
                    : t('detail.related.fullyAllocated'),
                })}
              >
                {relAsset.imageUrl ? (
                  <CachedImage
                    uri={relAsset.imageUrl}
                    style={styles.image}
                    contentFit="cover"
                    accessibilityElementsHidden
                  />
                ) : (
                  // Decorative placeholder — the chip's Pressable label
                  // already carries title, price, and availability.
                  <View
                    style={[styles.image, { backgroundColor: colors.surfaceAlt }]}
                    accessibilityElementsHidden
                    importantForAccessibility="no-hide-descendants"
                  />
                )}
                <Text
                  style={[styles.title, { color: colors.textPrimary }]}
                  numberOfLines={1}
                  maxFontSizeMultiplier={1.2}
                >
                  {relAsset.title}
                </Text>
                <Text style={[styles.price, { color: colors.textSecondary }]}>
                  {relPriceLabel}
                </Text>
                <View style={styles.statusRow}>
                  <View style={[styles.dot, {
                    backgroundColor: relAvailable ? colors.success : colors.textMuted,
                  }]} />
                  <Text style={[styles.status, { color: colors.textMuted }]} numberOfLines={1}>
                    {relAvailable
                      // i18next picks the plural form from `count`, so it must
                      // stay numeric — a pre-formatted string ("1,234") breaks
                      // plural resolution and the key misses entirely.
                      ? t('detail.related.unitsLeft', { count: relAsset.availableUnits })
                      : t('detail.related.allocated')}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
}

/**
 * This rail takes its geometry from `ExchangeLayout` — its column width and the media that fills it, stated
 * once in the token table because the rail and `CoOwnRelatedAssetsRailSkeleton` are the same shape and must
 * read one value. The reasoning (including why the media is 112 and not the 84 both files used to type) is on
 * the token itself.
 */

const styles = StyleSheet.create({
  section: {
    marginTop: Space.lg,
    paddingHorizontal: Space.md,
  },
  heading: {
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: FontFamily.bold,
    marginBottom: Space.sm,
  },
  rail: {
    gap: Space.md,
    paddingRight: Space.md,
  },
  chip: {
    width: ExchangeLayout.relatedRailChipWidth,
    gap: Space.xs,
  },
  image: {
    width: '100%',
    height: ExchangeLayout.relatedRailMediaHeight,
    borderRadius: Radius.sm,
    marginBottom: Space.xs,
  },

  title: {
    fontSize: TypographyV2.caption.size,
    fontFamily: FontFamily.semibold,
    lineHeight: TypographyV2.caption.lineHeight,
  },
  price: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.medium,
    fontVariant: ['tabular-nums'],
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    marginTop: Space.xxs,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: Radius.full,
  },
  status: {
    fontSize: TypographyV2.caption.size,
    fontFamily: FontFamily.regular,
  },
});
