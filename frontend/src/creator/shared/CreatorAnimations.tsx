/**
 * CreatorAnimations — shared animated primitives for the creator studio.
 *
 * SheetContainer: animated bottom-sheet wrapper with slide-up timing entrance,
 *   velocity-aware swipe-to-dismiss, backdrop fade, 24px top corner radius,
 *   solid elevated surface + 1pt hairline, and an optional title + Done header.
 *
 * Motion specs follow AGENTS.md §17:
 *   - Motion.tier.deliberate (280ms) for entrances/exits — the same
 *     duration/easing pair BottomSurfaceTransition uses for composer
 *     bottom surfaces, so sheet↔dock swaps share one language
 *   - spring only where spatial continuity benefits
 *   - no bounce, no continuous pulsing (except empty-state icon)
 *   - reduced-motion fallback: instant
 */
import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { BackHandler, View, StyleSheet, useWindowDimensions, Text } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  Easing,
  runOnJS,
} from 'react-native-reanimated';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useModalFocusManagement } from '../../hooks/useModalFocusManagement';
import { SheetGestureContext } from './SheetScrollView';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { Motion } from '../../theme/motionTokens';
import { useAppTheme } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { SheetChrome, sheetFrameFor } from './sheetChrome';
import { AnimatedPressable } from '../../components/AnimatedPressable';

// ── SheetContainer ─────────────────────────────────────────────────
// Animated bottom sheet with:
//   - 24px top corner radius (SheetChrome.radius / named Radius.sheet role)
//   - 32x4 grabber handle inside a 48pt grab band (the band is layout and the
//     pan anchor, not a control — see the Name/Role/Value note in the render),
//     with 20pt below before content
//   - 60pt title header band (48pt Done control + 6pt inset) with a
//     64pt-wide, 48pt-tall Done control
//   - full-bleed through 640pt, then centred with equal side insets
//   - slide-up entrance (Motion.tier.deliberate + Motion.easing.entrance,
//     no spring bounce — shared with BottomSurfaceTransition)
//   - velocity-aware swipe-to-dismiss (off-screen target = window height)
//   - backdrop fade (180ms)
//   - solid surfaceElevated background + 1pt top hairline (no glass/blur)
//   - optional title + Done header
//   - reduced-motion: instant

interface SheetContainerProps {
  visible: boolean;
  onClose: () => void;
  children: React.ReactNode;
  maxHeight?: number; // fraction of screen, default 0.85
  /**
   * Compact mode (Snapchat/Instagram-style sticker tray):
   *   - shorter sheet (42% of screen height)
   *   - no dimming backdrop (canvas stays visible while browsing)
   *   - swipe-to-dismiss preserved
   * Default false keeps the existing full-sheet + backdrop behaviour.
   */
  compact?: boolean;
  /** Optional title shown in a header row with a Done button. When omitted,
   *  no header is rendered (the caller provides its own header/content). */
  title?: string;
  /** Accessibility hint for the Done button. Defaults to a translated "Closes this panel". */
  doneHint?: string;
  /** A native dialog above this sheet owns both focus and dismissal. */
  childModalVisible?: boolean;
  /**
   * The control that opened this sheet. Supplying it restores screen-reader
   * focus to that control when the sheet closes (WCAG 2.2 §2.4.3); without it,
   * focus returns nowhere and the user is dropped back at the top of the screen.
   */
  triggerRef?: React.RefObject<View>;
}

export function SheetContainer({
  visible,
  onClose,
  children,
  maxHeight,
  compact = false,
  title,
  doneHint,
  childModalVisible = false,
  triggerRef,
}: SheetContainerProps) {
  const { t } = useAppTranslation('creator');
  const resolvedDoneHint = doneHint ?? t('shared.sheetDoneHint');
  const effectiveMaxHeight = maxHeight ?? (compact ? 0.42 : 0.85);
  // Focus management used to live only in components/BottomSheet.tsx; the Creator's
  // ~28 sheets had none, so VoiceOver stayed on the control behind the sheet and
  // never came back to it. Same hook, same contract, now in the engine they use.
  const contentRef = useRef<View>(null);
  useModalFocusManagement({ visible, contentRef, triggerRef });
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const sheetFrame = sheetFrameFor(windowWidth);
  // The off-screen target is the live window height — never a hardcoded
  // constant — so entrance/exit fully clear the viewport on any device
  // (a hardcoded 1000 leaves a >1000px sheet peeking, and overruns on
  // short windows).
  const translateY = useSharedValue(windowHeight);
  const backdropOpacity = useSharedValue(0);
  const mountedRef = useRef(false);
  // Shared values (not JS refs) — these are read/mutated inside UI
  // worklets, where plain useRef access is not thread-safe.
  const sheetHeightSV = useSharedValue(windowHeight * effectiveMaxHeight);
  const isDismissingSV = useSharedValue(false);

  // Keep the initial estimate in sync with window changes until onLayout
  // provides the measured sheet height.
  useEffect(() => {
    sheetHeightSV.value = windowHeight * effectiveMaxHeight;
  }, [windowHeight, effectiveMaxHeight, sheetHeightSV]);

  useEffect(() => {
    if (visible) {
      mountedRef.current = true;
      isDismissingSV.value = false;
      if (reduceMotion) {
        translateY.value = 0;
        backdropOpacity.value = 1;
      } else {
        // Sheet entrance — Motion.tier.deliberate on Motion.easing.entrance,
        // no spring bounce. The same pair BottomSurfaceTransition uses, so a
        // bottom surface swapping into this sheet (and back) shares one spec.
        translateY.value = withTiming(0, { duration: Motion.duration.slow, easing: Motion.easing.entrance });
        backdropOpacity.value = withTiming(1, { duration: Motion.duration.normal, easing: Motion.easing.entrance });
      }
    } else if (mountedRef.current) {
      if (reduceMotion) {
        translateY.value = windowHeight;
        backdropOpacity.value = 0;
      } else {
        // Exit: the departure token (ease-in cubic), not a hand-written curve.
        // This engine drives ~28 sheets; two sibling sheets that hand-rolled the
        // same geometry already used `Motion.easing.exit`, so the engine and its
        // copies closed on different curves. The backdrop had the same split in
        // one file: it opened on `entrance` and closed with no easing at all.
        translateY.value = withTiming(windowHeight, { duration: Motion.duration.slow, easing: Motion.easing.exit });
        backdropOpacity.value = withTiming(0, { duration: Motion.duration.normal, easing: Motion.easing.exit });
      }
    }
  }, [visible, reduceMotion, translateY, backdropOpacity, windowHeight, isDismissingSV]);

  // ── Swipe-down-to-dismiss ──────────────────────────────────────────
  // The sheet follows the finger (translateY) during the pan. On release,
  // the decision to dismiss vs snap back is velocity-aware: a fast downward
  // flick dismisses even below the distance threshold, and a slow drag must
  // cross the threshold. The off-screen target is the full window height so
  // the sheet fully exits regardless of its own height. Reduced motion:
  // instant dismiss on any downward swipe.
  const DISMISS_VELOCITY = 500;

  // One owner for "this sheet is closing", reached from three places: a
  // downward swipe past the threshold, a tap on the backdrop, and the Android
  // back button. The completion is carried by the animation callback rather
  // than a hard-coded timer, so onClose can never fire before the sheet has
  // actually left the viewport (this used to be a 280ms setTimeout beside a
  // Motion.duration.slow animation — two numbers that could drift apart).
  const dismissSheet = useCallback(() => {
    if (isDismissingSV.value) return;
    isDismissingSV.value = true;
    if (reduceMotion) {
      translateY.value = windowHeight;
      backdropOpacity.value = 0;
      onClose();
      return;
    }
    translateY.value = withTiming(
      windowHeight,
      { duration: Motion.duration.slow, easing: Easing.in(Easing.ease) },
      // runOnJS, not a direct call: this completion runs on Reanimated's UI
      // runtime, and `onClose` is a React callback that sets state on the JS
      // thread. Calling it from here leaves the sheet visually gone but still
      // logically open.
      (finished) => { if (finished) runOnJS(onClose)(); },
    );
    backdropOpacity.value = withTiming(0, { duration: Motion.duration.normal });
  }, [isDismissingSV, onClose, reduceMotion, translateY, windowHeight, backdropOpacity]);

  // Android back must dismiss the sheet the way a swipe does. Without this the
  // press falls through to the navigator, which has nothing to pop while a
  // sheet is open — the exact shape of "The action 'GO_BACK' was not handled
  // by any navigator" in the runtime log. BackHandler runs handlers in reverse
  // registration order, so a sheet mounted after its screen owns the back
  // press for as long as it is open, and releases it when it closes.
  useEffect(() => {
    if (!visible || typeof BackHandler?.addEventListener !== 'function') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      dismissSheet();
      return true;
    });
    return () => { subscription.remove(); };
  }, [visible, dismissSheet]);

  // Nested-scroll arbitration. The content's scrollable (SheetScrollView) composes
  // this native gesture and the dismiss pan must fail against it, so a downward
  // drag at rest scrolls the content and only a drag past the top edge dismisses.
  // Same shape as components/BottomSheet.tsx:212-225, which is the only sheet
  // engine in this app that already had it.
  const nativeScrollGesture = useMemo(() => Gesture.Native(), []);

  const panGesture = Gesture.Pan()
    .requireExternalGestureToFail(nativeScrollGesture)
    // Vertical dismissal only. Without the offset bounds, a horizontal drag
    // inside the content — a colour-spectrum slider, a trim handle, a keyframe
    // scrubber — can be swallowed by the sheet and read as a dismiss gesture.
    .activeOffsetY([-10, 10])
    .failOffsetX([-15, 15])
    .onUpdate((e) => {
      // Only follow downward drags; clamp at 0 so the sheet can't be
      // dragged up beyond its resting position.
      translateY.value = Math.max(0, e.translationY);
    })
    .onEnd((e) => {
      if (isDismissingSV.value) return;
      // The threshold reads the measured sheet height live on the UI
      // thread — a render-time capture could be stale by a frame.
      const dismissThreshold = Math.max(100, sheetHeightSV.value * 0.25);
      if (e.translationY > dismissThreshold || e.velocityY > DISMISS_VELOCITY) {
        runOnJS(dismissSheet)();
        return;
      }
      // Settle back to rest — 200ms ease-out, no spring overshoot.
      translateY.value = reduceMotion
        ? withTiming(0, { duration: Motion.duration.instant })
        : withTiming(0, { duration: Motion.duration.normal, easing: Motion.easing.entrance });
    });

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
  }));

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: backdropOpacity.value,
  }));
  const backdropInteractive = visible && !childModalVisible;

  if (!visible && !mountedRef.current) return null;

  return (
    <View
      // Modal isolation belongs on the layer, not on the sheet surface: the flag
      // tells VoiceOver to ignore the *siblings of the receiving view*, and the
      // sheet surface's only sibling is the backdrop — so putting it there hid
      // nothing but left the canvas, top bar and tool rail traversable behind an
      // open sheet. The layer's siblings are exactly that screen content.
      // A compact sheet (sticker tray) deliberately coexists with the canvas, so
      // it must not claim modal isolation at all.
      accessibilityViewIsModal={visible && !compact}
      style={[StyleSheet.absoluteFill, sheetStyles.layer]}
      pointerEvents={compact ? 'box-none' : (visible ? 'auto' : 'none')}
    >
      {/* Backdrop — dimming scrim (skipped in compact mode so the canvas
          stays visible and interactive while browsing). */}
      {!compact && (
        <Reanimated.View
          accessibilityElementsHidden={!backdropInteractive}
          pointerEvents={backdropInteractive ? 'auto' : 'none'}
          style={[StyleSheet.absoluteFill, backdropStyle, { backgroundColor: colors.overlay }]}
        >
          {backdropInteractive && (
            <AnimatedPressable style={StyleSheet.absoluteFill} onPress={dismissSheet} accessibilityLabel={t('shared.closeSheet')} accessibilityHint={t('shared.dismissSheetHint')} accessibilityRole="button" />
          )}
        </Reanimated.View>
      )}

      {/* Sheet — swipe-down-to-dismiss via GestureDetector.
          Solid elevated surface with a 1pt top hairline. No glass/blur —
          per AGENTS.md §4, glass effects are an AI tell on content chrome. */}
      <GestureDetector gesture={panGesture}>
        <Reanimated.View
          ref={contentRef}
          // A closed sheet is still mounted so its exit animation can play, but
          // it must not be live in the accessibility tree or in the touch order:
          // without this, TalkBack/VoiceOver kept walking the off-screen controls
          // of every sheet that had ever been opened.
          accessibilityElementsHidden={!visible}
          importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}
          style={[
            sheetStyles.sheet,
            {
              width: sheetFrame.width,
              left: sheetFrame.left,
              right: sheetFrame.right,
              borderTopLeftRadius: SheetChrome.radius,
              borderTopRightRadius: SheetChrome.radius,
              maxHeight: `${effectiveMaxHeight * 100}%`,
              paddingBottom: Math.max(insets.bottom, Space.lg),
              overflow: 'hidden',
              backgroundColor: colors.surfaceElevated,
            },
            sheetStyle,
          ]}
          onLayout={(e) => {
            sheetHeightSV.value = e.nativeEvent.layout.height;
          }}
        >
          {/* 1pt top hairline — gives the solid sheet edge definition */}
          <View style={[sheetStyles.hairlineTop, { backgroundColor: colors.border }]} />
          {/* Grabber handle — primary gesture anchor (whole sheet is pannable).
              Wrapped in the 48pt touch band owned by SheetChrome. */}
          {/* The grab band is a drawing and a gesture anchor, not a control.
              It carries no role: an `adjustable` element with no value, no
              action and no onAccessibilityAction advertises a function that
              does not exist (WCAG 4.1.2 Name, Role, Value). Dismissal is
              already named three ways — the labelled backdrop button, the
              Done control when the sheet has a title, and the Android back
              button — plus the pan gesture itself. */}
          <View
            style={sheetStyles.handleContainer}
            accessible={false}
            importantForAccessibility="no-hide-descendants"
          >
            <View style={[sheetStyles.handle, { backgroundColor: colors.textMuted }]} />
          </View>
          {/* Optional title + Done header (used by GlassSheet and any
              caller that passes the `title` prop). */}
          {title && (
            <View style={[sheetStyles.header, { borderBottomColor: colors.border }]}>
              {/* A header role is how Android/iOS announce the panel's name when
                  focus enters the sheet — with accessibilityViewIsModal above,
                  that becomes the first thing a screen reader says. */}
              <Text accessibilityRole="header" style={[sheetStyles.title, { color: colors.textPrimary }]}>{title}</Text>
              <AnimatedPressable
                onPress={dismissSheet}
                style={sheetStyles.doneBtn}
                accessibilityLabel={t('shared.done')}
                accessibilityHint={resolvedDoneHint}
              >
                <Text style={[sheetStyles.doneText, { color: colors.brand }]}>{t('shared.done')}</Text>
              </AnimatedPressable>
            </View>
          )}
          <SheetGestureContext.Provider value={nativeScrollGesture}>
            {children}
          </SheetGestureContext.Provider>
        </Reanimated.View>
      </GestureDetector>
    </View>
  );
}

const sheetStyles = StyleSheet.create({
  layer: {
    zIndex: 300,
    elevation: 24,
  },
  sheet: {
    position: 'absolute',
    bottom: 0,
    paddingTop: Space.xs,
  },
  hairlineTop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: StyleSheet.hairlineWidth,
  },
  handleContainer: {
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
    opacity: 0.3,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.md,
    // 6, not 8: the band's own minimum is 60 (the height the references name),
    // and its tallest child is the 48pt Done control. 48 + 6 + 6 = 60 draws
    // the named band; with 8 the same sheet drew 64 while claiming 60.
    paddingVertical: Space.xsSm,
    minHeight: SheetChrome.header.minHeight,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  title: {
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    fontSize: TypographyV2.bodyStrong.size,
  },
  doneBtn: {
    minWidth: SheetChrome.done.minWidth,
    minHeight: SheetChrome.done.minHeight,
    justifyContent: 'center',
    alignItems: 'flex-end',
  },
  doneText: {
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    fontSize: TypographyV2.body.size,
  },
});
