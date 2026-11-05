import { View, Text } from 'react-native';

import { useAppTheme } from '../../theme/ThemeContext';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { AppIcon } from '../common/AppIcon';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { makeOfferScreenStyles as styles } from './makeOfferScreenStyles';

export interface MakeOfferExplainerCardProps {
  /** Seller-declared offer floor in GBP — null when the listing has none. */
  offerFloorGbp: number | null;
}

/**
 * The make-offer sheet explains before it asks for money (DEP-035/DEP-038,
 * 2026-11-01 Depop pass: the make-offer sheet's anatomy is item card →
 * 1dp rule → explainer `CardView` with `android:minHeight="54dp"` → the
 * price entry → chips — the explainer is a stable row, present whatever the
 * amount will be). The reactive below-floor notice in the price section is
 * a different job: guidance plus the message-seller reroute after the
 * entered amount fails the floor. This row states what is true before any
 * typing: the flow's grammar this app implements (accept / decline /
 * counter, and the chosen validity window), plus the listing's declared
 * minimum as an exact fact when one exists. No learn-more affordance is
 * drawn — there is no rules destination to open, and a fake affordance is
 * worse than none (F08).
 */
export function MakeOfferExplainerCard({ offerFloorGbp }: MakeOfferExplainerCardProps) {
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
          {t('offers:make.explainer.howItWorks')}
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
