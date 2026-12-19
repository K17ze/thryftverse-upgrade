import React from 'react';
import { View, StyleSheet, Pressable, Text } from 'react-native';
import { BottomSheet } from '../BottomSheet';
import { useAppTheme } from '../../theme/ThemeContext';
import { FontFamily, Space } from '../../theme/designTokens';
import { SheetChrome } from '../../theme/sheetChrome';
import { TypographyV2 } from '../../theme/typography.v2';

/**
 * FormSheet — keyboard-aware, stable title/action, no decorative blur.
 *
 * Standard sheet radius, subtle shadow. A pinned title bar with optional
 * left/right actions stays stable above the scrolling content so the user
 * always knows what they are editing and how to escape. Used for forms,
 * editors, and settings panels.
 */
export interface FormSheetProps {
  visible: boolean;
  onDismiss: () => void;
  children: React.ReactNode;
  /** Title shown in the pinned title bar. */
  title?: string;
  /** Optional left action (e.g. a Cancel button). */
  leftAction?: {
    label: string;
    onPress: () => void;
  };
  /** Optional right action (e.g. a Save / Done button). */
  rightAction?: {
    label: string;
    onPress: () => void;
    /** When true, renders the right action in the danger color. */
    destructive?: boolean;
    /** When true, the action is inert, dimmed and exposed as disabled —
     *  a truthful disabled state for actions that have nothing to do yet
     *  (an unchanged form save, an in-flight submit). */
    disabled?: boolean;
  };
  /** Fraction of screen height. Defaults to 0.6. */
  snapPoint?: number;
  /**
   * Forwarded to BottomSheet. Set false when the content owns its own
   * scroll surface (e.g. a FlatList) so it isn't nested inside the
   * sheet's ScrollView.
   */
  scrollable?: boolean;
}

export function FormSheet({
  visible,
  onDismiss,
  children,
  title,
  leftAction,
  rightAction,
  snapPoint = 0.6,
  scrollable }: FormSheetProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  return (
    <BottomSheet
      visible={visible}
      onDismiss={onDismiss}
      snapPoint={snapPoint}
      variant="form"
      scrollable={scrollable}
    >
      {(title || leftAction || rightAction) && (
        <View style={styles.titleBar}>
          {/* Left action slot — keeps the title bar balanced. */}
          <View style={styles.actionSlot}>
            {leftAction && (
              <Pressable
                style={styles.actionButton}
                onPress={leftAction.onPress}
                accessibilityRole="button"
                accessibilityLabel={leftAction.label}
              >
                <Text style={styles.actionText}>{leftAction.label}</Text>
              </Pressable>
            )}
          </View>

          {/* Centered title — stable identity for the form. */}
          {title && <Text style={styles.title} numberOfLines={1}>{title}</Text>}

          {/* Right action slot — primary or destructive. */}
          <View style={styles.actionSlot}>
            {rightAction && (
              <Pressable
                style={styles.actionButton}
                onPress={rightAction.disabled ? undefined : rightAction.onPress}
                disabled={rightAction.disabled}
                accessibilityRole="button"
                accessibilityLabel={rightAction.label}
                accessibilityState={rightAction.disabled ? { disabled: true } : undefined}
              >
                <Text
                  style={[
                    styles.actionText,
                    rightAction.destructive
                      ? styles.actionTextDestructive
                      : styles.actionTextEmphasis,
                    rightAction.disabled && styles.actionTextDisabled,
                  ]}
                >
                  {rightAction.label}
                </Text>
              </Pressable>
            )}
          </View>
        </View>
      )}

      {children}
    </BottomSheet>
  );
}

const createStyles = (colors: ReturnType<typeof useAppTheme>['colors']) =>
  StyleSheet.create({
    titleBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      // The title band uses the measured `bottom_sheet_header_cell_height`
      // (60dp), replacing the former 48pt title bar. Its action slots use the
      // measured `m3_btn_dialog_btn_min_width` (64dp) and the 48pt action box.
      minHeight: SheetChrome.header.minHeight,
      marginBottom: Space.sm },
    actionSlot: {
      minWidth: SheetChrome.done.minWidth,
      alignItems: 'flex-start' },
    actionButton: {
      minHeight: SheetChrome.done.minHeight,
      justifyContent: 'center',
      paddingHorizontal: Space.xs },
    actionText: {
      fontFamily: FontFamily.regular,
      fontSize: TypographyV2.body.size,
      color: colors.textSecondary },
    actionTextEmphasis: {
      fontFamily: FontFamily.semibold,
      color: colors.textPrimary },
    actionTextDestructive: {
      fontFamily: FontFamily.semibold,
      color: colors.dangerText },
    actionTextDisabled: {
      color: colors.textMuted },
    title: {
      flex: 1,
      textAlign: 'center',
      fontFamily: FontFamily.semibold,
      fontSize: TypographyV2.sectionTitle.size,
      lineHeight: TypographyV2.sectionTitle.lineHeight,
      letterSpacing: TypographyV2.sectionTitle.letterSpacing,
      color: colors.textPrimary } });
