import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AppIcon } from '../../common/AppIcon';
import { useAppTheme } from '../../../theme/ThemeContext';
import { Control, Space } from '../../../theme/designTokens';
import { IconSize } from '../../../theme/iconTokens';
import { MAX_FONT_SCALE, TypographyV2 } from '../../../theme/typography.v2';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { formatShortDate } from '../../../utils/dateFormat';
import type { SellerTrustSummary } from '../../../platform/product/listingDetailContract';

export interface CommerceTrustDossierProps {
  seller: SellerTrustSummary | null;
}

/** Seller evidence beneath the purchase terms. */
export function CommerceTrustDossier({ seller }: CommerceTrustDossierProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('listing');
  if (!seller) return null;

  // Reputation (rating · reviews · sales) is deliberately absent: the seller
  // strip directly above the purchase terms already renders that same
  // `describeSellerStanding` phrase plus the sold count — repeating it here
  // is duplication, not signal. This band owns only the operational facts
  // the strip does not carry: away status, dispatch cadence, measured
  // response time.
  const backOn = seller.holidayMode && seller.holidayModeUntil ? formatShortDate(seller.holidayModeUntil) : null;
  const away = seller.holidayMode
    ? backOn ? t('common:awayMode.dossierPausedWithDate', { date: backOn })
      : seller.awayMessage || t('common:awayMode.dossierPausedNoDate')
    : null;
  const response = seller.responseTimeLabel
    && seller.avgResponseHours != null && Number.isFinite(seller.avgResponseHours) && seller.avgResponseHours >= 0
    ? t('detail.trust.usuallyResponds', { label: seller.responseTimeLabel })
    : null;
  const rows = [
    { icon: 'pause-circle-outline' as const, label: away },
    { icon: 'box' as const, label: seller.holidayMode ? null : seller.dispatchTimeLabel },
    { icon: 'chatbubble-ellipses-outline' as const, label: response },
  ].filter(({ label }) => !!label).slice(0, 3);
  if (rows.length === 0) return null;

  return (
    <View style={styles.facts}>
      {rows.map(({ icon, label }, index) => (
        <View key={icon} style={[styles.row, index < rows.length - 1 && { borderBottomColor: colors.borderSubtle }]}>
          <AppIcon name={icon} size={IconSize.sm} color="textSecondary" decorative />
          <Text style={[styles.text, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            {label}
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  facts: { paddingHorizontal: Space.md, paddingVertical: Space.sm },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: Space.sm, paddingVertical: Space.smPlus,
    minHeight: Control.row, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'transparent',
  },
  text: {
    fontSize: TypographyV2.body.size, lineHeight: TypographyV2.body.lineHeight, fontFamily: TypographyV2.body.fontFamily,
    fontVariant: ['tabular-nums'], flexShrink: 1,
  },
});
