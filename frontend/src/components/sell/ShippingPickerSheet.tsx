import React from 'react';
import { View, Text, StyleSheet, Modal, Pressable } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAppTheme } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { Space, Radius, FontFamily, Control } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { haptics } from '../../utils/haptics';
import { AppIcon } from '../../components/common/AppIcon';
import { IconSize } from '../../theme/iconTokens';

export interface ShippingPickerSheetProps {
  visible: boolean;
  onClose: () => void;
  shippingMethod: 'standard' | 'express' | null;
  shippingPayer: 'buyer' | 'seller' | null;
  onSetShippingMethod: (method: 'standard' | 'express') => void;
  onSetShippingPayer: (payer: 'buyer' | 'seller') => void;
}

/**
 * Bottom sheet modal for selecting shipping method and who pays.
 * Slides up from the bottom with a backdrop dismiss. Uses radio-style
 * selection rows for each option.
 */
function ShippingPickerSheet({
  visible,
  onClose,
  shippingMethod,
  shippingPayer,
  onSetShippingMethod,
  onSetShippingPayer }: ShippingPickerSheetProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('listing');
  const insets = useSafeAreaInsets();

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={true}
      onRequestClose={onClose}
    >
      <Pressable
        style={[styles.shippingSheetBackdrop, { backgroundColor: colors.overlay }]}
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel={t('shipping.closeOptions')}
      >
        <View
          style={[styles.shippingSheet, { backgroundColor: colors.surfaceElevated, paddingBottom: insets.bottom + Space.md }]}
          accessibilityViewIsModal={true}
        >
          {/* Header */}
          <View style={styles.shippingSheetHeader}>
            <View style={[styles.shippingSheetHandle, { backgroundColor: colors.border }]} />
            <View style={styles.shippingSheetTitleRow}>
              <Text style={[styles.shippingSheetTitle, { color: colors.textPrimary }]}>{t('shipping.title')}</Text>
              <Pressable
                hitSlop={Control.hit}
                onPress={() => { onClose(); haptics.tap(); }}
                accessibilityRole="button"
                accessibilityLabel={t('shipping.close')}
              >
                <AppIcon name="close" size={IconSize.md} color="textMuted" accessible={false} />
              </Pressable>
            </View>
          </View>

          {/* Shipping method options — redundant eyebrow removed per brief */}
          {(['standard', 'express'] as const).map((m) => {
            const active = shippingMethod === m;
            return (
              <Pressable
                key={m}
                style={({ pressed }) => [styles.shippingSheetRow, { borderBottomColor: colors.borderSubtle }, pressed && { opacity: 0.6 }]}
                onPress={() => { onSetShippingMethod(m); haptics.selection(); }}
                accessibilityRole="radio"
                accessibilityLabel={`${t('shipping.title')}: ${m === 'standard' ? t('shipping.standard') : t('shipping.express')}`}
                accessibilityState={{ selected: active }}
              >
                <AppIcon name={m === 'standard' ? 'car-outline' : 'flash-outline'} size={IconSize.md} color="textPrimary" style={{ marginRight: Space.md }} accessible={false} />
                <Text style={[styles.shippingSheetRowLabel, { color: colors.textPrimary }]}>
                  {m === 'standard' ? t('shipping.standard') : t('shipping.express')}
                </Text>
                <View style={[styles.shippingSheetRadioOuter, { borderColor: active ? colors.brand : colors.border }]}>
                  {active && <View style={[styles.shippingSheetRadioInner, { backgroundColor: colors.brand }]} />}
                </View>
              </Pressable>
            );
          })}

          {/* Who pays section */}
          <Text style={[styles.shippingSheetSectionLabel, { color: colors.textMuted, marginTop: Space.lg }]}>{t('shipping.whoPays')}</Text>
          {(['buyer', 'seller'] as const).map((p) => {
            const active = shippingPayer === p;
            return (
              <Pressable
                key={p}
                style={({ pressed }) => [styles.shippingSheetRow, { borderBottomColor: colors.borderSubtle }, pressed && { opacity: 0.6 }]}
                onPress={() => { onSetShippingPayer(p); haptics.selection(); }}
                accessibilityRole="radio"
                accessibilityLabel={`${t('shipping.whoPays')}: ${p === 'buyer' ? t('shipping.buyerPays') : t('shipping.sellerPays')}`}
                accessibilityState={{ selected: active }}
              >
                <AppIcon name={p === 'buyer' ? 'person-outline' : 'storefront-outline'} size={IconSize.md} color="textPrimary" style={{ marginRight: Space.md }} accessible={false} />
                <Text style={[styles.shippingSheetRowLabel, { color: colors.textPrimary }]}>
                  {p === 'buyer' ? t('shipping.buyerPays') : t('shipping.sellerPays')}
                </Text>
                <View style={[styles.shippingSheetRadioOuter, { borderColor: active ? colors.brand : colors.border }]}>
                  {active && <View style={[styles.shippingSheetRadioInner, { backgroundColor: colors.brand }]} />}
                </View>
              </Pressable>
            );
          })}

          {/* Payer consequence hint — Depop's `listing_offer_free_shipping_*_tip`
              pattern: the pitch ("free shipping helps it sell") shows while the
              option is off; once seller-pays is on, the tip becomes the
              mechanism note (cost deducted from the sale). */}
          <Text style={[styles.shippingSheetHint, { color: colors.textMuted }]}>
            {shippingPayer === 'seller' ? t('shipping.sellerPaysHint') : t('shipping.freeShippingHint')}
          </Text>
        </View>
      </Pressable>
    </Modal>
  );
}

export default ShippingPickerSheet;

const styles = StyleSheet.create({
  shippingSheetBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'transparent' },
  shippingSheet: {
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    paddingTop: Space.xs,
    paddingHorizontal: Space.md },
  shippingSheetHeader: {
    alignItems: 'center',
    paddingBottom: Space.sm },
  shippingSheetHandle: {
    width: 36,
    height: 4,
    borderRadius: Radius.full,
    marginBottom: Space.sm },
  shippingSheetTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%' },
  shippingSheetTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: FontFamily.semibold,
    lineHeight: TypographyV2.bodyStrong.lineHeight },
  shippingSheetSectionLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.medium,
    lineHeight: TypographyV2.meta.lineHeight,
    letterSpacing: TypographyV2.meta.letterSpacing,
    textTransform: 'uppercase',
    marginBottom: Space.xs },
  shippingSheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Space.sm + Space.xs,
    minHeight: Control.row,
    borderBottomWidth: StyleSheet.hairlineWidth },
  shippingSheetRowLabel: {
    flex: 1,
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: FontFamily.regular,
    lineHeight: TypographyV2.bodyStrong.lineHeight },
  shippingSheetRadioOuter: {
    width: 20,
    height: 20,
    borderRadius: Radius.full,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center' },
  shippingSheetRadioInner: {
    width: 10,
    height: 10,
    borderRadius: Radius.full },
  shippingSheetHint: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.regular,
    marginTop: Space.sm } });
