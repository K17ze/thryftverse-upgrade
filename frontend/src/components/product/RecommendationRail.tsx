import React, { useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ActivityIndicator,
  useWindowDimensions,
  type ViewabilityConfig,
  type ViewToken } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { AppIcon } from '../common/AppIcon';
import { ListPrefetch } from '../../constants/listPrefetch';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Typography, Space, Radius, AspectRatio, Stroke, HitSlop, MediaTile, FeedLayout } from '../../theme/designTokens';
import { MAX_FONT_SCALE, TypographyV2 } from '../../theme/typography.v2';
import type { RecommendationSection, RecommendationLook } from '../../platform/product';
import { isRecommendationLook, ProductAnalytics } from '../../platform/product';
import type { Listing } from '../../domain';
import { CachedImage } from '../CachedImage';
import { AnimatedPressable } from '../AnimatedPressable';
import { PressPresets } from '../../hooks/usePremiumPressFeedback';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { IconSize } from '../../theme/iconTokens';

interface RailCardProps {
  item: Listing;
  index: number;
  sectionKey: string;
  reasonCode?: string;
  personalised?: boolean;
  listingId: string;
  onPress: (
    item: Listing,
    sectionKey: string,
    position: number,
    reasonCode?: string,
    personalised?: boolean,
  ) => void;
  cardWidth: number;
  cardHeight: number;
  showAccent: boolean;
}

function RailCard({
  item,
  index,
  sectionKey,
  reasonCode,
  personalised,
  listingId,
  onPress,
  cardWidth,
  cardHeight,
  showAccent }: RailCardProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const { formatFromFiat } = useFormattedPrice();
  const formattedPrice = formatFromFiat(item.price, 'GBP');
  const imageUri = item.images?.[0];

  const handlePress = () => {
    ProductAnalytics.recommendationClick(listingId, sectionKey, index, reasonCode, personalised);
    onPress(item, sectionKey, index, reasonCode, personalised);
  };

  return (
    <AnimatedPressable
      style={[styles.card, { width: cardWidth }, showAccent && styles.cardAccent]}
      onPress={handlePress}
      {...PressPresets.card}
      accessibilityLabel={`${item.title}, ${formattedPrice}`}
      accessibilityRole="button"
      onLayout={() => {
        ProductAnalytics.recommendationImpression(listingId, sectionKey, index, reasonCode, personalised);
      }}
    >
      <View style={[styles.cardImageWrap, { width: cardWidth, height: cardHeight }]}>
        {imageUri ? (
          <CachedImage
            uri={imageUri}
            style={styles.cardImage}
            containerStyle={{ width: '100%', height: '100%', borderRadius: Radius.lg }}
            contentFit="cover"
            downscaleWidth={Math.round(cardWidth)}
          />
        ) : (
          <View style={styles.cardImageFallback} />
        )}
        {item.isSold && (
          <View style={styles.cardSoldBadge}>
            <Text style={styles.cardSoldText}>SOLD</Text>
          </View>
        )}
      </View>
      <Text style={styles.cardBrand} numberOfLines={1}>
        {item.brand}
      </Text>
      <Text style={styles.cardTitle} numberOfLines={1}>
        {item.title}
      </Text>
      <Text style={styles.cardPrice}>{formattedPrice}</Text>
    </AnimatedPressable>
  );
}

export interface RailPaginationLabels {
  /** Shown when the next window failed. */
  failed: string;
  /** The retry control's visible label and its accessible name. */
  retry: string;
  retryA11y: string;
}

export interface RecommendationRailProps {
  section: RecommendationSection;
  listingId: string;
  onPressItem: (
    item: Listing,
    sectionKey: string,
    position: number,
    reasonCode?: string,
    personalised?: boolean,
  ) => void;
  onSeeAll?: () => void;
  /** Optional continuation. Only cursor-backed sections (continue_exploring)
   *  supply these; a rail without them behaves exactly as a fixed rail. */
  hasMore?: boolean;
  isPaginating?: boolean;
  /** A page failed. The tiles already loaded stay; only the footer says so. */
  paginationError?: string | null;
  onLoadMore?: () => void;
  /** The footer's deliberate retry of the page that failed. Defaults to
   *  `onLoadMore` for a caller that has no passive/deliberate split. */
  onRetryPage?: () => void;
  /** The footer's words. They belong to the surface that owns the rail, not to
   *  this component: a shared rail with its own English is a component that
   *  cannot be localised. Without them the footer does not render at all. */
  paginationLabels?: RailPaginationLabels;
  /** Receives the items this person actually reached in this rail. See the
   *  FlashList wiring below for why that distinction is load-bearing. */
  onViewableItemsChanged?: (info: ViewableItemsChangedInfo) => void;
}

export function RecommendationRail({
  section,
  listingId,
  onPressItem,
  onSeeAll,
  hasMore = false,
  isPaginating = false,
  paginationError = null,
  onLoadMore,
  onRetryPage,
  paginationLabels,
  onViewableItemsChanged }: RecommendationRailProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const { width: screenWidth } = useWindowDimensions();

  const listingItems = section.items.filter((item): item is Listing => !isRecommendationLook(item));

  const isPersonalised = section.personalised;
  /* Rail card width, measured with the published grid geometry at two cards visible.
   * This is a horizontal rail, so the column ladder does not apply — what applies is
   * the gutter model and the resulting tile edge, which is the same number every
   * other surface uses for a two-wide arrangement.
   *
   * It used to be `(screenWidth - Space.md) / 2.15` for ordinary rails and `/ 2.0`
   * for complete-the-look. The 2.15 was a hand-tuned approximation of the published
   * formula (it lands within a point of it at every phone width), and the comment
   * beside it already stated the real target: 160–180px so two portrait cards stay in
   * the first viewport. The second divisor overshot that target to 187–206 on a phone,
   * and `isComplementary` changed nothing else about the card — no different content,
   * no different state — so the same card was being drawn at two sizes for no reason. */
  const railColumns = 2;
  const cardWidth = FeedLayout.tileWidth(screenWidth, railColumns);
  const cardHeight = Math.round(cardWidth / AspectRatio.portrait);
  const showAccent = isPersonalised;

  // FlashList v2 performance: memoized renderItem prevents full re-render of
  // all visible rail cards on every parent state change.
  // (Audit §FlashList v2 / LIST_RENDERING_POLICY.md §3.1)
  const renderItem = useCallback(
    ({ item, index }: { item: Listing | RecommendationLook; index: number }) => (
      <RailCard
        item={item as Listing}
        index={index}
        sectionKey={section.key}
        reasonCode={section.reason}
        personalised={section.personalised}
        listingId={listingId}
        onPress={onPressItem}
        cardWidth={cardWidth}
        cardHeight={cardHeight}
        showAccent={showAccent}
      />
    ),
    [section.key, section.reason, section.personalised, listingId, onPressItem, cardWidth, cardHeight, showAccent],
  );

  if (section.items.length === 0 || listingItems.length === 0) return null;

  return (
    <View
      style={styles.container}
    >
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <Text style={styles.title} numberOfLines={1}>{section.title}</Text>
          {section.subtitle ? (
            <Text style={styles.subtitle} numberOfLines={1}>
              {section.subtitle}
            </Text>
          ) : null}
        </View>
        {onSeeAll && section.items.length > 2 ? (
          <Pressable
            onPress={() => {
              ProductAnalytics.recommendationSectionSeeAll(listingId, section.key);
              onSeeAll();
            }}
            hitSlop={HitSlop.around(IconSize.xs)}
            accessibilityLabel={`See all in ${section.title}`}
            accessibilityRole="button"
          >
            <View style={styles.seeAllRow}>
              <Text style={styles.seeAll}>See all</Text>
              <AppIcon concept="chevron-right" size="xs" color="textMuted" decorative />
            </View>
          </Pressable>
        ) : null}
      </View>

      {section.reason ? (
        <View style={styles.reasonRow}>
          <AppIcon
            concept={section.personalised ? 'person' : 'cart'}
            size="micro"
            color="textMuted"
            decorative
          />
          <Text style={styles.reasonText}>{section.reason}</Text>
        </View>
      ) : null}

      <FlashList
        data={listingItems}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.listContent}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        ItemSeparatorComponent={() => <View style={{ width: Space.sm }} />}
        // A recommendation only counts as shown when it was actually reached.
        // The backend's hide/feedback contract requires a confirmed impression row
        // for the serve that produced the item, so a rail nobody scrolled to must
        // not report its items as impressions. Optional: a caller that has no
        // attribution path leaves this unset rather than guessing one.
        onViewableItemsChanged={onViewableItemsChanged}
        viewabilityConfig={RAIL_VIEWABILITY_CONFIG}
        onEndReached={onLoadMore ? onLoadMore : undefined}
        onEndReachedThreshold={ListPrefetch.feed}
        ListFooterComponent={
          onLoadMore && paginationLabels ? (
            <RailFooter
              colors={colors}
              styles={styles}
              isPaginating={isPaginating}
              paginationError={paginationError}
              hasMore={hasMore}
              labels={paginationLabels}
              onRetry={onRetryPage ?? onLoadMore}
            />
          ) : null
        }
      />
    </View>
  );
}

/**
 * A rail card counts as shown only when most of it is on screen. Horizontal rails
 * routinely leave the next card peeking at the trailing edge to signal that there
 * is more; counting that sliver as an impression would over-report what the person
 * saw and make every attributed hide look justified when it was not.
 */
const RAIL_VIEWABILITY_CONFIG: ViewabilityConfig = {
  itemVisiblePercentThreshold: 60,
  minimumViewTime: 250,
};

interface ViewableItemsChangedInfo {
  changed: ViewToken[];
  viewableItems: ViewToken[];
}

/**
 * Horizontal rail footer for a paginating section. Three honest states only:
 * a spinner while the next window is in flight; a one-tap retry if the page
 * failed; and nothing at all when the cursor says the feed has ended — a rail
 * that ends is not a failure, and inventing an "end" label on a horizontal
 * strip would read as chrome. A fixed rail passes no footer.
 */
function RailFooter({
  colors,
  styles,
  isPaginating,
  paginationError,
  hasMore,
  labels,
  onRetry,
}: {
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
  isPaginating: boolean;
  paginationError: string | null;
  hasMore: boolean;
  labels: RailPaginationLabels;
  onRetry: () => void;
}) {
  if (isPaginating) {
    return (
      <View style={styles.footerRow} accessibilityLiveRegion="polite">
        <ActivityIndicator size="small" color={colors.textMuted} />
      </View>
    );
  }
  if (paginationError) {
    return (
      <View style={styles.footerRow}>
        <Text
          style={styles.footerText}
          maxFontSizeMultiplier={MAX_FONT_SCALE.content}
        >
          {labels.failed}
        </Text>
        <Pressable
          onPress={onRetry}
          hitSlop={HitSlop.around(IconSize.xs)}
          accessibilityRole="button"
          accessibilityLabel={labels.retryA11y}
          style={({ pressed }) => [styles.footerRetry, pressed && { opacity: 0.6 }]}
        >
          <Text
            style={styles.footerRetryText}
            maxFontSizeMultiplier={MAX_FONT_SCALE.content}
          >
            {labels.retry}
          </Text>
        </Pressable>
      </View>
    );
  }
  if (!hasMore) return null;
  return <View style={styles.footerSpacer} />;
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    container: {
      marginTop: Space.lg },
    header: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      paddingHorizontal: Space.md,
      marginBottom: Space.xs },
    headerLeft: {
      flex: 1,
      minWidth: 0 },
    title: {
      fontSize: TypographyV2.sectionTitle.size,
      lineHeight: TypographyV2.sectionTitle.lineHeight,
      fontFamily: TypographyV2.sectionTitle.fontFamily,
      color: colors.textPrimary },
    subtitle: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted,
      marginTop: Space.xs },
    seeAllRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs },
    seeAll: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted },
    reasonRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      paddingHorizontal: Space.md,
      marginBottom: Space.sm },
    reasonText: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted },
    listContent: {
      paddingHorizontal: Space.md },
    card: {
      width: MediaTile.lg.width },
    cardAccent: {
      borderWidth: Stroke.standard,
      borderColor: colors.brand,
      borderRadius: Radius.xl,
      padding: Space.xxs },
    cardImageWrap: {
      width: MediaTile.lg.width,
      height: MediaTile.lg.height,
      borderRadius: Radius.lg,
      overflow: 'hidden',
      backgroundColor: colors.surfaceAlt },
    cardImage: {
      width: '100%',
      height: '100%' },
    cardImageFallback: {
      width: '100%',
      height: '100%',
      backgroundColor: colors.surfaceAlt },
    cardSoldBadge: {
      position: 'absolute',
      bottom: Space.xs,
      left: Space.xs,
      backgroundColor: colors.success,
      paddingHorizontal: Space.xs,
      paddingVertical: Space.xxs,
      borderRadius: Radius.sm },
    cardSoldText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: Typography.family.bold,
      color: colors.background },
    cardBrand: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted,
      marginTop: Space.xs },
    cardTitle: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textPrimary,
      marginTop: Space.xs },
    cardPrice: {
      fontSize: TypographyV2.bodyStrong.size,
      lineHeight: TypographyV2.bodyStrong.lineHeight,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textPrimary,
      marginTop: Space.xs },
    footerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingHorizontal: Space.md },
    footerText: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted },
    footerRetry: {
      paddingHorizontal: Space.sm,
      paddingVertical: Space.xxs,
      borderWidth: Stroke.hairline,
      borderColor: colors.border,
      borderRadius: Radius.sm },
    footerRetryText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textPrimary },
    footerSpacer: {
      width: Space.sm } });
}
