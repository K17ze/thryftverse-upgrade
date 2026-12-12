/**
 * LayerFloatingMenu — a compact, floating action menu that appears near
 * the selected layer on the canvas. Provides quick access to z-order
 * (bring forward / send backward), duplicate, lock, and delete without
 * requiring the user to open the Layers sheet.
 *
 * Visual language:
 * - Compact bar centred on the selected layer and bounded by its workspace
 * - Icon-only actions with 44pt hit targets
 * - Subtle elevation, no decorative chrome
 * - Appears with a restrained fade
 * - Disappears when the layer is deselected or the canvas is tapped
 */
import React, { useMemo } from 'react';
import { StyleSheet } from 'react-native';
import { AnimatedPressable } from '../../components/AnimatedPressable';
import { Ionicons } from '@expo/vector-icons';
import Reanimated, {
  useAnimatedStyle,
  withTiming,
  useSharedValue,
  Easing,
} from 'react-native-reanimated';
import { useAppTheme } from '../../theme/ThemeContext';
import { AppIcon } from '../../components/common/AppIcon';
import { Control, HitSlop, Radius, Space } from '../../theme/designTokens';
import { ScrimChrome } from '../shared/scrimChrome';
import { Motion } from '../../theme/motionTokens';
import { useReducedMotion } from '../../hooks/useReducedMotion';

export interface LayerFloatingMenuAction {
  id: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress: () => void;
  destructive?: boolean;
  disabled?: boolean;
}

/**
 * Height of the single-row floating bar — one `Control.hit` target plus the
 * container's `Space.xs` padding on both sides (44 + 8 = 52). The anchor
 * hooks in both composers use it to place the pill flush above the selected
 * layer's top edge instead of burying the number inline.
 */
export const LAYER_MENU_BAR_HEIGHT = Control.hit + Space.sm;

interface LayerFloatingMenuProps {
  visible: boolean;
  actions: LayerFloatingMenuAction[];
  /** Position on screen (px) for the menu anchor. */
  x: number;
  y: number;
  bounds: { width: number; height: number };
}

export function LayerFloatingMenu({ visible, actions, x, y, bounds }: LayerFloatingMenuProps) {
  const { colors } = useAppTheme();
  const reducedMotion = useReducedMotion();
  const opacity = useSharedValue(0);
  const styles = useMemo(() => createStyles(), []);

  React.useEffect(() => {
    if (visible) {
      opacity.value = reducedMotion ? 1 : withTiming(1, { duration: Motion.duration.deleteDismiss, easing: Easing.out(Easing.cubic) });
    } else {
      opacity.value = reducedMotion ? 0 : withTiming(0, { duration: Motion.duration.fast });
    }
  }, [visible, reducedMotion, opacity]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
  }));

  if (!visible || actions.length === 0) return null;
  const availableWidth = Math.max(Control.hit + Space.sm, bounds.width - Space.md);
  const columns = Math.max(1, Math.floor((availableWidth - Space.xs) / (Control.hit + Space.xs)));
  const width = Math.min(actions.length, columns) * (Control.hit + Space.xs) + Space.xs;
  const height = Math.ceil(actions.length / columns) * (Control.hit + Space.xs) + Space.xs;
  const left = Math.max(Space.sm, Math.min(x - width / 2, bounds.width - width - Space.sm));
  const top = Math.max(Space.sm, Math.min(y, bounds.height - height - Space.sm));

  return (
    <Reanimated.View
      style={[
        styles.container,
        animatedStyle,
        { left, top, width, height },
      ]}
      pointerEvents="box-none"
    >
      {actions.map((action) => (
        <AnimatedPressable
          key={action.id}
          style={[styles.actionBtn, action.disabled && { opacity: 0.45 }]}
          onPress={action.onPress}
          // This menu lays its actions out on a Control.hit grid (the width/height maths
          // above is built from Control.hit + Space.xs per cell), so each button already
          // draws its own 44pt box. AnimatedPressable supplies a default slop for controls
          // that state nothing; here that default would add 12pt on every side and overlap
          // the next cell in a six-action bar (theme/designTokens.ts:649-652 — "a control
          // that declares its own target box … does not need this"). Stating 0 is the
          // opt-out the repo already uses (creator/controls/CreatorPrimaryButton.tsx:98).
          hitSlop={HitSlop.around(Control.hit, HitSlop.floor)}
          disabled={action.disabled}
          accessibilityState={{ disabled: !!action.disabled }}
          accessibilityRole="button"
          accessibilityLabel={action.label}
        >
          <AppIcon
            name={action.icon}
            size="standard"
            color={action.disabled ? colors.textMuted : action.destructive ? colors.scrimDanger : colors.scrimTextPrimary}
            decorative
          />
        </AnimatedPressable>
      ))}
    </Reanimated.View>
  );
}

function createStyles() {
  return StyleSheet.create({
    container: {
      position: 'absolute',
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: Space.xs,
      paddingHorizontal: Space.xs,
      paddingVertical: Space.xs,
      // On-media scrim grammar (creator/shared/scrimChrome): the editor is a
      // dark room in BOTH app themes, so a themed surface token (surfaceElevated,
      // pure white in light mode) painted this pill as a white blob over the
      // canvas. Scrim fill + hairline match every other floating editor chip.
      backgroundColor: ScrimChrome.chip,
      // Compact pill: the reference grammar (M3 floating toolbar, IG/Snap
      // selection menu) is a capsule of icon buttons, so the bar takes the
      // named pill shape, not the panel radius. RN clamps the corner to
      // half the shorter side, which keeps a wrapped second row rounded.
      borderRadius: Radius.full,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: ScrimChrome.hairline,
    },
    actionBtn: {
      width: Control.hit,
      height: Control.hit,
      borderRadius: Radius.full,
      alignItems: 'center',
      justifyContent: 'center',
    },
  });
}
