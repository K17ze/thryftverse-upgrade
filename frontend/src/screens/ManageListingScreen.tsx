import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import React, { useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  StatusBar,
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
import { fetchListingByIdFromApi, patchListingOnApi, deleteListingOnApi, relistListingOnApi, type ListingApiItem } from '../services/listingsApi';
import { sendOfferToLikersOnApi } from '../services/listingOffersApi';
import { OfferToLikersSheet } from '../components/product/OfferToLikersSheet';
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
import { ActionSheet } from '../components/sheets';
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
  const [offerSending, setOfferSending] = React.useState(false);
  const offerBatchKeyRef = React.useRef<string | null>(null);
  // Overflow action sheet — eBay row-overflow grammar (Edit / Pause /
  // Sell similar / Share / Mark sold / End listing), status-gated.
  const [overflowOpen, setOverflowOpen] = React.useState(false);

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

  const status = item.status ?? 'active';
  const isSold = status === 'sold';
  const isPaused = status === 'paused';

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
    } catch {
      show(tl('manage.updateFailed'), 'error');
    }
  };

  const handleOverflowMenu = () => {
    haptics.tap();
    setOverflowOpen(true);
  };

  const handleSellSimilar = () => {
    // eBay `action_sell_similar` — copies this listing's details into a
    // new draft through the shared seed helper (utils/sellDraftSeed) so
    // the manage surface, inventory rows and the success screen seed
    // identically. Media is intentionally not copied: remote photos
    // cannot re-attach without a verified upload finalization.
    seedSellDraftFromListing(item);
    navigation.navigate('Sell');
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

  // Overflow verb list — mirrors LISTING_STATUS_TRANSITIONS so no offered
  // action can dead-end in a rejected lifecycle change. `risk_pending`
  // exposes only non-lifecycle verbs; `sold` is terminal.
  const overflowActions = (() => {
    const acts: { key: string; label: string; icon: string; danger?: boolean; onPress: () => void }[] = [];
    const close = (fn: () => void) => () => { setOverflowOpen(false); fn(); };
    acts.push({
      key: 'edit',
      label: tl('manage.editListing'),
      icon: 'create-outline',
      onPress: close(() => navigation.navigate('EditListing', { itemId })) });
    if (status === 'active') {
      acts.push({
        key: 'pause',
        label: tl('manage.pauseListing'),
        icon: 'pause-outline',
        onPress: close(handlePause) });
    }
    if (status === 'paused') {
      acts.push({
        key: 'reactivate',
        label: tl('manage.reactivateListing'),
        icon: 'play-outline',
        onPress: close(handleReactivate) });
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
      onPress: close(handleSellSimilar) });
    // Promote — only on live listings the seller hasn't already promoted
    // (a live promotion would dead-end into PROMOTION_ALREADY_ACTIVE).
    if (status === 'active' && !promotions.liveByListingId.has(itemId)) {
      acts.push({
        key: 'promote',
        label: tl('inventory:actions.promote'),
        icon: 'megaphone-outline',
        onPress: close(() => setPromoteOpen(true)) });
    }
    // Relist — the clone verb for terminal (sold/ended) rows; the server
    // mints a new listing id so history never masquerades as demand.
    if (status === 'sold' || status === 'ended') {
      acts.push({
        key: 'relist',
        label: tl('manage.relist.action'),
        icon: 'refresh-outline',
        onPress: close(() => { void handleRelist(); }) });
    }
    if (status === 'active' || status === 'paused') {
      acts.push({
        key: 'markSold',
        label: tl('manage.markAsSold'),
        icon: 'checkmark-circle-outline',
        onPress: close(handleMarkSold) });
    }
    if (status !== 'sold' && status !== 'risk_pending' && status !== 'deleted') {
      acts.push({
        key: 'delete',
        label: status === 'draft' ? tl('manage.deleteListing') : tl('manage.endListing'),
        icon: 'trash-outline',
        danger: true,
        onPress: close(handleDeleteListing) });
    }
    return acts;
  })();

  // Status metadata for the flat identity block. 'risk_pending' is a real
  // seller-visible hold — render it honestly, never as "Active".
  const isRiskPending = status === 'risk_pending';
  const isDraft = status === 'draft';
  const statusLabel = isSold
    ? tl('manage.statusSold')
    : isPaused
      ? tl('manage.statusPaused')
      : isRiskPending
        ? tl('manage.statusUnderReview')
        : isDraft
          ? tl('manage.statusDraft')
          : status === 'active'
            ? tl('manage.statusActive')
            : status;
  // Per 2026 best practices: Active (success), Paused (warning), Sold (brand).
  const statusColor = isSold
    ? colors.brand
    : isPaused || isRiskPending
      ? colors.warningText
      : isDraft
        ? colors.textMuted
        : colors.successText;
  // Pill fill is the `*Subtle` partner of the status ink — the token
  // contract that replaced `${statusColor}1A` hex-alpha. The neutral draft
  // ink takes `surfaceAlt`, the quiet-chip fill.
  const statusPillColor = isSold
    ? colors.brandSubtle
    : isPaused || isRiskPending
      ? colors.warningSubtle
      : isDraft
        ? colors.surfaceAlt
        : colors.successSubtle;

  // ── Real engagement data (from backend engagement summary) ──
  // GET /listings/:id emits exactly: likes (wishlist adds), wishlistCount,
  // collectionSaveCount, activeOfferCount, questionCount. There is no `views`
  // or `saves` key — those were fabricated in a prior build.
  const wishlistCount = engagement?.wishlistCount ?? engagement?.likes ?? 0;
  const savesCount = engagement?.collectionSaveCount ?? 0;
  const questionCount = engagement?.questionCount ?? 0;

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

        {/* ── Buyer activity / performance (real metrics only) ──
            Views intentionally omitted — not returned by the backend
            engagement query (was fabricated in a prior build). Wishlists,
            saves, questions and offers are all real and sourced from
            engagement. Flat composition: FlagshipFormSection variant="flat"
            + metric lines + disclosure rows. No cards, no borders. */}
        <FlagshipFormSection
          variant="flat"
          title={tl('manage.buyerActivity')}
          style={styles.metricsSection}
        >
          <FlagshipMetricLine label={tl('manage.timeOnMarket')} value={daysOnMarket != null ? tl('manage.daysCount', { count: daysOnMarket }) : '—'} />
          <FlagshipMetricLine label={tl('manage.wishlists')} value={String(wishlistCount)} separated />
          <FlagshipMetricLine label={tl('manage.saves')} value={String(savesCount)} separated />
          <FlagshipMetricLine
            label={tl('manage.questions')}
            value={String(questionCount)}
            separated
          />
          <FlagshipMetricLine label={tl('manage.activeOffers')} value={String(activeOfferCount)} separated />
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
          {questionCount > 0 ? (
            <FlagshipNavigationRow
              title={tl('manage.viewQuestions')}
              subtitle={tl('manage.questionsToReview', { count: questionCount })}
              icon="chat"
              onPress={() => navigation.navigate('Inbox', { listingId: item.id })}
              accessibilityLabel={tl('manage.viewQuestions')}
              accessibilityHint={tl('manage.a11y.viewQuestionsHint')}
            />
          ) : null}
          {/* Offers affordance — only rendered when the backend engagement
              metric reports at least one active offer. Never fabricated. */}
          {activeOfferCount > 0 ? (
            <FlagshipNavigationRow
              title={tl('manage.viewOffers')}
              subtitle={tl('manage.viewOffersActive', { count: activeOfferCount })}
              icon="pricetag"
              onPress={() => navigation.navigate('Offers', { listingId: item.id })}
              accessibilityLabel={tl('manage.viewOffers')}
              accessibilityHint={tl('manage.a11y.viewOffersHint')}
            />
          ) : null}
          {/* Offer-to-likers — only when the listing is sellable and the
              backend engagement metric reports real wishlist likers. Never
              fabricated. */}
          {status === 'active' && wishlistCount > 0 ? (
            <FlagshipNavigationRow
              title={tl('manage.offerToLikers')}
              subtitle={tl('manage.offerToLikersSubtitle', { count: wishlistCount })}
              icon="heart"
              onPress={() => setOfferSheetVisible(true)}
              accessibilityLabel={tl('manage.offerToLikers')}
              accessibilityHint={tl('manage.a11y.offerToLikersHint')}
            />
          ) : null}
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
          {status === 'paused' && (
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
          {(status === 'sold' || status === 'ended') && (
            <FlagshipNavigationRow
              title={tl('manage.relist.action')}
              subtitle={tl('manage.relist.subtitle')}
              icon="refresh-outline"
              onPress={() => { void handleRelist(); }}
              accessibilityLabel={tl('manage.relist.action')}
            />
          )}
          {status === 'sold' && (
            <FlagshipNavigationRow
              title={tl('manage.soldRecord')}
              subtitle={tl('manage.soldRecordSubtitle')}
              icon="verified"
              onPress={() => show(tl('manage.soldRecordSubtitle'), 'info')}
              accessibilityLabel={tl('manage.soldRecord')}
            />
          )}
          {/* risk_pending has no owner transitions — the hold is released by
              risk review, not by the seller. Show the hold note; hide every
              status/destructive control that would dead-end in a 409. */}
          {isRiskPending ? (
            <FlagshipNavigationRow
              title={tl('manage.statusUnderReview')}
              subtitle={tl('manage.statusHeldNote')}
              icon="warning"
              onPress={() => show(tl('manage.statusHeldNote'), 'info')}
              accessibilityLabel={tl('manage.statusUnderReview')}
            />
          ) : (
            /* Delete — clearly separated as the terminal action */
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
          )}
        </View>
      </ScrollView>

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

    // ── Disclosure group ──
    disclosureGroup: {
      marginTop: Space.sm },

    // ── More / terminal section ──
    moreSection: {
      marginTop: Space.lg } });
}
