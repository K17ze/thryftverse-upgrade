import React from 'react';
import { View, Text, StyleSheet, Modal, Pressable, TextInput } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, Stroke, Control, FontFamily } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { RadiusRoleValue } from '../../theme/surfaceRadiusRules';
import { haptics } from '../../utils/haptics';
import { AppButton } from '../ui/AppButton';
import { CURRENCIES, type SupportedCurrencyCode } from '../../constants/currencies';
import { formatFiatAmount } from '../../utils/currency';
import { readerLocale } from '../../utils/readerLocale';
import {
  alertBasisExplanation,
  alertDirectionPhrase,
  PRICE_ALERT_DENOMINATION,
  alertTargetCurrencyNote,
  alertTargetErrorCopy,
  isAlertTargetAlreadyMet,
  parseAlertTargetPrice,
  type PriceAlertCondition,
} from './priceAlertAuthoring';

/**
 * Price alert creation modal — flagship treatment with semantic condition
 * colours. Extracted verbatim from AssetDetailScreen; behaviour, props,
 * and styles are unchanged.
 *
 * Everything this sheet states about price is stated in the asset's denomination. An alert
 * is authored, stored and evaluated in that currency: the target goes to
 * `coown_price_alerts.target_price_gbp_minor` as pence (routes/coOwn.ts:819 requires a
 * positive integer, 106_user_settings_privacy.sql:56 stores it) and the evaluator compares it
 * against a GBP price mark scaled by 100 (coOwnAlertEvaluatorHandler.ts:170). The reader's
 * display currency is not part of that contract. Before this change the sheet showed the
 * current price as the display currency’s symbol pasted onto an unconverted GBP number, and
 * labelled the input with that same symbol — a reader browsing in USD saw a dollar figure for
 * a price that is forty-eight pounds, then typed a pound amount into a field labelled in
 * dollars, while the row directly above it declared "Denomination GBP".
 */
export interface CoOwnPriceAlertFormProps {
  visible: boolean;
  onClose: () => void;
  alertTargetPrice: string;
  onAlertTargetPriceChange: (text: string) => void;
  alertCondition: PriceAlertCondition;
  onAlertConditionChange: (condition: PriceAlertCondition) => void;
  alertSubmitting: boolean;
  onSubmit: () => void;
  /** U52: Denomination currency code (e.g. "GBP"). */
  denomination?: string;
  /** U52: Trigger basis — what price the alert is compared against. */
  triggerBasis?: 'last_trade' | 'reference';
  /** U52: Current observed price in GBP major units, or null when unavailable. */
  currentPriceGbp?: number | null;
}

export function CoOwnPriceAlertForm({
  visible,
  onClose,
  alertTargetPrice,
  onAlertTargetPriceChange,
  alertCondition,
  onAlertConditionChange,
  alertSubmitting,
  onSubmit,
  denomination = 'GBP',
  triggerBasis = 'last_trade',
  currentPriceGbp = null,
}: CoOwnPriceAlertFormProps) {
  const { colors } = useAppTheme();

  // The denomination the caller declares is the currency the alert is denominated in.
  // Guard it: this prop arrives from a screen, and an unsupported code must not render
  // `undefined` where a currency symbol belongs.
  const denominationCode = (denomination in CURRENCIES ? denomination : 'GBP') as SupportedCurrencyCode;
  const currentPriceText = currentPriceGbp != null
    ? formatFiatAmount(currentPriceGbp, denominationCode)
    : '—';
  const targetParse = parseAlertTargetPrice(alertTargetPrice, { readerLocale: readerLocale() });
  const targetErrorText = !targetParse.ok && alertTargetPrice.trim().length > 0
    ? alertTargetErrorCopy(targetParse.reason)
    : null;
  // A money field is a round trip: the example the field offers and the reason it rejects something
  // are both produced by the same module that draws every price on this sheet, for the currency the
  // alert is stored in. An example typed out in English decimal style is a format the app never uses.
  const targetExample = formatFiatAmount(25, PRICE_ALERT_DENOMINATION);
  // The sheet speaks the asset's denomination everywhere else, and the target is the one value this
  // contract cannot hold in any currency but its own. Where those two meet, the field says so.
  const targetCurrencyNote = alertTargetCurrencyNote(denominationCode);
  // Whether this target is already satisfied lives in the same rule the confirmation and the
  // evaluator follow: the first pass whose mark satisfies the condition is the one that notifies,
  // inclusive of equality. A target that is already met is not a mistake - it is an alert that will
  // notify almost immediately - so the sheet says so before the alert is created, rather than
  // letting the first notification arrive unexplained.
  const targetAlreadyMet = targetParse.ok && currentPriceGbp != null
    ? isAlertTargetAlreadyMet(alertCondition, targetParse.minorUnits, currentPriceGbp)
    : false;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={[priceAlertStyles.overlay, { backgroundColor: colors.overlay }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={[priceAlertStyles.sheet, { backgroundColor: colors.surface }]}>
          {/* Header with icon */}
          <View style={priceAlertStyles.headerRow}>
            <View style={[priceAlertStyles.headerIcon, { backgroundColor: colors.brand }]}>
              <Ionicons name="notifications" size={20} color={colors.textInverse} />
            </View>
            <View style={priceAlertStyles.headerText}>
              <Text style={[priceAlertStyles.sheetTitle, { color: colors.textPrimary }]} maxFontSizeMultiplier={1.3}>Create price alert</Text>
              <Text style={[priceAlertStyles.sheetSubtitle, { color: colors.textSecondary }]} maxFontSizeMultiplier={1.4}>
                Get notified when the price {alertDirectionPhrase(alertCondition)} your target.
              </Text>
            </View>
          </View>

          {/* U52: Price semantics — denomination, trigger basis, current observed price.
              The basis is not a choice the user makes: the evaluator takes the last settled
              trade for the asset and only falls back to the reference value when no trade has
              settled, and it prefers an appraisal over the offering price there (:138-165).
              The copy describes that rule instead of naming one half of it as a setting. */}
          <View style={[priceAlertStyles.priceContext, { borderColor: colors.borderSubtle }]}>
            <View style={priceAlertStyles.priceContextRow}>
              <Text style={[priceAlertStyles.priceContextLabel, { color: colors.textMuted }]}>Denomination</Text>
              <Text style={[priceAlertStyles.priceContextValue, { color: colors.textPrimary }]}>{denominationCode}</Text>
            </View>
            <View style={priceAlertStyles.priceContextRow}>
              <Text style={[priceAlertStyles.priceContextLabel, { color: colors.textMuted }]}>Trigger basis</Text>
              <Text style={[priceAlertStyles.priceContextValue, { color: colors.textPrimary }]}>
                {triggerBasis === 'last_trade' ? 'Last settled trade' : 'Reference value'}
              </Text>
            </View>
            <View style={priceAlertStyles.priceContextRow}>
              <Text style={[priceAlertStyles.priceContextLabel, { color: colors.textMuted }]}>Current price</Text>
              <Text style={[priceAlertStyles.priceContextValue, { color: colors.textPrimary }]}>
                {currentPriceText}
              </Text>
            </View>
            <Text style={[priceAlertStyles.priceContextNote, { color: colors.textMuted }]}>
              {alertBasisExplanation()}
            </Text>
          </View>

          {/* Condition selector — semantic colours */}
          <Text style={[priceAlertStyles.inputLabel, { color: colors.textSecondary }]}>Condition</Text>
          <View style={priceAlertStyles.conditionRow}>
            {(['above', 'below'] as const).map((c) => {
              const isSelected = alertCondition === c;
              const semanticColor = c === 'above' ? colors.successText : colors.dangerText;
              return (
                <Pressable
                  key={c}
                  style={({ pressed }) => [
                    priceAlertStyles.conditionTab,
                    {
                      backgroundColor: isSelected ? semanticColor : colors.surfaceAlt,
                      borderColor: isSelected ? semanticColor : colors.border,
                    },
                    pressed && { opacity: 0.7 },
                  ]}
                  onPress={() => { haptics.tap(); onAlertConditionChange(c); }}
                  accessibilityRole="button"
                  accessibilityLabel={`Alert when price goes ${c}`}
                  accessibilityState={{ selected: isSelected }}
                >
                  <Ionicons
                    name={c === 'above' ? 'arrow-up' : 'arrow-down'}
                    size={18}
                    color={isSelected ? colors.textInverse : colors.textSecondary}
                  />
                  <Text style={[priceAlertStyles.conditionText, { color: isSelected ? colors.textInverse : colors.textSecondary }]}>
                    {c === 'above' ? 'Above' : 'Below'}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {/* Price input — labelled in the currency the alert is actually stored and
              evaluated in, with the reason a target was rejected shown where it was typed
              rather than after a submit that cannot use it. The label and the spoken label
              say the same thing: the drawn symbol on the value row above is the same
              currency, stated once. The example under the placeholder is the money module's
              own rendering of the same currency, so the hint the reader can copy is the one
              the field will accept. */}
          <Text style={[priceAlertStyles.inputLabel, { color: colors.textSecondary }]}>
            Target price ({denominationCode})
          </Text>
          {targetCurrencyNote != null && (
            <Text style={[priceAlertStyles.fieldHint, { color: colors.textSecondary }]}>
              {targetCurrencyNote}
            </Text>
          )}
          <View style={priceAlertStyles.inputBlock}>
            <TextInput
              style={[priceAlertStyles.input, { backgroundColor: colors.background, borderColor: targetErrorText != null ? colors.dangerBorder : colors.border, color: colors.textPrimary }]}
              value={alertTargetPrice}
              onChangeText={onAlertTargetPriceChange}
              placeholder={`e.g. ${targetExample}`}
              placeholderTextColor={colors.textMuted}
              keyboardType="decimal-pad"
              inputMode="decimal"
              autoComplete="off"
              accessibilityLabel={`Target price in ${denominationCode}`}
            />
            {targetErrorText != null && (
              <Text style={[priceAlertStyles.fieldHint, { color: colors.dangerText }]}>
                {targetErrorText}
              </Text>
            )}
            {targetAlreadyMet && (
              <Text style={[priceAlertStyles.fieldHint, { color: colors.textSecondary }]}>
                The current price already meets this target, so the alert will notify on its next evaluation run.
              </Text>
            )}
          </View>

          <View style={priceAlertStyles.actions}>
            <AppButton
              title="Cancel"
              onPress={onClose}
              variant="secondary"
              size="md"
              style={{ flex: 1, marginRight: Space.sm }}
            />
            <AppButton
              title={alertSubmitting ? 'Creating…' : 'Create alert'}
              onPress={() => { haptics.tap(); onSubmit(); }}
              variant="primary"
              size="md"
              disabled={alertSubmitting || !targetParse.ok}
              style={{ flex: 1 }}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const priceAlertStyles = StyleSheet.create({
  // ── Price alert sheet — calm, professional modal ──
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: RadiusRoleValue.elevatedPanel,
    borderTopRightRadius: RadiusRoleValue.elevatedPanel,
    padding: Space.lg,
    paddingBottom: Space.xl,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.md,
    marginBottom: Space.lg,
  },
  headerIcon: {
    width: Control.hit,
    height: Control.hit,
    borderRadius: RadiusRoleValue.pillAvatar,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerText: {
    flex: 1,
  },
  // U52: Price context panel — denomination, trigger basis, current price
  priceContext: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RadiusRoleValue.mediaThumbnail,
    padding: Space.sm,
    gap: Space.xs,
    marginBottom: Space.lg,
  },
  priceContextRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  priceContextLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.regular,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  // Basis rule — the precedence the evaluator actually applies, spelled out once.
  priceContextNote: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.regular,
    letterSpacing: TypographyV2.meta.letterSpacing,
    marginTop: Space.xs,
  },
  priceContextValue: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.medium,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  sheetTitle: {
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: FontFamily.semibold,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing,
    marginBottom: Space.xs - 2,
  },
  // Sheet subtitle — captionElevated for quiet, professional explanation.
  sheetSubtitle: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.regular,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  conditionRow: {
    flexDirection: 'row',
    gap: Space.sm,
    marginBottom: Space.md,
  },
  conditionTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xs,
    paddingVertical: Space.sm + 2,
    borderRadius: RadiusRoleValue.mediaThumbnail,
    borderWidth: Stroke.standard,
  },
  // Condition text uses body (14/20/400) for clear readability.
  conditionText: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: FontFamily.medium,
    letterSpacing: TypographyV2.body.letterSpacing,
  },
  // Input label — captionElevated for quiet hierarchy.
  inputLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.regular,
    letterSpacing: TypographyV2.meta.letterSpacing,
    marginBottom: Space.xs,
  },
  // Input block carries the spacing, so a rejection reason or a caution sits directly
  // under the field it describes instead of after the field's own margin.
  inputBlock: {
    marginBottom: Space.lg,
    gap: Space.xs,
  },
  // Price input — tabular-nums for stable numeric entry.
  input: {
    borderWidth: Stroke.standard,
    borderRadius: RadiusRoleValue.mediaThumbnail,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm + 2,
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: FontFamily.regular,
    letterSpacing: TypographyV2.body.letterSpacing,
    fontVariant: ['tabular-nums'] as ['tabular-nums'],
  },
  // Field feedback — same voice as the labels, one line, directly under the field.
  fieldHint: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.regular,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  actions: {
    flexDirection: 'row',
  },
});
