/**
 * PosterViewerTransition — composites the authored page transition in the
 * published-story viewer.
 *
 * The composer previews transitions on one PlaybackClock and the backend
 * maps them to ffmpeg `xfade` — the shared engine in
 * `poster/transitions/engine` owns both. The published-story viewer has
 * no PlaybackClock: image/text frames advance on a wall-clock timer and
 * video frames on playback end. This host reproduces the same boundary
 * semantics for the wall-clock frames: during the last
 * `resolveTransitionDurationMs` of the outgoing frame, the outgoing
 * canvas renders under `spec.a`'s transform while the incoming page
 * composites on top under `spec.b` (+ progressive clip reveal, overlay
 * bands, blur hints) through the same `TransitionStage`.
 *
 * Two deliberate exclusions keep the story-player contract honest:
 *   - Video-outgoing frames never composite — video-end drives advance
 *     and a wall-clock transition window must not fight the video clock.
 *   - `holdAtEnd` (last frame of the last story) never opens a window —
 *     the frame holds for manual exit.
 *
 * The 50ms tick mirrors ViewerProgressBar's: unblocked elapsed accrues
 * in a ref and state only updates inside the transition window, so
 * untransitioned frames pay zero re-renders and a transition frame only
 * re-renders for the window's ~6–30 ticks.
 */
import React from 'react';
import { StyleSheet, View } from 'react-native';
import type { CreatorDocument } from '../../creator/core/projectStore/composition';
import {
  TransitionStage,
  transitionNodeStyle,
} from '../../creator/poster/transitions/engine/TransitionStage';
import {
  resolveTransitionDurationMs,
  resolveTransitionSpec,
  type TransitionFrameSpec,
} from '../../../modules/thryft-media-export/src/transitionGraph';
import { computeViewerActiveTransition } from '../../creator/core/playback/posterPlayback';

const TICK_MS = 50;

export interface PosterViewerTransitionProps {
  /** Parsed composition document for the active story. */
  document: CreatorDocument;
  /** Index of the outgoing page (=== the visible frame). */
  pageIndex: number;
  /** Effective span of the outgoing frame — the same value the progress
   *  segments advance on (`durationMs || 5000`). */
  spanMs: number;
  /** Auto-advance veto — hold-pause, sheets, media error, buffering. */
  blocked: boolean;
  /** Last frame of the last story — the clock holds, no window opens. */
  holdAtEnd: boolean;
  /** Reduced-motion: every preset degrades to the fade family. */
  reducedMotion: boolean;
  /** The frame advances on the wall-clock timer (not a video frame) —
   *  a transition window must never fight the video clock. */
  wallClockAdvance: boolean;
  /** Canvas size the spec denormalizes against. */
  width: number;
  height: number;
  /** The outgoing page's rendered canvas — always mounted so its media
   *  state survives the window opening. */
  a: React.ReactNode;
  /** The incoming page's rendered canvas — mounted only inside the
   *  window so it enters from its start state (xfade B-from-head). */
  b: React.ReactNode;
}

export function PosterViewerTransition({
  document,
  pageIndex,
  spanMs,
  blocked,
  holdAtEnd,
  reducedMotion,
  wallClockAdvance,
  width,
  height,
  a,
  b,
}: PosterViewerTransitionProps) {
  const [spec, setSpec] = React.useState<TransitionFrameSpec | null>(null);
  // Accumulated unblocked playback time inside the outgoing frame —
  // a ref, so the per-tick increment never re-renders outside the window.
  // The host is keyed per frame by the screen, so a frame change remounts
  // and the clock starts at 0 (matching the progress bar's reset).
  const elapsedRef = React.useRef(0);

  // The outgoing page's authored window — resolved through the shared
  // engine table so preset clamping and the span cap match the composer's
  // computeActiveTransition exactly. Resolved outside the tick so frames
  // without a transition never mount an interval at all.
  const outgoingPage = document.pages[pageIndex];
  const presetSpec = resolveTransitionSpec(outgoingPage?.transitionId);
  const windowMs =
    wallClockAdvance && b != null && presetSpec && presetSpec.family !== 'cut'
      ? Math.min(
          resolveTransitionDurationMs(
            outgoingPage?.transitionId,
            outgoingPage?.transitionDurationMs,
          ),
          spanMs,
        )
      : 0;

  React.useEffect(() => {
    if (windowMs <= 0 || spanMs <= 0 || blocked || holdAtEnd) return;
    const intervalId = setInterval(() => {
      elapsedRef.current += TICK_MS;
      const elapsed = elapsedRef.current;
      // Past the frame boundary the host keeps its last spec — the
      // progress timer's own tick fires the advance and this host
      // unmounts with the frame. Resolving to null here would flash the
      // untransformed outgoing canvas back on top for a tick.
      if (elapsed >= spanMs) return;
      const t = computeViewerActiveTransition({
        document,
        pageIndex,
        outgoingSpanMs: spanMs,
        elapsedMs: elapsed,
        reducedMotion,
      });
      // Outside the window this resolves to null — setSpec(null) on an
      // already-null spec is a no-op render, so untransitioned ticks
      // stay free.
      setSpec(t?.spec ?? null);
    }, TICK_MS);
    return () => clearInterval(intervalId);
  }, [document, pageIndex, spanMs, windowMs, blocked, holdAtEnd, reducedMotion]);

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {/* Outgoing page — always mounted so its media state survives the
          window opening; the spec's A-side transform applies on top. */}
      <View
        style={[
          StyleSheet.absoluteFill,
          spec ? transitionNodeStyle(spec.a, width, height) : null,
        ]}
      >
        {a}
      </View>
      {/* Incoming-page composite — the window's B side, progressive clip
          reveal, and overlay bands. pointerEvents="none" per the
          compositor contract (TransitionStage internals are also
          pointerEvents="none"). */}
      {spec && b != null && (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <TransitionStage spec={spec} width={width} height={height} b={b} />
        </View>
      )}
    </View>
  );
}
