/**
 * MakeOfferSheet — bottom sheet for making an offer on a listing.
 *
 * Reuses the canonical `BottomSheet` shell and the server-authoritative
 * `createListingOfferOnApi` flow so expiry, accept/decline and counter
 * chains remain authoritative across devices (same source of truth as
 * `MakeOfferScreen`).
 *
 * Truthful UI (AGENTS.md):
 *   - No Smart Sell banner: the only policy endpoint (GET
 *     /smart-sell/policies) is seller-scoped — it returns the caller's
 *     own policies, so a buyer-facing sheet can never truthfully claim
 *     this listing's seller has auto-accept enabled. The legacy
 *     device-local in-memory Map source was removed entirely.
 *   - No fabricated success: the sheet calls the real offer API and only
 *     reports success when the server returns an offer entity.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppIcon } from '../../common/AppIcon';
import { IconSize } from '../../../theme/iconTokens';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  PanResponder,
  LayoutChangeEvent,
  TextInput } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../../../platform/server/queryKeys';
import { useAppTheme, type ThemeColors } from '../../../theme/ThemeContext';
import {
  Space,
  Radius,
  Stroke,
  Elevation,
  Control } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { BottomSheet } from '../../BottomSheet';
import { AppButton } from '../../ui/AppButton';
import { CachedImage } from '../../CachedImage';
import { useFormattedPrice } from '../../../hooks/useFormattedPrice';
import { useCurrencyContext } from '../../../context/CurrencyContext';
import { CURRENCIES } from '../../../constants/currencies';
import { useConnectivity } from '../../../hooks/useConnectivity';
import { useReducedMotion } from '../../../hooks/useReducedMotion';
import {
  convertGbpToDisplayAmount,
  sanitizeDecimalInput,
  calculateOfferSummaryFromDisplay } from '../../../utils/currencyAuthoringFlows';
import {
  createListingOfferOnApi,
  lookupOfferByIdempotencyKey,
  type ListingOffer } from '../../../services/listingOffersApi';
import { createStableId } from '../../../utils/createStableId';
import { useUnknownOutcomeReconciliation } from '../../../hooks/useUnknownOutcomeReconciliation';
import { haptics } from '../../../utils/haptics';

export interface MakeOfferSheetListing {
  id: string;
  title: string;
  /** Asking price in GBP. */
  price: number;
  image?: string;
}

export interface MakeOfferSheetProps {
  visible: boolean;
  onDismiss: () => void;
  listing: MakeOfferSheetListing | null;
  sellerId: string | null;
  /**
   * When the sheet is opened from an existing conversation, the created
   * offer is linked to that thread (`listing_offers.conversation_id`) so
   * the chat context bar can render the live offer badge.
   */
  conversationId?: string | null;
  /** Fired with the created offer + chat navigation payload.
   *  `conversationId` is null when the backend created the offer but did not
   *  provision a conversation — callers must not navigate to Chat in that case. */
  onSent: (payload: {
    conversationId: string | null;
    partnerUserId: string;
    focusQuery: string;
    offerPayload: {
      offerId: string;
      price: number;
      originalPrice: number;
      expiresAt: string;
      counterRound: number;
    };
  }) => void;
}

// Quick-select offer percentages of the asking price.
// Discount presets express only their exact relationship to asking price;
// they do not predict or imply the seller's acceptance behaviour.
const DISCOUNT_QUICK = [
  { discount: 10, fraction: 0.9 },
  { discount: 15, fraction: 0.85 },
  { discount: 20, fraction: 0.8 },
];
const DEFAULT_EXPIRY_HOURS = 48;

export function MakeOfferSheet({
  visible,
  onDismiss,
  listing,
  sellerId,
  conversationId,
  onSent }: MakeOfferSheetProps) {
  const { colors } = useAppTheme();
  const { formatFromFiat } = useFormattedPrice();
  const { currencyCode, fxRates } = useCurrencyContext();
  const { isOffline } = useConnectivity();
  const reducedMotion = useReducedMotion();
  const queryClient = useQueryClient();
  const currencySymbol = CURRENCIES[currencyCode].symbol;

  const [offerDisplay, setOfferDisplay] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const idempotencyKeyRef = useRef<string | null>(null);
  const isMountedRef = useRef(true);
  // Unknown-outcome reconciliation: a lost create-offer response is resolved
  // by polling the idempotency-key lookup rather than reporting a failure
  // that invites a duplicate submission (same pattern as MakeOfferScreen).
  const { reconcile } = useUnknownOutcomeReconciliation();

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const askingPriceGbp = listing?.price ?? 0;

  // Reset / seed the offer amount whenever the listing changes.
  useEffect(() => {
    if (!visible || !listing) return;
    setErrorMsg('');
    idempotencyKeyRef.current = null;
    // Default to 80% of asking — inside the sweet spot.
    const defaultGbp = askingPriceGbp * 0.8;
    const display = convertGbpToDisplayAmount(defaultGbp, currencyCode, fxRates);
    setOfferDisplay((Number.isFinite(display) ? display : defaultGbp).toFixed(2));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, listing?.id]);

  const numericOfferDisplay = parseFloat(offerDisplay) || 0;
  const {
    offerGbp: numericOfferGbp,
    platformChargeGbp,
    totalGbp } = calculateOfferSummaryFromDisplay(
    numericOfferDisplay,
    currencyCode,
    fxRates,
  );

  // Discount percentage relative to asking price.
  const discountPct = useMemo(() => {
    if (!askingPriceGbp || askingPriceGbp <= 0) return null;
    const pct = ((askingPriceGbp - numericOfferGbp) / askingPriceGbp) * 100;
    if (pct <= 0) return null;
    return Math.round(pct);
  }, [askingPriceGbp, numericOfferGbp]);

  // Normalised slider position (0–1) within [min, max].
  const minDisplay = 1; // $1 floor
  const maxDisplay = useMemo(() => {
    const gbp = convertGbpToDisplayAmount(askingPriceGbp, currencyCode, fxRates);
    return Number.isFinite(gbp) && gbp > 0 ? gbp : askingPriceGbp;
  }, [askingPriceGbp, currencyCode, fxRates]);

  const sliderFraction = useMemo(() => {
    if (maxDisplay <= minDisplay) return 0;
    return Math.max(0, Math.min(1, (numericOfferDisplay - minDisplay) / (maxDisplay - minDisplay)));
  }, [numericOfferDisplay, minDisplay, maxDisplay]);

  // ── Slider drag handling ──
  // The PanResponder is created once on first render — before the sheet
  // has laid out — so every mutable value it reads must come from refs.
  // Reading `trackMetrics`, `setOfferFromFraction` or `reducedMotion`
  // directly would freeze them at their first-render values (track width
  // === 0) and the slider could never move. Same ref pattern as
  // AIPhotoEnhancementScreen's before/after slider.
  const [trackMetrics, setTrackMetrics] = useState<{ width: number; x: number }>({ width: 0, x: Space.md });
  const trackWidthRef = useRef(0);
  const trackOffsetXRef = useRef<number>(Space.md);
  const grantFractionRef = useRef(0);
  const sliderFractionRef = useRef(0);
  sliderFractionRef.current = sliderFraction;
  const reducedMotionRef = useRef(reducedMotion);
  reducedMotionRef.current = reducedMotion;
  // null = intent undecided; true = horizontal scrub; false = let a
  // vertical scroll claim the gesture instead of dead-locking the strip.
  const horizontalIntentRef = useRef<boolean | null>(null);

  const setOfferFromFraction = useCallback(
    (fraction: number) => {
      const clamped = Math.max(0, Math.min(1, fraction));
      const value = minDisplay + clamped * (maxDisplay - minDisplay);
      setOfferDisplay(value.toFixed(2));
      if (errorMsg) setErrorMsg('');
    },
    [minDisplay, maxDisplay, errorMsg],
  );
  const setOfferFromFractionRef = useRef(setOfferFromFraction);
  setOfferFromFractionRef.current = setOfferFromFraction;

  const handleTrackLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, x } = e.nativeEvent.layout;
    trackWidthRef.current = width;
    trackOffsetXRef.current = x;
    setTrackMetrics({ width, x });
  }, []);

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (e) => {
        const width = trackWidthRef.current;
        if (width <= 0) return;
        horizontalIntentRef.current = null;
        // Tap-to-seek: a press anywhere on the track jumps the offer to
        // that point; a press on the thumb resolves to the current
        // fraction, so drags stay anchored to where they started.
        const fraction = Math.max(
          0,
          Math.min(1, (e.nativeEvent.locationX - trackOffsetXRef.current) / width),
        );
        grantFractionRef.current = fraction;
        setOfferFromFractionRef.current(fraction);
        if (!reducedMotionRef.current) haptics.tap();
      },
      onPanResponderMove: (_e, gesture) => {
        const width = trackWidthRef.current;
        if (width <= 0) return;
        if (horizontalIntentRef.current === null) {
          if (Math.abs(gesture.dx) < 4 && Math.abs(gesture.dy) < 4) return;
          horizontalIntentRef.current = Math.abs(gesture.dx) >= Math.abs(gesture.dy);
        }
        if (!horizontalIntentRef.current) return;
        setOfferFromFractionRef.current(grantFractionRef.current + gesture.dx / width);
      },
      onPanResponderRelease: () => {
        horizontalIntentRef.current = null;
        if (!reducedMotionRef.current) haptics.tap();
      },
      // Only hold the responder once the gesture is clearly a horizontal
      // scrub — otherwise a vertical pull on the strip should be able to
      // scroll the sheet content.
      onPanResponderTerminationRequest: () => horizontalIntentRef.current !== true,
      onPanResponderTerminate: () => {
        horizontalIntentRef.current = null;
      } }),
  ).current;

  const applyQuickPercentage = useCallback(
    (percentage: number) => {
      const gbp = askingPriceGbp * percentage;
      const display = convertGbpToDisplayAmount(gbp, currencyCode, fxRates);
      setOfferDisplay((Number.isFinite(display) ? display : gbp).toFixed(2));
      if (errorMsg) setErrorMsg('');
      haptics.tap();
    },
    [askingPriceGbp, currencyCode, fxRates, errorMsg],
  );

  const handleOfferTextChange = useCallback(
    (value: string) => {
      setOfferDisplay(sanitizeDecimalInput(value));
      if (errorMsg) setErrorMsg('');
    },
    [errorMsg],
  );

  const accessibilityIncrement = useCallback(() => {
    setOfferFromFraction(sliderFraction + 0.05);
  }, [sliderFraction, setOfferFromFraction]);

  const accessibilityDecrement = useCallback(() => {
    setOfferFromFraction(sliderFraction - 0.05);
  }, [sliderFraction, setOfferFromFraction]);

  const handleSendOffer = useCallback(async () => {
    if (!listing) return;
    if (!numericOfferDisplay || !Number.isFinite(numericOfferGbp) || numericOfferGbp <= 0) {
      setErrorMsg('Enter a valid offer amount.');
      return;
    }
    if (numericOfferGbp > askingPriceGbp * 2) {
      setErrorMsg('Offer seems too high. Review the amount.');
      return;
    }
    if (!sellerId) {
      setErrorMsg('Could not load seller info. Try again.');
      return;
    }

    setIsSubmitting(true);
    try {
      if (!idempotencyKeyRef.current) {
        idempotencyKeyRef.current = createStableId('offer');
      }
      const offer = await createListingOfferOnApi({
        listingId: listing.id,
        offerPriceGbp: numericOfferGbp,
        expiryHours: DEFAULT_EXPIRY_HOURS,
        conversationId: conversationId ?? undefined,
        idempotencyKey: idempotencyKeyRef.current,
        metadata: {
          originalPriceGbp: askingPriceGbp,
          source: 'detail_sheet' } });

      // The listing's active-offer count changed — the sheet sits over the
      // mounted detail screen (no focus event fires on dismiss), so
      // invalidate the cached detail directly rather than relying on a
      // focus refetch.
      void queryClient.invalidateQueries({ queryKey: queryKeys.listing.detail(listing.id) });

      const focusQuery = `Offer: ${formatFromFiat(numericOfferGbp, 'GBP')} for ${listing.title}. Valid for ${DEFAULT_EXPIRY_HOURS}h.`;
      onSent({
        // Use the real conversation ID from the API response — never fabricate
        // an ID (§11). Null means the backend created the offer but did not
        // provision a conversation; callers must not navigate to Chat then.
        conversationId: offer.conversationId,
        partnerUserId: sellerId,
        focusQuery,
        offerPayload: {
          offerId: offer.id,
          price: numericOfferGbp,
          originalPrice: askingPriceGbp,
          expiresAt: offer.expiresAt,
          counterRound: offer.counterRound } });
      onDismiss();
    } catch (err) {
      const isNetworkError =
        isOffline || (err instanceof Error && /network|fetch|timeout/i.test(err.message));

      if (isNetworkError && idempotencyKeyRef.current) {
        // Lost response during offer submission — the server may have
        // committed. Poll for the authoritative status instead of telling
        // the user the offer failed (which invites an unsafe retry).
        setErrorMsg('Checking whether your offer was placed…');
        const idempotencyKey = idempotencyKeyRef.current;
        const partnerUserId = sellerId;
        const result = await reconcile<ListingOffer>({
          lookup: () => lookupOfferByIdempotencyKey(idempotencyKey),
          onAcknowledged: (offer) => {
            idempotencyKeyRef.current = null;
            void queryClient.invalidateQueries({ queryKey: queryKeys.listing.detail(listing.id) });
            const focusQuery = `Offer: ${formatFromFiat(numericOfferGbp, 'GBP')} for ${listing.title}. Valid for ${DEFAULT_EXPIRY_HOURS}h.`;
            onSent({
              conversationId: offer.conversationId,
              partnerUserId,
              focusQuery,
              offerPayload: {
                offerId: offer.id,
                price: numericOfferGbp,
                originalPrice: askingPriceGbp,
                expiresAt: offer.expiresAt,
                counterRound: offer.counterRound } });
            onDismiss();
          },
          onSafeToRetry: () => {
            idempotencyKeyRef.current = null;
            setErrorMsg('No offer was created. You can safely try again.');
          },
          onUnresolved: () => {
            setErrorMsg('We could not confirm your offer. Check your offer history before trying again.');
          },
          shouldContinue: () => isMountedRef.current });
        if (result.outcome === 'acknowledged' || result.outcome === 'safe_to_retry' || result.outcome === 'unresolved') {
          return;
        }
      }

      const message = isNetworkError
        ? 'You appear to be offline. Check your connection and try again.'
        : err instanceof Error
          ? err.message
          : 'Could not submit offer.';
      setErrorMsg(message);
    } finally {
      setIsSubmitting(false);
    }
  }, [
    listing,
    numericOfferDisplay,
    numericOfferGbp,
    askingPriceGbp,
    sellerId,
    conversationId,
    formatFromFiat,
    onSent,
    onDismiss,
    isOffline,
    queryClient,
    reconcile,
  ]);

  if (!listing) return null;

  const askingDisplay = formatFromFiat(askingPriceGbp, 'GBP', { displayMode: 'fiat' });
  const offerDisplayFormatted = formatFromFiat(numericOfferGbp, 'GBP', { displayMode: 'fiat' });

  return (
    <BottomSheet visible={visible} onDismiss={onDismiss} snapPoint={0.78}>
      <View style={styles.header}>
        <View style={styles.headerTextWrap}>
          <Text style={[styles.title, { color: colors.textPrimary }]}>Make an Offer</Text>
          <Text style={[styles.subtitle, { color: colors.textMuted }]}>Asking {askingDisplay}</Text>
        </View>
        <Pressable
          onPress={onDismiss}
          style={({ pressed }) => [styles.closeTarget, pressed && { opacity: 0.5 }]}
          accessibilityLabel="Close make an offer"
          accessibilityRole="button"
          accessibilityHint="Dismisses the offer sheet"
        >
          <AppIcon
            name="close"
            size={IconSize.standard}
            color={colors.textSecondary}
            decorative
          />
        </Pressable>
      </View>

      {/* Listing summary row */}
      <View style={[styles.listingRow, { borderBottomColor: colors.borderSubtle }]}>
        {listing.image ? (
          <CachedImage uri={listing.image} style={styles.listingImage} contentFit="cover" />
        ) : (
          <View style={[styles.listingImage, { backgroundColor: colors.surfaceAlt }]} />
        )}
        <View style={styles.listingText}>
          <Text style={[styles.listingTitle, { color: colors.textPrimary }]} numberOfLines={2}>
            {listing.title}
          </Text>
          <Text style={[styles.listingPrice, { color: colors.textSecondary }]} numberOfLines={1}>
            {askingDisplay}
          </Text>
        </View>
      </View>

      {/* Offer amount readout */}
      <View style={styles.amountWrap}>
        <Text
          style={[styles.amountValue, { color: colors.textPrimary }]}
          accessibilityLabel={`Your offer ${offerDisplayFormatted}${discountPct ? `, ${discountPct} percent below asking` : ''}`}
          accessibilityHint="The offer amount you are about to send"
        >
          {offerDisplayFormatted}
        </Text>
        {discountPct ? (
          <View style={[styles.discountChip, { backgroundColor: colors.successSubtle }]}>
            <Text style={[styles.discountChipText, { color: colors.successText }]}>
              -{discountPct}%
            </Text>
          </View>
        ) : null}
      </View>

      {/* Offer amount slider — the responder lives on the 44pt wrap so the
          whole strip is draggable/seekable, not just the 24pt thumb. */}
      <View
        style={styles.sliderWrap}
        {...panResponder.panHandlers}
        accessibilityRole="adjustable"
        accessibilityLabel="Offer amount slider"
        accessibilityHint="Drag to adjust your offer amount"
        accessibilityValue={{
          min: minDisplay,
          max: maxDisplay,
          now: numericOfferDisplay,
          text: offerDisplayFormatted }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => {
          if (e.nativeEvent.actionName === 'increment') accessibilityIncrement();
          else if (e.nativeEvent.actionName === 'decrement') accessibilityDecrement();
        }}
      >
        <View
          style={[styles.track, { backgroundColor: colors.surfaceAlt }]}
          onLayout={handleTrackLayout}
        >
          {/* Filled portion */}
          <View
            style={[
              styles.trackFill,
              {
                width: `${sliderFraction * 100}%`,
                backgroundColor: colors.brand },
            ]}
          />
        </View>
        {/* Thumb — centre tracks the fraction along the measured track,
            not the padded wrap (percentage-of-wrap left the thumb ~16pt
            off the track ends). */}
        <View
          style={[
            styles.thumb,
            {
              left: trackMetrics.x + sliderFraction * trackMetrics.width,
              backgroundColor: colors.brand,
              borderColor: colors.surface },
          ]}
        />
      </View>

      {/* Neutral control guidance; no fabricated acceptance signal. */}
      <View style={styles.sweetSpotCaption}>
        <AppIcon
          name="options-outline"
          size={IconSize.xs}
          color={colors.textMuted}
          decorative
        />
        <Text style={[styles.sweetSpotText, { color: colors.textMuted }]}>
          Adjust the slider or enter an exact amount
        </Text>
      </View>

      {/* Discount quick-select chips (-10%, -15%, -20%) */}
      <View style={styles.discountChipsRow}>
        {DISCOUNT_QUICK.map((entry) => {
          const isSelected = Math.abs(numericOfferGbp - askingPriceGbp * entry.fraction) < 0.01;
          return (
            <Pressable
              key={entry.discount}
              onPress={() => applyQuickPercentage(entry.fraction)}
              style={({ pressed }) => [
                styles.chip,
                {
                  backgroundColor: isSelected ? colors.brand : colors.surfaceAlt,
                  borderColor: isSelected ? colors.brand : colors.borderSubtle },
                pressed && styles.chipPressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel={`Offer ${entry.discount} percent below asking price`}
              accessibilityHint={`Sets your offer to ${formatFromFiat(askingPriceGbp * entry.fraction, 'GBP', { displayMode: 'fiat' })}`}
              accessibilityState={{ selected: isSelected }}
            >
              <Text
                style={[
                  styles.chipText,
                  { color: isSelected ? colors.textInverse : colors.textPrimary },
                ]}
              >
                -{entry.discount}%
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Manual entry */}
      <View
        style={[styles.manualWrap, { borderColor: colors.border, backgroundColor: colors.input }]}
      >
        <Text style={[styles.manualPrefix, { color: colors.textSecondary }]}>{currencySymbol}</Text>
        <TextInput
          style={[styles.manualInput, { color: colors.textPrimary }]}
          value={offerDisplay}
          onChangeText={handleOfferTextChange}
          placeholder="0.00"
          placeholderTextColor={colors.textMuted}
          keyboardType="decimal-pad"
          accessibilityLabel="Offer amount"
          accessibilityHint="Enter your offer amount"
          returnKeyType="done"
        />
      </View>

      {/* Error message */}
      {errorMsg ? (
        <View
          style={styles.errorRow}
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
        >
          <AppIcon
            name="alert-circle-outline"
            size={IconSize.sm}
            color={colors.dangerText}
            decorative
          />
          <Text style={[styles.errorText, { color: colors.dangerText }]}>{errorMsg}</Text>
        </View>
      ) : null}

      {/* Offer expiration notice */}
      <View style={styles.expiryRow}>
        <AppIcon
          name="time-outline"
          size={IconSize.xs}
          color={colors.textMuted}
          decorative
        />
        <Text style={[styles.expiryText, { color: colors.textMuted }]}>
          Offer expires in {DEFAULT_EXPIRY_HOURS} hours
        </Text>
      </View>

      {/* Binding disclosure — matches MakeOfferScreen's Summary math
          (offer + platform charge = total). One quiet muted line, no badge:
          the offer is a commitment, and the total is the truth. */}
      {numericOfferGbp > 0 ? (
        <Text style={[styles.bindingText, { color: colors.textMuted }]}>
          If the seller accepts, you'll be charged{' '}
          {formatFromFiat(totalGbp, 'GBP', { displayMode: 'fiat' })}
          {' — includes the '}
          {formatFromFiat(platformChargeGbp, 'GBP', { displayMode: 'fiat' })}
          {' platform charge.'}
        </Text>
      ) : null}

      {/* Send offer */}
      <AppButton
        title={isSubmitting ? 'Sending…' : 'Send Offer'}
        onPress={handleSendOffer}
        loading={isSubmitting}
        disabled={isSubmitting || isOffline}
        variant="primary"
        size="lg"
        style={styles.sendButton}
        accessibilityLabel="Send offer to seller"
        accessibilityHint="Submits your offer and opens chat with the seller"
      />
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingLeft: Space.md,
    paddingRight: Space.xs,
    paddingVertical: Space.sm,
    minHeight: Control.row + Space.sm },
  headerTextWrap: {
    flex: 1,
    gap: Space.xs / 2 },
  title: {
    fontSize: TypographyV2.sectionTitle.size,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
    fontFamily: TypographyV2.sectionTitle.fontFamily },
  subtitle: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily },
  closeTarget: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center' },
  listingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth },
  listingImage: {
    width: 44,
    height: 44,
    borderRadius: Radius.md },
  listingText: {
    flex: 1,
    gap: Space.xs / 2 },
  listingTitle: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily },
  listingPrice: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'] },
  amountWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.sm,
    paddingTop: Space.md,
    paddingHorizontal: Space.md },
  amountValue: {
    fontSize: TypographyV2.priceHero.size,
    lineHeight: TypographyV2.priceHero.lineHeight,
    fontFamily: TypographyV2.priceHero.fontFamily,
    letterSpacing: TypographyV2.priceHero.letterSpacing,
    fontVariant: ['tabular-nums'] },
  discountChip: {
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs / 2 + 1,
    borderRadius: Radius.md },
  discountChipText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'] },
  sliderWrap: {
    position: 'relative',
    height: 44,
    justifyContent: 'center',
    paddingHorizontal: Space.md,
    marginTop: Space.sm },
  track: {
    height: 8,
    borderRadius: Radius.full,
    overflow: 'hidden',
    position: 'relative' },
  trackFill: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    borderRadius: Radius.full },
  thumb: {
    position: 'absolute',
    width: 24,
    height: 24,
    borderRadius: Radius.full,
    borderWidth: Stroke.standard,
    marginLeft: -12,
    top: 10,
    ...Elevation.subtle },
  sweetSpotCaption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.md,
    paddingVertical: Space.xs },
  sweetSpotText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    flex: 1 },
  discountChipsRow: {
    flexDirection: 'row',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingTop: Space.sm },
  expiryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.md,
    paddingTop: Space.sm,
    paddingBottom: Space.xs },
  expiryText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily },
  bindingText: {
    fontSize: TypographyV2.metaCopy.size,
    lineHeight: TypographyV2.metaCopy.lineHeight,
    fontFamily: TypographyV2.metaCopy.fontFamily,
    paddingHorizontal: Space.md,
    paddingTop: Space.xs,
    fontVariant: ['tabular-nums'] },
  chip: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Space.sm,
    borderRadius: Radius.lg,
    borderWidth: Stroke.standard,
    minHeight: 44 },
  chipPressed: {
    opacity: 0.85,
    transform: [{ scale: 0.97 }] },
  chipText: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    fontVariant: ['tabular-nums'] },
  manualWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: Space.md,
    marginTop: Space.md,
    paddingHorizontal: Space.md,
    borderRadius: Radius.xl,
    borderWidth: Stroke.standard,
    minHeight: Control.row + Space.xs },
  manualPrefix: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    marginRight: Space.xs },
  manualInput: {
    flex: 1,
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    paddingVertical: Space.sm,
    fontVariant: ['tabular-nums'] },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.md,
    paddingTop: Space.sm },
  errorText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily },
  sendButton: {
    marginHorizontal: Space.md,
    marginTop: Space.md } });
