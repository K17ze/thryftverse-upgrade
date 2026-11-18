/**
 * LayoutPreviewRenderer — thumbnail rendering a layout with actual asset thumbnails.
 */
import React from 'react';
import { View, Text, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { Radius, Stroke } from '../../../theme/designTokens';
import { Motion } from '../../../theme/motionTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { useAppTheme } from '../../../theme/ThemeContext';
import type { LayoutPreview } from './layoutTypes';

export interface LayoutPreviewRendererProps {
  assetUris: string[];
  assetFocalPoints?: ({ x: number; y: number } | undefined)[];
  layout: LayoutPreview;
  /** Thumbnail width in pt. Default 80. */
  width?: number;
  /** Thumbnail height in pt. Default 100. */
  height?: number;
  /** Whether this preview is the currently-selected layout. */
  selected?: boolean;
}

/**
 * Render a mini canvas with the layout applied to the actual asset thumbnails.
 *
 * Overflow transforms (assets beyond the layout's capacity) render as a
 * "+N" badge over the final cell — the same grammar Pinterest/Instagram
 * collages use — instead of painting the overflow asset on top of the last
 * real cell, which previously hid that cell's image entirely.
 */
export function LayoutPreviewRenderer({
  assetUris,
  assetFocalPoints,
  layout,
  width = 48,
  height = 60,
  selected = false,
}: LayoutPreviewRendererProps) {
  const { colors } = useAppTheme();

  return (
    <View
      style={[
        styles.container,
        {
          width,
          height,
          backgroundColor: colors.surfaceAlt,
          borderColor: selected ? colors.brand : 'transparent',
          borderWidth: selected ? Stroke.emphasis : 0,
        },
      ]}
    >
      {layout.transforms.map((transform, index) => {
        const left = transform.x * width;
        const top = transform.y * height;
        const w = transform.width * width;
        const h = transform.height * height;
        const slotStyle: StyleProp<ViewStyle> = [
          styles.assetSlot,
          {
            left,
            top,
            width: w,
            height: h,
            zIndex: transform.zIndex,
            transform: [{ rotate: `${transform.rotation}deg` }],
          },
        ];

        // Overflow sentinel — badge, not an image. It shares the last
        // cell's rect, so it lands exactly on top of it.
        if (transform.overflowCount !== undefined) {
          return (
            <View key={`${layout.id}-${index}`} style={slotStyle}>
              <View style={styles.overflowScrim} />
              <Text style={styles.overflowCount} numberOfLines={1}>
                +{transform.overflowCount}
              </Text>
            </View>
          );
        }

        const uri = assetUris[index];
        if (!uri) return null;
        const focalPoint = assetFocalPoints?.[index];
        const contentPosition = focalPoint
          ? { top: `${Math.round(focalPoint.y * 100)}%`, left: `${Math.round(focalPoint.x * 100)}%` }
          : undefined;
        return (
          <View key={`${layout.id}-${index}`} style={slotStyle}>
            <ExpoImage
              source={{ uri }}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              contentPosition={contentPosition}
              recyclingKey={uri}
              transition={Motion.duration.instant}
            />
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: Radius.md,
    overflow: 'hidden',
  },
  assetSlot: {
    position: 'absolute',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  overflowScrim: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  overflowCount: {
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    fontSize: TypographyV2.bodyStrong.size,
    fontWeight: TypographyV2.bodyStrong.weight,
    color: '#FFFFFF',
  },
});
