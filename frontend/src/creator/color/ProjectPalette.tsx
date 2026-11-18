/**
 * ProjectPalette — row of colors currently used in the project.
 *
 * Per spec 04_COLOR_SYSTEM_ZERO_GAP §4:
 * - Currently used project colors.
 * - Derive from composition document.
 *
 * This component is purely presentational. The parent derives the palette
 * from the composition document and passes it in.
 */
import React from 'react';
import { StyleSheet, ScrollView, ViewStyle } from 'react-native';
import { Control, Space, Radius, Stroke, HitSlop } from '../../theme/designTokens';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useHaptic } from '../../hooks/useHaptic';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { toHexString } from './ColorMath';
import type { ProjectPaletteEntry, CreatorColor } from './ColorTypes';
import { AnimatedPressable } from '../../components/AnimatedPressable';

// ── Props ────────────────────────────────────────────────────────────
interface ProjectPaletteProps {
  palette: ProjectPaletteEntry[];
  onPick: (color: CreatorColor) => void;
  style?: ViewStyle | ViewStyle[];
}

// ── Component ────────────────────────────────────────────────────────
export function ProjectPalette({
  palette,
  onPick,
  style,
}: ProjectPaletteProps) {
  const { t } = useAppTranslation('creator');
  const { colors } = useAppTheme();
  const haptic = useHaptic();
  const styles = useProjectPaletteStyles(colors);

  if (palette.length === 0) return null;

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={[styles.row, style]}
      accessibilityRole="list"
      accessibilityLabel={t('color.projectPalette')}
      accessibilityHint={t('color.projectPaletteHint')}
    >
      {palette.map((entry, index) => {
        const hex = toHexString(entry.color).toUpperCase();
        return (
          <AnimatedPressable
            key={`project-${index}-${hex}`}
            onPress={() => {
              haptic.selection();
              onPick(entry.color);
            }}
            style={[
              styles.swatch,
              { backgroundColor: toHexString(entry.color) },
            ]}
            accessibilityLabel={t('color.projectSwatch', { source: entry.source, hex })}
            accessibilityHint={t('color.selectColorHint')}
            accessibilityRole="button"
            hitSlop={HitSlop.around(Control.chrome)}
          />
        );
      })}
    </ScrollView>
  );
}

// ── Styles ───────────────────────────────────────────────────────────
function useProjectPaletteStyles(colors: ThemeColors) {
  return React.useMemo(
    () =>
      StyleSheet.create({
        row: {
          gap: Space.xs,
          paddingVertical: Space.xs,
          alignItems: 'center',
        },
        swatch: {
          width: 36,
          height: 36,
          borderRadius: Radius.md,
          borderWidth: Stroke.hairline,
          borderColor: colors.borderSubtle,
        },
      }),
    [colors],
  );
}
