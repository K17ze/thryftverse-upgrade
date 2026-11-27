/**
 * textEditorStyles — shared StyleSheet for the text editor sheet and its
 * extracted sub-components.
 *
 * Extracted from TextEditorSheet.tsx (pure extraction, zero behavior change).
 */
import React from 'react';
import { StyleSheet } from 'react-native';
import { ButtonGeometry, Space,
  Radius,
  Typography,
  Stroke,
  Control,
  FontFamily } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import type { ThemeColors } from '../../../theme/ThemeContext';

export function useEditorStyles(colors: ThemeColors) {
  return React.useMemo(
    () =>
      StyleSheet.create({
        header: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingHorizontal: Space.md,
          paddingTop: Space.md,
          paddingBottom: Space.xs },
        title: {
          fontFamily: Typography.family.semibold,
          fontSize: TypographyV2.bodyStrong.size },
        closeBtn: {
          width: Control.hit,
          height: Control.hit,
          alignItems: 'center',
          justifyContent: 'center' },
        body: {
          paddingHorizontal: Space.md,
          paddingTop: Space.xs,
          paddingBottom: Space.md,
          gap: Space.xs },
        sheetContent: {
          flex: 1,
          minHeight: 0 },
        scrollContent: {
          flex: 1 },
        footer: {
          paddingHorizontal: Space.md,
          paddingTop: Space.sm,
          paddingBottom: Space.sm,
          borderTopWidth: Stroke.hairline,
          borderTopColor: colors.borderSubtle,
          backgroundColor: colors.surfaceElevated },
        preview: {
          minHeight: 104,
          borderRadius: Radius.md,
          backgroundColor: colors.surfaceAlt,
          alignItems: 'center',
          justifyContent: 'center',
          paddingHorizontal: Space.lg,
          paddingVertical: Space.md,
          overflow: 'hidden' },
        strokePreviewWrap: {
          // The multi-shadow stroke technique requires a relative container
          alignItems: 'center',
          justifyContent: 'center',
          alignSelf: 'stretch' },
        input: {
          fontFamily: Typography.family.regular,
          fontSize: TypographyV2.body.size,
          color: colors.textPrimary,
          borderWidth: Stroke.hairline,
          borderColor: colors.borderSubtle,
          borderRadius: Radius.md,
          paddingHorizontal: Space.md,
          paddingVertical: Space.md,
          minHeight: Control.row + Space.md },
        characterCount: {
          color: colors.textMuted,
          fontFamily: TypographyV2.meta.fontFamily,
          fontSize: TypographyV2.meta.size,
          fontVariant: ['tabular-nums'],
          textAlign: 'right',
        },
        sectionLabel: {
          fontFamily: Typography.family.semibold,
          fontSize: TypographyV2.label.size,
          letterSpacing: TypographyV2.label.letterSpacing,
          textTransform: 'uppercase',
          color: colors.textSecondary,
          marginTop: Space.md },
        colorPicker: {
          // No extra padding — CreatorColorPicker manages its own layout
        },
        tabBar: {
          flexDirection: 'row',
          position: 'relative' },
        tabItem: {
          flex: 1,
          height: Control.row,
          alignItems: 'center',
          justifyContent: 'center' },
        shapeOption: {
          minWidth: Control.hit,
          height: Control.row,
          alignItems: 'center',
          justifyContent: 'center',
          paddingHorizontal: Space.sm },
        tabUnderline: {
          position: 'absolute',
          bottom: 0,
          height: Stroke.emphasis,
          backgroundColor: colors.brand,
          borderRadius: Stroke.emphasis },
        // ── Effect section header (label + enable toggle) ──
        effectSectionHeader: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between' },
        enableToggle: {
          width: Control.hit,
          height: Control.hit,
          alignItems: 'center',
          justifyContent: 'center' },
        enableToggleActive: {},
        effectControls: {
          gap: Space.sm },
        // ── Color section toggle ──
        colorSectionToggle: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: Space.sm,
          paddingVertical: Space.xs,
          minHeight: Control.row },
        colorWell: {
          width: 28,
          height: 28,
          borderRadius: Radius.sm,
          borderWidth: Stroke.hairline,
          borderColor: 'rgba(0,0,0,0.1)' },
        colorWellLabel: {
          fontFamily: Typography.family.medium,
          fontSize: TypographyV2.meta.size,
          flex: 1 },
        // ── Slider label row (track rendered by CreatorSlider) ──
        sliderRow: {
          paddingVertical: Space.xs },
        sliderHeader: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: Space.xxs },
        sliderLabel: {
          fontFamily: Typography.family.regular,
          fontSize: TypographyV2.meta.size },
        sliderValue: {
          fontFamily: Typography.family.medium,
          fontSize: TypographyV2.meta.size,
          fontVariant: ['tabular-nums'] },
        // ── Animation ──
        animContent: {
          gap: Space.sm,
          paddingRight: Space.md,
          position: 'relative' },
        animTab: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: Space.xs,
          paddingHorizontal: Space.smMd,
          height: Control.row },
        animTabLabel: {
          fontFamily: Typography.family.medium,
          fontSize: TypographyV2.meta.size },
        // ── Confirm ──
        confirmBtn: {
          backgroundColor: colors.brand,
          borderRadius: Radius.lg,
          height: ButtonGeometry.lg.minHeight, // ButtonGeometry.lg (48): this button's radius and label already match that rung - only the height was off-grid at 50,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: Space.xs,
          marginTop: 0 },
        confirmBtnDisabled: {
          backgroundColor: colors.surfaceAlt },
        confirmBtnText: {
          fontFamily: FontFamily.semibold,
          fontSize: TypographyV2.bodyStrong.size,
          color: colors.textInverse } }),
    [colors],
  );
}
