import React, { useState, useCallback, useEffect, useMemo, Component, ErrorInfo, ReactNode } from 'react';
import {
  View,
  Text,
  StyleSheet,
  useWindowDimensions,
  StatusBar } from 'react-native';
import { AnimatedPressable } from '../../components/AnimatedPressable';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppIcon } from '../../components/common/AppIcon';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
  runOnJS } from 'react-native-reanimated';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { PressScale, Space, Radius, Typography, Control } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { EditorCanvas } from '../../theme/designTokens';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useCreatorSelector, type CreatorContextValue } from '../core/session/CreatorContext';
import { CreatorCanvas } from '../canvas/CreatorCanvas';
import { PreviewGhostLoading } from './PreviewGhostLoading';
import { resolveCreatorPreviewFrame } from './previewFrame';
import { ScrimChrome } from '../shared/scrimChrome';
import { useHaptic } from '../../hooks/useHaptic';
import { useMotionConfig } from '../../hooks/useMotionConfig';
import { useConnectivity } from '../../hooks/useConnectivity';
import { Motion } from '../../theme/motionTokens';


export interface CreatorPreviewOverlayProps {
  visible: boolean;
  onClose: () => void;
  onPublish: () => void;
}

/**
 * Full-screen, chrome-free preview that renders the composition exactly
 * as the viewer will see it. Uses CreatorCanvas in "view" mode — the same
 * renderer used by LookDetailScreen and PosterViewerScreen — so what the
 * user sees here is what gets published.
 *
 * For Poster (multi-page), the user can swipe horizontally to navigate
 * between pages with timing transitions. Pinch to zoom into the preview,
 * double-tap to reset zoom. Page position is communicated by a minimal
 * "1 / 3" indicator in the top bar — no dots, no chevrons; swipe is the
 * native navigation gesture, matching Instagram Stories.
 *
 * State coverage: loading (composition still initialising), error (canvas
 * render failure), offline (publish gated), empty (no layers yet), and the
 * populated happy path.
 */

// ── Local error boundary for the canvas render ──────────────────────────
// A full-screen preview is a transient surface; if the canvas throws, the
// right recovery is to return to the composer, not to retry in place. This
// boundary renders a quiet error state with a single "Go back" action that
// delegates to the overlay's onClose.

interface BoundaryProps {
  children: ReactNode;
  onClose: () => void;
  colors: ThemeColors;
  /** Pre-translated strings (class components can't call the t() hook). */
  errorTitle: string;
  goBackLabel: string;
  goBackHint: string;
}

interface BoundaryState {
  hasError: boolean;
}

class PreviewCanvasBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { hasError: false };

  static getDerivedStateFromError(): BoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // Intentionally quiet — preview is ephemeral; the composer owns the
    // document. Surfacing telemetry here would double-report against the
    // global AppErrorBoundary that already wraps the app.
    void error;
    void info;
  }

  handleGoBack = () => {
    this.setState({ hasError: false });
    this.props.onClose();
  };

  render() {
    if (this.state.hasError) {
      const { colors, errorTitle, goBackLabel, goBackHint } = this.props;
      return (
        // Always-dark stage — the preview is a dark room in both themes.
        <View style={[styles.stateWrap, { backgroundColor: EditorCanvas }]}>
          <AppIcon concept="error" size="display" color="scrimTextSecondary" decorative />
          <Text style={[styles.stateTitle, { color: colors.scrimTextPrimary }]}>
            {errorTitle}
          </Text>
          <AnimatedPressable
            onPress={this.handleGoBack}
            style={[styles.stateAction, { backgroundColor: colors.brand }]}
            accessibilityRole="button"
            accessibilityLabel={goBackLabel}
            accessibilityHint={goBackHint}
          >
            <Text style={[styles.stateActionText, { color: colors.textInverse }]}>
              {goBackLabel}
            </Text>
          </AnimatedPressable>
        </View>
      );
    }
    return this.props.children;
  }
}

// The overlay renders the document and nothing else — subscribing to the
// document slice keeps selection taps and publish/autosave churn from
// re-rendering the full-screen canvas.
const selectPreviewDocument = (v: CreatorContextValue) => v.document;

export function CreatorPreviewOverlay({ visible, onClose, onPublish }: CreatorPreviewOverlayProps) {
  const document = useCreatorSelector(selectPreviewDocument);
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const haptic = useHaptic();
  const { spring } = useMotionConfig();
  const reduceMotion = useReducedMotion();
  const { isOffline } = useConnectivity();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const [pageIndex, setPageIndex] = useState(0);

  const pageCount = document.pages.length;
  const page = document.pages[pageIndex];
  const previewFrame = useMemo(
    () => resolveCreatorPreviewFrame(document, pageIndex),
    [document, pageIndex],
  );
  // No pages yet means the composition document is still hydrating — the
  // ghost skeleton below fills the canvas region for that window.
  const isPreparing = pageCount === 0;

  // A composition is "empty" when every page has no layers — the canvas
  // would render a blank surface, so we surface a hint instead.
  const isEmptyComposition =
    pageCount > 0 && document.pages.every((p) => p.layers.length === 0);

  // ── Swipe navigation shared values ──
  const pageTranslateX = useSharedValue(0);
  const pageOpacity = useSharedValue(1);

  // ── Pinch zoom shared values ──
  const zoomScale = useSharedValue(1);
  const pinchStartScale = useSharedValue(1);

  // Reset page index when overlay becomes visible
  useEffect(() => {
    if (visible) {
      setPageIndex(0);
      zoomScale.value = 1;
      pageTranslateX.value = 0;
      pageOpacity.value = 1;
    }
  }, [visible, zoomScale, pageTranslateX, pageOpacity]);

  // Keep pageIndex in range if the document's pages change underneath us.
  useEffect(() => {
    if (pageIndex > pageCount - 1) {
      setPageIndex(Math.max(0, pageCount - 1));
    }
  }, [pageIndex, pageCount]);

  const goNextPage = useCallback(() => {
    setPageIndex((i) => {
      const next = i < pageCount - 1 ? i + 1 : 0;
      if (!reduceMotion) {
        pageOpacity.value = 0;
        // Per §5.14: viewer entrance uses timing, not spring.
        pageTranslateX.value = withTiming(0, { duration: Motion.duration.slow, easing: Motion.easing.entrance });
        pageOpacity.value = withTiming(1, { duration: Motion.duration.normal, easing: Motion.easing.entrance });
      }
      haptic.light();
      return next;
    });
  }, [pageCount, haptic, reduceMotion, pageOpacity, pageTranslateX]);

  const goPrevPage = useCallback(() => {
    setPageIndex((i) => {
      const prev = i > 0 ? i - 1 : pageCount - 1;
      if (!reduceMotion) {
        pageOpacity.value = 0;
        // Per §5.14: viewer entrance uses timing, not spring.
        pageTranslateX.value = withTiming(0, { duration: Motion.duration.slow, easing: Motion.easing.entrance });
        pageOpacity.value = withTiming(1, { duration: Motion.duration.normal, easing: Motion.easing.entrance });
      }
      haptic.light();
      return prev;
    });
  }, [pageCount, haptic, reduceMotion, pageOpacity, pageTranslateX]);

  // ── Horizontal swipe gesture for page navigation ──
  const swipeGesture = React.useRef(
    Gesture.Pan()
      .activeOffsetX([-30, 30])
      .failOffsetY([-20, 20])
      .onEnd((e) => {
        if (Math.abs(e.translationX) < 50) return;
        if (e.translationX < 0) {
          runOnJS(goNextPage)();
        } else {
          runOnJS(goPrevPage)();
        }
      })
  ).current;

  // ── Pinch gesture for zoom ──
  const pinchGesture = React.useRef(
    Gesture.Pinch()
      .onStart(() => {
        pinchStartScale.value = zoomScale.value;
      })
      .onUpdate((e) => {
        zoomScale.value = Math.max(1, Math.min(4, pinchStartScale.value * e.scale));
      })
      .onEnd(() => {
        if (zoomScale.value < 1.1) {
          zoomScale.value = withSpring(1, spring.press);
        } else {
          // Spring settle to nearest 0.25 step
          const settled = Math.round(zoomScale.value * 4) / 4;
          zoomScale.value = withSpring(Math.max(1, Math.min(4, settled)), spring.press);
        }
        runOnJS(haptic.light)();
      })
  ).current;

  // ── Double-tap to reset zoom ──
  // Per §5.14: double-tap is a tap gesture, not direct manipulation (pinch).
  // Use timing transition instead of spring.
  const doubleTapGesture = React.useRef(
    Gesture.Tap()
      .numberOfTaps(2)
      .onEnd(() => {
        if (zoomScale.value > 1.1) {
          zoomScale.value = withTiming(1, { duration: Motion.duration.slow, easing: Motion.easing.entrance });
          runOnJS(haptic.medium)();
        }
      })
  ).current;

  // Screen-reader paging: the swipe gesture is touch-only, so the page
  // indicator doubles as the accessible pager — adjustable role with
  // increment/decrement actions mirroring next/previous (same grammar as
  // CreatorSlider), a polite live region so Android announces each page
  // change, and the value text carrying the "Page X of Y" position iOS
  // speaks after an adjustment.
  const handlePageAccessibilityAction = useCallback(
    (event: { nativeEvent: { actionName: string } }) => {
      if (event.nativeEvent.actionName === 'increment') goNextPage();
      else if (event.nativeEvent.actionName === 'decrement') goPrevPage();
    },
    [goNextPage, goPrevPage],
  );

  const handlePublish = useCallback(() => {
    if (isOffline || isPreparing) return;
    haptic.medium();
    onPublish();
  }, [haptic, onPublish, isOffline, isPreparing]);

  // Animated style for page transition (slide + fade)
  const pageTransitionStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: pageTranslateX.value }],
    opacity: pageOpacity.value }));

  // Animated style for zoom
  const zoomStyle = useAnimatedStyle(() => ({
    transform: [{ scale: zoomScale.value }] }));

  if (!visible) return null;

  // Canvas fit — the same math drives the ghost skeleton and the live
  // render, so the swap when the document hydrates is a content fill
  // inside identical geometry, not a layout change.
  const ratio = document.canvas.aspectRatio;
  let canvasW = screenWidth;
  let canvasH = Math.floor(screenWidth / ratio);
  if (canvasH > screenHeight) {
    canvasH = screenHeight;
    canvasW = Math.floor(screenHeight * ratio);
  }

  // Combined gesture: pinch + double tap + swipe
  const combinedGesture = Gesture.Race(pinchGesture, doubleTapGesture, swipeGesture);

  return (
    // Always-dark stage — the preview is a dark room in both app themes
    // (EditorCanvas), so letterboxing and scrim chrome read consistently.
    // accessibilityViewIsModal is required because this preview is an in-tree
    // overlay, not a Modal: without it a screen reader walks straight out of the
    // preview and into the composer top bar, tool rail and canvas behind it.
    <View accessibilityViewIsModal style={[styles.container, { backgroundColor: EditorCanvas }]}>
      <StatusBar barStyle="light-content" />

      {isPreparing ? (
        // Ghost loading (research §A.10 preview_ghost_loading): the
        // skeleton occupies the exact canvas region — authored background
        // where it renders synchronously, muted fill otherwise — while the
        // real chrome below stays live (close works, publish is gated).
        <View style={styles.canvasWrap}>
          <PreviewGhostLoading
            document={document}
            width={canvasW}
            height={canvasH}
            label={t('composer.previewPreparing')}
          />
        </View>
      ) : (
        /* Full-screen canonical composition render with gestures.
           Wrapped in a local error boundary so a canvas render failure
           recovers to the composer instead of crashing the preview. */
        <GestureDetector gesture={combinedGesture}>
          <View style={styles.canvasWrap}>
            <Reanimated.View style={zoomStyle}>
              <Reanimated.View style={pageTransitionStyle}>
                <PreviewCanvasBoundary
                  onClose={onClose}
                  colors={colors}
                  errorTitle={t('composer.previewError')}
                  goBackLabel={t('composer.goBack')}
                  goBackHint={t('composer.goBackHint')}
                >
                  <CreatorCanvas
                    document={document}
                    page={page}
                    canvasWidth={canvasW}
                    canvasHeight={canvasH}
                    mode="view"
                    currentTimeMs={previewFrame.currentTimeMs}
                    activeClip={previewFrame.activeClip}
                  />
                </PreviewCanvasBoundary>
              </Reanimated.View>
            </Reanimated.View>
          </View>
        </GestureDetector>
      )}

      {/* Top bar — minimal, transparent floating chrome over media */}
      <SafeAreaView style={styles.topBar} edges={['top']}>
        <AnimatedPressable
          onPress={onClose}
          style={styles.topBtn}
          accessibilityLabel={t('composer.closePreview')}
          accessibilityHint={t('composer.goBackHint')}
        >
          <AppIcon concept="close" size="standard" color="scrimTextPrimary" decorative />
        </AnimatedPressable>

        <View style={styles.topCenter}>
          {!isPreparing && pageCount > 1 && (
            <Text
              style={[styles.pageIndicator, { color: colors.scrimTextSecondary }]}
              accessibilityLabel={t('publish.review.previewPage', { index: pageIndex + 1, count: pageCount })}
              accessibilityRole="adjustable"
              accessibilityValue={{
                min: 1,
                max: pageCount,
                now: pageIndex + 1,
                text: t('publish.review.previewPage', { index: pageIndex + 1, count: pageCount }),
              }}
              accessibilityActions={[
                { name: 'increment', label: t('poster:viewer.nextFrame') },
                { name: 'decrement', label: t('poster:viewer.previousFrame') },
              ]}
              onAccessibilityAction={handlePageAccessibilityAction}
              accessibilityLiveRegion="polite"
            >
              {pageIndex + 1} / {pageCount}
            </Text>
          )}
        </View>

        {/* Publish — solid brand fill, scale feedback, no gradient chrome.
            Gated while offline and while the composition is still
            hydrating; reduced opacity communicates the gated state. */}
        <AnimatedPressable
          onPress={handlePublish}
          style={[
            styles.publishBtnWrap,
            { backgroundColor: colors.brand },
            (isOffline || isPreparing) ? styles.publishBtnDisabled : {},
          ]}
          accessibilityLabel={t('composer.publish')}
          accessibilityHint={t('composer.publishHint')}
          accessibilityState={{ disabled: isOffline || isPreparing }}
          scaleValue={PressScale.tap}
          disabled={isOffline || isPreparing}
        >
          <Text style={[styles.publishBtnText, { color: colors.textInverse }]}>
            {t('composer.publish')}
          </Text>
        </AnimatedPressable>
      </SafeAreaView>

      {/* Empty composition hint — pages exist but nothing on them yet. */}
      {isEmptyComposition && (
        <View pointerEvents="none" style={styles.emptyHint}>
          <Text style={[styles.emptyHintText, { color: colors.scrimTextPrimary }]}>
            {t('composer.emptyPreview')}
          </Text>
        </View>
      )}

      {/* Offline banner — quiet, bottom-anchored. Publish is gated above. */}
      {isOffline && (
        <SafeAreaView style={styles.offlineBanner} edges={['bottom']}>
          <AppIcon concept="offline" size="xs" color={ScrimChrome.warning} decorative />
          <Text style={[styles.offlineText, { color: ScrimChrome.warning }]} numberOfLines={1}>
            {t('composer.offlinePreview')}
          </Text>
        </SafeAreaView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    zIndex: 9999 },
  canvasWrap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center' },
  // ── Floating top bar ──
  topBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs },
  topBtn: {
    width: Control.hit,
    height: Control.hit,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: Radius.full },
  topCenter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm },
  pageIndicator: {
    fontFamily: Typography.family.medium,
    fontSize: TypographyV2.meta.size },
  // ── Publish floating action button ──
  // The primary commit control of the whole creator flow at 36pt: below the floor
  // every other creator control now clears. `minHeight` rather than `height` so the
  // label can grow with dynamic type inside the pill.
  publishBtnWrap: {
    paddingHorizontal: Space.mdLg,
    minHeight: Control.hit,
    borderRadius: Radius.full,
    justifyContent: 'center',
    alignItems: 'center' },
  publishBtnDisabled: {
    opacity: 0.4 },
  publishBtnText: {
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.body.size },
  // ── State surfaces (loading / error) ──
  stateWrap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: Space.md },
  stateTitle: {
    fontFamily: Typography.family.medium,
    fontSize: TypographyV2.body.size,
    textAlign: 'center' },
  stateAction: {
    paddingHorizontal: Space.lg,
    height: Control.hit,
    borderRadius: Radius.full,
    justifyContent: 'center',
    alignItems: 'center' },
  stateActionText: {
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.body.size },
  // ── Empty composition hint ──
  emptyHint: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'center',
    alignItems: 'center' },
  emptyHintText: {
    fontFamily: Typography.family.medium,
    fontSize: TypographyV2.body.size,
    textAlign: 'center' },
  // ── Offline banner ──
  offlineBanner: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm },
  offlineText: {
    fontFamily: Typography.family.medium,
    fontSize: TypographyV2.meta.size,
    flexShrink: 1 } });
