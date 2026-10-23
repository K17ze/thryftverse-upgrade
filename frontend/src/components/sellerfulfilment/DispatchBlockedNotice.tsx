import React, { useMemo } from 'react';
import { View, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import { createSellerFulfilmentStyles } from './sellerFulfilmentScreenStyles';

export interface DispatchBlockedNoticeProps {
  statusLabel: string;
  /**
   * The item check is holding dispatch, not the order status. The notice
   * names that instead of blaming a status the seller cannot change.
   */
  verificationHold?: boolean;
}

/**
 * Shown when the canonical capability resolver says the order cannot be
 * dispatched from its current status. Inline warning, not a panel.
 */
export function DispatchBlockedNotice({ statusLabel, verificationHold = false }: DispatchBlockedNoticeProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createSellerFulfilmentStyles(colors), [colors]);

  return (
    <View style={styles.warningInline}>
      <Ionicons name="alert-circle-outline" size={16} color={colors.dangerText} aria-hidden={true} />
      <Text style={styles.warningText}>
        {verificationHold
          ? 'Dispatch is on hold until the item check finishes. You can ship as soon as it is released.'
          : `This order cannot be dispatched from its current status (${statusLabel}).`}
      </Text>
    </View>
  );
}
