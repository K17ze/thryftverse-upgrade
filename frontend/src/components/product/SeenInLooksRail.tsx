import React, { useCallback } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, HitSlop, MediaTile } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import type { RecommendationLook } from '../../platform/product';
import { CachedImage } from '../CachedImage';
import { AnimatedPressable } from '../AnimatedPressable';
import { PressPresets } from '../../hooks/usePremiumPressFeedback';
import { useAppTranslation } from '../../i18n/useAppTranslation';

/* REA grounding (rea 6.3.0 / JADX 0.7.1 on the shipped APKs): both
 * references carry the community-styled rail under a product page as one
 * title line above a media-only horizontal cell — Pinterest 14.43.0
 * `board_section_carousel_pin_image` (carousel cells are the image plus a
 * quiet meta line; the DEX string pool carries no decorative subtitle
 * strings for such rails), Instagram 454.0.0 `SavedCollectionGridItemViewBinder`
 * / `LithoCollectionItem` media trees. The object is the label: no eyebrow
 * glyph, no explanatory subtitle. Evidence: DEX string pools read from the
 * APK zips (Instagram resources are hashed; class strings read directly). */

export interface SeenInLooksRailProps {
  items: RecommendationLook[];
  onPressItem: (item: RecommendationLook) => void;
  /** Optional "See all" affordance — only render when a real destination exists. */
  onSeeAll?: () => void;
}

const RailItemSeparator = React.memo(function RailItemSeparator() {
  return <View style={{ width: Space.sm }} />;
});

export function SeenInLooksRail({ items, onPressItem, onSeeAll }: SeenInLooksRailProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('looks');
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  // FlashList v2 performance: memoized renderItem prevents full re-render of
  // all visible look cards on every parent state change.
  // (Audit §FlashList v2 / LIST_RENDERING_POLICY.md §3.1)
  const renderLookItem = useCallback(
    ({ item }: { item: RecommendationLook }) => (
      <AnimatedPressable
        style={styles.lookCard}
        onPress={() => onPressItem(item)}
        {...PressPresets.card}
        accessibilityLabel={t('seenInLooks.itemA11y', { title: item.title })}
        accessibilityHint={t('seenInLooks.openHint')}
        accessibilityRole="button"
      >
        <View style={styles.lookImageWrap}>
          {item.coverImage ? (
            <CachedImage
              uri={item.coverImage}
              style={styles.lookImage}
              containerStyle={{ width: '100%', height: '100%', borderRadius: Radius.lg }}
              contentFit="cover"
              downscaleWidth={160}
            />
          ) : (
            <View style={styles.lookImageFallback} />
          )}
        </View>
        <Text style={styles.lookTitle} numberOfLines={1}>
          {item.title}
        </Text>
        {item.creatorUsername ? (
          <Text style={styles.lookCreator} numberOfLines={1}>
            @{item.creatorUsername}
          </Text>
        ) : null}
      </AnimatedPressable>
    ),
    [styles, onPressItem, t],
  );

  if (items.length === 0) return null;

  return (
    <View style={styles.container}>
      {/* One title line, no eyebrow glyph, no subtitle — the look covers are
          the story. "See all" only when a real destination exists. */}
      <View style={styles.header}>
        <Text style={styles.title}>{t('seenInLooks.title')}</Text>
        {onSeeAll && items.length > 2 ? (
          <Pressable
            onPress={onSeeAll}
            hitSlop={HitSlop.around(12)}
            accessibilityLabel={t('seenInLooks.seeAllA11y')}
            accessibilityRole="button"
          >
            <Text style={styles.seeAll}>{t('seenInLooks.seeAll')}</Text>
          </Pressable>
        ) : null}
      </View>

      <FlashList
        data={items}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.listContent}
        keyExtractor={(item) => item.id}
        renderItem={renderLookItem}
        ItemSeparatorComponent={RailItemSeparator}
      />
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  container: {
    marginTop: Space.lg },
  header: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingHorizontal: Space.md,
    marginBottom: Space.sm },
  title: {
    fontSize: TypographyV2.sectionTitle.size,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    color: colors.textPrimary },
  seeAll: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted },
  listContent: {
    paddingHorizontal: Space.md },
  lookCard: {
    width: MediaTile.lg.width },
  lookImageWrap: {
    width: MediaTile.lg.width,
    height: MediaTile.lg.height,
    borderRadius: Radius.lg,
    overflow: 'hidden',
    backgroundColor: colors.surfaceAlt },
  lookImage: {
    width: '100%',
    height: '100%' },
  lookImageFallback: {
    width: '100%',
    height: '100%',
    backgroundColor: colors.surfaceAlt },
  lookTitle: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textPrimary,
    marginTop: Space.xs },
  lookCreator: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    marginTop: Space.xs } });
}