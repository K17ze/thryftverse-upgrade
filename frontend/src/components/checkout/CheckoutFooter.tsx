import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Control, Space, FontFamily, Stroke, Elevation } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { RadiusRoleValue } from '../../theme/surfaceRadiusRules';
import { IconSize } from '../../theme/iconTokens';
import { PulsingDot } from './PulsingDot';
import { haptics } from '../../utils/haptics';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { UK_VAT_STANDARD_RATE } from './vatDisclosure';
import type { CheckoutCommitState } from './checkoutViewModels';

interface Props {
  /** Formatted line-item labels for the compact summary rows. */
  itemLabel: string;
  deliveryLabel: string;
  protectionLabel: string;
  /** Formatted VAT component already included in the prices. When absent,
   *  the row still discloses the applicable UK standard rate — a disclosure
   *  only; the total and every charge stay unchanged. */
  vatIncludedLabel?: string;
  /** Item verification add-on label (e.g. "Free") — when set, a row
   *  renders between Buyer protection and Wallet applied. */
  verificationLabel?: string;
  /** Formatted wallet credit — when set, the "Wallet applied" row renders. */
  walletAppliedLabel?: string;
  totalLabel: string;
  onPressSummary: () => void;
  payLabel: string;
  /** !checkoutEligible || isInteractionLocked — drives disabled state and
   *  styling for every CTA in the column. */
  payDisabled: boolean;
  isSubmitting: boolean;
  /** The single commit action's state. Drives SHAPE (fill/border/icon and
   *  pressability); the label arrives separately as `payLabel`. */
  commitState?: CheckoutCommitState;
  /** Evidence-gated trust facts for the flat strip immediately ABOVE the
   *  commit action. Each flag is backed by a resolved order/quote fact. */
  protectionConfirmed?: boolean;
  returnsLabel?: string | null;
  cardBackedTender?: boolean;
  /** iOS keyboard inset — lifts the sticky dock so the CTA is never covered. */
  keyboardInset?: number;
  /** Whether a digital wallet (Apple Pay / Google Pay) is available as a
   *  one-tap primary CTA. When true the card button renders secondary. */
  walletAvailable: boolean;
  /** Platform-gated wallet CTAs (capability-allowed and not submitting). */
  showApplePay: boolean;
  showGooglePay: boolean;
  onPay: () => void;
  /** Tender-specific action for the branded wallet buttons. Required for
   *  honest tender mapping (FRESH-04): a "Pay with Apple/Google Pay" CTA
   *  must open the native wallet sheet, never silently run the card path.
   *  Required whenever a branded button can render — no silent fallback
   *  to the card handler. */
  onWalletPay: () => void;
  /** Disabled state for the wallet CTA — the wallet tender carries no
   *  saved-card requirement, so it is gated on its own eligibility, not
   *  `payDisabled`. Defaults to `payDisabled`. */
  walletPayDisabled?: boolean;
  reducedMotion: boolean;
  /** Reports the rendered footer height so the parent scroll surface can
   *  pad its content to match. At 200% dynamic type the footer grows —
   *  a fixed bottom inset would clip the last content rows (S21-01). */
  onHeightChange?: (height: number) => void;
}

// Sticky order summary + flat trust strip + Pay dock.
// Composition: ONE dominant figure (the authoritative total), one commit
// action, and a single evidence-gated trust row above it. Line items are
// quiet, right-constrained and tabular. Trust marks use the 16pt status floor.
// No card-on-card stack, no restated headings, no fabricated assurance.
function CheckoutFooterBase({
  itemLabel,
  deliveryLabel,
  protectionLabel,
  vatIncludedLabel,
  verificationLabel,
  walletAppliedLabel,
  totalLabel,
  onPressSummary,
  payLabel,
  payDisabled,
  isSubmitting,
  commitState = 'ready',
  protectionConfirmed = false,
  returnsLabel,
  cardBackedTender = false,
  keyboardInset = 0,
  walletAvailable,
  showApplePay,
  showGooglePay,
  onPay,
  onWalletPay,
  walletPayDisabled,
  reducedMotion,
  onHeightChange,
}: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('commerce');
  const walletPress = onWalletPay;
  // Terminal and in-flight states are not pressable: an unknown outcome must
  // never read as a retryable payment. This only removes an affordance — the
  // handlers and the idempotency/unknown-outcome flow remain untouched.
  const actionLocked = commitState === 'committed'
    || commitState === 'unknown'
    || commitState === 'pending';
  const cardDisabled = payDisabled || actionLocked;
  const walletDisabled = (walletPayDisabled ?? payDisabled) || actionLocked;
  const insets = useSafeAreaInsets();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  // Disclosure only: the VAT component (when the caller has formatted it)
  // or the applicable standard rate. Never part of the total or a charge.
  const vatIncludedRowLabel = t('checkout.vatIncluded');
  const vatIncludedValue = vatIncludedLabel ?? `${Math.round(UK_VAT_STANDARD_RATE * 100)}%`;
  const showTrust = protectionConfirmed || cardBackedTender
    || (returnsLabel != null && returnsLabel.length > 0);
  const commitIcon = (() => {
    if (isSubmitting || commitState === 'pending') {
      return <PulsingDot color={colors.textInverse} reducedMotion={reducedMotion} />;
    }
    if (commitState === 'committed') {
      return <AppIcon name="checkmark-circle" size={IconSize.sm} color="successText" decorative />;
    }
    if (commitState === 'failed') {
      return <AppIcon name="alert-circle" size={IconSize.sm} color="textInverse" decorative />;
    }
    if (commitState === 'unknown') {
      return <AppIcon name="clock" size={IconSize.sm} color="textPrimary" decorative />;
    }
    return <AppIcon concept="lock" variant="filled" size="sm" color="textInverse" decorative />;
  })();

  return (
    <View
      style={[
        styles.footer,
        { paddingBottom: Math.max(insets.bottom, Space.md) + keyboardInset },
      ]}
      onLayout={(e) => onHeightChange?.(e.nativeEvent.layout.height)}
    >
      {/* Evidence-gated trust, one flat row directly above the commit action.
          Only facts already resolved from the order/quote are shown; no badge
          is fabricated and no legal block crowds the CTA. */}
      {showTrust ? (
        <View style={styles.trustStrip} accessibilityRole="text">
          {protectionConfirmed ? (
            <View style={styles.trustItem}>
              <AppIcon name="protection" variant="filled" size={IconSize.sm} color="successText" decorative />
              <Text style={styles.trustTextProtection} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                {t('checkout.footer.buyerProtectionShort')}
              </Text>
            </View>
          ) : null}
          {cardBackedTender ? (
            <View style={styles.trustItem}>
              <AppIcon concept="lock" variant="filled" size={IconSize.sm} color="textMuted" decorative />
              <Text style={styles.trustTextMuted} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                {t('checkout.securePayment')}
              </Text>
            </View>
          ) : null}
          {returnsLabel != null && returnsLabel.length > 0 ? (
            <View style={styles.trustItem}>
              <AppIcon name="return-down-back-outline" size={IconSize.sm} color="textMuted" decorative />
              <Text style={styles.trustTextMuted} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                {returnsLabel}
              </Text>
            </View>
          ) : null}
        </View>
      ) : null}

      {/* Compact cost breakdown — inline above the CTA (2026 checkout UX) */}
      <Pressable
        style={({ pressed }) => [styles.compactSummary, pressed && styles.compactSummaryPressed]}
        onPress={() => { haptics.tap(); onPressSummary(); }}
        accessibilityRole="button"
        accessibilityLabel={verificationLabel
          ? t('checkout.footer.summaryA11yWithVerification', {
              item: itemLabel,
              delivery: deliveryLabel,
              vatLabel: vatIncludedRowLabel,
              vatValue: vatIncludedValue,
              protection: protectionLabel,
              verification: verificationLabel,
              total: totalLabel,
            })
          : t('checkout.footer.summaryA11y', {
              item: itemLabel,
              delivery: deliveryLabel,
              vatLabel: vatIncludedRowLabel,
              vatValue: vatIncludedValue,
              protection: protectionLabel,
              total: totalLabel,
            })}
        accessibilityHint={t('checkout.footer.summaryHint')}
      >
        <View style={styles.compactSummaryRow}>
          <Text style={styles.compactSummaryLabel} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{t('checkout.item')}</Text>
          <Text style={styles.moneyValue} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{itemLabel}</Text>
        </View>
        <View style={styles.compactSummaryRow}>
          <Text style={styles.compactSummaryLabel} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{t('checkout.delivery')}</Text>
          <Text style={styles.moneyValue} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{deliveryLabel}</Text>
        </View>
        {/* eBay order-summary taxonomy: VAT/sales tax is a first-class row
            directly after shipping and before discounts/total. The amount is
            a disclosure of VAT already inside the prices — never a charge. */}
        <View style={styles.compactSummaryRow}>
          <Text style={styles.compactSummaryLabel} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{vatIncludedRowLabel}</Text>
          <Text style={styles.moneyValue} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{vatIncludedValue}</Text>
        </View>
        <View style={styles.compactSummaryRow}>
          <Text style={styles.compactSummaryLabel} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{t('checkout.breakdown.buyerProtectionFee')}</Text>
          <Text style={styles.moneyValue} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{protectionLabel}</Text>
        </View>
        {verificationLabel ? (
          <View style={styles.compactSummaryRow}>
            <Text style={styles.compactSummaryLabel} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{t('checkout.footer.verification')}</Text>
            <Text style={styles.moneyValue} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{verificationLabel}</Text>
          </View>
        ) : null}
        {walletAppliedLabel ? (
          <View style={styles.compactSummaryRow}>
            <Text style={styles.compactSummaryLabel} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{t('checkout.walletApplied')}</Text>
            <Text style={styles.moneyValue} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>-{walletAppliedLabel}</Text>
          </View>
        ) : null}
        <View style={styles.compactSummaryDivider} />
        <View style={styles.compactSummaryTotalRow}>
          <View style={styles.compactSummaryTotalLeft}>
            <Text style={styles.compactSummaryTotalLabel} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{t('checkout.total')}</Text>
            <Text
              style={styles.authoritativeTotal}
              accessibilityLiveRegion="polite"
              accessibilityLabel={t('checkout.footer.totalA11y', { total: totalLabel })}
              maxFontSizeMultiplier={MAX_FONT_SCALE.financial}
            >
              {totalLabel}
            </Text>
          </View>
          <View style={styles.breakdownChevron}>
            <Text style={styles.breakdownChevronText} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{t('checkout.viewFullBreakdown')}</Text>
            <AppIcon concept="chevron-up" size="sm" color="textMuted" decorative />
          </View>
        </View>
      </Pressable>

      <View style={styles.footerPayRow}>
        {/* Apple Pay as primary CTA on iOS when enabled */}
        {showApplePay && (
          <AnimatedPressable
            onPress={walletPress}
            hapticFeedback="medium"
            scaleValue={0.98}
            style={[
              styles.walletBtn,
              walletDisabled && styles.payBtnDisabled,
            ]}
            disabled={walletDisabled}
            accessibilityRole="button"
            accessibilityLabel={t('checkout.footer.payApplePayA11y', { amount: totalLabel })}
            accessibilityHint={t('checkout.footer.payApplePayHint')}
            accessibilityState={{ disabled: walletDisabled }}
          >
            <AppIcon name="logo-apple" size="standard" color="textInverse" decorative />
            <Text style={styles.walletBtnText} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{t('checkout.payWithApplePay')}</Text>
          </AnimatedPressable>
        )}

        {/* Google Pay as primary CTA on Android when enabled */}
        {showGooglePay && (
          <AnimatedPressable
            onPress={walletPress}
            hapticFeedback="medium"
            scaleValue={0.98}
            style={[
              styles.walletBtn,
              walletDisabled && styles.payBtnDisabled,
            ]}
            disabled={walletDisabled}
            accessibilityRole="button"
            accessibilityLabel={t('checkout.footer.payGooglePayA11y', { amount: totalLabel })}
            accessibilityHint={t('checkout.footer.payGooglePayHint')}
            accessibilityState={{ disabled: walletDisabled }}
          >
            <AppIcon name="logo-google" size="standard" color="textInverse" decorative />
            <Text style={styles.walletBtnText} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{t('checkout.payWithGooglePay')}</Text>
          </AnimatedPressable>
        )}

        <AnimatedPressable
          style={[
            styles.payBtn,
            walletAvailable && styles.payBtnSecondary,
            payDisabled && styles.payBtnDisabled,
            commitState === 'committed' && styles.payBtnCommitted,
            commitState === 'unknown' && styles.payBtnUnknown,
            commitState === 'disabled' && styles.payBtnDisabledShape,
          ]}
          onPress={onPay}
          hapticFeedback="medium"
          scaleValue={0.98}
          disabled={cardDisabled}
          accessibilityRole="button"
          accessibilityLabel={
            walletAvailable
              ? t('checkout.footer.payCardA11y', { amount: totalLabel })
              : t('checkout.footer.payA11y', { amount: totalLabel })
          }
          accessibilityHint={t('checkout.footer.completePurchaseHint')}
          accessibilityState={{
            disabled: cardDisabled,
            busy: isSubmitting,
          }}
          hitSlop={Control.glyphHitSlop}>
          {commitIcon}
          <Text
            style={[
              styles.payBtnText,
              (walletAvailable || commitState === 'committed' || commitState === 'unknown' || commitState === 'disabled')
                && styles.payBtnTextOnLight,
            ]}
            maxFontSizeMultiplier={MAX_FONT_SCALE.financial}
          >
            {payLabel}
          </Text>
        </AnimatedPressable>
      </View>
    </View>
  );
}

const CheckoutFooter = React.memo(CheckoutFooterBase);
CheckoutFooter.displayName = 'CheckoutFooter';
export { CheckoutFooter };

/**
 * The checkout primary action reserves 56pt — four above the dock's published
 * `DockConstants.primaryButtonHeight` (52): the checkout CTA is the widest
 * button in the app and its label wraps at dynamic type (see the note at its
 * style below), so it keeps a minHeight floor. Same floor as the selection
 * rows. Exported so CheckoutSkeleton reserves the box the footer actually
 * draws (VNT-039 pairing, wave-34 item 11).
 */
export const CHECKOUT_ACTION_MIN_HEIGHT = 56;

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  footer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Space.md,
    paddingTop: Space.smPlus,
    borderTopColor: colors.border,
    backgroundColor: colors.background,
    ...Elevation.floating,
  },
  // One flat trust row — no nested cards. Wraps at large text rather than
  // clipping; each item stays a single short line (Design.md:956,1012).
  trustStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: Space.smPlus,
    paddingBottom: Space.xs,
  },
  trustItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxs,
    flexShrink: 1,
  },
  trustTextProtection: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.medium,
    lineHeight: TypographyV2.meta.lineHeight,
    color: colors.successText,
  },
  trustTextMuted: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.medium,
    lineHeight: TypographyV2.meta.lineHeight,
    color: colors.textMuted,
  },
  compactSummary: {
    paddingVertical: Space.sm,
  },
  compactSummaryPressed: {
    opacity: 0.72,
  },
  compactSummaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.xs,
  },
  compactSummaryLabel: {
    flexShrink: 1,
    // Money rows read at body size, not meta — the compact summary is the
    // buyer's last cost check before the total, so the figures stay legible.
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: FontFamily.regular,
    fontVariant: ['tabular-nums'],
    color: colors.textSecondary,
  },
  // Right-constrained money column: tabular figures, hard-right alignment and
  // no shrink so a reprice never reflows the label column.
  moneyValue: {
    flexShrink: 0,
    textAlign: 'right',
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: FontFamily.medium,
    fontVariant: ['tabular-nums'],
    color: colors.textPrimary,
  },
  compactSummaryDivider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: Space.xs + 1,
    backgroundColor: colors.border,
  },
  compactSummaryTotalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: Space.sm,
    paddingVertical: Space.xs,
  },
  compactSummaryTotalLeft: {
    flexDirection: 'row',
    alignItems: 'baseline',
    flexShrink: 1,
    flexWrap: 'wrap',
    gap: Space.sm,
  },
  compactSummaryTotalLabel: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: FontFamily.semibold,
    fontVariant: ['tabular-nums'],
    color: colors.textPrimary,
  },
  // The ONE dominant figure on the surface. Nothing else above the fold uses
  // the priceHero role any more (the item price was demoted to priceList).
  authoritativeTotal: {
    flexShrink: 0,
    textAlign: 'right',
    fontSize: TypographyV2.priceHero.size,
    lineHeight: TypographyV2.priceHero.lineHeight,
    fontFamily: FontFamily.bold,
    letterSpacing: TypographyV2.priceHero.letterSpacing,
    fontVariant: ['tabular-nums'],
    color: colors.textPrimary,
  },
  breakdownChevron: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    gap: Space.xs,
  },
  breakdownChevronText: {
    flexShrink: 1,
    fontSize: TypographyV2.body.size,
    fontFamily: FontFamily.regular,
    color: colors.textMuted,
  },
  footerPayRow: {
    flexDirection: 'column',
    alignItems: 'stretch',
    gap: Space.sm,
    paddingTop: Space.xs,
  },
  payBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.sm,
    paddingVertical: Space.md + 2,
    paddingHorizontal: Space.lg,
    borderRadius: RadiusRoleValue.pillAvatar,
    minHeight: CHECKOUT_ACTION_MIN_HEIGHT,
    backgroundColor: colors.brand,
  },
  payBtnSecondary: {
    backgroundColor: colors.surfaceAlt,
    borderWidth: Stroke.standard,
    borderColor: colors.border,
  },
  walletBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xsSm,
    // minHeight, not height — at 200% dynamic type the label wraps and the
    // button grows rather than clipping its own text (S21-01).
    minHeight: CHECKOUT_ACTION_MIN_HEIGHT,
    paddingVertical: Space.md + 2,
    paddingHorizontal: Space.lg,
    borderRadius: RadiusRoleValue.pillAvatar,
    backgroundColor: colors.textPrimary,
  },
  walletBtnText: {
    flexShrink: 1,
    textAlign: 'center',
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: FontFamily.semibold,
    color: colors.textInverse,
  },
  payBtnDisabled: {
    opacity: 0.5,
  },
  // Committed / unknown / disabled are NOT opacity variants: fill, border and
  // foreground all change so the states are distinct in the thumbnail test.
  payBtnCommitted: {
    backgroundColor: colors.surfaceAlt,
    borderWidth: Stroke.standard,
    borderColor: colors.successText,
    opacity: 1,
  },
  payBtnUnknown: {
    backgroundColor: colors.surfaceAlt,
    borderWidth: Stroke.standard,
    borderColor: colors.border,
    opacity: 1,
  },
  payBtnDisabledShape: {
    backgroundColor: colors.surfaceAlt,
    borderWidth: Stroke.standard,
    borderColor: colors.border,
    opacity: 1,
  },
  payBtnPressed: {
    opacity: 0.85,
    transform: [{ scale: 0.97 }],
  },
  payBtnText: {
    flexShrink: 1,
    textAlign: 'center',
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: FontFamily.semibold,
    fontVariant: ['tabular-nums'],
    color: colors.textInverse,
  },
  payBtnTextOnLight: {
    color: colors.textPrimary,
  },
});
