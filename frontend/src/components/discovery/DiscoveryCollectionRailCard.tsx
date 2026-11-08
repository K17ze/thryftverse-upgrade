import React from 'react';
import { View, Text } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useAppTheme } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { Space, Radius, FontFamily } from '../../theme/designTokens';
import { MAX_FONT_SCALE, TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { CachedImage } from '../CachedImage';
import type { GalleriaCollection } from '../../services/galleriaApi';

// ============================================================================
// COLLECTION RAIL CARD — compact card for the in-feed horizontal rail
// ============================================================================
// Media + title + curator: two type beats over the scrim. No eyebrow — the
// theme is a duplicate of the title on most collections and a second label
// stack on media is label-everything disease (AGENTS.md §4).

export function DiscoveryCollectionRailCard({
  collection,
  onPress }: {
  collection: GalleriaCollection;
  onPress: () => void;
}) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('discovery');
  return (
    <AnimatedPressable
      style={{ width: 180, marginRight: Space.sm }}
      onPress={onPress}
      activeOpacity={0.92}
      scaleValue={0.98}
      accessibilityRole="button"
      accessibilityLabel={t('collection.a11y', { title: collection.title })}
    >
      <View style={{ width: 180, height: 240, borderRadius: Radius.lg, overflow: 'hidden', backgroundColor: colors.surfaceAlt }}>
        <CachedImage
          uri={collection.coverImage}
          style={{ width: '100%', height: '100%' }}
          contentFit="cover"
        />
        <LinearGradient
          // Semantic scrim ramp — same bottom-band grammar the listing tiles
          // paint (DEP-008); 'transparent' keyword keeps the light stop
          // theme-free while mediaOverlayScrim carries the dark end.
          colors={['transparent', colors.mediaOverlayScrim]}
          style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: '55%' }}
          pointerEvents="none"
        />
        <View style={{ position: 'absolute', left: Space.sm, right: Space.sm, bottom: Space.sm }} pointerEvents="none">
          <Text style={{ color: colors.scrimTextPrimary, fontFamily: FontFamily.bold, fontSize: TypographyV2.body.size, lineHeight: TypographyV2.body.lineHeight }} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
            {collection.title}
          </Text>
          <Text style={{ color: colors.scrimTextSecondary, fontFamily: FontFamily.regular, fontSize: TypographyV2.meta.size }} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
            {collection.curator}
          </Text>
        </View>
      </View>
    </AnimatedPressable>
  );
}
