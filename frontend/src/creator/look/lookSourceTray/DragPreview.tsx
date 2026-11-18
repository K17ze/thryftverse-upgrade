/**
 * DragPreview — the floating drag preview of LookSourceTray that
 * follows the finger during a product-card pan. Extracted verbatim
 * from LookSourceTray.tsx.
 */
import React from 'react';
import { View, Text, type StyleProp, type ViewStyle } from 'react-native';
import { CachedImage } from '../../../components/CachedImage';
import { AppIcon } from '../../../components/common/AppIcon';
import Reanimated, { type AnimatedStyle } from 'react-native-reanimated';
import type { ThemeColors } from '../../../theme/ThemeContext';
import { useFormattedPrice } from '../../../hooks/useFormattedPrice';
import type { TrayItem } from './lookSourceTrayShared';
import { styles } from './lookSourceTrayStyles';

interface DragPreviewProps {
  draggingItem: TrayItem | null;
  previewAnimStyle: StyleProp<AnimatedStyle<ViewStyle>>;
  colors: ThemeColors;
}

export function DragPreview({
  draggingItem,
  previewAnimStyle,
  colors }: DragPreviewProps) {
  const { formatFromFiat } = useFormattedPrice();
  return (
    /* ── Floating drag preview — follows the finger during pan ── */
    <Reanimated.View
      style={[styles.dragPreview, previewAnimStyle]}
      pointerEvents="none"
    >
      {draggingItem?.imageUrl ? (
        <CachedImage
          uri={draggingItem.imageUrl}
          style={styles.previewImage}
          contentFit="cover"
        />
      ) : (
        <View style={[styles.previewImage, { backgroundColor: colors.surfaceAlt }]}>
          <AppIcon concept="image" size="xl" color="textMuted" decorative />
        </View>
      )}
      <Text style={[styles.previewTitle, { color: colors.textPrimary }]} numberOfLines={1}>
        {draggingItem?.title ?? ''}
      </Text>
      {draggingItem?.priceGbp !== undefined && (
        <Text style={[styles.previewPrice, { color: colors.brand }]} numberOfLines={1}>
          {formatFromFiat(draggingItem.priceGbp, 'GBP')}
        </Text>
      )}
    </Reanimated.View>
  );
}
