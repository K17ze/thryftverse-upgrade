import React from 'react';
import { View, Text, Pressable } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { CachedImage } from '../CachedImage';
import { AppIcon } from '../common/AppIcon';
import { AppButton } from '../ui/AppButton';
import { MakeOfferErrorBlock } from './MakeOfferErrorBlock';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { makeOfferScreenStyles as styles } from './makeOfferScreenStyles';

export interface MakeOfferReviewSheetProps {
  isCounterOffer: boolean;
  previousOffer: number | undefined;
  itemImageUri: string | undefined;
  title: string;
  price: number;
  numericOfferGbp: number;
  platformChargeGbp: number;
  total: number;
  expiryHours: number;
  errorMsg: string;
  isSubmitting: boolean;
  onDismiss: () => void;
  onRetry: () => void;
  onConfirm: () => void | Promise<void>;
}

/** Full-screen confirmation step shown before the offer is submitted.
 *  Displays the offer amount, listing, and seller so the user can verify
 *  before committing. One dominant action (Confirm), one cancel (Back). */
export function MakeOfferReviewSheet({
  isCounterOffer,
  previousOffer,
  itemImageUri,
  title,
  price,
  numericOfferGbp,
  platformChargeGbp,
  total,
  expiryHours,
  errorMsg,
  isSubmitting,
  onDismiss,
  onRetry,
  onConfirm,
}: MakeOfferReviewSheetProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('offers');
  const { formatFromFiat } = useFormattedPrice();

  return (
    <View style={styles.reviewOverlay}>
      <Pressable
        style={[styles.reviewBackdrop, { backgroundColor: colors.overlay }]}
        onPress={onDismiss}
        accessibilityLabel={t('offers:make.a11y.cancelReview')}
        accessibilityRole="button"
      />
      <View
        style={[styles.reviewSheet, { backgroundColor: colors.background }]}
      >
        <View style={[styles.reviewHandle, { backgroundColor: colors.border }]} />
        <Text style={[styles.reviewTitle, { color: colors.textPrimary }]}>
          {isCounterOffer ? t('offers:make.review.counterTitle') : t('offers:make.review.title')}
        </Text>

        {/* Listing context */}
        <View style={styles.reviewItemRow}>
          <View style={[styles.itemThumb, { backgroundColor: colors.surfaceAlt }]}>
            {itemImageUri ? (
              <CachedImage
                uri={itemImageUri}
                style={styles.itemThumbImage}
                contentFit="cover"
              />
            ) : (
              <AppIcon name="shirt-outline" size="md" color="textMuted" accessible={false} />
            )}
          </View>
          <View style={styles.reviewItemInfo}>
            <Text style={[styles.reviewItemTitle, { color: colors.textPrimary }]} numberOfLines={2}>
              {title}
            </Text>
            <Text style={[styles.reviewItemPrice, { color: colors.textSecondary }]}>
              {t('offers:make.item.listedAt', { amount: formatFromFiat(price, 'GBP') })}
            </Text>
          </View>
        </View>

        {/* Offer amount — dominant */}
        <View style={[styles.reviewAmountBox, { backgroundColor: colors.surfaceAlt }]}>
          <Text style={[styles.reviewAmountLabel, { color: colors.textMuted }]}>
            {isCounterOffer ? t('offers:make.review.counterAmount') : t('offers:make.review.offerAmount')}
          </Text>
          <Text style={[styles.reviewAmountValue, { color: colors.brand }]}>
            {formatFromFiat(numericOfferGbp, 'GBP')}
          </Text>
          {isCounterOffer && previousOffer != null && (
            <View style={[styles.reviewCompareRow, { borderTopColor: colors.borderSubtle }]}>
              <View style={styles.reviewCompareItem}>
                <Text style={[styles.reviewCompareLabel, { color: colors.textMuted }]}>
                  {t('offers:make.review.previous')}
                </Text>
                <Text style={[styles.reviewCompareValue, { color: colors.textSecondary }]}>
                  {formatFromFiat(previousOffer, 'GBP')}
                </Text>
              </View>
              <AppIcon name="arrow-forward" size="sm" color="textMuted" accessible={false} />
              <View style={styles.reviewCompareItem}>
                <Text style={[styles.reviewCompareLabel, { color: colors.textMuted }]}>
                  {t('offers:make.review.newOffer')}
                </Text>
                <Text style={[styles.reviewCompareValue, { color: colors.brand }]}>
                  {formatFromFiat(numericOfferGbp, 'GBP')}
                </Text>
              </View>
            </View>
          )}
          <Text style={[styles.reviewExpiry, { color: colors.textMuted }]}>
            {t('offers:make.review.validFor', { hours: expiryHours })}
          </Text>
        </View>

        {/* Summary rows */}
        <View style={[styles.reviewSummaryRow, { borderBottomColor: colors.borderSubtle }]}>
          <Text style={[styles.reviewSummaryLabel, { color: colors.textSecondary }]}>
            {t('offers:make.summary.platformCharge')}
          </Text>
          <Text style={[styles.reviewSummaryValue, { color: colors.textPrimary }]}>
            {formatFromFiat(platformChargeGbp, 'GBP')}
          </Text>
        </View>
        <View style={styles.reviewTotalRow}>
          <Text style={[styles.reviewTotalLabel, { color: colors.textPrimary }]}>
            {t('offers:make.summary.total')}
          </Text>
          <Text style={[styles.reviewTotalValue, { color: colors.brand }]}>
            {formatFromFiat(total, 'GBP')}
          </Text>
        </View>

        {/* Error within review */}
        {!!errorMsg && (
          <MakeOfferErrorBlock message={errorMsg} onRetry={onRetry} />
        )}

        {/* Commitment disclosure — the real contract: sending an offer is
            non-binding and takes no payment. If the seller accepts, the
            backend creates an order with a 30-minute checkout reservation
            (OFFER_CHECKOUT_RESERVATION_MINUTES in
            backend/api/src/routes/listingOffers.ts). Single muted meta
            line, matching the field-helper convention. */}
        <Text style={[styles.reviewCommitment, { color: colors.textMuted }]}>
          {t('offers:make.review.commitment')}
        </Text>

        {/* Actions */}
        <View style={styles.reviewActions}>
          <Pressable
            style={({ pressed }) => [
              styles.reviewCancelBtn,
              { borderColor: colors.border },
              pressed && { opacity: 0.7 },
            ]}
            onPress={onDismiss}
            disabled={isSubmitting}
            accessibilityRole="button"
            accessibilityLabel={t('offers:make.a11y.backToEdit')}
          >
            <Text style={[styles.reviewCancelText, { color: colors.textSecondary }]}>
              {t('offers:make.action.back')}
            </Text>
          </Pressable>
          <AppButton
            style={styles.reviewConfirmBtn}
            title={isSubmitting ? t('offers:make.action.sending') : t('offers:make.action.confirmAndSend')}
            subtitle={formatFromFiat(total, 'GBP')}
            icon={isSubmitting ? undefined : <AppIcon name="paper-plane-outline" size="sm" color="textInverse" accessible={false} />}
            variant="primary"
            size="lg"
            onPress={onConfirm}
            disabled={isSubmitting}
            loading={isSubmitting}
            accessibilityLabel={t('offers:make.a11y.confirmOffer', {
              type: isCounterOffer ? t('offers:make.a11y.counterType') : t('offers:make.a11y.offerType'),
              amount: formatFromFiat(numericOfferGbp, 'GBP'),
              title,
            })}
          />
        </View>
      </View>
    </View>
  );
}
