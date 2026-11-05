import React from 'react';
import { View, Text, type LayoutChangeEvent } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { useAppTheme } from '../../theme/ThemeContext';
import { AnimatedPressable } from '../AnimatedPressable';
import { t } from '../../i18n';
import { formatShippingSummary } from '../../utils/sellScreenLogic';
import { sellFormStyles as styles, useSellFormThemedStyles } from './sellFormStyles';

interface SellShippingSectionProps {
  shippingMethod: 'standard' | 'express' | null;
  shippingPayer: 'buyer' | 'seller' | null;
  /** Opens the ShippingPickerSheet — owned by the screen's sheet layer. */
  onOpenShippingSheet: () => void;
  onSectionLayout?: (e: LayoutChangeEvent) => void;
}

/**
 * Shipping — Depop's expandable sub-flow compressed to a summary row that
 * opens the method/payer sheet. Contextual one-line hints sit above the row
 * while the two decisions are still unmade (method first, then payer).
 */
export function SellShippingSection({
  shippingMethod,
  shippingPayer,
  onOpenShippingSheet,
  onSectionLayout,
}: SellShippingSectionProps) {
  const { colors } = useAppTheme();
  const themed = useSellFormThemedStyles();
  return (
    <View style={styles.sectionGroup} onLayout={onSectionLayout}>
      <Text style={[styles.sectionHeading, themed.sectionHeading]}>{t('listing.create.shipping')}</Text>
      {!shippingMethod ? (
        <View style={styles.contextualHintRow}>
          <AppIcon name="car-outline" size={IconSize.sm} color="brand" opticalCenter accessible={false} />
          <Text style={[styles.contextualHintText, { color: colors.textSecondary }]}>
            {t('listing.create.shippingMethodHint')}
          </Text>
        </View>
      ) : null}
      {shippingMethod && !shippingPayer ? (
        <View style={styles.contextualHintRow}>
          <AppIcon name="card-outline" size={IconSize.sm} color="brand" opticalCenter accessible={false} />
          <Text style={[styles.contextualHintText, { color: colors.textSecondary }]}>
            {t('listing.create.shippingPayerHint')}
          </Text>
        </View>
      ) : null}

      <AnimatedPressable
        onPress={onOpenShippingSheet}
        style={[styles.shippingSummaryRow, { borderBottomColor: colors.border }]}
        scaleValue={0.98}
        hapticFeedback="light"
        accessibilityRole="button"
        accessibilityLabel="Configure delivery"
        accessibilityHint="Opens shipping method and payment options"
      >
        <View style={{ flex: 1 }}>
          <Text style={[styles.shippingSummaryLabel, { color: colors.textPrimary }]}>{t('listing.create.delivery')}</Text>
          <Text style={[styles.shippingSummaryValue, { color: shippingMethod ? colors.textSecondary : colors.textMuted }]}>
            {formatShippingSummary(shippingMethod, shippingPayer)}
          </Text>
        </View>
        <AppIcon name="forward" size={IconSize.sm} color="textMuted" opticalCenter accessible={false} />
      </AnimatedPressable>
    </View>
  );
}
