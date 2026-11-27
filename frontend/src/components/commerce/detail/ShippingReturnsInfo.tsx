import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AppIcon } from '../../common/AppIcon';
import { AnimatedPressable } from '../../AnimatedPressable';
import { useAppTheme } from '../../../theme/ThemeContext';
import { Control, PressScale, Space } from '../../../theme/designTokens';
import { MAX_FONT_SCALE, TypographyV2 } from '../../../theme/typography.v2';
import { IconSize } from '../../../theme/iconTokens';
import { useHaptic } from '../../../hooks/useHaptic';
import { useFormattedPrice } from '../../../hooks/useFormattedPrice';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { DEFAULT_CURRENCY_CODE } from '../../../constants/currencies';
import type { ListingCommerceContext } from '../../../platform/product';
import {
  describeListedTransit,
  describeListingPostage,
  describeListingReturns,
  resolveListingPurchaseTerms,
} from '../../../platform/product/listingPurchaseTerms';
import { CommerceDetailMetricRow } from './CommerceDetailMetricRow';

export interface ShippingReturnsInfoProps {
  commerce: ListingCommerceContext;
  /** A dedicated terms sheet already provides its own entry control. */
  presentation?: 'disclosure' | 'sheet';
  carbonNeutral?: boolean;
  restockingFeeGbp?: number | null;
}

export function ShippingReturnsInfo({
  commerce,
  presentation = 'disclosure',
  carbonNeutral = false,
  restockingFeeGbp = null,
}: ShippingReturnsInfoProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('listing');
  const { formatFromFiat } = useFormattedPrice();
  const haptic = useHaptic();
  const [expanded, setExpanded] = useState(false);
  const terms = resolveListingPurchaseTerms(commerce);
  const fiat = (gbp: number) => formatFromFiat(gbp, DEFAULT_CURRENCY_CODE, { displayMode: 'fiat' });
  const postage = describeListingPostage(terms, fiat, t);
  const returns = describeListingReturns(terms, t);
  const { returnPolicy } = terms;
  const dispatch = terms.dispatchDays == null
    ? null
    : terms.dispatchDays === 0
      ? t('detail.buying.dispatchSameDay')
      : t(`detail.buying.dispatchDays_${terms.dispatchDays === 1 ? 'one' : 'other'}`, { days: terms.dispatchDays });

  // The legacy method name, when this listing publishes no structured service.
  // Which name a listing may carry is the terms owner's decision
  // (resolveListingPurchaseTerms); this surface renders the answer instead of
  // guessing which of two competing names to hide.
  const listedMethod = terms.legacyService;
  const hasListedTerms = terms.listedServices.length > 0 || terms.listsFreeShipping || terms.listsPickup ||
    dispatch != null || listedMethod != null || terms.legacyListedPrice != null;
  const sectionLabelStyle = [styles.groupLabel, { color: colors.textPrimary }];
  const body = (
    <View style={styles.body}>
      <Text style={sectionLabelStyle} accessibilityRole="header">{t('detail.sheets.shipping')}</Text>
      <CommerceDetailMetricRow label={t('detail.buying.checkoutPostage')} value={postage.checkout} muted={!terms.sellerCoversPostage} />
      {hasListedTerms ? (
        <View style={[styles.secondaryGroup, { borderTopColor: colors.borderSubtle }]}>
          <Text style={[styles.listedLabel, { color: colors.textSecondary }]} accessibilityRole="header">
            {t('detail.buying.listedServices')}
          </Text>
          {terms.listsFreeShipping ? (
            <Text style={[styles.policyText, { color: colors.textSecondary }]}>
              {t('detail.buying.sellerListsFree')}
            </Text>
          ) : null}
          {terms.legacyListedPrice != null ? (
            <Text style={[styles.policyText, { color: colors.textSecondary }]}>
              {t('detail.buying.listedShipping', { price: fiat(terms.legacyListedPrice) })}
            </Text>
          ) : null}
          {listedMethod ? <CommerceDetailMetricRow label={t('detail.sheets.deliveryMethod')} value={listedMethod} /> : null}
          {terms.listedServices.map((option, i) => {
            const estimate = describeListedTransit(option.estimate, t);
            return (
              <CommerceDetailMetricRow
                key={`${option.key}:${i}`}
                label={option.label}
                value={option.listedPrice == null ? estimate ?? undefined : fiat(option.listedPrice)}
                subLabel={option.listedPrice != null ? estimate ?? undefined : undefined}
              />
            );
          })}
          {dispatch ? <CommerceDetailMetricRow label={t('detail.buying.sellerDispatch')} value={dispatch} /> : null}
          {terms.listsPickup ? (
            <Text style={[styles.policyText, { color: colors.textSecondary }]}>{t('detail.buying.sellerListsPickup')}</Text>
          ) : null}
        </View>
      ) : null}
      {carbonNeutral ? (
        <View style={styles.factRow}>
          <AppIcon name="leaf" size={IconSize.sm} color="successText" decorative />
          <Text style={[styles.factText, { color: colors.successText }]}>{t('detail.buying.carbonNeutral')}</Text>
        </View>
      ) : null}

      <View style={[styles.secondaryGroup, { borderTopColor: colors.borderSubtle }]}>
        <Text style={sectionLabelStyle} accessibilityRole="header">{t('detail.sheets.returns')}</Text>
        <CommerceDetailMetricRow
          label={t('detail.buying.sellerReturnPolicy')}
          value={returns}
          muted={returnPolicy?.accepted == null && !terms.returnSummary}
        />
        {returnPolicy?.accepted === true && returnPolicy.refundType ? (
          <CommerceDetailMetricRow label={t('detail.buying.refund')} value={returnPolicy.refundType === 'money_back_or_replacement'
            ? t('detail.buying.refundMoneyBackOrReplacement') : t('detail.buying.refundMoneyBack')} />
        ) : null}
        {returnPolicy?.accepted === true && returnPolicy.returnShippingPayer ? (
          <CommerceDetailMetricRow label={t('detail.buying.returnPostage')} value={returnPolicy.returnShippingPayer === 'seller' ? t('detail.buying.returnPostageSeller') : t('detail.buying.returnPostageBuyer')} />
        ) : null}
        {restockingFeeGbp != null && Number.isFinite(restockingFeeGbp) && restockingFeeGbp >= 0 ? (
          <CommerceDetailMetricRow label={t('detail.buying.restockingFee')} value={restockingFeeGbp > 0 ? fiat(restockingFeeGbp) : t('detail.buying.noRestockingFee')} />
        ) : null}
        {returnPolicy?.conditions ? (
          <Text style={[styles.policyText, { color: colors.textSecondary }]}>{returnPolicy.conditions}</Text>
        ) : null}
      </View>
    </View>
  );

  if (presentation === 'sheet') return body;

  return (
    <View style={[styles.container, { borderTopColor: colors.borderSubtle }]}>
      <AnimatedPressable
        onPress={() => { haptic.light(); setExpanded((wasExpanded) => !wasExpanded); }}
        scaleValue={PressScale.tap}
        activeOpacity={0.85}
        style={styles.headerRow}
        accessibilityLabel={t('detail.buying.shippingReturnsA11y', { delivery: postage.deliverySummary, returns })}
        accessibilityHint={expanded ? t('detail.buying.shippingReturnsHintHide') : t('detail.buying.shippingReturnsHintShow')}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
      >
        <View style={styles.headerLeft}>
          <Text style={[styles.label, { color: colors.textPrimary }]}>{t('detail.buying.shippingReturnsTitle')}</Text>
          <View style={styles.factRows}>
            <View style={styles.factRow}>
              <AppIcon name="box" size={IconSize.sm} color="textSecondary" decorative />
              <Text style={[styles.factText, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                {postage.deliverySummary}
              </Text>
            </View>
            <View style={styles.factRow}>
              <AppIcon name="arrow-undo-outline" size={IconSize.sm} color="textSecondary" decorative />
              <Text style={[styles.factText, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{returns}</Text>
            </View>
          </View>
        </View>
        <AppIcon name={expanded ? 'chevron-up' : 'chevron-down'} size={IconSize.compact} color="textMuted" decorative />
      </AnimatedPressable>
      {expanded ? body : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: Space.sm },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Space.sm, minHeight: Control.row },
  headerLeft: { flex: 1, minWidth: 0, gap: Space.xs },
  label: {
    fontSize: TypographyV2.bodyStrong.size, lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
  },
  factRows: { gap: Space.xs },
  factRow: { flexDirection: 'row', alignItems: 'center', gap: Space.sm },
  factText: {
    fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily, flexShrink: 1,
  },
  body: { paddingTop: Space.md, gap: Space.xs },
  secondaryGroup: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: Space.sm, marginTop: Space.sm },
  groupLabel: {
    fontSize: TypographyV2.bodyStrong.size, lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
  },
  listedLabel: {
    fontSize: TypographyV2.label.size, lineHeight: TypographyV2.label.lineHeight,
    fontFamily: TypographyV2.label.fontFamily,
  },
  policyText: {
    fontSize: TypographyV2.bodyCopy.size, lineHeight: TypographyV2.bodyCopy.lineHeight,
    fontFamily: TypographyV2.bodyCopy.fontFamily, paddingTop: Space.xs,
  },
});
