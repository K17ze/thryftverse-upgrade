/**
 * DraggableProductCard — a flat product thumbnail for LookSourceTray
 * supporting both tap (add to center) and pan (drag to canvas). Uses
 * Gesture.Race so a tap doesn't trigger the pan and vice versa.
 * Extracted verbatim from LookSourceTray.tsx.
 */
import React, { useMemo } from 'react';
import { View, Text } from 'react-native';
import { CachedImage } from '../../../components/CachedImage';
import { AppIcon } from '../../../components/common/AppIcon';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  runOnJS,
  type SharedValue } from 'react-native-reanimated';
import { Motion } from '../../../theme/motionTokens';
import type { ThemeColors } from '../../../theme/ThemeContext';
import { useFormattedPrice } from '../../../hooks/useFormattedPrice';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import type { TrayItem } from './lookSourceTrayShared';
import { styles } from './lookSourceTrayStyles';

interface DraggableProductCardProps {
  item: TrayItem;
  onPress: (item: TrayItem) => void;
  onDragStart: (item: TrayItem) => void;
  onDragEnd: (item: TrayItem, x: number, y: number, isOverCanvas: boolean) => void;
  previewX: SharedValue<number>;
  previewY: SharedValue<number>;
  previewVisible: SharedValue<number>;
  trayYSV: SharedValue<number>;
  colors: ThemeColors;
  /** Whether this item is already on the canvas (dedup indicator). */
  onCanvas: boolean;
}

export const DraggableProductCard = React.memo(function DraggableProductCard({
  item,
  onPress,
  onDragStart,
  onDragEnd,
  previewX,
  previewY,
  previewVisible,
  trayYSV,
  colors,
  onCanvas }: DraggableProductCardProps) {
  const { formatFromFiat } = useFormattedPrice();
  const { t } = useAppTranslation('creator');
  // Press feedback: the card dips while a touch is down, then releases.
  // Tap.onBegin fires on touch-down; when the pan wins the Race the tap
  // fails and onFinalize restores the scale, so the dip only reads as
  // "pressed" — never during the drag itself (the preview follows then).
  const pressScaleSV = useSharedValue(1);
  const cardAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pressScaleSV.value }] }));
  const tapGesture = useMemo(
    () =>
      Gesture.Tap()
        .onBegin(() => {
          'worklet';
          pressScaleSV.value = withTiming(0.96, { duration: Motion.duration.fast });
        })
        .onEnd(() => {
          runOnJS(onPress)(item);
        })
        .onFinalize(() => {
          'worklet';
          pressScaleSV.value = withTiming(1, { duration: Motion.duration.fast });
        }),
    [item, onPress, pressScaleSV]
  );

  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .minDistance(8)
        .onStart((e) => {
          'worklet';
          previewX.value = e.absoluteX;
          previewY.value = e.absoluteY;
          previewVisible.value = withTiming(1, { duration: Motion.duration.fast });
          runOnJS(onDragStart)(item);
        })
        .onUpdate((e) => {
          'worklet';
          previewX.value = e.absoluteX;
          previewY.value = e.absoluteY;
        })
        .onEnd((e) => {
          'worklet';
          previewVisible.value = withTiming(0, { duration: Motion.duration.fast });
          const isOverCanvas = e.absoluteY < trayYSV.value;
          runOnJS(onDragEnd)(item, e.absoluteX, e.absoluteY, isOverCanvas);
        }),
    [item, onDragStart, onDragEnd, previewX, previewY, previewVisible, trayYSV]
  );

  const composedGesture = useMemo(
    () => Gesture.Race(panGesture, tapGesture),
    [panGesture, tapGesture]
  );

  return (
    <GestureDetector gesture={composedGesture}>
      <Reanimated.View
        style={[styles.itemCard, cardAnimStyle]}
        accessibilityLabel={onCanvas
          ? t('look.sourceTray.addItemOnCanvasA11y', { title: item.title })
          : t('look.sourceTray.addItemA11y', { title: item.title })}
        accessibilityHint={t('look.sourceTray.addItemHint')}
        accessibilityRole="button"
      >
        {item.imageUrl ? (
          <CachedImage
            uri={item.imageUrl}
            style={styles.itemImage}
            contentFit="cover"
          />
        ) : (
          <View style={[styles.itemImagePlaceholder, { backgroundColor: colors.surfaceAlt }]}>
            <AppIcon concept="image" size="standard" color="textMuted" decorative />
          </View>
        )}
        {/* Dedup indicator — subtle dot on items already on canvas */}
        {onCanvas && (
          <View style={[styles.onCanvasDot, { backgroundColor: colors.brand }]} />
        )}
        <Text
          style={[styles.itemTitle, { color: onCanvas ? colors.textMuted : colors.textSecondary }]}
          numberOfLines={1}
        >
          {item.title}
        </Text>
        {item.priceGbp !== undefined && (
          <Text
            style={[styles.itemPrice, { color: onCanvas ? colors.textMuted : colors.textPrimary }]}
            numberOfLines={1}
          >
            {formatFromFiat(item.priceGbp, 'GBP')}
          </Text>
        )}
      </Reanimated.View>
    </GestureDetector>
  );
});
