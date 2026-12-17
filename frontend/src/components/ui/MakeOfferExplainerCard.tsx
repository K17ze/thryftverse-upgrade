import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { AppIcon } from '../common/AppIcon';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { Space, Radius, Stroke, Control } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';

export interface MakeOfferExplainerCardProps {
  /** Seller-declared offer floor in GBP — null when the listing has none. */
  offerFloorGbp: number | null;
  /** Fixed validity window on the listing detail sheet. */
  expiryHours?: number;
  /** True when the listing's own seller is composing (a private offer from
   *  their chat with the buyer) — the copy then speaks from the seller's
   *  side of the table: "they can accept, decline or counter", never
   *  "the seller can", which would describe the reader themself. */
  authorIsSeller?: boolean;
}

/**
 * Explains the seller's options and the offer window before review.
 * The full-screen composer lets buyers pick the window. The listing
 * detail sheet uses a fixed window, so its copy states that duration.
 */
export function MakeOfferExplainerCard({ offerFloorGbp, expiryHours, authorIsSeller = false }: MakeOfferExplainerCardProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('offers');
  const { formatFromFiat } = useFormattedPrice();

  return (
    <View
      testID="offer-explainer-card"
      style={[styles.explainerCard, { backgroundColor: colors.surfaceAlt, borderTopColor: colors.borderSubtle }]}
    >
      <View style={styles.explainerLine}>
        <AppIcon name="information-circle-outline" size="sm" color="textSecondary" accessible={false} />
        <Text style={[styles.contextText, { color: colors.textSecondary }]}>
          {expiryHours == null
            ? t(authorIsSeller
              ? 'offers:make.explainer.sellerHowItWorks'
              : 'offers:make.explainer.howItWorks')
            : t(authorIsSeller
              ? 'offers:make.explainer.sellerFixedExpiry'
              : 'offers:make.explainer.fixedExpiry', { hours: expiryHours })}
        </Text>
      </View>
      {offerFloorGbp != null ? (
        <View style={styles.explainerLine}>
          <Text style={[styles.contextText, { color: colors.textSecondary }]}>
            {t('offers:make.explainer.withFloor', { amount: formatFromFiat(offerFloorGbp, 'GBP') })}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  explainerCard: {
    minHeight: Control.explainerRow,
    marginTop: Space.md,
    paddingVertical: Space.smPlus,
    paddingHorizontal: Space.md,
    borderRadius: Radius.md,
    borderTopWidth: Stroke.hairline,
    gap: Space.sm },
  explainerLine: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.xsSm },
  contextText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily },
});
