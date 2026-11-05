/**
 * MoodboardPickerTile — a listing thumbnail in the bottom picker rail.
 *
 * 72px image + title + price; tapping adds the item to the canvas center.
 * PICKER_TILE_SIZE / PICKER_TILE_GAP are exported for the rail container
 * and the loading skeleton, which mirrors this geometry.
 *
 * Depth grammar (Pinterest board/picker reference): the media sits in a
 * shadow host (elevation + hairline ring) over a clipped image, so the tile
 * reads as a rounded card floating on the rail rather than a flat bitmap.
 */
import React from 'react';
import { View, Text, StyleSheet, ImageStyle } from 'react-native';

import { useAppTheme } from '../../theme/ThemeContext';
import { Space, Radius, Stroke, Elevation, LetterSpacing } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { CachedImage } from '../CachedImage';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { MoodboardItem } from '../../services/moodboardApi';

// ── Layout constants ──
export const PICKER_TILE_SIZE = 72;
export const PICKER_TILE_GAP = Space.sm;
// One radius token for every rail thumbnail (picker, looks, import tray):
// 12pt, between the canvas tile's 16pt (Radius.xl) and chip chrome.
export const PICKER_TILE_RADIUS = Radius.lg;

export interface PickerTileProps {
  item: MoodboardItem;
  onPress: () => void;
}

export const PickerTile = React.memo(function PickerTile({ item, onPress }: PickerTileProps) {
  // Price is GBP at add-time per the MoodboardItem contract — render it
  // through the shared fiat formatter instead of pinning the viewer's
  // currency symbol onto a GBP amount.
  const { formatFromFiat } = useFormattedPrice();
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('moodboard');
  const priceLabel = formatFromFiat(item.price, 'GBP');
  return (
    <AnimatedPressable
      style={[styles.pickerTile, { width: PICKER_TILE_SIZE }]}
      onPress={onPress}
      activeOpacity={0.85}
      scaleValue={0.96}
      accessibilityRole="button"
      accessibilityLabel={t('picker.addItem', { title: item.title, price: priceLabel })}
      accessibilityHint={t('picker.addToCanvas')}
    >
      {/* Shadow host — unclipped view carries the elevation + hairline; the
          image inside clips itself (CachedImage's container owns overflow). */}
      <View
        style={[
          styles.pickerTileMedia,
          { backgroundColor: colors.surfaceAlt, borderColor: colors.borderSubtle },
        ]}
      >
        <CachedImage
          uri={item.imageUri}
          style={styles.pickerTileImage as ImageStyle}
          contentFit="cover"
          priority="normal"
          blurhash={item.blurhash ?? undefined}
          previewUri={item.lqip ?? undefined}
          focalPoint={item.focalPoint ?? undefined}
          downscaleWidth={PICKER_TILE_SIZE}
          accessible={false}
        />
      </View>
      {/* Text block — lego_section_rep rhythm: the section rep's text inset
          is 6dp below the tile (`lego_section_rep_text_inset_default`), and
          the two text lines sit 2dp apart
          (`lego_section_rep_vertical_spacing_between_text`). Title is the
          content line (primary ink), price the attribute line (secondary). */}
      <View style={styles.pickerTileText}>
        <Text style={[styles.pickerTileTitle, { color: colors.textPrimary }]} numberOfLines={1}>
          {item.title}
        </Text>
        <Text style={[styles.pickerTilePrice, { color: colors.textSecondary }]} numberOfLines={1}>
          {priceLabel}
        </Text>
      </View>
    </AnimatedPressable>
  );
});

// ---------------------------------------------------------------------------
// Static styles (no theme dependency)
// ---------------------------------------------------------------------------
const styles = StyleSheet.create({
  pickerTile: {
    alignItems: 'flex-start' },
  pickerTileText: {
    marginTop: Space.xsSm,
    gap: Space.xxs },
  pickerTileMedia: {
    width: PICKER_TILE_SIZE,
    height: PICKER_TILE_SIZE,
    borderRadius: PICKER_TILE_RADIUS,
    borderWidth: Stroke.hairline,
    // No overflow:'hidden' here — it would clip the host's own shadow on iOS;
    // the CachedImage inside carries the radius and clips itself.
    ...Elevation.subtle },
  pickerTileImage: {
    width: '100%',
    height: '100%',
    borderRadius: PICKER_TILE_RADIUS } as ImageStyle,
  pickerTileTitle: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: LetterSpacing.normal },
  pickerTilePrice: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily } });
