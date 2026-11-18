import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { AnimatedPressable } from '../AnimatedPressable';
import { CachedImage } from '../CachedImage';
import { ImageEmptyGraphic } from '../ImageEmptyGraphic';
import type { Listing } from '../../services/listingsApi';
import type { Listing as CatalogListing } from '../../domain';
import {
  isRecommendationLook,
  type RecommendationSection,
} from '../../platform/product';
import { CommerceDetailSection } from '../commerce/detail';
import { Space, FontFamily, AspectRatio, HitSlop } from '../../theme/designTokens';
import { TypographyV2, numericPriceListStyle, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { RadiusRoleValue } from '../../theme/surfaceRadiusRules';
import { DEFAULT_CURRENCY_CODE } from '../../constants/currencies';
import type { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { IconSize } from '../../theme/iconTokens';

type FormatFromFiat = ReturnType<typeof useFormattedPrice>['formatFromFiat'];

export interface ItemDetailSimilarGridProps {
  /** Recommendation sections from GET /listings/:id/recommendations. */
  sections: RecommendationSection[];
  /** Listing brand/category — feed the fallback discovery label. */
  itemBrand: string | null | undefined;
  itemCategory: string | null | undefined;
  formatFromFiat: FormatFromFiat;
  onPressItem: (item: Listing, sectionKey?: string, position?: number) => void;
  /** True while the recommendations query is fetching — render ratio-parity
   *  placeholders in the final grid geometry so arrival causes no layout shift. */
  loading?: boolean;
}

/**
 * "More like this" — backend-driven recommendations. Uses the
 * similar_style section, falling back to same_brand. Per 2026 PDP
 * research: shown only when >=3 items are available; hidden silently
 * when fewer.
 */
export function ItemDetailSimilarGrid({
  sections,
  itemBrand,
  itemCategory,
  formatFromFiat,
  onPressItem,
  loading = false,
}: ItemDetailSimilarGridProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('listing');

  const similarSection = sections.find((s) => s.key === 'similar_style')
    ?? sections.find((s) => s.key === 'same_brand');
  if (!similarSection || similarSection.items.length < 3) {
    return loading ? <SimilarGridSkeleton colors={colors} /> : null;
  }
  const similarItems = similarSection.items
    .filter((i): i is CatalogListing => !isRecommendationLook(i))
    .slice(0, 6) as unknown as Listing[];
  if (similarItems.length < 3) {
    return loading ? <SimilarGridSkeleton colors={colors} /> : null;
  }
  const discoveryLabel = similarSection.title || (itemBrand
    ? t('detail.similar.moreFromBrand', { brand: itemBrand })
    : itemCategory
    ? t('detail.similar.moreCategory', { category: itemCategory.toLowerCase() })
    : t('detail.similar.moreLikeThis'));

  return (
    <CommerceDetailSection label={discoveryLabel} divider variant="discovery">
      <View style={styles.moreLikeThisGrid}>
        {similarItems.map((simItem, simIndex) => {
          const simPriceFormatted = simItem.price != null
            ? formatFromFiat(simItem.price, DEFAULT_CURRENCY_CODE, { displayMode: 'fiat' })
            : null;
          return (
            <AnimatedPressable
              key={simItem.id}
              style={styles.moreLikeThisCard}
              scaleValue={0.98}
              hapticFeedback="light"
              onPress={() => onPressItem(simItem, similarSection.key, simIndex)}
              hitSlop={HitSlop.around(IconSize.hero)}
              accessibilityRole="button"
              accessibilityLabel={t('detail.similar.viewItemA11y', {
                title: `${simItem.title}${simPriceFormatted ? `, ${simPriceFormatted}` : ''}${simItem.brand ? `, ${simItem.brand}` : ''}`,
              })}
            >
              {simItem.images?.[0] ? (
                <CachedImage
                  uri={simItem.images[0]}
                  style={styles.moreLikeThisImage}
                  contentFit="cover"
                />
              ) : (
                <ImageEmptyGraphic
                  icon="shirt-outline"
                  style={styles.moreLikeThisImage}
                />
              )}
              <Text style={[styles.moreLikeThisTitle, { color: colors.textPrimary }]} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                {simItem.title}
              </Text>
              {simItem.brand ? (
                <Text style={[styles.moreLikeThisMeta, { color: colors.textMuted }]} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                  {simItem.brand}
                </Text>
              ) : null}
              {simPriceFormatted ? (
                <Text style={[styles.moreLikeThisPrice, { color: colors.textPrimary }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                  {simPriceFormatted}
                </Text>
              ) : null}
            </AnimatedPressable>
          );
        })}
      </View>
    </CommerceDetailSection>
  );
}

/** Ratio-parity continuation placeholder (Pinterest related-feed skeleton):
 *  same grid geometry as the populated state so arrival causes no layout
 *  shift. Static surface blocks — no decorative shimmer (reduced-motion safe). */
function SimilarGridSkeleton({ colors }: { colors: ReturnType<typeof useAppTheme>['colors'] }) {
  const { t } = useAppTranslation('listing');
  return (
    <CommerceDetailSection label={t('detail.similar.moreLikeThis')} divider variant="discovery">
      <View
        style={styles.moreLikeThisGrid}
        accessibilityRole="progressbar"
        accessibilityLabel={t('detail.similar.loadingA11y')}
      >
        {[0, 1].map((i) => (
          <View key={i} style={styles.moreLikeThisCard} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <View style={[styles.moreLikeThisImage, { backgroundColor: colors.surfaceAlt }]} />
            <View style={[styles.skeletonBar, { backgroundColor: colors.surfaceAlt, width: '82%' }]} />
            <View style={[styles.skeletonBar, { backgroundColor: colors.surfaceAlt, width: '46%' }]} />
          </View>
        ))}
      </View>
    </CommerceDetailSection>
  );
}

const styles = StyleSheet.create({
  // ── More like this grid ──
  // Discovery density: at least two meaningful media objects.
  // 2-column grid with gap Space.sm (8px) between cards.
  // Card internal gap 4px for text breathing room below image.
  moreLikeThisGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Space.sm,
  },
  moreLikeThisCard: {
    flex: 1,
    minWidth: '47%',
    maxWidth: '49%',
    gap: Space.xs,
  },
  moreLikeThisImage: {
    width: '100%',
    aspectRatio: AspectRatio.portrait,
    borderRadius: RadiusRoleValue.mediaThumbnail,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skeletonBar: {
    height: 12,
    marginTop: Space.xs,
  },
  moreLikeThisPrice: {
    // Canonical card/list price grammar — `priceList` 20/28/700 tabular,
    // the same role CommerceDetailMetricRow and the feed tiles draw from,
    // instead of a one-off 14pt semibold.
    ...numericPriceListStyle,
    marginTop: Space.xxs,
  },
  moreLikeThisTitle: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: FontFamily.medium,
  },
  moreLikeThisMeta: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.regular,
    fontVariant: ['tabular-nums'],
  },
});
