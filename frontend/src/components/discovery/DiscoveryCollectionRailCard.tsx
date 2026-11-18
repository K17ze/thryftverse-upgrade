import React from 'react';
import { View, Text, useWindowDimensions } from 'react-native';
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
  const { width: viewportWidth } = useWindowDimensions();
  // Keep the familiar two-up phone rhythm while letting a tablet rail use
  // its available width. The cap avoids turning editorial covers into
  // oversized billboards; the floor keeps a useful next-card peek on compact
  // phones. The same resolved width drives the requested image rendition.
  const cardWidth = Math.min(240, Math.max(156, Math.round(viewportWidth * 0.46)));
  const cardHeight = Math.round(cardWidth * 4 / 3);
  return (
    <AnimatedPressable
      style={{ width: cardWidth, marginRight: Space.sm }}
      onPress={onPress}
      activeOpacity={0.92}
      scaleValue={0.98}
      accessibilityRole="button"
      accessibilityLabel={t('collection.a11y', { title: collection.title })}
    >
      {/* Radius.xl — the same 16pt media corner every tile in the stagger
          paints, so rail cards and grid pins share one corner grammar. */}
      <View style={{ width: cardWidth, height: cardHeight, borderRadius: Radius.xl, overflow: 'hidden', backgroundColor: colors.surfaceAlt }}>
        <CachedImage
          uri={collection.coverImage}
          style={{ width: '100%', height: '100%' }}
          contentFit="cover"
          downscaleWidth={cardWidth}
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
