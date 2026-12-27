import React from 'react';
import { Modal, ScrollView, View, Text, Pressable } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { CachedImage } from '../CachedImage';
import { AppIcon } from '../common/AppIcon';
import { AppButton } from '../ui/AppButton';
import { MakeOfferErrorBlock } from './MakeOfferErrorBlock';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { describeSellerStanding, type SellerStandingFacts } from '../../utils/sellerStanding';
import { offerShippingNote } from '../../utils/checkoutFlow';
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
  /** Who pays postage on the listed item and by which method — the shipping
   *  fact the compose phase states beside the price. The confirmation step
   *  re-states it (Depop make_offer_price_includes_fees_and_shipping grammar):
   *  the total excludes postage when the buyer pays, and the commitment step
   *  is where a reader would otherwise miss that. Absent = the listing states
   *  no shipping fact, and the line stays silent (§11). */
  shippingPayer?: string | null;
  shippingMethod?: string | null;
  expiryHours: number;
  /** The note the author attached to this offer, shown back before it is
   *  sent — the commitment step states everything the record will carry.
   *  Rendered only when a note was actually written. */
  message: string;
  errorMsg: string;
  isSubmitting: boolean;
  /** The counterparty this offer is addressed to, stated at the moment of commitment:
   *  the handle the listing row carries, the standing the seller endpoint states, and the
   *  pause line when their own record says they are away. Each part renders only when its
   *  record states it; the sheet never names a person it has not been given. */
  counterpartyHandle: string | null;
  counterpartyStanding: SellerStandingFacts | null;
  counterpartyPauseLine: string | null;
  /** True when the listing's own seller is committing this private offer —
   *  the commitment line then states who pays (the buyer), never "you pay at
   *  checkout", which would be false for the author. */
  authorIsSeller?: boolean;
  onMessageSeller: () => void;
  onDismiss: () => void;
  onRetry: () => void;
  onConfirm: () => void | Promise<void>;
}

/** Full-screen confirmation step shown before the offer is submitted.
 *  Displays the offer amount, the listing, and the seller the offer goes to, so the
 *  buyer can verify both sides of the agreement before committing. One dominant
 *  action (Confirm), one cancel (Back). */
export function MakeOfferReviewSheet({
  isCounterOffer,
  previousOffer,
  itemImageUri,
  title,
  price,
  numericOfferGbp,
  platformChargeGbp,
  total,
  shippingPayer,
  shippingMethod,
  expiryHours,
  message,
  errorMsg,
  isSubmitting,
  counterpartyHandle,
  counterpartyStanding,
  counterpartyPauseLine,
  authorIsSeller = false,
  onMessageSeller,
  onDismiss,
  onRetry,
  onConfirm,
}: MakeOfferReviewSheetProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('offers');
  const { formatFromFiat } = useFormattedPrice();
  const standing = describeSellerStanding(t, counterpartyStanding);
  // The same sentence the compose phase renders beside the price — one owner
  // for the wording (offerShippingNote), never a re-typed variant.
  const shippingNote = offerShippingNote(shippingPayer, shippingMethod);
  // The review sheet is the point of commitment, so it states who the commitment is to in
  // the same breath as what it is for — the item, the amount, and the person on the other
  // side of it. The standing phrase is the shared reading, so it is the same text the item
  // detail and this sheet's own summary rows would use for the same record.
  const counterpartyText = counterpartyHandle != null
    ? [
        isCounterOffer
          ? t('offers:make.review.toSellerCounter', { handle: counterpartyHandle })
          : t('offers:make.review.toSeller', { handle: counterpartyHandle }),
        standing?.phrase,
      ].filter(Boolean).join(' — ')
    : null;

  return (
    <Modal transparent visible animationType="none" onRequestClose={() => { if (!isSubmitting) onDismiss(); }}>
    <View style={styles.reviewOverlay}>
      <Pressable
        style={[styles.reviewBackdrop, { backgroundColor: colors.overlay }]}
        onPress={onDismiss}
        disabled={isSubmitting}
        accessibilityLabel={t('offers:make.a11y.cancelReview')}
        accessibilityRole="button"
      />
      <View
        style={[styles.reviewSheet, { backgroundColor: colors.background }]}
        accessibilityViewIsModal
      >
        <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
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
            {counterpartyText ? (
              <Text style={[styles.counterpartyDetail, { color: colors.textSecondary }]} numberOfLines={2}>
                {counterpartyText}
              </Text>
            ) : null}
            {counterpartyPauseLine ? (
              <Text style={[styles.counterpartyDetail, { color: colors.textMuted }]} numberOfLines={2}>
                {counterpartyPauseLine}
              </Text>
            ) : null}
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
          {/* Where the negotiation came from — one quiet fact line. The new
              amount is already the dominant object directly above; restating
              it in a compare column drew the same number twice in one panel
              (the reference review steps state the commitment once). */}
          {isCounterOffer && previousOffer != null && (
            <View style={[styles.reviewPrevRow, { borderTopColor: colors.borderSubtle }]}>
              <Text style={[styles.reviewPrevLabel, { color: colors.textMuted }]}>
                {t('offers:make.review.previous')}
              </Text>
              <Text style={[styles.reviewPrevValue, { color: colors.textSecondary }]}>
                {formatFromFiat(previousOffer, 'GBP')}
              </Text>
            </View>
          )}
          <Text style={[styles.reviewExpiry, { color: colors.textMuted }]}>
            {t('offers:make.review.validFor', { hours: expiryHours })}
          </Text>
        </View>

        {/* The note the author attached — quoted back as theirs before the
            offer is committed, because after this step it is part of the
            record the other party reads. Absent when no note was written. */}
        {message.trim() ? (
          <View style={styles.reviewMessageBlock}>
            <Text style={[styles.reviewMessageLabel, { color: colors.textMuted }]}>
              {t('offers:make.review.messageLabel', { defaultValue: 'Your message' })}
            </Text>
            <Text
              style={[styles.reviewMessageText, { color: colors.textSecondary }]}
              numberOfLines={4}
            >
              {message.trim()}
            </Text>
          </View>
        ) : null}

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

        {/* The shipping fact re-stated at the moment of commitment — the same
            sentence the compose phase shows beside the price. The total above
            excludes postage when the buyer pays, so the confirmation step is
            where that would otherwise go unstated. Silent when the listing
            states no shipping fact (§11). */}
        {shippingNote ? (
          <Text style={[styles.reviewCommitment, { color: colors.textMuted }]}>
            {shippingNote}
          </Text>
        ) : null}

        {/* Error within review. When the failure is a paused counterparty, the recovery is
            the conversation, not another send: the same request would be refused again. */}
        {!!errorMsg && (
          <MakeOfferErrorBlock
            message={errorMsg}
            onRetry={onRetry}
            alternativeAction={counterpartyPauseLine ? {
              label: t('offers:make.action.messageSeller'),
              onPress: onMessageSeller,
              accessibilityLabel: t('offers:make.a11y.messageSellerPaused'),
            } : undefined}
          />
        )}

        {/* Commitment disclosure — the real contract: sending an offer is
            non-binding and takes no payment. If the other side accepts, the
            backend creates an order with a checkout reservation; who pays is
            stated from the author's side of the table (the buyer pays on a
            seller-authored private offer). Single muted meta line, matching
            the field-helper convention. */}
        <Text style={[styles.reviewCommitment, { color: colors.textMuted }]}>
          {t(authorIsSeller ? 'offers:make.review.commitmentSeller' : 'offers:make.review.commitment')}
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
        </ScrollView>
      </View>
    </View>
    </Modal>
  );
}
