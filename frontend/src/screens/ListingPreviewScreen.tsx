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
import { Space, DockConstants, Radius, Control, Scrim, HitSlop } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { useStore } from '../store/useStore';
import { haptics } from '../utils/haptics';
import { AppIcon } from '../components/common/AppIcon';
import { IconSize } from '../theme/iconTokens';
import { ImageViewer } from '../components/ImageViewer';
import { CommerceSpecTable, type CommerceSpecRowItem } from '../components/commerce/detail/CommerceSpecTable';
import { ListingIdentityBlock } from '../components/listing/ListingIdentityBlock';
import { ListingPreviewFooter } from '../components/listing/ListingPreviewFooter';
import { CachedImage } from '../components/CachedImage';
import { t } from '../i18n';


type Props = NativeStackScreenProps<RootStackParamList, 'ListingPreview'>;

export default function ListingPreviewScreen({ navigation, route }: Props) {
  const { preview, origin } = route.params ?? {};
  const insets = useSafeAreaInsets();
  const { formatFromFiat } = useFormattedPrice();
  const currentUser = useStore((s) => s.currentUser);
  const { colors } = useAppTheme();
  const { width: SCREEN_W, height: SCREEN_H } = useWindowDimensions();
  const HERO_HEIGHT = SCREEN_H * 0.65;
  const styles = useMemo(() => createStyles(colors, SCREEN_W, HERO_HEIGHT), [colors, SCREEN_W, HERO_HEIGHT]);

  const photos = preview?.photos ?? [];
  const title = preview?.title?.trim() || t('preview.untitled');
  const hasRealTitle = !!preview?.title?.trim();
  const priceText = preview?.price != null
    ? formatFromFiat(preview.price, 'GBP', { displayMode: 'fiat' })
    : null;
  const originalPriceText = preview?.originalPrice != null && preview.originalPrice > 0
    ? formatFromFiat(preview.originalPrice, 'GBP', { displayMode: 'fiat' })
    : null;
  const hasDiscount = priceText != null && originalPriceText != null && preview!.originalPrice! > (preview!.price ?? 0);

  const specs = useMemo<CommerceSpecRowItem[]>(() => {
    const rows: CommerceSpecRowItem[] = [];
    if (preview?.size) rows.push({ key: 'size', label: t('preview.spec.size'), value: preview.size });
    if (preview?.condition) rows.push({ key: 'condition', label: t('preview.spec.condition'), value: preview.condition });
    if (preview?.category) rows.push({ key: 'category', label: t('preview.spec.category'), value: preview.category });
    if (preview?.brand) rows.push({ key: 'brand', label: t('preview.spec.brand'), value: preview.brand });
    if (preview?.shippingMethod) {
      const method = preview.shippingMethod.charAt(0).toUpperCase() + preview.shippingMethod.slice(1);
      const payer = preview.shippingPayer === 'seller' ? t('preview.freeShipping') : t('preview.buyerPays');
      rows.push({ key: 'shipping', label: t('preview.spec.shipping'), value: `${method} · ${payer}` });
    } else {
      rows.push({ key: 'shipping', label: t('preview.spec.shipping'), value: t('preview.checkoutConfirmed') });
    }
    return rows;
  }, [preview]);

  const shippingRows = useMemo<CommerceSpecRowItem[]>(() => [
    {
      key: 'shippingMethod',
      label: t('preview.spec.shippingMethod'),
      value: preview?.shippingMethod
        ? preview.shippingMethod.charAt(0).toUpperCase() + preview.shippingMethod.slice(1)
        : t('preview.checkoutConfirmed'),
    },
    {
      key: 'shippingCost',
      label: t('preview.spec.shippingCost'),
      value: preview?.shippingPayer === 'seller'
        ? t('preview.freeShipping')
        : preview?.shippingPayer === 'buyer'
        ? t('preview.buyerPays')
        : t('preview.checkoutConfirmed'),
    },
    {
      key: 'payment',
      label: t('preview.spec.payment'),
      value: t('preview.paymentVia'),
    },
  ], [preview]);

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
          {photos.length > 0 ? (
            <ImageViewer
              images={photos}
              height={HERO_HEIGHT}
              onIndexChange={() => {}}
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
            price={priceText ?? '—'}
            originalPrice={hasDiscount ? originalPriceText : null}
            hasDiscount={hasDiscount}
          />

        {!hasRealTitle && (
          <Text style={styles.authoringHint}>{t('preview.untitledHint')}</Text>
        )}
        </View>

        {/* ── 3. PURCHASE CONTEXT ── */}
        <View>
          <View style={styles.contextRow}>
            <AppIcon name="info" size={IconSize.xs} color="textMuted" opticalCenter accessible={false} />
            <Text style={styles.contextText}>
              {t('preview.checkoutNote')}
            </Text>
          </View>
        </View>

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
    zIndex: 10 },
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
    letterSpacing: 0.8 },
  authoringHint: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    fontStyle: 'italic',
    paddingHorizontal: Space.md,
    paddingBottom: Space.sm },
  contextRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs + 2,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm },
  contextText: {
    flex: 1,
    fontSize: TypographyV2.metaCopy.size,
    fontFamily: TypographyV2.metaCopy.fontFamily,
    lineHeight: TypographyV2.metaCopy.lineHeight,
    color: colors.textMuted },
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
    marginTop: Space.xs / 2 } });
}