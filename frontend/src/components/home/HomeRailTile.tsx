import React from 'react';
import { View, Text, StyleSheet, type TextStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import { CachedImage } from '../CachedImage';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, FontFamily } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { useHaptic } from '../../hooks/useHaptic';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { openProductDetail } from '../../platform/product/openProductDetail';

export const RAIL_TILE_WIDTH = 148;
const RAIL_TILE_IMAGE_HEIGHT = 185;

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
        {/* Bottom scrim + on-image price — DEP-008/011/014 grammar shared with
            HomeDiscoveryCard: the price never reserves text height below the
            media; it rides a bottom gradient in fixed on-scrim ink. */}
        <LinearGradient
          colors={['transparent', colors.mediaOverlayScrim]}
          locations={[0.5, 1]}
          style={styles.bottomScrim}
          pointerEvents="none"
        />
        <View style={styles.priceOverlay} pointerEvents="none">
          <Text style={styles.priceOnMedia} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>
            {formattedPrice}
          </Text>
        </View>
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
      borderRadius: Radius.xl,
      overflow: 'hidden',
      backgroundColor: colors.surfaceAlt },
    media: {
      width: '100%',
      height: '100%' },
    mediaEmpty: {
      ...StyleSheet.absoluteFill,
      alignItems: 'center',
      justifyContent: 'center' },
    bottomScrim: {
      ...StyleSheet.absoluteFill },
    // Same measured inset as the feed card: Space.sm side rails, Space.smPlus
    // off the bottom edge — both published rungs, scaled for the rail tile.
    priceOverlay: {
      position: 'absolute',
      left: Space.sm,
      right: Space.sm,
      bottom: Space.smPlus },
    // priceGrid role (15/21/600 tabular) in fixed on-scrim ink over the
    // bottom gradient — one price voice across home cards.
    priceOnMedia: {
      fontSize: TypographyV2.priceGrid.size,
      lineHeight: TypographyV2.priceGrid.lineHeight,
      fontFamily: FontFamily.semibold,
      color: colors.scrimTextPrimary,
      fontVariant: ['tabular-nums'],
      letterSpacing: TypographyV2.priceGrid.letterSpacing,
      textShadowColor: colors.overlay,
      textShadowOffset: { width: 0, height: 1 },
      textShadowRadius: 3 } as TextStyle,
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
