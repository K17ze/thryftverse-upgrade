import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import {
  View,
  StyleSheet,
  StatusBar,
  Text,
  Platform,
  BackHandler,
  Pressable,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQueryClient } from '@tanstack/react-query';
import { RootStackParamList } from '../navigation/types';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { useStore } from '../store/useStore';
import { useToast } from '../context/ToastContext';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { useCurrencyContext } from '../context/CurrencyContext';
import { toFiat, toIze, formatIzeAmount } from '../utils/currency';
import { useBackendData } from '../context/BackendDataContext';
import type { Listing } from '../domain';
import { CachedImage } from '../components/CachedImage';
import { getListingCoverUri } from '../utils/media';
import { AppButton } from '../components/ui/AppButton';
import { PriceInput } from '../components/ui/PriceInput';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { Control, Elevation, HitSlop, LetterSpacing, Radius, Space, Stroke, Typography, ZIndex, ThumbSize, MediaTile } from '../theme/designTokens';
import { IconSize } from '../theme/iconTokens';
import { AppIcon } from '../components/common/AppIcon';
import { TypographyV2 } from '../theme/typography.v2';
import { createAuction } from '../services/marketApi';
import { parseApiError } from '../lib/apiClient';
import { createStableId } from '../utils/createStableId';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { EmptyState } from '../components/EmptyState';
import { KeyboardAwareScrollView } from '../platform/keyboard/KeyboardProvider';
import { queryKeys } from '../platform/server/queryKeys';
import { AuctionBidLadderPreview, suggestedBidIncrement } from '../components/auction/AuctionBidLadderPreview';
import { AuctionListingPickerSheet } from '../components/auction/create/AuctionListingPickerSheet';
import {
  buildAuctionPayloadAmounts,
  validateAuctionDraft,
  auctionDraftFingerprint,
  isAuctionPickerEligibleStatus,
  buildAuctionPrefillSeed,
  type AuctionDraftField,
  type AuctionDraftErrorKey,
} from '../components/auction/create/auctionDraft';
import { haptics } from '../utils/haptics';

type NavT = NativeStackNavigationProp<RootStackParamList>;
type RouteT = RouteProp<RootStackParamList, 'CreateAuction'>;

// The literal label stays the English source and is passed to t() as
// defaultValue; labelKey is what the other twelve catalogues translate.
const DURATION_OPTIONS = [
  { label: '3 hours', labelKey: 'auction.create.duration.h3', hours: 3, subtitle: 'Quick sale', subtitleKey: 'auction.create.durationSub.h3' },
  { label: '6 hours', labelKey: 'auction.create.duration.h6', hours: 6, subtitle: 'Good default', subtitleKey: 'auction.create.durationSub.h6' },
  { label: '12 hours', labelKey: 'auction.create.duration.h12', hours: 12, subtitle: 'Catches evening browsers', subtitleKey: 'auction.create.durationSub.h12' },
  { label: '24 hours', labelKey: 'auction.create.duration.h24', hours: 24, subtitle: 'A full day to bid', subtitleKey: 'auction.create.durationSub.h24' },
  { label: '3 days', labelKey: 'auction.create.duration.h72', hours: 72, subtitle: 'Better for higher-value pieces', subtitleKey: 'auction.create.durationSub.h72' },
  // G-08: eBay's longer arc — the API always accepted arbitrary
  // endsAt > startsAt, so the 72h ceiling was a UI fiction, not a rule.
  // 5/7/10 days match the marketplace grammar for slower-burn lots.
  { label: '5 days', labelKey: 'auction.create.duration.h120', hours: 120, subtitle: 'Slow and steady', subtitleKey: 'auction.create.durationSub.h120' },
  { label: '7 days', labelKey: 'auction.create.duration.h168', hours: 168, subtitle: 'Maximum exposure', subtitleKey: 'auction.create.durationSub.h168' },
  { label: '10 days', labelKey: 'auction.create.duration.h240', hours: 240, subtitle: 'For rare, high-value pieces', subtitleKey: 'auction.create.durationSub.h240' },
];

// G-13: anti-sniping presets mapped verbatim onto the wire contract
// (POST /auctions antiSniping block; bounds enforced server-side:
// window/extension 5–3600s, maxExtensions 0–100). 'standard' mirrors the
// platform defaults (5-minute trigger/extension, ≤10 extensions);
// 'tight' is the short-fuse variant; 'off' is sudden death — no
// extension, the close is the close.
const ANTI_SNIPING_PRESETS = {
  standard: { enabled: true, windowSeconds: 300, extensionSeconds: 300, maxExtensions: 10 },
  tight: { enabled: true, windowSeconds: 120, extensionSeconds: 120, maxExtensions: 3 },
  off: { enabled: false, windowSeconds: 300, extensionSeconds: 300, maxExtensions: 0 },
} as const;

const ANTI_SNIPING_MODES = [
  { mode: 'standard' as const, label: 'Standard', labelKey: 'auction.create.antiSnipingMode.standard', subtitle: 'Adds 5 min for late bids, up to 10×', subtitleKey: 'auction.create.antiSnipingModeSub.standard' },
  { mode: 'tight' as const, label: 'Short window', labelKey: 'auction.create.antiSnipingMode.tight', subtitle: 'Adds 2 min for late bids, up to 3×', subtitleKey: 'auction.create.antiSnipingModeSub.tight' },
  { mode: 'off' as const, label: 'Off', labelKey: 'auction.create.antiSnipingMode.off', subtitle: 'Closes on time — no extensions', subtitleKey: 'auction.create.antiSnipingModeSub.off' },
];

const START_WINDOWS = [
  { label: 'Start now', labelKey: 'auction.create.window.m0', minutes: 0, icon: 'flash' as const, badge: 'Goes live now', badgeKey: 'auction.create.windowBadge.m0' },
  { label: 'In 30 minutes', labelKey: 'auction.create.window.m30', minutes: 30, icon: 'time-outline' as const, badge: 'Scheduled', badgeKey: 'auction.create.windowBadge.m30' },
  { label: 'In 1 hour', labelKey: 'auction.create.window.m60', minutes: 60, icon: 'time-outline' as const, badge: 'Scheduled', badgeKey: 'auction.create.windowBadge.m60' },
  { label: 'In 3 hours', labelKey: 'auction.create.window.m180', minutes: 180, icon: 'flame-outline' as const, badge: 'Scheduled', badgeKey: 'auction.create.windowBadge.m180' },
];

export default function CreateAuctionScreen() {
  const { t } = useAppTranslation('commerce');
  const { colors, isDark } = useAppTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const navigation = useNavigation<NavT>();
  const route = useRoute<RouteT>();
  const { show } = useToast();
  const { formatFromFiat } = useFormattedPrice();
  const { currencyCode, fxRates } = useCurrencyContext();
  const { listings, refreshListings } = useBackendData();
  const queryClient = useQueryClient();

  const currentUser = useStore((state) => state.currentUser);
  const sellerId = currentUser?.id;

  const sellerListings = useMemo(() => {
    if (!sellerId) return [];
    return listings.filter(
      (item) => item.sellerId === sellerId && isAuctionPickerEligibleStatus(item.status));
  }, [listings, sellerId]);

  // Economics carried from the sell form's auction fields (contract:
  // `auctionPrefill` on the route params — see auctionDraft.ts). The read
  // is defensive; anything absent keeps the defaults below untouched.
  const auctionPrefillSeed = useMemo(
    () => buildAuctionPrefillSeed(route.params?.auctionPrefill),
    // Params are fixed for the lifetime of this route entry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []);

  // Support route param listingId if coming from Sell or other screens.
  // Deliberately no sellerListings[0] fallback: silently hanging a new
  // auction on the first eligible row fabricates a choice the seller
  // never made — an empty selection with a picker CTA is the honest
  // state (see the piece hero below).
  const initialListingId = route.params?.listingId ?? '';
  const [selectedListingId, setSelectedListingId] = useState(initialListingId);
  const [startInMinutes, setStartInMinutes] = useState(0);
  const [durationHours, setDurationHours] = useState(
    auctionPrefillSeed.durationHours ?? 6);
  const [startingBidInput, setStartingBidInput] = useState(
    auctionPrefillSeed.startingBidInput ?? '');
  // Seller-configurable minimum bid step (display-currency units). The
  // ladder preview and the create payload always agree: when the field is
  // blank the suggested increment for the floor is what gets enforced.
  const [minIncrementInput, setMinIncrementInput] = useState('');
  const [reservePriceInput, setReservePriceInput] = useState(
    auctionPrefillSeed.reservePriceInput ?? '');
  const [buyNowEnabled, setBuyNowEnabled] = useState(true);
  const [buyNowInput, setBuyNowInput] = useState('');
  // G-13: anti-sniping is seller-configurable — the server always
  // accepted the block; the UI only ever sent nothing (platform
  // defaults). Presets map onto the wire contract verbatim; 'off' is
  // the Whatnot-style sudden-death choice.
  const [antiSnipingMode, setAntiSnipingMode] = useState<'standard' | 'tight' | 'off'>('standard');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [stage, setStage] = useState<0 | 1>(0); // 0: Drop & Schedule, 1: Economics & Ladder
  const [showItemPicker, setShowItemPicker] = useState(false);
  // Depop-style per-field validity: submit stays disabled while a field is
  // wrong and each wrong field carries its own error under it, not a toast
  // fired once at submit time.
  const [fieldTouched, setFieldTouched] = useState<Partial<Record<AuctionDraftField, boolean>>>({});
  const [launchAttempted, setLaunchAttempted] = useState(false);
  // One idempotency key per draft fingerprint: a retried launch after a
  // failed request must reuse the same key, and a materially changed draft
  // must get a fresh one — regenerating on every attempt defeats the
  // server's deduplication, never rotating it would dedupe two different
  // auctions.
  const idempotencyKeyRef = useRef(createStableId());
  const fingerprintRef = useRef('');

  const [resultData, setResultData] = useState<{
    auctionId: string;
    title: string;
    imageUrl: string;
    /** True when the auction was scheduled for later, not live — the
     *  result moment must announce what actually happened. */
    scheduled: boolean;
    startLabel: string;
    durationLabel: string;
    startingBid: string;
    reservePrice: string | null;
    buyNow: string | null;
  } | null>(null);

  const fromGbpToDisplay = useCallback(
    (amountGbp: number) => {
      if (currencyCode === 'GBP') return amountGbp;
      const amountIze = toIze(amountGbp, 'GBP', fxRates);
      return toFiat(amountIze, currencyCode, fxRates);
    },
    [currencyCode, fxRates]
  );

  const fromDisplayToGbp = useCallback(
    (amountDisplay: number) => {
      if (currencyCode === 'GBP') return amountDisplay;
      const amountIze = toIze(amountDisplay, currencyCode, fxRates);
      return toFiat(amountIze, 'GBP', fxRates);
    },
    [currencyCode, fxRates]
  );

  // An existing selection is cleared when its listing leaves the eligible
  // set (sold/paused/held elsewhere) — but an empty selection is NEVER
  // filled silently: the seller picks through the sheet.
  useEffect(() => {
    if (!selectedListingId) return;
    if (!sellerListings.some((item) => item.id === selectedListingId)) {
      setSelectedListingId('');
    }
  }, [sellerListings, selectedListingId]);

  const selectedListing = useMemo(
    () => sellerListings.find((item) => item.id === selectedListingId),
    [selectedListingId, sellerListings]
  );

  // The piece the current bid/buy-now defaults were computed for. A piece
  // switch through the picker sheet must recompute them — otherwise the old
  // listing's prices silently ride onto the new selection. Initialized to
  // the route-param piece so an auctionPrefill bid survives the first
  // defaults pass on the SAME piece (a genuine switch still recomputes).
  const defaultsForRef = useRef<string | null>(initialListingId || null);
  useEffect(() => {
    if (!selectedListing) return;
    const pieceChanged = defaultsForRef.current !== selectedListing.id;
    if (pieceChanged) defaultsForRef.current = selectedListing.id;
    if (pieceChanged || !startingBidInput) {
      const defaultStartingBid = Math.max(1, Math.round(selectedListing.price * 0.7));
      const defaultStartingBidDisplay = fromGbpToDisplay(defaultStartingBid);
      setStartingBidInput((Number.isFinite(defaultStartingBidDisplay) ? defaultStartingBidDisplay : defaultStartingBid).toFixed(2));
    }
    if (pieceChanged || !buyNowInput) {
      const buyNowDisplay = fromGbpToDisplay(selectedListing.price);
      setBuyNowInput((Number.isFinite(buyNowDisplay) ? buyNowDisplay : selectedListing.price).toFixed(2));
    }
  }, [buyNowInput, fromGbpToDisplay, selectedListing, startingBidInput]);

  // Quick preset shortcuts for starting bid
  const applyStartingBidRatio = useCallback((ratio: number) => {
    if (!selectedListing) return;
    haptics.selection();
    const targetGbp = Math.max(1, Math.round(selectedListing.price * ratio));
    const targetDisplay = fromGbpToDisplay(targetGbp);
    setStartingBidInput((Number.isFinite(targetDisplay) ? targetDisplay : targetGbp).toFixed(2));
  }, [selectedListing, fromGbpToDisplay]);

  // Quick preset shortcuts for reserve price
  const applyReservePreset = useCallback((type: 'plus20' | 'retail' | 'none') => {
    if (!selectedListing) return;
    haptics.selection();
    if (type === 'none') {
      setReservePriceInput('');
      return;
    }
    const baseGbp = type === 'retail' ? selectedListing.price : Number(startingBidInput ? fromDisplayToGbp(Number(startingBidInput)) : selectedListing.price * 0.7) * 1.2;
    const baseDisplay = fromGbpToDisplay(Math.round(baseGbp));
    setReservePriceInput((Number.isFinite(baseDisplay) ? baseDisplay : baseGbp).toFixed(2));
  }, [selectedListing, startingBidInput, fromDisplayToGbp, fromGbpToDisplay]);

  const launchAuction = async () => {
    if (!selectedListing) {
      show(t('auction.create.selectListingError'), 'error');
      return;
    }

    // The draft was already validated live; mark every field so whatever is
    // still wrong surfaces inline rather than as a one-shot toast.
    setLaunchAttempted(true);
    const amounts = buildAuctionPayloadAmounts(draftFields, {
      toGbp: fromDisplayToGbp,
      maxIncrementDisplay: fromGbpToDisplay(1000),
      suggestedIncrementDisplay: suggestedBidIncrement(startingBidNum),
    });
    if (!amounts) {
      show(draftErrorText(draftCheck.firstError?.key ?? 'invalidStartingBid'), 'error');
      return;
    }

    const now = Date.now();
    const startsAtMs = now + startInMinutes * 60 * 1000;
    const endsAtMs = startsAtMs + durationHours * 60 * 60 * 1000;
    // Same draft retries with the same key; an edited draft rotates to a
    // fresh key so the server can dedupe retries but never swallow a new
    // auction.
    const fingerprint = auctionDraftFingerprint(draftFields, {
      listingId: selectedListing.id,
      startInMinutes,
      durationHours,
      antiSnipingMode,
    });
    if (fingerprintRef.current !== fingerprint) {
      fingerprintRef.current = fingerprint;
      idempotencyKeyRef.current = createStableId();
    }
    const idempotencyKey = idempotencyKeyRef.current;

    haptics.press();
    setIsSubmitting(true);
    try {
      const result = await createAuction({
        listingId: selectedListing.id,
        startsAt: new Date(startsAtMs).toISOString(),
        endsAt: new Date(endsAtMs).toISOString(),
        startingBidGbp: amounts.startingBidGbp,
        idempotencyKey,
        ...(amounts.minIncrementGbp ? { minIncrementGbp: amounts.minIncrementGbp } : {}),
        ...(amounts.reservePriceGbp ? { reservePriceGbp: amounts.reservePriceGbp } : {}),
        ...(amounts.buyNowPriceGbp ? { buyNowPriceGbp: amounts.buyNowPriceGbp } : {}),
        antiSniping: ANTI_SNIPING_PRESETS[antiSnipingMode],
      });

      const startLabel =
        startInMinutes === 0
          ? t('auction.create.liveImmediately')
          : scheduledStartLabel ?? t('auction.create.startsInMinutes', { minutes: startInMinutes });
      const durationOpt = DURATION_OPTIONS.find((d) => d.hours === durationHours);
      const durationLabel = durationOpt
        ? t(durationOpt.labelKey, { defaultValue: durationOpt.label })
        : t('auction.create.durationFallback', { hours: durationHours });

      setResultData({
        auctionId: result.id,
        title: selectedListing.title,
        imageUrl: getListingCoverUri(selectedListing.images, ''),
        scheduled: startInMinutes > 0,
        startLabel,
        durationLabel,
        startingBid: formatFromFiat(amounts.startingBidGbp, 'GBP'),
        reservePrice: amounts.reservePriceGbp ? formatFromFiat(amounts.reservePriceGbp, 'GBP') : null,
        buyNow: amounts.buyNowPriceGbp ? formatFromFiat(amounts.buyNowPriceGbp, 'GBP') : null,
      });

      show(startInMinutes > 0 ? t('auction.create.scheduled') : t('auction.create.live'), 'success');
      void refreshListings();
      void queryClient.invalidateQueries({ queryKey: queryKeys.listing.detail(selectedListing.id) });
      void queryClient.invalidateQueries({ queryKey: ['auctions', 'home'] });
    } catch (err) {
      show(parseApiError(err, t('auction.create.launchFailed')).message, 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const previewImage = selectedListing ? getListingCoverUri(selectedListing.images, '') : '';
  const startingBidNum = Number(startingBidInput) || 0;
  const reservePriceNum = reservePriceInput ? Number(reservePriceInput) : undefined;
  const buyNowPriceNum = buyNowEnabled && buyNowInput ? Number(buyNowInput) : undefined;
  // Displayed/enforced bid step: the seller's entry when valid, else the
  // suggested increment for this floor — the same value submitted at launch.
  const minIncrementNum = useMemo(() => {
    const parsed = Number(minIncrementInput);
    return minIncrementInput.trim() && Number.isFinite(parsed) && parsed > 0
      ? parsed
      : undefined;
  }, [minIncrementInput]);
  const effectiveIncrement = minIncrementNum ?? suggestedBidIncrement(startingBidNum);

  // Absolute scheduled start (eBay: "Scheduled start %1$s at %2$s") — a
  // relative "In 180m" forces the seller to do clock arithmetic; print the
  // actual wall-clock moment the auction goes live.
  const scheduledStartLabel = useMemo(() => {
    if (startInMinutes === 0) return null;
    const start = new Date(Date.now() + startInMinutes * 60 * 1000);
    return t('auction.create.scheduledStart', {
      date: start.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }),
      time: start.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }),
    });
  }, [startInMinutes, t]);

  // Live draft validity — same rules the launch path enforces, evaluated on
  // every keystroke so fields can flag themselves and the dock can gate.
  const draftFields = useMemo(
    () => ({
      startingBidInput,
      reservePriceInput,
      buyNowEnabled,
      buyNowInput,
      minIncrementInput,
    }),
    [startingBidInput, reservePriceInput, buyNowEnabled, buyNowInput, minIncrementInput],
  );
  const draftCheck = useMemo(
    () =>
      validateAuctionDraft(draftFields, {
        maxIncrementDisplay: fromGbpToDisplay(1000),
        suggestedIncrementDisplay: suggestedBidIncrement(startingBidNum),
      }),
    [draftFields, fromGbpToDisplay, startingBidNum],
  );
  // Error keys resolve to literal t() calls — the copy tests require the
  // keys this screen asks for to be statically visible in source.
  const draftErrorText = useCallback((key: AuctionDraftErrorKey) => {
    switch (key) {
      case 'invalidStartingBid': return t('auction.create.invalidStartingBid');
      case 'invalidReserve': return t('auction.create.invalidReserve');
      case 'reserveBelowBid': return t('auction.create.reserveBelowBid');
      case 'buyNowBelowBid': return t('auction.create.buyNowBelowBid');
      case 'invalidBuyNow': return t('auction.create.invalidBuyNow');
      case 'reserveAboveBuyNow': return t('auction.create.reserveAboveBuyNow');
      case 'invalidIncrement': return t('auction.create.invalidIncrement');
      case 'incrementTooLarge': return t('auction.create.incrementTooLarge');
    }
  }, [t]);

  const fieldError = useCallback(
    (field: AuctionDraftField) => {
      const key = draftCheck.errors[field];
      return key && (fieldTouched[field] || launchAttempted)
        ? draftErrorText(key)
        : null;
    },
    [draftCheck, fieldTouched, launchAttempted, draftErrorText],
  );
  const touchField = useCallback((field: AuctionDraftField) => {
    setFieldTouched((prev) => (prev[field] ? prev : { ...prev, [field]: true }));
  }, []);

  // Hardware back on stage 1 returns to timing instead of abandoning the form.
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (stage === 1) {
        setStage(0);
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [stage]);

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={colors.background} />

      {/* Flagship Header */}
      <View style={styles.topHeader}>
        <Pressable
          style={styles.headerBackBtn}
          onPress={() => {
            haptics.tap();
            if (stage > 0) setStage(0);
            else navigation.goBack();
          }}
          hitSlop={{ top: HitSlop.around(IconSize.md), bottom: HitSlop.around(IconSize.md), left: 12, right: 12 }}
          accessibilityRole="button"
          accessibilityLabel={t('common:accessibility.goBack')}
        >
          <AppIcon name="arrow-back" size={IconSize.md} color="textPrimary" decorative />
        </Pressable>
        <View style={styles.headerTitleWrap}>
          <Text style={styles.headerTitle}>{t('auction.create.headerTitle')}</Text>
          <Text style={styles.headerSubtitle}>{t('auction.create.headerSubtitle')}</Text>
        </View>
        <View style={styles.headerRightPlaceholder} />
      </View>

      {/* Minimalist 2-Phase Progress Rail */}
      <View style={styles.phaseRail} accessibilityRole="radiogroup">
        <Pressable
          style={[styles.phaseTab, stage === 0 && styles.phaseTabActive]}
          accessibilityRole="radio"
          accessibilityState={{ selected: stage === 0 }}
          onPress={() => {
            haptics.selection();
            setStage(0);
          }}
        >
          <Text style={[styles.phaseNum, stage === 0 && styles.phaseNumActive]}>01</Text>
          <Text style={[styles.phaseLabel, stage === 0 && styles.phaseLabelActive]}>{t('auction.create.phaseTiming')}</Text>
        </Pressable>
        <View style={styles.phaseDivider} />
        <Pressable
          style={[styles.phaseTab, stage === 1 && styles.phaseTabActive]}
          accessibilityRole="radio"
          accessibilityState={{ selected: stage === 1 }}
          onPress={() => {
            if (!selectedListing) {
              show(t('auction.create.selectListingError'), 'error');
              return;
            }
            haptics.selection();
            setStage(1);
          }}
        >
          <Text style={[styles.phaseNum, stage === 1 && styles.phaseNumActive]}>02</Text>
          <Text style={[styles.phaseLabel, stage === 1 && styles.phaseLabelActive]}>{t('auction.create.phaseEconomics')}</Text>
        </Pressable>
      </View>

      <KeyboardAwareScrollView
        style={{ flex: 1 }}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
      >
        {!sellerListings.length ? (
          <View style={styles.emptyWrap}>
            <EmptyState
              icon="bag-handle-outline"
              title={t('auction.create.emptyTitle')}
              subtitle={t('auction.create.emptySubtitle')}
              ctaLabel={t('auction.create.emptyCta')}
              onCtaPress={() => navigation.navigate('Sell')}
            />
          </View>
        ) : (
          <>
            {/* ══════════════════════════════════════════════
                PIECE SELECTION & TIMING
               ══════════════════════════════════════════════ */}
            {stage === 0 && (
              <View style={styles.stageContent}>
                {/* Selected piece summary */}
                <View style={styles.sectionHeader}>
                  <Text style={styles.sectionEyebrow}>{t('auction.create.selectionEyebrow')}</Text>
                  <Text style={styles.sectionHeading}>{t('auction.create.selectionHeading')}</Text>
                </View>

                <View style={styles.pieceHeroCard}>
                  <View style={styles.pieceHeroImageWrap}>
                    <CachedImage
                      uri={previewImage}
                      style={styles.pieceHeroImage}
                      contentFit="cover"
                    />
                  </View>

                  <View style={styles.pieceHeroMeta}>
                    <Text style={styles.pieceTitle} numberOfLines={2}>
                      {selectedListing?.title ?? t('auction.create.noPieceSelected')}
                    </Text>
                    <View style={styles.piecePriceRow}>
                      <Text style={styles.piecePriceLabel}>{t('auction.create.catalogValuation')}</Text>
                      <Text style={styles.piecePriceValue}>
                        {selectedListing ? formatFromFiat(selectedListing.price, 'GBP') : '—'}
                      </Text>
                    </View>

                    {(sellerListings.length > 1 || !selectedListing) && (
                      <AnimatedPressable
                        style={styles.switchPieceBtn}
                        onPress={() => {
                          haptics.tap();
                          setShowItemPicker((v) => !v);
                        }}
                      >
                        <AppIcon name="swap-horizontal" size={IconSize.xs} color="brand" decorative />
                        <Text style={styles.switchPieceText}>
                          {selectedListing
                            ? t('auction.create.switchPiece', { count: sellerListings.length })
                            : t('auction.create.picker.title')}
                        </Text>
                      </AnimatedPressable>
                    )}
                  </View>
                </View>

                {/* Start time options */}
                <View style={styles.sectionHeader}>
                  <Text style={styles.sectionEyebrow}>{t('auction.create.scheduleEyebrow')}</Text>
                  <Text style={styles.sectionHeading}>{t('auction.create.scheduleHeading')}</Text>
                </View>

                <View style={styles.windowGrid}>
                  {START_WINDOWS.map((win) => {
                    const isSelected = startInMinutes === win.minutes;
                    return (
                      <AnimatedPressable
                        key={win.minutes}
                        style={[styles.windowTile, isSelected && styles.windowTileSelected]}
                        onPress={() => {
                          haptics.selection();
                          setStartInMinutes(win.minutes);
                        }}
                        accessibilityRole="button"
                        accessibilityState={{ selected: isSelected }}
                      >
                        <View style={styles.windowTileTop}>
                          <View style={[styles.windowIconWrap, isSelected && styles.windowIconWrapSelected]}>
                            <AppIcon
                              name={win.icon}
                              size={IconSize.sm}
                              color={isSelected ? 'brand' : 'textMuted'}
                              decorative
                            />
                          </View>
                          <Text style={[styles.windowBadge, isSelected && styles.windowBadgeSelected]}>
                            {t(win.badgeKey, { defaultValue: win.badge })}
                          </Text>
                        </View>
                        <Text style={[styles.windowLabel, isSelected && styles.windowLabelSelected]}>
                          {t(win.labelKey, { defaultValue: win.label })}
                        </Text>
                      </AnimatedPressable>
                    );
                  })}
                </View>

                {/* Timing consequence line — states what the choice does,
                    no decorative emoji (icon grammar is the symbol layer) */}
                <View style={styles.trafficInsightBar}>
                  <AppIcon concept="analytics" size={IconSize.sm} color="brand" decorative />
                  <Text style={styles.trafficInsightText}>
                    {startInMinutes === 0
                      ? t('auction.create.instantDropInsight')
                      : t('auction.create.scheduledDropInsight')}
                  </Text>
                </View>

                {/* Auction Duration Segmented Selector */}
                <View style={styles.sectionHeader}>
                  <Text style={styles.sectionEyebrow}>{t('auction.create.durationEyebrow')}</Text>
                  <Text style={styles.sectionHeading}>{t('auction.create.durationHeading')}</Text>
                </View>

                <View style={styles.durationRow}>
                  {DURATION_OPTIONS.map((opt) => {
                    const isSelected = durationHours === opt.hours;
                    return (
                      <AnimatedPressable
                        key={opt.hours}
                        style={[styles.durationChip, isSelected && styles.durationChipSelected]}
                        onPress={() => {
                          haptics.selection();
                          setDurationHours(opt.hours);
                        }}
                        accessibilityRole="button"
                        accessibilityState={{ selected: isSelected }}
                      >
                        <Text style={[styles.durationChipLabel, isSelected && styles.durationChipLabelSelected]}>
                          {t(opt.labelKey, { defaultValue: opt.label })}
                        </Text>
                        <Text style={[styles.durationChipSub, isSelected && styles.durationChipSubSelected]}>
                          {t(opt.subtitleKey, { defaultValue: opt.subtitle })}
                        </Text>
                      </AnimatedPressable>
                    );
                  })}
                </View>
              </View>
            )}

            {/* ══════════════════════════════════════════════
                STAGE 1: ECONOMICS & INTERACTIVE BID LADDER
               ══════════════════════════════════════════════ */}
            {stage === 1 && (
              <View style={styles.stageContent}>
                {/* Compact Item Recap */}
                <View style={styles.recapBar}>
                  <CachedImage
                    uri={previewImage}
                    style={styles.recapImage}
                    contentFit="cover"
                  />
                  <View style={styles.recapMeta}>
                    <Text style={styles.recapTitle} numberOfLines={1}>
                      {selectedListing?.title}
                    </Text>
                    <Text style={styles.recapSchedule}>
                      {startInMinutes === 0 ? t('auction.create.liveNow') : scheduledStartLabel} ·{' '}
                      {durationHours >= 48 && durationHours % 24 === 0
                        ? t('auction.create.durationDays', { defaultValue: '{{days}} days', days: durationHours / 24 })
                        : t('auction.create.durationFallback', { hours: durationHours })}
                    </Text>
                  </View>
                  <Pressable
                    style={styles.recapEditBtn}
                    onPress={() => {
                      haptics.tap();
                      setStage(0);
                    }}
                  
                    accessibilityRole="button"
                    accessibilityLabel={t('auction.create.editTiming')}>
                    <Text style={styles.recapEditText}>{t('auction.create.editTiming')}</Text>
                  </Pressable>
                </View>

                {/* 1. Starting Bid */}
                <View style={styles.sectionHeader}>
                  <Text style={styles.sectionEyebrow}>{t('auction.create.floorEyebrow')}</Text>
                  <Text style={styles.sectionHeading}>{t('auction.create.floorHeading')}</Text>
                </View>

                <View style={styles.inputCard}>
                  {/* Display-denominated money entry — the shared PriceInput
                      carries the reader's currency glyph inside the field
                      (DEP-048); the value converts display→GBP at publish. */}
                  <PriceInput
                    variant="field"
                    value={startingBidInput}
                    onChangeText={setStartingBidInput}
                    onBlur={() => touchField('startingBid')}
                    placeholder="0.00"
                    accessibilityLabel={t('auction.create.startingBidA11y')}
                  />
                  {fieldError('startingBid') ? (
                    <Text style={styles.fieldError} accessibilityLiveRegion="polite">
                      {fieldError('startingBid')}
                    </Text>
                  ) : null}

                  {startingBidNum > 0 && (
                    <View style={styles.izeConversionPill}>
                      <AppIcon name="cube-outline" size={IconSize.xs} color="brand" decorative />
                      <Text style={styles.izeConversionText}>
                        {t('auction.create.equivalentTo', { amount: formatIzeAmount(toIze(startingBidNum, currencyCode, fxRates)) })}
                      </Text>
                    </View>
                  )}

                  {/* Preset Ratio Chips */}
                  <View style={styles.presetChipsRow}>
                    <Text style={styles.presetLabel}>{t('auction.create.quickPresets')}</Text>
                    <Pressable
                      style={styles.presetChip}
                      onPress={() => applyStartingBidRatio(0.5)}
                      accessibilityRole="button"
                      accessibilityLabel={t('auction.create.presetFloor50')}
                    >
                      <Text style={styles.presetChipText}>{t('auction.create.presetFloor50')}</Text>
                    </Pressable>
                    <Pressable
                      style={styles.presetChip}
                      onPress={() => applyStartingBidRatio(0.7)}
                      accessibilityRole="button"
                      accessibilityLabel={t('auction.create.presetValue70')}
                    >
                      <Text style={styles.presetChipText}>{t('auction.create.presetValue70')}</Text>
                    </Pressable>
                    <Pressable
                      style={styles.presetChip}
                      onPress={() => applyStartingBidRatio(0.9)}
                      accessibilityRole="button"
                      accessibilityLabel={t('auction.create.presetRetail90')}
                    >
                      <Text style={styles.presetChipText}>{t('auction.create.presetRetail90')}</Text>
                    </Pressable>
                  </View>

                  {/* Minimum bid step — optional override; the ladder below
                      previews the exact step that will be enforced. */}
                  <View style={styles.bidStepRow}>
                    <View style={styles.bidStepMeta}>
                      <Text style={styles.bidStepLabel}>{t('auction.create.minBidStep')}</Text>
                      <Text style={styles.bidStepHint}>
                        {t('auction.create.minBidStepHint')}
                      </Text>
                    </View>
                    <View style={styles.bidStepInput}>
                      <PriceInput
                        variant="field"
                        value={minIncrementInput}
                        onChangeText={setMinIncrementInput}
                        onBlur={() => touchField('increment')}
                        placeholder={effectiveIncrement.toFixed(2)}
                        accessibilityLabel={t('auction.create.minBidStepA11y')}
                      />
                    </View>
                  </View>
                  {fieldError('increment') ? (
                    <Text style={styles.fieldError} accessibilityLiveRegion="polite">
                      {fieldError('increment')}
                    </Text>
                  ) : null}
                </View>

                {/* 2. Confidential Reserve Price */}
                <View style={styles.sectionHeader}>
                  <View style={styles.headingWithBadge}>
                    <Text style={styles.sectionEyebrow}>{t('auction.create.reserveEyebrow')}</Text>
                    <View style={styles.confidentialPill}>
                      <AppIcon name="lock-closed" size={IconSize.micro} color="brand" decorative />
                      <Text style={styles.confidentialPillText}>{t('auction.create.confidentialPill')}</Text>
                    </View>
                  </View>
                  <Text style={styles.sectionHeading}>{t('auction.create.reserveHeading')}</Text>
                  <Text style={styles.sectionDesc}>
                    {t('auction.create.reserveDesc')}
                  </Text>
                </View>

                <View style={styles.inputCard}>
                  <PriceInput
                    variant="field"
                    value={reservePriceInput}
                    onChangeText={setReservePriceInput}
                    onBlur={() => touchField('reserve')}
                    placeholder={t('auction.create.reservePlaceholder')}
                    accessibilityLabel={t('auction.create.reserveA11y')}
                  />
                  {fieldError('reserve') ? (
                    <Text style={styles.fieldError} accessibilityLiveRegion="polite">
                      {fieldError('reserve')}
                    </Text>
                  ) : null}

                  {reservePriceNum ? (
                    <View style={styles.izeConversionPill}>
                      <AppIcon name="protection" variant="filled" size={IconSize.sm} color="brand" decorative />
                      <Text style={styles.izeConversionText}>
                        {t('auction.create.protectedAt', { amount: formatIzeAmount(toIze(reservePriceNum, currencyCode, fxRates)) })}
                      </Text>
                    </View>
                  ) : null}

                  {/* Reserve Quick Presets */}
                  <View style={styles.presetChipsRow}>
                    <Text style={styles.presetLabel}>{t('auction.create.setReserve')}</Text>
                    <Pressable
                      style={styles.presetChip}
                      onPress={() => applyReservePreset('plus20')}
                      accessibilityRole="button"
                      accessibilityLabel={t('auction.create.presetReserve20')}
                    >
                      <Text style={styles.presetChipText}>{t('auction.create.presetReserve20')}</Text>
                    </Pressable>
                    <Pressable
                      style={styles.presetChip}
                      onPress={() => applyReservePreset('retail')}
                      accessibilityRole="button"
                      accessibilityLabel={t('auction.create.presetReserveRetail')}
                    >
                      <Text style={styles.presetChipText}>{t('auction.create.presetReserveRetail')}</Text>
                    </Pressable>
                    {reservePriceInput ? (
                      <Pressable
                        style={styles.presetChipClear}
                        onPress={() => applyReservePreset('none')}
                        accessibilityRole="button"
                        accessibilityLabel={t('auction.create.clearReserve')}
                      >
                        <Text style={styles.presetChipClearText}>{t('auction.create.clearReserve')}</Text>
                      </Pressable>
                    ) : null}
                  </View>
                </View>

                {/* 3. Instant Buyout (Buy Now) */}
                <View style={styles.sectionHeader}>
                  <Text style={styles.sectionEyebrow}>{t('auction.create.buyNowEyebrow')}</Text>
                  <Text style={styles.sectionHeading}>{t('auction.create.buyNowHeading')}</Text>
                </View>

                <View style={styles.inputCard}>
                  <View style={styles.buyNowToggleHeader}>
                    <View style={styles.buyNowInfoCol}>
                      <Text style={styles.buyNowTitle}>{t('auction.create.buyNowTitle')}</Text>
                      <Text style={styles.buyNowDesc}>
                        {t('auction.create.buyNowDesc')}
                      </Text>
                    </View>
                    <Pressable
                      style={[styles.switchTrack, buyNowEnabled && styles.switchTrackActive]}
                      onPress={() => {
                        haptics.selection();
                        setBuyNowEnabled((v) => !v);
                      }}
                      accessibilityRole="switch"
                      // The title sits in a sibling View, so a reader announcing this
                      // switch has no name to read. It is the same control the title
                      // names, so it takes the same words.
                      accessibilityLabel={t('auction.create.buyNowTitle')}
                      accessibilityState={{ checked: buyNowEnabled }}
                    >
                      <View style={[styles.switchThumb, buyNowEnabled && styles.switchThumbActive]} />
                    </Pressable>
                  </View>

                  {buyNowEnabled && (
                    <View style={styles.buyNowInputWrap}>
                      <PriceInput
                        variant="field"
                        value={buyNowInput}
                        onChangeText={setBuyNowInput}
                        onBlur={() => touchField('buyNow')}
                        placeholder="0.00"
                        accessibilityLabel={t('auction.create.buyNowA11y')}
                      />
                      {fieldError('buyNow') ? (
                        <Text style={styles.fieldError} accessibilityLiveRegion="polite">
                          {fieldError('buyNow')}
                        </Text>
                      ) : null}
                      {buyNowPriceNum ? (
                        <View style={styles.izeConversionPill}>
                          <AppIcon name="flash" size={IconSize.xs} color="warningText" decorative />
                          <Text style={styles.izeConversionText}>
                            {t('auction.create.instantBuyoutAt', { amount: formatIzeAmount(toIze(buyNowPriceNum, currencyCode, fxRates)) })}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                  )}
                </View>

                {/* 4. Interactive Bid Progression Ladder — previews the
                    enforced step, never a simulated one */}
                <AuctionBidLadderPreview
                  startingBid={startingBidNum}
                  minIncrement={effectiveIncrement}
                  reservePrice={reservePriceNum}
                  buyNowPrice={buyNowPriceNum}
                  currencyCode={currencyCode}
                />

                {/* G-13: anti-sniping is a seller choice, not a platform
                    constant — the wire always accepted the block; the UI
                    now sends it. */}
                <View style={styles.sectionHeader}>
                  <Text style={styles.sectionEyebrow}>{t('auction.create.antiSnipingEyebrow', { defaultValue: 'Last-minute bids' })}</Text>
                  <Text style={styles.sectionHeading}>{t('auction.create.antiSnipingHeading', { defaultValue: 'Anti-sniping' })}</Text>
                </View>
                <View style={styles.durationRow}>
                  {ANTI_SNIPING_MODES.map((opt) => {
                    const isSelected = antiSnipingMode === opt.mode;
                    return (
                      <AnimatedPressable
                        key={opt.mode}
                        style={[styles.durationChip, isSelected && styles.durationChipSelected]}
                        onPress={() => {
                          haptics.selection();
                          setAntiSnipingMode(opt.mode);
                        }}
                        accessibilityRole="button"
                        accessibilityState={{ selected: isSelected }}
                      >
                        <Text style={[styles.durationChipLabel, isSelected && styles.durationChipLabelSelected]}>
                          {t(opt.labelKey, { defaultValue: opt.label })}
                        </Text>
                        <Text style={[styles.durationChipSub, isSelected && styles.durationChipSubSelected]}>
                          {t(opt.subtitleKey, { defaultValue: opt.subtitle })}
                        </Text>
                      </AnimatedPressable>
                    );
                  })}
                </View>

                {/* 5. Settlement terms — values mirror the server defaults
                     (workerHelpers.AUCTION_PLATFORM_FEE_RATE, config.ts
                     auctionAntiSniping*); the anti-sniping row now reflects
                     the preset the seller actually picked above. */}
                <View style={styles.settlementCard}>
                  <Text style={styles.settlementHeading}>{t('auction.create.settlementHeading')}</Text>
                  <View style={styles.settlementRow}>
                    <AppIcon name="cube-outline" size={IconSize.xs} color="textSecondary" decorative />
                    <Text style={styles.settlementLabel}>{t('auction.create.protocolFeeLabel')}</Text>
                    <Text style={styles.settlementValue}>{t('auction.create.protocolFeeValue')}</Text>
                  </View>
                  <View style={styles.settlementRow}>
                    <AppIcon name="lock-closed-outline" size={IconSize.xs} color="textSecondary" decorative />
                    <Text style={styles.settlementLabel}>{t('auction.create.escrowLabel')}</Text>
                    <Text style={styles.settlementValue}>{t('auction.create.escrowValue')}</Text>
                  </View>
                  <View style={styles.settlementRow}>
                    <AppIcon name="protection" size={IconSize.sm} color="textSecondary" decorative />
                    <Text style={styles.settlementLabel}>{t('auction.create.antiSnipingLabel')}</Text>
                    <Text style={styles.settlementValue}>
                      {antiSnipingMode === 'off'
                        ? t('auction.create.antiSnipingValueOff', { defaultValue: 'Off — closes on time' })
                        : antiSnipingMode === 'tight'
                          ? t('auction.create.antiSnipingValueTight', { defaultValue: 'Adds 2 minutes for bids in the last 2' })
                          : t('auction.create.antiSnipingValue', { defaultValue: 'Adds 5 minutes for bids in the last 5' })}
                    </Text>
                  </View>
                </View>
              </View>
            )}
          </>
        )}
      </KeyboardAwareScrollView>

      {/* Sticky Bottom Launch Dock */}
      {sellerListings.length > 0 && !resultData && (
        <View style={styles.bottomDock}>
          {stage === 0 ? (
            <AppButton
              title={t('auction.create.continueCta')}
              onPress={() => {
                if (!selectedListing) {
                  show(t('auction.create.selectListingError'), 'error');
                  return;
                }
                haptics.tap();
                setStage(1);
              }}
              variant="primary"
              size="lg"
              style={styles.dockFullBtn}
              hapticFeedback="medium"
              accessibilityLabel={t('auction.create.continueA11y')}
            />
          ) : (
            <View style={styles.dockActionCol}>
              {/* First blocking field named above the CTA, from first render —
                  the launch button stays enabled, so the reason must be
                  visible before a failed attempt, not only after one
                  (Depop offer-drawer pattern). */}
              {!isSubmitting && draftCheck.firstError ? (
                <Text style={styles.dockBlockReason} accessibilityLiveRegion="polite">
                  {draftErrorText(draftCheck.firstError.key)}
                </Text>
              ) : null}
              <View style={styles.dockActionRow}>
                <Pressable
                  style={styles.dockBackBtn}
                  onPress={() => {
                    haptics.tap();
                    setStage(0);
                  }}
                
                  accessibilityRole="button"
                  accessibilityLabel={t('auction.create.backToTiming')}>
                  <AppIcon name="arrow-back" size={IconSize.compact} color="textPrimary" decorative />
                  <Text style={styles.dockBackText}>{t('auction.create.backToTiming')}</Text>
                </Pressable>

                <AppButton
                  title={
                    isSubmitting
                      ? (startInMinutes > 0 ? t('auction.create.schedulingCta') : t('auction.create.launchingCta'))
                      : (startInMinutes > 0 ? t('auction.create.scheduleCta') : t('auction.create.launchCta'))
                  }
                  onPress={launchAuction}
                  variant="primary"
                  size="lg"
                  style={styles.dockSubmitBtn}
                  disabled={isSubmitting}
                  loading={isSubmitting}
                  hapticFeedback="heavy"
                  accessibilityLabel={t('auction.create.launchA11y')}
                />
              </View>
            </View>
          )}
        </View>
      )}

      {/* Searchable piece picker — replaces the horizontal carousel, which
          did not scale past a handful of listings and gave no way to find
          one. */}
      <AuctionListingPickerSheet
        visible={showItemPicker && sellerListings.length > 0}
        listings={sellerListings}
        selectedId={selectedListingId}
        onSelect={(id) => {
          setSelectedListingId(id);
          setShowItemPicker(false);
        }}
        onDismiss={() => setShowItemPicker(false)}
      />

      {/* ══════════════════════════════════════════════
          RESULT MODAL / CELEBRATION MOMENT
         ══════════════════════════════════════════════ */}
      {resultData && (
        <View style={styles.resultOverlay}>
          <View style={styles.resultCard}>
            <View style={styles.resultBadgeWrap}>
              <AppIcon name={resultData.scheduled ? 'time-outline' : 'flame'} size={IconSize.hero} color="warningText" decorative />
            </View>

            <Text style={styles.resultTitle}>
              {resultData.scheduled ? t('auction.create.resultScheduledTitle') : t('auction.create.resultLiveTitle')}
            </Text>
            <Text style={styles.resultSubtitle}>
              {resultData.startLabel} · {resultData.durationLabel}
            </Text>

            {resultData.imageUrl ? (
              <CachedImage
                uri={resultData.imageUrl}
                style={styles.resultImage}
                contentFit="cover"
              />
            ) : null}

            <Text style={styles.resultPieceName} numberOfLines={2}>
              {resultData.title}
            </Text>

            <View style={styles.resultSummaryTable}>
              <View style={styles.resultSummaryRow}>
                <Text style={styles.resultSummaryLabel}>{t('auction.create.resultOpeningBid')}</Text>
                <Text style={styles.resultSummaryValue}>{resultData.startingBid}</Text>
              </View>
              {resultData.reservePrice ? (
                <View style={styles.resultSummaryRow}>
                  <Text style={styles.resultSummaryLabel}>{t('auction.create.resultReserve')}</Text>
                  <Text style={styles.resultSummaryValue}>{resultData.reservePrice}</Text>
                </View>
              ) : null}
              {resultData.buyNow ? (
                <View style={styles.resultSummaryRow}>
                  <Text style={styles.resultSummaryLabel}>{t('auction.create.resultBuyNow')}</Text>
                  <Text style={styles.resultSummaryValue}>{resultData.buyNow}</Text>
                </View>
              ) : null}
            </View>

            <View style={styles.resultActions}>
              <AppButton
                title={resultData.scheduled ? t('auction.create.viewAuction') : t('auction.create.enterLiveRoom')}
                onPress={() => {
                  navigation.replace('AuctionDetail', { auctionId: resultData.auctionId });
                }}
                variant="primary"
                size="md"
                style={styles.resultPrimaryBtn}
              />
              <AppButton
                title={t('auction.create.returnToStudio')}
                onPress={() => navigation.goBack()}
                variant="secondary"
                size="md"
                style={styles.resultSecondaryBtn}
              />
            </View>
          </View>
        </View>
      )}
    </SafeAreaView>
  );
}

function createStyles(colors: ThemeColors, isDark: boolean) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
    topHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    headerBackBtn: {
      width: Control.hit - 4,
      height: Control.hit - 4,
      borderRadius: Radius.full,
      backgroundColor: colors.surfaceAlt,
      alignItems: 'center',
      justifyContent: 'center',
    },
    headerTitleWrap: {
      alignItems: 'center',
    },
    headerTitle: {
      fontSize: TypographyV2.sectionTitle.size,
      fontFamily: Typography.family.bold,
      color: colors.textPrimary,
    },
    headerSubtitle: {
      fontSize: TypographyV2.meta.size - 1,
      fontFamily: Typography.family.medium,
      color: colors.textMuted,
      marginTop: Space.xxs,
    },
    headerRightPlaceholder: {
      width: Control.hit - 4,
    },

    // ── Phase Indicator Rail ──
    phaseRail: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: Space.md,
      paddingVertical: Space.xsSm,
      backgroundColor: colors.surfaceAlt,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    phaseTab: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Space.xs,
      paddingVertical: Space.xs,
      borderRadius: Radius.md,
    },
    phaseTabActive: {
      backgroundColor: colors.surface,
    },
    phaseNum: {
      fontSize: TypographyV2.meta.size - 1,
      fontFamily: Typography.family.bold,
      color: colors.textMuted,
    },
    phaseNumActive: {
      color: colors.brand,
    },
    phaseLabel: {
      fontSize: TypographyV2.meta.size - 1,
      fontFamily: Typography.family.semibold,
      color: colors.textMuted,
    },
    phaseLabelActive: {
      color: colors.textPrimary,
    },
    phaseDivider: {
      width: 1,
      height: 16,
      backgroundColor: colors.border,
      marginHorizontal: Space.xs,
    },

    // ── Content ──
    scrollContent: {
      paddingBottom: Space.xxl * 2,
    },
    stageContent: {
      paddingHorizontal: Space.md,
      paddingTop: Space.md,
    },
    emptyWrap: {
      paddingTop: Space.xxl,
    },

    // ── Section Headers ──
    sectionHeader: {
      marginBottom: Space.sm,
      marginTop: Space.md,
    },
    sectionEyebrow: {
      fontSize: TypographyV2.label.size,
      fontFamily: Typography.family.bold,
      color: colors.textMuted,
      marginBottom: Space.xxs,
    },
    sectionHeading: {
      fontSize: TypographyV2.sectionTitle.size,
      fontFamily: Typography.family.bold,
      color: colors.textPrimary,
    },
    sectionDesc: {
      fontSize: TypographyV2.meta.size,
      fontFamily: Typography.family.regular,
      color: colors.textMuted,
      marginTop: Space.xxs,
    },
    headingWithBadge: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    confidentialPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      paddingHorizontal: Space.xsSm,
      paddingVertical: Space.xxs,
      borderRadius: Radius.sm,
      backgroundColor: colors.brandSubtle,
    },
    confidentialPillText: {
      fontSize: TypographyV2.label.size,
      fontFamily: Typography.family.bold,
      color: colors.brand,
    },

    // ── Piece Hero Card ──
    pieceHeroCard: {
      flexDirection: 'row',
      backgroundColor: colors.surfaceAlt,
      borderRadius: Radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      padding: Space.sm,
      gap: Space.md,
      alignItems: 'center',
    },
    pieceHeroImageWrap: {
      width: MediaTile.sm.width,
      height: MediaTile.sm.height,
      borderRadius: Radius.md,
      overflow: 'hidden',
      position: 'relative',
    },
    pieceHeroImage: {
      width: '100%',
      height: '100%',
    },
    pieceHeroMeta: {
      flex: 1,
      justifyContent: 'center',
    },
    pieceTitle: {
      fontSize: TypographyV2.body.size,
      fontFamily: Typography.family.bold,
      color: colors.textPrimary,
      marginBottom: Space.xs,
    },
    piecePriceRow: {
      marginBottom: Space.sm,
    },
    piecePriceLabel: {
      fontSize: TypographyV2.meta.size - 1,
      fontFamily: Typography.family.medium,
      color: colors.textMuted,
    },
    piecePriceValue: {
      fontSize: TypographyV2.sectionTitle.size,
      fontFamily: Typography.family.bold,
      color: colors.textPrimary,
      fontVariant: ['tabular-nums'],
    },
    switchPieceBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      paddingVertical: Space.xs,
    },
    switchPieceText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: Typography.family.semibold,
      color: colors.brand,
    },

    // ── Launch Timing Grid ──
    windowGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: Space.sm,
    },
    windowTile: {
      width: '48%',
      backgroundColor: colors.surfaceAlt,
      borderRadius: Radius.lg,
      borderWidth: Stroke.standard,
      borderColor: colors.border,
      padding: Space.sm,
    },
    windowTileSelected: {
      backgroundColor: colors.surface,
      borderColor: colors.brand,
      borderWidth: Stroke.emphasis,
    },
    windowTileTop: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: Space.xsSm,
    },
    windowIconWrap: {
      width: 28,
      height: 28,
      borderRadius: Radius.sm,
      backgroundColor: colors.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    windowIconWrapSelected: {
      backgroundColor: colors.brandSubtle,
    },
    windowBadge: {
      fontSize: TypographyV2.label.size,
      fontFamily: Typography.family.bold,
      color: colors.textMuted,
    },
    windowBadgeSelected: {
      color: colors.brand,
    },
    windowLabel: {
      fontSize: TypographyV2.meta.size,
      fontFamily: Typography.family.semibold,
      color: colors.textPrimary,
    },
    windowLabelSelected: {
      color: colors.textPrimary,
      fontFamily: Typography.family.bold,
    },

    // ── Traffic Insight ──
    trafficInsightBar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xsSm,
      backgroundColor: colors.brandSubtle,
      padding: Space.sm,
      borderRadius: Radius.md,
      marginTop: Space.sm,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.brandBorder,
    },
    trafficInsightText: {
      flex: 1,
      fontSize: TypographyV2.meta.size - 1,
      fontFamily: Typography.family.medium,
      color: colors.textPrimary,
      lineHeight: TypographyV2.meta.lineHeight,
    },

    // ── Duration Chips ──
    durationRow: {
      gap: Space.xs,
    },
    durationChip: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      backgroundColor: colors.surfaceAlt,
      borderRadius: Radius.md,
      paddingVertical: Space.sm,
      paddingHorizontal: Space.md,
      borderWidth: Stroke.standard,
      borderColor: colors.border,
    },
    durationChipSelected: {
      backgroundColor: colors.surface,
      borderColor: colors.brand,
      borderWidth: Stroke.emphasis,
    },
    durationChipLabel: {
      fontSize: TypographyV2.body.size,
      fontFamily: Typography.family.bold,
      color: colors.textPrimary,
    },
    durationChipLabelSelected: {
      color: colors.brand,
    },
    durationChipSub: {
      fontSize: TypographyV2.meta.size - 1,
      fontFamily: Typography.family.medium,
      color: colors.textMuted,
    },
    durationChipSubSelected: {
      color: colors.textSecondary,
    },

    // ── Recap Bar in Stage 1 ──
    recapBar: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surfaceAlt,
      borderRadius: Radius.md,
      padding: Space.xsSm,
      gap: Space.sm,
      marginBottom: Space.sm,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    recapImage: {
      width: ThumbSize.row,
      height: ThumbSize.row,
      borderRadius: Radius.sm,
    },
    recapMeta: {
      flex: 1,
    },
    recapTitle: {
      fontSize: TypographyV2.meta.size,
      fontFamily: Typography.family.bold,
      color: colors.textPrimary,
    },
    recapSchedule: {
      fontSize: TypographyV2.meta.size,
      fontFamily: Typography.family.medium,
      color: colors.brand,
      marginTop: Space.xxs,
    },
    recapEditBtn: {
      paddingHorizontal: Space.sm,
      paddingVertical: Space.xs,
    },
    recapEditText: {
      fontSize: TypographyV2.meta.size - 1,
      fontFamily: Typography.family.semibold,
      color: colors.brand,
    },

    // ── Input Card ──
    inputCard: {
      backgroundColor: colors.surfaceAlt,
      borderRadius: Radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      padding: Space.md,
      marginBottom: Space.sm,
    },
    // Minimum bid step — compact inline row inside the starting-floor card.
    bidStepRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      marginTop: Space.sm,
      paddingTop: Space.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
    },
    bidStepMeta: {
      flex: 1,
      gap: Space.xxs,
    },
    bidStepLabel: {
      fontSize: TypographyV2.body.size,
      fontFamily: Typography.family.semibold,
      color: colors.textPrimary,
    },
    bidStepHint: {
      fontSize: TypographyV2.meta.size - 1,
      fontFamily: Typography.family.regular,
      color: colors.textMuted,
    },
    bidStepInput: {
      width: Space.xxl * 3,
      flexShrink: 0,
    },
    izeConversionPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      marginTop: Space.xs,
      paddingVertical: Space.xxs,
    },
    izeConversionText: {
      fontSize: TypographyV2.meta.size - 1,
      fontFamily: Typography.family.medium,
      color: colors.textMuted,
      fontVariant: ['tabular-nums'],
    },
    presetChipsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      marginTop: Space.sm,
      flexWrap: 'wrap',
    },
    presetLabel: {
      fontSize: TypographyV2.label.size,
      fontFamily: Typography.family.semibold,
      color: colors.textMuted,
    },
    presetChip: {
      paddingHorizontal: Space.sm,
      paddingVertical: Space.xs,
      borderRadius: Radius.sm,
      backgroundColor: colors.surface,
      borderWidth: Stroke.standard,
      borderColor: colors.border,
    },
    presetChipText: {
      fontSize: TypographyV2.label.size,
      fontFamily: Typography.family.bold,
      color: colors.textPrimary,
    },
    presetChipClear: {
      paddingHorizontal: Space.sm,
      paddingVertical: Space.xs,
      borderRadius: Radius.sm,
      backgroundColor: 'transparent',
    },
    presetChipClearText: {
      fontSize: TypographyV2.label.size,
      fontFamily: Typography.family.bold,
      color: colors.dangerText,
    },

    // ── Buy Now Toggle ──
    buyNowToggleHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    buyNowInfoCol: {
      flex: 1,
      paddingRight: Space.sm,
    },
    buyNowTitle: {
      fontSize: TypographyV2.body.size,
      fontFamily: Typography.family.bold,
      color: colors.textPrimary,
    },
    buyNowDesc: {
      fontSize: TypographyV2.meta.size - 1,
      fontFamily: Typography.family.regular,
      color: colors.textMuted,
      marginTop: Space.xxs,
    },
    switchTrack: {
      width: 48,
      height: 28,
      borderRadius: Radius.full,
      backgroundColor: colors.border,
      padding: Space.xxs,
      justifyContent: 'center',
    },
    switchTrackActive: {
      backgroundColor: colors.brand,
    },
    switchThumb: {
      width: 24,
      height: 24,
      borderRadius: Radius.full,
      backgroundColor: colors.textInverse,
    },
    switchThumbActive: {
      alignSelf: 'flex-end',
    },
    buyNowInputWrap: {
      marginTop: Space.sm,
      paddingTop: Space.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
    },

    // ── Settlement Guarantee Card ──
    settlementCard: {
      backgroundColor: colors.surfaceAlt,
      borderRadius: Radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      padding: Space.md,
      marginTop: Space.sm,
      gap: Space.xsSm,
    },
    settlementHeading: {
      fontSize: TypographyV2.label.size,
      fontFamily: Typography.family.bold,
      color: colors.textMuted,
      marginBottom: Space.xxs,
    },
    settlementRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xsSm,
    },
    settlementLabel: {
      flex: 1,
      fontSize: TypographyV2.meta.size,
      fontFamily: Typography.family.medium,
      color: colors.textSecondary,
    },
    settlementValue: {
      fontSize: TypographyV2.meta.size,
      fontFamily: Typography.family.bold,
      color: colors.textPrimary,
    },

    // ── Sticky Bottom Dock ──
    bottomDock: {
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm,
      backgroundColor: colors.surface,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
      // Wave-34 item 10 (VNT-012): the hand-rolled r8/e8 upward cast is the
      // published dock rung — floating's light with the offset aimed at the
      // content the dock actually sits above.
      ...Elevation.dock },
    dockFullBtn: {
      width: '100%',
    },
    dockActionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
    },
    dockBackBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      paddingHorizontal: Space.md,
      paddingVertical: Space.smMd,
      borderRadius: Radius.md,
      backgroundColor: colors.surfaceAlt,
      borderWidth: Stroke.standard,
      borderColor: colors.border,
    },
    dockBackText: {
      fontSize: TypographyV2.body.size,
      fontFamily: Typography.family.semibold,
      color: colors.textPrimary,
    },
    dockSubmitBtn: {
      flex: 1,
    },

    // ── Result Overlay ──
    resultOverlay: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: colors.overlay,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: Space.lg,
      zIndex: ZIndex.sticky,
    },
    resultCard: {
      width: '100%',
      maxWidth: 400,
      backgroundColor: colors.surface,
      borderRadius: Radius.xl,
      borderWidth: Stroke.standard,
      borderColor: colors.border,
      padding: Space.lg,
      alignItems: 'center',
    },
    resultBadgeWrap: {
      width: 56,
      height: 56,
      borderRadius: Radius.xl,
      backgroundColor: colors.warningSubtle,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: Space.sm,
    },
    resultTitle: {
      fontSize: TypographyV2.screenTitle.size,
      fontFamily: Typography.family.bold,
      color: colors.textPrimary,
    },
    resultSubtitle: {
      fontSize: TypographyV2.meta.size,
      fontFamily: Typography.family.medium,
      color: colors.brand,
      marginTop: Space.xxs,
      marginBottom: Space.md,
    },
    resultImage: {
      width: '100%',
      height: 160,
      borderRadius: Radius.lg,
      marginBottom: Space.sm,
    },
    resultPieceName: {
      fontSize: TypographyV2.body.size,
      fontFamily: Typography.family.bold,
      color: colors.textPrimary,
      textAlign: 'center',
      marginBottom: Space.md,
    },
    resultSummaryTable: {
      width: '100%',
      backgroundColor: colors.surfaceAlt,
      borderRadius: Radius.md,
      padding: Space.smMd,
      gap: Space.xs,
      marginBottom: Space.lg,
    },
    resultSummaryRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    resultSummaryLabel: {
      fontSize: TypographyV2.label.size,
      fontFamily: Typography.family.bold,
      color: colors.textMuted,
    },
    resultSummaryValue: {
      fontSize: TypographyV2.body.size,
      fontFamily: Typography.family.bold,
      color: colors.textPrimary,
      fontVariant: ['tabular-nums'],
    },
    resultActions: {
      width: '100%',
      gap: Space.xsSm,
    },
    resultPrimaryBtn: {
      width: '100%',
    },
    resultSecondaryBtn: {
      width: '100%',
    },
    // Inline money-field errors — Depop pattern, the field itself flags
    // rather than the submit surfacing a toast once.
    fieldError: {
      fontSize: TypographyV2.meta.size,
      fontFamily: Typography.family.semibold,
      color: colors.dangerText,
      marginTop: Space.xs,
    },
    dockActionCol: {
      flexDirection: 'column',
      gap: Space.xs,
    },
    dockBlockReason: {
      fontSize: TypographyV2.meta.size,
      fontFamily: Typography.family.semibold,
      color: colors.dangerText,
      textAlign: 'center',
    },
  });
}