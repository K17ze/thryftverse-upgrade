import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import React, { useMemo } from 'react';
import {
  createSmartSellPolicy,
  listSmartSellPolicies,
  pauseSmartSellPolicy,
  resumeSmartSellPolicy,
  type ServerSmartSellPolicy } from '../services/smartSellApi';
import { getListingInterest } from '../services/listingInterestApi';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  StatusBar,
  TextInput,
  useWindowDimensions,
  Share } from 'react-native';
import { useNavigation, useRoute, useFocusEffect, RouteProp } from '@react-navigation/native';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { EmptyState } from '../components/EmptyState';
import { ProductDetailSkeleton } from '../components/product/ProductDetailSkeleton';
import { AppButton } from '../components/ui/AppButton';
import { FlagshipNavigationRow } from '../components/flagship/FlagshipNavigationRow';
import { FlagshipMetricLine } from '../components/flagship/FlagshipMetricLine';
import { FlagshipFormSection } from '../components/flagship/FlagshipFormSection';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { RootStackParamList } from '../navigation/types';
import { openProductDetail } from '../platform/product/openProductDetail';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { useToast } from '../context/ToastContext';
import { CachedImage } from '../components/CachedImage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Space,
  Radius,
  Control,
  LetterSpacing,
  Numeric,
  MediaTile,
  FontFamily } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { fetchListingByIdFromApi, patchListingOnApi, deleteListingOnApi, relistListingOnApi, duplicateListingOnApi, unscheduleListingOnApi, scheduleListingOnApi, fetchListingSoldComparables, type ListingApiItem, type ListingSoldComparables } from '../services/listingsApi';
import {
  isOwnerHeldStatus,
  isScheduledStatus,
  isSoldBucketStatus,
  listingStatusExplanationKey,
  listingStatusLabelKey,
  resolveListingStatus,
} from '../../../packages/domain/listingStatus';
import {
  isListingHoldRefusalCode,
  listingHoldExplanationKey,
  listingHoldLabelKey,
  listingHoldOf,
} from '../../../packages/domain/listingHold';
import { listingRowActions } from '../hooks/inventory/types';
import { sendOfferToLikersOnApi } from '../services/listingOffersApi';
import { OfferToLikersSheet } from '../components/product/OfferToLikersSheet';
import { CouponBlastSheet } from '../components/promotions/CouponBlastSheet';
import { PromoteListingSheet } from '../components/promotions';
import { useSellerPromotions } from '../hooks/inventory/useSellerPromotions';
import { seedSellDraftFromListing } from '../utils/sellDraftSeed';
import { ApiRequestError } from '../lib/apiClient';
import { createStableId } from '../utils/createStableId';
import { haptics } from '../utils/haptics';
import { useStore } from '../store/useStore';
import { useBackendData } from '../context/BackendDataContext';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../platform/server/queryKeys';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { ConfirmationSheet } from '../components/ConfirmationSheet';
import { ActionSheet, BottomSheet } from '../components/sheets';
import { ScheduleListingSheet } from '../components/listing/ScheduleListingSheet';
import { AppIcon } from '../components/common/AppIcon';
import { AppIconButton } from '../components/common/AppIconButton';
import { IconSize } from '../theme/iconTokens';
import { buildListingShareUrl } from '../components/share';


type RouteT = RouteProp<RootStackParamList, 'ManageListing'>;

export default function ManageListingScreen() {
  const { colors, isDark } = useAppTheme();
  const { width: SCREEN_W } = useWindowDimensions();
  const styles = useMemo(() => createStyles(colors, SCREEN_W), [colors, SCREEN_W]);
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteT>();
  const insets = useSafeAreaInsets();
  const { currencyCode, formatFromFiat } = useFormattedPrice();
  const reducedMotion = useReducedMotion();
  const { show } = useToast();
  const { t: tl } = useAppTranslation('listing');
  // The promotion toast is inventory copy, so it is asked through the inventory namespace:
  // the maintained catalogue holds that string in every language this app ships, the flat
  // table holds it in English only.
  const { t: ti } = useAppTranslation('inventory');
  const { itemId, listingKind } = route.params;
  const { refreshListings } = useBackendData();
  const queryClient = useQueryClient();

  const [item, setItem] = React.useState<ListingApiItem | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);

  // ── Offer automation (Smart Sell) — the listing's policy, if any ──
  // Depop surfaces auto-response on the seller's listing page; the policy
  // machinery (floor, counter rounds, decision audit) already lives in
  // smartSellApi. The row renders ONLY when a policy exists — no policy,
  // nothing to manage, nothing shown (fail-closed, no dead chevron).
  const [smartSellPolicy, setSmartSellPolicy] = React.useState<ServerSmartSellPolicy | null>(null);
  const [smartSellBusy, setSmartSellBusy] = React.useState(false);

  // ── Buyer interest on a sold listing (ask-to-buy demand) ──
  // The rows the sold PDP's "Show interest" taps wrote, read back for the
  // seller: the demand count behind the relist decision. Fail-closed —
  // no rows, no metric; the count is the row, never an estimate.
  const [soldInterestCount, setSoldInterestCount] = React.useState(0);

  React.useEffect(() => {
    let cancelled = false;
    listSmartSellPolicies()
      .then((policies) => {
        if (cancelled) return;
        setSmartSellPolicy(
          policies.find((p) => p.listingId === itemId && p.status !== 'cancelled') ?? null,
        );
      })
      .catch(() => { /* fail-closed: no policy row, no section */ });
    return () => { cancelled = true; };
  }, [itemId]);

  // The interest read runs only for a sold listing — the one state where
  // the ask-to-buy rows exist. A failed read leaves the count at zero
  // (no metric), never a guessed demand. Optional-chained: this block
  // renders before the loading early-return, when `item` may still be null.
  const isSoldListing = resolveListingStatus(item?.status) === 'sold';
  React.useEffect(() => {
    if (!isSoldListing) return;
    let cancelled = false;
    getListingInterest(itemId)
      .then((state) => { if (!cancelled) setSoldInterestCount(state.interestCount); })
      .catch(() => { /* fail-closed */ });
    return () => { cancelled = true; };
  }, [isSoldListing, itemId]);

  // ── Sold comparables (the cockpit's price tier) ──
  // GET /listings/:id/sold-comparables — real completed-sale rows for this
  // listing's category/brand. Server path ONLY: the client-derived fallback
  // in useSoldComps is approximate guidance for the sell form, and an
  // approximate number must never drive a prompt on a money-adjacent
  // surface. Fail-closed: a failed read leaves no comps, no tier.
  const [soldComps, setSoldComps] = React.useState<ListingSoldComparables | null>(null);
  const isActiveListing = resolveListingStatus(item?.status) === 'active';
  React.useEffect(() => {
    if (!isActiveListing) return;
    let cancelled = false;
    fetchListingSoldComparables(itemId)
      .then((comps) => { if (!cancelled) setSoldComps(comps); })
      .catch(() => { /* fail-closed: no comps, no price tier */ });
    return () => { cancelled = true; };
  }, [isActiveListing, itemId]);

  const handleSmartSellToggle = React.useCallback(async () => {
    const policy = smartSellPolicy;
    if (!policy || smartSellBusy) return;
    setSmartSellBusy(true);
    try {
      const next = policy.status === 'active'
        ? await pauseSmartSellPolicy(policy.id)
        : await resumeSmartSellPolicy(policy.id);
      // The server's echoed policy is the state — never a client guess.
      setSmartSellPolicy(next);
    } catch {
      show(tl('manage.smartSellFailed'), 'error');
    } finally {
      setSmartSellBusy(false);
    }
  }, [smartSellPolicy, smartSellBusy, show, tl]);

  // ── Smart Sell setup — the floor this listing will never go below ──
  // Depop puts auto-response on the listing page with a visible ceiling;
  // ours is a floor, set once and pausable forever. The write carries an
  // idempotency key, so a replayed tap cannot mint a second policy.
  const [smartSellSheetVisible, setSmartSellSheetVisible] = React.useState(false);
  const [smartSellFloorInput, setSmartSellFloorInput] = React.useState('');
  const [smartSellFloorError, setSmartSellFloorError] = React.useState<string | null>(null);
  const [smartSellSetupBusy, setSmartSellSetupBusy] = React.useState(false);

  const handleCreateSmartSell = React.useCallback(async () => {
    if (smartSellSetupBusy) return;
    const floor = Number(smartSellFloorInput.trim());
    const listingPrice = item?.priceGbp;
    if (!Number.isFinite(floor) || floor <= 0
      || (listingPrice != null && floor > listingPrice)) {
      setSmartSellFloorError(tl('manage.smartSellFloorInvalid'));
      haptics.error();
      return;
    }
    setSmartSellFloorError(null);
    setSmartSellSetupBusy(true);
    try {
      const { policy } = await createSmartSellPolicy({
        listingId: itemId,
        floorPriceGbp: floor,
        idempotencyKey: createStableId(),
      });
      setSmartSellPolicy(policy);
      setSmartSellSheetVisible(false);
      haptics.medium();
      show(tl('manage.smartSellEnabled'), 'success');
    } catch {
      show(tl('manage.smartSellFailed'), 'error');
    } finally {
      setSmartSellSetupBusy(false);
    }
  }, [smartSellFloorInput, smartSellSetupBusy, item?.priceGbp, itemId, show, tl]);
  const [isNotFound, setIsNotFound] = React.useState(false);
  const [hasError, setHasError] = React.useState(false);
  const [imgIndex, setImgIndex] = React.useState(0);
  const [confirmSheet, setConfirmSheet] = React.useState<{
    visible: boolean;
    title: string;
    message: string;
    confirmLabel: string;
    cancelLabel: string;
    onConfirm: () => void;
    variant: 'default' | 'danger';
  }>({ visible: false, title: '', message: '', confirmLabel: 'Confirm', cancelLabel: 'Cancel', onConfirm: () => {}, variant: 'default' });
  const currentUser = useStore((s) => s.currentUser);

  // Promote verb — same controller the inventory surface uses so a live
  // promotion suppresses the verb instead of dead-ending into a 409.
  const promotions = useSellerPromotions();
  const [promoteOpen, setPromoteOpen] = React.useState(false);

  // Offer-to-likers sheet. The batch idempotency key persists across
  // retries inside one sheet session so a failed submit can be safely
  // resent without double-offering; it resets once a send lands.
  const [offerSheetVisible, setOfferSheetVisible] = React.useState(false);
  // Coupon blast (eBay SendCouponActivity grammar, migrations 428/429) —
  // shares one of the seller's own coupons with the listing's likers.
  const [couponBlastVisible, setCouponBlastVisible] = React.useState(false);
  const [offerSending, setOfferSending] = React.useState(false);
  const offerBatchKeyRef = React.useRef<string | null>(null);
  // Overflow action sheet — eBay row-overflow grammar (Edit / Pause /
  // Sell similar / Share / Mark sold / End listing), status-gated.
  const [overflowOpen, setOverflowOpen] = React.useState(false);
  // Go-live picker for a queued row — the sell composer's schedule grammar
  // (buildScheduleOptions) mounted as its own sheet so a scheduled listing
  // can move its slot instead of being unscheduled and recreated.
  const [rescheduleOpen, setRescheduleOpen] = React.useState(false);

  // Mirror of `item` readable inside the focus callback without making the
  // effect depend on it (a fetch→setItem→refetch loop). The callback needs
  // to know whether a listing is already rendered — that decides between
  // the initial-load skeleton and an in-place background refresh.
  const itemRef = React.useRef<ListingApiItem | null>(null);
  itemRef.current = item;

  useFocusEffect(React.useCallback(() => {
    let mounted = true;
    // Warm-refresh: when an item is already rendered the focus refetch
    // updates it in place — only the initial load (no cached item) owns
    // the skeleton. Without the gate every refocus flashed the skeleton
    // over populated content.
    const warm = itemRef.current != null;
    if (!warm) {
      setIsLoading(true);
      setHasError(false);
      setIsNotFound(false);
    }
    fetchListingByIdFromApi(itemId)
      .then((res) => {
        if (!mounted) return;
        if (res.ok && res.listing) {
          setItem(res.listing);
          setIsNotFound(false);
          setHasError(false);
        } else {
          setIsNotFound(true);
        }
      })
      .catch(() => {
        if (!mounted) return;
        // A failed background refresh keeps the warm content — the
        // transient failure surfaces as a toast only, not an error wall
        // that unmounts the populated view.
        if (!warm) setHasError(true);
        show(tl('manage.couldNotLoad'), 'error');
      })
      .finally(() => { if (mounted) setIsLoading(false); });
    // Refresh the seller's live promotions so the Promote verb renders the
    // real state (hidden when this listing is already promoted).
    void promotions.refresh();
    return () => { mounted = false; };
  }, [itemId, show, promotions.refresh]));

  const images = React.useMemo(() => {
    if (!item) return [];
    return item.images?.length ? item.images : (item.imageUrl ? [item.imageUrl] : []);
  }, [item]);

  // ── Performance metrics (moved before early returns for Rules of Hooks) ──
  const engagement = item?.engagement ?? null;
  const activeOfferCount = engagement?.activeOfferCount ?? 0;
  const daysOnMarket = useMemo(() => {
    const created = item?.createdAt;
    if (!created) return null;
    const diffMs = Date.now() - new Date(created).getTime();
    if (diffMs < 0) return null;
    return Math.floor(diffMs / (1000 * 60 * 60 * 24));
  }, [item?.createdAt]);

  const isOwner = currentUser?.id && item?.sellerId === currentUser.id;

  if (isLoading) {
    return (
      <View style={styles.container}>
        <StatusBar barStyle={!isDark ? 'dark-content' : 'light-content'} backgroundColor="transparent" translucent />
        <ProductDetailSkeleton />
      </View>
    );
  }

  if (!hasError && (isNotFound || !item)) {
    return (
      <View style={styles.container}>
        <StatusBar barStyle={!isDark ? 'dark-content' : 'light-content'} backgroundColor="transparent" translucent />
        <EmptyState
          icon="bag-handle-outline"
          title={tl('manage.listingNotFound')}
          subtitle={tl('manage.listingRemoved')}
          ctaLabel={tl('common:accessibility.goBack')}
          onCtaPress={() => navigation.goBack()}
        />
      </View>
    );
  }

  if (hasError) {
    return (
      <View style={[styles.container, { alignItems: 'center', justifyContent: 'center', padding: Space.lg }]}>
        <StatusBar barStyle={!isDark ? 'dark-content' : 'light-content'} backgroundColor="transparent" translucent />
        <AppIcon name="warning" size={IconSize.display} color="textMuted" opticalCenter accessible={false} />
        <Text style={{ fontSize: TypographyV2.body.size, fontFamily: TypographyV2.body.fontFamily, color: colors.textPrimary, marginTop: Space.md }}>
          {tl('manage.couldNotLoad')}
        </Text>
        <AppButton title={tl('common:buttons.retry')} variant="secondary" size="md" style={{ marginTop: Space.lg }} onPress={() => {
          setHasError(false);
          setIsLoading(true);
          fetchListingByIdFromApi(itemId)
            .then((res) => {
              if (res.ok && res.listing) {
                setItem(res.listing);
                setIsNotFound(false);
              } else {
                setIsNotFound(true);
              }
            })
            .catch(() => setHasError(true))
            .finally(() => setIsLoading(false));
        }} />
      </View>
    );
  }

  if (!item || !isOwner) {
    return (
      <View style={[styles.container, { alignItems: 'center', justifyContent: 'center', padding: Space.lg }]}>
        <StatusBar barStyle={!isDark ? 'dark-content' : 'light-content'} backgroundColor="transparent" translucent />
        <AppIcon name="lock" size={IconSize.display} color="textMuted" opticalCenter accessible={false} />
        <Text style={{ fontSize: TypographyV2.body.size, fontFamily: TypographyV2.body.fontFamily, color: colors.textPrimary, marginTop: Space.md }}>
          {tl('manage.permissionDenied')}
        </Text>
        <Text style={{ fontSize: TypographyV2.meta.size, fontFamily: TypographyV2.meta.fontFamily, color: colors.textMuted, marginTop: Space.xs, textAlign: 'center' }}>
          {tl('manage.noPermission')}
        </Text>
        <AppButton title={tl('common:accessibility.goBack')} variant="secondary" size="md" style={{ marginTop: Space.lg }} onPress={() => navigation.goBack()} />
      </View>
    );
  }

  // Regular function (not useCallback) — defined after early returns where
  // `item` is guaranteed non-null. Using useCallback here would violate the
  // Rules of Hooks (hooks must not be called after conditional returns).
  const handleShare = async () => {
    try {
      // Canonical web share URL (components/share/shareLinks) — the
      // universal-link host resolves to this listing in-app when installed
      // and to the web page otherwise; the same URL every share surface
      // emits (ItemDetail share card, ShareSheet).
      const deepLink = buildListingShareUrl(item.id);
      await Share.share({
        message: tl('manage.shareMessage', {
          title: item.title,
          price: formatFromFiat(item.priceGbp ?? 0, 'GBP', { displayMode: 'fiat' }),
          link: deepLink,
        }),
      });
    } catch {
      show(tl('manage.shareFailed'), 'error');
    }
  };

  const handleSendOfferToLikers = async (params: {
    listingId: string;
    discountPercent: number;
    offerPriceGbp: number;
    includeFreeShipping: boolean;
    expiryHours: number;
    likerCount: number;
  }) => {
    if (offerSending) return;
    if (!offerBatchKeyRef.current) {
      offerBatchKeyRef.current = createStableId('likeroffer');
    }
    setOfferSending(true);
    try {
      const result = await sendOfferToLikersOnApi({
        listingId: params.listingId,
        offerPriceGbp: params.offerPriceGbp,
        // Informational only — a custom price above the ask yields a
        // negative percent the schema rejects; offerPriceGbp is canonical.
        discountPercent: params.discountPercent > 0 ? params.discountPercent : undefined,
        includeFreeShipping: params.includeFreeShipping,
        expiryHours: params.expiryHours,
        idempotencyKey: offerBatchKeyRef.current,
      });
      offerBatchKeyRef.current = null;
      setOfferSheetVisible(false);
      if (result.created > 0) {
        show(tl('manage.offerSentToLikers', {
          count: result.created,
          plural: result.created === 1 ? '' : 's',
        }), 'success');
      } else {
        // Honest empty outcome — every liker was already negotiating or
        // the wishlist heart was removed between load and send.
        show(tl('manage.offerToLikersNone'), 'info');
      }
      void queryClient.invalidateQueries({ queryKey: queryKeys.listing.detail(itemId) });
    } catch {
      // Keep the batch key — a retry replays the same idempotency key.
      show(tl('manage.offerToLikersFailed'), 'error');
    } finally {
      setOfferSending(false);
    }
  };

  const handleDeleteListing = () => {
    setConfirmSheet({
      visible: true,
      title: tl('manage.deleteTitle'),
      message: tl('manage.deleteMessage'),
      confirmLabel: tl('common:buttons.delete'),
      cancelLabel: tl('common:buttons.cancel'),
      onConfirm: async () => {
        try {
          await deleteListingOnApi(itemId);
          show(tl('manage.deleted'), 'success');
          void refreshListings();
          void queryClient.invalidateQueries({ queryKey: queryKeys.listing.detail(itemId) });
          if (currentUser?.id) {
            void queryClient.invalidateQueries({ queryKey: queryKeys.user.listingsAll(currentUser.id) });
          }
          navigation.navigate('MainTabs', { screen: 'Profile' });
        } catch {
          show(tl('manage.deleteFailed'), 'error');
        }
      },
      variant: 'danger' });
  };

  // The status this seller is looking at, resolved once by the shared vocabulary. An absent claim
  // resolves to 'unknown' and earns no verb and no colour — it used to default to 'active', which
  // showed a listing this app could not read as live, with Pause / Mark sold / Delete offered for it.
  const status = resolveListingStatus(item.status);
  // The lifecycle answer for this listing, asked once. Which verbs the overflow sheet offers and
  // which terminal row appears are the same decision, so they read the same answer
  // (packages/domain/listingStatus.js).
  const lifecycle = listingRowActions(status);
  const isSold = isSoldBucketStatus(status);
  const isPaused = status === 'paused';

  // ── Real engagement data (from backend engagement summary) ──
  // GET /listings/:id emits: likes (wishlist adds), wishlistCount,
  // collectionSaveCount, activeOfferCount, questionCount — plus the
  // owner-only cockpit facts `viewCount` and `unitsSold`, which the
  // backend computes from the real interactions/orders rows for the
  // seller's own read alone (null on every other read — a prior build
  // fabricated view counts and was corrected; these two are the
  // backend's, not this screen's).
  const wishlistCount = engagement?.wishlistCount ?? engagement?.likes ?? 0;
  const savesCount = engagement?.collectionSaveCount ?? 0;
  const questionCount = engagement?.questionCount ?? 0;
  const viewCount = engagement?.viewCount ?? null;
  const unitsSold = engagement?.unitsSold ?? null;

  // ── Next best action (the cockpit) ──
  // ONE prioritized prompt, derived only from real rows: pending offers
  // outrank unanswered questions, which outrank likers, which outrank the
  // price tier — live engagement beats advisory pricing. The price tier
  // needs ≥3 real completed-sale comps (the established minimum sample)
  // AND an ask more than 25% over their median: a meaningful spread, not
  // noise, and every number is a backend row (fail-closed). Nothing
  // genuinely warranted renders nothing — no invented urgency, no dead
  // chevron. The candidates this card does not take stay reachable in the
  // overflow sheet, so prioritizing never deletes an affordance (§8).
  // Counts ride the subtitle (existing plural keys); the title is the verb.
  const priceAboveComps =
    soldComps != null
    && soldComps.sampleSize >= 3
    && soldComps.medianPrice != null
    && soldComps.medianPrice > 0
    && item?.priceGbp != null
    && item.priceGbp > soldComps.medianPrice * 1.25;
  const nextBestAction = activeOfferCount > 0
    ? {
        key: 'offers' as const,
        title: tl('manage.cockpitReviewOffers'),
        subtitle: tl('manage.viewOffersActive', { count: activeOfferCount }),
        icon: 'pricetag' as const,
        a11y: tl('manage.viewOffers'),
        hint: tl('manage.a11y.viewOffersHint'),
        onPress: () => navigation.navigate('Offers', { listingId: itemId }),
      }
    : questionCount > 0
      ? {
          key: 'questions' as const,
          title: tl('manage.cockpitAnswerQuestions'),
          subtitle: tl('manage.questionsToReview', { count: questionCount }),
          icon: 'chat' as const,
          a11y: tl('manage.viewQuestions'),
          hint: tl('manage.a11y.viewQuestionsHint'),
          onPress: () => navigation.navigate('Inbox', { listingId: itemId }),
        }
      : status === 'active' && wishlistCount > 0
        ? {
            key: 'likers' as const,
            title: tl('manage.cockpitSendOffers'),
            subtitle: tl('manage.offerToLikersSubtitle', { count: wishlistCount }),
            icon: 'heart' as const,
            a11y: tl('manage.offerToLikers'),
            hint: tl('manage.a11y.offerToLikersHint'),
            onPress: () => setOfferSheetVisible(true),
          }
        : status === 'active' && priceAboveComps && soldComps?.medianPrice != null
          ? {
              key: 'price' as const,
              title: tl('manage.cockpitReviewPrice'),
              subtitle: tl('manage.cockpitPriceSubtitle', {
                price: formatFromFiat(soldComps.medianPrice, soldComps.currency ?? 'GBP', { displayMode: 'fiat' }),
              }),
              icon: 'trending' as const,
              a11y: tl('manage.cockpitReviewPrice'),
              hint: tl('manage.a11y.reviewPriceHint'),
              onPress: () => navigation.navigate('EditListing', { itemId }),
            }
          : null;
  const isDraft = status === 'draft';
  const isRiskPending = isOwnerHeldStatus(status);
  const isQueued = isScheduledStatus(status);
  // A hold is read from its provenance, never from the status word. An item a buyer's checkout is
  // holding and an item this seller hid are the same `paused` row and mean opposite things here: one
  // is a sale in progress this seller is waiting on, the other is their own decision. Everything
  // below — the word, the sentence, the colour and which verbs this surface offers — reads this one
  // answer (packages/domain/listingHold.js).
  const hold = listingHoldOf(item);
  const isCheckoutHeld = hold?.source === 'checkout_reservation';

  const handleMarkSold = () => {
    setConfirmSheet({
      visible: true,
      title: tl('manage.markSoldTitle'),
      message: tl('manage.markSoldMessage'),
      confirmLabel: tl('manage.markSold'),
      cancelLabel: tl('common:buttons.cancel'),
      variant: 'default',
      onConfirm: async () => {
        try {
          // Use the server-returned landing status — a transition held by
          // risk/moderation lands 'risk_pending', never the requested one.
          const res = await patchListingOnApi(itemId, { status: 'sold' });
          const landed = res.status ?? 'sold';
          setItem((prev) => prev ? ({ ...prev, status: landed }) : null);
          show(landed === 'sold' ? tl('manage.markedSold') : tl('manage.stateChanged'), landed === 'sold' ? 'success' : 'info');
          void refreshListings();
          void queryClient.invalidateQueries({ queryKey: queryKeys.listing.detail(itemId) });
          if (currentUser?.id) {
            void queryClient.invalidateQueries({ queryKey: queryKeys.user.listingsAll(currentUser.id) });
          }
        } catch {
          show(tl('manage.updateFailed'), 'error');
        }
      } });
  };

  const handlePause = async () => {
    try {
      const res = await patchListingOnApi(itemId, { status: 'paused' });
      const landed = res.status ?? 'paused';
      setItem((prev) => prev ? ({ ...prev, status: landed }) : null);
      show(landed === 'paused' ? tl('manage.paused') : tl('manage.stateChanged'), 'info');
      void refreshListings();
      void queryClient.invalidateQueries({ queryKey: queryKeys.listing.detail(itemId) });
      if (currentUser?.id) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.user.listingsAll(currentUser.id) });
      }
    } catch {
      show(tl('manage.updateFailed'), 'error');
    }
  };

  const handleReactivate = async () => {
    try {
      const res = await patchListingOnApi(itemId, { status: 'active' });
      const landed = res.status ?? 'active';
      setItem((prev) => prev ? ({ ...prev, status: landed }) : null);
      show(
        landed === 'active' ? tl('manage.reactivated') : tl('manage.stateChanged'),
        landed === 'active' ? 'success' : 'info',
      );
      void refreshListings();
      void queryClient.invalidateQueries({ queryKey: queryKeys.listing.detail(itemId) });
      if (currentUser?.id) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.user.listingsAll(currentUser.id) });
      }
    } catch (error: unknown) {
      // A hold can open between loading this screen and acting on it. The server refuses the resume
      // rather than letting the item go back on sale under an open checkout, and names the refusal;
      // that is not "update failed", it is a state this seller is waiting on.
      const code = (error as { details?: { code?: unknown } })?.details?.code;
      if (isListingHoldRefusalCode(code)) {
        show(tl('status.reserved.explanation'), 'info');
        // Re-read the row: whatever the server knows about the hold is the truth this screen should
        // now show.
        void refreshListings();
        void queryClient.invalidateQueries({ queryKey: queryKeys.listing.detail(itemId) });
        return;
      }
      show(tl('manage.updateFailed'), 'error');
    }
  };

  const handleUnschedule = async () => {
    try {
      const res = await unscheduleListingOnApi(itemId);
      // The route returns the listing it unscheduled; the status it lands on is 'draft'. Trust the
      // server's answer over the expectation, same as every other lifecycle verb here.
      const landed = res.status ?? 'draft';
      setItem((prev) => (prev ? { ...prev, status: landed } : null));
      show(tl('status.scheduled.outcome'), 'info');
      void refreshListings();
      void queryClient.invalidateQueries({ queryKey: queryKeys.listing.detail(itemId) });
      if (currentUser?.id) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.user.listingsAll(currentUser.id) });
      }
    } catch {
      show(tl('manage.updateFailed'), 'error');
    }
  };

  /**
   * Move a queued listing's go-live — POST /schedule is an upsert (a
   * 'scheduled' row moves its slot; eBay's editable-while-queued grammar),
   * so this never round-trips through unschedule. The committed instant is
   * the server's answer, not the request's.
   */
  const handleReschedule = async (scheduledAtIso: string) => {
    try {
      const res = await scheduleListingOnApi(itemId, scheduledAtIso);
      const landed = res.scheduledAt ?? scheduledAtIso;
      setItem((prev) => (prev ? { ...prev, scheduledAt: landed } : null));
      show(tl('manage.rescheduled'), 'success');
      void refreshListings();
      void queryClient.invalidateQueries({ queryKey: queryKeys.listing.detail(itemId) });
      if (currentUser?.id) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.user.listingsAll(currentUser.id) });
      }
    } catch {
      show(tl('manage.updateFailed'), 'error');
    }
  };

  const handleOverflowMenu = () => {
    haptics.tap();
    setOverflowOpen(true);
  };

  /**
   * eBay `action_sell_similar` — the server clones the listing (content +
   * attributes + listing_images + media_bindings re-pointed at the SAME
   * assets, so the photos travel with no re-upload) into a NEW draft, and
   * the seller lands on EditListing with that draft — the same landing a
   * relist draft takes (Depop ships CopyPublishedProduct as a
   * first-class entry for exactly this). A 404 means BE2's endpoint is
   * not deployed on this backend: the honest fallback is the local seed
   * (utils/sellDraftSeed — fields only; remote photos cannot re-attach
   * without a verified finalization), the pre-duplicate behaviour.
   */
  const handleSellSimilar = async () => {
    haptics.medium();
    try {
      const res = await duplicateListingOnApi(itemId);
      void refreshListings();
      void queryClient.invalidateQueries({ queryKey: queryKeys.listing.detail(itemId) });
      if (currentUser?.id) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.user.listingsAll(currentUser.id) });
      }
      if ((res.status ?? 'draft') === 'draft') {
        navigation.navigate('EditListing', { itemId: res.listingId });
      } else {
        navigation.navigate('ManageListing', { itemId: res.listingId });
      }
    } catch (e) {
      if (e instanceof ApiRequestError && e.status === 404) {
        seedSellDraftFromListing(item);
        navigation.navigate('Sell');
        return;
      }
      show(tl('manage.sellSimilarFailed'), 'error');
    }
  };

  /**
   * eBay `RELIST_ITEM` — the server clones content + attributes + media
   * bindings into a NEW listing id (watchers/history do not copy). On
   * success we land on the clone: a draft goes to EditListing (whose
   * draft→publish footer activates it), anything else to ManageListing.
   * A 404 means BE2's endpoint is not deployed on this backend — the
   * honest fallback is the local Sell-similar seed. A 409 means the
   * source is not in a relistable (sold/ended) state.
   */
  const handleRelist = async () => {
    haptics.medium();
    try {
      const res = await relistListingOnApi(itemId);
      show(tl('manage.relist.success'), 'success');
      void refreshListings();
      void queryClient.invalidateQueries({ queryKey: queryKeys.listing.detail(itemId) });
      if (currentUser?.id) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.user.listingsAll(currentUser.id) });
      }
      if ((res.status ?? 'draft') === 'draft') {
        navigation.navigate('EditListing', { itemId: res.listingId });
      } else {
        navigation.push('ManageListing', { itemId: res.listingId });
      }
    } catch (e) {
      if (e instanceof ApiRequestError && e.status === 404) {
        seedSellDraftFromListing(item);
        navigation.navigate('Sell');
        return;
      }
      if (e instanceof ApiRequestError && e.status === 409) {
        show(tl('manage.relist.notEligible'), 'error');
        return;
      }
      show(tl('manage.relist.failed'), 'error');
    }
  };

  // Overflow verb list. Which verbs exist is the shared listing vocabulary's answer
  // (packages/domain/listingStatus.js), asserted against the API's own LISTING_STATUS_TRANSITIONS
  // table on every domain run — so no offered action can dead-end in a rejected lifecycle change.
  // `risk_pending` exposes only non-lifecycle verbs; `sold` is terminal; a queued listing exposes
  // exactly one lifecycle verb, the one its schedule route accepts.
  const overflowActions = (() => {
    const acts: { key: string; label: string; icon: string; danger?: boolean; onPress: () => void }[] = [];
    const close = (fn: () => void) => () => { setOverflowOpen(false); fn(); };
    acts.push({
      key: 'edit',
      label: tl('manage.editListing'),
      icon: 'create-outline',
      onPress: close(() => navigation.navigate('EditListing', { itemId })) });
    // Cockpit preservation — the prioritized card takes ONE action; the
    // candidates it did not take stay reachable here, so surfacing the
    // best action never deletes a working affordance (§8).
    if (questionCount > 0 && nextBestAction?.key !== 'questions') {
      acts.push({
        key: 'questions',
        label: tl('manage.viewQuestions'),
        icon: 'chat-outline',
        onPress: close(() => navigation.navigate('Inbox', { listingId: itemId })) });
    }
    if (activeOfferCount > 0 && nextBestAction?.key !== 'offers') {
      acts.push({
        key: 'offers',
        label: tl('manage.viewOffers'),
        icon: 'pricetag-outline',
        onPress: close(() => navigation.navigate('Offers', { listingId: itemId })) });
    }
    if (status === 'active' && wishlistCount > 0 && nextBestAction?.key !== 'likers') {
      acts.push({
        key: 'offerToLikers',
        label: tl('manage.offerToLikers'),
        icon: 'heart-outline',
        onPress: close(() => setOfferSheetVisible(true)) });
    }
    // Share a coupon with likers (eBay SendCouponActivity grammar) — the
    // same audience gate as the offer verb: no likers, no dead control.
    if (status === 'active' && wishlistCount > 0) {
      acts.push({
        key: 'couponBlast',
        label: tl('manage.shareCouponWithLikers'),
        icon: 'pricetag-outline',
        onPress: close(() => setCouponBlastVisible(true)) });
    }
    if (lifecycle.canPause) {
      acts.push({
        key: 'pause',
        label: tl('manage.pauseListing'),
        icon: 'pause-outline',
        onPress: close(handlePause) });
    }
    // A checkout hold is not this seller's pause to lift. The API refuses to put a listing back on
    // sale while a buyer's checkout is open on it (two buyers, one item), so the verb is not offered
    // — an action that can only come back rejected is the dead control §11 forbids. The hold ends
    // with the checkout or its expiry, and the explanation above says that.
    if (lifecycle.canResume && !isCheckoutHeld) {
      acts.push({
        key: 'reactivate',
        label: tl('manage.reactivateListing'),
        icon: 'play-outline',
        onPress: close(handleReactivate) });
    }
    // Reschedule — a queued row's go-live is movable (POST /schedule is an
    // upsert), so the seller is not forced through unschedule-then-recreate
    // to change the slot. Scheduled rows only: the verb's destination is
    // the same schedule grammar the composer used to queue it.
    if (isScheduledStatus(status)) {
      acts.push({
        key: 'reschedule',
        label: tl('manage.reschedule'),
        icon: 'calendar-outline',
        onPress: close(() => setRescheduleOpen(true)) });
    }
    if (lifecycle.canUnschedule) {
      acts.push({
        key: 'unschedule',
        label: tl('status.scheduled.actionLabel'),
        icon: 'calendar-clear-outline',
        onPress: close(handleUnschedule) });
    }
    acts.push({
      key: 'share',
      label: tl('common:buttons.share'),
      icon: 'share-social-outline',
      onPress: close(() => { void handleShare(); }) });
    acts.push({
      key: 'sellSimilar',
      label: tl('manage.sellSimilar'),
      icon: 'pricetag-outline',
      onPress: close(() => { void handleSellSimilar(); }) });
    // Promote — only on live listings the seller hasn't already promoted
    // (a live promotion would dead-end into PROMOTION_ALREADY_ACTIVE).
    if (status === 'active' && !promotions.liveByListingId.has(itemId)) {
      acts.push({
        key: 'promote',
        label: tl('inventory:actions.promote'),
        icon: 'megaphone-outline',
        onPress: close(() => setPromoteOpen(true)) });
    }
    // Relist — the clone verb for a sold row; the server mints a new listing id so history never
    // masquerades as demand. It is the same Sold-bucket answer the terminal row below uses, and it
    // no longer tests for 'ended', a spelling this vocabulary resolves to 'unknown' and no row holds.
    if (isSold) {
      acts.push({
        key: 'relist',
        label: tl('manage.relist.action'),
        icon: 'refresh-outline',
        onPress: close(() => { void handleRelist(); }) });
    }
    if (lifecycle.canMarkSold) {
      acts.push({
        key: 'markSold',
        label: tl('manage.markAsSold'),
        icon: 'checkmark-circle-outline',
        onPress: close(handleMarkSold) });
    }
    if (lifecycle.canDelete) {
      acts.push({
        key: 'delete',
        label: status === 'draft' ? tl('manage.deleteListing') : tl('manage.endListing'),
        icon: 'trash-outline',
        danger: true,
        onPress: close(handleDeleteListing) });
    }
    return acts;
  })();

  // Status metadata for the flat identity block. The word and its meaning come from the shared
  // listing vocabulary, which this surface used to hand-copy: five keys that existed in en.json and
  // in no other locale, so twelve of the thirteen languages this app ships were shown English
  // status words on their own seller surface — and a status the copy did not name fell through to
  // the raw enum, which is what a scheduled listing would have read as.
  // The word and the sentence both come from the shared hold vocabulary, in the same
  // `status.<x>.*` shape every other unavailability uses.
  const statusLabel = tl(listingHoldLabelKey(hold?.source) ?? listingStatusLabelKey(status));
  const explanationKey = listingHoldExplanationKey(hold?.source) ?? listingStatusExplanationKey(status);
  // This surface's own colour register, kept as designed: live reads as success, a completed sale
  // carries the brand, a hold warns, an unpublished listing is quiet. A queued listing is an
  // unpublished listing with a time on it, so it takes the draft's register and the explanation
  // carries the difference. A checkout hold takes the quiet register on purpose: it is neither a
  // problem to fix nor a sale completed, and warning ink would tell the seller something is wrong
  // when the item is simply spoken for. The word "Reserved" carries the meaning; colour is never
  // the only signal. The inventory row maps the same tones to a different palette; that divergence
  // is recorded rather than papered over here.
  const isQuietState = isDraft || isQueued || status === 'unknown';
  const statusColor = isSold
    ? colors.brand
    : isCheckoutHeld
      ? colors.textMuted
      : isPaused || isRiskPending
        ? colors.warningText
        : isQuietState
          ? colors.textMuted
          : colors.successText;
  // Pill fill is the `*Subtle` partner of the status ink — the token
  // contract that replaced `${statusColor}1A` hex-alpha. The neutral draft
  // ink takes `surfaceAlt`, the quiet-chip fill.
  const statusPillColor = isSold
    ? colors.brandSubtle
    : isCheckoutHeld
      ? colors.surfaceAlt
      : isPaused || isRiskPending
        ? colors.warningSubtle
        : isQuietState
          ? colors.surfaceAlt
          : colors.successSubtle;

  // Whether this listing's state earns a control in the terminal section at all. Mirrors the section
  // below exactly: a live listing, a pause this seller chose, a completed sale, a queued listing, or a
  // status whose transitions the vocabulary admits a deletion for. A moderated hold admits none.
  const hasStateControls = status === 'active'
    || (isPaused && !isCheckoutHeld)
    || isSold
    || isQueued
    || lifecycle.canDelete;

  return (
    <View style={styles.container}>
      <StatusBar barStyle={!isDark ? 'dark-content' : 'light-content'} backgroundColor="transparent" translucent />

      <View style={[styles.floatingHeader, { paddingTop: Math.max(insets.top, 20), backgroundColor: colors.background }]}>
        <AppIconButton
          name="back"
          size={IconSize.lg}
          color="textPrimary"
          onPress={() => navigation.goBack()}
          accessibilityLabel={tl('common:accessibility.goBack')}
        />
        <View>
          <Text style={styles.hdrTitle} numberOfLines={1}>
            {listingKind === 'auction' ? tl('manage.titleAuction') : listingKind === 'coown' ? tl('manage.titleCoOwn') : tl('manage.title')}
          </Text>
        </View>
        <AppIconButton
          name="overflow"
          size={IconSize.md}
          color="textPrimary"
          onPress={handleOverflowMenu}
          accessibilityLabel={tl('manage.moreActions')}
          accessibilityHint={tl('manage.a11y.overflowHint')}
        />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 20) + 24 }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', padding: Space.md }}>
        {/* Item reference; full gallery remains available in Preview. */}
        <View style={styles.heroWrap}>
          <ScrollView
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onScroll={(e) => {
              const idx = Math.round(e.nativeEvent.contentOffset.x / 96);
              setImgIndex(idx);
            }}
            scrollEventThrottle={32}
          >
            {images.map((uri: string, i: number) => (
              <CachedImage key={i} uri={uri} style={styles.heroImage} contentFit="contain" />
            ))}
          </ScrollView>


          {images.length > 1 && (
            <View style={styles.dotRow}>
              {images.map((_u: string, i: number) => (
                <View key={i} style={[styles.dot, i === imgIndex && styles.dotActive]} />
              ))}
            </View>
          )}
        </View>

        {/* ── Flat identity block (no floating card over media) ── */}
        <View style={styles.identityBlock}>
          <Text style={styles.identityTitle} numberOfLines={2}>{item.title}</Text>
          <Text style={styles.identityPrice}>{formatFromFiat(item.priceGbp ?? 0, 'GBP', { displayMode: 'fiat' })}</Text>

          <View style={styles.statusRow}>
            <View style={[styles.statusPillFlat, { backgroundColor: statusPillColor }]}>
              <View style={[styles.statusDotFlat, { backgroundColor: statusColor }]} />
              <Text style={[styles.statusPillFlatText, { color: statusColor }]}>{statusLabel}</Text>
            </View>
            <Text style={styles.statusMeta}>
              {activeOfferCount > 0 ? tl('manage.offerCount', { count: activeOfferCount }) : tl('manage.noOffersYet')}
              {' · '}
              {tl('manage.saveCount', { count: savesCount })}
              {questionCount > 0 ? ` · ${tl('manage.questionCount', { count: questionCount })}` : ''}
            </Text>
          </View>

          {/* A state that needs explaining gets explained where it is named, not further down the
              screen. Only the two states that carry one say anything. */}
          {explanationKey ? (
            <Text style={styles.statusNote}>{tl(explanationKey)}</Text>
          ) : null}
        </View>

        </View>

        {/* ── Primary CTA: Edit listing ── */}
        <AppButton
          title={tl('manage.editListing')}
          icon={<AppIcon name="edit" size={IconSize.sm} color={colors.background} opticalCenter accessible={false} />}
          variant="primary"
          size="lg"
          style={styles.editBtn}
          onPress={() => navigation.navigate('EditListing', { itemId })}
          accessibilityLabel={tl('manage.editListing')}
          accessibilityHint={tl('manage.a11y.editListingHint')}
          hapticFeedback="light"
        />

        {/* ── Transparent action cluster: Poster, Share, Preview ──
            Per AGENTS.md §4: transparent 44pt targets, 20–24pt glyphs, no
            grey circles. Hit area separated from visible shape. */}
        <View style={styles.iconActionsRow}>
          <AnimatedPressable
            style={styles.iconAction}
            // Seed the poster's first frame with the listing's cover photo
            // (CreatorStudio initialMediaUri → page-0 media layer).
            onPress={() => navigation.navigate('CreatorStudio', { type: 'poster', ...(images[0] ? { initialMediaUri: images[0] } : {}) })}
            accessibilityLabel={tl('manage.a11y.createPoster')}
            accessibilityRole="button"
            accessibilityHint={tl('manage.a11y.createPosterHint')}
            hapticFeedback="light"
          >
            <AppIcon name="image" size={IconSize.lg} color="brand" opticalCenter accessible={false} />
            <Text style={styles.iconActionLabel}>{tl('manage.poster')}</Text>
          </AnimatedPressable>
          <AnimatedPressable
            style={styles.iconAction}
            onPress={handleShare}
            accessibilityLabel={tl('manage.a11y.shareListing')}
            accessibilityRole="button"
            accessibilityHint={tl('manage.a11y.shareListingHint')}
            hapticFeedback="light"
          >
            <AppIcon name="share" size={IconSize.lg} color="textPrimary" opticalCenter accessible={false} />
            <Text style={styles.iconActionLabel}>{tl('common:buttons.share')}</Text>
          </AnimatedPressable>
          <AnimatedPressable
            style={styles.iconAction}
            onPress={() => openProductDetail(navigation, { referenceKind: 'listing', canonicalId: item.id, sourceSurface: 'ManageListingPreview' })}
            accessibilityLabel={tl('manage.a11y.previewListing')}
            accessibilityRole="button"
            accessibilityHint={tl('manage.a11y.previewListingHint')}
            hapticFeedback="light"
          >
            <AppIcon name="eye" size={IconSize.lg} color="textPrimary" opticalCenter accessible={false} />
            <Text style={styles.iconActionLabel}>{tl('manage.preview')}</Text>
          </AnimatedPressable>
        </View>

        {/* ── Next best action — the cockpit ──
            ONE prioritized prompt from the real engagement rows, placed
            above the metrics it is derived from: the seller's eye lands on
            the one thing that needs them, not a stack of parallel
            affordances. Nothing warranted renders nothing. The candidates
            it did not take live in the overflow sheet. */}
        {nextBestAction ? (
          <View style={styles.cockpitRow}>
            <FlagshipNavigationRow
              title={nextBestAction.title}
              subtitle={nextBestAction.subtitle}
              icon={nextBestAction.icon}
              onPress={nextBestAction.onPress}
              accessibilityLabel={nextBestAction.a11y}
              accessibilityHint={nextBestAction.hint}
            />
          </View>
        ) : null}

        {/* ── Buyer activity / performance (real metrics only) ──
            Views and units sold are owner-only backend facts — the detail
            endpoint computes them from the real interactions/orders rows
            for the seller's own read alone (a prior build fabricated view
            counts and was corrected; these are the backend's). Wishlists,
            saves, questions and offers are sourced from engagement. Flat
            composition: FlagshipFormSection variant="flat" + metric lines
            + disclosure rows. No cards, no borders. The per-state
            question/offers/likers rows moved into the cockpit above
            (prioritized) and the overflow sheet (preserved). */}
        <FlagshipFormSection
          variant="flat"
          title={tl('manage.buyerActivity')}
          style={styles.metricsSection}
        >
          <FlagshipMetricLine label={tl('manage.timeOnMarket')} value={daysOnMarket != null ? tl('manage.daysCount', { count: daysOnMarket }) : '—'} />
          {/* Views — the demand top of the funnel. An owner-only backend
              fact; a null (not carried) reads '—', the section's absence
              grammar, never a fabricated zero. */}
          <FlagshipMetricLine label={tl('manage.views')} value={viewCount != null ? String(viewCount) : '—'} separated />
          <FlagshipMetricLine label={tl('manage.wishlists')} value={String(wishlistCount)} separated />
          <FlagshipMetricLine label={tl('manage.saves')} value={String(savesCount)} separated />
          <FlagshipMetricLine
            label={tl('manage.questions')}
            value={String(questionCount)}
            separated
          />
          <FlagshipMetricLine label={tl('manage.activeOffers')} value={String(activeOfferCount)} separated />
          {/* Units sold — the sales bottom. Settled orders only, the same
              status set the seller revenue query uses. */}
          <FlagshipMetricLine label={tl('manage.unitsSold')} value={unitsSold != null ? String(unitsSold) : '—'} separated />
          {/* Ask-to-buy demand — only on a sold listing with real rows.
              The count IS the demand; zero rows render no metric. */}
          {isSoldListing && soldInterestCount > 0 ? (
            <FlagshipMetricLine label={tl('manage.buyerInterest')} value={String(soldInterestCount)} separated />
          ) : null}
          <FlagshipNavigationRow
            title={tl('manage.viewAnalytics')}
            subtitle={tl('manage.analyticsSubtitle')}
            icon="analytics"
            onPress={() => navigation.navigate('SellerAnalytics', {
              listingId: item.id,
              listingTitle: item.title,
              listingImage: item.images?.[0] ?? item.imageUrl ?? undefined,
            })}
            accessibilityLabel={tl('manage.viewAnalytics')}
            accessibilityHint={tl('manage.a11y.viewAnalyticsHint')}
          />
        </FlagshipFormSection>

        {/* ── Progressive disclosure rows ── */}
        <View style={styles.disclosureGroup}>
          <Text style={styles.sectionLabel}>{tl('manage.listingDetails')}</Text>
          <FlagshipNavigationRow
            title={tl('manage.priceAndOffers')}
            subtitle={activeOfferCount > 0 ? tl('manage.offersReceived', { count: activeOfferCount }) : tl('manage.noOffersYet')}
            icon="cash-outline"
            onPress={() => navigation.navigate('EditListing', { itemId, focus: 'price' })}
            accessibilityLabel={tl('manage.a11y.priceAndOffers')}
            accessibilityHint={tl('manage.a11y.priceAndOffersHint')}
          />
          <FlagshipNavigationRow
            title={tl('manage.delivery')}
            subtitle={item.shippingMethod ? item.shippingMethod : tl('manage.shippingOptions')}
            icon="car-outline"
            onPress={() => navigation.navigate('EditListing', { itemId, focus: 'shipping' })}
            accessibilityLabel={tl('manage.delivery')}
            accessibilityHint={tl('manage.a11y.deliveryHint')}
          />
          <FlagshipNavigationRow
            title={tl('manage.format')}
            icon="cash-outline"
            onPress={() => navigation.navigate('EditListing', { itemId, focus: 'format' })}
            accessibilityLabel={tl('manage.format')}
            accessibilityHint={tl('manage.a11y.listingFormatHint')}
          />
        </View>

        {/* ── Terminal / overflow section: destructive & state controls ── */}
        {/* A section heading with nothing under it is chrome, not a section. A moderated hold earns
            no owner control at all (`risk_pending` admits no transition), so this one renders only
            when the listing's state actually earns a row here. */}
        {hasStateControls && (
        <View style={styles.moreSection}>
          <Text style={styles.sectionLabel}>{tl('manage.more')}</Text>
          {status === 'active' && (
            <>
              <FlagshipNavigationRow
                title={tl('manage.pauseListing')}
                subtitle={tl('manage.pauseSubtitle')}
                icon="pause"
                onPress={handlePause}
                accessibilityLabel={tl('manage.pauseListing')}
                accessibilityHint={tl('manage.a11y.pauseListingHint')}
              />
              <FlagshipNavigationRow
                title={tl('manage.markAsSold')}
                subtitle={tl('manage.markSoldSubtitle')}
                icon="verified"
                danger
                onPress={handleMarkSold}
                accessibilityLabel={tl('manage.markAsSold')}
                accessibilityHint={tl('manage.a11y.markAsSoldHint')}
              />
            </>
          )}
          {isPaused && !isCheckoutHeld && (
            <>
              <FlagshipNavigationRow
                title={tl('manage.reactivateListing')}
                subtitle={tl('manage.reactivateSubtitle')}
                icon="play"
                onPress={handleReactivate}
                accessibilityLabel={tl('manage.reactivateListing')}
                accessibilityHint={tl('manage.a11y.reactivateListingHint')}
              />
              <FlagshipNavigationRow
                title={tl('manage.markAsSold')}
                subtitle={tl('manage.markSoldSubtitle')}
                icon="verified"
                danger
                onPress={handleMarkSold}
                accessibilityLabel={tl('manage.markAsSold')}
                accessibilityHint={tl('manage.a11y.markAsSoldHint')}
              />
            </>
          )}
          {/* Sold is terminal for THIS row (listingCommandService:
              sold → []) — but the relist verb mints a clone, which is how
              eBay puts a terminal item back on the market honestly. */}
          {isSold && (
            <FlagshipNavigationRow
              title={tl('manage.relist.action')}
              subtitle={tl('manage.relist.subtitle')}
              icon="refresh-outline"
              onPress={() => { void handleRelist(); }}
              accessibilityLabel={tl('manage.relist.action')}
            />
          )}
          {isSold && (
            <FlagshipNavigationRow
              title={tl('manage.soldRecord')}
              subtitle={tl('manage.soldRecordSubtitle')}
              icon="verified"
              onPress={() => show(tl('manage.soldRecordSubtitle'), 'info')}
              accessibilityLabel={tl('manage.soldRecord')}
            />
          )}
          {/* A held listing has no owner transition at all — the hold is released by risk review,
              not by the seller — and its reason is already read under the badge. A row that only
              restates it is chrome, so a hold earns no control here. A queued listing earns exactly
              one, and it is a recovery rather than a deletion: take it out of the queue. */}
          {isQueued ? (
            <FlagshipNavigationRow
              title={tl('status.scheduled.actionLabel')}
              icon="calendar-clear"
              separator={false}
              onPress={handleUnschedule}
              accessibilityLabel={tl('status.scheduled.actionLabel')}
              accessibilityHint={tl('status.scheduled.explanation')}
            />
          ) : lifecycle.canDelete ? (
            /* Delete — clearly separated as the terminal action, and offered only where the API
               accepts the transition. A sold record is terminal; a held listing has no owner
               transition; a status nobody recognises is not a licence to guess. */
            <FlagshipNavigationRow
              title={tl('manage.deleteListing')}
              subtitle={tl('manage.deleteSubtitle')}
              icon="trash"
              danger
              separator={false}
              onPress={handleDeleteListing}
              accessibilityLabel={tl('manage.deleteListing')}
              accessibilityHint={tl('manage.deleteHint')}
            />
          ) : null}
        </View>
        )}

        {/* Offer automation — only a listing that actually has a policy
            earns this section: the row states the honest status (active /
            paused, floor) and carries the one control the seller needs
            here — pause / resume. Setup lives in the policy surface that
            owns it; this row never dead-ends to a screen that cannot
            manage the listing's policy. */}
        {smartSellPolicy && !isSold ? (
          <View style={styles.moreSection}>
            <Text style={styles.sectionLabel}>{tl('manage.smartSellTitle')}</Text>
            <FlagshipNavigationRow
              title={smartSellPolicy.status === 'active'
                ? tl('manage.smartSellPauseAction')
                : tl('manage.smartSellResumeAction')}
              subtitle={smartSellPolicy.status === 'active'
                ? tl('manage.smartSellActive', {
                    floor: formatFromFiat(smartSellPolicy.floorPriceGbp, 'GBP', { displayMode: 'fiat' }),
                  })
                : tl('manage.smartSellPaused', {
                    floor: formatFromFiat(smartSellPolicy.floorPriceGbp, 'GBP', { displayMode: 'fiat' }),
                  })}
              icon={smartSellPolicy.status === 'active' ? 'pause' : 'play'}
              onPress={() => { void handleSmartSellToggle(); }}
              accessibilityLabel={smartSellPolicy.status === 'active'
                ? tl('manage.smartSellPauseAction')
                : tl('manage.smartSellResumeAction')}
              accessibilityHint={tl('manage.smartSellHint')}
            />
          </View>
        ) : status === 'active' && !isSold ? (
          /* No policy on a live listing — the setup entry Depop puts on the
             seller's listing page. A paused/sold listing earns no setup
             row: there is nothing for automation to govern yet. */
          <View style={styles.moreSection}>
            <Text style={styles.sectionLabel}>{tl('manage.smartSellTitle')}</Text>
            <FlagshipNavigationRow
              title={tl('manage.smartSellSetupAction')}
              subtitle={tl('manage.smartSellSetupSubtitle')}
              icon="flash-outline"
              onPress={() => {
                setSmartSellFloorError(null);
                setSmartSellSheetVisible(true);
              }}
              accessibilityLabel={tl('manage.smartSellSetupAction')}
              accessibilityHint={tl('manage.smartSellHint')}
            />
          </View>
        ) : null}
      </ScrollView>

      {/* ── Smart Sell setup sheet — the floor, stated plainly ── */}
      <BottomSheet
        visible={smartSellSheetVisible}
        onDismiss={() => setSmartSellSheetVisible(false)}
        snapPoint={0.42}
      >
        <View style={styles.setupSheetBody}>
          <Text style={[styles.setupSheetTitle, { color: colors.textPrimary }]}>
            {tl('manage.smartSellSheetTitle')}
          </Text>
          <Text style={[styles.setupSheetText, { color: colors.textSecondary }]}>
            {tl('manage.smartSellSheetBody')}
          </Text>
          <Text style={[styles.setupSheetLabel, { color: colors.textMuted }]}>
            {tl('manage.smartSellFloorLabel')}
          </Text>
          <TextInput
            value={smartSellFloorInput}
            onChangeText={(v) => { setSmartSellFloorInput(v); setSmartSellFloorError(null); }}
            keyboardType="decimal-pad"
            returnKeyType="done"
            placeholder={item?.priceGbp != null
              ? formatFromFiat(item.priceGbp, 'GBP', { displayMode: 'fiat' })
              : '0.00'}
            placeholderTextColor={colors.textMuted}
            style={[styles.setupSheetInput, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
            accessibilityLabel={tl('manage.smartSellFloorLabel')}
            accessibilityHint={tl('manage.smartSellHint')}
          />
          {smartSellFloorError ? (
            <Text style={[styles.setupSheetError, { color: colors.dangerText }]} accessibilityLiveRegion="polite">
              {smartSellFloorError}
            </Text>
          ) : null}
          <AppButton
            title={tl('manage.smartSellEnable')}
            onPress={() => { void handleCreateSmartSell(); }}
            variant="primary"
            size="lg"
            style={styles.setupSheetEnable}
            disabled={smartSellSetupBusy}
            loading={smartSellSetupBusy}
            accessibilityLabel={tl('manage.smartSellEnable')}
          />
        </View>
      </BottomSheet>

      {/* ── Overflow menu — real verb sheet, not a one-action confirm ── */}
      <ActionSheet
        visible={overflowOpen}
        onDismiss={() => setOverflowOpen(false)}
        snapPoint={0.46}
      >
        <View style={{ paddingBottom: Space.md }}>
          <View style={{ paddingBottom: Space.sm, marginBottom: Space.xs, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }}>
            <Text style={{ fontSize: TypographyV2.bodyStrong.size, fontFamily: TypographyV2.bodyStrong.fontFamily, color: colors.textPrimary }} numberOfLines={1}>
              {item.title}
            </Text>
          </View>
          {overflowActions.map((action, i) => (
            <View key={action.key}>
              {i > 0 ? <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.border }} /> : null}
              <AnimatedPressable
                onPress={action.onPress}
                style={{ flexDirection: 'row', alignItems: 'center', gap: Space.sm, paddingVertical: Space.smPlus, minHeight: Control.row }}
                activeOpacity={0.7}
                scaleValue={0.98}
                hapticFeedback={action.danger ? 'medium' : 'light'}
                accessibilityRole="button"
                accessibilityLabel={action.label}
              >
                <AppIcon
                  decorative
                  name={action.icon}
                  size={Control.icon}
                  color={action.danger ? colors.dangerText : colors.textPrimary}
                />
                <Text style={{ fontSize: TypographyV2.body.size, fontFamily: TypographyV2.body.fontFamily, color: action.danger ? colors.dangerText : colors.textPrimary }}>
                  {action.label}
                </Text>
              </AnimatedPressable>
            </View>
          ))}
        </View>
      </ActionSheet>

      <ConfirmationSheet
        visible={confirmSheet.visible}
        onDismiss={() => setConfirmSheet((s) => ({ ...s, visible: false }))}
        title={confirmSheet.title}
        message={confirmSheet.message}
        confirmLabel={confirmSheet.confirmLabel}
        cancelLabel={confirmSheet.cancelLabel}
        onConfirm={() => { confirmSheet.onConfirm(); setConfirmSheet((s) => ({ ...s, visible: false })); }}
        variant={confirmSheet.variant}
      />

      <OfferToLikersSheet
        visible={offerSheetVisible}
        listing={item ? {
          id: item.id,
          title: item.title,
          price: item.priceGbp ?? 0,
          image: images[0],
          likes: wishlistCount,
        } : null}
        sending={offerSending}
        onClose={() => setOfferSheetVisible(false)}
        onSend={handleSendOfferToLikers}
      />

      {/* Share a coupon with likers — the sheet lists only ACTIVE coupons
          and the toast states the real delivered+skipped reach. */}
      <CouponBlastSheet
        visible={couponBlastVisible}
        listingId={itemId}
        listingTitle={item?.title ?? null}
        onClose={() => setCouponBlastVisible(false)}
      />

      {/* Flat-fee promotion sheet — the same sheet the inventory surface
          hosts (imported, not duplicated). existingPromotion comes from
          the live map so an already-promoted listing sees the manage
          state instead of a dead 409. */}
      <PromoteListingSheet
        visible={promoteOpen}
        listing={item}
        existingPromotion={promotions.liveByListingId.get(itemId) ?? null}
        onCreated={() => {
          show(ti('promotionStarted'), 'success');
          void promotions.refresh();
        }}
        onManagePromotions={() => {
          setPromoteOpen(false);
          navigation.navigate('InventoryManagement');
        }}
        onOpenWallet={() => {
          setPromoteOpen(false);
          navigation.navigate('Wallet');
        }}
        onDismiss={() => setPromoteOpen(false)}
      />

      {/* Go-live picker for a queued row — the composer's schedule grammar
          (buildScheduleOptions) as its own sheet; the confirm posts the
          upsert and the row's slot updates in place. */}
      <ScheduleListingSheet
        visible={rescheduleOpen}
        scheduledAt={item?.scheduledAt}
        onConfirm={(iso) => {
          setRescheduleOpen(false);
          void handleReschedule(iso);
        }}
        onDismiss={() => setRescheduleOpen(false)}
      />
    </View>
  );
}

function createStyles(colors: ThemeColors, screenWidth: number) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },

    floatingHeader: {

      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: Space.md,
      paddingBottom: Space.sm },
    hdrTitle: {
      fontSize: TypographyV2.sectionTitle.size,
      fontFamily: TypographyV2.sectionTitle.fontFamily,
      color: colors.textPrimary,
      maxWidth: screenWidth * 0.5 },

    // ── Media carousel ──
    heroWrap: {
      width: MediaTile.sm.width,
      height: MediaTile.sm.height,
      position: 'relative',
      backgroundColor: colors.surface },
    heroImage: {
      width: MediaTile.sm.width,
      height: 120 },
    dotRow: {
      position: 'absolute',
      bottom: Space.md,
      left: 0,
      right: 0,
      flexDirection: 'row',
      justifyContent: 'center',
      gap: Space.xs },
    dot: {
      width: Space.xsSm,
      height: Space.xsSm,
      borderRadius: Radius.full,
      backgroundColor: colors.scrimTextTertiary },
    dotActive: {
      // scrimTextPrimary pairs with the scrimTextTertiary inactive dots —
      // textInverse flips to black in dark mode and vanishes over media.
      backgroundColor: colors.scrimTextPrimary,
      width: Control.iconCompact },

    // ── Flat identity block ──
    // Per AGENTS.md §4: no floating white card over media. Title, price and
    // status metadata sit directly on the canvas with flat typography.
    identityBlock: {
      flex: 1,
      paddingHorizontal: Space.md,
      paddingTop: Space.xs,
      paddingBottom: Space.sm },
    identityTitle: {
      fontSize: TypographyV2.itemTitle.size,
      lineHeight: TypographyV2.itemTitle.lineHeight,
      fontFamily: TypographyV2.itemTitle.fontFamily,
      color: colors.textPrimary,
      letterSpacing: TypographyV2.itemTitle.letterSpacing },
    identityPrice: {
      ...Numeric.priceList,
      fontFamily: FontFamily.bold,
      color: colors.textPrimary,
      marginTop: Space.xs },
    statusRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      flexWrap: 'wrap',
      gap: Space.sm,
      marginTop: Space.sm },
    statusPillFlat: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      borderRadius: Radius.full,
      paddingHorizontal: Space.smPlus,
      paddingVertical: Space.xxsXs },
    statusDotFlat: {
      width: Space.xsSm,
      height: Space.xsSm,
      borderRadius: Radius.full },
    statusPillFlatText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: LetterSpacing.wide },
    statusMeta: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary,
      flexShrink: 1 },
    // Why a state is what it is, read directly under the badge that names it. Plain secondary
    // copy: the badge already carries the state's colour, the sentence carries the reason.
    statusNote: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary,
      marginTop: Space.xs },

    // ── Primary CTA ──
    editBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Space.sm,
      marginHorizontal: Space.md,
      marginTop: Space.md,
      paddingVertical: Space.md,
      borderRadius: Radius.xl,
      backgroundColor: colors.textPrimary },

    // ── Transparent action cluster ──
    // Per AGENTS.md §4: transparent 44pt targets, 20–24pt glyphs, no grey
    // circles. Hit area separated from visible shape.
    iconActionsRow: {
      flexDirection: 'row',
      justifyContent: 'space-around',
      marginHorizontal: Space.md,
      marginTop: Space.md,
      marginBottom: Space.xs },
    iconAction: {
      alignItems: 'center',
      gap: Space.xs,
      width: Control.hit,
      height: Control.hit,
      justifyContent: 'center' },
    iconActionLabel: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary },

    // ── Section labels (flat, no card) ──
    sectionLabel: {
      fontSize: TypographyV2.label.size,
      fontFamily: TypographyV2.label.fontFamily,
      color: colors.textMuted,
      textTransform: 'uppercase',
      letterSpacing: LetterSpacing.caps,
      paddingHorizontal: Space.md,
      paddingTop: Space.lg,
      paddingBottom: Space.xs },

    // ── Metrics section ──
    metricsSection: {
      marginTop: Space.sm },

    // ── Cockpit ──
    cockpitRow: {
      marginTop: Space.sm },

    // ── Disclosure group ──
    disclosureGroup: {
      marginTop: Space.sm },

    // ── More / terminal section ──
    moreSection: {
      marginTop: Space.lg },

    // ── Smart Sell setup sheet ──
    setupSheetBody: {
      paddingHorizontal: Space.lg,
      paddingBottom: Space.lg,
      gap: Space.sm },
    setupSheetTitle: {
      fontSize: TypographyV2.bodyStrong.size,
      lineHeight: TypographyV2.bodyStrong.lineHeight,
      fontFamily: TypographyV2.bodyStrong.fontFamily },
    setupSheetText: {
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight,
      fontFamily: TypographyV2.body.fontFamily },
    setupSheetLabel: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      textTransform: 'uppercase',
      marginTop: Space.xs },
    setupSheetInput: {
      borderWidth: StyleSheet.hairlineWidth,
      borderRadius: Radius.md,
      paddingHorizontal: Space.md,
      height: Control.row,
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      fontVariant: ['tabular-nums'] },
    setupSheetError: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily },
    setupSheetEnable: {
      marginTop: Space.xs } });
}
