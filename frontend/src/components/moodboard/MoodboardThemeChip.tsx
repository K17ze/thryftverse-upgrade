/**
 * MoodboardThemeChip — selects the canvas background theme.
 *
 * Pinterest collage-tool grammar: tool/effect cells are 68dp square tiles
 * (`collage_effect_item_size` = 68dp) with the label underneath, not text
 * pills. The tile IS the theme — its fill is the board's own
 * `backgroundColor`, so the rail previews each canvas, and the accent hairline
 * keeps pale themes legible on the panel. Selection follows the same
 * comp_choice double-outline the canvas tiles draw: an emphasis ring on the
 * tile plus a 2dp-offset outer halo.
 */
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';

import { useAppTheme } from '../../theme/ThemeContext';
import { Space, Radius, Stroke, Typography } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { MoodboardTheme } from '../../services/moodboardApi';

// collage_effect_item_size = 68dp — the reference's tool-cell tile.
export const THEME_TILE_SIZE = 68;
// comp_choice: 2dp gap between the inner and outer selected outlines.
const SELECTED_HALO_GAP = Space.xxs;

export interface ThemeChipProps {
  theme: MoodboardTheme;
  selected: boolean;
  onPress: () => void;
}

export const ThemeChip = React.memo(function ThemeChip({ theme, selected, onPress }: ThemeChipProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('moodboard');
  return (
    <AnimatedPressable
      style={styles.themeChip}
      onPress={onPress}
      activeOpacity={0.85}
      scaleValue={0.96}
      accessibilityRole="button"
      accessibilityLabel={t('theme.a11y', { label: theme.label, selected: selected ? t('theme.selectedSuffix') : '' })}
      accessibilityHint={t('theme.setHint')}
    >
      <View
        style={[
          styles.themeTile,
          { backgroundColor: theme.backgroundColor, borderColor: theme.accentColor },
          selected && { borderWidth: Stroke.emphasis, borderColor: colors.textPrimary },
        ]}
      >
        {selected && (
          <View
            pointerEvents="none"
            style={[styles.themeTileHalo, { borderColor: colors.textPrimary }]}
            accessible={false}
          />
        )}
      </View>
      <Text
        style={[
          styles.themeChipLabel,
          { color: selected ? colors.textPrimary : colors.textSecondary },
          selected && styles.themeChipLabelSelected,
        ]}
        numberOfLines={1}
      >
        {theme.label}
      </Text>
    </AnimatedPressable>
  );
});

// ---------------------------------------------------------------------------
// Static styles (no theme dependency — themed colors are applied inline)
// ---------------------------------------------------------------------------
const styles = StyleSheet.create({
  themeChip: {
    alignItems: 'center',
    width: THEME_TILE_SIZE + SELECTED_HALO_GAP * 2,
    gap: Space.xs },
  themeTile: {
    width: THEME_TILE_SIZE,
    height: THEME_TILE_SIZE,
    borderRadius: Radius.lg,
    borderWidth: Stroke.standard },
  themeTileHalo: {
    ...StyleSheet.absoluteFill,
    top: -SELECTED_HALO_GAP,
    left: -SELECTED_HALO_GAP,
    right: -SELECTED_HALO_GAP,
    bottom: -SELECTED_HALO_GAP,
    borderWidth: Stroke.emphasis,
    borderRadius: Radius.lg + SELECTED_HALO_GAP },
  themeChipLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily },
  themeChipLabelSelected: {
    fontFamily: Typography.family.semibold } });
