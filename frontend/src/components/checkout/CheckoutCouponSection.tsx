import React, { useState } from 'react';
import { View, Text, StyleSheet, TextInput } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, Control, LetterSpacing } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { IconSize } from '../../theme/iconTokens';
import { AppIcon } from '../common/AppIcon';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppButton } from '../ui/AppButton';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export interface AppliedCoupon {
  code: string;
  discountPct: number;
  discountGbp: number;
}

interface Props {
  /** The server-validated redemption — the deduction shown is redeem's own
   *  answer; the charged total is the order's ("confirmed at payment"). */
  appliedCoupon: AppliedCoupon | null;
  busy: boolean;
  onApply: (code: string) => Promise<{ ok: boolean; error?: string }>;
  onRemove: () => void;
}

/**
 * CheckoutCouponSection — the seller-coupon entry on checkout (eBay coupon
 * grammar, OBSERVED via REA: CreateCouponActivity seller-side,
 * IncentiveCouponsActivity buyer-side). The code validates through the
 * server's redeem endpoint — its message IS the error copy — and the applied
 * code rides the created order, where the server re-validates and counts the
 * use inside the create transaction.
 */
function CheckoutCouponSectionBase({ appliedCoupon, busy, onApply, onRemove }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('commerce');
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    const clean = code.trim();
    if (!clean || busy) return;
    setError(null);
    const result = await onApply(clean);
    if (result.ok) {
      setCode('');
      setOpen(false);
    } else {
      setError(result.error ?? t('checkout.coupon.invalid'));
    }
  };

  if (appliedCoupon) {
    return (
      <View style={styles.appliedRow}>
        <AppIcon name="pricetag" size={IconSize.sm} color={colors.textSecondary} decorative />
        <Text
          style={[styles.appliedText, { color: colors.textPrimary }]}
          numberOfLines={1}
          maxFontSizeMultiplier={MAX_FONT_SCALE.content}
        >
          {appliedCoupon.code} · −{appliedCoupon.discountPct}% · {t('checkout.coupon.confirmedAtPayment')}
        </Text>
        <AnimatedPressable
          onPress={onRemove}
          style={styles.removeTarget}
          scaleValue={0.98}
          hapticFeedback="light"
          accessibilityRole="button"
          accessibilityLabel={t('checkout.coupon.removeA11y', { code: appliedCoupon.code })}
        >
          <AppIcon concept="close" size={IconSize.xs} color={colors.textMuted} decorative />
        </AnimatedPressable>
      </View>
    );
  }

  if (!open) {
    return (
      <AnimatedPressable
        onPress={() => setOpen(true)}
        style={styles.openTarget}
        scaleValue={0.99}
        hapticFeedback="light"
        accessibilityRole="button"
        accessibilityLabel={t('checkout.coupon.openA11y')}
      >
        <AppIcon name="pricetag" size={IconSize.sm} color={colors.textSecondary} decorative />
        <Text style={[styles.openText, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
          {t('checkout.coupon.open')}
        </Text>
      </AnimatedPressable>
    );
  }

  return (
    <View>
      <View style={styles.inputRow}>
        <TextInput
          style={[styles.input, { color: colors.textPrimary, borderColor: colors.border }]}
          value={code}
          onChangeText={(text) => {
            setCode(text.toUpperCase());
            if (error) setError(null);
          }}
          onSubmitEditing={() => void submit()}
          placeholder={t('checkout.coupon.placeholder')}
          placeholderTextColor={colors.textMuted}
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={24}
          accessibilityLabel={t('checkout.coupon.placeholder')}
        />
        <AppButton
          title={busy ? t('checkout.coupon.checking') : t('checkout.coupon.apply')}
          variant="primary"
          size="md"
          disabled={code.trim().length === 0}
          loading={busy}
          onPress={() => void submit()}
          accessibilityLabel={t('checkout.coupon.apply')}
        />
        <AnimatedPressable
          onPress={() => {
            setOpen(false);
            setError(null);
          }}
          style={styles.cancelTarget}
          scaleValue={0.98}
          hapticFeedback="light"
          accessibilityRole="button"
          accessibilityLabel={t('checkout.coupon.cancelA11y')}
        >
          <Text style={[styles.cancelText, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            {t('checkout.coupon.cancel')}
          </Text>
        </AnimatedPressable>
      </View>
      {error ? (
        <Text
          style={[styles.errorText, { color: colors.dangerText }]}
          accessibilityLiveRegion="polite"
          maxFontSizeMultiplier={MAX_FONT_SCALE.content}
        >
          {error}
        </Text>
      ) : null}
    </View>
  );
}

export const CheckoutCouponSection = React.memo(CheckoutCouponSectionBase);
CheckoutCouponSection.displayName = 'CheckoutCouponSection';

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  openTarget: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    minHeight: Control.row,
    marginTop: Space.sm,
  },
  openText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
  },
  appliedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    minHeight: Control.row,
    marginTop: Space.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: Radius.md,
    paddingHorizontal: Space.smMd,
  },
  appliedText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontVariant: ['tabular-nums'],
  },
  removeTarget: {
    minWidth: Control.hit,
    minHeight: Control.hit,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: -Space.sm,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    marginTop: Space.sm,
  },
  input: {
    flex: 1,
    minHeight: Control.row,
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Space.smMd,
    // Uppercase coupon-code entry — the measured caps curve is the only
    // tracking uppercase gets.
    letterSpacing: LetterSpacing.caps,
  },
  cancelTarget: {
    minHeight: Control.row,
    justifyContent: 'center',
    paddingHorizontal: Space.xs,
  },
  cancelText: {
    fontSize: TypographyV2.meta.size,
  },
  errorText: {
    fontSize: TypographyV2.meta.size,
    marginTop: Space.xs,
  },
});