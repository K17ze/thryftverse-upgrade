/**
 * LiveSheetScaffold — shared sheet chrome for the live viewer's bottom
 * sheets: a full-stage dismiss overlay and a non-actionable sheet container.
 *
 * The sheet body is a plain View that claims the responder via
 * onStartShouldSetResponder so taps on the sheet do not fall through to the
 * dismiss overlay — it is intentionally NOT a pressable.
 */
import React, { useMemo } from 'react';
import { View, StyleSheet } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space } from '../../theme/designTokens';
import { SheetChrome } from '../../theme/sheetChrome';
import { AnimatedPressable } from '../AnimatedPressable';

interface LiveSheetScaffoldProps {
  onClose: () => void;
  overlayAccessibilityLabel: string;
  children: React.ReactNode;
}

export function LiveSheetScaffold({ onClose, overlayAccessibilityLabel, children }: LiveSheetScaffoldProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <AnimatedPressable
      style={[styles.sheetOverlay, { backgroundColor: colors.overlay }]}
      onPress={onClose}
      accessibilityRole="button"
      accessibilityLabel={overlayAccessibilityLabel}
    >
      <View
        style={[styles.sheet, { backgroundColor: colors.surface, borderColor: colors.border }]}
        onStartShouldSetResponder={() => true}
      >
        {/* Canonical sheet chrome: Radius.sheet corners and the measured
            32×4 drag handle all three reference apps name
            (m3_comp_sheet_bottom_docked_drag_handle_*). This scaffold is an
            in-stage overlay rather than the BottomSheet engine, so it reads
            the same tokens directly instead of mounting a second engine. */}
        <View style={[styles.sheetHandle, { backgroundColor: colors.border }]} />
        {children}
      </View>
    </AnimatedPressable>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  sheetOverlay: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    top: 0,
    justifyContent: 'flex-end' },
  sheet: {
    borderTopLeftRadius: SheetChrome.radius,
    borderTopRightRadius: SheetChrome.radius,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Space.lg,
    paddingTop: Space.sm,
    paddingBottom: Space.xl,
    gap: Space.sm },
  sheetHandle: {
    width: SheetChrome.grabber.width,
    height: SheetChrome.grabber.height,
    borderRadius: SheetChrome.grabber.borderRadius,
    alignSelf: 'center' } });
