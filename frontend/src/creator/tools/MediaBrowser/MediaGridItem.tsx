/**
 * Grid cells for the MediaBrowser sheet: MediaGridItem (asset thumbnail
 * with spring press feedback + selection badge) and CameraTile (the
 * first-position camera shortcut).
 *
 * Extracted from MediaBrowserSheet — pure extraction, no behavior change.
 */
import React, { useEffect } from 'react';
import { View, Text } from 'react-native';
import { Image } from 'expo-image';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring } from 'react-native-reanimated';
import { Stroke, HitSlop } from '../../../theme/designTokens';
import type { ThemeColors } from '../../../theme/ThemeContext';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { useMotionConfig } from '../../../hooks/useMotionConfig';
import { useReducedMotion } from '../../../hooks/useReducedMotion';
import { AppIcon } from '../../../components/common/AppIcon';
import { IconSize } from '../../../theme/iconTokens';
import { Motion } from '../../../theme/motionTokens';
import { formatDuration, type MediaAsset } from './mediaBrowserTypes';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import type { MediaBrowserStyles } from './mediaBrowserStyles';

// ── MediaGridItem — spring press feedback + selection badge ─────────

interface MediaGridItemProps {
  asset: MediaAsset;
  isSelected: boolean;
  selectionOrder: number;
  onPress: () => void;
  onLongPress: () => void;
  colors: ThemeColors;
  styles: MediaBrowserStyles;
}

export function MediaGridItem({
  asset,
  isSelected,
  selectionOrder,
  onPress,
  onLongPress,
  colors,
  styles }: MediaGridItemProps) {
  const { t } = useAppTranslation('creator');
  const reduceMotion = useReducedMotion();
  const { spring } = useMotionConfig();
  const badgeScaleSV = useSharedValue(isSelected ? 1 : 0);

  useEffect(() => {
    if (isSelected) {
      badgeScaleSV.value = reduceMotion ? 1 : withSpring(1, spring.success);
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
      accessibilityLabel={
        isSelected
          ? t('mediaBrowser.itemA11ySelected', {
              type: t(`mediaBrowser.type.${asset.mediaType}`),
              order: selectionOrder,
            })
          : t('mediaBrowser.itemA11y', { type: t(`mediaBrowser.type.${asset.mediaType}`) })
      }
      accessibilityHint={t('mediaBrowser.itemHint')}
      accessibilityRole="button"
      accessibilityState={{ selected: isSelected }}
      hitSlop={HitSlop.around(IconSize.xs)}
    >
      <Reanimated.View
        style={[
          styles.mediaGridCell,
          isSelected && { borderColor: colors.brand, borderWidth: Stroke.emphasis },
        ]}
      >
        <Image
          source={{ uri: asset.uri }}
          style={styles.mediaGridThumb}
          contentFit="cover"
          transition={Motion.duration.fast}
          recyclingKey={asset.id}
        />
        {asset.mediaType === 'video' && (
          <View style={styles.mediaGridVideoBadge}>
            <AppIcon name="play" size={IconSize.xs} color="textInverse" opticalCenter={true} accessible={false} />
            {asset.durationMs != null && (
              <Text style={styles.mediaGridDuration}>
                {formatDuration(asset.durationMs)}
              </Text>
            )}
          </View>
        )}
        {isSelected && (
          <Reanimated.View
            style={[styles.mediaGridSelectionBadge, { backgroundColor: colors.brand }, badgeStyle]}
          >
            <Text style={[styles.mediaGridSelectionText, { color: colors.textInverse }]}>
              {selectionOrder}
            </Text>
          </Reanimated.View>
        )}
      </Reanimated.View>
    </AnimatedPressable>
  );
}

// ── CameraTile — first grid position, opens camera ──────────────────

interface CameraTileProps {
  onPress: () => void;
  colors: ThemeColors;
  styles: MediaBrowserStyles;
}

export function CameraTile({ onPress, colors, styles }: CameraTileProps) {
  const { t } = useAppTranslation('creator');
  return (
    <AnimatedPressable
      onPress={onPress}
      style={[styles.mediaGridCell, styles.cameraTile, { backgroundColor: colors.brandSubtle }]}
      accessibilityLabel={t('mediaBrowser.cameraA11y')}
      accessibilityHint={t('mediaBrowser.cameraHint')}
      hitSlop={HitSlop.around(IconSize.hero)}
    >
      <AppIcon name="camera-outline" size={IconSize.hero} color="brand" opticalCenter={true} accessible={false} />
    </AnimatedPressable>
  );
}
