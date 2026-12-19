import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { FontFamily, Space, Radius, LetterSpacing, Typography } from '../../theme/designTokens';
import { RadiusRoleValue } from '../../theme/surfaceRadiusRules';
import { TypographyV2, MAX_FONT_SCALE, TABULAR_NUMERAL_FRAGMENT } from '../../theme/typography.v2';
import { HorizontalRail } from '../HorizontalRail';
import { CachedImage } from '../CachedImage';
import { ImageEmptyGraphic } from '../ImageEmptyGraphic';
import { AnimatedPressable } from '../AnimatedPressable';
import { useHaptic } from '../../hooks/useHaptic';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { RecentListingEntry } from '../../hooks/useRecentlyViewed';

export interface ItemDetailRecentlyViewedProps {
  /** Shared recently-viewed entries (most-recent-first). */
  entries: RecentListingEntry[];
  /** The listing currently on screen — excluded so the rail never links
   *  back to itself. */
  currentListingId?: string;
  onPressItem: (entry: RecentListingEntry, index: number) => void;
}

const TILE_WIDTH = 148;
const TILE_IMAGE_HEIGHT = 185;

/**
 * "Recently viewed" rail for the PDP tail — the Vinted/eBay continue-
 * browsing module. Entries come from the shared
 * `useRecentlyViewedListings` store the PDP itself records into, so the
 * rail only ever shows real prior visits. Renders nothing when the only
 * entry is the current listing (or history is empty) — absence of data
 * is never padded with fabricated items. A history entry that carries no
 * image URL gets the same restrained, aspect-correct placeholder the
 * discovery grid uses, never a grey empty block.
 */
export function ItemDetailRecentlyViewed({
  entries,
  currentListingId,
  onPressItem,
}: ItemDetailRecentlyViewedProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const haptic = useHaptic();
  const { formatFromFiat } = useFormattedPrice();
  const { t } = useAppTranslation('listing');

  const items = React.useMemo(
    () => entries.filter((e) => e.id !== currentListingId).slice(0, 12),
    [entries, currentListingId],
  );

  if (items.length === 0) return null;

  return (
    <View style={styles.section}>
      <Text style={styles.headerLabel} numberOfLines={1} maxFontSizeMultiplier={1.4}>
        {t('detail.recentlyViewed.title')}
      </Text>
      <HorizontalRail contentContainerStyle={styles.railContent}>
        {items.map((entry, index) => (
          <AnimatedPressable
            key={entry.id}
            style={styles.tile}
            onPress={() => {
              haptic.light();
              onPressItem(entry, index);
            }}
            activeOpacity={0.9}
            accessibilityRole="button"
            accessibilityLabel={t('detail.recentlyViewed.viewItemA11y', { title: entry.title })}
            accessibilityHint={t('detail.recentlyViewed.viewItemHint')}
          >
            <View style={styles.mediaWrap}>
              {entry.imageUrl ? (
                <CachedImage
                  uri={entry.imageUrl}
                  style={styles.media}
                  contentFit="cover"
                  downscaleWidth={TILE_WIDTH}
                />
              ) : (
                // No image on this history entry — show the same restrained,
                // aspect-correct placeholder the discovery grid uses instead
                // of an empty surface-coloured block. The frame is already
                // TILE_WIDTH x TILE_IMAGE_HEIGHT, so arrival of a cached
                // image later causes no geometry shift.
                <ImageEmptyGraphic
                  icon="shirt-outline"
                  style={styles.media}
                  accessibilityElementsHidden
                />
              )}
            </View>
            <Text style={styles.title} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
              {entry.title}
            </Text>
            <Text style={styles.price} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
              {formatFromFiat(entry.priceGbp, 'GBP')}
            </Text>
          </AnimatedPressable>
        ))}
      </HorizontalRail>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    section: {
      paddingBottom: Space.sm },
    headerLabel: {
      fontFamily: TypographyV2.sectionTitle.fontFamily,
      fontSize: TypographyV2.sectionTitle.size,
      lineHeight: TypographyV2.sectionTitle.lineHeight,
      color: colors.textPrimary,
      paddingHorizontal: Space.md,
      marginBottom: Space.xs },
    railContent: {
      paddingHorizontal: Space.md,
      paddingBottom: Space.xxs,
      gap: Space.sm },
    tile: {
      width: TILE_WIDTH },
    mediaWrap: {
      width: TILE_WIDTH,
      height: TILE_IMAGE_HEIGHT,
      // Same media radius the similar-items grid and detail hero draw —
      // the PDP keeps one thumbnail radius grammar, not a second 16pt rung.
      borderRadius: RadiusRoleValue.mediaThumbnail,
      overflow: 'hidden',
      backgroundColor: colors.surfaceAlt },
    media: {
      width: '100%',
      height: '100%' },
    title: {
      marginTop: Space.xxs,
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight,
      fontFamily: TypographyV2.body.fontFamily,
      letterSpacing: TypographyV2.body.letterSpacing,
      color: colors.textPrimary },
    price: {
      marginTop: Space.xxs,
      fontSize: TypographyV2.priceGrid.size,
      lineHeight: TypographyV2.priceGrid.lineHeight,
      fontFamily: FontFamily.semibold,
      letterSpacing: TypographyV2.priceGrid.letterSpacing,
      color: colors.textPrimary,
      ...TABULAR_NUMERAL_FRAGMENT },
  });
