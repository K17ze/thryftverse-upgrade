import { StyleSheet } from 'react-native';
import { ButtonGeometry, Space,
  Radius,
  FontFamily,
  Elevation,
  Control,
  Stroke as StrokeToken, } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import type { useAppTheme } from '../../../theme/ThemeContext';

export function createDrawingWorkspaceStyles(colors: ReturnType<typeof useAppTheme>['colors']) {
  return StyleSheet.create({
    canvasCenter: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    fallbackCanvas: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surfaceAlt,
    },
    fallbackText: {
      fontSize: TypographyV2.meta.size,
      color: colors.textMuted,
      fontFamily: FontFamily.regular,
    },
    fallbackRetryBtn: {
      marginTop: Space.md,
      height: Control.hit,
      paddingHorizontal: Space.lg,
      borderRadius: Radius.md,
      alignItems: 'center',
      justifyContent: 'center',
    },
    fallbackRetryText: {
      fontFamily: FontFamily.semibold,
      fontSize: TypographyV2.bodyStrong.size,
    },
    topBar: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: Space.md,
      paddingBottom: Space.sm,
      zIndex: 10,
    },
    doneButton: {
      height: ButtonGeometry.lg.minHeight, // ButtonGeometry.lg (48): this button's radius and label already match that rung - only the height was off-grid at 50,
      paddingHorizontal: Space.lg,
      borderRadius: Radius.lg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    doneText: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: FontFamily.semibold,
      letterSpacing: TypographyV2.bodyStrong.letterSpacing,
    },
    panel: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      borderTopWidth: StrokeToken.standard,
      borderTopLeftRadius: Radius.sheet,
      borderTopRightRadius: Radius.sheet,
      paddingHorizontal: Space.md,
      paddingTop: Space.sm,
      gap: Space.sm,
    },
    // ── Sliders ──
    sliderRow: {
      gap: Space.xs,
    },
    sliderHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    sizeControlGroup: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xxs,
    },
    sliderLabel: {
      fontFamily: FontFamily.regular,
      fontSize: TypographyV2.captionElevated.size,
      lineHeight: TypographyV2.captionElevated.lineHeight,
      color: colors.textSecondary,
    },
    sliderValue: {
      fontFamily: FontFamily.medium,
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      color: colors.textMuted,
    },
    sliderWithPreview: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
    },
    strokePreview: {
      width: 40,
      height: 20,
      alignItems: 'center',
      justifyContent: 'center',
    },
    strokePreviewBar: {
      width: 40,
    },
    // ── Overflow menu ──
    overflowBackdrop: {
      ...StyleSheet.absoluteFill,
      zIndex: 20,
    },
    overflowMenu: {
      position: 'absolute',
      right: Space.md,
      // Menu that floats above the page = the named elevatedPanel shape.
      borderRadius: Radius.xl,
      borderWidth: StrokeToken.standard,
      ...Elevation.floating,
    },
    overflowItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm,
      minHeight: Control.row,
    },
    overflowItemText: {
      fontFamily: FontFamily.medium,
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight,
      color: colors.textPrimary,
    },
  });
}
