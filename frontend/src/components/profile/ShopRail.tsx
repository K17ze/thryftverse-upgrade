import React, { useMemo } from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, GlyphShadow } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { CachedImage } from '../CachedImage';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { useAppTranslation } from '../../i18n/useAppTranslation';

/**
 * Normalised item shape for the ShopRail — decoupled from both the domain
 * Listing type and the ListingApiItem backend type so both profile screens
 * can feed it without a heavy mapper.
 */
export interface ShopRailItem {
  id: string;
  title: string;
  price: number;
  imageUri: string;
  brand: string | null;
  isSold?: boolean;
  isPinned?: boolean;
  /** Listing format — auction lots open "Manage auction" for the owner. */
  listingKind?: 'auction' | 'coown';
}

interface ShopRailProps {
  items: ShopRailItem[];
  onPressItem: (id: string, listingKind?: 'auction' | 'coown') => void;
  /** Optional: long-press handler for owner pin/unpin (MyProfile only). */
  onLongPressItem?: (id: string) => void;
}

const CARD_WIDTH = 140;
// 4:5 portrait — the reference census measured in Design.md (2026-11-21):
// "3:4 appears in none of the reference binaries; where they author a portrait
// tile it is 4:5 (Pinterest 50x64) or 2:3 (100x150)". The rail used to ship
// 140×186 (~3:4), a ratio no reference binary publishes; 140×175 is 4:5.
const CARD_IMAGE_HEIGHT = 175;

/**
 * ShopRail — horizontal discovery rail showing a curated selection of a
 * user's listings. Renders nothing when the items list is empty (no empty
 * state — the rail is simply omitted per spec).
 *
 * Design: flat canvas, one "Featured" title (the rail is the curated,
 * pinned selection — not the full listings grid below it), hairline
 * separator above, compact portrait cards with price below the image.
 * Pinned items show a small pin glyph. No card-on-card, no decorative chrome.
 */
export function ShopRail({ items, onPressItem, onLongPressItem }: ShopRailProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('profile');
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { formatFromFiat } = useFormattedPrice();

  if (items.length === 0) return null;

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>{t('shopRail.title')}</Text>
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        {items.map((item) => {
          const hasImage = item.imageUri.length > 0;
          return (
            <AnimatedPressable
              key={item.id}
              style={styles.card}
              onPress={() => onPressItem(item.id, item.listingKind)}
              onLongPress={onLongPressItem ? () => onLongPressItem(item.id) : undefined}
              activeOpacity={0.9}
              accessibilityRole="button"
              accessibilityLabel={`${item.title}, ${formatFromFiat(item.price, 'GBP', { displayMode: 'fiat' })}${item.isPinned ? ', pinned' : ''}${item.isSold ? ', sold' : ''}`}
              accessibilityHint="Opens listing details"
            >
              <View style={styles.imageWrap}>
                {hasImage ? (
                  <CachedImage
                    uri={item.imageUri}
                    style={styles.image}
                    containerStyle={{ width: '100%', height: '100%', borderRadius: Radius.xl }}
                    contentFit="cover"
                    downscaleWidth={CARD_WIDTH}
                  />
                ) : (
                  <View style={styles.imagePlaceholder}>
                    <AppIcon name="shirt-outline" size="lg" color="textMuted" decorative />
                  </View>
                )}
                {item.isPinned ? (
                  <View style={styles.pinnedBadge} pointerEvents="none">
                    <AppIcon name="pin" variant="filled" size="micro" color="scrimTextPrimary" decorative />
                  </View>
                ) : null}
                {item.isSold ? (
                  <>
                    <LinearGradient
                      colors={['transparent', 'rgba(0,0,0,0.45)']}
                      style={styles.soldFade}
                      pointerEvents="none"
                    />
                    <View style={styles.soldLabelWrap} pointerEvents="none">
                      <Text style={styles.soldText}>{t('tile.sold')}</Text>
                    </View>
                  </>
                ) : null}
              </View>
              <Text style={styles.price} numberOfLines={1}>
                {formatFromFiat(item.price, 'GBP', { displayMode: 'fiat' })}
              </Text>
              <Text style={styles.brand} numberOfLines={1}>
                {item.brand ?? item.title}
              </Text>
            </AnimatedPressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    container: {
      paddingVertical: Space.md,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border },
    header: {
      paddingHorizontal: Space.md,
      marginBottom: Space.sm },
    title: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textPrimary,
      letterSpacing: TypographyV2.bodyStrong.letterSpacing },
    scrollContent: {
      paddingHorizontal: Space.md,
      gap: Space.sm },
    card: {
      width: CARD_WIDTH },
    imageWrap: {
      width: CARD_WIDTH,
      height: CARD_IMAGE_HEIGHT,
      borderRadius: Radius.xl,
      overflow: 'hidden',
      position: 'relative',
      backgroundColor: colors.surfaceAlt },
    image: {
      width: '100%',
      height: '100%' },
    imagePlaceholder: {
      width: '100%',
      height: '100%',
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surfaceAlt },
    pinnedBadge: {
      position: 'absolute',
      top: Space.xsSm,
      left: Space.xsSm,
      width: Space.mdLg,
      height: Space.mdLg,
      borderRadius: Radius.full,
      backgroundColor: colors.overlay,
      alignItems: 'center',
      justifyContent: 'center' },
    // Quiet lower-edge sold fade — same grammar as ProfileShopTile, so
    // sold reads as historical state, not a disabled scrim over media.
    soldFade: {
      position: 'absolute',
      bottom: 0,
      left: 0,
      right: 0,
      height: Space.xlXxl + Space.xs },
    soldLabelWrap: {
      position: 'absolute',
      bottom: Space.xsSm,
      left: Space.sm },
    soldText: {
      color: colors.scrimTextPrimary,
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      ...GlyphShadow.label,
      textShadowColor: colors.shadow },
    price: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textPrimary,
      marginTop: Space.xsSm,
      fontVariant: ['tabular-nums'] as ['tabular-nums'] },
    brand: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary,
      marginTop: Space.xxs } });
}
