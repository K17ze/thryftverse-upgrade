import React, { useState, useCallback } from 'react';
import { View, Text, StyleSheet, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, FontFamily } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { ConfirmationSheet } from '../ConfirmationSheet';

import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';

export interface SettingsSignOutRowProps {
  username?: string | null;
  onSignOut: () => Promise<void> | void;
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: Space.sm + Space.xs,
      paddingHorizontal: Space.md,
      minHeight: 50,
      gap: Space.sm,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border },
    icon: {
      width: 24,
      alignItems: 'center',
      justifyContent: 'center' },
    label: {
      flex: 1,
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: FontFamily.regular,
      color: colors.dangerText,
      letterSpacing: TypographyV2.body.letterSpacing } });

export function SettingsSignOutRow({ username, onSignOut }: SettingsSignOutRowProps) {
  const { colors } = useAppTheme();
  const { t: ts } = useAppTranslation('settings');
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const [isBusy, setIsBusy] = useState(false);
  const [confirmVisible, setConfirmVisible] = useState(false);

  const handlePress = useCallback(() => {
    if (isBusy) return;
    setConfirmVisible(true);
  }, [isBusy]);

  const handleConfirm = useCallback(async () => {
    setIsBusy(true);
    try {
      await onSignOut();
    } finally {
      setIsBusy(false);
    }
  }, [onSignOut]);

  return (
    <>
    <AnimatedPressable
      onPress={handlePress}
      activeOpacity={0.7}
      scaleValue={0.98}
      hapticFeedback="medium"
      disabled={isBusy}
      accessibilityRole="button"
      accessibilityLabel={ts('signOut.a11yLabel')}
      accessibilityHint={ts('signOut.a11yHint')}
      accessibilityState={{ busy: isBusy, disabled: isBusy }}
    >
      <View style={styles.row}>
        {isBusy ? (
          <ActivityIndicator size={20} color={colors.dangerText} style={styles.icon} />
        ) : (
          <View style={styles.icon}>
            <AppIcon name="log-out-outline" size={IconSize.lg} color="dangerText" accessible={false} />
          </View>
        )}
        <Text style={styles.label}>
          {isBusy ? ts('signOut.signingOut') : ts('signOut.label')}
        </Text>
      </View>
    </AnimatedPressable>

    <ConfirmationSheet
      visible={confirmVisible}
      onDismiss={() => setConfirmVisible(false)}
      title={ts('signOut.confirmTitle')}
      message={
        username
          ? ts('signOut.confirmBodyUser', { username })
          : ts('signOut.confirmBody')
      }
      confirmLabel={ts('signOut.label')}
      variant="danger"
      onConfirm={handleConfirm}
    />
    </>
  );
}
