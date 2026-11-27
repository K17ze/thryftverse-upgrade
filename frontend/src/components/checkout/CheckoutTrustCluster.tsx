import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { Space, FontFamily } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { IconSize } from '../../theme/iconTokens';
import { CHECKOUT_SELECTION_ICON_SLOT } from './CheckoutSelectionRow';
import type { CheckoutProtectionTrust } from './checkoutViewModels';

interface Props {
  /** Resolved by `resolveCheckoutProtectionTrust` (checkoutViewModels.ts). Null means this
   *  order pays nothing for buyer protection, and the row is not printed. */
  protection?: CheckoutProtectionTrust | null;
  /** Returns-disclosure label resolved from the order's frozen quote snapshot or the
   *  selected shipping quote. Null/undefined hides the row — the cluster never prints a
   *  return window it cannot evidence (a seller can refuse returns or set a non-14-day
   *  window). */
  returnsLabel?: string | null;
  /** True only when the funding source selected on this checkout settles through card
   *  credentials (`isCheckoutCardBackedTender`). Defaults to false, so the payment row is
   *  absent unless a caller has proven it. */
  cardBackedTender?: boolean;
}

/**
 * The trust rows beneath the checkout selection block.
 *
 * Every row here is a claim about *this* order, so every row is gated on the fact that
 * evidences it and the cluster renders nothing when it has nothing to say. That is the rule
 * the returns row already followed, and the rule the rest of the app follows
 * (`ItemDetailTrustBlock.tsx:125`, `OrderReceiptScreen.tsx:311`,
 * `TransactionBreakdown.tsx:42`). Before this pass the cluster printed two of its three rows
 * from literals: "Buyer protection included" to buyers whose order carries
 * `buyer_protection_fee_gbp = 0`, and a card-encryption line beside a 1ZE-wallet tender that
 * presents no card at all — both in English, while translated copy for both already existed
 * at `commerce.checkout.buyerProtection` and `commerce.checkout.securePayment`.
 *
 * Placement is unchanged: the payment row sits inline under the payment method row, where
 * card-security anxiety peaks, rather than in a footer badge. The notes now share one flat
 * wrapping row so the evidence stays readable in the same viewport as the commit decision.
 */
function CheckoutTrustClusterBase({ protection, returnsLabel, cardBackedTender = false }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('commerce');

  const showProtection = protection != null;
  const showPayment = cardBackedTender === true;
  const showReturns = returnsLabel != null && returnsLabel.length > 0;

  if (!showProtection && !showPayment && !showReturns) return null;

  return (
    <View style={styles.trustCluster} accessibilityRole="text">
      {showProtection ? (
        <View style={styles.trustRow}>
          <View style={styles.trustIconSlot}>
            <AppIcon name="protection" variant="filled" size={IconSize.sm} color="successText" decorative />
          </View>
          <Text style={[styles.trustText, { color: colors.successText }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            {t('checkout.buyerProtection')}
          </Text>
        </View>
      ) : null}
      {showPayment ? (
        <View style={styles.trustRow}>
          <View style={styles.trustIconSlot}>
            <AppIcon concept="lock" variant="filled" size={IconSize.sm} color="textMuted" decorative />
          </View>
          <Text style={[styles.trustText, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            {t('checkout.securePayment')}
          </Text>
        </View>
      ) : null}
      {showReturns ? (
        <View style={styles.trustRow}>
          <View style={styles.trustIconSlot}>
            <AppIcon name="return-down-back-outline" size={IconSize.sm} color="textMuted" decorative />
          </View>
          <Text style={[styles.trustText, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            {returnsLabel}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const CheckoutTrustCluster = React.memo(CheckoutTrustClusterBase);
CheckoutTrustCluster.displayName = 'CheckoutTrustCluster';
export { CheckoutTrustCluster };

const styles = StyleSheet.create({
  trustCluster: {
    // One flat wrapping row instead of a stacked card list: the three
    // evidence-backed notes fit in the same viewport and read as one strip.
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: Space.smPlus,
    paddingVertical: Space.sm,
    // No horizontal padding: the icon slot below is the same 22pt column the
    // selection rows above reserve, so the trust notes align to the row
    // family's left edge and text column instead of floating 4pt inboard.
    paddingHorizontal: 0,
  },
  trustRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    flexShrink: 1,
  },
  trustIconSlot: {
    width: CHECKOUT_SELECTION_ICON_SLOT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  trustText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.medium,
    lineHeight: TypographyV2.meta.lineHeight,
  },
});
