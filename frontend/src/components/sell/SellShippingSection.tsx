import React, { useMemo } from 'react';
import { View, Text, type LayoutChangeEvent } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { useAppTheme } from '../../theme/ThemeContext';
import { MAX_FONT_SCALE } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { sellFormStyles as styles, useSellFormThemedStyles } from './sellFormStyles';
import {
  buildListingShippingContract,
  buildReturnSummary,
  buildShippingSummary,
  type ReturnPolicy,
} from './shippingOptionsModel';

interface SellShippingSectionProps {
  shippingMethod: 'standard' | 'express' | null;
  shippingPayer: 'buyer' | 'seller' | null;
  /** Stated handling time in business days; null = nothing stated. */
  dispatchDays: number | null;
  /** Stated delivery expectation in days; null = nothing stated. */
  deliveryEstimate: number | null;
  localPickup: boolean;
  /** null while the seller has not touched returns — the listing keeps the
   *  platform's terms and this row says nothing about returns at all. */
  returnPolicy: ReturnPolicy | null;
  /** Opens the ShippingPickerSheet — owned by the screen's sheet layer. */
  onOpenShippingSheet: () => void;
  onSectionLayout?: (e: LayoutChangeEvent) => void;
}

/**
 * Delivery & returns — the published contract of this listing, rendered before
 * it is published.
 *
 * This row and the sheet it opens are two views of one fact set, and the
 * sentences here come from the same projector the publish pipeline sends
 * (components/sell/shippingOptionsModel.ts → useListingPublishPipeline.ts). A
 * seller reads here exactly what the item page will say: a stated handling time
 * appears, an unstated one does not, and a listing on the platform's return
 * terms claims nothing about returns.
 *
 * The row is the surface itself rather than a labelled entry under a heading
 * that would repeat it: the section names it once, and the facts are the label.
 * Words are the seller's own — the same strings they tapped in the sheet —
 * because this is the seller confirming their own declarations. The buyer-facing
 * wording (detail.buying.sellerReturnsDeclined, sellerListsPickup, …) belongs to
 * the item page and is not borrowed here.
 */
export function SellShippingSection({
  shippingMethod,
  shippingPayer,
  dispatchDays,
  deliveryEstimate,
  localPickup,
  returnPolicy,
  onOpenShippingSheet,
  onSectionLayout,
}: SellShippingSectionProps) {
  const { colors } = useAppTheme();
  const themed = useSellFormThemedStyles();
  const { t } = useAppTranslation('listing');

  /** The contract the pipeline would send right now — null while a required
   *  choice is missing, which is also the honest answer here. */
  const contract = useMemo(
    () => buildListingShippingContract(
      { method: shippingMethod, payer: shippingPayer, dispatchDays, deliveryEstimate, localPickup },
      { standard: t('shipping.standard'), express: t('shipping.express') },
    ),
    [shippingMethod, shippingPayer, dispatchDays, deliveryEstimate, localPickup, t],
  );

  const summary = useMemo(() => (contract
    ? buildShippingSummary(contract, {
        freeShipping: t('shipping.sellerPays'),
        calculatedAtCheckout: t('shipping.buyerPays'),
        dispatchLabel: (days) => days === 0
          ? t('detail.buying.dispatchSameDay')
          : t('detail.buying.dispatchDays', { days }),
        transitLabel: (days) => t('detail.buying.transitDays', { count: days }),
        localPickup: t('shipping.localPickupTitle'),
      })
    : null), [contract, t]);

  const returnsLine = useMemo(() => buildReturnSummary(returnPolicy, {
    accepted: t('shipping.returnsAccept'),
    windowLabel: (days) => t('detail.sheets.returnWindow', { count: days }),
    declined: t('shipping.returnsDecline'),
  }), [returnPolicy, t]);

  const deliveryLine = summary
    ? [summary.serviceLine, summary.postageLine].filter(Boolean).join(' · ')
    : null;
  const timingLine = summary
    ? [summary.dispatchLine, summary.transitLine, summary.pickupLine].filter(Boolean).join(' · ')
    : null;

  return (
    <View style={styles.sectionGroup} onLayout={onSectionLayout}>
      <Text style={[styles.sectionHeading, themed.sectionHeading]}>{t('shipping.termsTitle')}</Text>

      {/* Contextual guidance for the two choices that gate publishing: method
          first, then who pays. Once both exist the row itself carries the
          state, so the hints leave. */}
      {!shippingMethod ? (
        <View style={styles.contextualHintRow}>
          <AppIcon name="car-outline" size={IconSize.sm} color="brand" opticalCenter accessible={false} />
          <Text style={[styles.contextualHintText, { color: colors.textSecondary }]}>
            {t('create.shippingMethodHint')}
          </Text>
        </View>
      ) : null}
      {shippingMethod && !shippingPayer ? (
        <View style={styles.contextualHintRow}>
          <AppIcon concept="card" size={IconSize.sm} color="brand" opticalCenter accessible={false} />
          <Text style={[styles.contextualHintText, { color: colors.textSecondary }]}>
            {t('create.shippingPayerHint')}
          </Text>
        </View>
      ) : null}

      <AnimatedPressable
        onPress={onOpenShippingSheet}
        style={[styles.shippingSummaryRow, { borderBottomColor: colors.border }]}
        scaleValue={0.98}
        hapticFeedback="light"
        accessibilityRole="button"
        accessibilityLabel={t('create.a11y.configureDelivery')}
        accessibilityHint={t('create.a11y.configureDeliveryHint')}
      >
        <View style={styles.shippingSummaryCopy}>
          {deliveryLine ? (
            <Text
              style={[styles.shippingSummaryLabel, { color: colors.textPrimary }]}
              numberOfLines={2}
              maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
            >
              {deliveryLine}
            </Text>
          ) : (
            <Text style={[styles.shippingSummaryValue, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
              {t('shipping.notStated')}
            </Text>
          )}
          {timingLine ? (
            <Text
              style={[styles.shippingSummaryValue, { color: colors.textSecondary }]}
              numberOfLines={2}
              maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
            >
              {timingLine}
            </Text>
          ) : null}
          {/* Absence is not a state to announce here: while the seller has not
              chosen, the listing is on the platform's terms and no row may
              imply a promise about returns. */}
          {returnsLine ? (
            <Text
              style={[styles.shippingSummaryValue, { color: colors.textSecondary }]}
              numberOfLines={2}
              maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
            >
              {returnsLine}
            </Text>
          ) : null}
        </View>
        <AppIcon name="forward" size={IconSize.sm} color="textMuted" opticalCenter accessible={false} />
      </AnimatedPressable>
    </View>
  );
}
