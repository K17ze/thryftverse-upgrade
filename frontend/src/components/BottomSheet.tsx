import React, { useCallback, useEffect } from 'react';
import {
  View,
  StyleSheet,
  useWindowDimensions,
  Pressable,
  BackHandler,
} from 'react-native';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  runOnJS,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useHaptic } from '../hooks/useHaptic';
import { useMotionConfig } from '../hooks/useMotionConfig';
import { useModalFocusManagement } from '../hooks/useModalFocusManagement';
import { Motion } from '../theme/motionTokens';
import { SheetChrome, sheetContentWidthFor, sheetFrameFor } from '../theme/sheetChrome';
import { useAppTheme } from '../theme/ThemeContext';
import { KeyboardAwareScrollView } from '../platform/keyboard/KeyboardProvider';
import { LiquidGlassBackdrop } from './LiquidGlassBackdrop';
import { Elevation, ShadowConfig, Space } from '../theme/designTokens';

/**
 * BottomSheet variants — semantic material grammar.
 *
 * The low-level engine does not impose a "premium AI app" material on every
 * sheet. Each variant selects an appropriate radius, shadow weight, and
 * backdrop treatment so the sheet's material matches its task. All variants
 * share the canonical sheet radius and chrome:
 *
 *   system       — default utility sheet (menus, pickers, generic overlays)
 *   form         — keyboard-aware editors, settings panels
 *   inspector    — object/detail inspectors; lighter backdrop preserves media
 *   transaction  — payment/confirmations; restrained, no decorative blur
 *   immersive    — full-bleed media experiences; may use the glass material
 */
export type BottomSheetVariant =
  | 'system'
  | 'form'
  | 'inspector'
  | 'transaction'
  | 'immersive';

interface SheetVariantConfig {
  /** Shadow config (height is negated so the shadow casts upward). */
  shadow: ShadowConfig;
  /** Max backdrop opacity (0-1). Lower keeps underlying content visible. */
  backdropMaxOpacity: number;
  /** When true, uses LiquidGlassBackdrop instead of a plain overlay. */
  useGlassBackdrop: boolean;
}

const VARIANT_CONFIGS: Record<BottomSheetVariant, SheetVariantConfig> = {
  // System-like utility sheet — restrained material.
  system: {
    shadow: Elevation.floating,
    backdropMaxOpacity: 1,
    useGlassBackdrop: false,
  },
  // Keyboard-aware form/editor — same restrained material as system.
  form: {
    shadow: Elevation.floating,
    backdropMaxOpacity: 1,
    useGlassBackdrop: false,
  },
  // Object/detail inspector — lighter backdrop so media behind stays visible.
  inspector: {
    shadow: Elevation.floating,
    backdropMaxOpacity: 0.72,
    useGlassBackdrop: false,
  },
  // Payment/confirmation — clear consequence, no decorative blur.
  transaction: {
    shadow: Elevation.floating,
    backdropMaxOpacity: 1,
    useGlassBackdrop: false,
  },
  // Full-bleed media experience — glass material is appropriate here.
  immersive: {
    shadow: Elevation.modal,
    backdropMaxOpacity: 1,
    useGlassBackdrop: true,
  },
};

interface BottomSheetProps {
  visible: boolean;
  onDismiss: () => void;
  children: React.ReactNode;
  /** Fixed regions outside the scrolling options, inside the safe-area sheet. */
  header?: React.ReactNode;
  footer?: React.ReactNode;
  snapPoint?: number; // percentage of screen height (default 0.55)
  /** Semantic material variant. Default 'system'. */
  variant?: BottomSheetVariant;
  /**
   * Blur intensity passed to LiquidGlassBackdrop when the active variant uses
   * the glass material (immersive). Kept for backward compatibility — no
   * longer triggers blur on non-glass variants.
   */
  blurIntensity?: number;
  /**
   * Spring damping for open/close. Kept for backward compatibility; the
   * engine sources its spring physics from useMotionConfig.
   */
  springDamping?: number;
  /**
   * Optional ref to the element that triggered the sheet.  When the
   * sheet closes, screen reader focus is restored to this element
   * (WCAG 2.2 §2.4.3).  Callers should pass the ref of the button or
   * row that opened the sheet so the user returns to their place in
   * the document, not to an arbitrary element (U63).
   */
  triggerRef?: React.RefObject<View | null>;
  /**
   * When false, children render directly in the sheet body without the
   * internal KeyboardAwareScrollView. Required when the content owns its
   * own scroll surface (e.g. a FlatList/FlashList) — a vertical list nested
   * inside the sheet's ScrollView breaks windowing and the nested-scroll
   * arbitration. Default true.
   */
  scrollable?: boolean;
}

export function BottomSheet({
  visible,
  onDismiss,
  children,
  header,
  footer,
  snapPoint = 0.55,
  variant = 'system',
  blurIntensity = 25,
  springDamping = 18,
  triggerRef,
  scrollable = true,
}: BottomSheetProps) {
  void springDamping; // physics sourced from useMotionConfig (reduced-motion aware)

  const insets = useSafeAreaInsets();
  const haptic = useHaptic();
  const { spring, isEnabled } = useMotionConfig();
  const { colors, isDark } = useAppTheme();
  const { height: screenHeight, width: windowWidth } = useWindowDimensions();
  const baseConfig = VARIANT_CONFIGS[variant];
  const variantConfig = baseConfig;
  const sheetFrame = sheetFrameFor(windowWidth);
  // The sheet IS its content container: the width goes through the named
  // content-width authority (same value as sheetFrame.width at the default
  // cap), so the host cannot drift back to a literal width (sheetChromeHosts).
  const sheetContentWidth = sheetContentWidthFor(windowWidth);
  const styles = React.useMemo(
    () => createStyles(colors, variantConfig),
    [colors, variantConfig],
  );
  const sheetHeight = screenHeight * snapPoint;
  const translateY = useSharedValue(sheetHeight);
  const backdropOpacity = useSharedValue(0);
  const contextY = useSharedValue(0);

  // Focus management — moves screen reader focus to the sheet on open and
  // restores it when the sheet closes. Complements `accessibilityViewIsModal`
  // which traps VoiceOver focus on iOS.
  const contentRef = React.useRef<View>(null);
  useModalFocusManagement({ visible, contentRef, triggerRef });

  const open = useCallback(() => {
    // Subtle spring entrance — smooth, confident settle.
    // When reduced motion is on the spring is critically damped so the sheet
    // appears instantly without visible travel.
    translateY.value = withSpring(0, spring.entrance);
    backdropOpacity.value = withTiming(variantConfig.backdropMaxOpacity, {
      duration: isEnabled ? Motion.duration.normal : 0,
    });
  }, [translateY, backdropOpacity, spring, isEnabled, variantConfig.backdropMaxOpacity]);

  const close = useCallback(() => {
    // Spring-based dismiss — the sheet settles down with the same entrance
    // physics. onDismiss fires when the spring completes so the caller can
    // unmount cleanly.
    translateY.value = withSpring(sheetHeight, spring.entrance, (finished) => {
      if (finished) {
        runOnJS(onDismiss)();
      }
    });
    backdropOpacity.value = withTiming(0, {
      duration: isEnabled ? Motion.duration.normal : 0,
    });
  }, [translateY, backdropOpacity, sheetHeight, onDismiss, spring, isEnabled]);

  useEffect(() => {
    if (visible) {
      open();
    } else {
      translateY.value = sheetHeight;
      backdropOpacity.value = 0;
    }
  }, [visible, open, translateY, backdropOpacity, sheetHeight]);

  useEffect(() => {
    if (!visible) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      close();
      return true;
    });
    return () => sub.remove();
  }, [visible, close]);

  // Nested-scroll arbitration (sheet-over-scroll grammar): the content's
  // ScrollView owns vertical drags while it can still scroll; only when
  // it fails — at the top edge pulling down — does the dismiss pan take
  // over. Without this the sheet pan steals every downward drag inside
  // the content and the sheet dismisses instead of scrolling.
  const nativeScrollGesture = React.useMemo(() => Gesture.Native(), []);
  const panGesture = Gesture.Pan()
    .requireExternalGestureToFail(nativeScrollGesture)
    // The sheet dismisses on vertical drags only. Without the offset
    // constraints the pan activates on horizontal drags too — once the
    // native scroll fails — and pre-empts horizontal responders inside
    // the content (e.g. the offer sheet's price slider).
    .activeOffsetY([-10, 10])
    .failOffsetX([-15, 15])
    .onStart(() => {
      'worklet';
      contextY.value = translateY.value;
    })
    .onUpdate((e) => {
      'worklet';
      translateY.value = Math.max(0, contextY.value + e.translationY);
    })
    .onEnd((e) => {
      'worklet';
      const threshold = sheetHeight * 0.35;
      const shouldClose = translateY.value > threshold || e.velocityY > 600;

      if (shouldClose) {
        runOnJS(haptic.medium)();
        runOnJS(close)();
      } else {
        // Snap back to open with the entrance spring
        translateY.value = withSpring(0, spring.entrance);
      }
    });

  const sheetStyle = useAnimatedStyle(() => {
    'worklet';
    return {
      transform: [{ translateY: translateY.value }],
    };
  });

  const backdropStyle = useAnimatedStyle(() => {
    'worklet';
    return {
      opacity: backdropOpacity.value,
      pointerEvents: backdropOpacity.value > 0.01 ? 'auto' : 'none',
    };
  });

  // A zero-width frame means window dimensions have not synced yet; skipping the
  // frame is invisible to the user, a collapsed sliver sheet is not.
  if (!visible || sheetFrame.width <= 0) return null;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none" accessibilityViewIsModal={true}>
      {/* Backdrop — plain semantic overlay (no decorative blur by default) */}
      <Reanimated.View style={[styles.backdrop, backdropStyle]}>
        {variantConfig.useGlassBackdrop ? (
          <LiquidGlassBackdrop
            intensity={blurIntensity}
            tint={isDark ? 'dark' : 'light'}
            // The parent already owns semantic dimming; do not stack it.
            fallbackColor="transparent"
            style={StyleSheet.absoluteFill}
          />
        ) : null}
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={close}
          accessibilityRole="button"
          accessibilityLabel="Close sheet"
          accessibilityHint="Dismisses this overlay"
        />
      </Reanimated.View>

      {/* Sheet */}
      <GestureDetector gesture={panGesture}>
        <Reanimated.View
          ref={contentRef}
          accessibilityRole="none"
          style={[
            styles.sheet,
            {
              width: sheetContentWidth,
              left: sheetFrame.left,
              right: sheetFrame.right,
              height: sheetHeight + insets.bottom,
              paddingBottom: insets.bottom,
            },
            sheetStyle,
          ]}
        >
          {/* Drag handle — visual only, hidden from screen readers */}
          <View style={styles.handleWrap} accessible={false} importantForAccessibility="no-hide-descendants">
            <View style={styles.handle} />
          </View>

          {header}
          <GestureDetector gesture={nativeScrollGesture}>
            {scrollable ? (
              <KeyboardAwareScrollView
                style={styles.contentWrap}
                contentContainerStyle={{ flexGrow: 1 }}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
              >
                {children}
              </KeyboardAwareScrollView>
            ) : (
              <View style={styles.contentWrap}>{children}</View>
            )}
          </GestureDetector>
          {footer}
        </Reanimated.View>
      </GestureDetector>
    </View>
  );
}

const createStyles = (
  colors: ReturnType<typeof useAppTheme>['colors'],
  config: SheetVariantConfig,
) =>
  StyleSheet.create({
    backdrop: {
      ...StyleSheet.absoluteFill,
      // Semantic overlay token — standard dimming, not decoration.
      backgroundColor: colors.overlay,
    },
    sheet: {
      position: 'absolute',
      bottom: 0,
      left: 0,
      right: 0,
      backgroundColor: colors.surfaceElevated,
      borderTopLeftRadius: SheetChrome.radius,
      borderTopRightRadius: SheetChrome.radius,
      // Subtle upward-cast shadow for modal separation. The Elevation token
      // height is negated so the shadow casts above the sheet's top edge.
      shadowColor: config.shadow.shadowColor,
      shadowOffset: {
        width: config.shadow.shadowOffset.width,
        height: -config.shadow.shadowOffset.height,
      },
      shadowOpacity: config.shadow.shadowOpacity,
      shadowRadius: config.shadow.shadowRadius,
      elevation: config.shadow.elevation,
      // Hairline top border for clean edge separation against the backdrop.
      borderTopWidth: StyleSheet.hairlineWidth,
      borderColor: colors.borderSubtle,
    },
    handleWrap: {
      alignItems: 'center',
      justifyContent: 'center',
      minWidth: SheetChrome.touchTarget.row,
      height: SheetChrome.handle.touchHeight,
      marginBottom: SheetChrome.handle.bottomPadding,
    },
    handle: {
      width: SheetChrome.grabber.width,
      height: SheetChrome.grabber.height,
      borderRadius: SheetChrome.grabber.borderRadius,
      // Hairline chrome on an opaque sheet: in light mode 0.2 black over the
      // sheet composites to the palette border value, so one token covers
      // both themes instead of a per-theme blend.
      backgroundColor: colors.border,
    },
    contentWrap: {
      flex: 1,
      // Stretch to the sheet frame instead of a captured width number: the
      // frame is the single source of truth for the body width.
      alignSelf: 'stretch',
      paddingHorizontal: Space.md,
    },
  });
