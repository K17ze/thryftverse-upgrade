import React from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { BlurView } from 'expo-blur';
import {
  LiquidGlassView,
  isLiquidGlassSupported as packageSupported,
} from '@callstack/liquid-glass';
import { useAppTheme } from '../theme/ThemeContext';
import { useReducedTransparency } from '../hooks/useReducedMotion';

/**
 * LiquidGlassBackdrop
 *
 * Applies Apple's iOS 26 Liquid Glass material to floating chrome
 * (tab bars, sheets, docks) when the device supports it, and falls
 * back to BlurView on older iOS. Android uses an opaque theme surface:
 * a BlurView without an explicit Android target/method only adds a tint,
 * leaving media and text sharply visible behind navigation and actions.
 *
 * Per Apple HIG, Liquid Glass is used sparingly here — only on
 * floating chrome that seeks to bring attention to underlying
 * content. It is NOT intended for content cards, list rows, form
 * fields or static backgrounds.
 *
 * The library's iOS export reads the native capability constant. An OS
 * version alone cannot establish that the installed build supports it.
 */

export interface LiquidGlassBackdropProps {
  /** Blur intensity for the BlurView fallback (0-100). Default 60. */
  intensity?: number;
  /** BlurView tint for the fallback. Defaults to the current theme. */
  tint?: 'light' | 'dark' | 'system';
  /** Style applied to the backing glass / blur surface. */
  style?: StyleProp<ViewStyle>;
  /** Semantic fallback for overlays; chrome defaults to the theme canvas. */
  fallbackColor?: ViewStyle['backgroundColor'];
  /** Content rendered above the glass material. */
  children?: React.ReactNode;
  /**
   * When true, the Liquid Glass material responds to touch with a
   * shimmer + grow effect (Apple HIG: use only on genuinely
   * interactive chrome). Defaults to false.
   */
  interactive?: boolean;
  /**
   * Liquid Glass effect variant. 'regular' (default) is the standard
   * frosted material; 'clear' is more transparent. Ignored on the
   * BlurView fallback.
   */
  effect?: 'clear' | 'regular' | 'none';
  /**
   * When true (default), the glass surface is positioned with
   * `StyleSheet.absoluteFill` — the typical backdrop case (tab bar,
   * sheet dimming). When false, only `style` is applied, so the
   * component can act as a flex container (e.g. a floating pill dock
   * that wraps scrolling content).
   */
  absoluteFill?: boolean;
}

export function LiquidGlassBackdrop({
  intensity = 60,
  tint,
  style,
  fallbackColor,
  children,
  interactive = false,
  effect = 'regular',
  absoluteFill = true,
}: LiquidGlassBackdropProps) {
  const { colors, isDark } = useAppTheme();
  const reducedTransparency = useReducedTransparency();
  const resolvedTint: 'light' | 'dark' = tint === 'dark' || (tint !== 'light' && isDark) ? 'dark' : 'light';
  const baseStyle = absoluteFill ? StyleSheet.absoluteFill : null;

  if (Platform.OS !== 'ios' || reducedTransparency) {
    return (
      <View style={[baseStyle, style, { backgroundColor: fallbackColor ?? colors.background }]}>
        {children}
      </View>
    );
  }

  if (packageSupported) {
    return (
      <LiquidGlassView
        interactive={interactive}
        effect={effect}
        colorScheme={isDark ? 'dark' : 'light'}
        style={[baseStyle, style]}
      >
        {children}
      </LiquidGlassView>
    );
  }

  return (
    <BlurView
      intensity={intensity}
      tint={resolvedTint}
      style={[baseStyle, style]}
    >
      {children}
    </BlurView>
  );
}

export default LiquidGlassBackdrop;
