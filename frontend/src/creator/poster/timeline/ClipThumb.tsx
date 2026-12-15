import React, { useCallback } from 'react';
import { View, Text, StyleSheet, LayoutChangeEvent, TextInput, type TextInputProps } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { AppIcon } from '../../../components/common/AppIcon';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  useAnimatedProps,
  runOnJS,
  withSpring,
  withTiming,
  scrollTo,
  type SharedValue,
} from 'react-native-reanimated';
import { Space, FontFamily, Radius, Typography } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { Motion } from '../../../theme/motionTokens';
import { RadiusRoleValue } from '../../../theme/surfaceRadiusRules';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useHaptic } from '../../../hooks/useHaptic';
import { useReducedMotion } from '../../../hooks/useReducedMotion';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { ScrimChrome } from '../../shared/scrimChrome';
import { formatTimecode } from '../../core/playback/timecode';
import { type PosterClip } from './TimelineTypes';
import {
  nearestTrimSnapIndex,
  TRIM_SNAP_PX,
  type TrimSnapTargets,
} from './trimSnap';
import { beginTimelineGesture, endTimelineGesture } from './TimelineGestureRegistry';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import {
  CLIP_EDIT_IDLE,
  CLIP_EDIT_SLIP,
  CLIP_EDIT_TRIM_END,
  CLIP_EDIT_TRIM_START,
  clipGesturePxToWallMs,
  clipLiveBoundaryMs,
  clipTrimPreviewBounds,
  formatClipLiveTimecode,
} from './clipGestureValue';

// Animated TextInput — the live trim/slip readout renders on the UI thread
// via animated props, so no runOnJS/setState per frame while dragging.
// Same pattern as Playhead's scrub timecode.
const AnimatedClipTimecode = Reanimated.createAnimatedComponent(TextInput);

// ───────────────────────────────────────────────────────────────────────────
// ClipThumb — a single clip thumbnail on the timeline track.
//
// Width is proportional to the clip's (speed-adjusted) duration. The
// thumbnail fills the 64pt track height. When selected, a 2pt brand border
// (selection stroke grammar) wraps the clip and trim handles appear on the
// left/right edges. A duration label overlays the bottom edge.
//
// Trim gestures are 1:1 and UI-thread driven: a SharedValue accumulates the
// pixel delta and an animated style resizes the clip visually in the
// worklet. The parent mutation (onTrimCommit) fires once on gesture end —
// never per frame.
// ───────────────────────────────────────────────────────────────────────────

const CLIP_HEIGHT = 64;
const TRIM_HANDLE_WIDTH = 14;
const TRIM_HIT_WIDTH = 44;
/**
 * One notch of a screen-reader trim/slip adjustment. Trim deltas are
 * timeline ms (handleTrim converts ×speed and frame-quantizes, exactly
 * like a drag commit); slip deltas are source ms (handleSlip consumes
 * them directly). 500ms is a visible nudge that still allows precise
 * placement over a typical clip without dozens of rotor swipes.
 */
const A11Y_ADJUST_STEP_MS = 500;

/** Map an adjustable accessibility action to a direction (+1/-1/0). */
function a11yDirection(event: { nativeEvent: { actionName: string } }): number {
  return event.nativeEvent.actionName === 'increment' ? 1
    : event.nativeEvent.actionName === 'decrement' ? -1
      : 0;
}

export interface ClipThumbProps {
  clip: PosterClip;
  width: number;
  /**
   * Track's pixel-per-ms scale. When provided, gesture px↔ms calibration
   * uses it directly — required when the drawn width no longer equals
   * `durationMs * pxPerMs` (transition windows fold the strip, so a
   * clip's drawn segment is its solo runway, shorter than its duration).
   * Absent = legacy calibration from `width`/`durationMs` (identical
   * math when the segment is the clip's full span).
   */
  pxPerMs?: number;
  isSelected: boolean;
  onPress: () => void;
  /** Fired once when a trim gesture ends, with the total delta in ms. */
  onTrimCommit?: (edge: 'start' | 'end', deltaMs: number, snapped?: boolean) => void;
  /**
   * Fired once when a slip drag ends, with the source-window shift in
   * source ms. Slip moves trimStart/trimEnd together — the clip's
   * wall-clock duration is unchanged while a different section of the
   * source plays. Only offered on selected video clips with headroom.
   */
  onSlipCommit?: (deltaMs: number) => void;
  /**
   * Index of this clip in the timeline. Used for drag-to-reorder.
   * When provided, a long-press + horizontal pan initiates a reorder drag.
   */
  clipIndex?: number;
  /**
   * Fired when a reorder drag ends. `translationX` is the total horizontal
   * drag delta in pixels (relative to the clip's original position).
   * The parent computes the target index from this delta.
   */
  onDragReorder?: (clipId: string, translationX: number) => void;
  /**
   * Edge auto-scroll plumbing (flagship editor behavior — CapCut/Edits/
   * Snap all scroll the track when a trim handle or reorder drag reaches
   * the viewport edge). `scrollRef` must be a Reanimated `useAnimatedRef`
   * on the timeline ScrollView; `scrollXSV` tracks its content offset via
   * `useAnimatedScrollHandler`; `viewportWidth` is the visible track width.
   * Consumed entirely on the UI thread inside the pan worklets — no JS hop.
   */
  edgeScroll?: {
    /** `useAnimatedRef` result — typed loosely here; cast at the scrollTo call. */
    scrollRef: unknown;
    scrollXSV: SharedValue<number>;
    viewportWidth: number;
  };
  /**
   * Live snap targets for the trim handles, in `trimDeltaSV` pixel space —
   * computed by TimelineTrack via `computeTrimSnapTargetsPx` from the
   * playhead position, same-source neighbour boundaries and source edges.
   * While a trim drag sits within TRIM_SNAP_PX of a target the edge pulls
   * magnetically and a selection haptic marks the catch; the commit path
   * (handleTrim) remains the snapping authority, so a snapped release is
   * idempotent. Targets ride shared values so a moving playhead never
   * rebuilds the gesture mid-drag.
   */
  trimSnapTargets?: TrimSnapTargets;
}

const DRAG_LIFT_SCALE = 1.06;
const DRAG_LONG_PRESS_MS = 300;
/** Distance from the viewport edge (px) where auto-scroll engages. */
const EDGE_SCROLL_ZONE = 44;
/** Scroll step per gesture frame while in the edge zone (px). */
const EDGE_SCROLL_STEP = 16;

export const ClipThumb = React.memo(function ClipThumb({
  clip,
  width,
  pxPerMs,
  isSelected,
  onPress,
  onTrimCommit,
  onSlipCommit,
  clipIndex,
  onDragReorder,
  edgeScroll,
  trimSnapTargets,
}: ClipThumbProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const haptic = useHaptic();
  const reducedMotion = useReducedMotion();
  const trackWidthSV = useSharedValue(width);
  // ── Trim visual feedback (UI thread) ────────────────────────────────
  // Accumulates the pixel delta during a trim drag. The animated style
  // reads this on the UI thread to resize the clip 1:1 with the finger.
  // Reset to 0 on gesture end after committing the delta to the parent.
  const trimDeltaSV = useSharedValue(0);

  // ── Reorder drag state (UI thread) ──────────────────────────────────
  // dragXSV accumulates the horizontal translation during a reorder drag.
  // isDraggingSV drives the lift animation (scale + elevation). Both are
  // UI-thread only; the parent is notified once on gesture end.
  const dragXSV = useSharedValue(0);
  const isDraggingSV = useSharedValue(0);
  const dragStartX = useSharedValue(0);
  const canDrag = onDragReorder != null && clipIndex != null && !clip.locked;

  // ── Trim snap state (UI thread) ────────────────────────────────────
  // Snap targets arrive as a prop (recomputed when the playhead or clips
  // change) but must be readable inside the pan worklets without
  // rebuilding the gesture — they live in shared values synced by effect.
  // `activeSnapIdxSV` tracks which target the drag is currently caught on
  // so the detent haptic fires once per catch, not per frame.
  const trimSnapStartSV = useSharedValue<number[]>([]);
  const trimSnapEndSV = useSharedValue<number[]>([]);
  const activeSnapIdxSV = useSharedValue(-1);
  React.useEffect(() => {
    trimSnapStartSV.value = trimSnapTargets?.start ?? [];
    trimSnapEndSV.value = trimSnapTargets?.end ?? [];
  }, [trimSnapTargets, trimSnapStartSV, trimSnapEndSV]);
  // Slip detent bookkeeping — one tick per 100ms of source-window travel,
  // the same cadence the ruler scrub uses for timeline ms.
  const lastSlipTickSV = useSharedValue(0);

  const handleLayout = useCallback((e: LayoutChangeEvent) => {
    trackWidthSV.value = e.nativeEvent.layout.width;
  }, [trackWidthSV]);

  // Convert a pixel delta to a millisecond delta using the clip's own
  // pixel-per-ms ratio. Used only on gesture end (in the worklet) to
  // compute the final committed delta.
  const pxToMs = useCallback((px: number) => {
    'worklet';
    return clipGesturePxToWallMs(px, width, clip.durationMs, pxPerMs);
  }, [width, clip.durationMs, pxPerMs]);

  // ── Slip gesture state ──────────────────────────────────────────────
  // Slip shifts the source window [trimStart, trimEnd] without changing
  // wall-clock duration — a different section of media plays in the same
  // slot. The window is bounded by the source duration, so we convert
  // pixels to SOURCE ms (the window span), not speed-adjusted ms.
  const sourceWindowMs = clip.trimEndMs - clip.trimStartMs;
  const sourceDurationMs = clip.sourceDurationMs ?? 0;
  // Trim worklet bounds in px: source-time headroom converted through the
  // wall-clock px→ms factor (source is consumed `speed`× faster than the
  // wall clock for a constant-speed clip).
  const trimWallMsPerPx = pxPerMs !== undefined
    ? (pxPerMs > 0 ? 1 / pxPerMs : 0)
    : width > 0 ? clip.durationMs / width : 0;
  const trimSpeed = clip.speed > 0 ? clip.speed : 1;
  // Start handle: leftward extension limited by trimStartMs headroom;
  // rightward shrink limited by the minimum window.
  const startTrimMinPx = trimWallMsPerPx > 0
    ? -(clip.trimStartMs / trimSpeed) / trimWallMsPerPx
    : 0;
  const startTrimMaxPx = trimWallMsPerPx > 0
    ? ((sourceWindowMs - 1) / trimSpeed) / trimWallMsPerPx
    : 0;
  // End handle: rightward extension limited by media past trimEndMs
  // (unbounded when the source duration is unknown).
  const endTrimMaxPx = trimWallMsPerPx > 0
    ? (sourceDurationMs > 0
        ? Math.max(0, (sourceDurationMs - clip.trimEndMs) / trimSpeed) / trimWallMsPerPx
        : Number.MAX_SAFE_INTEGER)
    : 0;
  const endTrimMinPx = trimWallMsPerPx > 0
    ? -((sourceWindowMs - 1) / trimSpeed) / trimWallMsPerPx
    : 0;
  // Headroom on each side in source ms — used to clamp the worklet drag
  // so the visual preview can never imply media that doesn't exist.
  const slipHeadStartMs = clip.trimStartMs;
  const slipHeadEndMs = Math.max(0, sourceDurationMs - clip.trimEndMs);
  const canSlip =
    onSlipCommit != null
    && clip.mediaType === 'video'
    && !clip.locked
    && sourceDurationMs > sourceWindowMs + 1;

  const slipDeltaSV = useSharedValue(0); // px, clamped to available headroom

  // ── Live edit readout (UI thread) ─────────────────────────────────
  // Which gesture is currently driving this clip — CLIP_EDIT_* from
  // clipGestureValue. Each gesture sets it onStart and clears it in
  // onFinalize; the floating badge's opacity + text read it directly, so
  // the readout appears/disappears with the gesture and tracks the finger
  // with no JS hop.
  const liveEditKindSV = useSharedValue(CLIP_EDIT_IDLE);

  // ── Trim gestures ───────────────────────────────────────────────────
  // Each gesture accumulates the pixel delta in trimDeltaSV on the UI
  // thread. The animated style resizes the clip visually. On end, the
  // accumulated delta is converted to ms and committed once.
  const startTrimGesture = React.useMemo(() =>
    Gesture.Pan()
      .minDistance(3)
      .onBegin(() => {
        'worklet';
        trimDeltaSV.value = 0;
        activeSnapIdxSV.value = -1;
      })
      .onChange((e) => {
        'worklet';
        // Dragging the start handle left = wider clip (earlier trim start).
        // Bound the preview delta to real headroom: earlier than source 0
        // or past the minimum window would imply media that doesn't exist
        // (the strip would grow, then snap back on commit).
        const raw = Math.min(startTrimMaxPx, Math.max(startTrimMinPx, e.translationX));
        // Magnetic snap: within TRIM_SNAP_PX of a live target (playhead,
        // same-source neighbour edge, source bounds) the edge pulls to it
        // and a detent haptic marks the catch — once per target.
        const targets = trimSnapStartSV.value;
        const snapIdx = nearestTrimSnapIndex(targets, raw, TRIM_SNAP_PX, startTrimMinPx, startTrimMaxPx);
        if (snapIdx !== activeSnapIdxSV.value) {
          activeSnapIdxSV.value = snapIdx;
          if (snapIdx >= 0) runOnJS(haptic.selection)();
        }
        trimDeltaSV.value = snapIdx >= 0 ? targets[snapIdx] : raw;
        if (edgeScroll) {
          if (e.absoluteX < EDGE_SCROLL_ZONE) {
            scrollTo(edgeScroll.scrollRef as Parameters<typeof scrollTo>[0], Math.max(0, edgeScroll.scrollXSV.value - EDGE_SCROLL_STEP), 0, false);
          } else if (e.absoluteX > edgeScroll.viewportWidth - EDGE_SCROLL_ZONE) {
            scrollTo(edgeScroll.scrollRef as Parameters<typeof scrollTo>[0], edgeScroll.scrollXSV.value + EDGE_SCROLL_STEP, 0, false);
          }
        }
      })
      .onStart(() => {
        'worklet';
        liveEditKindSV.value = CLIP_EDIT_TRIM_START;
        runOnJS(beginTimelineGesture)(`trim-start:${clip.id}`);
      })
      .onEnd((_event, success) => {
        'worklet';
        if (!success) return;
        const deltaMs = pxToMs(trimDeltaSV.value);
        if (!onTrimCommit || deltaMs === 0) return;
        runOnJS(onTrimCommit)('start', deltaMs, activeSnapIdxSV.value >= 0);
        runOnJS(haptic.light)();
      })
      .onFinalize(() => {
        'worklet';
        trimDeltaSV.value = 0;
        liveEditKindSV.value = CLIP_EDIT_IDLE;
        runOnJS(endTimelineGesture)(`trim-start:${clip.id}`);
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pxToMs, onTrimCommit, haptic, trimDeltaSV, liveEditKindSV, edgeScroll, clip.id, trimSnapStartSV, activeSnapIdxSV]
  );

  const endTrimGesture = React.useMemo(() =>
    Gesture.Pan()
      .minDistance(3)
      .onBegin(() => {
        'worklet';
        trimDeltaSV.value = 0;
        activeSnapIdxSV.value = -1;
      })
      .onChange((e) => {
        'worklet';
        // Dragging the end handle right = wider clip (later trim end).
        // Same headroom bound — never preview media beyond the source.
        const raw = Math.min(endTrimMaxPx, Math.max(endTrimMinPx, e.translationX));
        // Same magnetic snap + detent grammar as the start handle.
        const targets = trimSnapEndSV.value;
        const snapIdx = nearestTrimSnapIndex(targets, raw, TRIM_SNAP_PX, endTrimMinPx, endTrimMaxPx);
        if (snapIdx !== activeSnapIdxSV.value) {
          activeSnapIdxSV.value = snapIdx;
          if (snapIdx >= 0) runOnJS(haptic.selection)();
        }
        trimDeltaSV.value = snapIdx >= 0 ? targets[snapIdx] : raw;
        if (edgeScroll) {
          if (e.absoluteX > edgeScroll.viewportWidth - EDGE_SCROLL_ZONE) {
            scrollTo(edgeScroll.scrollRef as Parameters<typeof scrollTo>[0], edgeScroll.scrollXSV.value + EDGE_SCROLL_STEP, 0, false);
          } else if (e.absoluteX < EDGE_SCROLL_ZONE) {
            scrollTo(edgeScroll.scrollRef as Parameters<typeof scrollTo>[0], Math.max(0, edgeScroll.scrollXSV.value - EDGE_SCROLL_STEP), 0, false);
          }
        }
      })
      .onStart(() => {
        'worklet';
        liveEditKindSV.value = CLIP_EDIT_TRIM_END;
        runOnJS(beginTimelineGesture)(`trim-end:${clip.id}`);
      })
      .onEnd((_event, success) => {
        'worklet';
        if (!success) return;
        const deltaMs = pxToMs(trimDeltaSV.value);
        if (!onTrimCommit || deltaMs === 0) return;
        runOnJS(onTrimCommit)('end', deltaMs, activeSnapIdxSV.value >= 0);
        runOnJS(haptic.light)();
      })
      .onFinalize(() => {
        'worklet';
        // Same cancel-restore as the start handle — a cancelled trim
        // restores committed bounds and clears the mid-gesture flag.
        trimDeltaSV.value = 0;
        liveEditKindSV.value = CLIP_EDIT_IDLE;
        runOnJS(endTimelineGesture)(`trim-end:${clip.id}`);
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pxToMs, onTrimCommit, haptic, trimDeltaSV, liveEditKindSV, edgeScroll, clip.id, trimSnapEndSV, activeSnapIdxSV]
  );

  // ── Slip gesture (dedicated chip, selected video clips only) ────────
  // A small centered ⇔ affordance on the selected clip — an unambiguous
  // slip target that can't be confused with tap-to-select, trim handles,
  // or long-press reorder. The drag shifts the source window: thumbnail
  // translates opposite the finger (content slides under a fixed window),
  // clamped to real headroom so the preview never implies phantom media.
  const slipGesture = React.useMemo(() => {
    if (!canSlip || width <= 0 || sourceWindowMs <= 0 || clip.durationMs <= 0) return null;
    // Headroom in px: source-ms headroom mapped through the clip's
    // source-window scale. Under a folded strip the drawn segment is the
    // solo runway, so calibrate on pxPerMs directly — the source window
    // still slides 1:1 with the finger in output time.
    const msPerPx = pxPerMs !== undefined
      ? (pxPerMs > 0 ? sourceWindowMs / clip.durationMs / pxPerMs : 0)
      : sourceWindowMs / width;
    if (msPerPx <= 0) return null;
    const minPx = -slipHeadStartMs / msPerPx;
    const maxPx = slipHeadEndMs / msPerPx;
    return Gesture.Pan()
      .activeOffsetX([-6, 6])
      .failOffsetY([-14, 14])
      // Visible chip is 40x22; extend the touch target to ~46pt vertical
      // so the control meets the 44pt minimum without growing the chrome.
      .hitSlop({ top: 12, bottom: 12, left: 4, right: 4 })
      .onBegin(() => {
        'worklet';
        slipDeltaSV.value = 0;
        lastSlipTickSV.value = 0;
      })
      .onStart(() => {
        'worklet';
        liveEditKindSV.value = CLIP_EDIT_SLIP;
        runOnJS(beginTimelineGesture)(`slip:${clip.id}`);
      })
      .onChange((e) => {
        'worklet';
        slipDeltaSV.value = Math.max(
          minPx,
          Math.min(maxPx, slipDeltaSV.value + e.changeX),
        );
        // Detent tick per 100ms of source-window travel — the same
        // cadence the ruler scrub uses, so slip feels as tactile as
        // scrubbing without haptics on every frame.
        const tick = Math.round((slipDeltaSV.value * msPerPx) / 100);
        if (tick !== lastSlipTickSV.value) {
          lastSlipTickSV.value = tick;
          runOnJS(haptic.selection)();
        }
      })
      .onEnd((_event, success) => {
        'worklet';
        if (!success) return;
        const deltaMs = slipDeltaSV.value * msPerPx;
        if (onSlipCommit && Math.abs(deltaMs) > 1) runOnJS(onSlipCommit)(deltaMs);
        runOnJS(haptic.light)();
        slipDeltaSV.value = 0;
      })
      .onFinalize(() => {
        'worklet';
        slipDeltaSV.value = 0;
        liveEditKindSV.value = CLIP_EDIT_IDLE;
        runOnJS(endTimelineGesture)(`slip:${clip.id}`);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canSlip, width, pxPerMs, sourceWindowMs, clip.durationMs, slipHeadStartMs, slipHeadEndMs, onSlipCommit, haptic, slipDeltaSV, liveEditKindSV, lastSlipTickSV, clip.id]);

  // The thumbnail slides opposite the finger while slipping — the clip
  // rect is the fixed window, the media moves beneath it.
  const slipThumbStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: -slipDeltaSV.value }],
  }));

  // ── Live trim/slip readout (UI thread) ─────────────────────────────
  // The chip's text is the boundary the gesture is driving toward, in
  // source ms — the same value the commit path writes (pre-snap/quantize,
  // which only land on release). clipLiveBoundaryMs mirrors handleTrim /
  // handleSlip math exactly; formatClipLiveTimecode matches the core
  // m:ss.t format. Both run inside the animated-props worklet, so the
  // readout tracks the finger with no runOnJS per frame (Playhead's scrub
  // bubble uses the identical pattern).
  const liveEditTextProps = useAnimatedProps<TextInputProps & { text?: string }>(() => ({
    text: formatClipLiveTimecode(clipLiveBoundaryMs({
      kind: liveEditKindSV.value,
      trimDeltaPx: trimDeltaSV.value,
      slipDeltaPx: slipDeltaSV.value,
      trimStartMs: clip.trimStartMs,
      trimEndMs: clip.trimEndMs,
      durationMs: clip.durationMs,
      widthPx: width,
      pxPerMs,
      speed: trimSpeed,
      sourceWindowMs,
      sourceDurationMs,
    }) ?? 0),
  }));

  // Badge + meta-badge chrome fade on the same kind signal. withTiming
  // keeps the appear/disappear gentle for motion-tolerant users; reduced
  // motion collapses it to an instant state change (AGENTS.md §17).
  const liveBadgeStyle = useAnimatedStyle(() => {
    const target = liveEditKindSV.value !== CLIP_EDIT_IDLE ? 1 : 0;
    return { opacity: reducedMotion ? target : withTiming(target, { duration: Motion.duration.fast }) };
  });
  const metaBadgesDimStyle = useAnimatedStyle(() => {
    const target = liveEditKindSV.value !== CLIP_EDIT_IDLE ? 0 : 1;
    return { opacity: reducedMotion ? target : withTiming(target, { duration: Motion.duration.fast }) };
  });

  // ── Reorder drag gesture (long-press + horizontal pan) ─────────────
  // Snapchat-style direct manipulation: long-press lifts the clip, then a
  // horizontal drag reorders it. The lift (scale + opacity) is UI-thread
  // driven via isDraggingSV. The parent is notified once on gesture end
  // with the total horizontal translation; the parent computes the target
  // index from the cumulative clip widths.
  const reorderGesture = React.useMemo(() => {
    if (!canDrag) return null;
    return Gesture.Pan()
      .activateAfterLongPress(DRAG_LONG_PRESS_MS)
      .minDistance(6)
      .onStart(() => {
        'worklet';
        // Reduced motion: the lift collapses to an instant state change —
        // no spring travel (AGENTS.md §17, §27.2). The lift/settle physics
        // are the published `reorder` token, not a bespoke triple.
        isDraggingSV.value = reducedMotion ? 1 : withSpring(1, Motion.spring.reorder);
        dragStartX.value = dragXSV.value;
        runOnJS(beginTimelineGesture)(`reorder:${clip.id}`);
      })
      .onChange((e) => {
        'worklet';
        dragXSV.value = dragStartX.value + e.translationX;
        if (edgeScroll) {
          if (e.absoluteX > edgeScroll.viewportWidth - EDGE_SCROLL_ZONE) {
            scrollTo(edgeScroll.scrollRef as Parameters<typeof scrollTo>[0], edgeScroll.scrollXSV.value + EDGE_SCROLL_STEP, 0, false);
          } else if (e.absoluteX < EDGE_SCROLL_ZONE) {
            scrollTo(edgeScroll.scrollRef as Parameters<typeof scrollTo>[0], Math.max(0, edgeScroll.scrollXSV.value - EDGE_SCROLL_STEP), 0, false);
          }
        }
      })
      .onEnd((_event, success) => {
        'worklet';
        if (!success) return;
        const totalDelta = dragXSV.value;
        isDraggingSV.value = reducedMotion ? 0 : withSpring(0, Motion.spring.reorder);
        dragXSV.value = 0;
        if (onDragReorder) runOnJS(onDragReorder)(clip.id, totalDelta);
        runOnJS(haptic.light)();
      })
      .onFinalize(() => {
        'worklet';
        // Ensure drag state resets if gesture is interrupted/cancelled.
        isDraggingSV.value = 0;
        dragXSV.value = 0;
        runOnJS(endTimelineGesture)(`reorder:${clip.id}`);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canDrag, onDragReorder, clip.id, haptic, isDraggingSV, dragXSV, dragStartX, edgeScroll, reducedMotion]);

  // ── Animated clip width (UI thread) ─────────────────────────────────
  // For end trim: width grows/shrinks from the right edge.
  // For start trim: width grows/shrinks and the clip translates to keep
  // the right edge stable (left edge moves).
  // During a reorder drag, the clip lifts (scale + opacity) and follows
  // the finger horizontally without resizing.
  const clipAnimStyle = useAnimatedStyle(() => {
    if (isDraggingSV.value > 0.01) {
      return {
        width: Math.max(24, width),
        transform: [
          { translateX: dragXSV.value },
          { scale: 1 + (DRAG_LIFT_SCALE - 1) * isDraggingSV.value },
        ],
        opacity: 1 - 0.25 * isDraggingSV.value,
        zIndex: 100,
      };
    }
    const preview = clipTrimPreviewBounds(width, liveEditKindSV.value, trimDeltaSV.value);
    return { width: preview.width, transform: [{ translateX: preview.offset }] };
  });

  // ── Accessibility adjust actions ──────────────────────────────────
  // The trim handles and slip chip are drag-only gestures; an adjustable
  // role with no value/actions would advertise an adjustment a
  // screen-reader user cannot perform. Each action commits through the
  // same bounded op path a drag end uses — frame-quantized, playhead-
  // snapped and clamped to real source headroom by trimClip*/slipClip —
  // so a11y editing is exactly as safe as dragging.
  const handleStartTrimA11y = useCallback(
    (event: { nativeEvent: { actionName: string } }) => {
      const dir = a11yDirection(event);
      if (dir === 0) return;
      haptic.light();
      onTrimCommit?.('start', dir * A11Y_ADJUST_STEP_MS);
    },
    [onTrimCommit, haptic],
  );
  const handleEndTrimA11y = useCallback(
    (event: { nativeEvent: { actionName: string } }) => {
      const dir = a11yDirection(event);
      if (dir === 0) return;
      haptic.light();
      onTrimCommit?.('end', dir * A11Y_ADJUST_STEP_MS);
    },
    [onTrimCommit, haptic],
  );
  const handleSlipA11y = useCallback(
    (event: { nativeEvent: { actionName: string } }) => {
      const dir = a11yDirection(event);
      if (dir === 0) return;
      onSlipCommit?.(dir * A11Y_ADJUST_STEP_MS);
    },
    [onSlipCommit],
  );

  const uri = clip.thumbnailUri || clip.sourceUri;

  // ── Metadata badges ─────────────────────────────────────────────────
  const showSpeed = clip.speed !== 1;
  const showReversed = clip.reversed;
  const showFreeze = clip.freezeFrameMs != null;
  const showVolume = clip.volume !== 1;
  const showMuted = clip.volume === 0;
  const hasAudio = clip.mediaType === 'video';
  const showAudioBadge = hasAudio && (showMuted || showVolume);
  const hasBadges = showSpeed || showReversed || showFreeze || showAudioBadge;
  // Still-image clips have no source window to trim — their segment length
  // is the authored page hold time. Only video clips expose trim handles.
  // Locked clips suppress trim handles entirely (Edits clip-lock parity):
  // the timeline op router would reject the commit anyway, so showing the
  // handles would advertise an action that cannot succeed.
  const canTrim = clip.mediaType !== 'image' && !clip.locked;

  const clipContent = (
    <Reanimated.View
      onLayout={handleLayout}
      accessibilityLabel={t('composer.clipLabel', { time: formatTimecode(clip.durationMs) })}
      accessibilityRole="button"
      accessibilityHint={t('composer.selectClipHint')}
      style={[
        clipAnimStyle,
        {
          height: CLIP_HEIGHT,
        },
      ]}
    >
      <AnimatedPressable
        onPress={() => { haptic.selection(); onPress(); }}
        accessibilityLabel={t('composer.clipLabel', { time: formatTimecode(clip.durationMs) })}
        accessibilityHint={t('composer.selectClipHint')}
        accessibilityRole="button"
        style={[
          clipStyles.container,
          {
            width: '100%',
            height: '100%',
            // Selection = 2pt brand stroke (stroke grammar); unselected =
            // a scrim hairline so clip edges read over any media in both
            // themes. The well is a recessed scrim fill, not a themed card.
            borderColor: isSelected ? colors.brand : ScrimChrome.thumbnailEdge,
            borderWidth: isSelected ? 2 : StyleSheet.hairlineWidth,
            backgroundColor: ScrimChrome.trackWell,
          },
        ]}
      >
        <Reanimated.View style={[clipStyles.thumbWrap, slipThumbStyle]}>
          <ExpoImage
            source={{ uri }}
            style={clipStyles.thumb}
            contentFit="cover"
            recyclingKey={clip.id}
            placeholder={ScrimChrome.trackWell}
            transition={Motion.transitions.mediaLoad.duration}
          />
        </Reanimated.View>
        {/* Subtle scrim so the duration label stays legible over any media. */}
        <View style={[clipStyles.scrim, { backgroundColor: colors.mediaOverlayScrim }]} />
        {width > 60 && (
          <Text style={[clipStyles.durationLabel, { color: colors.scrimTextPrimary }]} numberOfLines={1}>
            {formatTimecode(clip.durationMs)}
          </Text>
        )}

        {/* Metadata badges dim while a trim/slip readout is live — the
            floating value chip owns the top edge during the gesture and
            the badges return on release. absoluteFill keeps every child's
            coordinates identical; the layer is visual-only. */}
        <Reanimated.View style={[StyleSheet.absoluteFill, metaBadgesDimStyle]} pointerEvents="none">
        {clip.locked && width > 44 && (
          <View style={clipStyles.badgeRow} accessibilityLabel={t('composer.clipLocked')} accessibilityHint={t('composer.clipLockedHint')}>
            <View style={[clipStyles.badge, { backgroundColor: ScrimChrome.chip }]}>
              <AppIcon name="lock-closed" size="micro" color="scrimTextPrimary" decorative />
            </View>
          </View>
        )}
        {width > 80 && hasBadges && (
          <View style={[clipStyles.badgeRow, clip.locked && { top: Space.xs + 14 }]}>
            {showSpeed && (
              <View
                style={[clipStyles.badge, { backgroundColor: ScrimChrome.chip }]}
                accessibilityLabel={t('composer.speedLabel', { speed: clip.speed })}
                accessibilityHint={t('composer.speedHint')}
              >
                <Text style={[clipStyles.badgeText, { color: colors.scrimTextPrimary }]}>
                  {clip.speed}x
                </Text>
              </View>
            )}
            {showReversed && (
              <View
                style={[clipStyles.badge, { backgroundColor: ScrimChrome.chip }]}
                accessibilityLabel={t('composer.reversedLabel')}
                accessibilityHint={t('composer.reversedHint')}
              >
                <AppIcon name="play-skip-back" size="micro" color="scrimTextPrimary" decorative />
              </View>
            )}
            {showFreeze && (
              <View
                style={[clipStyles.badge, { backgroundColor: ScrimChrome.chip }]}
                accessibilityLabel={t('composer.freezeLabel')}
                accessibilityHint={t('composer.freezeHint')}
              >
                <AppIcon name="snow" size="micro" color="scrimTextPrimary" decorative />
              </View>
            )}
            {showMuted && (
              <View
                style={[clipStyles.badge, { backgroundColor: ScrimChrome.chip }]}
                accessibilityLabel={t('composer.mutedLabel')}
                accessibilityHint={t('composer.mutedHint')}
              >
                <AppIcon name="volume-mute" size="micro" color="scrimTextPrimary" decorative />
              </View>
            )}
            {showAudioBadge && !showMuted && (
              <View
                style={[clipStyles.badge, { backgroundColor: ScrimChrome.chip }]}
                accessibilityLabel={t('composer.volumeLabel', { pct: Math.round(clip.volume * 100) })}
                accessibilityHint={t('composer.volumeHint')}
              >
                <AppIcon name="volume-medium" size="micro" color="scrimTextPrimary" decorative />
              </View>
            )}
          </View>
        )}
        </Reanimated.View>

        {isSelected && canSlip && slipGesture && width > 72 && (
          <GestureDetector gesture={slipGesture}>
            <View
              style={[
                clipStyles.slipChip,
                {
                  backgroundColor: colors.mediaOverlayScrim,
                  borderColor: ScrimChrome.hairline,
                },
              ]}
              accessibilityLabel={t('composer.slipLabel')}
              accessibilityRole="adjustable"
              accessibilityHint={t('composer.slipHint')}
              accessibilityValue={{ text: formatTimecode(clip.trimStartMs) }}
              accessibilityActions={[
                { name: 'increment' },
                { name: 'decrement' },
              ]}
              onAccessibilityAction={handleSlipA11y}
            >
              <AppIcon name="swap-horizontal" size="xs" color="scrimTextPrimary" decorative />
            </View>
          </GestureDetector>
        )}
        {isSelected && onTrimCommit && canTrim && (
          <View style={clipStyles.trimHitStart}>
            <GestureDetector gesture={startTrimGesture}>
              <View
                style={[clipStyles.trimHandle, clipStyles.trimHandleStart, { backgroundColor: colors.scrimTextPrimary }]}
                accessibilityLabel={t('composer.trimStartLabel')}
                accessibilityRole="adjustable"
                accessibilityHint={t('composer.trimStartHint')}
                accessibilityValue={{ text: formatTimecode(clip.trimStartMs) }}
                accessibilityActions={[
                  { name: 'increment' },
                  { name: 'decrement' },
                ]}
                onAccessibilityAction={handleStartTrimA11y}
              >
                {/* Centered grip bar — CapCut/Edits trim grammar: the white
                    handle is the affordance, the dark grip telegraphs drag. */}
                <View style={clipStyles.trimGrip} />
              </View>
            </GestureDetector>
          </View>
        )}
        {isSelected && onTrimCommit && canTrim && (
          <View style={clipStyles.trimHitEnd}>
            <GestureDetector gesture={endTrimGesture}>
              <View
                style={[clipStyles.trimHandle, clipStyles.trimHandleEnd, { backgroundColor: colors.scrimTextPrimary }]}
                accessibilityLabel={t('composer.trimEndLabel')}
                accessibilityRole="adjustable"
                accessibilityHint={t('composer.trimEndHint')}
                accessibilityValue={{ text: formatTimecode(clip.trimEndMs) }}
                accessibilityActions={[
                  { name: 'increment' },
                  { name: 'decrement' },
                ]}
                onAccessibilityAction={handleEndTrimA11y}
              >
                <View style={clipStyles.trimGrip} />
              </View>
            </GestureDetector>
          </View>
        )}

        {/* Live trim/slip readout — the source-ms boundary the gesture is
            driving toward, formatted and updated on the UI thread. It is
            chrome only: pointerEvents="none", and screen readers keep the
            committed values on the adjustable handles. */}
        <Reanimated.View style={[clipStyles.liveBadge, liveBadgeStyle]} pointerEvents="none">
          <View style={[clipStyles.liveBadgePill, { backgroundColor: ScrimChrome.chip, borderColor: ScrimChrome.hairline, borderWidth: StyleSheet.hairlineWidth }]}>
            <AnimatedClipTimecode
              style={[clipStyles.liveBadgeText, { color: colors.scrimTextPrimary }]}
              animatedProps={liveEditTextProps}
              defaultValue="0:00.0"
              editable={false}
              pointerEvents="none"
            />
          </View>
        </Reanimated.View>
      </AnimatedPressable>
    </Reanimated.View>
  );

  if (reorderGesture) {
    return (
      <GestureDetector gesture={reorderGesture}>
        {clipContent}
      </GestureDetector>
    );
  }
  return clipContent;
});

const CLIP_GAP = Space.xxs; // 1pt-ish gap between clips (see TimelineTrack)

const clipStyles = StyleSheet.create({
  container: {
    position: 'relative',
    borderRadius: RadiusRoleValue.mediaThumbnail,
    overflow: 'hidden',
    marginRight: CLIP_GAP,
  },
  thumbWrap: {
    width: '100%',
    height: '100%',
  },
  thumb: {
    width: '100%',
    height: '100%',
  },
  slipChip: {
    position: 'absolute',
    alignSelf: 'center',
    top: '50%',
    marginTop: -11,
    width: 40,
    height: 22,
    borderRadius: Radius.full,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
    alignItems: 'center',
  },
  scrim: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 20,
  },
  durationLabel: {
    position: 'absolute',
    left: Space.xs,
    bottom: 3,
    fontFamily: FontFamily.semibold,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontVariant: ['tabular-nums'],
  },
  trimHandle: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: TRIM_HANDLE_WIDTH,
    justifyContent: 'center',
    alignItems: 'center',
  },
  trimHitStart: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    width: TRIM_HIT_WIDTH,
    justifyContent: 'center',
    alignItems: 'center',
  },
  trimHitEnd: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    right: 0,
    width: TRIM_HIT_WIDTH,
    justifyContent: 'center',
    alignItems: 'center',
  },
  trimHandleStart: {
    left: 0,
    borderTopLeftRadius: RadiusRoleValue.mediaThumbnail,
    borderBottomLeftRadius: RadiusRoleValue.mediaThumbnail,
  },
  trimHandleEnd: {
    right: 0,
    borderTopRightRadius: RadiusRoleValue.mediaThumbnail,
    borderBottomRightRadius: RadiusRoleValue.mediaThumbnail,
  },
  // Grip bar inside the white trim handle — a narrow dark pill that reads
  // as "drag me" without an icon font (works at 14pt handle width).
  trimGrip: {
    width: 4,
    height: 18,
    borderRadius: Radius.full,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  badgeRow: {
    position: 'absolute',
    top: Space.xs,
    left: Space.xs,
    flexDirection: 'row',
    gap: Space.xxs,
  },
  badge: {
    borderRadius: Radius.sm,
    paddingHorizontal: Space.xs,
    paddingVertical: Space.xxs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    // Timeline duration/count badges are quantities on media — the
    // numericMeta rung (13/16 semibold) is exactly that role; 11/12 sat
    // under the scale.
    ...TypographyV2.numericMeta,
  },
  // Live trim/slip readout — a compact scrim chip centered on the clip's
  // top edge while a gesture drives it (same chip grammar as the slip
  // affordance and GestureBadge's pill).
  liveBadge: {
    position: 'absolute',
    top: Space.xs,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  liveBadgePill: {
    borderRadius: Radius.full,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xxs,
    justifyContent: 'center',
    alignItems: 'center',
  },
  liveBadgeText: {
    fontFamily: FontFamily.semibold,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    // Tabular figures keep the chip's width steady as digits change —
    // a proportional readout would jitter every frame of the drag.
    fontVariant: ['tabular-nums'],
  },
});
