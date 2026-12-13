import React from 'react';
import { StyleSheet } from 'react-native';
import Reanimated, { useAnimatedStyle, withTiming, type SharedValue } from 'react-native-reanimated';
import { AppIcon } from '../../components/common/AppIcon';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { Radius } from '../../theme/designTokens';
import { IconSize } from '../../theme/iconTokens';
import { Motion } from '../../theme/motionTokens';
import { useAppTheme } from '../../theme/ThemeContext';
import { getLayerTrashBounds, type LayerTrashTarget } from '../canvas/layers/layerGeometry';

interface TrashZoneProps {
  canvasWidth: number;
  canvasHeight: number;
  targetSV: SharedValue<LayerTrashTarget | null>;
  zIndex: number;
}

export function TrashZone({ canvasWidth, canvasHeight, targetSV, zIndex }: TrashZoneProps) {
  const { colors } = useAppTheme();
  const reducedMotion = useReducedMotion();
  const bounds = getLayerTrashBounds(canvasWidth, canvasHeight);
  const targetStyle = useAnimatedStyle(() => {
    const target = targetSV.value;
    return {
      opacity: target ? 1 : 0,
      backgroundColor: target?.armed ? colors.danger : colors.mediaOverlayScrim,
    };
  });
  const glyphStyle = useAnimatedStyle(() => ({
    transform: [{ scale: withTiming(targetSV.value?.armed ? 1.12 : 1, {
      duration: reducedMotion ? Motion.duration.instant : Motion.duration.touch,
      easing: Motion.easing.entrance,
    }) }],
  }));

  // Layer options provide the accessible Delete action. This indicator
  // only responds to a drag and never takes touch or accessibility focus.
  return (
    <Reanimated.View
      style={[styles.target, bounds, { zIndex }, targetStyle]}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Reanimated.View style={glyphStyle}>
        <AppIcon name="trash" size={IconSize.lg} colorRole="scrim" opticalCenter accessible={false} />
      </Reanimated.View>
    </Reanimated.View>
  );
}

const styles = StyleSheet.create({
  target: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.full,
  },
});
