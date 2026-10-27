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
import { StyleSheet, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Reanimated, {
  useAnimatedStyle,
  withTiming,
  useSharedValue,
  Easing,
} from 'react-native-reanimated';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { AppIcon } from '../../components/common/AppIcon';
import { Space, Radius, Elevation, Control } from '../../theme/designTokens';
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
  const styles = useMemo(() => createStyles(colors), [colors]);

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
  const availableWidth = Math.max(Control.hit + Space.xs * 2, bounds.width - Space.sm * 2);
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
        { left, top, width },
      ]}
      pointerEvents="box-none"
    >
      {actions.map((action) => (
        <Pressable
          key={action.id}
          style={({ pressed }) => [styles.actionBtn, { opacity: action.disabled ? 0.4 : pressed ? 0.65 : 1 }]}
          onPress={action.onPress}
          disabled={action.disabled}
          accessibilityState={{ disabled: !!action.disabled }}
          accessibilityRole="button"
          accessibilityLabel={action.label}
        >
          <AppIcon
            name={action.icon}
            size="standard"
            color={action.destructive ? 'dangerText' : 'textPrimary'}
            decorative
          />
        </Pressable>
      ))}
    </Reanimated.View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    container: {
      position: 'absolute',
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: Space.xs,
      paddingHorizontal: Space.xs,
      paddingVertical: Space.xs,
      backgroundColor: colors.surfaceElevated,
      borderRadius: Radius.lg,
      ...Elevation.floating,
      shadowColor: colors.shadow,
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
