import React, { useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  useWindowDimensions,
  Pressable } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { LinearGradient } from 'expo-linear-gradient';
import { RootStackParamList } from '../navigation/types';
import { useAppTheme } from '../theme/ThemeContext';
import type { ThemeColors } from '../theme/ThemeContext';
import { Control, DockConstants, HitSlop, LetterSpacing, Radius, Scrim, Space, ZIndex } from '../theme/designTokens'
import { TypographyV2 } from '../theme/typography.v2';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { useStore } from '../store/useStore';
import { haptics } from '../utils/haptics';
import { AppIcon } from '../components/common/AppIcon';
import { IconSize } from '../theme/iconTokens';
import { MediaStage } from '../components/media/MediaStage';
import { mediaStageFromUris } from '../contracts/mediaStage';
import { CommerceSpecTable, type CommerceSpecRowItem } from '../components/commerce/detail/CommerceSpecTable';
import { ListingIdentityBlock } from '../components/listing/ListingIdentityBlock';
import { ListingPreviewFooter } from '../components/listing/ListingPreviewFooter';
import { CachedImage } from '../components/CachedImage';
import { t } from '../i18n';
import { namespaceT } from '../i18n/i18n';
import {
  describeListingPostage,
  resolveListingPurchaseTerms,
} from '../platform/product/listingPurchaseTerms';


type Props = NativeStackScreenProps<RootStackParamList, 'ListingPreview'>;
type PreviewParams = NonNullable<RootStackParamList['ListingPreview']>['preview'];
type TranslateFn = typeof t;
type FormatFromFiatFn = ReturnType<typeof useFormattedPrice>['formatFromFiat'];

/**
 * Specification rows — the mode-independent part of the preview table.
 * Exported so the field matrix is unit-testable without mounting the
 * screen. Only facts the draft actually carries appear (truthful UI:
 * absent fact = absent row, never a fabricated '—'). Shipping is NOT a
 * spec row — the shipping table below owns those facts (the duplicated
 * row-vs-table that made the same data render twice is removed here).
 */
export function buildPreviewSpecRows(
  preview: PreviewParams | undefined,
  translate: TranslateFn,
): CommerceSpecRowItem[] {
  const rows: CommerceSpecRowItem[] = [];
  if (preview?.size) rows.push({ key: 'size', label: translate('preview.spec.size'), value: preview.size });
  if (preview?.condition) rows.push({ key: 'condition', label: translate('preview.spec.condition'), value: preview.condition });
  if (preview?.category) rows.push({ key: 'category', label: translate('preview.spec.category'), value: preview.category });
  if (preview?.subcategory) rows.push({ key: 'subcategory', label: translate('preview.spec.subcategory'), value: preview.subcategory });
  if (preview?.brand) rows.push({ key: 'brand', label: translate('preview.spec.brand'), value: preview.brand });
  if (preview?.acceptsOffers !== undefined) {
    rows.push({
      key: 'offers',
      label: translate('preview.spec.offers'),
      value: preview.acceptsOffers
        ? preview.minOfferPct != null
          ? translate('preview.offers.abovePct', { pct: preview.minOfferPct })
          : translate('preview.offers.accepted')
        : translate('preview.offers.notAccepted'),
    });
  }
  if (preview?.sustainabilityTags && preview.sustainabilityTags.length > 0) {
    rows.push({ key: 'sustainability', label: translate('preview.spec.sustainability'), value: preview.sustainabilityTags.join(', ') });
  }
  return rows;
}

/**
 * Auction economics rows — what the seller entered on the sell form's
 * auction fields, rendered instead of a meaningless '—' price slot for
 * `listingMode === 'auction'`. Reserve/duration rows are omitted when
 * the draft carries no value for them.
 */
export function buildPreviewAuctionRows(
  preview: PreviewParams | undefined,
  formatFromFiat: FormatFromFiatFn,
  translate: TranslateFn,
): CommerceSpecRowItem[] {
  const rows: CommerceSpecRowItem[] = [];
  if (preview?.startingBid != null) {
    rows.push({ key: 'startingBid', label: translate('preview.auction.startingBid'), value: formatFromFiat(preview.startingBid, 'GBP', { displayMode: 'fiat' }) });
  }
  if (preview?.reservePrice != null) {
    rows.push({ key: 'reservePrice', label: translate('preview.auction.reserve'), value: formatFromFiat(preview.reservePrice, 'GBP', { displayMode: 'fiat' }) });
  }
  if (preview?.auctionDurationHours != null && Number.isFinite(preview.auctionDurationHours) && preview.auctionDurationHours > 0) {
    rows.push({ key: 'duration', label: translate('preview.auction.duration'), value: translate('preview.auction.hours', { hours: preview.auctionDurationHours }) });
  }
  return rows;
}

/**
 * The price slot in the identity block: an auction preview has no fixed
 * price, so the slot carries the entered starting bid (its own value,
 * not a '—' stand-in). Sell-now and co-own keep `price`.
 */
export function previewHeroPriceText(
  preview: PreviewParams | undefined,
  formatFromFiat: FormatFromFiatFn,
): string | null {
  if (preview?.listingMode === 'auction') {
    return preview.startingBid != null
      ? formatFromFiat(preview.startingBid, 'GBP', { displayMode: 'fiat' })
      : null;
  }
  return preview?.price != null
    ? formatFromFiat(preview.price, 'GBP', { displayMode: 'fiat' })
    : null;
}

export default function ListingPreviewScreen({ navigation, route }: Props) {
  const { preview, origin } = route.params ?? {};
  const insets = useSafeAreaInsets();
  const { formatFromFiat } = useFormattedPrice();
  const currentUser = useStore((s) => s.currentUser);
  const { colors } = useAppTheme();
  const { width: SCREEN_W, height: SCREEN_H } = useWindowDimensions();
  const HERO_HEIGHT = SCREEN_H * 0.65;
  const styles = useMemo(() => createStyles(colors, SCREEN_W, HERO_HEIGHT), [colors, SCREEN_W, HERO_HEIGHT]);

  // A draft carries uploaded URLs only — no media records, so no placeholder,
  // ladder or focal point is claimed for it.
  const draftPhotos = preview?.photos;
  const heroMedia = useMemo(() => mediaStageFromUris(draftPhotos), [draftPhotos]);
  const title = preview?.title?.trim() || t('preview.untitled');
  const hasRealTitle = !!preview?.title?.trim();
  const isAuction = preview?.listingMode === 'auction';
  const priceText = preview?.price != null
    ? formatFromFiat(preview.price, 'GBP', { displayMode: 'fiat' })
    : null;
  const originalPriceText = preview?.originalPrice != null && preview.originalPrice > 0
    ? formatFromFiat(preview.originalPrice, 'GBP', { displayMode: 'fiat' })
    : null;
  const hasDiscount = !isAuction && priceText != null && originalPriceText != null && preview!.originalPrice! > (preview!.price ?? 0);
  const heroPriceText = previewHeroPriceText(preview, formatFromFiat);

  const specs = useMemo<CommerceSpecRowItem[]>(() => buildPreviewSpecRows(preview, t), [preview]);
  const auctionRows = useMemo<CommerceSpecRowItem[]>(
    () => buildPreviewAuctionRows(preview, formatFromFiat, t),
    [preview, formatFromFiat]);

  // The preview's postage rows read the same resolver the item page does, so
  // the seller is shown the terms their listing actually publishes, in the
  // words the buyer will read them in. These rows used to be written by hand
  // here: the service name was the wire key with its first letter capitalised
  // ('standard' → "Standard"), which is not the label the listing publishes
  // and stays English whatever language the buyer reads in.
  //
  // The route carries `shipping_payer` as a loose string; the term has two
  // real values, so anything else is treated as not stated rather than
  // guessed at. Narrowed once, here, so the rows and the resolver agree.
  const statedPayer = preview?.shippingPayer === 'seller' || preview?.shippingPayer === 'buyer'
    ? preview.shippingPayer
    : null;
  const postageTerms = useMemo(() => resolveListingPurchaseTerms({
    itemPrice: preview?.price ?? null,
    currency: 'GBP',
    shippingMethod: preview?.shippingMethod ?? null,
    shippingPayer: statedPayer,
    // Declared postage (migration 424) — the preview resolves the same terms
    // the item page will, including the seller-stated figure.
    shippingCostMinor: preview?.shippingCostMinor ?? null,
  }), [preview, statedPayer]);

  const shippingRows = useMemo<CommerceSpecRowItem[]>(() => {
    const fiat = (price: number) => formatFromFiat(price, 'GBP', { displayMode: 'fiat' });
    const rows: CommerceSpecRowItem[] = [];
    // A service name appears only when the listing publishes one — the same
    // rule the item page follows. A name the seller never chose would be a
    // term the buyer sees that nobody agreed to.
    if (postageTerms.advertisedService) {
      rows.push({
        key: 'shippingMethod',
        label: t('preview.spec.shippingMethod'),
        value: postageTerms.advertisedService,
      });
    }
    rows.push({
      key: 'shippingCost',
      label: t('preview.spec.shippingCost'),
      // A declared figure (migration 424) states what the seller charges, in
      // the seller's own authored words; otherwise the checkout/absence rows
      // as before. "Confirmed at checkout" would describe terms nobody set.
      value: postageTerms.declaredCostGbp != null
        ? describeListingPostage(postageTerms, fiat, namespaceT('listing')).priceFact
        : statedPayer == null
          ? namespaceT('listing')('shipping.notStated')
          : describeListingPostage(postageTerms, fiat, namespaceT('listing')).checkout,
    });
    rows.push({
      key: 'payment',
      label: t('preview.spec.payment'),
      value: t('preview.paymentVia'),
    });
    return rows;
  }, [postageTerms, statedPayer, formatFromFiat, t]);

  const description = preview?.description?.trim();
  const sellerName = currentUser?.displayName || currentUser?.username || t('preview.you');
  const sellerAvatar = currentUser?.avatar || null;

  const handleBack = () => {
    haptics.press();
    navigation.goBack();
  };

  return (
    <View style={styles.container}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        {/* ── 1. EDGE-TO-EDGE MEDIA HERO ── */}
        <View style={styles.heroWrap}>
          {heroMedia.length > 0 ? (
            // The same media engine the published product page uses: zoom,
            // per-frame load failure with retry, position dots. A draft hero
            // is not a lesser surface.
            <MediaStage
              items={heroMedia}
              presentation="inline"
              pageWidth={SCREEN_W}
              pageHeight={HERO_HEIGHT}
              chrome="dots"
              canvasColor={colors.background}
            />
          ) : (
            <View style={styles.heroEmpty}>
              <AppIcon name="image" size={IconSize.display} color="textMuted" opticalCenter accessible={false} />
              <Text style={styles.heroEmptyText}>{t('preview.noPhotos')}</Text>
            </View>
          )}

          {/* Top scrim — Scrim.top grammar (codebase convention:
              expo-linear-gradient fading to transparent), not a solid band. */}
          <LinearGradient
            colors={Scrim.top.colors}
            locations={Scrim.top.locations}
            style={[
              styles.topScrim,
              { height: Math.max(insets.top, 20) + Control.hit + Space.lg },
            ]}
            pointerEvents="none"
            accessibilityElementsHidden
          />
          <View style={[styles.floatingHeader, { paddingTop: Math.max(insets.top, 20) }]}>
            <Pressable
              style={({ pressed }) => [styles.controlBtn, pressed && { opacity: 0.6 }]}
              onPress={handleBack}
              hitSlop={{ top: HitSlop.around(Control.hit), bottom: HitSlop.around(Control.hit), left: 12, right: 12 }}
              accessibilityRole="button"
              accessibilityLabel={t('preview.goBack')}
            >
              {/* 44pt transparent target; the visible plate is the smaller
                  scrim circle (CameraLensStrip grammar). */}
              <View style={styles.controlBtnPlate}>
                <AppIcon name="back" size={IconSize.lg} color="scrimTextPrimary" opticalCenter accessible={false} />
              </View>
            </Pressable>
          </View>

          {/* PREVIEW indicator — mediaOverlayScrim plate on the hero. */}
          <View style={styles.previewBadge}>
            <Text style={styles.previewBadgeText}>{t('preview.badge')}</Text>
          </View>
        </View>

        {/* ── 2. PRODUCT IDENTITY ── */}
        <View>
          <ListingIdentityBlock
            brand={preview?.brand}
            title={title}
            price={heroPriceText ?? '—'}
            originalPrice={hasDiscount ? originalPriceText : null}
            hasDiscount={hasDiscount}
          />

        {!hasRealTitle && (
          <Text style={styles.authoringHint}>{t('preview.untitledHint')}</Text>
        )}
        </View>

        {/* ── 3. PURCHASE CONTEXT ── */}
        {/* Removed: a standing line saying "payment and delivery options are
            confirmed at checkout". The payment row and the postage rows below
            state both facts exactly, and the line contradicted them for every
            seller who had just authored delivery terms. */}

        {/* ── 3b. AUCTION ECONOMICS ──
            Only for listingMode === 'auction': what the seller actually
            entered (bid floor, optional reserve, duration) — the fact a
            '—' price slot could not express. */}
        {isAuction && auctionRows.length > 0 && (
          <View style={styles.sectionGroup}>
            <Text style={styles.sectionHeading}>{t('preview.section.auction')}</Text>
            <CommerceSpecTable items={auctionRows} />
          </View>
        )}

        {/* ── 4. SPECIFICATIONS ──
            eBay vi_pages_labels_values_table grammar: flat canvas, hairline
            separators, label ~65% / value ~35% — no boxed border. */}
        {specs.length > 0 && (
          <View style={styles.sectionGroup}>
            <Text style={styles.sectionHeading}>{t('preview.section.specs')}</Text>
            <CommerceSpecTable items={specs} />
          </View>
        )}

        {/* ── 5. DESCRIPTION ── */}
        <View style={styles.sectionGroup}>
          <Text style={styles.sectionHeading}>{t('preview.section.description')}</Text>
          {description ? (
            <Text style={styles.descriptionText}>{description}</Text>
          ) : (
            <Text style={styles.descriptionPlaceholder}>
              {t('preview.noDescription')}
            </Text>
          )}
        </View>

        {/* ── 6. SELLER PREVIEW ── */}
        <View style={styles.sectionGroup}>
          <Text style={styles.sectionHeading}>{t('preview.section.seller')}</Text>
          <View style={styles.sellerRow}>
            {sellerAvatar ? (
              <CachedImage
                uri={sellerAvatar}
                style={styles.sellerAvatar}
                containerStyle={{ width: Space.xl + Space.xs, height: Space.xl + Space.xs, borderRadius: Radius.xxl }}
                contentFit="cover"
              />
            ) : (
              <View style={[styles.sellerAvatar, styles.sellerAvatarFallback]}>
                <AppIcon concept="profile" size={IconSize.sm} color="textMuted" opticalCenter accessible={false} />
              </View>
            )}
            <View style={styles.sellerInfo}>
              <Text style={styles.sellerName} numberOfLines={1}>{sellerName}</Text>
              <Text style={styles.sellerSubtext}>{t('preview.sellerPreview')}</Text>
            </View>
          </View>
        </View>

        {/* ── 7. SHIPPING & PAYMENT ── */}
        <View style={styles.sectionGroup}>
          <Text style={styles.sectionHeading}>{t('preview.section.shipping')}</Text>
          <CommerceSpecTable items={shippingRows} />
        </View>

        <View style={{ height: DockConstants.singleActionHeight }} />
      </ScrollView>

      {/* ── 8. STICKY RETURN-TO-EDITOR FOOTER ── */}
      <ListingPreviewFooter
        origin={origin}
        onBack={handleBack}
        bottomInset={insets.bottom}
      />
    </View>
  );
}

function createStyles(colors: ThemeColors, screenWidth: number, heroHeight: number) {
  return StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background },
  scrollContent: {
    paddingBottom: 0 },
  heroWrap: {
    width: screenWidth,
    height: heroHeight,
    backgroundColor: colors.surfaceAlt,
    overflow: 'hidden' },
  heroEmpty: {
    // Fills heroWrap; the hero dims live on the parent, not twice.
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.sm },
  heroEmptyText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textMuted },
  topScrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0 },
  floatingHeader: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: Space.md,
    zIndex: ZIndex.elevated },
  controlBtn: {
    // 44pt transparent target — the visible shape is the plate inside.
    width: Control.hit,
    height: Control.hit,
    alignItems: 'center',
    justifyContent: 'center' },
  controlBtnPlate: {
    // Compact scrim plate (Control.chrome) for media contrast — not a
    // 44pt tile.
    width: Control.chrome,
    height: Control.chrome,
    borderRadius: Radius.full,
    backgroundColor: colors.mediaOverlayScrim,
    alignItems: 'center',
    justifyContent: 'center' },
  previewBadge: {
    position: 'absolute',
    bottom: Space.md,
    left: Space.md,
    backgroundColor: colors.mediaOverlayScrim,
    paddingHorizontal: Space.smMd,
    paddingVertical: Space.xs,
    borderRadius: Radius.md },
  previewBadgeText: {
    // scrimTextPrimary — textInverse flips to black in dark mode and would
    // sit unreadable on the fixed-dark mediaOverlayScrim plate.
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.scrimTextPrimary,
 },
  authoringHint: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    fontStyle: 'italic',
    paddingHorizontal: Space.md,
    paddingBottom: Space.sm },
  sectionGroup: {
    paddingHorizontal: Space.md,
    paddingTop: Space.lg },
  sectionHeading: {
    // The canonical caps label role owns uppercase + tracking.
    fontSize: TypographyV2.label.size,
    fontFamily: TypographyV2.label.fontFamily,
    color: colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: TypographyV2.label.letterSpacing,
    marginBottom: Space.sm },
  descriptionText: {
    // Reading-length copy: regular weight, the bodyCopy line box — not the
    // semibold emphasis role that made the whole description read bold.
    fontSize: TypographyV2.bodyCopy.size,
    fontFamily: TypographyV2.bodyCopy.fontFamily,
    color: colors.textPrimary,
    lineHeight: TypographyV2.bodyCopy.lineHeight },
  descriptionPlaceholder: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textMuted,
    fontStyle: 'italic' },
  sellerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.sm },
  sellerAvatar: {
    width: Space.xl + Space.xs,
    height: Space.xl + Space.xs,
    borderRadius: Radius.xxl },
  sellerAvatarFallback: {
    backgroundColor: colors.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center' },
  sellerInfo: {
    flex: 1 },
  sellerName: {
    // One weight delta names the seller; the meta subline stays quiet.
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    color: colors.textPrimary },
  sellerSubtext: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    marginTop: Space.xxs } });
}