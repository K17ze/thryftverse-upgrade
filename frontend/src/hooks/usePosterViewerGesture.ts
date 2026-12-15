import React from 'react';
import { AccessibilityInfo, useWindowDimensions } from 'react-native';
import {
  Gesture,
  type SimultaneousGesture,
  type ExclusiveGesture,
} from 'react-native-gesture-handler';
import {
  useSharedValue,
  useAnimatedStyle,
  useAnimatedReaction,
  withSpring,
  withTiming,
  runOnJS,
  cancelAnimation,
} from 'react-native-reanimated';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { openProfile } from '../navigation/openProfile';
import { useHaptic } from './useHaptic';
import { HapticPatterns } from '../utils/hapticPatterns';
import { Motion } from '../theme/motionTokens';
import { clamp, rubberBand, isVideoUrl } from '../utils/posterPhysics';
import { MAX_STAGE_ZOOM, zoomPanBounds } from './useCommercePhotoZoom';
import type {
  PosterStory,
  PosterFrame,
  PosterReactionType,
} from '../services/postersApi';
import type { CreatorDocument } from '../creator/core/projectStore/composition';

type NavT = NativeStackNavigationProp<RootStackParamList>;

const LONG_PRESS_THRESHOLD_MS = Motion.gestures.longPressMs;
const SWIPE_THRESHOLD = 40;
const DOUBLE_TAP_DEBOUNCE_MS = 300;
/* A poster viewer is a full-bleed immersive media surface, so it shares the stage
   ceiling rather than carrying its own. It used to be capped at 4 here while the
   full-bleed `MediaStage` allowed 5 — two viewers of the same class with different
   limits and nothing in either file saying why. */
const ZOOM_MIN = 1;
const ZOOM_MAX = MAX_STAGE_ZOOM;
/** Half-way zoom for a double-tap: legible detail without reaching the ceiling. */
const ZOOM_DOUBLE_TAP = 2.5;
const SPRING_SETTLE = Motion.spring.entrance;
const DISMISS_THRESHOLD = 120; // px — 30% of typical screen height
const DISMISS_VELOCITY = 500;  // px/s — fast flick also dismisses

export interface PosterViewerGestureConfig {
  activeFrame: PosterFrame | undefined;
  activeStory: PosterStory | undefined;
  compositionDoc: CreatorDocument | null;
  reducedMotion: boolean;
  goPrevFrame: () => void;
  goNextFrame: () => void;
  goNextStory: () => void;
  goPrevStory: () => void;
  handleReaction: (reaction: PosterReactionType) => void;
  setIsPaused: React.Dispatch<React.SetStateAction<boolean>>;
  navigation: NavT;
  haptic: ReturnType<typeof useHaptic>;
  currentUserId: string | undefined;
  /** Localized strings announced on hold-pause/resume. */
  announceStrings?: { paused: string; resumed: string };
}

export interface PosterViewerGesture {
  /** Composed gesture for the viewer's root detector: container swipe +
   *  pinch-zoom + zoom-pan. Lives on the shared ancestor of the media and
   *  the tap zones because RNGH only delivers touches to hit-view
   *  ancestors — attaching pinch to the image sibling meant the
   *  ~85%-coverage tap layer swallowed every pinch. */
  rootGesture: SimultaneousGesture;
  dismissAnimatedStyle: ReturnType<typeof useAnimatedStyle>;
  zoomAnimatedStyle: ReturnType<typeof useAnimatedStyle>;
  leftZoneGesture: ExclusiveGesture;
  rightZoneGesture: ExclusiveGesture;
  heartBurst: { id: number; x: number; y: number } | null;
}

/**
 * Owns the poster viewer's gesture layer: pinch-to-zoom, zoom-pan,
 * double-tap heart / zoom-toggle, tap-zone frame navigation, long-press
 * pause, and container swipe (down=dismiss, left/right=story, up=profile).
 *
 * Mechanical extraction from PosterViewerScreen — no behaviour changes.
 */
export function usePosterViewerGesture(config: PosterViewerGestureConfig): PosterViewerGesture {
  const {
    activeFrame,
    activeStory,
    compositionDoc,
    reducedMotion,
    goPrevFrame,
    goNextFrame,
    goNextStory,
    goPrevStory,
    handleReaction,
    setIsPaused,
    navigation,
    haptic,
    currentUserId,
    announceStrings,
  } = config;

  const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = useWindowDimensions();

  const [heartBurst, setHeartBurst] = React.useState<{ id: number; x: number; y: number } | null>(null);

  // Double-tap detection: track last tap timestamp to distinguish double-tap
  // (heart reaction) from single-tap (frame navigation).
  const lastTapRef = React.useRef(0);
  const heartBurstIdRef = React.useRef(0);

  // 300ms debounce guard to prevent multiple heart bursts from rapid tapping.
  const lastHeartBurstRef = React.useRef(0);

  // Track whether a long-press fired during the current touch to avoid
  // advancing the frame when the user releases after a hold-pause.
  const didLongPressRef = React.useRef(false);

  // Single-tap timer for delayed frame navigation (double-tap detection).
  const singleTapTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  // Heart-burst cleanup timer — tracked so it can be cleared on unmount
  // (no setState-after-unmount) and on frame change (no stale burst
  // bleeding across frames).
  const heartBurstTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Pinch-to-zoom shared values (image frames only) ────────────────
  const zoomScale = useSharedValue(1);
  const zoomSavedScale = useSharedValue(1);
  const zoomTranslateX = useSharedValue(0);
  const zoomTranslateY = useSharedValue(0);
  const zoomSavedTranslateX = useSharedValue(0);
  const zoomSavedTranslateY = useSharedValue(0);
  const [isZoomed, setIsZoomed] = React.useState(false);

  // ── Swipe-down dismiss rubber-band ──────────────────────────────────
  // The content follows the finger downward with diminishing resistance
  // (rubber-band clamp), and scales down slightly. On release, if past
  // threshold it animates off-screen then dismisses; otherwise it springs
  // back to position. This matches Instagram/Snapchat's natural dismiss.
  const dismissTranslateY = useSharedValue(0);
  const dismissScale = useSharedValue(1);
  const dismissOpacity = useSharedValue(1);

  const dismissAnimatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: dismissTranslateY.value },
      { scale: dismissScale.value },
    ],
    opacity: dismissOpacity.value,
  }));

  // Reset zoom whenever the frame changes — prevents carrying zoom state
  // across frames. Respects reducedMotion (instant, no animation).
  React.useEffect(() => {
    if (reducedMotion) {
      zoomScale.value = 1;
      zoomSavedScale.value = 1;
      zoomTranslateX.value = 0;
      zoomTranslateY.value = 0;
      zoomSavedTranslateX.value = 0;
      zoomSavedTranslateY.value = 0;
    } else {
      cancelAnimation(zoomScale);
      cancelAnimation(zoomTranslateX);
      cancelAnimation(zoomTranslateY);
      zoomScale.value = 1;
      zoomSavedScale.value = 1;
      zoomTranslateX.value = 0;
      zoomTranslateY.value = 0;
      zoomSavedTranslateX.value = 0;
      zoomSavedTranslateY.value = 0;
    }
  }, [activeFrame?.id, reducedMotion, zoomScale, zoomSavedScale, zoomTranslateX, zoomTranslateY, zoomSavedTranslateX, zoomSavedTranslateY]);

  // Track zoom state in React for conditional gesture enabling.
  useAnimatedReaction(
    () => zoomScale.value > 1.01,
    (isZoomedNow, wasZoomed) => {
      if (isZoomedNow !== wasZoomed) {
        runOnJS(setIsZoomed)(isZoomedNow);
      }
    }
  );

  const zoomAnimatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: zoomTranslateX.value },
      { translateY: zoomTranslateY.value },
      { scale: zoomScale.value },
    ],
  }));

  // ── Image zoom gestures (pinch + pan + double-tap toggle) ───────────
  // Only active for image frames (not videos, not composition docs).
  const isImageFrame = !compositionDoc && !!activeFrame?.mediaUrl &&
    activeFrame.mediaType !== 'video' && !isVideoUrl(activeFrame.mediaUrl);

  const zoomPinchGesture = React.useMemo(
    () =>
      Gesture.Pinch()
        .enabled(isImageFrame)
        .onStart(() => {
          zoomSavedScale.value = zoomScale.value;
        })
        .onUpdate((e) => {
          const newScale = zoomSavedScale.value * e.scale;
          zoomScale.value = clamp(newScale, ZOOM_MIN, ZOOM_MAX);
        })
        .onEnd(() => {
          if (zoomScale.value < ZOOM_MIN) {
            zoomScale.value = reducedMotion ? ZOOM_MIN : withSpring(ZOOM_MIN, SPRING_SETTLE);
            zoomTranslateX.value = reducedMotion ? 0 : withSpring(0, SPRING_SETTLE);
            zoomTranslateY.value = reducedMotion ? 0 : withSpring(0, SPRING_SETTLE);
            zoomSavedScale.value = ZOOM_MIN;
            zoomSavedTranslateX.value = 0;
            zoomSavedTranslateY.value = 0;
          } else if (zoomScale.value > ZOOM_MAX) {
            zoomScale.value = reducedMotion ? ZOOM_MAX : withSpring(ZOOM_MAX, SPRING_SETTLE);
            zoomSavedScale.value = ZOOM_MAX;
          } else {
            zoomSavedScale.value = zoomScale.value;
          }
        }),
    [isImageFrame, reducedMotion, zoomScale, zoomSavedScale, zoomTranslateX, zoomTranslateY, zoomSavedTranslateX, zoomSavedTranslateY]
  );

  const zoomPanGesture = React.useMemo(
    () =>
      Gesture.Pan()
        .enabled(isImageFrame && isZoomed)
        .onStart(() => {
          zoomSavedTranslateX.value = zoomTranslateX.value;
          zoomSavedTranslateY.value = zoomTranslateY.value;
        })
        .onUpdate((e) => {
          const zoomLevel = Math.max(zoomScale.value, zoomSavedScale.value);
          if (zoomLevel <= 1) return;
          const { maxX: maxTransX, maxY: maxTransY } = zoomPanBounds(SCREEN_WIDTH, SCREEN_HEIGHT, zoomLevel);
          const nextX = zoomSavedTranslateX.value + e.translationX;
          const nextY = zoomSavedTranslateY.value + e.translationY;
          zoomTranslateX.value = rubberBand(nextX, -maxTransX, maxTransX);
          zoomTranslateY.value = rubberBand(nextY, -maxTransY, maxTransY);
        })
        .onEnd((e) => {
          const zoomLevel = Math.max(zoomScale.value, zoomSavedScale.value);
          if (zoomLevel <= 1) {
            zoomSavedTranslateX.value = 0;
            zoomSavedTranslateY.value = 0;
            zoomTranslateX.value = reducedMotion ? 0 : withSpring(0, SPRING_SETTLE);
            zoomTranslateY.value = reducedMotion ? 0 : withSpring(0, SPRING_SETTLE);
            return;
          }
          const { maxX: maxTransX, maxY: maxTransY } = zoomPanBounds(SCREEN_WIDTH, SCREEN_HEIGHT, zoomLevel);
          const projectedX = zoomTranslateX.value + e.velocityX * 0.08;
          const projectedY = zoomTranslateY.value + e.velocityY * 0.08;
          const targetX = clamp(projectedX, -maxTransX, maxTransX);
          const targetY = clamp(projectedY, -maxTransY, maxTransY);
          zoomSavedTranslateX.value = targetX;
          zoomSavedTranslateY.value = targetY;
          zoomTranslateX.value = reducedMotion ? targetX : withSpring(targetX, SPRING_SETTLE);
          zoomTranslateY.value = reducedMotion ? targetY : withSpring(targetY, SPRING_SETTLE);
        }),
    [isImageFrame, isZoomed, reducedMotion, zoomScale, zoomSavedScale, zoomTranslateX, zoomTranslateY, zoomSavedTranslateX, zoomSavedTranslateY]
  );

  // Double-tap zoom toggle is integrated into the tap zone double-tap logic
  // (triggerHeartBurst) to avoid gesture conflicts with the tap layer that
  // sits on top of the image. See triggerHeartBurst for the zoom-toggle logic.

  // Zoom pinch + pan are composed into `rootGesture` below (after
  // containerPanGesture is defined) so pinch is reachable across the whole
  // frame. Double-tap zoom-out is handled by the tap zone gestures via
  // triggerHeartBurst to avoid double-tap gesture conflicts.

  // ── Container swipe gesture (down=dismiss, left=next story, right=prev story, up=view profile) ──
  // Uses Gesture.Pan() with activeOffset thresholds so it only activates for
  // clear swipes, avoiding interference with tap zones and the reply input.
  const handleSwipeUpProfile = React.useCallback(() => {
    if (activeStory) {
      haptic.light();
      openProfile(navigation, activeStory.creatorId, currentUserId);
    }
  }, [activeStory, haptic, navigation, currentUserId]);

  const handleSwipeDismiss = React.useCallback(() => {
    haptic.heavy();
    navigation.goBack();
  }, [haptic, navigation]);

  const containerPanGesture = React.useMemo(
    () =>
      Gesture.Pan()
        // Disabled while zoomed: a one-finger drag should pan the zoomed
        // image (zoomPanGesture), not rubber-band the dismiss/story swipe.
        .enabled(!isZoomed)
        .activeOffsetX([-SWIPE_THRESHOLD, SWIPE_THRESHOLD])
        .activeOffsetY([-SWIPE_THRESHOLD, SWIPE_THRESHOLD])
        .onUpdate((e) => {
          'worklet';
          const { translationX: dx, translationY: dy } = e;
          // Only apply rubber-band during swipe-down (dismiss direction)
          if (dy > 0 && Math.abs(dy) > Math.abs(dx)) {
            // Rubber-band: diminishing resistance past 0
            const clamped = rubberBand(dy, 0, SCREEN_HEIGHT * 0.5, 0.35);
            dismissTranslateY.value = clamped;
            // Scale down slightly as content drags away
            dismissScale.value = 1 - (clamped / SCREEN_HEIGHT) * 0.25;
            dismissOpacity.value = 1 - (clamped / SCREEN_HEIGHT) * 0.5;
          }
        })
        .onEnd((e) => {
          'worklet';
          const { translationX: dx, translationY: dy } = e;
          // Swipe-down to dismiss (primary exit gesture per IG/Snapchat)
          if (dy > 0 && Math.abs(dy) > Math.abs(dx)) {
            if (dy > DISMISS_THRESHOLD || e.velocityY > DISMISS_VELOCITY) {
              // Animate off-screen then dismiss. Timing + token durations —
              // the same exit grammar `useItemDetailDismiss` uses, so the
              // two full-screen viewers dismiss identically. This branch
              // carried bespoke springs ({18, 200, 0.8}) and no
              // reduced-motion branch; under reduced motion the values jump
              // to their finals and the pop proceeds without travel.
              if (reducedMotion) {
                dismissTranslateY.value = SCREEN_HEIGHT;
                dismissScale.value = 0.85;
                dismissOpacity.value = 0;
              } else {
                dismissTranslateY.value = withTiming(SCREEN_HEIGHT, { duration: Motion.duration.slow });
                dismissScale.value = withTiming(0.85, { duration: Motion.duration.slow });
                dismissOpacity.value = withTiming(0, { duration: Motion.duration.normal });
              }
              runOnJS(handleSwipeDismiss)();
              return;
            }
            // Spring back — didn't drag far enough
            dismissTranslateY.value = reducedMotion ? 0 : withSpring(0, SPRING_SETTLE);
            dismissScale.value = reducedMotion ? 1 : withSpring(1, SPRING_SETTLE);
            dismissOpacity.value = reducedMotion ? 1 : withSpring(1, SPRING_SETTLE);
            return;
          }
          // Reset any partial dismiss state
          if (dismissTranslateY.value !== 0) {
            dismissTranslateY.value = reducedMotion ? 0 : withSpring(0, SPRING_SETTLE);
            dismissScale.value = reducedMotion ? 1 : withSpring(1, SPRING_SETTLE);
            dismissOpacity.value = reducedMotion ? 1 : withSpring(1, SPRING_SETTLE);
          }
          // Swipe-up to view creator profile
          if (dy < -SWIPE_THRESHOLD && Math.abs(dy) > Math.abs(dx)) {
            runOnJS(handleSwipeUpProfile)();
            return;
          }
          // Horizontal swipe between stories (accounts)
          if (Math.abs(dx) > Math.abs(dy)) {
            if (dx < -SWIPE_THRESHOLD) {
              runOnJS(goNextStory)();
            } else if (dx > SWIPE_THRESHOLD) {
              runOnJS(goPrevStory)();
            }
          }
        }),
    [isZoomed, handleSwipeDismiss, handleSwipeUpProfile, goNextStory, goPrevStory, reducedMotion, dismissTranslateY, dismissScale, dismissOpacity]
  );

  // Single detector gesture for the viewer root — container swipe,
  // pinch-zoom and zoom-pan simultaneous. Attached to the shared ancestor
  // of the media AND the tap zones so pinches land even when they start
  // on a tap-zone child (RNGH delivers touches to hit-view ancestors).
  const rootGesture = React.useMemo(
    () => Gesture.Simultaneous(containerPanGesture, zoomPanGesture, zoomPinchGesture),
    [containerPanGesture, zoomPanGesture, zoomPinchGesture]
  );

  // Cleanup single-tap and heart-burst timers on unmount to prevent
  // frame advance / setState after exit.
  React.useEffect(() => {
    return () => {
      if (singleTapTimerRef.current) {
        clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      if (heartBurstTimerRef.current) {
        clearTimeout(heartBurstTimerRef.current);
        heartBurstTimerRef.current = null;
      }
    };
  }, []);

  // Clear any in-flight heart burst when the frame changes — a burst from
  // the previous frame must not linger (or fire its cleanup) on the next.
  React.useEffect(() => {
    if (heartBurstTimerRef.current) {
      clearTimeout(heartBurstTimerRef.current);
      heartBurstTimerRef.current = null;
    }
    setHeartBurst(null);
  }, [activeFrame?.id]);

  // Double-tap to heart — Instagram core gesture. Uses a delayed single-tap
  // approach: on first tap, schedule frame advance after 280ms. If a second
  // tap arrives within that window, cancel the advance and trigger heart.
  // A 300ms debounce guard prevents multiple heart bursts from rapid tapping.

  const triggerHeartBurst = React.useCallback((x: number, y: number) => {
    // If zoomed in, double-tap zooms out instead of triggering a heart.
    if (zoomScale.value > 1) {
      zoomScale.value = reducedMotion ? 1 : withSpring(1, SPRING_SETTLE);
      zoomTranslateX.value = reducedMotion ? 0 : withSpring(0, SPRING_SETTLE);
      zoomTranslateY.value = reducedMotion ? 0 : withSpring(0, SPRING_SETTLE);
      zoomSavedScale.value = 1;
      zoomSavedTranslateX.value = 0;
      zoomSavedTranslateY.value = 0;
      return;
    }
    // Not zoomed: trigger heart reaction ONLY (Instagram pattern).
    // Pinch-to-zoom handles zoom-in; double-tap is the heart gesture.
    const now = Date.now();
    if (now - lastHeartBurstRef.current < DOUBLE_TAP_DEBOUNCE_MS) return;
    lastHeartBurstRef.current = now;
    HapticPatterns.like();
    setHeartBurst({
      id: ++heartBurstIdRef.current,
      x,
      y,
    });
    // Tracked timer — cleared on unmount and on frame change so a stale
    // burst never leaks across frames or setStates after exit.
    if (heartBurstTimerRef.current) {
      clearTimeout(heartBurstTimerRef.current);
    }
    heartBurstTimerRef.current = setTimeout(() => {
      heartBurstTimerRef.current = null;
      setHeartBurst(null);
    }, 2500);
    handleReaction('love');
  }, [haptic, handleReaction, reducedMotion, zoomScale, zoomTranslateX, zoomTranslateY, zoomSavedScale, zoomSavedTranslateX, zoomSavedTranslateY]);

  const handleTapLeft = React.useCallback((absoluteX: number, absoluteY: number) => {
    if (didLongPressRef.current) {
      didLongPressRef.current = false;
      return;
    }
    // If a pending single-tap exists, this is a double-tap → trigger heart
    if (singleTapTimerRef.current) {
      clearTimeout(singleTapTimerRef.current);
      singleTapTimerRef.current = null;
      if (activeFrame && activeStory?.allowReactions) {
        triggerHeartBurst(absoluteX, absoluteY);
      }
      return;
    }
    // Schedule single-tap (go to previous frame) after delay
    singleTapTimerRef.current = setTimeout(() => {
      singleTapTimerRef.current = null;
      goPrevFrame();
    }, Motion.gestures.doubleTapMs);
  }, [activeFrame, activeStory?.allowReactions, triggerHeartBurst, goPrevFrame]);

  const handleTapRight = React.useCallback((absoluteX: number, absoluteY: number) => {
    if (didLongPressRef.current) {
      didLongPressRef.current = false;
      return;
    }
    if (singleTapTimerRef.current) {
      clearTimeout(singleTapTimerRef.current);
      singleTapTimerRef.current = null;
      if (activeFrame && activeStory?.allowReactions) {
        triggerHeartBurst(absoluteX, absoluteY);
      }
      return;
    }
    singleTapTimerRef.current = setTimeout(() => {
      singleTapTimerRef.current = null;
      goNextFrame();
    }, Motion.gestures.doubleTapMs);
  }, [activeFrame, activeStory?.allowReactions, triggerHeartBurst, goNextFrame]);

  // ── Tap zone gestures (Gesture.Tap + Gesture.LongPress) ─────────────
  // Long-press callbacks for hold-to-pause (shared by both zones).
  const handleLongPressStart = React.useCallback(() => {
    didLongPressRef.current = true;
    setIsPaused(true);
    haptic.medium();
    AccessibilityInfo.announceForAccessibility(announceStrings?.paused ?? 'Paused');
  }, [haptic, setIsPaused, announceStrings]);

  const handleLongPressEnd = React.useCallback(() => {
    if (didLongPressRef.current) {
      // Clear the flag on release — leaving it set swallowed the NEXT
      // real tap via the didLongPressRef early-return in the tap handlers.
      didLongPressRef.current = false;
      setIsPaused(false);
      AccessibilityInfo.announceForAccessibility(announceStrings?.resumed ?? 'Resumed');
    }
  }, [setIsPaused, announceStrings]);

  // Left zone: single-tap → prev frame, double-tap → heart, long-press → pause
  const tapLeftGesture = React.useMemo(
    () =>
      Gesture.Tap().onEnd((e, success) => {
        if (success) runOnJS(handleTapLeft)(e.absoluteX, e.absoluteY);
      }),
    [handleTapLeft]
  );

  const longPressLeftGesture = React.useMemo(
    () =>
      Gesture.LongPress()
        .minDuration(LONG_PRESS_THRESHOLD_MS)
        .onStart(() => {
          runOnJS(handleLongPressStart)();
        })
        .onEnd(() => {
          runOnJS(handleLongPressEnd)();
        }),
    [handleLongPressStart, handleLongPressEnd]
  );

  // Right zone: single-tap → next frame, double-tap → heart, long-press → pause
  const tapRightGesture = React.useMemo(
    () =>
      Gesture.Tap().onEnd((e, success) => {
        if (success) runOnJS(handleTapRight)(e.absoluteX, e.absoluteY);
      }),
    [handleTapRight]
  );

  const longPressRightGesture = React.useMemo(
    () =>
      Gesture.LongPress()
        .minDuration(LONG_PRESS_THRESHOLD_MS)
        .onStart(() => {
          runOnJS(handleLongPressStart)();
        })
        .onEnd(() => {
          runOnJS(handleLongPressEnd)();
        }),
    [handleLongPressStart, handleLongPressEnd]
  );

  // Compose each zone's tap + long-press as exclusive (long-press cancels tap)
  const leftZoneGesture = React.useMemo(
    () => Gesture.Exclusive(longPressLeftGesture, tapLeftGesture),
    [longPressLeftGesture, tapLeftGesture]
  );
  const rightZoneGesture = React.useMemo(
    () => Gesture.Exclusive(longPressRightGesture, tapRightGesture),
    [longPressRightGesture, tapRightGesture]
  );

  return {
    rootGesture,
    dismissAnimatedStyle,
    zoomAnimatedStyle,
    leftZoneGesture,
    rightZoneGesture,
    heartBurst,
  };
}
