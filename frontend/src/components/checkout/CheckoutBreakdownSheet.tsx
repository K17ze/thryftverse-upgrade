import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, FontFamily } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { BottomSheet } from '../BottomSheet';
import { PriceRow } from './PriceRow';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { UK_VAT_STANDARD_RATE } from './vatDisclosure';

interface Props {
  visible: boolean;
  onDismiss: () => void;
  /** Optional item name shown under the sheet title so the buyer knows which
   *  purchase the breakdown belongs to. */
  itemTitle?: string;
  itemLabel: string;
  protectionLabel: string;
  /** Delivery price label; the " (Estimated)" suffix is applied by the
   *  caller via deliveryRowLabel. */
  deliveryRowLabel: string;
  deliveryLabel: string;
  /** Formatted VAT component already included in the prices. When absent,
   *  the row still discloses the applicable UK standard rate — a disclosure
   *  only; the total and every charge stay unchanged. */
  vatIncludedLabel?: string;
  /** Item verification add-on price label (e.g. "Free") — when set, the
   *  verification row renders after the protection-fee row. */
  verificationLabel?: string;
  /** Server-priced bundle saving, shown only when the persisted gross/net
   *  order amounts reconcile. */
  bundleSavingLabel?: string;
  bundleSavingPct?: number;
  /** Coupon money line (migrations 428/429) — the server-validated
   *  redemption's deduction, rendered as a negative line directly with the
   *  bundle saving so the printed lines sum to the printed total. */
  couponSavingLabel?: string;
  /** Formatted wallet credit — when set, the applied row renders as a
   *  negative deduction directly above the total. */
  walletAppliedLabel?: string;
  /** Retained for caller compatibility — the wallet-credit row is driven by
   *  `walletAppliedLabel`, and the total divider is unconditional now that the
   *  duplicate "To pay" row is gone. */
  useBalance: boolean;
  totalLabel: string;
  /** Server-authored return-policy summary resolved from the order's frozen
   *  quote snapshot or the selected shipping quote. Null/undefined hides the
   *  policy row — the sheet never prints a return window or refund promise it
   *  cannot evidence (a seller can refuse returns or set a non-14-day window). */
  returnsDisclosure?: string | null;
  /** Gates the "Includes buyer protection" note. The note asserts coverage,
   *  so the caller must pass true only when protection evidence exists on the
   *  order (CheckoutScreen passes `protectionTrust != null`). Defaults false —
   *  the sheet fails closed rather than printing an unevidenced claim. */
  showProtectionNote?: boolean;
}

export function CheckoutBreakdownSheet({
  visible,
  onDismiss,
  itemTitle,
  itemLabel,
  protectionLabel,
  deliveryRowLabel,
  deliveryLabel,
  vatIncludedLabel,
  verificationLabel,
  bundleSavingLabel,
  bundleSavingPct,
  couponSavingLabel,
  walletAppliedLabel,
  totalLabel,
  returnsDisclosure,
  showProtectionNote = false,
}: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('commerce');
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  // Disclosure only: the VAT component (when the caller has formatted it)
  // or the applicable standard rate. Never part of the total or a charge.
  const vatIncludedRowLabel = t('checkout.vatIncluded');
  const vatIncludedValue = vatIncludedLabel ?? `${Math.round(UK_VAT_STANDARD_RATE * 100)}%`;

  return (
    <BottomSheet
      visible={visible}
      onDismiss={onDismiss}
      snapPoint={0.6}
    >
      <View style={styles.content}>
        <View style={styles.header}>
          <Text style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{t('checkout.fullBreakdown')}</Text>
          {itemTitle ? (
            <Text style={styles.itemTitle} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
              {itemTitle}
            </Text>
          ) : null}
        </View>
        {/* eBay order-summary taxonomy: item → delivery → sales-tax
            disclosure → protection fee → add-ons → wallet deduction → total.
            The footer compact summary renders the same sequence, so the two
            cost surfaces never disagree about what a charge is called. */}
        <PriceRow label={t('checkout.item')} value={itemLabel} />
        <PriceRow
          label={deliveryRowLabel}
          value={deliveryLabel}
        />
        {/* VAT/sales tax is a first-class row directly after shipping. The
            amount is a disclosure of VAT already inside the price — never a
            charge and never part of the total arithmetic. */}
        <PriceRow label={vatIncludedRowLabel} value={vatIncludedValue} />
        <PriceRow label={t('checkout.breakdown.buyerProtectionFee')} value={protectionLabel} />
        {verificationLabel ? (
          <PriceRow label={t('checkout.verification.label')} value={verificationLabel} />
        ) : null}
        {bundleSavingLabel && typeof bundleSavingPct === 'number' && bundleSavingPct > 0 ? (
          <PriceRow
            label={t('bag.bundleSaving', { pct: bundleSavingPct })}
            value={`−${bundleSavingLabel}`}
          />
        ) : null}
        {couponSavingLabel ? (
          <PriceRow
            label={t('checkout.coupon.sheetLine')}
            value={`−${couponSavingLabel}`}
          />
        ) : null}
        {showProtectionNote ? (
          <View style={styles.protectionIncludedRow}>
            <AppIcon name="checkmark-circle" size="micro" color="successText" decorative />
            <Text style={styles.protectionIncludedText} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
              {t('checkout.breakdown.protectionNote')}
            </Text>
          </View>
        ) : null}
        {walletAppliedLabel ? (
          <PriceRow
            label={t('checkout.breakdown.walletBalanceApplied')}
            value={`-${walletAppliedLabel}`}
          />
        ) : null}
        <View style={styles.divider} />
        <View style={styles.totalRow}>
          <Text style={styles.totalLabel} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{t('checkout.total')}</Text>
          <Text style={styles.totalValue} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>
            {totalLabel}
          </Text>
        </View>
        {returnsDisclosure != null && returnsDisclosure.length > 0 ? (
          <>
            <View style={styles.divider} />
            <View style={styles.policyRow}>
              <AppIcon name="return-down-back-outline" size="sm" color="textMuted" decorative />
              <Text style={styles.policyText} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                {returnsDisclosure}
              </Text>
            </View>
          </>
        ) : null}
      </View>
    </BottomSheet>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  content: {
    paddingHorizontal: Space.md,
    paddingBottom: Space.lg,
  },
  header: {
    marginBottom: Space.md,
    gap: Space.xxs,
  },
  title: {
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: FontFamily.semibold,
    color: colors.textPrimary,
  },
  itemTitle: {
    fontSize: TypographyV2.body.size,
    fontFamily: FontFamily.regular,
    lineHeight: TypographyV2.body.lineHeight,
    color: colors.textSecondary,
  },
  protectionIncludedRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.xs + 1,
    paddingTop: Space.xsSm,
  },
  protectionIncludedText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.regular,
    lineHeight: TypographyV2.meta.lineHeight,
    color: colors.successText,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: Space.sm,
    backgroundColor: colors.border,
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    gap: Space.sm,
    paddingVertical: Space.xs,
  },
  totalLabel: {
    // Same weight the footer's total carries — the sheet total is the same
    // money datum at full size, not a third, quieter spelling of it.
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: FontFamily.semibold,
    fontVariant: ['tabular-nums'],
    color: colors.textPrimary,
  },
  totalValue: {
    flexShrink: 1,
    fontSize: TypographyV2.priceHero.size,
    lineHeight: TypographyV2.priceHero.lineHeight,
    fontFamily: FontFamily.bold,
    letterSpacing: TypographyV2.priceHero.letterSpacing,
    fontVariant: ['tabular-nums'],
    color: colors.textPrimary,
    textAlign: 'right',
  },
  policyRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.sm,
    paddingVertical: Space.xs,
  },
  policyText: {
    flex: 1,
    fontSize: TypographyV2.body.size,
    fontFamily: FontFamily.regular,
    lineHeight: TypographyV2.body.lineHeight,
    color: colors.textSecondary,
  },
});
