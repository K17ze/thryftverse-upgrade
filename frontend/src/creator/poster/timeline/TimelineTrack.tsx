import React, { useCallback } from 'react';
import { View, StyleSheet, Pressable, LayoutChangeEvent } from 'react-native';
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
import type { PosterClip } from './TimelineTypes';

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
  onTrimClip: (clipId: string, edge: 'start' | 'end', deltaMs: number) => void;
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
              onTrimCommit={(edge, deltaMs) => onTrimClip(clip.id, edge, deltaMs)}
              onSlipCommit={onSlipClip ? (deltaMs) => onSlipClip(clip.id, deltaMs) : undefined}
              clipIndex={i}
              onDragReorder={onReorderClip}
              edgeScroll={edgeScroll}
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
            return (
              <Pressable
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
                    ? t('composer.transitionSet', { preset: getPresetById(presetId!)?.name ?? presetId })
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
              </Pressable>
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
