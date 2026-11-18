/**
 * TrashZone — drag-to-delete overlay (Snapchat/Instagram pattern).
 *
 * Hidden by default. Fades in when a layer manipulation gesture is active
 * (driven by `manipulationActiveSV`), and highlights when the dragged
 * layer's center enters the zone (driven by `isInTrashZoneSV`).
 *
 * The affordance is a small bottom-centre pill, matching the hit zone in
 * useLayerGestures (TRASH_ZONE_Y_MIN / TRASH_ZONE_X_RADIUS): delete arms
 * only over the pill, not anywhere in the bottom band where captions
 * and tags normally live.
 *
 * Visual-only — `pointerEvents="none"` so it never intercepts the
 * in-progress pan gesture. The actual deletion is committed by
 * CreatorCanvas's pan gesture `.onEnd()` handler.
 */
import React from 'react';
import { StyleSheet } from 'react-native';
import Reanimated, {
  useAnimatedStyle,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { useAppTheme } from '../../theme/ThemeContext';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { Motion } from '../../theme/motionTokens';
import { Space, Radius } from '../../theme/designTokens';
import { AppIcon } from '../../components/common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export interface TrashZoneProps {
  manipulationActiveSV: SharedValue<number>;
  isInTrashZoneSV: SharedValue<number>;
}

export function TrashZone({ manipulationActiveSV, isInTrashZoneSV }: TrashZoneProps) {
  const reducedMotion = useReducedMotion();
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');

  const containerStyle = useAnimatedStyle(() => {
    const active = manipulationActiveSV.value === 1;
    return {
      opacity: withTiming(active ? 1 : 0, {
        duration: reducedMotion ? 0 : Motion.duration.fast,
        easing: Motion.easing.entrance,
      }),
      pointerEvents: 'none' as const,
    };
  });

  const bandStyle = useAnimatedStyle(() => {
    const inside = isInTrashZoneSV.value === 1;
    return {
      opacity: withTiming(inside ? 1 : 0.6, {
        duration: reducedMotion ? 0 : Motion.duration.touch,
        easing: Motion.easing.entrance,
      }),
    };
  });

  const iconWrapStyle = useAnimatedStyle(() => {
    const inside = isInTrashZoneSV.value === 1;
    return {
      transform: [
        { scale: withTiming(inside ? 1.18 : 1, {
          duration: reducedMotion ? Motion.duration.instant : Motion.duration.normal,
          easing: Motion.easing.entrance,
        }) },
      ],
    };
  });

  return (
    <Reanimated.View style={[styles.overlay, containerStyle]} pointerEvents="none">
      <Reanimated.View
        style={[styles.band, bandStyle, { backgroundColor: colors.dangerSubtle }]}
        accessibilityLabel={t('trashZone.a11y')}
        accessibilityHint={t('trashZone.hint')}
        accessibilityLiveRegion="polite"
      >
        <Reanimated.View style={iconWrapStyle}>
          <AppIcon
            name="trash"
            size={IconSize.lg}
            color="dangerText"
            opticalCenter={true}
            accessible={false}
          />
        </Reanimated.View>
      </Reanimated.View>
    </Reanimated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 46,
    alignItems: 'center',
  },
  // Small bottom-centre pill — mirrors the ~64–80pt hot-zone the gesture
  // engine arms, instead of a full-width strip that swallowed captions.
  band: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Space.xl,
    paddingVertical: Space.md,
    marginBottom: Space.lg,
    borderRadius: Radius.full,
  },
});
