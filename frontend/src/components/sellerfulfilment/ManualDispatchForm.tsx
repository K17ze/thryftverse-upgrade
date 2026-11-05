import React, { useMemo } from 'react';
import { View, Text, Pressable, TextInput } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { HitSlop } from '../../theme/designTokens';
import { haptics } from '../../utils/haptics';
import { MANUAL_CARRIERS } from './fulfilmentViewModels';
import { createSellerFulfilmentStyles } from './sellerFulfilmentScreenStyles';
import { IconSize } from '../../theme/iconTokens';

export interface ManualDispatchFormProps {
  trackingNumber: string;
  onChangeTrackingNumber: (value: string) => void;
  shippingProvider: string;
  showCarrierDropdown: boolean;
  onToggleCarrierDropdown: () => void;
  onSelectCarrier: (carrier: string) => void;
}

/**
 * Manual shipping form: carrier picker + tracking input. Rendered as the
 * primary content in manual mode, and as the fallback path when integrated
 * label generation is unavailable — one authored block shared by both.
 */
export function ManualDispatchForm({
  trackingNumber,
  onChangeTrackingNumber,
  shippingProvider,
  showCarrierDropdown,
  onToggleCarrierDropdown,
  onSelectCarrier }: ManualDispatchFormProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createSellerFulfilmentStyles(colors), [colors]);

  return (
    <>
      <Text style={styles.inputLabel}>Carrier</Text>
      <Pressable
        style={styles.carrierSelector}
        onPress={() => { haptics.tap(); onToggleCarrierDropdown(); }}
        accessibilityRole="button"
        accessibilityLabel="Select carrier"
      >
        <Text style={[styles.carrierSelectorText, !shippingProvider && styles.placeholderText]}>
          {shippingProvider || 'Select carrier'}
        </Text>
        <AppIcon concept={showCarrierDropdown ? 'chevron-up' : 'chevron-down'} size="sm" color="textMuted" decorative />
      </Pressable>

      {showCarrierDropdown && (
        <View style={styles.carrierDropdown}>
          {MANUAL_CARRIERS.map((carrier) => (
            <Pressable
              key={carrier}
              style={styles.carrierOption}
              onPress={() => {
                haptics.selection();
                onSelectCarrier(carrier);
              }}
              accessibilityRole="button"
              accessibilityLabel={`Select ${carrier}`}
              hitSlop={HitSlop.around(IconSize.sm)}
            >
              <Text style={[
                styles.carrierOptionText,
                shippingProvider === carrier && styles.carrierOptionTextActive,
              ]}>
                {carrier}
              </Text>
              {shippingProvider === carrier && (
                <AppIcon concept="check" size="sm" color="brand" decorative />
              )}
            </Pressable>
          ))}
        </View>
      )}

      <Text style={styles.inputLabel}>Tracking number</Text>
      <View style={styles.trackingInputRow}>
        <TextInput
          style={[styles.textInput, styles.trackingInputField]}
          placeholder="Enter tracking number"
          placeholderTextColor={colors.textMuted}
          value={trackingNumber}
          onChangeText={onChangeTrackingNumber}
          autoCapitalize="none"
          autoCorrect={false}
          accessibilityLabel="Tracking number"
        />
        {/* Tracking numbers are almost always copied from the carrier site —
            a paste affordance avoids the long-press dance. */}
        <Pressable
          onPress={async () => {
            const text = await Clipboard.getStringAsync();
            const trimmed = text.trim();
            if (trimmed) {
              haptics.selection();
              onChangeTrackingNumber(trimmed);
            }
          }}
          hitSlop={HitSlop.around(IconSize.compact)}
          accessibilityRole="button"
          accessibilityLabel="Paste tracking number from clipboard"
        >
          <AppIcon name="clipboard-outline" size="compact" color="brand" decorative />
        </Pressable>
      </View>

      <Text style={styles.hintText}>
        A valid tracking number is required to confirm dispatch. The buyer will receive it automatically.
      </Text>
    </>
  );
}
