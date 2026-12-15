/**
 * OverflowItem — the canonical overflow row for the creator department.
 *
 * Shared by the Poster composer overflow sheet (PosterOverflowSurface) and the
 * Look composer overflow menu (LookOverflowMenu), each of which owns its own
 * surface presentation. The former standalone `OverflowMenu` component that
 * lived here was dead code — no consumer imported it after the Studio shell
 * split into per-composer overflow surfaces — and has been removed rather than
 * carried as a themed-over-media menu that could be mis-wired (AGENTS.md §4:
 * delete dead wrappers). The filename is retained so the two live importers
 * keep their existing import path.
 *
 * @module OverflowMenu
 */
import React from 'react';
import { Text, StyleSheet } from 'react-native';
import { Space, Typography, Control } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useHaptic } from '../../hooks/useHaptic';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { CreatorGlyph, IONICONS_MATCH_STROKE, type CreatorGlyphName } from '../controls/CreatorGlyph';
import { AppIcon } from '../../components/common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { AnimatedPressable } from '../../components/AnimatedPressable';

// ── Overflow menu item ─────────────────────────────────────────────
// Canonical overflow row used by the Poster composer overflow sheet and the
// Look composer overflow menu.
// Supports both Ionicons (icon) and CreatorGlyph (glyph) so creative
// tools that use custom SVG glyphs in the rail also show their glyph
// in the overflow menu — not a silently-dropped fallback.
// When `colors` is provided, text/icon use theme tokens; otherwise the
// row renders white-on-dark (poster/look full-bleed chrome).

export interface OverflowItemProps {
  icon: string;
  glyph?: CreatorGlyphName;
  label: string;
  colors?: ThemeColors;
  onPress: () => void;
  disabled?: boolean;
  danger?: boolean;
  selected?: boolean;
}

export const OverflowItem = React.memo(function OverflowItem({
  icon,
  glyph,
  label,
  colors: propColors,
  onPress,
  disabled = false,
  danger = false,
  selected = false }: OverflowItemProps) {
  const haptic = useHaptic();
  const { t } = useAppTranslation('creator');
  const { colors: themeColors } = useAppTheme();
  const colors = propColors ?? themeColors;
  const contentColor = disabled
    ? colors.textMuted
    : danger
      ? colors.dangerText
      : colors.textPrimary;
  return (
    <AnimatedPressable
      onPress={() => {
        if (disabled) return;
        haptic.selection();
        onPress();
      }}
      disabled={disabled}
      style={[styles.overflowItem, disabled ? { opacity: 0.4 } : {}]}
      accessibilityLabel={label}
      accessibilityHint={t('overflowMenu.itemHint')}
      accessibilityRole="menuitem"
      accessibilityState={selected ? { selected: true } : disabled ? { disabled: true } : undefined}
    >
      {glyph ? (
        <CreatorGlyph name={glyph} size={IconSize.lg} color={contentColor} strokeWidth={IONICONS_MATCH_STROKE} selected={selected} />
      ) : (
        <AppIcon name={icon} size={IconSize.lg} color={contentColor} opticalCenter={true} accessible={false} />
      )}
      <Text style={[styles.overflowItemText, { color: contentColor }]}>
        {label}
      </Text>
      {selected && (
        <AppIcon name="check" size={IconSize.md} color={contentColor} opticalCenter={true} accessible={false} />
      )}
    </AnimatedPressable>
  );
});

// ── Styles ─────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  overflowItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    paddingHorizontal: Space.md,
    paddingVertical: Space.smMd,
    minHeight: Control.row },
  overflowItemText: {
    flex: 1,
    fontFamily: Typography.family.medium,
    fontSize: TypographyV2.bodyStrong.size } });
