/**
 * usePosterTimeline — Timeline editing state & handlers hook for the
 * Poster composer.
 *
 * Extracted from PosterComposerScreen to separate the timeline editing
 * logic (clip/overlay derivation, timeline operation routing, speed curve
 * editing, transition tap navigation, and selection coherence) from the
 * screen's rendering orchestration.
 *
 * The hook owns:
 *   - `timelineClips` / `clipPageIndices` — the page→clip projection that
 *     maps pages with video media to PosterClip objects, tracking which
 *     page each clip originated from so transition icons can resolve the
 *     source page's transitionId.
 *   - `clipTransitionIds` — the transition preset IDs for each clip
 *     boundary (page-level transitions only).
 *   - `timelineOverlays` — the clip-anchored overlay resolution (W7-4):
 *     timed overlay layers (text, stickers, product, music, drawing)
 *     mapped to OverlayLayer objects with absolute time ranges. Overlays
 *     with a `clipId` anchor follow their owning clip on reorder.
 *   - `timelineTotalDurationMs` — sum of all clip durations (speed-adjusted).
 *   - `selectedClip` — the PosterClip matching the transient selectedClipId.
 *   - `timelineState` — the combined TimelineState snapshot (clips +
 *     overlays + playhead + total duration + isPlaying).
 *   - `handleTimelineOperation` — the single switch-based router that
 *     routes timeline operations (seek, play, pause, trim, speed, volume,
 *     split, duplicate, delete, replace, moveOverlay, reorder) to the
 *     document model via CreatorContext mutations. The clip-mutating ops
 *     are delegated to useClipOps and the track-level ops (moveOverlay,
 *     reorder) plus transition-tap navigation to useTrackOps — the lock
 *     guard and dispatch stay here.
 *   - `handleSpeedCurveChange` — commits a variable speed curve to the
 *     selected media layer (lives in useClipOps).
 *   - `handleTimelineTransitionTap` — navigates to the source page of a
 *     clip boundary and opens the transition drawer (lives in useTrackOps).
 *   - Selection coherence effect — validates selectedClipId against the
 *     current timeline clips and resets to null if the clip was deleted.
 *
 * `selectedClipId` / `setSelectedClipId` and `selectedOverlayId` /
 * `setSelectedOverlayId` are shared transient state — they are passed as
 * inputs (owned by the screen) so they remain a single source of truth
 * shared with usePosterTopBarActions and usePosterFrameNavigation.
 *
 * Pattern follows usePosterSession.ts, usePosterEffects.ts, and
 * usePosterPlayback.ts.
 */

import { useCallback, useEffect, useMemo, useRef } from 'react';

import type { CreatorDocument, CreatorLayer } from '../core/projectStore/composition';
import type { useHaptic } from '../../hooks/useHaptic';
import type { ToastType } from '../../context/ToastContext';
import type { PlaybackClock, PlaybackState, ProjectedTimeline } from '../core/playback';
import type { AssetPickerMode } from '../shared/assetPickerModes';
import type {
  PosterBeatMarkers,
  PosterClip,
  OverlayLayer,
  TimelineState,
  TimelineOperation,
} from './timeline';
import { isTimelineGestureActive } from './timeline';
import type { SpeedCurve } from '../core/projectStore/composition';
import type { ActiveSheet } from './useActiveSheet';
import { projectTimeline } from '../core/playback';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { pageStartMsById, pageSpanMs } from '../core/projectStore/composition/timelineDocOps';
import { useClipOps } from './useClipOps';
import { useTrackOps } from './useTrackOps';
import { planBeatAutoCuts } from './timeline/beatAutoCut';
import {
  mapMusicBeatsToTimelineMs,
  type MusicBeatPlacement,
} from './timeline/trimSnap';
import { useBeatGrid } from '../core/audio';
import { derivePosterAudioUri } from './composer/posterDerived';
import { resolvePlayheadPageSync } from './playheadPageSync';

// ── Types ────────────────────────────────────────────────────────────

/**
 * The haptic engine returned by useHaptic.
 */
type Haptic = ReturnType<typeof useHaptic>;

/**
 * The toast `show` function signature from ToastContext.
 */
type ShowToast = (message: string, type?: ToastType) => void;

/**
 * The mutation signature from CreatorContext.updateLayer (history-pushing).
 */
type UpdateLayerFn = (
  id: string,
  updates: Partial<CreatorLayer>,
  label?: string,
) => void;

/**
 * The commit signature from CreatorContext.commitDocument (history-pushing).
 */
type CommitDocumentFn = (doc: CreatorDocument, label: string) => void;

export interface UsePosterTimelineInput {
  /** The composition document (for the pages array and layer lookup). */
  document: CreatorDocument;
  /** Updates a layer (history-pushing). From CreatorContext. */
  updateLayer: UpdateLayerFn;
  /** Duplicates a layer. From CreatorContext. */
  duplicateLayer: (id: string) => void;
  /** Removes a layer. From CreatorContext. */
  removeLayer: (id: string) => void;
  /** Reorders pages. From CreatorContext. */
  reorderPages: (fromIndex: number, toIndex: number) => void;
  /** Adds a layer. From CreatorContext. */
  addLayer: (layer: CreatorLayer) => void;
  /** Commits a document snapshot through the history stack. From CreatorContext. */
  commitDocument: CommitDocumentFn;
  /** Haptic engine. */
  haptic: Haptic;
  /** Toast show function. */
  show: ShowToast;
  /** The PlaybackClock instance (from usePosterPlayback). */
  playbackClock: PlaybackClock;
  /** The playback state snapshot (from usePosterPlayback). */
  playbackState: PlaybackState;
  /**
   * The canonical projection already computed by usePosterPlayback for
   * the same document — passed through so the strip and playback share
   * one projection instead of each running projectTimeline on every
   * document change. Optional: when absent the hook projects
   * `document` itself.
   */
  projectedTimeline?: ProjectedTimeline;
  /** The transient selected clip id (shared state, owned by the screen). */
  selectedClipId: string | null;
  /** Setter for the transient selected clip id. */
  setSelectedClipId: (id: string | null) => void;
  /** The transient selected overlay id (shared state, owned by the screen). */
  selectedOverlayId: string | null;
  /** Setter for the transient selected overlay id. */
  setSelectedOverlayId: (id: string | null) => void;
  /** The currently selected layer (for speed curve editing). */
  selectedLayer: CreatorLayer | null;
  /** The active page index (for transition tap navigation). */
  activePageIndex: number;
  /** Resets the selected layer (from CreatorContext.selectLayer). */
  selectLayer: (id: string | null) => void;
  /** Setter for the active page index (from CreatorContext). */
  setActivePageIndex: (index: number) => void;
  /** Opens a sheet (from useActiveSheet). */
  openSheet: (sheet: Exclude<ActiveSheet, null>) => void;
  /** Setter for the editing layer (for the replace operation). */
  setEditingLayer: (layer: CreatorLayer | null) => void;
  /** Setter for the asset picker mode (for the replace operation). */
  setPickerMode: (mode: AssetPickerMode | null) => void;
  /** Active inline text edit blocks timeline navigation. */
  editingTextLayerId?: string | null;
}

export interface UsePosterTimelineResult {
  /** Pages with video media mapped to PosterClip objects. */
  timelineClips: PosterClip[];
  /** Which page each clip originated from. */
  clipPageIndices: number[];
  /**
   * The canonical timeline projection — clips carry `timelineStartMs`,
   * `durationMs`, and `pageId`, used for playhead→page sync, clip-relative
   * time derivation, and freeze/active-clip resolution on the canvas.
   */
  projectedTimeline: ReturnType<typeof projectTimeline>;
  /** Transition preset IDs for each clip boundary. */
  clipTransitionIds: (string | null)[];
  /**
   * The effective consumed window (ms) for each clip boundary — the same
   * overlap the projector folds into clip positions and the xfade chain
   * emits (0 when the boundary exports as a concat). Parallel to
   * `clipTransitionIds`; the strip subtracts each clip's leading window
   * so drawn widths sum to the folded total.
   */
  clipTransitionWindowsMs: number[];
  /** Clip-anchored overlay resolution (timed overlay layers). */
  timelineOverlays: OverlayLayer[];
  /** Sum of all clip durations (speed-adjusted). */
  timelineTotalDurationMs: number;
  /** The PosterClip matching the transient selectedClipId, or null. */
  selectedClip: PosterClip | null;
  /** The combined TimelineState snapshot. */
  timelineState: TimelineState;
  /** Routes timeline operations to the document model. */
  handleTimelineOperation: (op: TimelineOperation) => void;
  /** Commits a variable speed curve to the selected media layer. */
  handleSpeedCurveChange: (nextCurve: SpeedCurve) => void;
  /** Navigates to the source page of a clip boundary and opens transitions. */
  handleTimelineTransitionTap: (boundaryIndex: number) => void;
  /** Toggles `locked` on the media layer owning a clip (any page). */
  toggleClipLock: (clipId: string) => void;
  /**
   * Beat-synced auto cut (G4 residual): splits every eligible clip at the
   * analyzed beat grid as ONE history entry. No-op + info toast when the
   * plan is empty.
   */
  handleAutoCutBeats: () => void;
  /**
   * Number of splits `handleAutoCutBeats` would apply right now — the
   * dock shows its affordance only when this is > 0. Derived from the
   * same planner the handler runs, so visibility and outcome agree.
   */
  autoCutBeatCount: number;
  /**
   * Beat markers for the document's derived audio source (GAP-EDT-07), or
   * null when there is no analyzable source or the analysis declined
   * (§11 — a declined analysis renders nothing). Derived edit-time data:
   * derived from the same audio the waveform lane draws, never stored in
   * the document. Consumers must honour the `sourceUri` binding when
   * applying it to a clip.
   */
  beatMarkers: PosterBeatMarkers | null;
  /**
   * Music-driven beat instants in ABSOLUTE timeline ms (GAP-EDT-07
   * timeline half): `beatMarkers` mapped through the placed music layer's
   * geometry, with beats outside the track's audible window dropped. Null
   * when the analyzed audio is not a placed music track (the same-source
   * path already covers a clip's own audio) or no grid exists. Consumers
   * apply it to ANY clip — the instants are timeline-space, not source-
   * space, so no same-source rule binds them.
   */
  musicBeatTimelineMs: number[] | null;
}

// ── Hook ─────────────────────────────────────────────────────────────

export function usePosterTimeline({
  document,
  removeLayer,
  reorderPages,
  commitDocument,
  haptic,
  show,
  playbackClock,
  playbackState,
  projectedTimeline: projectedTimelineInput,
  selectedClipId,
  setSelectedClipId,
  selectedLayer,
  activePageIndex,
  selectLayer,
  setActivePageIndex,
  openSheet,
  setEditingLayer,
  setPickerMode,
  editingTextLayerId = null,
}: UsePosterTimelineInput): UsePosterTimelineResult {
  const { t } = useAppTranslation('creator');
  // ── Timeline clips + page-index mapping ────────────────────────────
  // The editor timeline is derived from the canonical TimelineProjector —
  // the same projection the playback clock consumes — so clip order,
  // first-media-per-page semantics, speed-curve durations, freeze frames
  // and reverse flags can never drift between the strip and playback.
  // clipPageIndices maps each clip back to its page so transition icons
  // resolve the source page's transitionId.
  const { timelineClips, clipPageIndices, projectedTimeline } = useMemo<{
    timelineClips: PosterClip[];
    clipPageIndices: number[];
    projectedTimeline: ReturnType<typeof projectTimeline>;
  }>(() => {
    // Prefer the caller's projection (usePosterPlayback already runs
    // projectTimeline on this same document) — one canonical projection
    // per document change instead of two independent runs that could
    // only ever agree because the function is pure.
    const projected = projectedTimelineInput ?? projectTimeline(document);
    const pageIndexById = new Map(
      document.pages.map((p, i) => [p.id, i] as const),
    );
    // Lock state lives on the media layer (canvas enforces it on layer
    // gestures); carry it onto the clip so timeline ops can enforce the
    // same invariant.
    const lockedByLayerId = new Map(
      document.pages.flatMap((p) => p.layers).map((l) => [l.id, l.locked] as const),
    );
    const clips: PosterClip[] = projected.clips.map((pc) => ({
      id: pc.layerId,
      assetId: pc.assetId,
      sourceUri: pc.sourceUri,
      mediaType: pc.mediaType,
      trimStartMs: pc.sourceStartMs,
      trimEndMs: pc.sourceEndMs,
      sourceDurationMs: pc.sourceDurationMs,
      speed: pc.speed,
      speedCurve: pc.speedCurve,
      volume: pc.volume,
      thumbnailUri: pc.thumbnailUri,
      durationMs: pc.durationMs,
      timelineStartMs: pc.timelineStartMs,
      reversed: pc.reversed,
      freezeFrameMs: pc.freezeFrameMs,
      locked: lockedByLayerId.get(pc.layerId) ?? false,
    }));
    const pageIndices = projected.clips.map(
      (pc) => pageIndexById.get(pc.pageId) ?? 0,
    );
    return { timelineClips: clips, clipPageIndices: pageIndices, projectedTimeline: projected };
  }, [document, projectedTimelineInput]);

  // ── Selection coherence ────────────────────────────────────────────
  // Validate selectedClipId against the current timeline clips. If the
  // selected clip was deleted, replaced, or otherwise removed from the
  // timeline, reset selection to null so subsequent edits don't target a
  // non-existent clip. This is the safety net for split/replace/delete
  // operations that change clip ids.
  useEffect(() => {
    if (selectedClipId && !timelineClips.some((c) => c.id === selectedClipId)) {
      setSelectedClipId(null);
    }
  }, [selectedClipId, timelineClips, setSelectedClipId]);

  // ── Preview-follows-playhead (CapCut/Edits grammar) ────────────────
  // currentTimeMs only changes via playback-clock ticks or an explicit
  // timeline seek — so whenever it lands inside a different clip, the
  // active page follows. The canvas and every page-scoped mutation then
  // always target what the user sees. The ref gate is essential: doc
  // edits re-run this effect without a playhead move and must not yank
  // the user back to the playhead's page mid-edit.
  const lastSyncTRef = useRef(playbackState.currentTimeMs);
  useEffect(() => {
    const t = playbackState.currentTimeMs;
    const syncDecision = resolvePlayheadPageSync(t, lastSyncTRef.current, editingTextLayerId);
    if (!syncDecision.shouldSync) return;
    lastSyncTRef.current = syncDecision.nextSyncedTimeMs;
    const clip = projectedTimeline.clips.find(
      (c) => t >= c.timelineStartMs && t < c.timelineStartMs + c.durationMs,
    );
    if (!clip) return;
    const pageIndex = document.pages.findIndex((p) => p.id === clip.pageId);
    if (pageIndex >= 0 && pageIndex !== activePageIndex) {
      setActivePageIndex(pageIndex);
    }
  }, [playbackState.currentTimeMs, projectedTimeline, document.pages, activePageIndex, setActivePageIndex, editingTextLayerId]);

  // ── Transition preset IDs for each clip boundary ───────────────────
  // Length = clips.length - 1. Index i is the transition between clip[i]
  // and clip[i+1], sourced from the source page of clip[i]
  // (page.transitionId). null means no transition is set — the timeline
  // renders a subtle "+" icon there. Only page-level transitions (where
  // clip[i+1] is on a later page) are surfaced; within-page clip cuts
  // have no page-level transition.
  const clipTransitionIds = useMemo<(string | null)[]>(() => {
    if (clipPageIndices.length < 2) return [];
    const result: (string | null)[] = [];
    for (let i = 0; i < clipPageIndices.length - 1; i++) {
      const srcPageIdx = clipPageIndices[i];
      const nextPageIdx = clipPageIndices[i + 1];
      if (nextPageIdx > srcPageIdx && srcPageIdx < document.pages.length) {
        result.push(document.pages[srcPageIdx].transitionId ?? null);
      } else {
        result.push(null);
      }
    }
    return result;
  }, [clipPageIndices, document.pages]);

  // ── Canonical page windows ─────────────────────────────────────────
  // Each page's folded start + span, computed by TimelineDocOps'
  // pageStartMsById/pageSpanMs — which delegate to the projector's own
  // span math — so every strip consumer below shares the single
  // boundary model instead of re-folding the pages array inline.
  const pageWindowsMs = useMemo(() => {
    const starts = pageStartMsById(document);
    return document.pages.map((p) => {
      const startMs = starts.get(p.id) ?? 0;
      return { startMs, spanMs: pageSpanMs(p) };
    });
  }, [document]);

  // Effective consumed window per clip boundary — the literal overlap
  // between the two clips' folded spans (src end − next start). For
  // adjacent pages this is the boundary's effective transition window;
  // when media-less pages sit between two clips their spans keep the
  // clips apart and the overlap reads 0 — the honest answer either way.
  const clipTransitionWindowsMs = useMemo<number[]>(() => {
    if (clipPageIndices.length < 2) return [];
    const result: number[] = [];
    for (let i = 0; i < clipPageIndices.length - 1; i++) {
      const src = pageWindowsMs[clipPageIndices[i]];
      const next = pageWindowsMs[clipPageIndices[i + 1]];
      const srcEnd = src ? src.startMs + src.spanMs : 0;
      const nextStart = next?.startMs ?? 0;
      result.push(Math.max(0, srcEnd - nextStart));
    }
    return result;
  }, [clipPageIndices, pageWindowsMs]);

  // ── Timeline overlays (clip-anchored overlay resolution, W7-4) ──────
  // Overlay offsets are rebased onto the canonical projection: clip start
  // positions come from ProjectedClip.timelineStartMs and each page's
  // timeline footprint is its projected clip duration (or the authored
  // page duration for media-less pages) — identical to the accumulation
  // the playback projector performs. Previously the offsets used raw
  // page.durationMs, so overlay positions drifted from playback whenever
  // a clip's speed or speed curve changed its projected duration.
  const timelineOverlays = useMemo<OverlayLayer[]>(() => {
    const overlays: OverlayLayer[] = [];
    // clip-id → projected absolute start/duration, for clipId anchors.
    const clipStartMsById = new Map<string, number>();
    const clipDurationMsById = new Map<string, number>();
    for (const c of projectedTimeline.clips) {
      clipStartMsById.set(c.layerId, c.timelineStartMs);
      clipDurationMsById.set(c.layerId, c.durationMs);
    }
    // Page start offsets + spans come from the canonical fold
    // (pageWindowsMs — the projector's own boundary model), so overlay
    // bases can never drift from clip positions or the exported
    // sequence. Previously this memo re-folded document.pages inline —
    // a third copy of the same accumulation.
    const pageWindowById = new Map<string, { startMs: number; spanMs: number }>();
    document.pages.forEach((p, i) => {
      const w = pageWindowsMs[i];
      if (w) pageWindowById.set(p.id, w);
    });
    for (const p of document.pages) {
      const win = pageWindowById.get(p.id);
      const pageStart = win?.startMs ?? 0;
      const pageSpan = win?.spanMs ?? 0;
      for (const layer of p.layers) {
        if (layer.type === 'media') continue;
        let overlayType: OverlayLayer['type'] | null = null;
        let label = '';
        if (layer.type === 'text') {
          overlayType = 'text';
          label = layer.payload.text ?? t('poster.timeline.kindText');
        } else if (layer.type === 'decorative') {
          overlayType = 'sticker';
          label = t('poster.timeline.kindSticker');
        } else if (layer.type === 'product') {
          overlayType = 'product';
          label = layer.payload.snapshotTitle ?? t('poster.timeline.kindListing');
        } else if (layer.type === 'music') {
          overlayType = 'music';
          label = layer.payload.trackName ?? t('poster.timeline.kindMusic');
        } else if (layer.type === 'draw') {
          overlayType = 'drawing';
          label = t('poster.timeline.kindDrawing');
        }
        if (overlayType) {
          const stored = layer.timeRange;
          // If the overlay has a clipId anchor, resolve its default range
          // against the clip's projected absolute start. This makes the
          // overlay follow the clip on reorder — the clip moves, the
          // overlay moves.
          const anchorClipId = layer.clipId;
          const clipStart = anchorClipId ? clipStartMsById.get(anchorClipId) : undefined;
          if (anchorClipId && clipStart == null) {
            // Orphaned anchor — the clip was deleted, split, or moved to
            // another page. The overlay falls back to page-level timing.
            // Do NOT clear clipId automatically: the user might undo the
            // clip deletion, which would re-anchor the overlay.
            console.warn(
              `[usePosterTimeline] Overlay layer '${layer.id}' has orphaned clipId '${anchorClipId}' — falling back to page-level timing.`,
            );
          }
          const baseOffset = clipStart ?? pageStart;
          const baseDuration = clipStart != null
            ? (clipDurationMsById.get(anchorClipId!) ?? pageSpan)
            : pageSpan;
          const startMs = stored?.startMs ?? baseOffset;
          const endMs = stored?.endMs ?? (baseOffset + baseDuration);
          overlays.push({
            id: layer.id,
            type: overlayType,
            timeRange: { startMs, endMs },
            label,
          });
        }
      }
    }
    return overlays;
  }, [document.pages, projectedTimeline, pageWindowsMs, t]);

  // The strip's total duration IS the projected timeline duration — the
  // playhead, strip widths, and playback clock all share one length.
  const timelineTotalDurationMs = projectedTimeline.totalDurationMs;

  // ── Combined TimelineState snapshot ────────────────────────────────
  const timelineState: TimelineState = useMemo(
    () => ({
      clips: timelineClips,
      overlays: timelineOverlays,
      playheadMs: playbackState.currentTimeMs,
      totalDurationMs: timelineTotalDurationMs,
      isPlaying: playbackState.isPlaying,
    }),
    [timelineClips, timelineOverlays, playbackState.currentTimeMs, timelineTotalDurationMs, playbackState.isPlaying],
  );

  const selectedClip = useMemo(
    () => timelineClips.find((c) => c.id === selectedClipId) ?? null,
    [timelineClips, selectedClipId],
  );

  // ── Beat markers (GAP-EDT-07) ──────────────────────────────────────
  // The analyzed source is the document's derived audio (the same
  // derivation the waveform lane uses — one helper, one answer): a music
  // layer's preview when present, else the first video's own audio. The
  // grid is derived edit-time analysis: it is passed to useClipOps for
  // same-source trim snapping and returned for the lane's marker ticks,
  // and nothing about it enters the document. A grid that declined
  // (no-clear-tempo / silent / synthetic source) becomes null — the
  // timeline behaves exactly as it did before this feature existed.
  const analyzedAudioUri = useMemo(() => derivePosterAudioUri(document), [document]);
  const { grid: beatGrid } = useBeatGrid(analyzedAudioUri);
  const beatMarkers: PosterBeatMarkers | null = useMemo(() => {
    if (
      !analyzedAudioUri
      || !beatGrid
      || beatGrid.status !== 'ok'
      || beatGrid.markersMs.length === 0
      || !(beatGrid.durationMs > 0)
    ) {
      return null;
    }
    return {
      sourceUri: analyzedAudioUri,
      durationMs: beatGrid.durationMs,
      markersMs: beatGrid.markersMs,
    };
  }, [analyzedAudioUri, beatGrid]);

  // ── Music-driven beat snap (GAP-EDT-07 timeline half) ───────────────
  // When the analyzed audio is a PLACED music layer's preview, its source-
  // time beats map to absolute timeline ms through the layer's own
  // geometry (timeRange start + trimStartMs source offset), so a video
  // clip's trim can snap to the music's beat instead of only to its own
  // audio. A music layer without a usable timeRange, or analyzed audio
  // that is a video's own sound, yields null — the same-source path in
  // useClipOps/TimelineTrack stays the only snap in that case.
  const musicBeatTimelineMs = useMemo<number[] | null>(() => {
    if (!beatMarkers || beatMarkers.markersMs.length === 0) return null;
    let placement: MusicBeatPlacement | null = null;
    for (const p of document.pages) {
      for (const l of p.layers) {
        if (l.type !== 'music' || l.payload.previewUrl !== beatMarkers.sourceUri) continue;
        const range = l.timeRange ?? l.payload.timeRange;
        const startTimelineMs = range?.startMs;
        if (!Number.isFinite(startTimelineMs)) continue; // unplaced music — not a snap source
        placement = {
          startTimelineMs: startTimelineMs as number,
          endTimelineMs: Number.isFinite(range?.endMs) ? (range?.endMs as number) : null,
          sourceStartMs: Number.isFinite(l.payload.trimStartMs)
            ? (l.payload.trimStartMs as number)
            : 0,
        };
        break;
      }
      if (placement) break;
    }
    if (!placement) return null;
    const mapped = mapMusicBeatsToTimelineMs(beatMarkers.markersMs, placement);
    return mapped.length > 0 ? mapped : null;
  }, [document, beatMarkers]);

  // ── Clip operation handlers (useClipOps) ───────────────────────────
  // Clip-mutating ops resolve the clip's owning page via clipPageIndices
  // and commit through updateLayerInPage + commitDocument. Duration-
  // affecting ops reflow absolute overlay time ranges before commit.
  const {
    handleTrim,
    handleSlip,
    handleSpeed,
    handleVolume,
    handleSplit,
    handleDuplicate,
    handleDelete,
    handleReplace,
    handleSpeedCurveChange,
    toggleClipLock,
    handleAutoCutBeats,
  } = useClipOps({
    document,
    timelineClips,
    clipPageIndices,
    playbackState,
    commitDocument,
    removeLayer,
    haptic,
    show,
    activePageIndex,
    setActivePageIndex,
    setSelectedClipId,
    setEditingLayer,
    setPickerMode,
    selectedLayer,
    beatMarkers,
    musicBeatTimelineMs,
    editingTextLayerId,
  });

  // Auto-cut availability — same planner the handler runs, memoized on
  // the two inputs that can change the plan. Marker arrays are capped
  // (BEAT_MAX_MARKERS) and pages ≤ 10, so this stays cheap per render.
  const autoCutBeatCount = useMemo(
    () => planBeatAutoCuts(document, beatMarkers).cuts.length,
    [document, beatMarkers],
  );

  // ── Track-level handlers (useTrackOps) ─────────────────────────────
  // Overlay moves, clip reorder, and transition-icon tap navigation —
  // ops that act across the timeline track rather than mutating one
  // clip's media layer.
  const {
    handleMoveOverlay,
    handleReorder,
    handleTimelineTransitionTap,
  } = useTrackOps({
    document,
    clipPageIndices,
    playbackClock,
    commitDocument,
    reorderPages,
    haptic,
    activePageIndex,
    selectLayer,
    setActivePageIndex,
    openSheet,
    editingTextLayerId,
  });

  // ── Timeline operation handler ─────────────────────────────────────
  // Routes timeline operations to the document model. Clip-mutating ops
  // delegate to useClipOps handlers; track-level ops to useTrackOps.
  const handleTimelineOperation = useCallback(
    (op: TimelineOperation) => {
      // Clip-lock parity (Instagram Edits): a locked clip rejects every
      // mutating op. Canvas gestures already honor `layer.locked`; without
      // this guard the same clip could still be trimmed, split, deleted or
      // reordered through the timeline. Reorder resolves the moved clip via
      // fromIndex; moveOverlay resolves the overlay layer directly.
      const lockTargetIds: (string | undefined)[] =
        'clipId' in op ? [op.clipId] :
        // Reorder displaces both endpoint clips — check both.
        op.type === 'reorder' ? [timelineClips[op.fromIndex]?.id, timelineClips[op.toIndex]?.id] :
        op.type === 'moveOverlay' ? [op.overlayId] : [];
      if (lockTargetIds.length > 0) {
        const targetLocked = lockTargetIds.some((id) =>
          id != null && document.pages.some((p) => p.layers.some((l) => l.id === id && l.locked)));
        if (targetLocked) {
          haptic.error();
          show(t('poster.timeline.clipLocked'), 'info');
          return;
        }
      }
      switch (op.type) {
        case 'seek':
          // Mid-gesture veto (Snap's "no-op due to mid-dragging"): a
          // play/seek arriving while a trim, slip, reorder, scrub or
          // overlay drag is active would fight the gesture's own state —
          // drop it, matching TimelineToolbar's veto at the press site.
          if (isTimelineGestureActive()) break;
          playbackClock.seek(op.ms);
          break;
        case 'play':
          if (isTimelineGestureActive()) break;
          playbackClock.play();
          haptic.light();
          break;
        case 'pause':
          if (isTimelineGestureActive()) break;
          playbackClock.pause();
          haptic.light();
          break;
        case 'trim':
          handleTrim(op);
          break;
        case 'slip':
          handleSlip(op);
          break;
        case 'speed':
          handleSpeed(op);
          break;
        case 'volume':
          handleVolume(op);
          break;
        case 'split':
          handleSplit(op);
          break;
        case 'duplicate':
          handleDuplicate(op);
          break;
        case 'delete':
          handleDelete(op);
          break;
        case 'replace':
          handleReplace(op);
          break;
        case 'moveOverlay':
          handleMoveOverlay(op);
          break;
        case 'reorder':
          handleReorder(op);
          break;
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [timelineClips, document, haptic, show, playbackClock, handleTrim, handleSlip, handleSpeed, handleVolume, handleSplit, handleDuplicate, handleDelete, handleReplace, handleMoveOverlay, handleReorder, t],
  );

  return {
    timelineClips,
    clipPageIndices,
    projectedTimeline,
    clipTransitionIds,
    clipTransitionWindowsMs,
    timelineOverlays,
    timelineTotalDurationMs,
    selectedClip,
    timelineState,
    handleTimelineOperation,
    handleSpeedCurveChange,
    handleTimelineTransitionTap,
    toggleClipLock,
    handleAutoCutBeats,
    autoCutBeatCount,
    beatMarkers,
    musicBeatTimelineMs,
  };
}
