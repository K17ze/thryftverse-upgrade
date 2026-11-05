import React from 'react';
import { View, Text, Pressable } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { HitSlop } from '../../theme/designTokens';
import { createVerificationScreenStyles } from './verificationScreenStyles';
import { IconSize } from '../../theme/iconTokens';

export interface VerificationFlowCardProps {
  /** Step title rendered in the card header. */
  title: string;
  /** Close-button press — returns to the status surface. */
  onClose: () => void;
  closeAccessibilityLabel: string;
  closeAccessibilityHint: string;
  children: React.ReactNode;
}

/**
 * Shared card shell for the KYC and DAC7 in-screen flows: a titled header
 * with a close control above a padded body.
 */
export function VerificationFlowCard({
  title,
  onClose,
  closeAccessibilityLabel,
  closeAccessibilityHint,
  children }: VerificationFlowCardProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createVerificationScreenStyles(colors), [colors]);
  return (
    <View style={styles.flowCard}>
      <View style={styles.flowHeader}>
        <Text style={[styles.flowTitle, { color: colors.textPrimary }]}>
          {title}
        </Text>
        <Pressable
          onPress={onClose}
          accessibilityLabel={closeAccessibilityLabel}
          accessibilityHint={closeAccessibilityHint}
          accessibilityRole="button"
          hitSlop={HitSlop.around(IconSize.standard)}
          style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
        >
          <AppIcon name="close-outline" size="standard" color="textMuted" decorative />
        </Pressable>
      </View>
      <View style={styles.flowBody}>{children}</View>
    </View>
  );
}
