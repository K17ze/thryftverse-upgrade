import React, { useMemo } from 'react';
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  StatusBar,
  ScrollView,
  Share,
  Platform } from 'react-native';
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
import { Space, Radius, Stroke, Control } from '../theme/designTokens';
import { MAX_FONT_SCALE, TypographyV2 } from '../theme/typography.v2';
import { FlagshipActionCluster } from '../components/flagship';
import { fetchListingByIdFromApi, duplicateListingOnApi, type ListingApiItem } from '../services/listingsApi';
import { ApiRequestError } from '../lib/apiClient';
import { buildListingShareUrl } from '../components/share';
import { PromoteListingSheet } from '../components/promotions';
import { seedSellDraftFromListing } from '../utils/sellDraftSeed';
import { DEFAULT_LISTING_MEDIA_ASPECT_RATIO, resolveListingMediaAspectRatio } from '../utils/listingMediaGeometry';
import { useBackendData } from '../context/BackendDataContext';
import { useStore } from '../store/useStore';
import { useToast } from '../context/ToastContext';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../platform/server/queryKeys';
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

/** How a publish's outcome is toned. 'live' = on the marketplace now; 'held' =
 *  it exists but buyers can't act on it yet; 'closed' = it was on the
 *  marketplace and no longer is; 'quiet' = a state with no colour meaning. */
export type PublishOutcomeTone = 'live' | 'held' | 'closed' | 'quiet';

/** Keys under `listing.publish.outcome.*` — one per state the API can report. */
export type PublishOutcomeKey =
  | 'publish.outcome.live'
  | 'publish.outcome.underReview'
  | 'publish.outcome.paused'
  | 'publish.outcome.sold'
  | 'publish.outcome.draft'
  | 'publish.outcome.scheduled'
  | 'publish.outcome.checking'
  | 'publish.outcome.unrecognised';

/**
 * The one place this surface decides what it is telling the seller. Maps the
 * vocabulary the listings API actually sends (`active`, `risk_pending`,
 * `paused`, `sold`, `draft`, `scheduled`) to a sentence and a tone. An unmapped status is
 * stated as unconfirmed rather than passed through as a raw server string, and
 * no status at all — the create response carried none and the fresh row has not
 * arrived — is a stated state of its own, not a success.
 */
export function resolvePublishOutcome(status: string | null): { copyKey: PublishOutcomeKey; tone: PublishOutcomeTone } {
  switch (status) {
    case 'active':
      return { copyKey: 'publish.outcome.live', tone: 'live' };
    case 'risk_pending':
      return { copyKey: 'publish.outcome.underReview', tone: 'held' };
    case 'paused':
      return { copyKey: 'publish.outcome.paused', tone: 'held' };
    case 'sold':
      return { copyKey: 'publish.outcome.sold', tone: 'closed' };
    case 'draft':
      return { copyKey: 'publish.outcome.draft', tone: 'quiet' };
    case 'scheduled':
      // A queued publish is a confirmed outcome with a future, not an unconfirmed one. Before this
      // case existed, the seller who scheduled a listing was told the app could not confirm it.
      return { copyKey: 'publish.outcome.scheduled', tone: 'quiet' };
    case null:
      return { copyKey: 'publish.outcome.checking', tone: 'quiet' };
    default:
      return { copyKey: 'publish.outcome.unrecognised', tone: 'quiet' };
  }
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

  const [backendListing, setBackendListing] = React.useState<ListingApiItem | null>(null);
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

  // The route params already describe the listing the app just published, so the
  // surface paints immediately from them. This request refines the one thing
  // they cannot be trusted for — the committed status — and it is deliberately
  // not a gate: while it is in flight the surface states the status as
  // unconfirmed (resolvePublishOutcome) instead of waiting to paint.
  React.useEffect(() => {
    if (!listingId) return;
    let cancelled = false;
    const fetch = async () => {
      try {
        const res = await fetchListingByIdFromApi(listingId);
        if (!cancelled && res.ok && res.listing) {
          setBackendListing(res.listing);
        }
      } catch {
        // ignore — route params remain the source for this render
      }
    };
    void fetch();
    return () => { cancelled = true; };
  }, [listingId]);

  const listingTitle = backendListing?.title || routeTitle || tl('publish.yourListing');
  const listingPriceRaw = backendListing?.priceGbp ?? routePrice;
  const listingPrice = listingPriceRaw != null ? formatFromFiat(listingPriceRaw, 'GBP', { displayMode: 'fiat' }) : null;
  // Category renders only when it looks like display copy — an id-shaped
  // slug would show up as a bogus label, so it is omitted (see
  // looksLikeCategoryLabel for the contract).
  const listingCategoryRaw = backendListing?.category || routeCategoryLabel;
  const listingCategory = looksLikeCategoryLabel(listingCategoryRaw) ? listingCategoryRaw!.trim() : null;
  const listingPhoto = backendListing?.imageUrl || routePhoto;
  // The item is framed by the same geometry authority every other listing
  // surface uses (utils/listingMediaGeometry): real server geometry when the row
  // carries it, the 3:4 standard as the honest fallback, never a shape invented
  // from an id or a fixed square that crops the garment.
  const mediaAspectRatio = backendListing
    ? resolveListingMediaAspectRatio(backendListing)
    : DEFAULT_LISTING_MEDIA_ASPECT_RATIO;

  // Status precedence: the fresh GET wins; the create response (route param) is
  // the fallback. Nothing is defaulted to 'active' — a publish held by
  // risk/moderation must not read as a live one.
  const status = backendListing?.status ?? routeStatus ?? null;
  const isActive = status === 'active';
  // One statement of what just happened, in the tone of the state it describes.
  // This surface used to state the same fact three times — a headline that
  // collapsed every held state into "Submitted", a body line restating it, and a
  // status pill naming the label again. The sentence is the state now: precise
  // per state, first-class for the state that is not known yet, and never a raw
  // server string. The dot carries the tone, so colour is never the only signal.
  const outcome = resolvePublishOutcome(status);
  const outcomeColor = outcome.tone === 'live'
    ? colors.successText
    : outcome.tone === 'held'
      ? colors.warningText
      : colors.textMuted;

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
              ? `${tl('publish.share.message', { title: listingTitle })}\n${url}`
              : tl('publish.share.message', { title: listingTitle }) },
        { dialogTitle: tl('publish.share.title') }
      );
    } catch {
      // User cancelled share
    }
  }, [listingId, listingTitle, tl]);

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

  const handleContinueBrowsing = React.useCallback(() => {
    // replace, for the same reason as 'Sell' above: this screen was reached by
    // replace from the publish flow, so navigating would leave it under the
    // tabs and Back would return to a receipt of a listing already handled.
    navigation.replace('MainTabs');
  }, [navigation]);

  const handleManageListing = React.useCallback(() => {
    if (listingId) {
      navigation.push('ManageListing', { itemId: listingId });
    }
  }, [navigation, listingId]);

  const handleSellSimilar = React.useCallback(async () => {
    if (!backendListing) return;
    // eBay "Sell similar" — the server clones the listing into a NEW draft
    // (media travels: listing_images + media_bindings re-pointed at the
    // same assets) and the seller lands on EditListing with that draft —
    // the same landing the manage and inventory verbs take. A 404 means
    // the endpoint isn't deployed here: the honest fallback is the local
    // seed (fields only; remote photos can't re-attach without a verified
    // finalization), which replaces onto the composer as before.
    try {
      const res = await duplicateListingOnApi(backendListing.id);
      if ((res.status ?? 'draft') === 'draft') {
        navigation.navigate('EditListing', { itemId: res.listingId });
      } else {
        navigation.navigate('ManageListing', { itemId: res.listingId });
      }
    } catch (e) {
      if (e instanceof ApiRequestError && e.status === 404) {
        seedSellDraftFromListing(backendListing);
        navigation.replace('Sell');
        return;
      }
      showToast(tl('manage.sellSimilarFailed'), 'error');
    }
  }, [navigation, backendListing, showToast, tl]);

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
        {/* One statement of what just happened. The dot carries the tone; the
            sentence is precise about the state, including the state that is not
            known yet. This surface is itself the success feedback (§27.9 S3) —
            the listing below it is the achievement — so there is no celebration
            glyph, no headline that flattens every held state into one word, and
            no second control restating the label. */}
        <View style={styles.outcomeRow}>
          <View style={[styles.outcomeDot, { backgroundColor: outcomeColor }]} />
          <Text style={styles.outcomeText} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{tl(outcome.copyKey)}</Text>
        </View>

        {/* The listing is the dominant object. Real media at its own geometry,
            not a thumbnail beside a label. */}
        {listingPhoto ? (
          <View style={[styles.media, { aspectRatio: mediaAspectRatio }]}>
            <CachedImage
              uri={listingPhoto}
              style={styles.mediaImage}
              contentFit="cover"
            />
          </View>
        ) : (
          <View style={[styles.media, styles.mediaEmpty, { aspectRatio: mediaAspectRatio }]}>
            <AppIcon concept="image" size={IconSize.hero} color="textMuted" accessible={false} />
          </View>
        )}

        <Text style={styles.title} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
          {listingTitle}
        </Text>
        <Text style={styles.meta}>
          {listingPrice || tl('publish.pricePending')}
          {listingCategory ? ` · ${listingCategory}` : ''}
        </Text>
        {/* Quiet reference copy for support and search — an identifier, not a
            label, and not a heading about the thing already on screen. */}
        {listingId ? (
          <Text style={styles.reference} numberOfLines={1}>
            {listingId}
          </Text>
        ) : null}

        {/* Two exits, each with a real destination, stated as controls. What
            acts ON the listing is a quiet verb list beneath them — no icon
            boxes, no chevron on every row. */}
        <FlagshipActionCluster
          actions={[
            ...(listingId
              ? [{ label: tl('publish.actions.viewListing'), onPress: handleViewListing, variant: 'primary' as const }]
              : []),
            { label: tl('publish.actions.continueBrowsing'), onPress: handleContinueBrowsing, variant: 'secondary' as const },
          ]}
        />

        <View style={styles.verbs}>
          {listingId ? (
            <VerbRow label={tl('publish.actions.manageListing')} onPress={handleManageListing} />
          ) : null}
          {/* Promote is offered only for a committed 'active' listing whose row
              the server returned; a held or draft publish never offers it. */}
          {isActive && backendListing ? (
            <VerbRow label={ti('actions.promote')} onPress={() => setPromoteOpen(true)} />
          ) : null}
          {/* "Sell similar" seeds the composer from the real row, so it needs
              the row. */}
          {backendListing ? (
            <VerbRow label={tl('manage.sellSimilar')} onPress={handleSellSimilar} />
          ) : null}
          {listingId ? (
            <VerbRow label={tl('publish.actions.shareListing')} onPress={handleShare} />
          ) : null}
          <VerbRow label={tl('publish.actions.createAnother')} onPress={handleCreateAnother} />
        </View>


        {/* The one escape hatch for anything this surface cannot answer. */}
        <Pressable
          style={({ pressed }) => [styles.supportLink, pressed && { opacity: 0.6 }]}
          onPress={() => navigation.navigate('HelpSupport')}
          accessibilityRole="button"
          accessibilityLabel={tl('publish.support')}
        >
          <AppIcon concept="help" size={IconSize.compact} color="textMuted" accessible={false} />
          <Text style={styles.supportLinkText}>{tl('publish.support')}</Text>
        </Pressable>
      </ScrollView>

      {/* Flat-fee promotion sheet — same sheet the inventory/manage
          surfaces host. A just-published listing cannot already be
          promoted, so existingPromotion is honestly null. */}
      <PromoteListingSheet
        visible={promoteOpen}
        listing={backendListing}
        existingPromotion={null}
        onCreated={() => showToast(ti('promotionStarted'), 'success')}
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

/**
 * A verb that acts on the listing: a transparent 44pt row with a hairline
 * separator, where the label is the whole control (§4 — no icon box, no chevron
 * on every row, no visible containment without a reason). Callers render a row
 * only when the listing row it acts on is actually in hand.
 */
function VerbRow({ label, onPress }: { label: string; onPress: () => void }) {
  const { colors } = useAppTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        {
          minHeight: Control.row,
          paddingVertical: Space.md,
          justifyContent: 'center',
          borderTopWidth: Stroke.hairline,
          borderTopColor: colors.border,
          opacity: pressed ? 0.62 : 1,
        },
      ]}
    >
      <Text
        maxFontSizeMultiplier={MAX_FONT_SCALE.content}
        style={{
          color: colors.textPrimary,
          fontSize: TypographyV2.body.size,
          fontFamily: TypographyV2.body.fontFamily,
          lineHeight: TypographyV2.body.lineHeight,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },

  content: { paddingHorizontal: Space.lg, paddingTop: Space.xxl, paddingBottom: Space.xxl },

  outcomeRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.sm,
    marginBottom: Space.lg },
  outcomeDot: {
    // 8pt tone marker dropped onto the first text line. The sentence states the
    // state in words; the colour is never the only signal (AGENTS.md §13).
    width: Space.sm,
    height: Space.sm,
    borderRadius: Radius.full,
    marginTop: Space.xxs },
  outcomeText: {
    flex: 1,
    color: colors.textPrimary,
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    lineHeight: TypographyV2.bodyStrong.lineHeight },

  // The listing is the dominant object: media at the row's own ratio, framed by
  // the app's 12–16pt media radius, no border and no card around it.
  media: {
    width: '100%',
    borderRadius: Radius.lg,
    backgroundColor: colors.surfaceAlt,
    overflow: 'hidden' },
  mediaImage: {
    width: '100%',
    height: '100%' },
  mediaEmpty: {
    alignItems: 'center',
    justifyContent: 'center' },

  title: {
    marginTop: Space.md,
    color: colors.textPrimary,
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing },
  meta: {
    marginTop: Space.xs,
    color: colors.textSecondary,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    lineHeight: TypographyV2.meta.lineHeight,
    letterSpacing: TypographyV2.meta.letterSpacing },
  // Reference copy for support and search — quiet, and not a heading about the
  // object already filling the screen above it.
  reference: {
    marginTop: Space.xs,
    color: colors.textMuted,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    lineHeight: TypographyV2.meta.lineHeight },

  verbs: { marginTop: Space.xxl },

  supportLink: {
    marginTop: Space.xl,
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    gap: Space.xs,
    paddingVertical: Space.sm,
    minHeight: Control.hit },
  supportLinkText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    lineHeight: TypographyV2.meta.lineHeight,
    letterSpacing: TypographyV2.meta.letterSpacing } });
}