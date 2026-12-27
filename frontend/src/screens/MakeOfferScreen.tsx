import React, { useRef } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { useA11yAudit } from '../hooks/useA11yAudit';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { haptics } from '../utils/haptics';
import { useAppTranslation } from '../i18n/useAppTranslation';
import {
  MakeOfferItemSummary,
  MakeOfferPriceSection,
  MakeOfferExpirySection,
  MakeOfferMessageSection,
  MakeOfferSummarySection,
  MakeOfferErrorBlock,
  MakeOfferReviewSheet,
  MakeOfferFooter,
  makeOfferScreenStyles as styles } from '../components/offers';
import {
  useMakeOfferListing,
  useMakeOfferSubmission } from '../hooks/offers';
import { useSellerTrust } from '../platform/product/useListingQueries';
import { AppButton } from '../components/ui/AppButton';
import { AppIcon } from '../components/common/AppIcon';
import { CachedImage } from '../components/CachedImage';
import { useAppTheme } from '../theme/ThemeContext';
import { Space } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { useStore } from '../store/useStore';
import { offerHistoryParams } from '../hooks/offers/offerHistoryParams';
import { OfferAttemptRecovery } from '../components/offers/OfferAttemptRecovery';


type Props = NativeStackScreenProps<RootStackParamList, 'MakeOffer'>;

export default function MakeOfferScreen({ navigation, route }: Props) {
  const { t } = useAppTranslation('offers');
  const a11yRef = useRef<View>(null);
  useA11yAudit(a11yRef, 'MakeOfferScreen');
  const { itemId, price, title } = route.params ?? {};
  const reducedMotionEnabled = useReducedMotion();
  const isCounterOffer = route.params?.counterOffer ?? false;
  const previousOffer = route.params?.previousOffer;
  const counterRound = route.params?.counterRound ?? 0;
  const parentOfferId = route.params?.parentOfferId;
  // Set when the offer flow was opened from inside a conversation (e.g. a
  // counter from Chat or the Offers surface). Threaded into the create/
  // counter payload so listing_offers.conversation_id links the
  // negotiation to that thread (feeds the chat context-bar offer badge).
  const routeConversationId = route.params?.conversationId;
  // Seller-authored targeting: the listing's own seller composing a private
  // offer to one conversation participant (the chat rail's seller entry).
  // The composer is the same surface with the authorship flipped — the
  // buyer-side gates (floor, seller trust, message-seller reroute) do not
  // apply, and the copy speaks from the seller's side of the table.
  const targetUserId = route.params?.targetUserId;
  const isSellerAuthored = Boolean(targetUserId);

  const {
    listing,
    sellerId,
    seller,
    isLoading,
    offerPrice,
    setOfferPrice,
    isMountedRef,
    numericOffer,
    numericOfferGbp,
    platformChargeGbp,
    total,
    discountPct,
    livePriceGbp,
    itemImageUri } = useMakeOfferListing({
    itemId,
    price,
    isCounterOffer,
    previousOffer });

  // ── The counterparty ──
  // An offer is an agreement with a named person, and this screen composes and submits one
  // without ever resolving who. The listing row already carries the seller's identity — the
  // detail route joins the account beside the item — and the app has one owner for a
  // seller's standing on a trading surface, GET /sellers/:id behind useSellerTrust, which
  // the item detail, the checkout dock, the auction page, the conversation info sheet and
  // the asset detail all go through. This surface is the money surface that did not. It now
  // reads the counterparty the same way, off the same cached query the buyer arrived with,
  // and every fact it can show about that person comes from those two server records.
  // A seller-authored private offer is composed FROM the thread WITH its
  // recipient — the counterparty block (and the seller-trust read behind
  // it) is the buyer's view of the seller; the seller already knows who
  // they are writing to, so nothing is resolved or rendered here.
  const { data: sellerTrust } = useSellerTrust(isSellerAuthored ? undefined : sellerId ?? undefined);
  const counterpartyHandle = isSellerAuthored
    ? null
    : sellerTrust?.username ?? seller?.username ?? null;
  const counterpartyStanding = !isSellerAuthored && sellerTrust
    ? { rating: sellerTrust.rating ?? null, reviewCount: sellerTrust.reviewCount ?? null }
    : null;
  // Holiday mode is the counterparty's own stated pause, and the seller endpoint applies
  // lib/sellerAway's effective-away definition to it: a declared return date that has
  // already passed is not a pause. Nothing here infers absence from silence.
  const counterpartyPauseFacts = !isSellerAuthored && sellerTrust?.holidayMode === true
    ? {
        awayUntil: sellerTrust.holidayModeUntil ?? null,
        awayMessage: sellerTrust.awayMessage ?? null }
    : null;

  const {
    errorMsg,
    setErrorMsg,
    isSubmitting,
    recovery,
    showReview,
    setShowReview,
    expiryHours,
    setExpiryHours,
    message,
    setMessage,
    handleOfferChange,
    applyQuickOffer,
    handleReviewOffer,
    handleSendOffer,
    handleMessageSeller,
    confirmedOffer,
    chatResolutionFailed,
    retryConfirmedOfferChat,
    isRetryingConfirmedOfferChat,
    offerFloorGbp,
    isOfferBelowFloor,
    sellerPauseLine,
    isOfferBlockedBySellerPause } = useMakeOfferSubmission({
    navigation,
    itemId,
    // Live fetched price wins over the (possibly stale) route param for
    // every money decision — cap, summary, originalPriceGbp metadata.
    price: livePriceGbp,
    title,
    isCounterOffer,
    previousOffer,
    counterRound,
    parentOfferId,
    routeConversationId,
    targetUserId,
    listing,
    sellerPause: counterpartyPauseFacts,
    isMountedRef,
    numericOffer,
    numericOfferGbp,
    setOfferPrice });

  const { colors } = useAppTheme();
  const { formatFromFiat } = useFormattedPrice();
  const currentUserId = useStore((state) => state.currentUser?.id);

  // The outcome states (confirmation pending, offer sent) both resolve the
  // same question — "what did I just do, and to what?" — so both carry the
  // item's identity in the row grammar the compose phase already uses: the
  // 56pt thumbnail beside the title. Reference grounding (eBay 6.280.0.4
  // DEX): the success and decline outcomes are dedicated experiences
  // (UnifiedOfferSuccessActivity, BestOfferSioSuccessContainerBinding,
  // BestOfferDeclineExperienceBinding) that keep the item in frame — an
  // outcome screen that forgets what it is about reads as a toast, not a
  // state. The amount stays the dominant object below it.
  const itemIdentity = (
    <View style={styles.itemSummary}>
      <View style={[styles.itemThumb, { backgroundColor: colors.surfaceAlt }]}>
        {itemImageUri ? (
          <CachedImage uri={itemImageUri} style={styles.itemThumbImage} contentFit="cover" />
        ) : (
          <AppIcon name="shirt-outline" size="lg" color="textMuted" decorative />
        )}
      </View>
      <Text
        accessibilityRole="header"
        numberOfLines={2}
        style={[styles.itemTitle, { color: colors.textPrimary }]}
      >
        {title}
      </Text>
    </View>
  );

  if (recovery && !confirmedOffer) {
    return (
      <FlagshipScreen
        ref={a11yRef}
        header={<FlagshipHeader
          title={t('make.recovery.title', { defaultValue: 'Offer confirmation pending' })}
          onBack={() => navigation.goBack()}
          backIcon="close"
        />}
        contentStyle={styles.content}
      >
        {itemIdentity}
        <OfferAttemptRecovery {...recovery} />
        <AppButton title={t('offers:make.action.viewOffers')} variant="secondary" size="lg"
          onPress={() => navigation.navigate('Offers', { listingId: itemId, segment: 'sent' })} />
      </FlagshipScreen>
    );
  }

  if (confirmedOffer) {
    return (
      <FlagshipScreen
        ref={a11yRef}
        header={
          <FlagshipHeader
            title={t('offers:make.header.offerSent')}
            onBack={() => navigation.goBack()}
            backIcon="close"
          />
        }
        scrollEnabled={false}
        contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
      >
        <View style={{ flex: 1, paddingHorizontal: Space.md, paddingTop: Space.md, gap: Space.md }}>
          {itemIdentity}
          <Text
            style={{
              color: colors.textPrimary,
              fontSize: TypographyV2.priceHero.size,
              lineHeight: TypographyV2.priceHero.lineHeight,
              fontFamily: TypographyV2.priceHero.fontFamily,
            }}
          >
            {formatFromFiat(confirmedOffer.offerPriceGbp, 'GBP')}
          </Text>
          <Text style={{ color: colors.textSecondary, fontSize: TypographyV2.body.size, lineHeight: TypographyV2.body.lineHeight }}>
            {chatResolutionFailed
              ? t('offers:make.body.chatFailedSaved')
              : t('offers:make.body.offerSaved')}
          </Text>
          <AppButton
            title={chatResolutionFailed
              ? t('offers:make.action.retryOpenChat')
              : t('offers:make.action.openChat')}
            variant="primary"
            size="lg"
            onPress={retryConfirmedOfferChat}
            loading={isRetryingConfirmedOfferChat}
            disabled={isRetryingConfirmedOfferChat}
          />
          <AppButton
            title={t('offers:make.action.viewOffers')}
            variant="secondary"
            size="lg"
            onPress={() => navigation.navigate('Offers', offerHistoryParams(confirmedOffer, currentUserId))}
          />
        </View>
      </FlagshipScreen>
    );
  }

  return (
    <FlagshipScreen
      ref={a11yRef}
      header={
        <FlagshipHeader
          title={isCounterOffer
            ? t('offers:make.header.counterOffer')
            : isSellerAuthored
              ? t('offers:make.header.privateOffer')
              : t('offers:make.header.makeOffer')}
          onBack={() => navigation.goBack()}
          backIcon="close"
        />
      }
      scrollEnabled={false}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
    >
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <MakeOfferItemSummary
          title={title}
          price={livePriceGbp}
          itemImageUri={itemImageUri}
          onMessageSeller={handleMessageSeller}
          counterpartyHandle={counterpartyHandle}
          counterpartyStanding={counterpartyStanding}
          counterpartyPauseLine={sellerPauseLine}
          showCounterparty={!isSellerAuthored}
        />

        <MakeOfferPriceSection
          isCounterOffer={isCounterOffer}
          previousOffer={previousOffer}
          price={livePriceGbp}
          offerPrice={offerPrice}
          numericOfferGbp={numericOfferGbp}
          discountPct={discountPct}
          offerFloorGbp={offerFloorGbp}
          isOfferBelowFloor={isOfferBelowFloor}
          shippingPayer={listing?.shippingPayer ?? null}
          shippingMethod={listing?.shippingMethod ?? null}
          onMessageSeller={handleMessageSeller}
          onChangeOffer={handleOfferChange}
          onQuickOffer={applyQuickOffer}
          authorIsSeller={isSellerAuthored}
        />

        <MakeOfferExpirySection
          expiryHours={expiryHours}
          onSelect={(hours) => { setExpiryHours(hours); haptics.tap(); }}
          authorIsSeller={isSellerAuthored}
        />

        {/* The optional note that travels with the offer (eBay "add a message"
            parity). It is part of the offer record — stored as
            metadata.offerMessage and read back on every surface that renders
            this round — so it is composed here, beside the terms it explains,
            and shown back in the review step before it is sent. */}
        <MakeOfferMessageSection value={message} onChange={setMessage} />

        <MakeOfferSummarySection
          numericOfferGbp={numericOfferGbp}
          platformChargeGbp={platformChargeGbp}
          total={total}
        />

        {!!errorMsg && !showReview && (
          <MakeOfferErrorBlock
            message={errorMsg}
            // Compose-phase retry re-runs validation and advances to the
            // review step — clearing the message alone would be a dead
            // button labelled "Retry".
            onRetry={() => {
              setErrorMsg('');
              handleReviewOffer();
            }}
            // A send refused because the counterparty is away is refused again by the same
            // request, so the recovery this block offers is the conversation.
            alternativeAction={sellerPauseLine ? {
              label: t('offers:make.action.messageSeller'),
              onPress: handleMessageSeller,
              accessibilityLabel: t('offers:make.a11y.messageSellerPaused'),
            } : undefined}
          />
        )}
      </ScrollView>

      {/* ── Review overlay ──
            Full-screen confirmation step shown before the offer is
            submitted. Displays the offer amount, the listing, and the
            seller the offer goes to, so the user can verify both sides of
            the agreement before committing. One dominant
            action (Confirm), one cancel (Back). */}
      {showReview && (
        <MakeOfferReviewSheet
          isCounterOffer={isCounterOffer}
          previousOffer={previousOffer}
          itemImageUri={itemImageUri}
          title={title}
          price={livePriceGbp}
          numericOfferGbp={numericOfferGbp}
          platformChargeGbp={platformChargeGbp}
          total={total}
          shippingPayer={listing?.shippingPayer ?? null}
          shippingMethod={listing?.shippingMethod ?? null}
          expiryHours={expiryHours}
          message={message}
          errorMsg={errorMsg}
          isSubmitting={isSubmitting}
          counterpartyHandle={counterpartyHandle}
          counterpartyStanding={counterpartyStanding}
          counterpartyPauseLine={sellerPauseLine}
          authorIsSeller={isSellerAuthored}
          onMessageSeller={handleMessageSeller}
          onDismiss={() => { if (!isSubmitting) setShowReview(false); }}
          onRetry={() => { setErrorMsg(''); void handleSendOffer(); }}
          onConfirm={handleSendOffer}
        />
      )}

      {/* ── Sticky footer ──
            Full-width CTA. In the compose phase, the button advances to
            the review step. In the review phase, the review sheet has its
            own confirm button. Per Design.md dock-geometry: single-action
            height, brand fill, full width. */}
      {!showReview && (
        <MakeOfferFooter
          isLoading={isLoading}
          isCounterOffer={isCounterOffer}
          total={total}
          numericOffer={numericOffer}
          numericOfferGbp={numericOfferGbp}
          title={title}
          isSubmitting={isSubmitting}
          isOfferBelowFloor={isOfferBelowFloor}
          isSellerPaused={isOfferBlockedBySellerPause}
          onReview={handleReviewOffer}
          onMessageSeller={handleMessageSeller}
        />
      )}
    </FlagshipScreen>
  );
}
