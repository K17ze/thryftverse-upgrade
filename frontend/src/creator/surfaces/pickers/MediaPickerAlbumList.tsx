/**
 * MediaPickerAlbumList — album picker dropdown triggered from the
 * "Albums" tab. 48pt rows, no thumbnails. Row: album name + count +
 * chevron. Includes the "All Photos" reset row.
 *
 * Extracted from MediaPicker.tsx (pure move — no behavior change).
 */
import React from 'react';
import { Text, ScrollView } from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import * as MediaLibrary from 'expo-media-library/legacy';
import { Space } from '../../../theme/designTokens';
import { type ThemeColors } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { createStyles } from './pickerShared';
import { AnimatedPressable } from '../../../components/AnimatedPressable';

export function MediaPickerAlbumList({
  albums,
  activeAlbumId,
  onSelectAlbum,
  colors,
  styles }: {
  albums: MediaLibrary.Album[];
  activeAlbumId: string | null;
  onSelectAlbum: (albumId: string | null) => void;
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
}) {
  const { t } = useAppTranslation('creator');
  return (
    <ScrollView style={styles.albumPickerDropdown} contentContainerStyle={{ paddingBottom: Space.sm }}>
      <AnimatedPressable
        style={styles.albumPickerItem}
        onPress={() => onSelectAlbum(null)}
        accessibilityLabel={t('stickers.media.allPhotosA11y')}
        accessibilityHint={t('stickers.media.allPhotosHint')}
        accessibilityRole="button"
        accessibilityState={{ selected: activeAlbumId === null }}
      >
        <Text style={[styles.albumPickerItemText, { color: activeAlbumId === null ? colors.brand : colors.textPrimary }]} numberOfLines={1}>
          {t('stickers.media.allPhotos')}
        </Text>
        <Text style={styles.albumPickerItemCount}>{''}</Text>
        <AppIcon concept={activeAlbumId === null ? 'check' : 'chevron-right'} size="sm" color={activeAlbumId === null ? 'brand' : 'textMuted'} decorative />
      </AnimatedPressable>
      {albums.slice(0, 12).map((album) => (
        <AnimatedPressable
          key={album.id}
          style={styles.albumPickerItem}
          onPress={() => onSelectAlbum(album.id)}
          accessibilityLabel={t('stickers.media.albumA11y', { title: album.title })}
          accessibilityHint={t('stickers.media.albumHint')}
          accessibilityRole="button"
          accessibilityState={{ selected: activeAlbumId === album.id }}
        >
          <Text style={[styles.albumPickerItemText, { color: activeAlbumId === album.id ? colors.brand : colors.textPrimary }]} numberOfLines={1}>
            {album.title}
          </Text>
          <Text style={styles.albumPickerItemCount}>{album.assetCount}</Text>
          <AppIcon concept={activeAlbumId === album.id ? 'check' : 'chevron-right'} size="sm" color={activeAlbumId === album.id ? 'brand' : 'textMuted'} decorative />
        </AnimatedPressable>
      ))}
    </ScrollView>
  );
}
