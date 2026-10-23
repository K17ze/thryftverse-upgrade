import React from 'react';
import { View, Text, ActivityIndicator } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { AppIcon } from '../common/AppIcon';
import { AppButton } from '../ui/AppButton';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { makeOfferScreenStyles as styles } from './makeOfferScreenStyles';

export interface MakeOfferFooterProps {
  isLoading: boolean;
  isCounterOffer: boolean;
  total: number;
  numericOffer: number;
  numericOfferGbp: number;
  title: string;
  isSubmitting: boolean;
  /** Entered amount sits under the seller's floor — the footer CTA swaps
   *  from "Review offer" to "Message seller" so the primary action is a
   *  viable path, never a doomed submit. */
  isOfferBelowFloor: boolean;
  /** The counterparty's own record says they are away, so a new offer would be refused
   *  with 409 SELLER_AWAY. Same treatment as the floor: the primary action becomes the
   *  path that is actually open, and the composer never offers a submit that can only be
   *  rejected (§11 — no failure without a recovery, and no doomed CTA). */
  isSellerPaused: boolean;
  onReview: () => void;
  onMessageSeller: () => void;
}

/** Sticky footer CTA for MakeOfferScreen. In the compose phase the
 *  button advances to the review step; the review sheet carries its own
 *  confirm button. Per Design.md dock-geometry: single-action height,
 *  brand fill, full width. */
export function MakeOfferFooter({
  isLoading,
  isCounterOffer,
  total,
  numericOffer,
  numericOfferGbp,
  title,
  isSubmitting,
  isOfferBelowFloor,
  isSellerPaused,
  onReview,
  onMessageSeller,
}: MakeOfferFooterProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('offers');
  const { formatFromFiat } = useFormattedPrice();
  // The reroute is the same action for two different reasons, and a screen reader is told
  // which reason it is being rerouted for.
  const rerouteLabel = isSellerPaused
    ? t('offers:make.a11y.messageSellerPaused')
    : t('offers:make.floor.a11yMessageSeller');

  return (
    <View style={[styles.footer, { backgroundColor: colors.background, borderTopColor: colors.border }]}>
      {isLoading ? (
        <View style={styles.footerLoading}>
          <ActivityIndicator size="small" color={colors.brand} />
          <Text style={[styles.footerLoadingText, { color: colors.textMuted }]}>
            {t('offers:make.footer.loading')}
          </Text>
        </View>
      ) : isOfferBelowFloor || isSellerPaused ? (
        /* The offer cannot be sent as written — it is below the seller's floor, or the
           seller's own record says they are away and a new offer needs them to answer it.
           In both cases the primary action becomes the path that is genuinely open: the
           messaging reroute the server signals through OFFER_BELOW_FLOOR / offer-quote, or
           through the 409 SELLER_AWAY pause that GET /sellers/:id already states. */
        <AppButton
          style={styles.sendBtn}
          title={t('offers:make.action.messageSeller')}
          icon={<AppIcon name="chatbubble-ellipses-outline" size="sm" color="textInverse" accessible={false} />}
          variant="primary"
          size="lg"
          onPress={onMessageSeller}
          accessibilityLabel={rerouteLabel}
          accessibilityHint={t('offers:make.a11y.opensChatSeller')}
        />
      ) : (
        <AppButton
          style={styles.sendBtn}
          title={isCounterOffer ? t('offers:make.footer.reviewCounter') : t('offers:make.footer.reviewOffer')}
          subtitle={formatFromFiat(total, 'GBP')}
          icon={<AppIcon name="arrow-forward-outline" size="sm" color="textInverse" accessible={false} />}
          variant="primary"
          size="lg"
          onPress={onReview}
          disabled={numericOffer <= 0 || isSubmitting}
          loading={isSubmitting}
          accessibilityLabel={t('offers:make.a11y.reviewOffer', {
            type: isCounterOffer ? t('offers:make.a11y.counterType') : t('offers:make.a11y.offerType'),
            amount: formatFromFiat(numericOfferGbp, 'GBP'),
            title,
          })}
        />
      )}
    </View>
  );
}
