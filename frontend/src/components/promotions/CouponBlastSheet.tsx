import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, Pressable, ActivityIndicator } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Radius, Space, Control } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { IconSize } from '../../theme/iconTokens';
import { AppIcon } from '../common/AppIcon';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppButton } from '../ui/AppButton';
import { BottomSheet } from '../BottomSheet';
import { useToast } from '../../context/ToastContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import {
  blastCouponToListing,
  fetchSellerCoupons,
  type SellerCoupon,
} from '../../services/sellerHubApi';

interface Props {
  visible: boolean;
  listingId: string | null;
  listingTitle?: string | null;
  onClose: () => void;
}

/**
 * CouponBlastSheet — share one of the seller's own coupons with a listing's
 * likers (eBay SendCouponActivity grammar, OBSERVED via REA). The audience is
 * the same one the offer-to-likers fan-out reads; the response states the
 * real reach (delivered + skipped) — never a claim the fan-out didn't make.
 *
 * Only ACTIVE coupons are listed: an expired or exhausted code would send
 * likers straight into a fail-closed rejection. The blast is a message, not a
 * charge — the coupon's rules bind at redemption and order creation.
 */
export function CouponBlastSheet({ visible, listingId, listingTitle, onClose }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('listing');
  const { show } = useToast();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [coupons, setCoupons] = useState<SellerCoupon[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const load = useCallback(async () => {
    try {
      const next = await fetchSellerCoupons();
      setCoupons(next.filter((c) => c.state === 'active'));
      setLoadFailed(false);
    } catch {
      setCoupons(null);
      setLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    if (!visible || !listingId) return;
    setSelectedId(null);
    void load();
  }, [visible, listingId, load]);

  const send = async () => {
    if (!listingId || !selectedId || sending) return;
    setSending(true);
    try {
      const result = await blastCouponToListing(listingId, selectedId);
      show(
        t('couponBlast.sentToast', {
          code: result.code,
          count: result.delivered,
          skippedText:
            result.skipped > 0 ? ` — ${result.skipped} beyond this batch` : '',
        }),
        'success',
      );
      onClose();
    } catch (error) {
      show(
        error instanceof Error ? error.message : t('couponBlast.sendFailed'),
        'error',
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <BottomSheet visible={visible} onDismiss={onClose} snapPoint={0.6} scrollable={false}>
      <View style={styles.content}>
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <View style={styles.headerIconWrap}>
              <AppIcon name="pricetag-outline" size="md" color="brand" accessible={false} />
            </View>
            <View>
              <Text style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                {t('couponBlast.title')}
              </Text>
              {listingTitle ? (
                <Text style={styles.subtitle} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                  {listingTitle}
                </Text>
              ) : null}
            </View>
          </View>
          <AnimatedPressable
            onPress={onClose}
            style={styles.closeTarget}
            scaleValue={0.98}
            hapticFeedback="light"
            accessibilityRole="button"
            accessibilityLabel={t('couponBlast.closeA11y')}
          >
            <Text style={styles.closeText}>{t('couponBlast.close')}</Text>
          </AnimatedPressable>
        </View>

        {loadFailed ? (
          <View style={styles.stateBlock}>
            <Text style={styles.stateText} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
              {t('couponBlast.loadFailed')}
            </Text>
          </View>
        ) : coupons === null ? (
          <View style={styles.stateBlock}>
            <ActivityIndicator size="small" color={colors.textMuted} />
          </View>
        ) : coupons.length === 0 ? (
          <View style={styles.stateBlock}>
            <Text style={styles.stateText} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
              {t('couponBlast.empty')}
            </Text>
          </View>
        ) : (
          coupons.map((coupon) => {
            const selected = selectedId === coupon.id;
            return (
              <AnimatedPressable
                key={coupon.id}
                onPress={() => setSelectedId(coupon.id)}
                style={[styles.couponRow, selected && styles.couponRowSelected]}
                scaleValue={0.99}
                hapticFeedback="light"
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={t('couponBlast.selectA11y', {
                  code: coupon.code,
                  pct: coupon.discountPct,
                })}
              >
                <Text style={styles.couponCode} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                  {coupon.code}
                </Text>
                <View style={styles.couponMeta}>
                  <Text style={styles.couponPct} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                    {coupon.discountPct}% off
                  </Text>
                  <Text style={styles.couponUsage} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                    {t('couponBlast.usageMeta', {
                      used: coupon.usesCount,
                      max: coupon.maxUses ?? '∞',
                    })}
                  </Text>
                </View>
                {selected ? (
                  <AppIcon concept="check" size={IconSize.sm} color={colors.brand} decorative />
                ) : null}
              </AnimatedPressable>
            );
          })
        )}

        <AppButton
          title={sending ? t('couponBlast.sending') : t('couponBlast.send')}
          variant="primary"
          size="lg"
          disabled={!selectedId || sending || (coupons?.length ?? 0) === 0}
          loading={sending}
          onPress={() => void send()}
          accessibilityLabel={t('couponBlast.send')}
          style={styles.sendBtn}
        />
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
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Space.smMd,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.smMd,
    flex: 1,
  },
  headerIconWrap: {
    width: 40,
    height: 40,
    borderRadius: Radius.full,
    backgroundColor: colors.brandSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    ...TypographyV2.itemTitle,
    color: colors.textPrimary,
  },
  subtitle: {
    ...TypographyV2.meta,
    color: colors.textMuted,
    marginTop: Space.xxs,
  },
  closeTarget: {
    minHeight: Control.row,
    justifyContent: 'center',
    paddingLeft: Space.sm,
  },
  closeText: {
    ...TypographyV2.label,
    color: colors.textSecondary,
  },
  stateBlock: {
    paddingVertical: Space.lg,
    alignItems: 'center',
  },
  stateText: {
    ...TypographyV2.body,
    color: colors.textMuted,
    textAlign: 'center',
  },
  couponRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.smMd,
    minHeight: Control.row + Space.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: Radius.md,
    paddingHorizontal: Space.smMd,
    paddingVertical: Space.sm,
    marginBottom: Space.xs,
  },
  couponRowSelected: {
    borderColor: colors.brand,
    backgroundColor: colors.brandSubtle,
  },
  couponCode: {
    // The label role's spread carries the published tracking — no override.
    ...TypographyV2.label,
    color: colors.textPrimary,
    maxWidth: 120,
  },
  couponMeta: {
    flex: 1,
  },
  couponPct: {
    ...TypographyV2.body,
    color: colors.textPrimary,
    fontWeight: '600',
  },
  couponUsage: {
    ...TypographyV2.meta,
    color: colors.textMuted,
    marginTop: Space.xxs,
  },
  sendBtn: {
    marginTop: Space.smMd,
  },
});