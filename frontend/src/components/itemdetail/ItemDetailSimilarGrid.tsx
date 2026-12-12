import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { AppIcon } from '../common/AppIcon';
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
import { buildRelatedBrowseParams, type RelatedBrowseParams } from './relatedBrowseRoute';
import { Space, FontFamily, AspectRatio, HitSlop } from '../../theme/designTokens';
import { TypographyV2, numericPriceListStyle, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { RadiusRoleValue } from '../../theme/surfaceRadiusRules';
import { SkeletonGeometry } from '../../theme/skeletonGeometry';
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
  /** Deep-link into the same-scope browse surface. The grid owns the scope
   *  because it knows which section it actually rendered; the caller owns
   *  navigation and receives the fully-built params. */
  onSeeMore?: (params: RelatedBrowseParams) => void;
  /** Reports the exact listings this grid rendered so their impressions can be
   *  confirmed against the serve that produced them. This grid draws a bounded
   *  set inside the page rather than a virtualized list, so it is the only place
   *  that knows which items it actually put on screen. */
  onImpressionsRendered?: (listingIds: readonly string[]) => void;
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
  onSeeMore,
  onImpressionsRendered,
}: ItemDetailSimilarGridProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('listing');

  /* Resolved once, and reported once, from the same value. The grid renders a
     bounded six-item set; whatever it draws is precisely what the serve delivered
     to this surface, so the impression report is derived here rather than passed
     in from the screen — the screen does not know which section was chosen or
     which items fell below the visibility floor. Memoised because it feeds a
     dependency list: recomputing it on every render would re-report the same
     impressions whenever the screen re-renders. */
  const similarSection = React.useMemo(
    () => sections.find((s) => s.key === 'similar_style')
      ?? sections.find((s) => s.key === 'same_brand'),
    [sections],
  );
  const similarItems = React.useMemo(
    () => (similarSection?.items ?? [])
      .filter((i): i is CatalogListing => !isRecommendationLook(i))
      .slice(0, 6) as unknown as Listing[],
    [similarSection],
  );

  React.useEffect(() => {
    if (!onImpressionsRendered || similarItems.length === 0) return;
    onImpressionsRendered(similarItems.map((item) => item.id));
  }, [onImpressionsRendered, similarItems]);

  if (!similarSection || similarSection.items.length < 3) {
    return loading ? <SimilarGridSkeleton colors={colors} /> : null;
  }
  if (similarItems.length < 3) {
    return loading ? <SimilarGridSkeleton colors={colors} /> : null;
  }
  const discoveryLabel = similarSection.title || (itemBrand
    ? t('detail.similar.moreFromBrand', { brand: itemBrand })
    : itemCategory
    ? t('detail.similar.moreCategory', { category: itemCategory.toLowerCase() })
    : t('detail.similar.moreLikeThis'));

  // "See all" only exists when there is an honest same-scope destination: the
  // grid renders a bounded preview, and the deep link carries the exact category
  // (or brand) scope the previewed items came from. No scope → no affordance.
  let seeMoreAction: React.ReactNode = null;
  if (onSeeMore) {
    const seeMoreParams = buildRelatedBrowseParams({
      category: itemCategory,
      brand: itemBrand,
      title: discoveryLabel,
    });
    if (seeMoreParams) {
      const openSeeMore = () => onSeeMore(seeMoreParams);
      seeMoreAction = (
        <Pressable
          onPress={openSeeMore}
          hitSlop={HitSlop.around(IconSize.xs)}
          accessibilityRole="button"
          accessibilityLabel={t('detail.similar.seeMoreA11y')}
          style={({ pressed }) => [styles.seeMore, pressed && { opacity: 0.6 }]}
        >
          <Text style={[styles.seeMoreText, { color: colors.textPrimary }]}>{t('detail.similar.seeMore')}</Text>
          <AppIcon concept="chevron-right" size="xs" color="textMuted" decorative />
        </Pressable>
      );
    }
  }

  return (
    <CommerceDetailSection label={discoveryLabel} divider variant="discovery" trailing={seeMoreAction}>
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
            <View style={[styles.skeletonBarTitle, { backgroundColor: colors.surfaceAlt, width: SkeletonGeometry.width.long }]} />
            <View style={[styles.skeletonBarPrice, { backgroundColor: colors.surfaceAlt, width: SkeletonGeometry.width.short }]} />
          </View>
        ))}
      </View>
    </CommerceDetailSection>
  );
}

const styles = StyleSheet.create({
  // ── "See all" trailing action ──
  // The quiet section-level affordance references use: plain text + chevron on
  // a transparent 44pt target, matching the rails' "See all" grammar.
  seeMore: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxs,
    paddingVertical: Space.xxs,
  },
  seeMoreText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.medium,
  },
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
  // The two text lines the populated card draws: a title at `itemTitle` and a price at `priceList`.
  // The placeholder reserves those line heights, so the grid does not grow when a card lands.
  skeletonBarTitle: {
    height: TypographyV2.itemTitle.lineHeight,
    marginTop: Space.xs,
  },
  skeletonBarPrice: {
    height: TypographyV2.priceList.lineHeight,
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
