import React from 'react';
import { View } from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import { Radius, Elevation } from '../../../theme/designTokens';
import { useAppTheme } from '../../../theme/ThemeContext';
import type { CreatorLayer } from '../../core/projectStore/composition';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

export function DecorativeLayerContent({ layer, width, height }: { layer: Extract<CreatorLayer, { type: 'decorative' }>; width: number; height: number }) {
  const { colors } = useAppTheme();
  const { payload } = layer;
  const { t } = useAppTranslation('creator');
  const fillColor = payload.fillColor ?? colors.brand;
  const subtleShadow = {
    ...Elevation.floating };
  const iconSize = Math.min(width, height);

  // Icon stickers (arrows, symbols, decorative icons) persist their picked
  // Ionicons glyph in `icon` — render it directly so an "arrow-down"
  // sticker shows a down arrow, not a generic shape or a fixed arrow-up.
  if (payload.icon) {
    return (
      <View
        style={{ width: '100%', height: '100%', justifyContent: 'center', alignItems: 'center', opacity: payload.opacity, ...subtleShadow }}
        accessibilityLabel={t('layers.decorativeIconA11y', { icon: payload.icon })}
        accessibilityRole="image"
        accessibilityHint={t('layers.decorativeAccentHint')}
      >
        <AppIcon name={payload.icon} variant="filled" size={iconSize} color={fillColor} decorative />
      </View>
    );
  }

  switch (payload.shape) {
    case 'circle':
      return (
        <View
          style={{
            width: '100%',
            height: '100%',
            borderRadius: width / 2,
            backgroundColor: fillColor,
            opacity: payload.opacity,
            ...subtleShadow }}
          accessibilityLabel={t('layers.decorativeCircle')}
          accessibilityRole="image"
          accessibilityHint={t('layers.decorativeAccentHint')}
        />
      );
    case 'square':
      return (
        <View
          style={{
            width: '100%',
            height: '100%',
            borderRadius: Radius.md,
            backgroundColor: fillColor,
            opacity: payload.opacity,
            ...subtleShadow }}
          accessibilityLabel={t('layers.decorativeSquare')}
          accessibilityRole="image"
          accessibilityHint={t('layers.decorativeAccentHint')}
        />
      );
    case 'line':
      return (
        <View
          style={{
            width: '100%',
            height: 4,
            borderRadius: Radius.sm,
            backgroundColor: fillColor,
            opacity: payload.opacity,
            marginTop: height / 2 - 2 }}
        />
      );
    case 'arrow':
      // The layer container already applies layer.rotation — rotating the
      // glyph again here would double the angle.
      return (
        <View style={{ width: '100%', height: '100%', justifyContent: 'center', alignItems: 'center', opacity: payload.opacity }}>
          <AppIcon
            name="arrow-up"
            size={iconSize}
            color={fillColor}
            decorative
          />
        </View>
      );
    case 'star':
      return (
        <View style={{ width: '100%', height: '100%', justifyContent: 'center', alignItems: 'center', opacity: payload.opacity, ...subtleShadow }} accessibilityLabel={t('layers.decorativeStar')} accessibilityRole="image" accessibilityHint={t('layers.decorativeAccentHint')}>
          <AppIcon name="star" variant="filled" size={iconSize} color={fillColor} decorative />
        </View>
      );
    case 'heart':
      return (
        <View style={{ width: '100%', height: '100%', justifyContent: 'center', alignItems: 'center', opacity: payload.opacity, ...subtleShadow }} accessibilityLabel={t('layers.decorativeHeart')} accessibilityRole="image" accessibilityHint={t('layers.decorativeAccentHint')}>
          <AppIcon name="heart" variant="filled" size={iconSize} color={fillColor} decorative />
        </View>
      );
    case 'triangle':
      return (
        <View
          style={{
            width: 0,
            height: 0,
            borderLeftWidth: width / 2,
            borderRightWidth: width / 2,
            borderBottomWidth: height,
            borderLeftColor: 'transparent',
            borderRightColor: 'transparent',
            borderBottomColor: fillColor,
            opacity: payload.opacity,
            alignSelf: 'center' }}
        />
      );
    case 'hexagon':
      return (
        <View style={{ width: '100%', height: '100%', justifyContent: 'center', alignItems: 'center', opacity: payload.opacity, ...subtleShadow }}>
          <AppIcon name="stop" variant="filled" size={iconSize} color={fillColor} glyphStyle={{ transform: [{ rotate: '45deg' }] }} decorative />
        </View>
      );
    default:
      return null;
  }
}
