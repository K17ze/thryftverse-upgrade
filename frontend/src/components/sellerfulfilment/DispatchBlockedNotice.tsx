import React, { useMemo } from 'react';
import { View, Text } from 'react-native';
import { AppIcon } from '../common/AppIcon';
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
      <AppIcon concept="error" size="sm" color="dangerText" decorative />
      <Text style={styles.warningText}>
        {verificationHold
          ? 'Dispatch is on hold until the item check finishes. You can ship as soon as it is released.'
          : `This order cannot be dispatched from its current status (${statusLabel}).`}
      </Text>
    </View>
  );
}
