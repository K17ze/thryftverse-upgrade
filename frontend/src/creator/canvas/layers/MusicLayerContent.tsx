import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { AppIcon } from '../../../components/common/AppIcon';
import { Radius, Elevation, Space } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { useAppTheme } from '../../../theme/ThemeContext';
import type { CreatorLayer } from '../../core/projectStore/composition';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

// ── Music layer content ────────────────────────────────────────────
// Music sticker: album art + track name + artist.
export function MusicLayerContent({ layer }: { layer: Extract<CreatorLayer, { type: 'music' }> }) {
  const { payload } = layer;
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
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
      accessibilityLabel={t('layers.musicA11y', { track: payload.trackName, artist: payload.artistName ? t('layers.musicByArtist', { artist: payload.artistName }) : '' })}
      accessibilityRole="button"
      accessibilityHint={t('layers.musicHint')}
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
        // No artwork to show. The plate takes the app's scrim treatment — mediaOverlayScrim fill
        // with a hairline scrim border, the same posture pickerShared.tsx:581 and the camera
        // badges use — and the glyph uses the palette role the audio browser uses for the same
        // object (AudioBrowserSheetParts.tsx:61). The rgba gold here was the last hard-coded
        // icon colour in the app.
        <View style={{
          width: 40,
          height: 40,
          borderRadius: Radius.sm,
          backgroundColor: colors.mediaOverlayScrim,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: colors.scrimTextTertiary,
          justifyContent: 'center',
          alignItems: 'center' }}>
          <AppIcon name="musical-notes" size="sm" color="textInverse" decorative />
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
