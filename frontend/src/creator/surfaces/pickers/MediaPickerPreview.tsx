/**
 * MediaPickerPreview — long-press preview overlay (iOS Photos peek
 * pattern). Shows the full-resolution image while the user holds.
 * Dismisses on touch up. No chrome — the image is the preview.
 *
 * Extracted from MediaPicker.tsx (pure move — no behavior change).
 */
import React from 'react';
import { type ImageStyle } from 'react-native';
import { Image } from 'expo-image';
import { createStyles } from './pickerShared';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import type { MediaAsset } from './mediaPickerTypes';
import { AnimatedPressable } from '../../../components/AnimatedPressable';

export function MediaPickerPreview({
  asset,
  onDismiss,
  styles }: {
  asset: MediaAsset;
  onDismiss: () => void;
  styles: ReturnType<typeof createStyles>;
}) {
  const { t } = useAppTranslation('creator');
  return (
    <AnimatedPressable
      style={styles.previewOverlay}
      onPress={onDismiss}
      accessibilityLabel={t('stickers.media.previewA11y')}
      accessibilityHint={t('stickers.media.previewHint')}
      accessibilityRole="button"
    >
      <Image
        source={{ uri: asset.uri }}
        style={styles.previewImage as ImageStyle}
        contentFit="contain"
      />
    </AnimatedPressable>
  );
}
