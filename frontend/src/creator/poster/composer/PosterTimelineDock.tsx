/**
 * PosterTimelineDock — the expandable clip timeline surface of the Poster
 * composer.
 *
 * Extracted from PosterComposerScreen (pure extraction — no visual or
 * behavioral change). Owns the playback bar (play/pause, timecode,
 * undo/redo, Done), the pinch-to-zoom scrollable track region (time ruler,
 * clip track, overlay track, waveform track, zoom indicator), and the
 * clip-selected TimelineToolbar. Presentational only: all state, gestures,
 * shared values and callbacks arrive as props.
 *
 * PosterTimelineEmptyDock is the sibling empty state ("Add your first
 * clip") shown when the timeline surface is requested but no clips exist.
 */
import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  type LayoutChangeEvent,
  type ViewStyle,
  type TextStyle,
} from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import { CreatorGlyph, IONICONS_MATCH_STROKE } from '../../controls/CreatorGlyph';
import { GestureDetector, type PinchGesture } from 'react-native-gesture-handler';
import Reanimated, {
  useAnimatedStyle,
  type AnimatedRef,
  type SharedValue,
} from 'react-native-reanimated';
import { Control, IconGrammar, EditorCanvas, HitSlop, Space } from '../../../theme/designTokens';
import type { ThemeColors } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import type { AssetPickerMode } from '../../shared/assetPickerModes';
import type { useHaptic } from '../../../hooks/useHaptic';
import type { ActiveSheet } from '../useActiveSheet';
import type { PlaybackState } from '../../core/playback';
import { formatTimecode } from '../../core/playback/timecode';
import {
  TimelineTrack,
  OverlayTrack,
  TimelineToolbar,
  TimelineRuler,
  WaveformTrack,
  type PosterBeatMarkers,
  type PosterClip,
  type OverlayLayer,
  type TimelineOperation,
} from '../timeline';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { runTimelineContextAction } from './timelineContextAction';

// ── Types ────────────────────────────────────────────────────────────

/**
 * The haptic engine returned by useHaptic.
 */
type Haptic = ReturnType<typeof useHaptic>;

/**
 * The scroll handler produced by `useAnimatedScrollHandler` — matches the
 * `onScroll` prop of Reanimated.ScrollView.
 */
type TimelineScrollHandler = React.ComponentProps<typeof Reanimated.ScrollView>['onScroll'];

/**
 * The subset of the screen's StyleSheet styles the timeline dock renders.
 * The parent passes its full `styles` object; only these keys are read.
 */
export interface PosterTimelineDockStyles {
  timelineContainer: ViewStyle;
  timelinePlaybackBar: ViewStyle;
  timelinePlayBtn: ViewStyle;
  timelineTimecode: TextStyle;
  timelinePlaybackSpacer: ViewStyle;
  timelineUndoRedoBtn: ViewStyle;
  timelineDoneBtn: ViewStyle;
  timelineDoneText: TextStyle;
  timelineAutoCutBtn: ViewStyle;
  timelineAutoCutText: TextStyle;
  timelineScrollWrap: ViewStyle;
  timelineScroll: ViewStyle;
  timelineContent: ViewStyle;
  timelineZoomIndicatorWrap: ViewStyle;
  timelineZoomIndicator: TextStyle;
  timelineOverlayWrap: ViewStyle;
  timelineWaveformWrap: ViewStyle;
  timelineEmptyRow: ViewStyle;
  timelineEmptyText: TextStyle;
  timelineEmptyCta: ViewStyle;
  timelineEmptyCtaText: TextStyle;
}

export interface PosterTimelineDockProps {
  /** Screen styles (the parent's full createStyles() object). */
  styles: PosterTimelineDockStyles;
  /** Theme colors. */
  colors: ThemeColors;
  /** Bottom safe-area inset (positions the dock above home chrome). */
  bottomInset: number;
  maxHeight?: number;
  onLayout?: (event: LayoutChangeEvent) => void;
  screenWidth: number;
  /** Playback snapshot (isPlaying, currentTimeMs) — transport + playhead. */
  playbackState: PlaybackState;
  /** Routes timeline ops (play/pause/seek/trim/split/etc.) to the document. */
  handleTimelineOperation: (op: TimelineOperation) => void;
  handleUndo: () => void;
  canUndo: boolean;
  undoLabel: string | null;
  handleRedo: () => void;
  canRedo: boolean;
  redoLabel: string | null;
  /** Collapses the timeline back to the tool rail ("Done returns to canvas tools"). */
  handleTimelineDone: () => void;
  /** Two-finger pinch zoom gesture (UI-thread scale preview). */
  timelinePinchGesture: PinchGesture;
  /** Animated ref on the track ScrollView (UI-thread edge auto-scroll). */
  timelineScrollRef: AnimatedRef<ScrollView>;
  /** Committed zoom scale (drives scrollEnabled + the indicator text). */
  timelineZoomScale: number;
  /** UI-thread scroll handler feeding timelineScrollXSV. */
  timelineScrollHandler: TimelineScrollHandler;
  /** Committed track width in px (base × zoom). */
  scaledTrackWidth: number;
  /** Live scaleX preview style during the pinch gesture. */
  timelineContentAnimStyle: ReturnType<typeof useAnimatedStyle>;
  /** Zoom indicator fade style. */
  zoomIndicatorAnimStyle: ReturnType<typeof useAnimatedStyle>;
  timelineTotalDurationMs: number;
  /** UI-thread ruler-scrub position in ms (>= 0 active, -1 idle). */
  timelineScrubMsSV: SharedValue<number>;
  /** UI-thread horizontal scroll offset for edge auto-scroll. */
  timelineScrollXSV: SharedValue<number>;
  timelineClips: PosterClip[];
  /** Which page each clip originated from (clip → pageIndex). */
  clipPageIndices: number[];
  /** Transition preset IDs for each clip boundary. */
  clipTransitionIds: (string | null)[];
  clipTransitionWindowsMs: number[];
  /** Clip-anchored overlay resolution (timed overlay layers). */
  timelineOverlays: OverlayLayer[];
  /** The PosterClip matching the transient selectedClipId, or null. */
  selectedClip: PosterClip | null;
  selectedClipId: string | null;
  selectedOverlayId: string | null;
  setSelectedClipId: (id: string | null) => void;
  setSelectedOverlayId: (id: string | null) => void;
  activePageIndex: number;
  setActivePageIndex: (index: number) => void;
  /** Navigates to a clip boundary's source page and opens transitions. */
  handleTimelineTransitionTap: (boundaryIndex: number) => void;
  hasAudioContent: boolean;
  audioUri: string | undefined;
  /**
   * Beat markers for the document's derived audio source (GAP-EDT-07),
   * passed straight through from the timeline hook. Draws ticks on the
   * waveform lane only when its `sourceUri` matches the lane's `audioUri`
   * (the lane never annotates one source with another's grid) and feeds
   * `TimelineTrack`, which applies its own per-clip same-source check.
   * Null/absent = the timeline renders exactly as before beats existed.
   */
  beatMarkers?: PosterBeatMarkers | null;
  /**
   * Music-driven beat instants in absolute timeline ms (GAP-EDT-07
   * timeline half). Passed straight to `TimelineTrack`, which adds them
   * as live trim detents on every clip. Null/absent = unchanged.
   */
  musicBeatTimelineMs?: readonly number[] | null;
  /**
   * Beat-synced auto cut (G4 residual): splits the plan's eligible clips
   * as one history entry. The affordance renders only when the planner
   * currently yields cuts (`autoCutBeatCount > 0`) — same computation the
   * handler runs, so a visible button never no-ops.
   */
  autoCutBeatCount?: number;
  onAutoCutBeats?: () => void;
  haptic: Haptic;
  /** Opens a mutually-exclusive sheet (speed curve editor). */
  openSheet: (sheet: Exclude<ActiveSheet, null>) => void;
  /** Selects a canvas layer — clip id === owning media layer id. */
  selectLayer: (id: string | null) => void;
  /** Toggles `locked` on the media layer owning a clip. */
  toggleClipLock: (clipId: string) => void;
  /** Inline text editing owns the canvas until Done/cancel. */
  inlineTextEditing?: boolean;
  /** Explains why timeline context actions are currently unavailable. */
  onInlineEditBlocked?: () => void;
}

export interface PosterTimelineEmptyDockProps {
  /** Screen styles (the parent's full createStyles() object). */
  styles: PosterTimelineDockStyles;
  /** Theme colors. */
  colors: ThemeColors;
  /** Bottom safe-area inset. */
  bottomInset: number;
  onLayout?: (event: LayoutChangeEvent) => void;
  /** Haptic engine (light on the Add CTA). */
  haptic: Haptic;
  /** Opens the media asset picker. */
  setPickerMode: (mode: AssetPickerMode | null) => void;
}

export function PosterTimelineDock({
  styles,
  colors,
  bottomInset,
  maxHeight,
  onLayout,
  screenWidth,
  playbackState,
  handleTimelineOperation,
  handleUndo,
  canUndo,
  undoLabel,
  handleRedo,
  canRedo,
  redoLabel,
  handleTimelineDone,
  timelinePinchGesture,
  timelineScrollRef,
  timelineZoomScale,
  timelineScrollHandler,
  scaledTrackWidth,
  timelineContentAnimStyle,
  zoomIndicatorAnimStyle,
  timelineTotalDurationMs,
  timelineScrubMsSV,
  timelineScrollXSV,
  timelineClips,
  clipPageIndices,
  clipTransitionIds,
  clipTransitionWindowsMs,
  timelineOverlays,
  selectedClip,
  selectedClipId,
  selectedOverlayId,
  setSelectedClipId,
  setSelectedOverlayId,
  activePageIndex,
  setActivePageIndex,
  handleTimelineTransitionTap,
  hasAudioContent,
  audioUri,
  beatMarkers,
  musicBeatTimelineMs,
  autoCutBeatCount = 0,
  onAutoCutBeats,
  haptic,
  openSheet,
  selectLayer,
  toggleClipLock,
  inlineTextEditing = false,
  onInlineEditBlocked,
}: PosterTimelineDockProps) {
  const { t } = useAppTranslation('creator');

  // Waveform-lane beat positions (GAP-EDT-07), normalized 0..1 over the
  // analyzed window — the same full-file span the lane's bars cover, so a
  // tick lands on the audio it describes. The binding check is deliberate:
  // markers may only annotate the lane drawing THAT source, never any
  // lane. Stable identity while `beatMarkers` is stable keeps the memo'd
  // lane from re-rendering.
  const beatMarkerPositions = React.useMemo(() => {
    if (
      !beatMarkers
      || !audioUri
      || beatMarkers.sourceUri !== audioUri
      || beatMarkers.markersMs.length === 0
      || !(beatMarkers.durationMs > 0)
    ) {
      return undefined;
    }
    return beatMarkers.markersMs.map((m) => m / beatMarkers.durationMs);
  }, [beatMarkers, audioUri]);

  return (
    <View
      style={[
        styles.timelineContainer,
        { bottom: bottomInset, maxHeight },
      ]}
      onLayout={onLayout}
    >
      {/* Translucent scrim dock — media stays visible behind the timeline;
          the themed `surface` fill used to cut a solid band across the
          canvas. Hairline edge comes from ScrimChrome via the container. */}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.mediaOverlayScrim }]} />
      {/* ── Playback bar ── */}
      <View style={styles.timelinePlaybackBar}>
        <AnimatedPressable
          onPress={() => {
            handleTimelineOperation(
              playbackState.isPlaying ? { type: 'pause' } : { type: 'play' },
            );
          }}
          style={styles.timelinePlayBtn}
          accessibilityLabel={playbackState.isPlaying ? t('composer.timelinePause') : t('composer.timelinePlay')}
          accessibilityHint={t('composer.playbackHint')}
          hitSlop={HitSlop.around(Control.chrome)}
        >
          <AppIcon
            concept={playbackState.isPlaying ? 'pause' : 'play'}
            variant="filled"
            size="standard"
            color={EditorCanvas}
            decorative
          />
        </AnimatedPressable>

        <Text style={styles.timelineTimecode}>
          {formatTimecode(playbackState.currentTimeMs)} / {formatTimecode(timelineTotalDurationMs)}
        </Text>

        <View style={styles.timelinePlaybackSpacer} />

        <AnimatedPressable
          onPress={handleUndo}
          disabled={!canUndo}
          style={[styles.timelineUndoRedoBtn, { opacity: canUndo ? 1 : 0.3 }]}
          accessibilityLabel={t('composer.undo')}
          accessibilityHint={undoLabel ? t('composer.undoNamed', { label: undoLabel }) : t('composer.undoHint')}
          accessibilityRole="button"
          accessibilityState={{ disabled: !canUndo }}
          hitSlop={HitSlop.around(Control.chromeCompact)}
        >
          <CreatorGlyph name="undo" size={IconGrammar.metadata} color={colors.scrimTextPrimary} strokeWidth={IONICONS_MATCH_STROKE} />
        </AnimatedPressable>
        <AnimatedPressable
          onPress={handleRedo}
          disabled={!canRedo}
          style={[styles.timelineUndoRedoBtn, { opacity: canRedo ? 1 : 0.3 }]}
          accessibilityLabel={t('composer.redo')}
          accessibilityHint={redoLabel ? t('composer.redoNamed', { label: redoLabel }) : t('composer.redoHint')}
          accessibilityRole="button"
          accessibilityState={{ disabled: !canRedo }}
          hitSlop={HitSlop.around(Control.chromeCompact)}
        >
          <CreatorGlyph name="redo" size={IconGrammar.metadata} color={colors.scrimTextPrimary} strokeWidth={IONICONS_MATCH_STROKE} />
        </AnimatedPressable>

        {/* Auto cut on beat — only when the planner yields splits.
            Sits before Done: a sequence-level action, not clip chrome. */}
        {onAutoCutBeats && autoCutBeatCount > 0 && (
          <AnimatedPressable
            onPress={() => {
              haptic.medium();
              onAutoCutBeats();
            }}
            style={styles.timelineAutoCutBtn}
            accessibilityLabel={t('composer.autoCut')}
            accessibilityHint={t('composer.autoCutHint')}
            accessibilityRole="button"
            hitSlop={HitSlop.around(Control.row)}
          >
            <Text style={[styles.timelineAutoCutText, { color: colors.scrimTextPrimary }]}>
              {t('composer.autoCut')}
            </Text>
          </AnimatedPressable>
        )}

        {/* Done — collapses the timeline, returns to canvas tools */}
        <AnimatedPressable
          onPress={handleTimelineDone}
          style={styles.timelineDoneBtn}
          accessibilityLabel={t('common:buttons.done')}
          accessibilityHint={t('composer.collapseTimelineHint')}
          
        >
          <Text style={[styles.timelineDoneText, { color: colors.brand }]}>{t('common:buttons.done')}</Text>
        </AnimatedPressable>
      </View>

      <ScrollView nestedScrollEnabled style={dockContentStyle.scroll}>
      {/* ── Pinch-to-zoom + horizontally scrollable tracks ──────────
          A GestureDetector (Pinch) wraps a horizontal ScrollView. All
          tracks share the same scaledTrackWidth so clip, ruler, overlay,
          waveform and playhead scale together. During the pinch an
          animated scaleX (left-anchored via transformOrigin) previews
          the zoom on the UI thread; on gesture end the scale commits to
          state and the real layout takes over. Pinch (2 fingers) and
          horizontal scroll (1 finger) coexist naturally. */}
      <GestureDetector gesture={timelinePinchGesture}>
        <View style={styles.timelineScrollWrap}>
          <Reanimated.ScrollView
            ref={timelineScrollRef}
            horizontal
            nestedScrollEnabled
            showsHorizontalScrollIndicator={false}
            scrollEnabled={timelineZoomScale > 1}
            onScroll={timelineScrollHandler}
            scrollEventThrottle={16}
            contentContainerStyle={{ width: scaledTrackWidth }}
            style={styles.timelineScroll}
          >
            <Reanimated.View
              style={[
                styles.timelineContent,
                { width: scaledTrackWidth, transformOrigin: '0% 0%' },
                timelineContentAnimStyle,
              ]}
            >
              {/* ── Time ruler (above the clip track) ── */}
              <TimelineRuler
                totalDurationMs={timelineTotalDurationMs}
                trackWidth={scaledTrackWidth}
                onSeek={(ms) => handleTimelineOperation({ type: 'seek', ms })}
                scrubMsSV={timelineScrubMsSV}
              />

              {/* ── Clip track ── */}
              <TimelineTrack
                clips={timelineClips}
                selectedClipId={selectedClipId}
                playheadMs={playbackState.currentTimeMs}
                totalDurationMs={timelineTotalDurationMs}
                beatMarkers={beatMarkers}
                musicBeatTimelineMs={musicBeatTimelineMs}
                scrubMsSV={timelineScrubMsSV}
                onSelectClip={(id) => {
                  runTimelineContextAction(inlineTextEditing, () => {
                    setSelectedClipId(id);
                    setSelectedOverlayId(null);
                    // Sync activePageIndex to the clip's owning page so
                    // subsequent mutations target the right page.
                    const clipIdx = timelineClips.findIndex((c) => c.id === id);
                    if (clipIdx >= 0 && clipPageIndices[clipIdx] !== activePageIndex) {
                      setActivePageIndex(clipPageIndices[clipIdx]);
                    }
                  }, onInlineEditBlocked);
                }}
                onTrimClip={(clipId, edge, deltaMs, snapped) =>
                  handleTimelineOperation({ type: 'trim', clipId, edge, deltaMs, snapped })
                }
                onSlipClip={(clipId, deltaMs) =>
                  handleTimelineOperation({ type: 'slip', clipId, deltaMs })
                }
                transitionIds={clipTransitionIds}
                transitionWindowsMs={clipTransitionWindowsMs}
                onSelectTransition={handleTimelineTransitionTap}
                edgeScroll={{ scrollRef: timelineScrollRef, scrollXSV: timelineScrollXSV, viewportWidth: screenWidth }}
                onReorderClip={(clipId, translationX) => {
                  // Resolve the drop index against CUMULATIVE clip
                  // boundaries — clip widths are proportional to duration,
                  // so dividing by the dragged clip's own width miscounts
                  // across variable-width clips. The dragged clip's center
                  // is placed at (its start edge + translation); the target
                  // slot is whichever clip boundary range contains it.
                  const fromIndex = timelineClips.findIndex((c) => c.id === clipId);
                  if (fromIndex < 0) return;
                  const pxPerMs = scaledTrackWidth > 0 && timelineTotalDurationMs > 0
                    ? scaledTrackWidth / timelineTotalDurationMs
                    : 0;
                  // Drawn footprint = solo runway + blend-out tail:
                  // duration minus the clip's LEADING boundary window —
                  // the same widths TimelineTrack draws (displayMsOf +
                  // the CLIP_GAP trailing margin it subtracts per clip).
                  const clipGap = Space.xxs;
                  const widthOf = (i: number) =>
                    Math.max(24,
                      Math.max(1, timelineClips[i].durationMs - (clipTransitionWindowsMs?.[i - 1] ?? 0)) * pxPerMs - clipGap);
                  const footprintOf = (i: number) => widthOf(i) + clipGap;
                  let startEdge = 0;
                  for (let i = 0; i < fromIndex; i++) startEdge += footprintOf(i);
                  const droppedCenter = startEdge + widthOf(fromIndex) / 2 + translationX;
                  let acc = 0;
                  let toIndex = timelineClips.length - 1;
                  for (let i = 0; i < timelineClips.length; i++) {
                    acc += footprintOf(i);
                    if (droppedCenter < acc) { toIndex = i; break; }
                  }
                  toIndex = Math.max(0, Math.min(timelineClips.length - 1, toIndex));
                  if (toIndex !== fromIndex) {
                    handleTimelineOperation({ type: 'reorder', fromIndex, toIndex });
                  }
                }}
              />

              {/* ── Overlay track (if overlays exist) ── */}
              {timelineOverlays.length > 0 && (
                <View style={styles.timelineOverlayWrap}>
                  <OverlayTrack
                    overlays={timelineOverlays}
                    totalDurationMs={timelineTotalDurationMs}
                    trackWidth={scaledTrackWidth}
                    selectedId={selectedOverlayId}
                    onSelect={(id) => { setSelectedOverlayId(id); setSelectedClipId(null); }}
                    onMove={(id, timeRange) =>
                      handleTimelineOperation({ type: 'moveOverlay', overlayId: id, timeRange })
                    }
                  />
                </View>
              )}

              {/* ── Waveform track (audio present) ── */}
              {hasAudioContent && (
                <View style={styles.timelineWaveformWrap}>
                  <WaveformTrack
                    trackWidth={scaledTrackWidth}
                    color={colors.brand}
                    audioUri={audioUri}
                    beatMarkerPositions={beatMarkerPositions}
                  />
                </View>
              )}
            </Reanimated.View>
          </Reanimated.ScrollView>

          {/* ── Zoom indicator — fades in on pinch, out after release ── */}
          <Reanimated.View
            style={[styles.timelineZoomIndicatorWrap, zoomIndicatorAnimStyle]}
            pointerEvents="none"
          >
            <Text style={[styles.timelineZoomIndicator, { color: colors.scrimTextSecondary }]}>
              {`${timelineZoomScale.toFixed(1)}x`}
            </Text>
          </Reanimated.View>
        </View>
      </GestureDetector>

      {/* ── Timeline toolbar (clip selected) ── */}
      {selectedClip && (
        <TimelineToolbar
          selectedClip={selectedClip}
          isPlaying={playbackState.isPlaying}
          currentTimeMs={playbackState.currentTimeMs}
          totalDurationMs={timelineTotalDurationMs}
          onPlayPause={() => handleTimelineOperation(playbackState.isPlaying ? { type: 'pause' } : { type: 'play' })}
          onSeek={(ms) => handleTimelineOperation({ type: 'seek', ms })}
          onSplit={() => handleTimelineOperation({ type: 'split', clipId: selectedClip.id, atMs: playbackState.currentTimeMs })}
          onDuplicate={() => handleTimelineOperation({ type: 'duplicate', clipId: selectedClip.id })}
          onDelete={() => handleTimelineOperation({ type: 'delete', clipId: selectedClip.id })}
          onReplace={() => handleTimelineOperation({ type: 'replace', clipId: selectedClip.id, newAssetId: '', newUri: '' })}
          onSpeedChange={(speed) => handleTimelineOperation({ type: 'speed', clipId: selectedClip.id, speed })}
          onVolumeChange={(volume) => handleTimelineOperation({ type: 'volume', clipId: selectedClip.id, volume })}
          onOpenSpeedCurve={() => {
            runTimelineContextAction(inlineTextEditing, () => {
              haptic.light();
              const clipIdx = timelineClips.findIndex((c) => c.id === selectedClip.id);
              if (clipIdx >= 0 && clipPageIndices[clipIdx] !== activePageIndex) {
                setActivePageIndex(clipPageIndices[clipIdx]);
              }
              selectLayer(selectedClip.id);
              openSheet('speedCurve');
            }, onInlineEditBlocked);
          }}
          isLocked={!!selectedClip.locked}
          onToggleLock={() => toggleClipLock(selectedClip.id)}
        />
      )}
      </ScrollView>
    </View>
  );
}

export function PosterTimelineEmptyDock({
  styles,
  colors,
  bottomInset,
  onLayout,
  haptic,
  setPickerMode,
}: PosterTimelineEmptyDockProps) {
  const { t } = useAppTranslation('creator');
  return (
    <View style={[styles.timelineContainer, { bottom: bottomInset }]} onLayout={onLayout}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.mediaOverlayScrim }]} />
      <View style={styles.timelineEmptyRow}>
        <Text style={styles.timelineEmptyText}>{t('composer.addFirstClip')}</Text>
        <AnimatedPressable
          onPress={() => { haptic.light(); setPickerMode('media'); }}
          style={styles.timelineEmptyCta}
          accessibilityLabel={t('composer.addMedia')}
          accessibilityHint={t('composer.addMediaHint')}
          accessibilityRole="button"
        >
          <Text style={[styles.timelineEmptyCtaText, { color: colors.brand }]}>{t('composer.add')}</Text>
        </AnimatedPressable>
      </View>
    </View>
  );
}

const dockContentStyle = StyleSheet.create({
  scroll: { flexShrink: 1 },
});
