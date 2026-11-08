import React, { useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  StatusBar,
  ScrollView,
  Share,
  Platform,
  ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppIcon } from '../components/common/AppIcon';
import { IconSize } from '../theme/iconTokens';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { openProductDetail } from '../platform/product/openProductDetail';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { CachedImage } from '../components/CachedImage';
import { useAppTheme } from '../theme/ThemeContext';
import type { ThemeColors } from '../theme/ThemeContext';
import { Typography, Space, Radius, FontSize, Stroke, Control } from '../theme/designTokens';
import { trackingPxForSize, TypographyV2 } from '../theme/typography.v2';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { ElevatedSurface } from '../components/ui/ElevatedSurface';
import { AppStatusPill } from '../components/ui/AppStatusPill';
import { fetchListingByIdFromApi, type ListingApiItem } from '../services/listingsApi';
import { buildListingShareUrl } from '../components/share';
import { PromoteListingSheet } from '../components/promotions';
import { seedSellDraftFromListing } from '../utils/sellDraftSeed';
import { useBackendData } from '../context/BackendDataContext';
import { useStore } from '../store/useStore';
import { useToast } from '../context/ToastContext';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../platform/server/queryKeys';
import { t } from '../i18n';
import { useAppTranslation } from '../i18n/useAppTranslation';


type Props = NativeStackScreenProps<RootStackParamList, 'ListingSuccess'>;

/**
 * The `categoryId` route param is populated by two different callers:
 * the sell pipeline passes a DISPLAY NAME ('Bags & Accessories'), the AI
 * flow passes a taxonomy id ('women-clothing'). Only the display-name
 * shape is renderable copy — taxonomy ids are kebab-case slugs (all
 * lowercase, digits and dashes, no spaces). Render the value only when
 * it does NOT match the slug grammar; anything id-shaped is omitted
 * rather than shown verbatim as a bogus label. The same check is applied
 * to the backend listing's `category` (same grammar family).
 */
export function looksLikeCategoryLabel(value: string | undefined | null): boolean {
  if (!value) return false;
  const v = value.trim();
  if (!v) return false;
  return !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(v);
}

export default function ListingSuccessScreen({ navigation, route }: Props) {
  const { colors, isDark } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { formatFromFiat } = useFormattedPrice();
  const { refreshListings } = useBackendData();
  const { show: showToast } = useToast();
  const { t: ti } = useAppTranslation('inventory');
  const { t: tl } = useAppTranslation('listing');
  const queryClient = useQueryClient();
  const currentUserId = useStore((s) => s.currentUser?.id);

  const listingId = route.params?.listingId;
  const routeTitle = route.params?.title;
  const routePrice = typeof route.params?.price === 'number' ? route.params.price : null;
  // `categoryId` is populated differently by the callers: the sell
  // pipeline passes a display name, the AI flow passes a taxonomy id —
  // the route key is shared and can't be renamed, so the value is
  // shape-checked before rendering (looksLikeCategoryLabel).
  const routeCategoryLabel = route.params?.categoryId;
  const routePhoto = route.params?.photoUri;
  // The create response carries the committed status — 'risk_pending' when
  // the publish was held by risk/moderation. Route params are the first
  // source of truth; the listing fetch refines it.
  const routeStatus = route.params?.status;
  // The dead `smartSellEnabled` param+banner was removed (sellflow-v2 FE2):
  // the route param was declared but no caller ever supplied it, so the
  // banner could only ever render as unreachable code.

  const [backendListing, setBackendListing] = React.useState<ListingApiItem | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  // Promote sheet — the just-published listing is the sheet's target; a
  // brand-new listing cannot already be promoted, so existingPromotion
  // is honestly null.
  const [promoteOpen, setPromoteOpen] = React.useState(false);

  // Refresh the feed and invalidate the listing detail query so the new
  // listing appears immediately when the user navigates back to the feed
  // or profile — without waiting for the 55-second polling cycle.
  React.useEffect(() => {
    void refreshListings();
    if (listingId) {
      void queryClient.invalidateQueries({ queryKey: queryKeys.listing.detail(listingId) });
    }
    // The new listing belongs to the current user's shop grid — invalidate
    // their listings pages so profile surfaces refetch instead of serving
    // a stale pre-publish snapshot.
    if (currentUserId) {
      void queryClient.invalidateQueries({ queryKey: queryKeys.user.listingsAll(currentUserId) });
    }
  }, [refreshListings, queryClient, listingId, currentUserId]);

  React.useEffect(() => {
    if (!listingId) {
      setIsLoading(false);
      return;
    }
    let cancelled = false;
    const fetch = async () => {
      try {
        const res = await fetchListingByIdFromApi(listingId);
        if (!cancelled && res.ok && res.listing) {
          setBackendListing(res.listing);
        }
      } catch {
        // ignore — use route params as fallback
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };
    void fetch();
    return () => { cancelled = true; };
  }, [listingId]);

  const listingTitle = backendListing?.title || routeTitle || t('listingSuccess.yourListing');
  const listingPriceRaw = backendListing?.priceGbp ?? routePrice;
  const listingPrice = listingPriceRaw != null ? formatFromFiat(listingPriceRaw, 'GBP', { displayMode: 'fiat' }) : null;
  // Category renders only when it looks like display copy — an id-shaped
  // slug would show up as a bogus label, so it is omitted (see
  // looksLikeCategoryLabel for the contract).
  const listingCategoryRaw = backendListing?.category || routeCategoryLabel;
  const listingCategory = looksLikeCategoryLabel(listingCategoryRaw) ? listingCategoryRaw!.trim() : null;
  const listingPhoto = backendListing?.imageUrl || routePhoto;

  // Status precedence: the fresh GET wins; the create response (route
  // param) is the fallback. Never default to 'active' — a held publish must
  // not render "Live now", and an unknown status shows as "checking", not
  // a fabricated success state.
  const status = backendListing?.status ?? routeStatus ?? null;
  const isActive = status === 'active';
  const isPaused = status === 'paused';
  const isSold = status === 'sold';
  const isRiskPending = status === 'risk_pending';
  const statusLabel = !status
    ? t('listingSuccess.status.checking')
    : isActive
    ? t('listingSuccess.status.live')
    : isPaused
      ? t('listingSuccess.status.paused')
      : isSold
        ? t('listingSuccess.status.sold')
        : isRiskPending
          ? t('listingSuccess.status.underReview')
          : status === 'draft'
            ? t('listingSuccess.status.draft')
            : status;
  const statusTone = isActive ? 'success' : isPaused || isRiskPending ? 'pending' : isSold ? 'delivered' : 'pending';

  const handleShare = React.useCallback(async () => {
    if (!listingId) return;
    // Canonical web share URL (components/share/shareLinks) — the
    // universal-link host resolves `item/:itemId` to ItemDetail in-app and
    // serves the web page otherwise; the same URL every share surface
    // emits. The previously hardcoded `/listing/` path resolved nowhere.
    const url = buildListingShareUrl(listingId);
    try {
      await Share.share(
        {
          url: Platform.OS === 'ios' ? url : undefined,
          message:
            Platform.OS === 'android'
              ? `${t('listingSuccess.shareMessage', { title: listingTitle })}\n${url}`
              : t('listingSuccess.shareMessage', { title: listingTitle }) },
        { dialogTitle: t('listingSuccess.shareTitle') }
      );
    } catch {
      // User cancelled share
    }
  }, [listingId, listingTitle]);

  const handleCreateAnother = React.useCallback(() => {
    // replace, not navigate: this screen was itself reached via replace,
    // so navigate('Sell') would stack a SECOND Sell editor on top of the
    // one still underneath — replace keeps one Sell instance.
    navigation.replace('Sell');
  }, [navigation]);

  const handleViewListing = React.useCallback(() => {
    if (listingId) {
      openProductDetail(navigation, { referenceKind: 'listing', canonicalId: listingId, sourceSurface: 'ListingSuccess' });
    }
  }, [navigation, listingId]);

  const handleManageListing = React.useCallback(() => {
    if (listingId) {
      navigation.push('ManageListing', { itemId: listingId });
    }
  }, [navigation, listingId]);

  const handleSellSimilar = React.useCallback(() => {
    if (!backendListing) return;
    // eBay "Sell similar" — seed the shared draft from the real listing
    // row (utils/sellDraftSeed), then replace onto the composer. Media is
    // not copied: remote photos can't re-attach without a verified
    // finalization, so the seller re-picks them.
    seedSellDraftFromListing(backendListing);
    navigation.replace('Sell');
  }, [navigation, backendListing]);

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <StatusBar
        barStyle={isDark ? 'light-content' : 'dark-content'}
        backgroundColor={colors.background}
      />

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {/* Celebration Header */}
        <View style={styles.heroSection}>
          <AppIcon name="checkmark" size={IconSize.xl} color="brand" glyphStyle={styles.heroIcon} accessible={false} />
          <Text style={styles.heroBigText}>
            {isActive ? t('listingSuccess.hero.published') : t('listingSuccess.hero.submitted')}
          </Text>
          <Text style={styles.heroSubText}>
            {isActive
              ? t('listingSuccess.hero.liveBody')
              : isPaused
                ? t('listingSuccess.hero.pausedBody')
                : isSold
                  ? t('listingSuccess.hero.soldBody')
                  : isRiskPending
                    ? t('listingSuccess.hero.underReviewBody')
                    : t('listingSuccess.hero.createdBody')}
          </Text>
          {listingPrice ? (
            <Text style={styles.heroMicroCopy}>{listingPrice}</Text>
          ) : null}
        </View>

        {/* Published status — while the fresh GET is still in flight and no
            route status was supplied, show a neutral pending pill instead of
            flashing "Live now" for a listing that may be risk-held. */}
        <View style={styles.statusRow}>
          {isLoading && listingId && !routeStatus ? (
            <AppStatusPill variant="block" tone="pending" label={t('listingSuccess.status.checking')} icon="time-outline" />
          ) : (
            <AppStatusPill variant="block" tone={statusTone} label={statusLabel} icon={!status ? 'time-outline' : 'checkmark-circle'} />
          )}
          {listingId ? (
            <Text style={styles.idText} numberOfLines={1}>
              {listingId}
            </Text>
          ) : null}
        </View>

        {/* Product preview card */}
        <View>
          <ElevatedSurface variant="elevated" style={styles.summaryCard}>
          {listingPhoto ? (
            <CachedImage
              uri={listingPhoto}
              style={styles.summaryImage}
              containerStyle={styles.summaryImageWrap}
              contentFit="cover"
            />
          ) : (
            <View
              style={[styles.summaryImageWrap, styles.summaryImageFallback]}
            >
              <AppIcon
                name="bag-handle-outline"
                size={IconSize.md}
                color="textMuted"
                accessible={false}
              />
            </View>
          )}
          <View style={styles.summaryBody}>
            <Text style={styles.summaryLabel}>{t('listingSuccess.summaryLabel')}</Text>
            <Text style={styles.summaryTitle} numberOfLines={2}>
              {listingTitle}
            </Text>
            <Text style={styles.summaryMeta}>
              {listingPrice || t('listingSuccess.pricePending')}
              {listingCategory ? ` • ${listingCategory}` : ''}
            </Text>
          </View>
        </ElevatedSurface>
        </View>

        {/* The smartSellEnabled demo banner block was deleted — the route
            param was declared but no caller ever supplied it (sellflow-v2
            FE2; see .flagship/sellflow-v2/FE2-report.md). */}

        {/* Actions */}
        <View>
        <ElevatedSurface variant="surface" style={{ marginBottom: Space.xl }}>
        {listingId ? (
          <AnimatedPressable
            style={styles.actionRowBtn}
            activeOpacity={0.8}
            onPress={handleViewListing}
          >
            <View style={styles.actionLeft}>
              <View style={styles.actionIconBox}>
                <AppIcon
                  name="eye-outline"
                  size={IconSize.md}
                  color="textPrimary"
                  accessible={false}
                />
              </View>
              <Text style={styles.actionText}>{t('listingSuccess.actions.viewListing')}</Text>
            </View>
            <AppIcon
              name="chevron-forward"
              size={IconSize.sm}
              color="textMuted"
              accessible={false}
            />
          </AnimatedPressable>
        ) : null}

        {listingId ? (
          <AnimatedPressable
            style={styles.actionRowBtn}
            activeOpacity={0.8}
            onPress={handleManageListing}
          >
            <View style={styles.actionLeft}>
              <View style={styles.actionIconBox}>
                <AppIcon
                  name="settings-outline"
                  size={IconSize.md}
                  color="textPrimary"
                  accessible={false}
                />
              </View>
              <Text style={styles.actionText}>{t('listingSuccess.actions.manageListing')}</Text>
            </View>
            <AppIcon
              name="chevron-forward"
              size={IconSize.sm}
              color="textMuted"
              accessible={false}
            />
          </AnimatedPressable>
        ) : null}

        {/* Promote — post-publish CTA (eBay promoted-listings grammar).
            Only rendered for a committed 'active' listing whose row the
            server returned; a held/draft publish never offers it. */}
        {isActive && backendListing ? (
          <AnimatedPressable
            style={styles.actionRowBtn}
            activeOpacity={0.8}
            onPress={() => setPromoteOpen(true)}
          >
            <View style={styles.actionLeft}>
              <View style={styles.actionIconBox}>
                <AppIcon
                  name="megaphone-outline"
                  size={IconSize.md}
                  color="textPrimary"
                  accessible={false}
                />
              </View>
              <Text style={styles.actionText}>{ti('actions.promote')}</Text>
            </View>
            <AppIcon
              name="chevron-forward"
              size={IconSize.sm}
              color="textMuted"
              accessible={false}
            />
          </AnimatedPressable>
        ) : null}

        {/* Sell similar — seeds the composer from the real listing row
            (same helper the manage/inventory verbs share). Only rendered
            once the server row is in hand so the seed is complete. */}
        {backendListing ? (
          <AnimatedPressable
            style={styles.actionRowBtn}
            activeOpacity={0.8}
            onPress={handleSellSimilar}
          >
            <View style={styles.actionLeft}>
              <View style={styles.actionIconBox}>
                <AppIcon
                  name="pricetag-outline"
                  size={IconSize.md}
                  color="textPrimary"
                  accessible={false}
                />
              </View>
              <Text style={styles.actionText}>{tl('manage.sellSimilar')}</Text>
            </View>
            <AppIcon
              name="chevron-forward"
              size={IconSize.sm}
              color="textMuted"
              accessible={false}
            />
          </AnimatedPressable>
        ) : null}

        {listingId ? (
          <AnimatedPressable
            style={styles.actionRowBtn}
            activeOpacity={0.8}
            onPress={handleShare}
          >
            <View style={styles.actionLeft}>
              <View style={styles.actionIconBox}>
                <AppIcon
                  name="share-outline"
                  size={IconSize.md}
                  color="textPrimary"
                  accessible={false}
                />
              </View>
              <Text style={styles.actionText}>{t('listingSuccess.actions.shareListing')}</Text>
            </View>
            <AppIcon
              name="chevron-forward"
              size={IconSize.sm}
              color="textMuted"
              accessible={false}
            />
          </AnimatedPressable>
        ) : null}

        <AnimatedPressable
          style={styles.actionRowBtn}
          activeOpacity={0.8}
          onPress={handleCreateAnother}
        >
          <View style={styles.actionLeft}>
            <View style={styles.actionIconBox}>
              <AppIcon
                name="add-circle-outline"
                size={IconSize.md}
                color="textPrimary"
                accessible={false}
              />
            </View>
            <Text style={styles.actionText}>{t('listingSuccess.actions.createAnother')}</Text>
          </View>
          <AppIcon
            name="chevron-forward"
            size={IconSize.sm}
            color="textMuted"
            accessible={false}
          />
        </AnimatedPressable>

        <AnimatedPressable
          style={styles.actionRowBtn}
          activeOpacity={0.8}
          onPress={() => navigation.replace('MainTabs')}
        >
          <View style={styles.actionLeft}>
            <View style={styles.actionIconBox}>
              <AppIcon
                name="home-outline"
                size={IconSize.md}
                color="textPrimary"
                accessible={false}
              />
            </View>
            <Text style={styles.actionText}>{t('listingSuccess.actions.backToFeed')}</Text>
          </View>
          <AppIcon name="arrow-forward" size={IconSize.sm} color="textMuted" accessible={false} />
        </AnimatedPressable>

        </ElevatedSurface>
        </View>

        {/* Tips for selling — first-listing guidance */}
        <View style={styles.tipsCard}>
          <View style={styles.tipsHeader}>
            <AppIcon name="bulb-outline" size={IconSize.sm} color="brand" accessible={false} />
            <Text style={styles.tipsTitle}>{t('listingSuccess.tips.title')}</Text>
          </View>
          <View style={styles.tipRow}>
            <AppIcon name="camera-outline" size={IconSize.micro} color="textMuted" accessible={false} />
            <Text style={styles.tipText}>{t('listingSuccess.tips.photos')}</Text>
          </View>
          <View style={styles.tipRow}>
            <AppIcon name="cash-outline" size={IconSize.micro} color="textMuted" accessible={false} />
            <Text style={styles.tipText}>{t('listingSuccess.tips.pricing')}</Text>
          </View>
          <View style={styles.tipRow}>
            <AppIcon name="chatbubble-outline" size={IconSize.micro} color="textMuted" accessible={false} />
            <Text style={styles.tipText}>{t('listingSuccess.tips.responses')}</Text>
          </View>
          <View style={styles.tipRow}>
            <AppIcon name="share-outline" size={IconSize.micro} color="textMuted" accessible={false} />
            <Text style={styles.tipText}>{t('listingSuccess.tips.share')}</Text>
          </View>
        </View>

        {/* Support link */}
        <View>
          <AnimatedPressable
            style={styles.supportLink}
            activeOpacity={0.8}
            onPress={() => navigation.navigate('HelpSupport')}
          >
            <AppIcon
              name="help-circle-outline"
              size={IconSize.sm}
              color="textMuted"
              accessible={false}
            />
            <Text style={styles.supportLinkText}>
              {t('listingSuccess.support')}
            </Text>
          </AnimatedPressable>
        </View>
      </ScrollView>

      {/* Flat-fee promotion sheet — same sheet the inventory/manage
          surfaces host. A just-published listing cannot already be
          promoted, so existingPromotion is honestly null. */}
      <PromoteListingSheet
        visible={promoteOpen}
        listing={backendListing}
        existingPromotion={null}
        onCreated={() => showToast(t('inventory.promotionStarted'), 'success')}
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
    </SafeAreaView>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },

  content: { paddingHorizontal: Space.lg, paddingTop: Space.xxl, paddingBottom: Space.xxl },

  heroSection: {
    alignItems: 'center',
    marginBottom: Space.xl },
  heroIcon: {
    marginBottom: Space.md },
  heroBigText: {
    fontSize: FontSize.hero,
    lineHeight: FontSize.hero + 4,
    fontFamily: Typography.family.bold,
    color: colors.textPrimary,
    // The published em curve keyed to the hero size — legacy hand-typed
    // -2.2 overshot the curve the display roles carry.
    letterSpacing: trackingPxForSize(FontSize.hero),
    marginBottom: Space.xs },
  heroSubText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textMuted,
    letterSpacing: TypographyV2.body.letterSpacing,
    lineHeight: TypographyV2.body.lineHeight },
  heroMicroCopy: {
    marginTop: Space.sm,
    fontSize: TypographyV2.body.size,
    color: colors.textSecondary,
    fontFamily: TypographyV2.body.fontFamily,
    lineHeight: TypographyV2.body.lineHeight },

  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Space.lg,
    gap: Space.sm },
  idText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    flexShrink: 1,
    lineHeight: TypographyV2.meta.lineHeight,
    letterSpacing: TypographyV2.meta.letterSpacing },

  summaryCard: {
    flexDirection: 'row',
    gap: Space.sm,
    borderRadius: Radius.xl,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.sm,
    marginBottom: Space.xl },
  summaryImageWrap: {
    width: Space.xxl + Space.xxl,
    height: Space.xxl + Space.xxl + Space.sm,
    borderRadius: Radius.lg,
    backgroundColor: colors.surfaceAlt,
    borderWidth: Stroke.standard,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden' },
  summaryImage: {
    width: '100%',
    height: '100%' },
  summaryImageFallback: {
    backgroundColor: colors.surfaceAlt },
  summaryBody: {
    flex: 1,
    justifyContent: 'center' },
  summaryLabel: {
    color: colors.textMuted,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    textTransform: 'uppercase',
    letterSpacing: TypographyV2.meta.letterSpacing,
    lineHeight: TypographyV2.meta.lineHeight },
  summaryTitle: {
    marginTop: Space.xs,
    color: colors.textPrimary,
    fontSize: TypographyV2.sectionTitle.size,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
    fontFamily: TypographyV2.sectionTitle.fontFamily },
  summaryMeta: {
    marginTop: Space.xs,
    color: colors.textSecondary,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    lineHeight: TypographyV2.meta.lineHeight,
    letterSpacing: TypographyV2.meta.letterSpacing },

  actionRowBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Space.md,
    borderBottomWidth: Stroke.standard,
    borderBottomColor: colors.border,
    minHeight: Control.row },
  actionLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md },
  actionIconBox: {
    width: Space.xlXxl,
    height: Space.xlXxl,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center' },
  actionText: {
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    color: colors.textPrimary,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing },

  tipsCard: {
    marginBottom: Space.md,
    paddingHorizontal: Space.md,
    paddingVertical: Space.md,
    backgroundColor: colors.brandSubtle,
    borderRadius: Radius.md,
    borderWidth: Stroke.hairline,
    borderColor: colors.brandBorder,
    gap: Space.sm },
  tipsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm,
    marginBottom: Space.xs },
  tipsTitle: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textPrimary },
  tipRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.sm },
  tipText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary,
    lineHeight: TypographyV2.meta.lineHeight + Space.xxs },

  supportLink: {
    marginTop: Space.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xs,
    paddingVertical: Space.sm },
  supportLinkText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    lineHeight: TypographyV2.meta.lineHeight,
    letterSpacing: TypographyV2.meta.letterSpacing } });
}