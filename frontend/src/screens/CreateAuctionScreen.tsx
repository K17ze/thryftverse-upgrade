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
import { useNavigation, useRoute, useFocusEffect, RouteProp } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQueryClient } from '@tanstack/react-query';
import { RootStackParamList } from '../navigation/types';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { useStore } from '../store/useStore';
import { useToast } from '../context/ToastContext';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { useCurrencyContext } from '../context/CurrencyContext';
import { toFiat, toIze, formatIzeAmount } from '../utils/currency';
import { CachedImage } from '../components/CachedImage';
import { getListingCoverUri } from '../utils/media';
import { AppButton } from '../components/ui/AppButton';
import { PriceInput } from '../components/ui/PriceInput';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { Control, Elevation, HitSlop, LetterSpacing, Radius, Space, Stroke, Typography, ZIndex, ThumbSize, MediaTile } from '../theme/designTokens';
import { IconSize } from '../theme/iconTokens';
import { AppIcon } from '../components/common/AppIcon';
import { TypographyV2 } from '../theme/typography.v2';
import {
  createAuction,
  lookupAuctionLaunchByIdempotencyKey,
  type AuctionLaunchLookupValue,
} from '../services/marketApi';
import { fetchJson, isMutationOutcomeUnknown, parseApiError } from '../lib/apiClient';
import {
  friendlyBackendError,
  mapBackendListingToListing,
  type BackendListingRow,
} from '../services/listingMapper';
import { IS_INTEGRATION_TRUTH_MODE } from '../constants/runtimeFlags';
import { useUnknownOutcomeReconciliation } from '../hooks/useUnknownOutcomeReconciliation';
import { createStableId } from '../utils/createStableId';
import { formatShortDate, formatTime } from '../utils/dateFormat';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { EmptyState } from '../components/EmptyState';
import { KeyboardAwareScrollView } from '../platform/keyboard/KeyboardProvider';
import { queryKeys } from '../platform/server/queryKeys';
import { AuctionBidLadderPreview } from '../components/auction/AuctionBidLadderPreview';
import { AuctionListingPickerSheet } from '../components/auction/create/AuctionListingPickerSheet';
import {
  buildAuctionPayloadAmounts,
  validateAuctionDraft,
  auctionDraftFingerprint,
  selectPickerListings,
  buildAuctionPrefillSeed,
  resolveAuctionBidStepPreview,
  isAuctionDraftPersistable,
  parseAuctionDraftSnapshot,
  AUCTION_DRAFT_PERSIST_DEBOUNCE_MS,
  AUCTION_DRAFT_STORAGE_KEY,
  type AuctionAntiSnipingMode,
  type AuctionDraftField,
  type AuctionDraftErrorKey,
  type AuctionDraftSnapshot,
  type AuctionPickerPiece,
} from '../components/auction/create/auctionDraft';
import { MAX_SELLER_BID_INCREMENT_GBP } from '../../../packages/domain/auctionBidIncrement';
import { haptics } from '../utils/haptics';
import AsyncStorage from '@react-native-async-storage/async-storage';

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
  const queryClient = useQueryClient();

  const currentUser = useStore((state) => state.currentUser);
  const sellerId = currentUser?.id;

  // The piece picker reads the seller's OWN inventory (GET /seller/listings),
  // not the app-wide listings context: that context is the buyer home feed —
  // a ranked, paginated discovery projection that can silently omit the
  // seller's own pieces. A picker built on it loses inventory the seller can
  // actually auction, and an empty picker then reads as "you own nothing".
  const [sellerListings, setSellerListings] = useState<AuctionPickerPiece[]>([]);
  const [inventoryState, setInventoryState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const reloadInventory = useCallback(async () => {
    if (!sellerId) {
      setSellerListings([]);
      setInventoryState('ready');
      return;
    }
    try {
      const payload = await fetchJson<{ items?: unknown[] }>('/seller/listings');
      const rows = Array.isArray(payload.items) ? payload.items : [];
      const mapped: AuctionPickerPiece[] = [];
      for (const row of rows) {
        let listing: ReturnType<typeof mapBackendListingToListing>;
        try {
          listing = mapBackendListingToListing(row as BackendListingRow);
        } catch {
          // A row without a stable identity cannot be offered as a piece —
          // the same rule the shared mapper applies, kept local to this read.
          continue;
        }
        // The wire mapper keeps absent commercial facts as null; the picker
        // offers a piece only when the row states the facts a lot needs —
        // identity, title, owner and a price to open from. A row missing any
        // of them is dropped here, not coerced into a fabricatable placeholder.
        if (!listing.id || !listing.title || listing.price == null || !listing.sellerId) continue;
        mapped.push({
          id: listing.id,
          title: listing.title,
          brand: listing.brand ?? null,
          images: listing.images ?? [],
          price: listing.price,
          sellerId: listing.sellerId,
          status: listing.status ?? null,
        });
      }
      setSellerListings(mapped);
      setInventoryState('ready');
    } catch (error) {
      // A failed read keeps the last-good rows — a dropped response must not
      // empty the picker — and marks the source failed so an empty picker can
      // say the read failed instead of claiming the seller owns nothing.
      setInventoryState('failed');
      if (IS_INTEGRATION_TRUTH_MODE) {
        console.warn(
          `[CreateAuctionScreen] seller inventory read failed: ${friendlyBackendError(error)}`,
        );
      }
    }
  }, [sellerId]);

  // Re-read on every focus: the seller may have listed, sold or paused a
  // piece on another surface while this screen sat in the stack.
  useFocusEffect(
    useCallback(() => {
      void reloadInventory();
    }, [reloadInventory]),
  );

  // Owner + eligibility in one shared rule: selectPickerListings keeps the
  // acting seller's own rows and applies isAuctionPickerEligibleStatus (the
  // lot engine's vocabulary) so no ineligible piece is ever offered here.
  const pickerListings = useMemo(
    () => selectPickerListings(sellerListings, sellerId),
    [sellerListings, sellerId],
  );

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
  const [antiSnipingMode, setAntiSnipingMode] = useState<AuctionAntiSnipingMode>('standard');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [stage, setStage] = useState<0 | 1>(0); // 0: Drop & Schedule, 1: Economics & Ladder
  const [showItemPicker, setShowItemPicker] = useState(false);
  // Depop-style per-field validity: submit stays disabled while a field is
  // wrong and each wrong field carries its own error under it, not a toast
  // fired once at submit time.
  const [fieldTouched, setFieldTouched] = useState<Partial<Record<AuctionDraftField, boolean>>>({});
  const [launchAttempted, setLaunchAttempted] = useState(false);
  // Live draft validity — same rules the launch path enforces, evaluated on
  // every keystroke so fields can flag themselves and the dock can gate.
  // Declared here, ahead of every consumer: the draft-persistence effect
  // below reads it in its dependency array, which evaluates at render time.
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
  // One idempotency key per draft fingerprint: a retried launch after a
  // failed request must reuse the same key, and a materially changed draft
  // must get a fresh one — regenerating on every attempt defeats the
  // server's deduplication, never rotating it would dedupe two different
  // auctions.
  const idempotencyKeyRef = useRef(createStableId());
  const fingerprintRef = useRef('');
  /* A launch has three endings, and this screen used to know two of them: the route
   * created a lot, or the route said no. The third — the request left and no answer
   * came back — was reported as a failure, which is the one reading that is certainly
   * wrong. The lot may already be live. The seller is then told to retry a launch that
   * may already have happened, and the only thing standing between them and two live
   * auctions is a key they never see. */
  const [launchUncertain, setLaunchUncertain] = useState(false);
  const mountedRef = useRef(true);
  const { reconcile } = useUnknownOutcomeReconciliation();
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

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
  // filled silently: the seller picks through the sheet. While the owner-
  // scoped read is in flight the set is not yet known, so an in-flight
  // first read must not clear a selection the route handed us.
  useEffect(() => {
    if (!selectedListingId) return;
    if (inventoryState === 'loading' && !pickerListings.length) return;
    if (!pickerListings.some((item) => item.id === selectedListingId)) {
      setSelectedListingId('');
    }
  }, [inventoryState, pickerListings, selectedListingId]);

  const selectedListing = useMemo(
    () => pickerListings.find((item) => item.id === selectedListingId),
    [selectedListingId, pickerListings]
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

  // ── Launch-draft durability ────────────────────────────────────────
  // The draft above — piece, timing, price ladder, reserve, Buy Now,
  // anti-sniping policy — plus the (fingerprint → idempotency-key) pairing
  // now persists: a killed or backgrounded screen restores instead of
  // starting clean, and a launch retried after a restart keeps the key the
  // route already saw for that exact draft (the restart-safe half of the
  // unknown-outcome story this screen's reconcile pass starts in-session).
  // The record is seller-guarded, versioned and shape-checked on the way
  // back in (parseAuctionDraftSnapshot) — an unreadable record opens clean.

  const [draftRestored, setDraftRestored] = useState(false);
  // Autosave must not race the restore read: until the restore attempt has
  // settled, the screen's state is still the empty default and writing it
  // would erase the saved draft.
  const restoreSettledRef = useRef(false);
  const draftWriteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingDraftWriteRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (restoreSettledRef.current) return;
    // A route-provided piece or sell-form prefill is the seller's fresh
    // intent for this entry — a saved draft must not overwrite it.
    if (initialListingId || route.params?.auctionPrefill) {
      restoreSettledRef.current = true;
      return;
    }
    // Without a named owner there is no sellerId to guard the record with.
    if (!sellerId) return;

    let cancelled = false;
    void (async () => {
      try {
        const raw = await AsyncStorage.getItem(AUCTION_DRAFT_STORAGE_KEY);
        if (cancelled || !raw) return;
        const snapshot = parseAuctionDraftSnapshot(JSON.parse(raw), sellerId);
        if (!snapshot) return;

        setSelectedListingId(snapshot.listingId);
        setStartInMinutes(snapshot.startInMinutes);
        setDurationHours(snapshot.durationHours);
        setStartingBidInput(snapshot.fields.startingBidInput);
        setReservePriceInput(snapshot.fields.reservePriceInput);
        setBuyNowEnabled(snapshot.fields.buyNowEnabled);
        setBuyNowInput(snapshot.fields.buyNowInput);
        setMinIncrementInput(snapshot.fields.minIncrementInput);
        setAntiSnipingMode(snapshot.antiSnipingMode);
        // Seed the piece-defaults guard: the restored prices belong to the
        // restored piece, and the defaults pass must not recompute them
        // over from the piece's catalogue price.
        defaultsForRef.current = snapshot.listingId;
        // Seed the idempotency pairing — the persisted key is the one the
        // launch path would send for this exact draft. Rotating it here
        // would defeat the restart-safe retry the record exists for.
        fingerprintRef.current = snapshot.fingerprint;
        idempotencyKeyRef.current = snapshot.idempotencyKey;
        setDraftRestored(true);
      } catch {
        // An unreadable or wrong-shaped record is not a draft — the
        // screen opens clean rather than guessing at its contents.
      } finally {
        if (!cancelled) restoreSettledRef.current = true;
      }
    })();
    return () => { cancelled = true; };
    // Params are fixed for the lifetime of this route entry (same rule the
    // prefill seed above applies).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialListingId, sellerId]);

  useEffect(() => {
    if (!restoreSettledRef.current || resultData) return;
    // The snapshot is built from this render's values — the timeout fires
    // with exactly the draft the seller paused on, never a later one.
    // Without a named owner this session manages no record — it neither
    // writes nor deletes (a guest deep-linking here must not erase the
    // owner's draft).
    const persistable = isAuctionDraftPersistable(draftFields, selectedListingId);
    const write: (() => void) | null = !sellerId
      ? null
      : persistable
      ? () => {
          const fingerprint = auctionDraftFingerprint(draftFields, {
            listingId: selectedListingId,
            startInMinutes,
            durationHours,
            antiSnipingMode,
          });
          // Same rotation rule the launch path enforces: a materially
          // changed draft never rides the previous draft's key. Doing it
          // here (not only at launch) keeps the persisted pair consistent
          // at every moment — which is what makes the pairing survivable
          // across a restart.
          if (fingerprintRef.current !== fingerprint) {
            fingerprintRef.current = fingerprint;
            idempotencyKeyRef.current = createStableId();
          }
          const snapshot: AuctionDraftSnapshot = {
            v: 1,
            sellerId,
            fields: draftFields,
            listingId: selectedListingId,
            startInMinutes,
            durationHours,
            antiSnipingMode,
            fingerprint,
            idempotencyKey: idempotencyKeyRef.current,
            savedAt: Date.now(),
          };
          void AsyncStorage.setItem(
            AUCTION_DRAFT_STORAGE_KEY,
            JSON.stringify(snapshot),
          ).catch(() => {
            // A failed draft write is not a failed screen — the launch
            // path never depends on this record.
          });
        }
      : // A draft that lost its piece or its bid holds nothing worth
        // keeping — drop the record so a dead piece never resurrects.
        () => {
          void AsyncStorage.removeItem(AUCTION_DRAFT_STORAGE_KEY).catch(() => undefined);
        };

    pendingDraftWriteRef.current = write;
    if (draftWriteTimerRef.current) clearTimeout(draftWriteTimerRef.current);
    draftWriteTimerRef.current = setTimeout(() => {
      draftWriteTimerRef.current = null;
      const pending = pendingDraftWriteRef.current;
      pendingDraftWriteRef.current = null;
      pending?.();
    }, AUCTION_DRAFT_PERSIST_DEBOUNCE_MS);
  }, [
    selectedListingId,
    startInMinutes,
    durationHours,
    startingBidInput,
    reservePriceInput,
    buyNowEnabled,
    buyNowInput,
    minIncrementInput,
    antiSnipingMode,
    draftFields,
    resultData,
    sellerId,
  ]);

  // Unmount: flush the tail of a fast edit so the last pause is never lost
  // inside the debounce window (the sell department's own rule).
  useEffect(() => {
    return () => {
      if (draftWriteTimerRef.current) {
        clearTimeout(draftWriteTimerRef.current);
        draftWriteTimerRef.current = null;
      }
      pendingDraftWriteRef.current?.();
      pendingDraftWriteRef.current = null;
    };
  }, []);

  /** "Start fresh" — the explicit end of a restored draft: the record is
   *  deleted and the form returns to the same defaults the screen opens
   *  with. The seller chose to lose it; the surface says so and does it. */
  const discardRestoredDraft = useCallback(() => {
    void AsyncStorage.removeItem(AUCTION_DRAFT_STORAGE_KEY).catch(() => undefined);
    setDraftRestored(false);
    setSelectedListingId(initialListingId);
    setStartInMinutes(0);
    setDurationHours(auctionPrefillSeed.durationHours ?? 6);
    setStartingBidInput(auctionPrefillSeed.startingBidInput ?? '');
    setReservePriceInput(auctionPrefillSeed.reservePriceInput ?? '');
    setBuyNowEnabled(true);
    setBuyNowInput('');
    setMinIncrementInput('');
    setAntiSnipingMode('standard');
    defaultsForRef.current = initialListingId || null;
    fingerprintRef.current = '';
    idempotencyKeyRef.current = createStableId();
    setFieldTouched({});
    setLaunchAttempted(false);
  }, [auctionPrefillSeed, initialListingId]);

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
      maxIncrementDisplay: fromGbpToDisplay(MAX_SELLER_BID_INCREMENT_GBP),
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
    setLaunchUncertain(false);

    /** The result moment, built from the draft the seller just submitted. Used by the
     *  reconciled path as well: a confirmed launch is the same lot, described the same
     *  way, and the seller should not get a lesser confirmation because their response
     *  was lost on the way back. */
    const completeLaunch = (auctionId: string) => {
      // The draft was consumed by the launch — cancel any pending autosave
      // and delete the record so this form does not offer to restore a lot
      // that already exists.
      if (draftWriteTimerRef.current) {
        clearTimeout(draftWriteTimerRef.current);
        draftWriteTimerRef.current = null;
      }
      pendingDraftWriteRef.current = null;
      void AsyncStorage.removeItem(AUCTION_DRAFT_STORAGE_KEY).catch(() => undefined);
      setDraftRestored(false);

      const startLabel =
        startInMinutes === 0
          ? t('auction.create.liveImmediately')
          : scheduledStartLabel ?? t('auction.create.startsInMinutes', { minutes: startInMinutes });
      const durationOpt = DURATION_OPTIONS.find((d) => d.hours === durationHours);
      const durationLabel = durationOpt
        ? t(durationOpt.labelKey, { defaultValue: durationOpt.label })
        : t('auction.create.durationFallback', { hours: durationHours });

      setResultData({
        auctionId,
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
      void reloadInventory();
      void queryClient.invalidateQueries({ queryKey: queryKeys.listing.detail(selectedListing.id) });
      // No auction-home invalidation here: no query owns that key. The auction surfaces read through their
      // own focus refresh, which is what actually re-fetches the board when the seller lands on it.
    };

    try {
      const result = await createAuction({
        listingId: selectedListing.id,
        startsAt: new Date(startsAtMs).toISOString(),
        endsAt: new Date(endsAtMs).toISOString(),
        startingBidGbp: amounts.startingBidGbp,
        idempotencyKey,
        // The step is always stated: a blank field means the tier for this lot's opening price, which
        // is what the preview showed and what the ladder promised.
        minIncrementGbp: amounts.minIncrementGbp,
        ...(amounts.reservePriceGbp ? { reservePriceGbp: amounts.reservePriceGbp } : {}),
        ...(amounts.buyNowPriceGbp ? { buyNowPriceGbp: amounts.buyNowPriceGbp } : {}),
        antiSniping: ANTI_SNIPING_PRESETS[antiSnipingMode],
      });
      completeLaunch(result.id);
    } catch (err) {
      const parsed = parseApiError(err, t('auction.create.launchFailed'));

      if (!isMutationOutcomeUnknown(parsed)) {
        // The route read the request and declined it. Nothing was created, the reason is
        // known, and the seller can fix it and try again.
        show(parsed.message, 'error');
      } else {
        /* No answer came back. The key is unchanged for an unchanged draft, and the route
         * replays a same-key launch against `auctions.idempotency_key` under a partial
         * unique index, so a retry cannot create a second lot. That makes retrying safe —
         * it does not make the answer known. Ask for the answer first.
         *
         * The lookup can only prove existence: the launch commits its keyed row behind the
         * listing lock, so an invisible row is not proof of absence. There is deliberately
         * no "wasn't created" branch here — an unanswered reconciliation leaves the honest
         * uncertain panel on screen (the lot may already be live), and launching the
         * unchanged draft again replays the same key. */
        setLaunchUncertain(true);
        const outcome = await reconcile<AuctionLaunchLookupValue>({
          lookup: () => lookupAuctionLaunchByIdempotencyKey(idempotencyKey),
          onAcknowledged: (auction) => {
            // The server's own row proves the lot exists. Nothing else about this outcome
            // is uncertain.
            setLaunchUncertain(false);
            completeLaunch(auction.id);
          },
          shouldContinue: () => mountedRef.current,
        });
        if (outcome.outcome === 'unresolved') {
          // Still unknown after the reconciliation window. The honest state is left on
          // screen: the seller can look, and the draft is intact so launching again stays safe.
          haptics.error();
        }
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const previewImage = selectedListing ? getListingCoverUri(selectedListing.images, '') : '';
  const startingBidNum = Number(startingBidInput) || 0;
  const reservePriceNum = reservePriceInput ? Number(reservePriceInput) : undefined;
  const buyNowPriceNum = buyNowEnabled && buyNowInput ? Number(buyNowInput) : undefined;

  // Absolute scheduled start (eBay: "Scheduled start %1$s at %2$s") — a
  // relative "In 180m" forces the seller to do clock arithmetic; print the actual wall-clock moment the
  // auction goes live. Both halves come from the app's date authority: named formats chosen for a moment
  // that is later today or in the next few days, read in the reader's language, rather than Intl options
  // assembled at the call site from the phone's locale.
  const scheduledStartLabel = useMemo(() => {
    if (startInMinutes === 0) return null;
    const start = new Date(Date.now() + startInMinutes * 60 * 1000);
    return t('auction.create.scheduledStart', {
      date: formatShortDate(start),
      time: formatTime(start),
    });
  }, [startInMinutes, t]);

  // What the bid step will really be. Resolved through the shared bid-increment authority in GBP —
  // the currency a lot is stored and bid in — because the price tiers are GBP-denominated and the
  // seller's own step is a FLOOR: the app never lets a lot be outbid by less than the tier for its
  // price. The preview and the launched auction take the answer from this one call, so the ladder
  // cannot promise a bid the route would reject.
  const bidStep = useMemo(
    () => resolveAuctionBidStepPreview(draftFields, { toGbp: fromDisplayToGbp }),
    [draftFields, fromDisplayToGbp],
  );
  const enforcedStepDisplay = bidStep ? fromGbpToDisplay(bidStep.enforcedStepGbp) : 0;
  const draftCheck = useMemo(
    () =>
      validateAuctionDraft(draftFields, {
        maxIncrementDisplay: fromGbpToDisplay(MAX_SELLER_BID_INCREMENT_GBP),
      }),
    [draftFields, fromGbpToDisplay],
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
        {!pickerListings.length ? (
          inventoryState === 'failed' ? (
            // The read failed — the honest state is "we could not look", not
            // "you own nothing". Retry re-issues the same owner-scoped read.
            // The two sentences below are inline fallback copy in the pattern
            // this screen family already uses for utility states its catalogue
            // round has not registered yet (ScopeComposition: "No auctions in
            // this view"); the Retry label is a catalogued common key.
            <View style={styles.emptyWrap}>
              <EmptyState
                icon="cloud-offline-outline"
                title="Couldn't load your listings"
                subtitle="Check your connection and try again."
                ctaLabel={t('common:buttons.retry')}
                onCtaPress={() => void reloadInventory()}
              />
            </View>
          ) : inventoryState === 'loading' ? (
            // The owner-scoped read has not answered yet. Claiming "no
            // listings" here would assert a fact about the seller's
            // inventory this screen does not know.
            <View style={styles.emptyWrap}>
              <Text style={styles.inventoryStatusText}>
                {t('common:states.loading')}
              </Text>
            </View>
          ) : (
            <View style={styles.emptyWrap}>
              <EmptyState
                icon="bag-handle-outline"
                title={t('auction.create.emptyTitle')}
                subtitle={t('auction.create.emptySubtitle')}
                ctaLabel={t('auction.create.emptyCta')}
                onCtaPress={() => navigation.navigate('Sell')}
              />
            </View>
          )
        ) : (
          <>
            {/* Restored-draft notice — a statement about the form's own
                state, set apart by a hairline rather than a surface, and
                paired with the way out ("Start fresh"). It appears exactly
                once, on the entry where a draft was actually restored, and
                disappears the moment the seller acts on either side. */}
            {draftRestored && !resultData && (
              <View
                testID="auction-draft-restored"
                style={[styles.draftRestoredRow, { borderBottomColor: colors.border }]}
              >
                <Text style={[styles.draftRestoredText, { color: colors.textSecondary }]}>
                  {t('auction.create.draftRestored')}
                </Text>
                <Pressable
                  onPress={discardRestoredDraft}
                  hitSlop={{ top: 8, bottom: 8, left: 12, right: 12 }}
                  accessibilityRole="button"
                  accessibilityLabel={t('auction.create.draftDiscardCta')}
                  accessibilityHint={t('auction.create.draftDiscardHint')}
                >
                  <Text style={[styles.draftDiscardText, { color: colors.brand }]}>
                    {t('auction.create.draftDiscardCta')}
                  </Text>
                </Pressable>
              </View>
            )}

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

                    {(pickerListings.length > 1 || !selectedListing) && (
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
                            ? t('auction.create.switchPiece', { count: pickerListings.length })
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

                  {/* Minimum bid step — optional override. The placeholder carries the step that
                      applies if the field is left alone, and the note below appears when the seller's
                      own figure is below the tier for this price: their number is a floor, and the app
                      says which figure it will enforce rather than accepting theirs and quietly using
                      another. */}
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
                        placeholder={enforcedStepDisplay.toFixed(2)}
                        accessibilityLabel={t('auction.create.minBidStepA11y')}
                      />
                    </View>
                  </View>
                  {fieldError('increment') ? (
                    <Text style={styles.fieldError} accessibilityLiveRegion="polite">
                      {fieldError('increment')}
                    </Text>
                  ) : bidStep?.stepRaisedAboveSeller ? (
                    <Text style={styles.bidStepNote} accessibilityLiveRegion="polite">
                      {t('auction.create.minStepRaisedToTier', {
                        amount: formatFromFiat(bidStep.enforcedStepGbp, 'GBP'),
                      })}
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

                {/* 4. Bid progression — every figure here is the one the launched lot will carry. */}
                <AuctionBidLadderPreview
                  startingBid={startingBidNum}
                  enforcedStep={enforcedStepDisplay}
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
      {pickerListings.length > 0 && !resultData && (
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
              {/* The one outcome the app cannot state as a fact, stated as what it is. A toast
                  would be gone before the seller had finished reading it, and this state outlives
                  the attempt — the lot may already be live. */}
              {launchUncertain ? (
                <View style={styles.dockUncertain} accessibilityLiveRegion="polite">
                  <Text style={styles.dockUncertainTitle}>{t('auction.create.outcomeUnknownTitle')}</Text>
                  <Text style={styles.dockUncertainBody}>{t('auction.create.outcomeUnknownBody')}</Text>
                  <Pressable
                    style={styles.dockUncertainAction}
                    hitSlop={HitSlop.around(TypographyV2.meta.lineHeight)}
                    onPress={() => {
                      haptics.tap();
                      navigation.navigate('SellerAuctionCentre');
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={t('auction.create.outcomeUnknownActionA11y')}>
                    <Text style={styles.dockUncertainActionText}>{t('auction.create.outcomeUnknownAction')}</Text>
                  </Pressable>
                </View>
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
        visible={showItemPicker && pickerListings.length > 0}
        listings={pickerListings}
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
    // The restored-draft line sits on the section keyline like the content
    // below it, closed by a hairline — a fact about the form, not a panel.
    draftRestoredRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: Space.md,
      paddingHorizontal: Space.md,
      paddingTop: Space.sm,
      paddingBottom: Space.sm,
      borderBottomWidth: StyleSheet.hairlineWidth,
    },
    draftRestoredText: {
      flex: 1,
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: Typography.family.regular,
    },
    draftDiscardText: {
      fontSize: TypographyV2.label.size,
      lineHeight: TypographyV2.label.lineHeight,
      fontFamily: Typography.family.semibold,
    },
    emptyWrap: {
      paddingTop: Space.xxl,
    },
    inventoryStatusText: {
      paddingTop: Space.xl,
      textAlign: 'center',
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textSecondary,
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
    bidStepNote: {
      // Not an error. The seller's figure stands as a floor and the app raises it to the tier for this
      // price, so this is a correction in secondary text — never the field-error treatment.
      marginTop: Space.xs,
      fontSize: TypographyV2.meta.size - 1,
      fontFamily: Typography.family.medium,
      color: colors.textSecondary,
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
    /* The unconfirmed launch reads as text in the dock, not as a panel inside it: the
       dock is one column of reading, and a bordered box would give a warning more
       weight than the action it is standing next to. Same type scale as the block
       reason, warning tone because the fact at stake is a lot that may be live. */
    dockUncertain: {
      flexDirection: 'column',
      gap: Space.xxs,
    },
    dockUncertainTitle: {
      fontSize: TypographyV2.meta.size,
      fontFamily: Typography.family.semibold,
      color: colors.warningText,
      textAlign: 'center',
    },
    dockUncertainBody: {
      fontSize: TypographyV2.meta.size,
      fontFamily: Typography.family.regular,
      color: colors.textSecondary,
      lineHeight: TypographyV2.meta.lineHeight,
      textAlign: 'center',
    },
    /* The visible shape stays a line of text and the hit area is derived from it,
       which is what the token table asks for: a text action declares no box of its
       own, so declaring one would only be a number with a name attached. */
    dockUncertainAction: {
      alignSelf: 'center',
    },
    dockUncertainActionText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: Typography.family.semibold,
      color: colors.textPrimary,
    },
  });
}