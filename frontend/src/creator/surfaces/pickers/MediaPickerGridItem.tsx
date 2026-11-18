/**
 * MediaPickerGridItem — a single media cell in the picker grid.
 *
 * Spring press feedback + spring scale selection badge.
 * Extracted from MediaPicker.tsx (pure move — no behavior change).
 */
import React, { useEffect } from 'react';
import { View, Text, type ImageStyle } from 'react-native';
import { Image } from 'expo-image';
import { AppIcon } from '../../../components/common/AppIcon';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { HitSlop } from '../../../theme/designTokens';
import { type ThemeColors } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { useMotionConfig } from '../../../hooks/useMotionConfig';
import { useReducedMotion } from '../../../hooks/useReducedMotion';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring } from 'react-native-reanimated';
import { createStyles } from './pickerShared';
import type { MediaAsset } from './mediaPickerTypes';

export function MediaGridItem({
  asset,
  isSelected,
  selectionOrder,
  onPress,
  onLongPress,
  colors,
  styles }: {
  asset: MediaAsset;
  isSelected: boolean;
  selectionOrder: number;
  onPress: () => void;
  onLongPress?: () => void;
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
}) {
  const { t } = useAppTranslation('creator');
  const reduceMotion = useReducedMotion();
  const { spring } = useMotionConfig();
  const badgeScaleSV = useSharedValue(isSelected ? 1 : 0);

  useEffect(() => {
    if (isSelected) {
      if (reduceMotion) {
        badgeScaleSV.value = 1;
      } else {
        badgeScaleSV.value = withSpring(1, spring.success);
      }
    } else {
      badgeScaleSV.value = reduceMotion ? 0 : withSpring(0, spring.tap);
    }
  }, [isSelected, reduceMotion, spring, badgeScaleSV]);

  const badgeStyle = useAnimatedStyle(() => ({
    transform: [{ scale: badgeScaleSV.value }],
    opacity: badgeScaleSV.value }));

  return (
    <AnimatedPressable
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityLabel={isSelected
        ? t('stickers.media.selectSelectedA11y', { type: asset.mediaType, order: selectionOrder })
        : t('stickers.media.selectA11y', { type: asset.mediaType })}
      accessibilityHint={t('stickers.media.longPressHint')}
      accessibilityRole="button"
      accessibilityState={{ selected: isSelected }}
      hitSlop={HitSlop.around(10)}
    >
      <Reanimated.View style={styles.mediaGridCell}>
        <Image
          source={{ uri: asset.uri }}
          style={styles.mediaGridThumb as ImageStyle}
          contentFit="cover"
        />
        {asset.mediaType === 'video' && (
          <View style={styles.mediaGridVideoBadge}>
            <AppIcon concept="play" variant="filled" size="micro" color="scrimTextPrimary" decorative />
            {asset.durationMs != null && (
              <Text style={styles.mediaGridDuration}>
                {Math.floor(asset.durationMs / 1000)}s
              </Text>
            )}
          </View>
        )}
        {isSelected && (
          <View style={[styles.mediaGridSelectedOverlay, { borderColor: colors.brand }]}>
            <Reanimated.View style={[styles.mediaGridSelectionBadge, { backgroundColor: colors.brand }, badgeStyle]}>
              <AppIcon concept="check" size="micro" color="scrimTextPrimary" decorative />
            </Reanimated.View>
          </View>
        )}
      </Reanimated.View>
    </AnimatedPressable>
  );
}
