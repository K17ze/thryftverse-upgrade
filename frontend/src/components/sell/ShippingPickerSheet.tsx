import React from 'react';
import { View, Text, StyleSheet, TextInput } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { Control, FontFamily, Radius, Space, Stroke } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { haptics } from '../../utils/haptics';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppSwitch } from '../primitives';
import { BottomSheet } from '../BottomSheet';
import {
  ACCEPTED_RETURN_DEFAULT,
  DISPATCH_DAY_CHOICES,
  RETURN_WINDOW_CHOICES,
  deliveryEstimateChoicesAbove,
  type AcceptedReturnPolicy,
  type ReturnPolicy,
  type ReturnRefundType,
  type ReturnShippingPayer,
} from './shippingOptionsModel';

export interface ShippingPickerSheetProps {
  visible: boolean;
  onClose: () => void;
  shippingMethod: 'standard' | 'express' | null;
  shippingPayer: 'buyer' | 'seller' | null;
  /** Seller-declared postage cost in pounds (migration 424); '' = not
   *  declared. Seller-stated — the checkout quote stays authoritative. */
  shippingCostText: string;
  /** Handling time in business days; null = no promise made. */
  dispatchDays: number | null;
  /** Days the seller expects postage to take; null = nothing stated. */
  deliveryEstimate: number | null;
  localPickup: boolean;
  /** null = the seller has never touched returns. That is a different promise
   *  from a refusal, and this sheet keeps the two distinct because the item
   *  page renders them differently. */
  returnPolicy: ReturnPolicy | null;
  onSetShippingMethod: (method: 'standard' | 'express') => void;
  onSetShippingPayer: (payer: 'buyer' | 'seller') => void;
  onSetShippingCostText: (text: string) => void;
  onSetDispatchDays: (days: number | null) => void;
  onSetDeliveryEstimate: (days: number | null) => void;
  onSetLocalPickup: (offered: boolean) => void;
  onSetReturnPolicy: (policy: ReturnPolicy | null) => void;
}

type ReturnChoice = 'platform' | 'accept' | 'decline';

/**
 * The delivery and returns terms of one listing, authored in one place.
 *
 * Everything decided here is what a buyer is later told on the item page:
 * the service, who pays postage, the handling time, the delivery expectation,
 * whether in-person collection is offered, and the seller's own return terms.
 * The summary row under the Sell form re-renders the published contract with
 * the same wording, and components/sell/shippingOptionsModel.ts is the single
 * owner of both.
 *
 * Two deliberate choices:
 *
 * • Nothing here states a carrier speed. Transit is a seller input because the
 *   server requires every published service to carry one
 *   (backend/api/src/lib/listingCommerceFields.ts) and an estimate this app
 *   invented would become a delivery promise on the item page that no seller
 *   made.
 * • Returns are three named options, not an on/off switch. "I have not set a
 *   policy" and "I refuse returns" are different promises to a buyer and the
 *   app publishes both, so both must be choosable.
 */
function ShippingPickerSheet({
  visible,
  onClose,
  shippingMethod,
  shippingPayer,
  shippingCostText,
  dispatchDays,
  deliveryEstimate,
  localPickup,
  returnPolicy,
  onSetShippingMethod,
  onSetShippingPayer,
  onSetShippingCostText,
  onSetDispatchDays,
  onSetDeliveryEstimate,
  onSetLocalPickup,
  onSetReturnPolicy }: ShippingPickerSheetProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('listing');
  const insets = useSafeAreaInsets();

  const acceptedPolicy: AcceptedReturnPolicy | null = returnPolicy && returnPolicy.accepted === true ? returnPolicy : null;
  const returnChoice: ReturnChoice = returnPolicy === null
    ? 'platform'
    : returnPolicy.accepted === true ? 'accept' : 'decline';

  const chooseReturn = (choice: ReturnChoice) => {
    if (choice === returnChoice) return;
    if (choice === 'platform') onSetReturnPolicy(null);
    else if (choice === 'accept') onSetReturnPolicy(acceptedPolicy ?? ACCEPTED_RETURN_DEFAULT);
    else onSetReturnPolicy({ accepted: false });
    haptics.selection();
  };

  /** An accepted policy is always complete — the union makes a half-filled
   *  window or refund type unrepresentable, so editing one term keeps the
   *  others rather than inventing them. */
  const patchAccepted = (updates: Partial<AcceptedReturnPolicy>) => {
    const base: AcceptedReturnPolicy = acceptedPolicy ?? ACCEPTED_RETURN_DEFAULT;
    const next: AcceptedReturnPolicy = { ...base, ...updates, accepted: true };
    onSetReturnPolicy(next);
    haptics.selection();
  };

  // An item cannot arrive before it is posted: once a handling time is stated
  // the delivery menu offers only longer values.
  const estimateChoices = deliveryEstimateChoicesAbove(dispatchDays);
  const estimateOptions: { value: number | null; label: string }[] = [
    ...estimateChoices.map((days) => ({
      value: days as number,
      label: t('detail.buying.transitDays', { count: days }),
    })),
    { value: null, label: t('shipping.notStated') },
  ];

  const dispatchOptions: { value: number | null; label: string }[] = [
    ...DISPATCH_DAY_CHOICES.map((days) => ({
      value: days as number,
      label: days === 0
        ? t('detail.buying.dispatchSameDay')
        : t('detail.buying.dispatchDays', { days }),
    })),
    { value: null, label: t('shipping.notStated') },
  ];

  const renderChipRow = (
    options: { value: number | null; label: string }[],
    selected: number | null,
    onSelect: (value: number | null) => void,
    unselectedHint?: string,
  ) => (
    <View style={styles.termChips}>
      {options.map((option) => {
        const active = selected === option.value;
        return (
          <AnimatedPressable
            key={String(option.value)}
            style={[styles.termChip, active && { backgroundColor: colors.surfaceAlt }]}
            onPress={() => { onSelect(option.value); haptics.selection(); }}
            hapticFeedback="light"
            accessibilityRole="radio"
            accessibilityState={{ checked: active }}
            accessibilityLabel={option.label}
            accessibilityHint={option.value === null ? unselectedHint : undefined}
          >
            <Text style={[styles.termChipLabel, { color: active ? colors.textPrimary : colors.textSecondary }]}>
              {option.label}
            </Text>
          </AnimatedPressable>
        );
      })}
    </View>
  );

  return (
    <BottomSheet visible={visible} onDismiss={onClose} snapPoint={0.78} scrollable>
        <View
          style={[styles.shippingSheet, { paddingBottom: insets.bottom + Space.md }]}
          accessibilityViewIsModal={true}
        >
          {/* Header */}
          <View style={styles.shippingSheetHeader}>
            <View style={styles.shippingSheetTitleRow}>
              <Text style={[styles.shippingSheetTitle, { color: colors.textPrimary }]}>{t('shipping.termsTitle')}</Text>
              <AnimatedPressable
                hitSlop={Control.hit}
                onPress={onClose}
                accessibilityRole="button"
                accessibilityLabel={t('shipping.close')}
              >
                <AppIcon name="close" size={IconSize.md} color="textMuted" accessible={false} />
              </AnimatedPressable>
            </View>
          </View>

          {/* Delivery service. No transit band is shown beside a service:
              shipping speed is the seller's to state, below. */}
          <Text style={[styles.shippingSheetSectionLabel, { color: colors.textMuted }]}>{t('shipping.serviceGroup')}</Text>
          {(['standard', 'express'] as const).map((m) => {
            const active = shippingMethod === m;
            const label = m === 'standard' ? t('shipping.standard') : t('shipping.express');
            return (
              <AnimatedPressable
                key={m}
                style={[styles.shippingSheetRow, { borderBottomColor: colors.borderSubtle }]}
                onPress={() => { onSetShippingMethod(m); haptics.selection(); }}
                accessibilityRole="radio"
                accessibilityLabel={`${t('shipping.serviceGroup')}: ${label}`}
                accessibilityState={{ selected: active }}
              >
                <AppIcon name={m === 'standard' ? 'car-outline' : 'flash-outline'} size={IconSize.md} color="textPrimary" style={{ marginRight: Space.md }} accessible={false} />
                <Text style={[styles.shippingSheetRowLabel, { color: colors.textPrimary }]}>{label}</Text>
                <View style={[styles.shippingSheetRadioOuter, { borderColor: active ? colors.brand : colors.border }]}>
                  {active && <View style={[styles.shippingSheetRadioInner, { backgroundColor: colors.brand }]} />}
                </View>
              </AnimatedPressable>
            );
          })}

          {/* Who pays section */}
          <Text style={[styles.shippingSheetSectionLabel, { color: colors.textMuted, marginTop: Space.lg }]}>{t('shipping.whoPays')}</Text>
          {(['buyer', 'seller'] as const).map((p) => {
            const active = shippingPayer === p;
            const label = p === 'buyer' ? t('shipping.buyerPays') : t('shipping.sellerPays');
            return (
              <AnimatedPressable
                key={p}
                style={[styles.shippingSheetRow, { borderBottomColor: colors.borderSubtle }]}
                onPress={() => { onSetShippingPayer(p); haptics.selection(); }}
                accessibilityRole="radio"
                accessibilityLabel={`${t('shipping.whoPays')}: ${label}`}
                accessibilityState={{ selected: active }}
              >
                <AppIcon name={p === 'buyer' ? 'person-outline' : 'storefront-outline'} size={IconSize.md} color="textPrimary" style={{ marginRight: Space.md }} accessible={false} />
                <Text style={[styles.shippingSheetRowLabel, { color: colors.textPrimary }]}>{label}</Text>
                <View style={[styles.shippingSheetRadioOuter, { borderColor: active ? colors.brand : colors.border }]}>
                  {active && <View style={[styles.shippingSheetRadioInner, { backgroundColor: colors.brand }]} />}
                </View>
              </AnimatedPressable>
            );
          })}

          {/* Payer consequence hint — Depop's `listing_offer_free_shipping_*_tip`
              pattern: the pitch ("free shipping helps it sell") shows while the
              option is off; once seller-pays is on, the tip becomes the
              mechanism note (cost deducted from the sale). */}
          <Text style={[styles.shippingSheetHint, { color: colors.textMuted }]}>
            {shippingPayer === 'seller' ? t('shipping.sellerPaysHint') : t('shipping.freeShippingHint')}
          </Text>

          {/* Declared postage (migration 424) — a seller-stated display figure
              ("£X postage" on discovery tiles; 0 = you cover it). Optional:
              leaving it empty keeps postage flexible, and the hint states that
              the checkout quote stays authoritative either way. */}
          <Text style={[styles.shippingSheetSectionLabel, { color: colors.textMuted, marginTop: Space.lg }]}>{t('shipping.declaredCostLabel')}</Text>
          <View style={[styles.shippingSheetRow, { borderBottomColor: colors.borderSubtle }]}>
            <AppIcon name="cash-outline" size={IconSize.md} color="textPrimary" style={{ marginRight: Space.md }} accessible={false} />
            <TextInput
              style={[styles.declaredCostInput, { color: colors.textPrimary, borderColor: colors.border }]}
              value={shippingCostText}
              onChangeText={onSetShippingCostText}
              keyboardType="decimal-pad"
              placeholder={t('shipping.declaredCostPlaceholder')}
              placeholderTextColor={colors.textMuted}
              accessibilityLabel={t('shipping.declaredCostLabel')}
              maxLength={9}
            />
          </View>
          <Text style={[styles.shippingSheetHint, { color: colors.textMuted }]}>
            {t('shipping.declaredCostHint')}
          </Text>

          {/* Handling time. "Not stated" is an option because the absence of a
              promise is a state the item page really renders — no dispatch row
              at all — and the seller has to be able to choose it on purpose. */}
          <Text style={[styles.shippingSheetSectionLabel, { color: colors.textMuted, marginTop: Space.lg }]}>{t('shipping.dispatchLabel')}</Text>
          {renderChipRow(dispatchOptions, dispatchDays, onSetDispatchDays, t('shipping.notStatedHint'))}

          {/* Delivery expectation. Same chip grammar, different fact: this is
              the number published as the listing's transit estimate, so the
              menu is filtered against the handling time above. */}
          <Text style={[styles.shippingSheetSectionLabel, { color: colors.textMuted, marginTop: Space.lg }]}>{t('shipping.estimateLabel')}</Text>
          {renderChipRow(estimateOptions, deliveryEstimate, onSetDeliveryEstimate, t('shipping.notStatedHint'))}
          <Text style={[styles.shippingSheetHint, { color: colors.textMuted }]}>
            {t('shipping.estimateHint')}
          </Text>

          {/* In-person collection */}
          <View style={[styles.termSwitchRow, { borderTopColor: colors.borderSubtle }]}>
            <AppIcon name="storefront-outline" size={IconSize.md} color="textPrimary" style={{ marginRight: Space.md }} accessible={false} />
            <View style={styles.termSwitchCopy}>
              <Text style={[styles.termSwitchTitle, { color: colors.textPrimary }]}>{t('shipping.localPickupTitle')}</Text>
              <Text style={[styles.termSwitchSubtitle, { color: colors.textMuted }]}>{t('shipping.localPickupSubtitle')}</Text>
            </View>
            <AppSwitch
              value={localPickup}
              onValueChange={onSetLocalPickup}
              label={t('shipping.localPickupTitle')}
            />
          </View>

          {/* Returns — three named states, not a switch. */}
          <Text style={[styles.shippingSheetSectionLabel, { color: colors.textMuted, marginTop: Space.lg }]}>{t('shipping.returnsTitle')}</Text>
          {([
            { key: 'platform', label: t('shipping.returnsPlatform'), icon: 'shield-checkmark-outline' },
            { key: 'accept', label: t('shipping.returnsAccept'), icon: 'return-down-back' },
            { key: 'decline', label: t('shipping.returnsDecline'), icon: 'close-circle-outline' },
          ] as const).map((option) => {
            const active = returnChoice === option.key;
            return (
              <AnimatedPressable
                key={option.key}
                style={[styles.shippingSheetRow, { borderBottomColor: colors.borderSubtle }]}
                onPress={() => chooseReturn(option.key)}
                accessibilityRole="radio"
                accessibilityLabel={`${t('shipping.returnsTitle')}: ${option.label}`}
                accessibilityState={{ selected: active }}
              >
                <AppIcon name={option.icon} size={IconSize.md} color="textPrimary" style={{ marginRight: Space.md }} accessible={false} />
                <Text style={[styles.shippingSheetRowLabel, { color: colors.textPrimary }]}>{option.label}</Text>
                <View style={[styles.shippingSheetRadioOuter, { borderColor: active ? colors.brand : colors.border }]}>
                  {active && <View style={[styles.shippingSheetRadioInner, { backgroundColor: colors.brand }]} />}
                </View>
              </AnimatedPressable>
            );
          })}
          <Text style={[styles.shippingSheetHint, { color: colors.textMuted }]}>
            {returnChoice === 'platform' ? t('shipping.returnsPlatformHint') : t('shipping.returnsOwnTermsHint')}
          </Text>

          {/* The terms of an accepted policy. They exist only while returns are
              accepted: a refusal carries no window, refund type or payer, and
              the server normalises it to exactly { accepted: false }. */}
          {acceptedPolicy ? (
            <>
              <Text style={[styles.shippingSheetSectionLabel, { color: colors.textMuted, marginTop: Space.lg }]}>
                {t('shipping.returnsWindowLabel')}
              </Text>
              <View style={styles.termChips}>
                {RETURN_WINDOW_CHOICES.map((windowDays) => {
                  const active = acceptedPolicy.windowDays === windowDays;
                  const label = t('detail.sheets.returnWindow', { count: windowDays });
                  return (
                    <AnimatedPressable
                      key={windowDays}
                      style={[styles.termChip, active && { backgroundColor: colors.surfaceAlt }]}
                      onPress={() => patchAccepted({ windowDays })}
                      hapticFeedback="light"
                      accessibilityRole="radio"
                      accessibilityState={{ checked: active }}
                      accessibilityLabel={label}
                    >
                      <Text style={[styles.termChipLabel, { color: active ? colors.textPrimary : colors.textSecondary }]}>
                        {label}
                      </Text>
                    </AnimatedPressable>
                  );
                })}
              </View>

              <Text style={[styles.shippingSheetSectionLabel, { color: colors.textMuted, marginTop: Space.lg }]}>
                {t('detail.buying.refund')}
              </Text>
              {(['money_back', 'money_back_or_replacement'] as const).map((refundType: ReturnRefundType) => {
                const active = acceptedPolicy.refundType === refundType;
                const label = refundType === 'money_back'
                  ? t('detail.buying.refundMoneyBack')
                  : t('detail.buying.refundMoneyBackOrReplacement');
                return (
                  <AnimatedPressable
                    key={refundType}
                    style={[styles.shippingSheetRow, { borderBottomColor: colors.borderSubtle }]}
                    onPress={() => patchAccepted({ refundType })}
                    accessibilityRole="radio"
                    accessibilityLabel={`${t('detail.buying.refund')}: ${label}`}
                    accessibilityState={{ selected: active }}
                  >
                    <Text style={[styles.shippingSheetRowLabel, { color: colors.textPrimary }]}>{label}</Text>
                    <View style={[styles.shippingSheetRadioOuter, { borderColor: active ? colors.brand : colors.border }]}>
                      {active && <View style={[styles.shippingSheetRadioInner, { backgroundColor: colors.brand }]} />}
                    </View>
                  </AnimatedPressable>
                );
              })}

              <Text style={[styles.shippingSheetSectionLabel, { color: colors.textMuted, marginTop: Space.lg }]}>
                {t('detail.buying.returnPostage')}
              </Text>
              {(['buyer', 'seller'] as const).map((payer: ReturnShippingPayer) => {
                const active = acceptedPolicy.returnShippingPayer === payer;
                const label = payer === 'buyer'
                  ? t('detail.buying.returnPostageBuyer')
                  : t('detail.buying.returnPostageSeller');
                return (
                  <AnimatedPressable
                    key={payer}
                    style={[styles.shippingSheetRow, { borderBottomColor: colors.borderSubtle }]}
                    onPress={() => patchAccepted({ returnShippingPayer: payer })}
                    accessibilityRole="radio"
                    accessibilityLabel={`${t('detail.buying.returnPostage')}: ${label}`}
                    accessibilityState={{ selected: active }}
                  >
                    <Text style={[styles.shippingSheetRowLabel, { color: colors.textPrimary }]}>{label}</Text>
                    <View style={[styles.shippingSheetRadioOuter, { borderColor: active ? colors.brand : colors.border }]}>
                      {active && <View style={[styles.shippingSheetRadioInner, { backgroundColor: colors.brand }]} />}
                    </View>
                  </AnimatedPressable>
                );
              })}
            </>
          ) : null}
        </View>
    </BottomSheet>
  );
}

export default ShippingPickerSheet;

const styles = StyleSheet.create({
  shippingSheet: {
    paddingHorizontal: Space.md },
  shippingSheetHeader: {
    alignItems: 'center',
    paddingBottom: Space.sm },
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
    paddingVertical: Space.smMd,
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
    borderWidth: Stroke.emphasis,
    alignItems: 'center',
    justifyContent: 'center' },
  shippingSheetRadioInner: {
    width: 10,
    height: 10,
    borderRadius: Radius.full },
  // Declared postage input (migration 424) — the row's text control: a quiet
  // bordered field, the sheet's own input grammar, not a card chrome.
  declaredCostInput: {
    flex: 1,
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: FontFamily.regular,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    borderWidth: Stroke.standard,
    borderRadius: Radius.md,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm },
  shippingSheetHint: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.regular,
    marginTop: Space.sm },
  // ── Value pickers (handling time, delivery expectation, return window) —
  //    the same flat-chip grammar as the bundle-rate picker in
  //    Settings → Postage, so one viewport never carries two chip styles. ──
  termChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: Space.xs,
    marginTop: Space.sm },
  termChip: {
    minHeight: Control.chrome,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs,
    borderRadius: Radius.sm,
    alignItems: 'center',
    justifyContent: 'center' },
  termChipLabel: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  // ── Toggle rows (in-person collection) — title + one mechanism note. ──
  termSwitchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Space.smMd,
    minHeight: Control.row,
    borderTopWidth: StyleSheet.hairlineWidth },
  termSwitchCopy: {
    flex: 1,
    paddingRight: Space.md },
  termSwitchTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: FontFamily.medium,
    lineHeight: TypographyV2.bodyStrong.lineHeight },
  termSwitchSubtitle: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.regular,
    lineHeight: TypographyV2.meta.lineHeight,
    marginTop: Space.xxs },
});
