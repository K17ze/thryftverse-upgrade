import React, { useCallback } from 'react';
import { View, StyleSheet, LayoutChangeEvent } from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import { useSharedValue, type SharedValue } from 'react-native-reanimated';
import { Space, Control } from '../../../theme/designTokens';
import { RadiusRoleValue } from '../../../theme/surfaceRadiusRules';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useHaptic } from '../../../hooks/useHaptic';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { ScrimChrome } from '../../shared/scrimChrome';
import { ClipThumb, type ClipThumbProps } from './ClipThumb';
import { Playhead } from './Playhead';
import { getPresetById } from '../transitions/TransitionPresets';
import { computeTrimSnapTargetsPx, type TrimSnapTargets } from './trimSnap';
import type { PosterBeatMarkers, PosterClip } from './TimelineTypes';
import { AnimatedPressable } from '../../../components/AnimatedPressable';

// ───────────────────────────────────────────────────────────────────────────
// TimelineTrack — the primary clip track.
//
// Renders ClipThumb for each clip side by side (width proportional to each
// clip's speed-adjusted duration) inside a single 64pt-tall rounded track.
// The Playhead is overlaid on top and scrubs the full track width.
//
// The track uses a fixed pixel-per-ms scale derived from the measured track
// width and the total timeline duration, so clip widths stay proportional
// to their real wall-clock length.
// ───────────────────────────────────────────────────────────────────────────

const TRACK_HEIGHT = 64;
const CLIP_GAP = Space.xxs;
const TRANSITION_ICON_SIZE = 22;

export interface TimelineTrackProps {
  clips: PosterClip[];
  selectedClipId: string | null;
  playheadMs: number;
  totalDurationMs: number;
  onSelectClip: (id: string) => void;
  onTrimClip: (clipId: string, edge: 'start' | 'end', deltaMs: number, snapped?: boolean) => void;
  /** Slip commit — shift the clip's source window by deltaMs (source time). */
  onSlipClip?: (clipId: string, deltaMs: number) => void;
  /**
   * Transition preset IDs for each clip boundary (length = clips.length - 1).
   * Index i is the transition between clip[i] and clip[i+1]. null/undefined
   * means no transition is set. When provided, a tappable transition icon is
   * rendered at each boundary — tapping opens the transition drawer for the
   * source page of clip[i].
   */
  transitionIds?: (string | null)[];
  /**
   * Effective consumed window (ms) per clip boundary — the xfade overlap
   * the projector folds into clip positions. Each clip's drawn width is
   * `durationMs − leadingWindow` (its solo runway plus outgoing blend
   * tail), so segment widths still sum to the folded total duration and
   * the playhead lands exactly where each clip goes solo. Absent = no
   * fold (legacy non-overlap strip).
   */
  transitionWindowsMs?: number[];
  onSelectTransition?: (boundaryIndex: number) => void;
  /**
   * Drag-to-reorder callback. Fired when a clip is long-pressed and dragged
   * horizontally. The parent computes the target index from the cumulative
   * clip widths and the drag translation.
   */
  onReorderClip?: (clipId: string, translationX: number) => void;
  /** Edge auto-scroll plumbing forwarded to each ClipThumb. */
  edgeScroll?: ClipThumbProps['edgeScroll'];
  /**
   * Ruler-scrub position in ms (>= 0 while scrubbing, -1 idle) — the
   * playhead tracks it 1:1 on the UI thread.
   */
  scrubMsSV?: SharedValue<number>;
  /**
   * Analyzed beat markers for one media source (GAP-EDT-07). Clips whose
   * `sourceUri` matches get beat detents added to their live trim snap
   * targets; every other clip is untouched. Absent or empty = no beat
   * targets — the snap set is exactly the playhead/neighbour/edge family.
   */
  beatMarkers?: PosterBeatMarkers | null;
  /**
   * Music-driven beat instants in absolute timeline ms (GAP-EDT-07
   * timeline half — see usePosterTimeline.musicBeatTimelineMs). Every
   * clip's live trim targets gain these detents regardless of source:
   * the instants are timeline-space, so no same-source rule binds them.
   * Absent or empty = the snap set is exactly the pre-existing family.
   */
  musicBeatTimelineMs?: readonly number[] | null;
}

export const TimelineTrack = React.memo(function TimelineTrack({
  clips,
  selectedClipId,
  playheadMs,
  totalDurationMs,
  onSelectClip,
  onTrimClip,
  onSlipClip,
  transitionIds,
  transitionWindowsMs,
  onSelectTransition,
  onReorderClip,
  edgeScroll,
  scrubMsSV,
  beatMarkers,
  musicBeatTimelineMs,
}: TimelineTrackProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const haptic = useHaptic();
  const widthSV = useSharedValue(0);
  const [trackWidth, setTrackWidth] = React.useState(0);

  const handleLayout = useCallback((e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    widthSV.value = w;
    setTrackWidth(w);
  }, [widthSV]);

  const pxPerMs = trackWidth > 0 && totalDurationMs > 0 ? trackWidth / totalDurationMs : 0;

  // ── Live trim snap targets ──────────────────────────────────────────
  // Per clip, the px-space positions where a trim drag should catch:
  // the playhead, same-source neighbour boundaries, and source edges —
  // the same targets handleTrim snaps to on release, computed up front
  // so the drag can pull magnetically with a detent haptic (ClipThumb).
  // Recomputed when the playhead moves so the catch stays live during
  // playback; shared values inside ClipThumb keep the gesture stable.
  const snapTargetsByClipId = React.useMemo(() => {
    const map = new Map<string, TrimSnapTargets>();
    if (pxPerMs <= 0) return map;
    const hasBeats = Boolean(beatMarkers && beatMarkers.markersMs.length > 0);
    const hasMusicBeats = Boolean(musicBeatTimelineMs && musicBeatTimelineMs.length > 0);
    clips.forEach((clip, i) => {
      // Same-source rule: a clip may only feel the beat grid of the audio
      // its own source carries — the identical boundary the neighbour
      // snap already enforces in trimSnap. Music beats are timeline-space
      // and bind every clip.
      const clipBeatsMs =
        hasBeats && beatMarkers && beatMarkers.sourceUri === clip.sourceUri
          ? beatMarkers.markersMs
          : undefined;
      map.set(
        clip.id,
        computeTrimSnapTargetsPx(
          clip,
          clips,
          i,
          playheadMs,
          pxPerMs,
          clipBeatsMs,
          hasMusicBeats ? (musicBeatTimelineMs ?? undefined) : undefined,
        ),
      );
    });
    return map;
  }, [clips, playheadMs, pxPerMs, beatMarkers, musicBeatTimelineMs]);

  // Drawn footprint per clip: its full duration minus the leading
  // boundary window the blend consumes (xfade overlap). Segment i then
  // spans [end(i−1), end(i)) on the folded timeline — the honest solo +
  // blend-out runway — and widths still sum to the track width.
  const displayMsOf = React.useCallback(
    (i: number) =>
      Math.max(1, clips[i].durationMs - (transitionWindowsMs?.[i - 1] ?? 0)),
    [clips, transitionWindowsMs],
  );

  // ── Transition boundary positions ──────────────────────────────────
  // Compute the x-center of each clip boundary so transition icons can be
  // overlaid on the track without disturbing the proportional clip layout.
  // The clipsRow has paddingHorizontal: Space.xxs and each ClipThumb has
  // marginRight: CLIP_GAP, so the boundary center after clip[i] is at:
  //   padX + sum(width[0..i]) + i * CLIP_GAP + CLIP_GAP / 2
  // The i * CLIP_GAP term accounts for the marginRight gap that precedes
  // each clip after the first — without it, boundaries drift right as
  // clip count grows.
  const boundaryCenters = React.useMemo(() => {
    if (clips.length < 2 || pxPerMs <= 0) return [];
    const padX = Space.xxs;
    const centers: number[] = [];
    let cumWidth = 0;
    for (let i = 0; i < clips.length - 1; i++) {
      const w = Math.max(24, displayMsOf(i) * pxPerMs - CLIP_GAP);
      cumWidth += w;
      centers.push(padX + cumWidth + i * CLIP_GAP + CLIP_GAP / 2);
    }
    return centers;
  }, [clips, pxPerMs, displayMsOf]);

  const handleTransitionPress = useCallback(
    (boundaryIndex: number) => {
      haptic.light();
      onSelectTransition?.(boundaryIndex);
    },
    [haptic, onSelectTransition],
  );

  return (
    <View
      onLayout={handleLayout}
      style={[
        trackStyles.container,
        {
          height: TRACK_HEIGHT,
          // Recessed scrim well — the track reads as a slot inside the
          // translucent dock, not a themed panel over media.
          backgroundColor: ScrimChrome.trackWell,
        },
      ]}
      accessibilityLabel={t('composer.timelineClipTrack')}
      accessibilityHint={t('composer.timelineClipTrackHint')}
    >
      <View style={trackStyles.clipsRow}>
        {clips.map((clip, i) => {
          const width = Math.max(24, displayMsOf(i) * pxPerMs - CLIP_GAP);
          return (
            <ClipThumb
              key={clip.id}
              clip={clip}
              width={width}
              pxPerMs={pxPerMs}
              isSelected={clip.id === selectedClipId}
              onPress={() => onSelectClip(clip.id)}
              onTrimCommit={(edge, deltaMs, snapped) => onTrimClip(clip.id, edge, deltaMs, snapped)}
              onSlipCommit={onSlipClip ? (deltaMs) => onSlipClip(clip.id, deltaMs) : undefined}
              clipIndex={i}
              onDragReorder={onReorderClip}
              edgeScroll={edgeScroll}
              trimSnapTargets={snapTargetsByClipId.get(clip.id)}
            />
          );
        })}
      </View>

      {/* ── Transition icons between clips ──────────────────────────────
          Rendered as an overlay on top of the track at each clip boundary.
          A set transition shows the swap icon in the brand accent; an unset
          boundary shows a subtle plus icon. Tapping opens the transition
          drawer for the source page (progressive disclosure: the icon is
          only visible when 2+ clips exist, keeping single-photo clean). */}
      {transitionIds && onSelectTransition && boundaryCenters.length > 0 && (
        <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
          {boundaryCenters.map((cx, i) => {
            const presetId = transitionIds[i] ?? null;
            const hasTransition = !!presetId;
            const preset = presetId ? getPresetById(presetId) : undefined;
            const presetName = preset ? t(preset.nameKey) : presetId;
            return (
              <AnimatedPressable
                key={`transition-${i}`}
                onPress={() => handleTransitionPress(i)}
                hitSlop={{
                  top: (Control.hit - TRANSITION_ICON_SIZE) / 2,
                  bottom: (Control.hit - TRANSITION_ICON_SIZE) / 2,
                  left: (Control.hit - TRANSITION_ICON_SIZE) / 2,
                  right: (Control.hit - TRANSITION_ICON_SIZE) / 2,
                }}
                accessibilityLabel={
                  hasTransition
                    ? t('composer.transitionSet', { preset: presetName ?? presetId! })
                    : t('composer.addTransition')
                }
                accessibilityHint={t('composer.transitionHint')}
                accessibilityRole="button"
                style={[
                  trackStyles.transitionIcon,
                  {
                    left: cx - TRANSITION_ICON_SIZE / 2,
                    // Set: solid brand plate (primary affordance).
                    // Unset: scrim chip + hairline — visible but quiet.
                    backgroundColor: hasTransition ? colors.brand : ScrimChrome.chip,
                    borderColor: hasTransition ? colors.brand : ScrimChrome.hairline,
                  },
                ]}
              >
                <AppIcon
                  name={hasTransition ? 'swap-horizontal' : 'add'}
                  size="micro"
                  color={hasTransition ? 'textInverse' : 'scrimTextSecondary'}
                  decorative
                />
              </AnimatedPressable>
            );
          })}
        </View>
      )}

      {trackWidth > 0 && totalDurationMs > 0 && (
        <Playhead
          positionMs={playheadMs}
          totalDurationMs={totalDurationMs}
          trackWidth={trackWidth}
          scrubMsSV={scrubMsSV}
        />
      )}
    </View>
  );
});

const trackStyles = StyleSheet.create({
  container: {
    position: 'relative',
    borderRadius: RadiusRoleValue.mediaThumbnail,
    overflow: 'hidden',
    paddingHorizontal: Space.xxs,
  },
  clipsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    height: '100%',
  },
  // Transition icon — a compact 22pt circle centered on the clip boundary.
  // The visible glyph is 14pt; the 22pt circle is the visual anchor. The
  // hitSlop on the Pressable extends the tap target to 44pt (Control.hit,
  // AGENTS.md §13).
  transitionIcon: {
    position: 'absolute',
    top: '50%',
    marginTop: -TRANSITION_ICON_SIZE / 2,
    width: TRANSITION_ICON_SIZE,
    height: TRANSITION_ICON_SIZE,
    borderRadius: TRANSITION_ICON_SIZE / 2,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
