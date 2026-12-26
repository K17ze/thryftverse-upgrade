import React, { useMemo } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, Radius, Control } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { DetailRow } from './OrderDetailRows';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { CommerceOrder, ParcelRecommendation } from '../../services/commerceApi';

interface Props {
  order: CommerceOrder;
  carrierTrackingUrl: string | null;
  shipmentLastUpdated?: string;
  packageSummary: string | null;
  destinationSummary?: string | null;
  /** The dispatch label is the seller's document — it carries the buyer's
   *  address and the carrier account reference, and it has no buyer-side
   *  use. Rendered only for the seller. */
  isSeller: boolean;
  /** D5 (Depop shipping parity): the seller-gated parcel-size band for the
   *  parcel being packed. The server's estimate — `reason` is its own honest
   *  sentence, shown verbatim. Null/absent renders nothing (fail-closed). */
  parcelRecommendation?: ParcelRecommendation | null;
  onCopyTracking: (trackingNumber: string) => void;
  onTrackOnCarrierSite: () => void;
  onOpenShippingLabel: (url: string) => void;
}

export function ShipmentDetails({
  order,
  carrierTrackingUrl,
  shipmentLastUpdated,
  packageSummary,
  destinationSummary,
  isSeller,
  parcelRecommendation,
  onCopyTracking,
  onTrackOnCarrierSite,
  onOpenShippingLabel }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('orders');

  const themed = useMemo(() => ({
    sectionLabel: { color: colors.textMuted },
    detailLabel: { color: colors.textSecondary },
    detailValueLink: { color: colors.brand },
    shippingLabelBtnText: { color: colors.brand } }), [colors]);

  return (
    <View style={styles.shipmentSection}>
      <Text style={[styles.sectionLabel, themed.sectionLabel]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{t('shipment.title')}</Text>
      {order.shippingProvider ? (
        <DetailRow label={t('commerce:order.receipt.rowCarrier')} value={order.shippingProvider} />
      ) : null}
      {order.trackingNumber ? (
        <View style={styles.detailRow}>
          <Text style={[styles.detailLabel, themed.detailLabel]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{t('shipment.trackingNumber')}</Text>
          <Pressable
            onPress={() => onCopyTracking(order.trackingNumber!)}
            style={styles.copyRow}
            accessibilityRole="button"
            accessibilityLabel={t('shipment.copyTrackingA11y', { number: order.trackingNumber })}
          >
            {/* The tracking number is the row's dominant datum — the figure
                the user reads and copies; content ceiling, wraps. */}
            <Text style={[styles.detailValueLink, themed.detailValueLink]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{order.trackingNumber}</Text>
            <AppIcon name="copy-outline" size="sm" color="brand" decorative />
          </Pressable>
        </View>
      ) : null}
      {carrierTrackingUrl ? (
        <Pressable
          onPress={onTrackOnCarrierSite}
          style={styles.textLinkRow}
          accessibilityRole="link"
          accessibilityLabel={t('shipment.trackOnCarrierA11y')}
        >
          <Text style={[styles.textLink, themed.detailValueLink]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{t('shipment.trackOnCarrier')}</Text>
          <AppIcon name="open-outline" size="xs" color="brand" decorative />
        </Pressable>
      ) : null}
      {shipmentLastUpdated ? (
        <DetailRow label={t('shipment.lastUpdate')} value={shipmentLastUpdated} />
      ) : null}
      {packageSummary ? (
        <DetailRow label={t('shipment.package')} value={packageSummary} />
      ) : null}
      {destinationSummary ? (
        <DetailRow label={t('shipment.destination')} value={destinationSummary} />
      ) : null}
      {/* D5 (Depop shipping parity): the recommended parcel band sits with
          the dispatch actions — the decision (which parcel) precedes the
          document (the label). One DetailRow + the server's own honest
          reason sentence; no chrome, no fabricated measurement. */}
      {isSeller && parcelRecommendation ? (
        <View>
          <DetailRow label={t('shipment.parcelSize')} value={parcelRecommendation.label} />
          <Text
            style={[styles.parcelReason, themed.detailLabel]}
            maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
          >
            {parcelRecommendation.reason}
          </Text>
        </View>
      ) : null}
      {isSeller && order.shippingLabelUrl ? (
        <Pressable
          style={styles.shippingLabelBtn}
          onPress={() => onOpenShippingLabel(order.shippingLabelUrl!)}
          accessibilityRole="button"
          accessibilityLabel={t('shipment.openLabel')}
        >
          <AppIcon name="open-outline" size="sm" color="brand" decorative />
          <Text style={[styles.shippingLabelBtnText, themed.shippingLabelBtnText]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{t('shipment.openLabel')}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  shipmentSection: {
    paddingVertical: Space.sm },
  sectionLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    textTransform: 'uppercase',
    marginBottom: Space.sm },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Space.sm,
    gap: Space.md },
  detailLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },
  detailValueLink: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    fontVariant: ['tabular-nums'] },
  copyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm },
  shippingLabelBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm,
    paddingVertical: Space.smPlus,
    marginTop: Space.xs,
    minHeight: Control.row },
  shippingLabelBtnText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },
  textLinkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingVertical: Space.sm,
    marginTop: Space.xs,
    minHeight: Control.row },
  textLink: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },
  // D5 — the recommendation's honest reason line: quiet meta copy under the
  // band row, no chrome (§4: the object is the label).
  parcelReason: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    marginTop: Space.xs,
    marginBottom: Space.sm } });
