import React from 'react';
import { Image as ExpoImage } from 'expo-image';
import type { CreatorLayer } from '../../core/projectStore/composition';
import { Motion } from '../../../theme/motionTokens';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

// ── GIF layer content ──────────────────────────────────────────────
// Renders animated GIF using expo-image (supports animated GIF playback).
export function GifLayerContent({ layer }: { layer: Extract<CreatorLayer, { type: 'gif' }> }) {
  const { payload } = layer;
  const { t } = useAppTranslation('creator');
  return (
    <ExpoImage
      source={{ uri: payload.gifUrl }}
      style={{ width: '100%', height: '100%' }}
      contentFit="contain"
      cachePolicy="memory-disk"
      recyclingKey={payload.gifUrl}
      transition={Motion.transitions.mediaLoad.duration}
      enforceEarlyResizing
      accessible
      accessibilityLabel={payload.altText || t('layers.gifFallbackA11y')}
      accessibilityHint={t('layers.gifHint')}
    />
  );
}
