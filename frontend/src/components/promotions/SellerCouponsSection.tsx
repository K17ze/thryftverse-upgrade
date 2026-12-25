import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, TextInput, Pressable, ActivityIndicator } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Radius, Space, Control, LetterSpacing } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { IconSize } from '../../theme/iconTokens';
import { AppIcon } from '../common/AppIcon';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppButton } from '../ui/AppButton';
import { useToast } from '../../context/ToastContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import {
  createSellerCoupon,
  fetchSellerCoupons,
  removeSellerCoupon,
  setSellerCouponActive,
  type SellerCoupon,
} from '../../services/sellerHubApi';

// The server's own 5-50% band (createSchema discountPct min 5 / max 50) —
// the same options the web seller desk offers, so a seller is never more
// limited on the handset than on the web for no stated reason.
const DISCOUNT_OPTIONS = [5, 10, 15, 20, 25, 30, 40, 50] as const;

interface Props {
  /** The panel's open state — the section reads only while it can be used. */
  active: boolean;
}

/**
 * SellerCouponsSection — the seller's discount codes inside the mobile
 * Promotions surface (eBay seller-marketing grammar: CreateCouponActivity,
 * OBSERVED via REA). The server derives each row's honest state
 * (active/disabled/expired/exhausted) — the UI never re-derives expiry or
 * exhaustion from the handset clock. Created codes are the server's to
 * generate; a custom code goes through the same uniqueness gate.
 */
export function SellerCouponsSection({ active }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('promotions');
  const { show } = useToast();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [coupons, setCoupons] = useState<SellerCoupon[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [creating, setCreating] = useState(false);
  const [discountPct, setDiscountPct] = useState<number>(10);
  const [customCode, setCustomCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const next = await fetchSellerCoupons();
      setCoupons(next);
      setLoadFailed(false);
    } catch {
      setCoupons(null);
      setLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    void load();
  }, [active, load]);

  const create = async () => {
    if (submitting) return;
    setSubmitting(true);
    setFormError(null);
    try {
      const coupon = await createSellerCoupon({
        discountPct,
        ...(customCode.trim() ? { code: customCode.trim().toUpperCase() } : {}),
      });
      show(`${t('coupons.created', { code: coupon.code, pct: coupon.discountPct })}`, 'success');
      setCustomCode('');
      setCreating(false);
      await load();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : t('coupons.createFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  const toggle = async (coupon: SellerCoupon) => {
    setBusyId(coupon.id);
    try {
      await setSellerCouponActive(coupon.id, !coupon.active);
      await load();
    } catch {
      show(t('coupons.actionFailed'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (coupon: SellerCoupon) => {
    setBusyId(coupon.id);
    try {
      await removeSellerCoupon(coupon.id);
      show(t('coupons.removed', { code: coupon.code }), 'success');
      await load();
    } catch {
      show(t('coupons.actionFailed'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const stateLabel = (coupon: SellerCoupon): string => {
    switch (coupon.state) {
      case 'active': return t('coupons.stateActive');
      case 'disabled': return t('coupons.stateDisabled');
      case 'expired': return t('coupons.stateExpired');
      case 'exhausted': return t('coupons.stateExhausted');
    }
  };

  return (
    <View style={styles.section}>
      <View style={styles.headerRow}>
        <Text style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
          {t('coupons.title')}
        </Text>
        {!creating ? (
          <AnimatedPressable
            onPress={() => setCreating(true)}
            style={styles.newTarget}
            scaleValue={0.98}
            hapticFeedback="light"
            accessibilityRole="button"
            accessibilityLabel={t('coupons.newA11y')}
          >
            <AppIcon concept="add" size={IconSize.xs} color={colors.brand} decorative />
            <Text style={[styles.newText, { color: colors.brand }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
              {t('coupons.new')}
            </Text>
          </AnimatedPressable>
        ) : null}
      </View>

      {creating ? (
        <View style={styles.form}>
          <View style={styles.discountRow}>
            {DISCOUNT_OPTIONS.map((pct) => {
              const selected = discountPct === pct;
              return (
                <Pressable
                  key={pct}
                  onPress={() => setDiscountPct(pct)}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={`${pct}%`}
                  style={[
                    styles.discountPill,
                    selected && { backgroundColor: colors.brandSubtle, borderColor: colors.brand },
                  ]}
                >
                  <Text
                    style={[
                      styles.discountText,
                      { color: selected ? colors.textPrimary : colors.textMuted },
                    ]}
                    maxFontSizeMultiplier={MAX_FONT_SCALE.content}
                  >
                    {pct}%
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <View style={styles.inputRow}>
            <TextInput
              style={[styles.input, { color: colors.textPrimary, borderColor: colors.border }]}
              value={customCode}
              onChangeText={(text) => setCustomCode(text.toUpperCase())}
              placeholder={t('coupons.customCodePlaceholder')}
              placeholderTextColor={colors.textMuted}
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={24}
              accessibilityLabel={t('coupons.customCodePlaceholder')}
            />
            <AppButton
              title={submitting ? t('coupons.creating') : t('coupons.create')}
              variant="primary"
              size="md"
              disabled={submitting}
              loading={submitting}
              onPress={() => void create()}
              accessibilityLabel={t('coupons.create')}
            />
          </View>
          {formError ? (
            <Text style={[styles.formError, { color: colors.dangerText }]} accessibilityLiveRegion="polite" maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
              {formError}
            </Text>
          ) : null}
        </View>
      ) : null}

      {loadFailed ? (
        <Text style={[styles.muted, { color: colors.dangerText }]} accessibilityLiveRegion="polite" maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
          {t('coupons.loadFailed')}
        </Text>
      ) : coupons === null ? (
        <View style={styles.loadingRow}>
          <ActivityIndicator size="small" color={colors.textMuted} />
        </View>
      ) : coupons.length === 0 ? (
        <Text style={[styles.muted, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
          {t('coupons.empty')}
        </Text>
      ) : (
        coupons.map((coupon) => (
          <View key={coupon.id} style={styles.row}>
            <Text style={styles.code} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
              {coupon.code}
            </Text>
            <Text style={[styles.muted, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
              {t('coupons.rowMeta', {
                pct: coupon.discountPct,
                used: coupon.usesCount,
                max: coupon.maxUses ?? '∞',
              })}
            </Text>
            <Text
              style={[
                styles.state,
                { color: coupon.state === 'active' ? colors.successText : colors.textMuted },
              ]}
              maxFontSizeMultiplier={MAX_FONT_SCALE.content}
            >
              {stateLabel(coupon)}
            </Text>
            {coupon.state === 'active' || coupon.state === 'disabled' ? (
              <AnimatedPressable
                onPress={() => void toggle(coupon)}
                style={styles.rowAction}
                scaleValue={0.98}
                hapticFeedback="light"
                accessibilityRole="button"
                accessibilityLabel={coupon.active ? t('coupons.disableA11y', { code: coupon.code }) : t('coupons.enableA11y', { code: coupon.code })}
                disabled={busyId === coupon.id}
              >
                <Text style={[styles.rowActionText, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                  {coupon.active ? t('coupons.disable') : t('coupons.enable')}
                </Text>
              </AnimatedPressable>
            ) : null}
            <AnimatedPressable
              onPress={() => void remove(coupon)}
              style={styles.removeTarget}
              scaleValue={0.98}
              hapticFeedback="light"
              accessibilityRole="button"
              accessibilityLabel={t('coupons.removeA11y', { code: coupon.code })}
              disabled={busyId === coupon.id}
            >
              <AppIcon concept="close" size={IconSize.xs} color={colors.textMuted} decorative />
            </AnimatedPressable>
          </View>
        ))
      )}
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  section: {
    paddingHorizontal: Space.md,
    paddingTop: Space.smMd,
    paddingBottom: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderSubtle,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    ...TypographyV2.itemTitle,
    color: colors.textPrimary,
  },
  newTarget: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxs,
    minHeight: Control.row,
    paddingRight: Space.xs,
  },
  newText: {
    ...TypographyV2.label,
  },
  form: {
    marginTop: Space.sm,
  },
  discountRow: {
    flexDirection: 'row',
    gap: Space.xs,
  },
  discountPill: {
    minHeight: Control.chrome,
    paddingHorizontal: Space.smMd,
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  discountText: {
    ...TypographyV2.label,
    fontVariant: ['tabular-nums'],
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
    // Uppercase custom-code entry — the measured caps curve.
    letterSpacing: LetterSpacing.caps,
  },
  formError: {
    ...TypographyV2.meta,
    marginTop: Space.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    minHeight: Control.row,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderSubtle,
    marginTop: Space.xxs,
  },
  code: {
    // The label role's spread already carries the uppercase curve
    // (label.letterSpacing === LetterSpacing.caps) — no per-px override.
    ...TypographyV2.label,
    color: colors.textPrimary,
    maxWidth: 110,
  },
  muted: {
    ...TypographyV2.meta,
    flexShrink: 1,
  },
  state: {
    ...TypographyV2.meta,
  },
  rowAction: {
    minHeight: Control.hit,
    justifyContent: 'center',
    paddingLeft: Space.xs,
  },
  rowActionText: {
    ...TypographyV2.meta,
  },
  removeTarget: {
    minWidth: Control.hit,
    minHeight: Control.hit,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingRow: {
    paddingVertical: Space.sm,
    alignItems: 'flex-start',
  },
});