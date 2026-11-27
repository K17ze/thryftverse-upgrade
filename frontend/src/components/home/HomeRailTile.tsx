import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import { CachedImage } from '../CachedImage';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, FontFamily } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { useHaptic } from '../../hooks/useHaptic';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { openProductDetail } from '../../platform/product/openProductDetail';
import {
  TILE_PRICE_PLACEMENT,
  createOnMediaPriceStyles,
  ON_MEDIA_PRICE_SCRIM,
  type PricePlacement,
} from '../commerce/priceSlot';
import { COMMERCE_GRID_GEOMETRY } from '../commerce/tileGridGeometry';

export const RAIL_TILE_WIDTH = COMMERCE_GRID_GEOMETRY.rail.tileWidth;
const RAIL_TILE_IMAGE_HEIGHT = COMMERCE_GRID_GEOMETRY.rail.mediaHeight;

export interface HomeRailTileData {
  id: string;
  title: string;
  brand?: string | null;
  price: number;
  image: string | null;
}

interface HomeRailTileProps {
  item: HomeRailTileData;
}

/**
 * HomeRailTile — the compact product tile every home module shelf renders
 * (recently viewed, fresh drops). Media-first at rail scale: reserved 4:5
 * frame with the price riding the bottom scrim — the same money grammar
 * HomeDiscoveryCard paints — then one identity line and quiet brand context.
 * The object is the label.
 */
export function HomeRailTile({ item }: HomeRailTileProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const haptic = useHaptic();
  const { formatFromFiat } = useFormattedPrice();
  const formattedPrice = formatFromFiat(item.price, 'GBP');
  // Declared slot: the home rail places money on the media via the one
  // shared role; its fixed 148×185 geometry stays from the named contract.
  const pricePlacement: PricePlacement = TILE_PRICE_PLACEMENT.HomeRailTile;
  const priceStyles = React.useMemo(() => createOnMediaPriceStyles(colors), [colors]);

  const handlePress = React.useCallback(() => {
    haptic.light();
    openProductDetail(navigation, {
      referenceKind: 'listing',
      canonicalId: item.id,
      sourceSurface: 'HomeRail',
    });
  }, [haptic, navigation, item.id]);

  return (
    <AnimatedPressable
      style={styles.tile}
      onPress={handlePress}
      activeOpacity={0.9}
      accessibilityRole="button"
      accessibilityLabel={`View ${item.title}${item.brand ? ` by ${item.brand}` : ''}, ${formattedPrice}`}
      accessibilityHint="Opens listing details"
    >
      <View style={styles.mediaWrap}>
        {item.image ? (
          <CachedImage
            uri={item.image}
            style={styles.media}
            contentFit="cover"
            downscaleWidth={RAIL_TILE_WIDTH}
          />
        ) : (
          <View style={styles.mediaEmpty}>
            <AppIcon concept="image" size="md" color="textMuted" decorative />
          </View>
        )}
        {/* Bottom scrim + on-image price — the one declared `onMedia` slot,
            sharing the same role and gradient stops as every feed tile. */}
        {pricePlacement === 'onMedia' ? (
        <>
          <LinearGradient
            colors={ON_MEDIA_PRICE_SCRIM.colorsFrom(colors)}
            locations={ON_MEDIA_PRICE_SCRIM.locations}
            style={priceStyles.bottomScrim}
            pointerEvents="none"
          />
          <View style={priceStyles.priceOverlay} pointerEvents="none">
            <Text style={priceStyles.priceOnMedia} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>
              {formattedPrice}
            </Text>
          </View>
        </>
        ) : null}
      </View>
      <Text style={styles.title} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
        {item.title}
      </Text>
      {item.brand ? (
        <Text style={styles.brand} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
          {item.brand}
        </Text>
      ) : null}
    </AnimatedPressable>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    tile: {
      width: RAIL_TILE_WIDTH },
    mediaWrap: {
      width: RAIL_TILE_WIDTH,
      height: RAIL_TILE_IMAGE_HEIGHT,
      borderRadius: COMMERCE_GRID_GEOMETRY.rail.mediaRadius,
      overflow: 'hidden',
      backgroundColor: colors.surfaceAlt },
    media: {
      width: '100%',
      height: '100%' },
    mediaEmpty: {
      ...StyleSheet.absoluteFill,
      alignItems: 'center',
      justifyContent: 'center' },
    // Money is NOT defined here — the rail consumes the one shared on-media
    // role in `commerce/priceSlot.ts` (no local scrim/price duplicates).
    // Identity line — the card's 14sp medium identity role, clamped to one
    // line so rail tiles keep a uniform measure.
    title: {
      marginTop: Space.xsSm,
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight,
      fontFamily: FontFamily.medium,
      letterSpacing: TypographyV2.body.letterSpacing,
      color: colors.textPrimary },
    // Brand context — the card's meta context role, quieter than identity.
    brand: {
      marginTop: Space.xxs,
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.textSecondary },
  });
