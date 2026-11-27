import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { BottomSheet } from './BottomSheet';
import { AppButton } from './ui/AppButton';
import { AppIcon } from './common/AppIcon';
import { IconSize } from '../theme/iconTokens';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { Space, Radius } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';

export type ConfirmationSheetVariant = 'default' | 'danger';

interface ConfirmationSheetProps {
  visible: boolean;
  onDismiss: () => void;
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel?: () => void;
  variant?: ConfirmationSheetVariant;
  /**
   * In-flight state for the confirmed action. When true the confirm button
   * shows its loading state, both buttons disable, and the sheet cannot be
   * dismissed — a destructive/money action must not be re-tappable while
   * its request is in flight. Callers drive this from their mutation
   * pending state and keep `visible` true until the request settles.
   */
  busy?: boolean;
  /**
   * Why the last attempt failed. Rendered inline, above the actions, with the
   * confirm action left live: a failure inside a confirmation must carry its
   * own recovery rather than close the sheet and hand the reason to a toast.
   * Callers drive this from the rejected request (`hooks/useConfirmation`
   * owns that state machine).
   */
  error?: string | null;
}

/**
 * ConfirmationSheet — a semantic wrapper around BottomSheet that renders a
 * standard confirm/cancel layout. Used to replace native Alert.alert dialogs
 * with the app's bottom-sheet material language.
 *
 * The sheet uses the `transaction` BottomSheet variant — restrained, no
 * decorative blur — which matches its role as a consequence-clarifying
 * confirmation surface (see BottomSheet variant docs).
 */
export function ConfirmationSheet({
  visible,
  onDismiss,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  onConfirm,
  onCancel,
  variant = 'default',
  busy = false,
  error = null }: ConfirmationSheetProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  const handleConfirm = () => {
    if (busy) return;
    onConfirm();
  };

  const handleCancel = () => {
    if (busy) return;
    if (onCancel) {
      onCancel();
    } else {
      onDismiss();
    }
  };

  return (
    <BottomSheet
      visible={visible}
      onDismiss={busy ? () => {} : onDismiss}
      variant="transaction"
      snapPoint={0.42}
    >
      <View
        style={styles.container}
        accessibilityRole="alert"
        accessibilityLabel={title}
        accessibilityLiveRegion="assertive"
      >
        <Text style={styles.title} accessibilityRole="header">
          {title}
        </Text>
        {message ? (
          <Text style={styles.message}>{message}</Text>
        ) : null}
        {error ? (
          // Inline failure, not a second dialog and not a toast behind the
          // sheet: the reason and the retry are in the same place the person
          // just acted. No shake — a rejected request is not a blocking error
          // that must move the screen.
          <View style={styles.errorRow} accessibilityLiveRegion="polite">
            <AppIcon concept="warning" size={IconSize.sm} color="dangerText" decorative />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}
        <View style={styles.actions}>
          <AppButton
            title={confirmLabel}
            onPress={handleConfirm}
            variant={variant === 'danger' ? 'danger' : 'primary'}
            size="lg"
            style={styles.confirmButton}
            loading={busy}
            accessibilityLabel={confirmLabel}
            accessibilityHint={
              error
                ? 'Tries this again'
                : variant === 'danger'
                  ? 'Confirms this destructive action'
                  : 'Confirms this action'
            }
          />
          <AppButton
            title={cancelLabel}
            onPress={handleCancel}
            variant="ghost"
            size="md"
            disabled={busy}
            accessibilityLabel={cancelLabel}
            accessibilityHint="Cancels this action and dismisses the dialog"
          />
        </View>
      </View>
    </BottomSheet>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      flex: 1,
      justifyContent: 'center',
      paddingBottom: Space.lg },
    title: {
      fontSize: TypographyV2.sectionTitle.size,
      lineHeight: TypographyV2.sectionTitle.lineHeight,
      fontFamily: TypographyV2.sectionTitle.fontFamily,
      letterSpacing: TypographyV2.sectionTitle.letterSpacing,
      color: colors.textPrimary,
      marginBottom: Space.sm },
    message: {
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight,
      fontFamily: TypographyV2.body.fontFamily,
      letterSpacing: TypographyV2.body.letterSpacing,
      color: colors.textSecondary,
      marginBottom: Space.lg },
    errorRow: {
      // Flat status row on the sheet canvas, separated by a hairline: the
      // failure is a state of this surface, not a panel inside a panel.
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: Space.sm,
      paddingTop: Space.sm,
      paddingBottom: Space.lg },
    errorText: {
      flex: 1,
      fontSize: TypographyV2.bodyCopy.size,
      lineHeight: TypographyV2.bodyCopy.lineHeight,
      fontFamily: TypographyV2.bodyCopy.fontFamily,
      color: colors.dangerText },
    actions: {
      gap: Space.sm },
    confirmButton: {
      borderRadius: Radius.lg,
      marginBottom: Space.xs } });
