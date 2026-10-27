import React from 'react';
import { View, Text } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { AppIcon } from '../../../components/common/AppIcon';
import { Radius, Elevation, Space } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { useAppTheme } from '../../../theme/ThemeContext';
import type { CreatorLayer } from '../../core/projectStore/composition';

// ── Music layer content ────────────────────────────────────────────
// Music sticker: album art + track name + artist.
export function MusicLayerContent({ layer }: { layer: Extract<CreatorLayer, { type: 'music' }> }) {
  const { payload } = layer;
  const { colors } = useAppTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: Space.smMd,
        paddingHorizontal: Space.smMd,
        paddingVertical: Space.smMd,
        borderRadius: Radius.lg,
        backgroundColor: colors.mediaOverlayScrim,
        minWidth: 160,
        maxWidth: '100%' }}
      accessibilityLabel={`Music, ${payload.trackName}${payload.artistName ? ` by ${payload.artistName}` : ''}`}
      accessibilityRole="button"
      accessibilityHint="Plays the attached track when published"
    >
      {payload.artworkUrl ? (
        <ExpoImage
          source={{ uri: payload.artworkUrl }}
          style={{
            width: 40,
            height: 40,
            borderRadius: Radius.sm,
            ...Elevation.modal }}
          contentFit="cover"
          cachePolicy="memory-disk"
          recyclingKey={payload.artworkUrl}
          enforceEarlyResizing
        />
      ) : (
        <View style={{
          width: 40,
          height: 40,
          borderRadius: Radius.sm,
          backgroundColor: 'rgba(201,164,106,0.2)',
          justifyContent: 'center',
          alignItems: 'center' }}>
          <AppIcon name="musical-notes" size="sm" color="rgba(201,164,106,0.8)" decorative />
        </View>
      )}
      <View style={{ flex: 1, gap: Space.xxs }}>
        <Text style={{ fontFamily: TypographyV2.meta.fontFamily, fontSize: TypographyV2.caption.size, color: colors.scrimTextPrimary }} numberOfLines={1}>
          {payload.trackName}
        </Text>
        {payload.artistName ? (
          <Text style={{ fontFamily: TypographyV2.meta.fontFamily, fontSize: TypographyV2.meta.size, color: colors.scrimTextSecondary }} numberOfLines={1}>
            {payload.artistName}
          </Text>
        ) : null}
      </View>
      <View style={{
        width: 22,
        height: 22,
        borderRadius: Radius.full,
        backgroundColor: colors.scrimTextTertiary,
        justifyContent: 'center',
        alignItems: 'center' }}>
        <AppIcon name="play" variant="filled" size="micro" color="scrimTextPrimary" decorative />
      </View>
    </View>
  );
}
