/**
 * MakeOfferSheet — bottom sheet for making an offer on a listing.
 *
 * Reuses the canonical `BottomSheet` shell and the server-authoritative
 * `createListingOfferOnApi` flow so expiry, accept/decline and counter
 * chains remain authoritative across devices (same source of truth as
 * `MakeOfferScreen`).
 *
 * Anatomy (com.ebay.mobile 6.277.0.3, aapt2-decoded resource tables this
 * session: `best_offer_make_offer_experience`, `best_offer_field_text_size`,
 * `best_offer_field_currency_text_size`, `best_offer_item_card`,
 * `best_offer_label_value`). The sheet is one scrolling form — headline at a
 * 32dp gutter and 48dp top inset, the item card, an oversized amount field
 * whose currency mark is a separate fixed 24sp glyph, the converted-price
 * line, notices, then the primary CTA at a 16dp gutter and 8dp above it.
 * The compose CTA opens a review state; the review keeps its primary +
 * secondary + legal footer fixed while the content above it scrolls. The
 * reference's 52sp amount has no counterpart in this type ladder —
 * `priceEntry` (46/56/600) publishes eBay's own 46sp ceiling rung as the
 * money-entry role and stands in for it. See `OFFER_AMOUNT_ROLE` below.
 *
 * Truthful UI (AGENTS.md):
 *   - No Smart Sell banner: the only policy endpoint (GET
 *     /smart-sell/policies) is seller-scoped — it returns the caller's
 *     own policies, so a buyer-facing sheet can never truthfully claim
 *     this listing's seller has auto-accept enabled. The legacy
 *     device-local in-memory Map source was removed entirely.
 *   - No fabricated success: the sheet calls the real offer API and only
 *     reports success when the server returns an offer entity.
 *   - No quantity control: the create-offer wire (CreateListingOfferInput)
 *     carries no quantity — these are unique second-hand listings, so a
 *     control for it would change nothing and the sheet does not render one.
 *   - The optional note rides the same wire: `createOfferSchema` accepts
 *     `message` (backend/api/src/routes/listingOffers.ts), which the route
 *     stores on the offer row's metadata.offerMessage and the Offers row
 *     reads back (readOfferMessage). The sheet composes it with the full
 *     composer's own primitive (MakeOfferMessageSection) — one capability
 *     set, two surfaces — and the review quotes it back before the send.
 *   - The review footer's legal line states what the backend does: accepting
 *     an offer creates an order plus a checkout reservation
 *     (backend/api/src/lib/offerAcceptance.ts), so sending is not binding and
 *     nothing is charged until checkout.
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
import { useAppTheme } from '../../../theme/ThemeContext';
import { Control, Elevation, Radius, Space, Stroke } from '../../../theme/designTokens';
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
  offerBelowFloorFromError,
  sellerAwayFromError,
} from '../../../services/listingOffersApi';
import { useListingOfferAttempt } from '../../../hooks/offers/useListingOfferAttempt';
import type { OfferAttemptResult } from '../../../services/listingOfferAttempt';
import { OfferAttemptRecovery } from '../../offers/OfferAttemptRecovery';
import { formatShortDate } from '../../../utils/dateFormat';
import { offerShippingNote } from '../../../utils/checkoutFlow';
import { haptics } from '../../../utils/haptics';
import { MakeOfferExplainerCard } from '../../ui/MakeOfferExplainerCard';
import { MakeOfferMessageSection } from '../../offers/MakeOfferMessageSection';
// Side-effect import: initializes i18next so namespaced copy resolves even
// when the component renders outside the app bootstrap (tests, sheets).
import '../../../i18n/i18n';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

export interface MakeOfferSheetListing {
  id: string;
  title: string;
  /** Asking price in GBP. */
  price: number;
  image?: string;
  /** Seller-declared offer floor in GBP — absent/null when the listing has
   *  none; the explainer states it only when it is a real declared fact. */
  offerFloorGbp?: number | null;
  /** Who pays shipping on this listing — the shipping-delta line under the
   *  amount field states the fact only when the record carries it. */
  shippingPayer?: string | null;
  shippingMethod?: string | null;
}

export interface MakeOfferSheetProps {
  visible: boolean;
  onDismiss: () => void;
  listing: MakeOfferSheetListing | null;
  canSubmitOffer?: boolean;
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

// ── eBay make-offer anatomy — named, not guessed ────────────────────
// Source: com.ebay.mobile 6.277.0.3, aapt2-decoded `resources.arsc` this
// session (`best_offer_make_offer_experience`, `best_offer_field_text_size`,
// `best_offer_field_currency_text_size`, `best_offer_item_card`,
// `best_offer_label_value`).
//
// The reference paints the amount at 52sp above its own 46sp ceiling
// (EBAY-004 Giant3 / EBAY-009). `priceEntry` (46/56/600, tabular figures)
// publishes that ceiling rung as the money-entry role — the documented
// stand-in for 52sp, not a claim that a 52sp role exists here. Weight follows
// the money-display band (wave 90): SemiBold against the curve's tracking.
const OFFER_AMOUNT_ROLE = TypographyV2.priceEntry;
// `best_offer_field_currency_text_size` = 24sp. The mark is its own Text with
// its own role, so it never scales with the amount beside it; 24 is this
// ladder's `screenTitle` step.
const OFFER_CURRENCY_ROLE = TypographyV2.screenTitle;
// `best_offer_field_max_length` — the reference caps the entered amount at 14
// characters. `sanitizeDecimalInput` still owns what may be typed.
const OFFER_AMOUNT_MAX_CHARS = 14;
// `best_offer_item_card`: min height 120dp, an 88dp thumbnail at a 16dp
// gutter, and a title that ellipsizes at three lines.
const OFFER_ITEM_CARD_MIN_HEIGHT = 120;
const OFFER_ITEM_THUMB_SIZE = 88;
// `best_offer_label_value`: the 40/60 label:value split, i.e. weights 4:6.
const OFFER_ROW_LABEL_WEIGHT = 4;
const OFFER_ROW_VALUE_WEIGHT = 6;

type MakeOfferStep = 'compose' | 'review';

/**
 * The sheet's headline band: Title1 at the reference's 32dp gutter and 48dp
 * top inset (the sheet body already contributes its own 16dp gutter). The
 * close action stays a 44pt target at the top right.
 */
function OfferHeadline({
  title,
  subtitle,
  onClose,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
}) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('commerce');
  return (
    <View style={styles.headlineRow}>
      <View style={styles.headlineText}>
        <Text
          style={[styles.headline, { color: colors.textPrimary }]}
          accessibilityRole="header"
        >
          {title}
        </Text>
        {subtitle ? (
          <Text style={[styles.headlineSubtitle, { color: colors.textMuted }]}>{subtitle}</Text>
        ) : null}
      </View>
      <Pressable
        onPress={onClose}
        style={({ pressed }) => [styles.closeTarget, pressed && { opacity: 0.5 }]}
        accessibilityLabel={t('offerSheet.a11y.close')}
        accessibilityRole="button"
        accessibilityHint={t('offerSheet.a11y.closeHint')}
      >
        <AppIcon name="close" size={IconSize.standard} color={colors.textSecondary} decorative />
      </Pressable>
    </View>
  );
}

/**
 * Item card per `best_offer_item_card`: 120dp minimum, 88dp thumbnail, a
 * three-line title that ellipsizes, and the listed price beneath it. Flat —
 * no card surface — because the sheet's body is already the canvas.
 */
function OfferItemCard({
  title,
  image,
  askingDisplay,
}: {
  title: string;
  image?: string;
  askingDisplay: string;
}) {
  const { colors } = useAppTheme();
  return (
    <View style={styles.itemCard}>
      {image ? (
        <CachedImage uri={image} style={styles.itemThumb} contentFit="cover" />
      ) : (
        <View style={[styles.itemThumb, { backgroundColor: colors.surfaceAlt }]} />
      )}
      <View style={styles.itemCardText}>
        <Text style={[styles.itemTitle, { color: colors.textPrimary }]} numberOfLines={3}>
          {title}
        </Text>
        <Text style={[styles.itemPrice, { color: colors.textSecondary }]} numberOfLines={1}>
          {askingDisplay}
        </Text>
      </View>
    </View>
  );
}

/**
 * A Notice banner — the one grammar for state messaging on this sheet. A
 * failure is not coloured inline text: it is an icon + message on a subtle
 * danger surface, announced as an alert.
 */
function OfferNotice({ message }: { message: string }) {
  const { colors } = useAppTheme();
  return (
    <View
      style={[
        styles.notice,
        { backgroundColor: colors.dangerSubtle, borderColor: colors.dangerBorder },
      ]}
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
    >
      <AppIcon
        name="alert-circle-outline"
        size={IconSize.sm}
        color={colors.dangerText}
        decorative
      />
      <Text style={[styles.noticeText, { color: colors.dangerText }]}>{message}</Text>
    </View>
  );
}

export function MakeOfferSheet({
  visible,
  onDismiss,
  listing,
  canSubmitOffer = true,
  sellerId,
  conversationId,
  onSent }: MakeOfferSheetProps) {
  const { colors } = useAppTheme();
  const { formatFromFiat } = useFormattedPrice();
  const { t } = useAppTranslation('commerce');
  const { currencyCode, fxRates } = useCurrencyContext();
  const { isOffline } = useConnectivity();
  const reducedMotion = useReducedMotion();
  const queryClient = useQueryClient();
  const currencySymbol = CURRENCIES[currencyCode].symbol;

  const [offerDisplay, setOfferDisplay] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [step, setStep] = useState<MakeOfferStep>('compose');
  const [refusedFloor, setRefusedFloor] = useState<number | null>(null);
  const [pauseMessage, setPauseMessage] = useState<string | null>(null);
  // The optional note the buyer attaches to this offer — composed with the
  // full composer's own primitive and sent on the create call as `message`
  // (stored server-side as metadata.offerMessage; the Offers row reads it
  // back). Optional by construction: an empty field attaches no message and
  // the server stores nothing.
  const [message, setMessage] = useState('');
  const attempt = useListingOfferAttempt(listing?.id ?? '');
  const isSubmitting = attempt.isWorking;
  const canPresent = useRef(false);
  canPresent.current = visible;
  const offerFloorGbp = refusedFloor ?? listing?.offerFloorGbp;
  const askingPriceGbp = listing?.price ?? 0;

  // Reset / seed the offer amount whenever the listing changes.
  useEffect(() => {
    if (!visible || !listing) return;
    setErrorMsg('');
    setStep('compose');
    setRefusedFloor(null);
    setPauseMessage(null);
    setMessage('');
    const defaultGbp = Math.max(askingPriceGbp * 0.8, listing.offerFloorGbp ?? 0);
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

  // The same rules the submit path has always enforced, read once for the
  // compose → review transition. `handleSendOffer` keeps its own checks so a
  // reviewer who somehow reaches confirm with stale state is still stopped.
  const validateOffer = useCallback((): string | null => {
    if (!canSubmitOffer) return t('offers:make.recovery.listingClosed', { defaultValue: 'This listing is not accepting offers now.' });
    if (!numericOfferDisplay || !Number.isFinite(numericOfferGbp) || numericOfferGbp <= 0) {
      return t('offerSheet.errors.invalid');
    }
    if (numericOfferGbp > askingPriceGbp * 2) {
      return t('offerSheet.errors.tooHigh');
    }
    if (!sellerId) return t('offerSheet.errors.noSeller');
    if (pauseMessage) return pauseMessage;
    if (offerFloorGbp != null && numericOfferGbp < offerFloorGbp) {
      return t('offerSheet.errors.belowFloor', {
        defaultValue: 'The seller’s minimum offer is {{amount}}.',
        amount: formatFromFiat(offerFloorGbp, 'GBP'),
      });
    }
    return null;
  }, [canSubmitOffer, numericOfferDisplay, numericOfferGbp, askingPriceGbp, sellerId, pauseMessage, offerFloorGbp, formatFromFiat, t]);

  const handleReviewOffer = useCallback(() => {
    const validationError = validateOffer();
    if (validationError) {
      setErrorMsg(validationError);
      return;
    }
    setErrorMsg('');
    setStep('review');
    haptics.tap();
  }, [validateOffer]);

  // Back is a state change, not a reset: the typed amount, the idempotency
  // key and any reconciliation state stay exactly as the buyer left them.
  const handleBackToCompose = useCallback(() => {
    if (isSubmitting) return;
    setErrorMsg('');
    setStep('compose');
    haptics.tap();
  }, [isSubmitting]);

  const presentResult = (result: OfferAttemptResult | undefined) => {
    if (!result || !listing || !canPresent.current) return;
    if (result.status === 'confirmed') {
      const { offer, expiryHours } = result;
      void queryClient.invalidateQueries({ queryKey: queryKeys.listing.detail(listing.id) });
      onSent({
        conversationId: offer.conversationId,
        partnerUserId: offer.sellerId,
        focusQuery: t('offerSheet.focusQuery', {
          amount: formatFromFiat(offer.offerPriceGbp, 'GBP'), title: listing.title, hours: expiryHours,
        }),
        offerPayload: {
          offerId: offer.id,
          price: offer.offerPriceGbp,
          originalPrice: offer.originalPriceGbp,
          expiresAt: offer.expiresAt,
          counterRound: offer.counterRound,
        },
      });
      attempt.acknowledge(result);
      onDismiss();
      return;
    }
    if (result.status === 'store_unavailable') {
      setErrorMsg(t('offerSheet.errors.recoveryUnavailable', {
        defaultValue: 'Offer recovery is unavailable. Check your offers before trying again.',
      }));
      return;
    }
    if (result.status !== 'rejected') return;
    const belowFloor = offerBelowFloorFromError(result.error);
    if (belowFloor) {
      setRefusedFloor(belowFloor.floorPriceGbp);
      setStep('compose');
      setErrorMsg(belowFloor.floorPriceGbp == null
        ? t('offers:make.error.belowFloor')
        : t('offerSheet.errors.belowFloor', {
            defaultValue: 'The seller’s minimum offer is {{amount}}.',
            amount: formatFromFiat(belowFloor.floorPriceGbp, 'GBP'),
          }));
      return;
    }
    const away = sellerAwayFromError(result.error);
    if (away) {
      const message = away.awayMessage || (away.awayUntil
        ? t('common:awayMode.dossierPausedWithDate', { date: formatShortDate(away.awayUntil) })
        : t('common:awayMode.dossierPausedNoDate'));
      void queryClient.invalidateQueries({ queryKey: queryKeys.listing.detail(listing.id) });
      setPauseMessage(message);
      setStep('compose');
      setErrorMsg(message);
      return;
    }
    setErrorMsg(t(isOffline ? 'offerSheet.errors.offline' : 'offerSheet.errors.submit'));
  };

  const handleSendOffer = async () => {
    const error = validateOffer();
    if (error) {
      setErrorMsg(error);
      return;
    }
    setErrorMsg('');
    presentResult(await attempt.submit({
      offerPriceGbp: numericOfferGbp,
      expiryHours: DEFAULT_EXPIRY_HOURS,
      conversationId: conversationId ?? undefined,
      originalPriceGbp: askingPriceGbp,
      source: 'detail_sheet',
      // An empty/whitespace note is not sent — the server's min(1) rule
      // would otherwise reject it, and "no note" is a different fact from
      // "an empty note". Trimmed to what the author actually wrote; the
      // attempt keeps it so an idempotent replay re-sends the identical note.
      message: message.trim() || undefined,
    }));
  };

  if (!listing) return null;

  const askingDisplay = formatFromFiat(askingPriceGbp, 'GBP', { displayMode: 'fiat' });
  const offerDisplayFormatted = formatFromFiat(numericOfferGbp, 'GBP', { displayMode: 'fiat' });
  const platformChargeDisplay = formatFromFiat(platformChargeGbp, 'GBP', { displayMode: 'fiat' });
  const totalDisplay = formatFromFiat(totalGbp, 'GBP', { displayMode: 'fiat' });
  // DEP-035/038: the shipping-delta line sits under the amount field so the
  // buyer sees the total-cost implication before the CTA — the same fact the
  // PDP dock and purchase sheet state, resolved by the shared helper. Null
  // when the listing record carries neither payer nor method: no claim.
  const shippingNote = offerShippingNote(listing.shippingPayer, listing.shippingMethod);
  const shippingLine = shippingNote ? (
    <View style={styles.shippingRow}>
      <AppIcon name="cube-outline" size={IconSize.xs} color={colors.textMuted} decorative />
      <Text style={[styles.shippingText, { color: colors.textMuted }]}>{shippingNote}</Text>
    </View>
  ) : null;

  const composeContent = (
    <View style={styles.sheetContent}>
      <OfferHeadline
        title={t('offerSheet.compose.title')}
        onClose={onDismiss}
      />

      <OfferItemCard title={listing.title} image={listing.image} askingDisplay={askingDisplay} />

      {/* Oversized amount entry — `best_offer_field_text_size` makes the amount
          the dominant element. The currency mark is its own 24sp Text, so it
          never scales with the amount, and the field caps at 14 characters. */}
      <View style={styles.priceSection}>
        <View
          style={[styles.priceField, { borderBottomColor: colors.borderInteractive }]}
        >
          <Text style={[styles.currencyMark, { color: colors.textSecondary }]} accessible={false}>
            {currencySymbol}
          </Text>
          <TextInput
            style={[styles.priceInput, { color: colors.textPrimary }]}
            value={offerDisplay}
            onChangeText={handleOfferTextChange}
            placeholder="0.00"
            placeholderTextColor={colors.textMuted}
            keyboardType="decimal-pad"
            returnKeyType="done"
            maxLength={OFFER_AMOUNT_MAX_CHARS}
            accessibilityLabel={t('offerSheet.field.a11y')}
            accessibilityHint={t('offerSheet.field.a11yHint')}
          />
        </View>

        {/* Converted-price line (Body1Secondary): the GBP amount the entered
            display-currency offer resolves to, plus the discount readout. The
            text is its own label — the amount field above carries the input's
            accessible name. */}
        <Text style={[styles.convertedPrice, { color: colors.textSecondary }]}>
          {offerDisplayFormatted}
          {discountPct ? ` · ${t('offerSheet.review.belowAsking', { percent: discountPct })}` : ''}
        </Text>
        {shippingLine}
      </View>

      <MakeOfferExplainerCard offerFloorGbp={offerFloorGbp ?? null} expiryHours={DEFAULT_EXPIRY_HOURS} />

      {/* Offer amount slider — the responder lives on the 44pt wrap so the
          whole strip is draggable/seekable, not just the 24pt thumb. */}
      <View
        style={styles.sliderWrap}
        {...panResponder.panHandlers}
        accessibilityRole="adjustable"
        accessibilityLabel={t('offerSheet.slider.a11y')}
        accessibilityHint={t('offerSheet.slider.a11yHint')}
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
          {t('offerSheet.slider.caption')}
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
              accessibilityLabel={t('offerSheet.chip.a11y', { percent: entry.discount })}
              accessibilityHint={t('offerSheet.chip.a11yHint', { price: formatFromFiat(askingPriceGbp * entry.fraction, 'GBP', { displayMode: 'fiat' }) })}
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

      {/* The optional note that travels with the offer — the full composer's
          own primitive (one capability set, two surfaces), seated at the
          sheet's 16dp gutter like every other section. It is part of the
          offer record, not a chat message sent beside it: the create call
          carries it, the server stores it as metadata.offerMessage, and
          the Offers row quotes it back as the author's words. */}
      <View style={styles.messageSectionWrap}>
        <MakeOfferMessageSection value={message} onChange={setMessage} />
      </View>

      {/* State messaging is a Notice banner, never coloured inline text. */}
      {pauseMessage || errorMsg ? <OfferNotice message={pauseMessage ?? errorMsg} /> : null}

      {/* Offer expiration notice */}
      <View style={styles.expiryRow}>
        <AppIcon
          name="time-outline"
          size={IconSize.xs}
          color={colors.textMuted}
          decorative
        />
        <Text style={[styles.expiryText, { color: colors.textMuted }]}>
          {t('offerSheet.expiry', { hours: DEFAULT_EXPIRY_HOURS })}
        </Text>
      </View>

      {/* Fee disclosure — matches MakeOfferScreen's Summary math (offer +
          platform charge = total). One quiet muted line, no badge. It states
          the total rather than claiming a charge on acceptance: accepting an
          offer creates an order plus a checkout reservation
          (offerAcceptance.ts), so money moves at checkout, not on accept. */}
      {numericOfferGbp > 0 ? (
        <Text style={[styles.bindingText, { color: colors.textMuted }]}>
          {t('offerSheet.binding', {
            total: formatFromFiat(totalGbp, 'GBP', { displayMode: 'fiat' }),
            charge: formatFromFiat(platformChargeGbp, 'GBP', { displayMode: 'fiat' }),
          })}
        </Text>
      ) : null}

      {/* Compose commits the amount; the review state commits the send. The
          CTA is full width at the sheet body's 16dp gutter, 8dp above it. */}
      <AppButton
        title={t('offerSheet.cta.review')}
        onPress={handleReviewOffer}
        disabled={isOffline}
        variant="primary"
        size="lg"
        style={styles.primaryAction}
        accessibilityLabel={t('offerSheet.cta.reviewA11y')}
        accessibilityHint={t('offerSheet.cta.reviewHint')}
      />
    </View>
  );

  const reviewContent = (
    <View style={styles.sheetContent}>
      <OfferHeadline title={t('offerSheet.review.title')} onClose={onDismiss} />

      {/* Failure notice sits directly under the review headline so it is
          visible without scrolling — the confirm action is in the fixed
          footer, so a notice at the end of the scroll would be out of view. */}
      {errorMsg ? <OfferNotice message={errorMsg} /> : null}

      <OfferItemCard title={listing.title} image={listing.image} askingDisplay={askingDisplay} />

      <View style={styles.reviewAmountBlock}>
        <Text style={[styles.reviewAmountLabel, { color: colors.textMuted }]}>{t('offerSheet.review.yourOffer')}</Text>
        <Text
          style={[styles.reviewAmountValue, { color: colors.textPrimary }]}
          accessibilityLabel={t('offerSheet.review.yourOfferA11y', { amount: offerDisplayFormatted })}
          accessibilityHint={t('offerSheet.review.yourOfferHint')}
        >
          {offerDisplayFormatted}
        </Text>
        {discountPct ? (
          <Text style={[styles.reviewAmountMeta, { color: colors.textSecondary }]}>
            {t('offerSheet.review.belowAsking', { percent: discountPct })}
          </Text>
        ) : null}
        <Text style={[styles.reviewAmountMeta, { color: colors.textMuted }]}>
          {t('offerSheet.expiry', { hours: DEFAULT_EXPIRY_HOURS })}
        </Text>
      </View>

      {/* The note the author attached — quoted back as theirs before the
          offer is committed, because after this step it is part of the
          record the other party reads. The same rule and grammar the full
          composer's review uses: absent when no note was written. */}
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

      {/* Fee context on the 40/60 label:value split (`best_offer_label_value`),
          Body1 / Body1Secondary. */}
      <View style={styles.reviewRows}>
        <View
          style={[
            styles.reviewRow,
            styles.reviewRowSeparated,
            { borderBottomColor: colors.borderSubtle },
          ]}
        >
          <Text style={[styles.reviewRowLabel, { color: colors.textSecondary }]}>
            {t('offerSheet.review.platformCharge')}
          </Text>
          <Text style={[styles.reviewRowValue, { color: colors.textPrimary }]}>
            {platformChargeDisplay}
          </Text>
        </View>
        <View style={styles.reviewRow}>
          <Text style={[styles.reviewRowLabel, { color: colors.textPrimary }]}>{t('offerSheet.review.total')}</Text>
          <Text style={[styles.reviewRowValue, { color: colors.textPrimary }]}>
            {totalDisplay}
          </Text>
        </View>
      </View>

      {/* The same shipping fact the compose step stated under the field —
          restated at the commit step so the total-cost implication is still
          on screen when the send is confirmed. */}
      {shippingLine}
    </View>
  );

  // The review footer is fixed below the scrolling content: 1dp
  // `colorBorderSubtle` rule, primary then secondary stacked at full width
  // (8dp apart), then the legal line 8dp below.
  const reviewFooter = (
    <View
      testID="make-offer-review-footer"
      style={[
        styles.reviewFooter,
        { backgroundColor: colors.surfaceElevated, borderTopColor: colors.borderSubtle },
      ]}
    >
      <AppButton
        title={isSubmitting ? t('offerSheet.footer.sending') : t('offerSheet.footer.confirm')}
        onPress={handleSendOffer}
        loading={isSubmitting}
        disabled={isSubmitting || isOffline}
        variant="primary"
        size="lg"
        style={styles.reviewAction}
        accessibilityLabel={t('offerSheet.footer.confirmA11y')}
        accessibilityHint={t('offerSheet.footer.confirmHint')}
      />
      <AppButton
        title={t('offerSheet.footer.back')}
        onPress={handleBackToCompose}
        disabled={isSubmitting}
        variant="secondary"
        size="lg"
        style={[styles.reviewAction, styles.reviewBackAction]}
        accessibilityLabel={t('offerSheet.footer.backA11y')}
        accessibilityHint={t('offerSheet.footer.backHint')}
      />
      <Text style={[styles.reviewLegal, { color: colors.textMuted }]}>
        {t('offerSheet.footer.legal')}
      </Text>
    </View>
  );

  return (
    <BottomSheet
      // Compose and review are two pages of one sheet. Remounting on the step
      // boundary resets the shared scroll view to the top, so the review never
      // opens at the scroll offset the buyer reached to tap the compose CTA.
      key={attempt.pending ? 'recovery' : step}
      visible={visible}
      onDismiss={onDismiss}
      snapPoint={0.78}
      variant="transaction"
      footer={!attempt.pending && step === 'review' ? reviewFooter : undefined}
    >
      {attempt.pending ? (
        <View style={styles.sheetContent}>
          <OfferHeadline title={t('offers:make.recovery.title', { defaultValue: 'Offer confirmation pending' })} onClose={onDismiss} />
          <OfferAttemptRecovery amountGbp={attempt.pending.offerPriceGbp} expiryHours={attempt.pending.expiryHours} busy={isSubmitting}
            offline={isOffline} mayRetry={attempt.mayRetry} checkFailed={attempt.checkFailed}
            retryAllowed={canSubmitOffer}
            onCheck={() => { void attempt.check()?.then(presentResult); }}
            onRetry={() => { if (canSubmitOffer) void attempt.retry()?.then(presentResult); }} />
        </View>
      ) : step === 'compose' ? composeContent : reviewContent}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  sheetContent: {
    paddingBottom: Space.lg },
  // ── Headline ──
  // `best_offer_make_offer_experience`: Title1 at 32dp side margins and 48dp
  // top. The sheet body already contributes its own 16dp gutter, so this adds
  // the other 16 and the full 48 top inset.
  headlineRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingHorizontal: Space.md,
    paddingTop: Space.xxl },
  headlineText: {
    flex: 1,
    gap: Space.xxs },
  headline: {
    fontSize: TypographyV2.screenTitle.size,
    lineHeight: TypographyV2.screenTitle.lineHeight,
    fontFamily: TypographyV2.screenTitle.fontFamily,
    letterSpacing: TypographyV2.screenTitle.letterSpacing },
  headlineSubtitle: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily },
  closeTarget: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center' },
  // ── Item card (`best_offer_item_card`) ──
  itemCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    paddingVertical: Space.md,
    minHeight: OFFER_ITEM_CARD_MIN_HEIGHT },
  itemThumb: {
    width: OFFER_ITEM_THUMB_SIZE,
    height: OFFER_ITEM_THUMB_SIZE,
    borderRadius: Radius.md },
  itemCardText: {
    flex: 1,
    gap: Space.xs },
  itemTitle: {
    fontSize: TypographyV2.itemTitle.size,
    lineHeight: TypographyV2.itemTitle.lineHeight,
    fontFamily: TypographyV2.itemTitle.fontFamily,
    letterSpacing: TypographyV2.itemTitle.letterSpacing },
  itemPrice: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'] },
  // ── Amount field ──
  // The amount is the dominant element: `priceEntry` (the 52sp stand-in at
  // eBay's 46sp ceiling rung) beside a fixed 24sp currency mark, top-aligned
  // so the mark never rides the amount's baseline or its scale.
  priceSection: {
    paddingHorizontal: Space.md,
    paddingTop: Space.sm },
  priceField: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: Space.sm,
    borderBottomWidth: Stroke.standard },
  currencyMark: {
    fontSize: OFFER_CURRENCY_ROLE.size,
    lineHeight: OFFER_CURRENCY_ROLE.lineHeight,
    fontFamily: OFFER_CURRENCY_ROLE.fontFamily,
    letterSpacing: OFFER_CURRENCY_ROLE.letterSpacing,
    marginRight: Space.xs,
    marginTop: Space.xs },
  priceInput: {
    flex: 1,
    fontSize: OFFER_AMOUNT_ROLE.size,
    lineHeight: OFFER_AMOUNT_ROLE.lineHeight,
    fontFamily: OFFER_AMOUNT_ROLE.fontFamily,
    letterSpacing: OFFER_AMOUNT_ROLE.letterSpacing,
    paddingVertical: 0,
    fontVariant: ['tabular-nums'] },
  convertedPrice: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
    paddingTop: Space.xs,
    fontVariant: ['tabular-nums'] },
  // Shipping-delta line (DEP-035): a quiet fact row under the amount field —
  // parcel glyph + muted meta text, the same grammar the floor/context rows
  // on the full offer screen use.
  shippingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingTop: Space.xs },
  shippingText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },
  // ── Slider ──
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
    marginLeft: -Space.smMd,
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
  chip: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Space.sm,
    borderRadius: Radius.lg,
    borderWidth: Stroke.standard,
    minHeight: Control.hit },
  chipPressed: {
    opacity: 0.85,
    transform: [{ scale: 0.97 }] },
  chipText: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    fontVariant: ['tabular-nums'] },
  // ── The optional note (eBay "add a message" parity) ──
  // The full composer's primitive is gutter-less by design (its screen's
  // container owns the gutter); the sheet seats it at its own 16dp like
  // every other section here.
  messageSectionWrap: {
    paddingHorizontal: Space.md },
  // ── Review: the attached note quoted back ──
  // The commitment step shows the note back before it is sent — the same
  // words the other party will read, stated as the author's. The label is a
  // quiet annotation, never an uppercase eyebrow (the full composer's
  // review grammar).
  reviewMessageBlock: {
    paddingHorizontal: Space.md,
    paddingTop: Space.md,
    gap: Space.xxs },
  reviewMessageLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily },
  reviewMessageText: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily },
  // ── Notice banner — the only state-messaging grammar ──
  notice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.sm,
    marginTop: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    borderRadius: Radius.md,
    borderWidth: Stroke.standard },
  noticeText: {
    flex: 1,
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily },
  // ── Disclosure rows (non-state) ──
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
  // ── Compose action ──
  // Full width at the body's 16dp gutter (eBay's CTA gutter), 8dp above it.
  primaryAction: {
    width: '100%',
    marginTop: Space.sm },
  // ── Review ──
  reviewAmountBlock: {
    paddingHorizontal: Space.md,
    paddingTop: Space.lg },
  reviewAmountLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily },
  reviewAmountValue: {
    fontSize: TypographyV2.priceHero.size,
    lineHeight: TypographyV2.priceHero.lineHeight,
    fontFamily: TypographyV2.priceHero.fontFamily,
    letterSpacing: TypographyV2.priceHero.letterSpacing,
    marginTop: Space.xs,
    fontVariant: ['tabular-nums'] },
  reviewAmountMeta: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    marginTop: Space.xs },
  // `best_offer_label_value`: 40/60 label:value, i.e. flex 4 / flex 6.
  reviewRows: {
    paddingHorizontal: Space.md,
    paddingTop: Space.lg },
  reviewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Space.sm },
  reviewRowSeparated: {
    borderBottomWidth: StyleSheet.hairlineWidth },
  reviewRowLabel: {
    flex: OFFER_ROW_LABEL_WEIGHT,
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing },
  reviewRowValue: {
    flex: OFFER_ROW_VALUE_WEIGHT,
    textAlign: 'right',
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
    fontVariant: ['tabular-nums'] },
  // Review footer: 1dp `colorBorderSubtle` rule, primary then secondary at
  // full width (8dp apart), legal line 8dp below.
  reviewFooter: {
    borderTopWidth: Stroke.standard,
    paddingHorizontal: Space.md,
    paddingTop: Space.md,
    paddingBottom: Space.md },
  reviewAction: {
    width: '100%' },
  reviewBackAction: {
    marginTop: Space.sm },
  reviewLegal: {
    marginTop: Space.sm,
    fontSize: TypographyV2.disclosure.size,
    lineHeight: TypographyV2.disclosure.lineHeight,
    fontFamily: TypographyV2.disclosure.fontFamily,
    letterSpacing: TypographyV2.disclosure.letterSpacing } });

