import React from 'react';
import { View, Text, Pressable } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { CachedImage } from '../CachedImage';
import { AppIcon } from '../common/AppIcon';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { describeSellerStanding, type SellerStandingFacts } from '../../utils/sellerStanding';
import { makeOfferScreenStyles as styles } from './makeOfferScreenStyles';

export interface MakeOfferItemSummaryProps {
  title: string;
  price: number;
  itemImageUri: string | undefined;
  onMessageSeller: () => void;
  /** The handle the listing's own seller join carries. Null while that read is in flight,
   *  or when the row has no seller account — the action then keeps its original unnamed
   *  form rather than inventing a person (§11). */
  counterpartyHandle: string | null;
  /** Rating and review count as the seller endpoint states them. Null when the read has
   *  not resolved, or when the record carries neither — in which case nothing is rendered. */
  counterpartyStanding: SellerStandingFacts | null;
  /** The sentence for a counterparty whose record says they are away — the seller's own
   *  published message when they wrote one, otherwise the shared away wording with their
   *  published return date. Null when nothing says they are away. */
  counterpartyPauseLine: string | null;
  /** False for a seller-authored private offer: the counterparty block (and its
   *  message-seller action) is the buyer's view of the seller. A seller composing from
   *  the thread already knows who they are writing to — rendering the block would be a
   *  dead control (it would resolve a DM to the author themself). */
  showCounterparty?: boolean;
}

/** Item summary row + the counterparty the offer is addressed to, with the chat action that
 *  reaches them, for MakeOfferScreen. Flat canvas, no card — image, title, listed price,
 *  then the person and what their record says about them. */
export function MakeOfferItemSummary({
  title,
  price,
  itemImageUri,
  onMessageSeller,
  counterpartyHandle,
  counterpartyStanding,
  counterpartyPauseLine,
  showCounterparty = true,
}: MakeOfferItemSummaryProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('offers');
  const { formatFromFiat } = useFormattedPrice();
  const standing = describeSellerStanding(t, counterpartyStanding);
  const named = counterpartyHandle != null;
  // The label says who the control reaches and what the reader would see beside the name —
  // the exact rating and the exact review count, not the compact form a sighted reader gets.
  const actionLabel = [
    named
      ? t('offers:make.a11y.messageSellerNamed', { handle: counterpartyHandle })
      : t('offers:make.a11y.messageSeller'),
    standing?.spoken,
    counterpartyPauseLine,
  ].filter(Boolean).join('. ');

  return (
    <>
      {/* ── Item summary ──
          Compact, flat, no card. Image + title + listed price + message
          action. Per AGENTS.md surface budget: flat canvas, no cards. */}
      <View style={styles.itemSummary}>
        <View style={[styles.itemThumb, { backgroundColor: colors.surfaceAlt }]}>
          {itemImageUri ? (
            <CachedImage
              uri={itemImageUri}
              style={styles.itemThumbImage}
              contentFit="cover"
            />
          ) : (
            <AppIcon name="shirt-outline" size="lg" color="textMuted" accessible={false} />
          )}
        </View>
        <View style={styles.itemInfo}>
          <Text
            style={[styles.itemTitle, { color: colors.textPrimary }]}
            numberOfLines={2}
          >
            {title}
          </Text>
          <Text style={[styles.itemListingPrice, { color: colors.textSecondary }]}>
            {t('offers:make.item.listedAt', { amount: formatFromFiat(price, 'GBP') })}
          </Text>
        </View>
      </View>

      {/* ── The counterparty, and the chat action that reaches them ──
           An offer is an agreement with a person, and this surface used to compose one
           without ever saying who. The listing row names its seller (`seller_id`, joined by
           GET /listings/:id), every other money surface in the app resolves that person
           through the seller endpoint, and the offer validation already refuses to send
           without `listing.sellerId` — the flow knew a counterparty had to exist and never
           once named them. So the action that opens their chat now carries their name, what
           their record says about them, and whether their shop is taking offers at all.
           Inline quiet action, not a bordered chip: quiet controls stay transparent, and the
           identity sits inside the row that reaches it rather than in a card above it.
           Hidden for a seller-authored private offer — the action would resolve a DM to
           the author themself. */}
      {showCounterparty ? (
      <View>
      <Pressable
        style={styles.messageAction}
        onPress={onMessageSeller}
        accessibilityRole="button"
        accessibilityLabel={actionLabel}
        accessibilityHint={t('offers:make.a11y.opensChatSeller')}
      >
        <AppIcon concept="inbox" size="md" color="textSecondary" accessible={false} />
        {named ? (
          <View style={styles.counterpartyInfo}>
            <Text
              style={[styles.counterpartyName, { color: colors.textPrimary }]}
              numberOfLines={1}
            >
              {t('offers:make.counterparty.handle', { handle: counterpartyHandle })}
            </Text>
            {standing ? (
              <Text style={[styles.counterpartyDetail, { color: colors.textMuted }]} numberOfLines={1}>
                {standing.phrase}
              </Text>
            ) : null}
            {counterpartyPauseLine ? (
              <Text style={[styles.counterpartyDetail, { color: colors.textSecondary }]} numberOfLines={2}>
                {counterpartyPauseLine}
              </Text>
            ) : null}
          </View>
        ) : (
          <Text style={[styles.messageActionText, { color: colors.textSecondary }]}>
            {t('offers:make.action.messageSeller')}
          </Text>
        )}
        <AppIcon concept="forward" size="sm" color="textMuted" accessible={false} />
      </Pressable>
      </View>
      ) : null}
    </>
  );
}
