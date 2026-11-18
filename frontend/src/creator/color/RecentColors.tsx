/**
 * RecentColors — row of last 12 committed colors.
 *
 * Per spec 04_COLOR_SYSTEM_ZERO_GAP §4:
 * - Last 12 colors.
 * - Persist via AsyncStorage (see useCreatorColorHistory).
 * - Deduplicate by normalized RGBA.
 *
 * The recents are managed by the parent via useCreatorColorHistory.
 * This component is purely presentational — it renders the swatches
 * and calls onPick when one is tapped.
 */
import React from 'react';
import { StyleSheet, ScrollView, ViewStyle } from 'react-native';
import { Control, Space, Radius, Stroke, HitSlop } from '../../theme/designTokens';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useHaptic } from '../../hooks/useHaptic';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { toHexString } from './ColorMath';
import type { RecentColor, CreatorColor } from './ColorTypes';
import { AnimatedPressable } from '../../components/AnimatedPressable';

// ── Props ────────────────────────────────────────────────────────────
interface RecentColorsProps {
  recents: RecentColor[];
  onPick: (color: CreatorColor) => void;
  style?: ViewStyle | ViewStyle[];
}

// ── Component ────────────────────────────────────────────────────────
export function RecentColors({
  recents,
  onPick,
  style,
}: RecentColorsProps) {
  const { t } = useAppTranslation('creator');
  const { colors } = useAppTheme();
  const haptic = useHaptic();
  const styles = useRecentColorsStyles(colors);

  if (recents.length === 0) return null;

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={[styles.row, style]}
      accessibilityRole="list"
      accessibilityLabel={t('color.recentColors')}
      accessibilityHint={t('color.recentColorsHint')}
    >
      {recents.map((entry, index) => {
        const hex = toHexString(entry.color).toUpperCase();
        return (
          <AnimatedPressable
            key={`recent-${entry.committedAt}-${index}`}
            onPress={() => {
              haptic.selection();
              onPick(entry.color);
            }}
            style={[
              styles.swatch,
              { backgroundColor: toHexString(entry.color) },
            ]}
            accessibilityLabel={t('color.recentSwatch', { hex })}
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
function useRecentColorsStyles(colors: ThemeColors) {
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
