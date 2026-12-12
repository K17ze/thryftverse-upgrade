/**
 * useClipOps — clip-level timeline operation handlers for the Poster
 * composer.
 *
 * Extracted from usePosterTimeline's handleTimelineOperation switch (pure
 * move — no behavior change). Every handler resolves the clip's OWNING
 * page via clipPageIndices and commits through updateLayerInPage +
 * commitDocument as a single history entry, because updateLayer targets
 * activePageIndex — which may point at the playhead's page rather than
 * the selected clip's page during playback-follow.
 *
 * Duration-affecting ops (trim, speed, speed curve, duplicate, delete)
 * run reflowOverlayTimeRanges(document, nextDoc) before commit so the
 * absolute overlay time ranges on later pages shift with the new spans.
 * Slip and volume do not change wall-clock duration → no reflow. Split
 * performs its own page surgery inside splitPageClip as one commit.
 */

import { useCallback } from 'react';

import type { CreatorDocument, CreatorLayer } from '../core/projectStore/composition';
import { updateLayerInPage } from '../core/projectStore/composition';
import type { useHaptic } from '../../hooks/useHaptic';
import type { ToastType } from '../../context/ToastContext';
import type { PlaybackState } from '../core/playback';
import type { HistoryCoalescing } from '../core/projectStore/history';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { AssetPickerMode } from '../shared/assetPickerModes';
import type { PosterBeatMarkers, PosterClip, TimelineOperation } from './timeline';
import { averageSpeed } from '../../../modules/thryft-media-export/src/speedCurve';
import type { SpeedCurve } from '../core/projectStore/composition';
import {
  trimClipStart,
  trimClipEnd,
  slipClip,
  setClipSpeed,
  setClipVolume,
} from './timeline/TimelineOperations';
import {
  splitPageClip,
  duplicateClipPage,
  deleteClipPage,
  reflowOverlayTimeRanges,
  retimePageOverlays,
} from '../core/projectStore/composition/timelineDocOps';
import { nearestBeatSourceMs, nearestTimelineBeatMs } from './timeline/trimSnap';
import { planBeatAutoCuts } from './timeline/beatAutoCut';
import { quantizeCreatorTimelineDeltaMs } from '../../../../packages/domain/creatorTimelineTimebase';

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
 * The commit signature from CreatorContext.commitDocument (history-pushing).
 * `coalesce` scopes a continuous adjustment (slider drag) into one undo
 * step — omitted means a discrete action.
 */
type CommitDocumentFn = (doc: CreatorDocument, label: string, coalesce?: HistoryCoalescing) => void;

type TrimOp = Extract<TimelineOperation, { type: 'trim' }>;
type SlipOp = Extract<TimelineOperation, { type: 'slip' }>;
type SpeedOp = Extract<TimelineOperation, { type: 'speed' }>;
type VolumeOp = Extract<TimelineOperation, { type: 'volume' }>;
type SplitOp = Extract<TimelineOperation, { type: 'split' }>;
type DuplicateOp = Extract<TimelineOperation, { type: 'duplicate' }>;
type DeleteOp = Extract<TimelineOperation, { type: 'delete' }>;
type ReplaceOp = Extract<TimelineOperation, { type: 'replace' }>;

/** Minimum source-media length kept on each side of a split point —
 *  a split closer than this to either trim edge would produce a
 *  sub-perceptual sliver clip, so the gesture is rejected instead. */
const MIN_SPLIT_EDGE_MS = 100;

export interface UseClipOpsInput {
  /** The composition document (pages array + layer lookup). */
  document: CreatorDocument;
  /** Pages with video media mapped to PosterClip objects. */
  timelineClips: PosterClip[];
  /** Which page each clip originated from. */
  clipPageIndices: number[];
  /** The playback state snapshot (playhead position for trim/split). */
  playbackState: PlaybackState;
  /** Commits a document snapshot through the history stack. */
  commitDocument: CommitDocumentFn;
  /** Removes a layer. From CreatorContext. `pageIndex` targets the clip's
   *  owning page — the timeline delete must not rely on activePageIndex. */
  removeLayer: (id: string, pageIndex?: number) => void;
  /** Haptic engine. */
  haptic: Haptic;
  /** Toast show function. */
  show: ShowToast;
  /** The active page index (kept in bounds after delete). */
  activePageIndex: number;
  /** Setter for the active page index (from CreatorContext). */
  setActivePageIndex: (index: number) => void;
  /** Setter for the transient selected clip id. */
  setSelectedClipId: (id: string | null) => void;
  /** Setter for the editing layer (for the replace operation). */
  setEditingLayer: (layer: CreatorLayer | null) => void;
  /** Setter for the asset picker mode (for the replace operation). */
  setPickerMode: (mode: AssetPickerMode | null) => void;
  /** The currently selected layer (for speed curve editing). */
  selectedLayer: CreatorLayer | null;
  /**
   * Analyzed beat markers for one media source (GAP-EDT-07). A trim edge
   * of a clip sharing that `sourceUri` joins the existing snap family
   * (playhead → same-source neighbour → beat) within the same SNAP_MS
   * radius before the commit. Absent/null = today's snap behaviour exactly.
   */
  beatMarkers?: PosterBeatMarkers | null;
  /**
   * Music-driven beat instants in ABSOLUTE timeline ms (GAP-EDT-07
   * timeline half — see usePosterTimeline.musicBeatTimelineMs). A trim
   * edge joins the same snap family in timeline space: the edge's current
   * timeline position is compared against the mapped beats within the
   * same SNAP_MS radius. Runs after the same-source beat snap so a
   * clip's own audio keeps priority. Absent/null = unchanged behaviour.
   */
  musicBeatTimelineMs?: readonly number[] | null;
  /** Active inline text edits block clip deletion because it can change pages. */
  editingTextLayerId?: string | null;
}

export interface UseClipOpsResult {
  handleTrim: (op: TrimOp) => void;
  handleSlip: (op: SlipOp) => void;
  handleSpeed: (op: SpeedOp) => void;
  handleVolume: (op: VolumeOp) => void;
  handleSplit: (op: SplitOp) => void;
  handleDuplicate: (op: DuplicateOp) => void;
  handleDelete: (op: DeleteOp) => void;
  handleReplace: (op: ReplaceOp) => void;
  /** Commits a variable speed curve to the selected media layer. */
  handleSpeedCurveChange: (nextCurve: SpeedCurve) => void;
  /** Toggles `locked` on the media layer owning a clip (any page). */
  toggleClipLock: (clipId: string) => void;
  /** Splits every eligible clip on the analyzed beat grid — one history entry. */
  handleAutoCutBeats: () => void;
}

// ── Hook ─────────────────────────────────────────────────────────────

export function useClipOps({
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
  editingTextLayerId = null,
}: UseClipOpsInput): UseClipOpsResult {
  const { t } = useAppTranslation('creator');
  const handleTrim = useCallback((op: TrimOp) => {
    const clip = timelineClips.find((c) => c.id === op.clipId);
    if (!clip) return;
    // Still-image clips have no source window to trim — their display
    // duration is the page's hold time, not a trim range. The trim
    // handles are only rendered for video clips (ClipThumb gates on
    // mediaType); this guard is the safety net.
    if (clip.mediaType === 'image') return;
    const layer = document.pages
      .flatMap((p) => p.layers)
      .find((l) => l.id === op.clipId);
    if (!layer || layer.type !== 'media') return;
    // The gesture delta arrives in *timeline* ms (px→ms over the
    // clip's wall-clock duration). Source time is consumed at
    // `speed`× that rate — convert once, after snapping/quantizing
    // in timeline space. (Speed-curve clips use the average speed
    // stored on clip.speed — the same approximation the projector
    // uses for duration.)
    const speed = clip.speed > 0 ? clip.speed : 1;
    const clipIdx = timelineClips.findIndex((c) => c.id === op.clipId);
    // Read the projected start directly — summing clip durations
    // diverges whenever a media-less page with durationMs occupies
    // timeline span.
    const clipStartMs = clip.timelineStartMs ?? 0;
    const edgeStartMs = op.edge === 'end' ? clipStartMs + clip.durationMs : clipStartMs;
    // Frame-quantize the requested drag on the project fps grid.
    let timelineDeltaMs = quantizeCreatorTimelineDeltaMs(op.deltaMs, document.canvas.fps);
    const SNAP_MS = 150;
    const playheadMs = playbackState.currentTimeMs;
    // Snap the edge's timeline position to the playhead.
    if (Math.abs(edgeStartMs + timelineDeltaMs - playheadMs) < SNAP_MS) {
      timelineDeltaMs = playheadMs - edgeStartMs;
    }
    let sourceDeltaMs = timelineDeltaMs * speed;
    // Snap to adjacent clip boundaries — only meaningful when the
    // neighbor shares the same source asset (split siblings), since
    // trim values are source-time, not timeline-time.
    if (op.edge === 'start' && clipIdx > 0) {
      const prevClip = timelineClips[clipIdx - 1];
      if (prevClip.sourceUri === clip.sourceUri
        && Math.abs(clip.trimStartMs + sourceDeltaMs - prevClip.trimEndMs) < SNAP_MS) {
        sourceDeltaMs = prevClip.trimEndMs - clip.trimStartMs;
      }
    }
    if (op.edge === 'end' && clipIdx < timelineClips.length - 1) {
      const nextClip = timelineClips[clipIdx + 1];
      if (nextClip.sourceUri === clip.sourceUri
        && Math.abs(clip.trimEndMs + sourceDeltaMs - nextClip.trimStartMs) < SNAP_MS) {
        sourceDeltaMs = nextClip.trimStartMs - clip.trimEndMs;
      }
    }
    // Snap the edge's SOURCE position to the analyzed beat grid
    // (GAP-EDT-07) — same SNAP_MS radius, same strict comparison, and the
    // same same-source rule as the neighbour snap just above: markers are
    // instants in the analyzed audio's own time, so only a clip carrying
    // that audio may land on them. It runs last in the snap family: cut
    // continuity (playhead / split-sibling seams) is the structural snap
    // and outranks the musical one when both are in range.
    if (
      beatMarkers
      && beatMarkers.sourceUri === clip.sourceUri
      && beatMarkers.markersMs.length > 0
    ) {
      const edgeSourceBaseMs = op.edge === 'start' ? clip.trimStartMs : clip.trimEndMs;
      const beatMs = nearestBeatSourceMs(
        beatMarkers.markersMs, edgeSourceBaseMs + sourceDeltaMs, SNAP_MS,
      );
      if (beatMs != null) {
        sourceDeltaMs = beatMs - edgeSourceBaseMs;
      }
    }
    // Music-driven beat snap (GAP-EDT-07 timeline half) — beats belonging
    // to a PLACED music track rather than this clip's own audio. The
    // comparison happens in timeline space, where the finger moves: the
    // edge's current timeline position is edgeStartMs + sourceDelta/speed.
    // It runs after the same-source snap so the clip's own audio keeps
    // priority when both grids are in range, and cut continuity (the two
    // snaps above) still outranks both musical snaps.
    if (musicBeatTimelineMs && musicBeatTimelineMs.length > 0) {
      const edgeTimelineMs = edgeStartMs + sourceDeltaMs / speed;
      const beatTimelineMs = nearestTimelineBeatMs(
        musicBeatTimelineMs, edgeTimelineMs, SNAP_MS,
      );
      if (beatTimelineMs != null) {
        sourceDeltaMs = (beatTimelineMs - edgeStartMs) * speed;
      }
    }
    // Route through the pure timeline operation so bounds are
    // validated (MIN_TRIM floor, no negative duration) and
    // durationMs is recomputed consistently.
    const trimmedClips = op.edge === 'start'
      ? trimClipStart(timelineClips, op.clipId, sourceDeltaMs)
      : trimClipEnd(timelineClips, op.clipId, sourceDeltaMs);
    const trimmedClip = trimmedClips.find((c) => c.id === op.clipId);
    if (!trimmedClip) return;
    // Page-indexed write — updateLayer targets activePageIndex,
    // which may point at the playhead's clip rather than the
    // selected one during playback-follow. Trim also changes the
    // page's span, so reflow later pages' absolute overlay ranges.
    const trimPageIndex = clipPageIndices[clipIdx];
    if (trimPageIndex == null) return;
    const trimDoc = updateLayerInPage(document, trimPageIndex, op.clipId, {
      type: 'media',
      payload: {
        ...layer.payload,
        trimStartMs: trimmedClip.trimStartMs,
        trimEndMs: trimmedClip.trimEndMs,
      },
    });
    // Reflow shifts overlays on pages whose start moved; retime fits this
    // page's own overlays into the window the trim left behind so ranges
    // past the cut stay visible instead of falling outside the page. The
    // denormalized page.durationMs follows the new span automatically —
    // updateLayerInPage refreshes it at the write funnel (both merges
    // below are based on the updated doc, so the refresh survives them).
    const trimPageId = document.pages[trimPageIndex]?.id;
    commitDocument(
      {
        ...reflowOverlayTimeRanges(
          document,
          retimePageOverlays(document, trimDoc, trimPageId ?? '', 'fit'),
        ),
        updatedAt: new Date().toISOString(),
      },
      t('composer.history.trimClip'),
    );
  }, [timelineClips, document, clipPageIndices, playbackState.currentTimeMs, beatMarkers, musicBeatTimelineMs, commitDocument, t]);

  const handleSlip = useCallback((op: SlipOp) => {
    // Slip: shift the source window without changing the clip's
    // wall-clock duration (Premiere slip semantics). Page-aware —
    // the owning page comes from clipPageIndices, and the commit is
    // a single history entry via commitDocument (same pattern as
    // toggleClipLock).
    const clipIdx = timelineClips.findIndex((c) => c.id === op.clipId);
    if (clipIdx < 0) return;
    const clip = timelineClips[clipIdx];
    if (clip.mediaType === 'image') return;
    const slipFrameMs = 1000 / (document.canvas.fps ?? 30);
    const slippedClips = slipClip(
      timelineClips, op.clipId,
      Math.round(op.deltaMs / slipFrameMs) * slipFrameMs,
    );
    const slippedClip = slippedClips.find((c) => c.id === op.clipId);
    if (!slippedClip || slippedClip.trimStartMs === clip.trimStartMs) return;
    const pageIndex = clipPageIndices[clipIdx];
    const layer = document.pages[pageIndex]?.layers.find((l) => l.id === op.clipId);
    if (!layer || layer.type !== 'media') return;
    const doc = updateLayerInPage(document, pageIndex, op.clipId, {
      type: 'media',
      payload: {
        ...layer.payload,
        trimStartMs: slippedClip.trimStartMs,
        trimEndMs: slippedClip.trimEndMs,
      },
    });
    commitDocument({ ...doc, updatedAt: new Date().toISOString() }, t('composer.history.slipClip'));
    haptic.light();
  }, [timelineClips, document, clipPageIndices, commitDocument, haptic, t]);

  const handleSpeed = useCallback((op: SpeedOp) => {
    const layer = document.pages
      .flatMap((p) => p.layers)
      .find((l) => l.id === op.clipId);
    if (!layer || layer.type !== 'media') return;
    // Route through the pure timeline operation so the speed is
    // clamped to 0.25x–4x and durationMs is recomputed consistently.
    // setClipSpeed also clears any existing speed curve — the clip
    // becomes a constant-speed clip.
    const speedClips = setClipSpeed(timelineClips, op.clipId, op.speed);
    const speedClip = speedClips.find((c) => c.id === op.clipId);
    if (!speedClip) return;
    const speedClipIdx = timelineClips.findIndex((c) => c.id === op.clipId);
    const speedPageIndex = clipPageIndices[speedClipIdx];
    if (speedPageIndex == null) return;
    const speedDoc = updateLayerInPage(document, speedPageIndex, op.clipId, {
      type: 'media',
      payload: {
        ...layer.payload,
        speed: speedClip.speed,
        speedCurve: undefined,
      },
    });
    // Reflow shifts later pages' overlays with the moved starts; retime
    // re-scales THIS page's overlay windows against the new span so a
    // 2× speed-up doesn't strand a range authored for 10s inside a 5s
    // page. page.durationMs follows the new wall-clock length
    // automatically — updateLayerInPage refreshes it at the write funnel.
    const speedPageId = document.pages[speedPageIndex]?.id;
    commitDocument(
      {
        ...reflowOverlayTimeRanges(
          document,
          retimePageOverlays(document, speedDoc, speedPageId ?? '', 'scale'),
        ),
        updatedAt: new Date().toISOString(),
      },
      t('composer.history.changeSpeed'),
      // A slider drag is ONE edit: consecutive steps coalesce into a
      // single undo entry (the canvas gesture grammar — one drag, one
      // undo — instead of one undo per 0.25× step).
      `speed:${op.clipId}`,
    );
    haptic.light();
  }, [document, timelineClips, clipPageIndices, commitDocument, haptic, t]);

  const handleVolume = useCallback((op: VolumeOp) => {
    const layer = document.pages
      .flatMap((p) => p.layers)
      .find((l) => l.id === op.clipId);
    if (!layer || layer.type !== 'media') return;
    // Route through the pure timeline operation so the volume is
    // clamped to 0.0–1.0 before persisting. Volume does not affect
    // the clip's wall-clock duration, so durationMs is untouched.
    const volumeClips = setClipVolume(timelineClips, op.clipId, op.volume);
    const volumeClip = volumeClips.find((c) => c.id === op.clipId);
    if (!volumeClip) return;
    const volClipIdx = timelineClips.findIndex((c) => c.id === op.clipId);
    const volPageIndex = clipPageIndices[volClipIdx];
    if (volPageIndex == null) return;
    const volDoc = updateLayerInPage(document, volPageIndex, op.clipId, {
      type: 'media',
      payload: { ...layer.payload, volume: volumeClip.volume },
    });
    commitDocument(
      { ...volDoc, updatedAt: new Date().toISOString() },
      t('composer.history.changeVolume'),
      // One drag = one undo step (same grammar as the speed slider).
      `volume:${op.clipId}`,
    );
    haptic.light();
  }, [document, timelineClips, clipPageIndices, commitDocument, haptic, t]);

  const handleSplit = useCallback((op: SplitOp) => {
    if (editingTextLayerId) {
      show(t('poster.timeline.finishEditingTextSplit'), 'info');
      return;
    }
    // Split the clip under the playhead — CapCut grammar resolves
    // the target from the split position, not the selection. Fall
    // back to the selected clip when the playhead sits in a gap.
    const clip = timelineClips.find((c) =>
      op.atMs >= (c.timelineStartMs ?? 0) && op.atMs < (c.timelineStartMs ?? 0) + c.durationMs,
    ) ?? timelineClips.find((c) => c.id === op.clipId);
    if (!clip) return;
    // Only video clips carry a source window that can split.
    if (clip.mediaType === 'image') {
      show(t('poster.timeline.cannotSplitStill'), 'info');
      return;
    }

    // The clip's timeline start comes straight from the projection —
    // summing clip durations diverges when a media-less page with
    // durationMs occupies timeline span.
    const clipStartMs = clip.timelineStartMs ?? 0;

    // Quantize the split on the *timeline* frame grid (offset within
    // the clip's wall-clock duration), then map to source time —
    // speed scales source consumption, so the frame grid lives in
    // timeline space.
    const splitFrameMs = 1000 / (document.canvas.fps ?? 30);
    const offsetInClip = Math.round(
      Math.max(0, op.atMs - clipStartMs) / splitFrameMs,
    ) * splitFrameMs;
    const splitPoint = clip.trimStartMs + offsetInClip * clip.speed;

    // Clamp the split point to be safely within the trim range
    const minSplit = clip.trimStartMs + MIN_SPLIT_EDGE_MS;
    const maxSplit = clip.trimEndMs - MIN_SPLIT_EDGE_MS;
    if (splitPoint <= minSplit || splitPoint >= maxSplit) {
      haptic.error();
      show(t('poster.timeline.cannotSplitHere'), 'info');
      return;
    }

    // Find the clip's owning page index so we can target it
    // directly instead of relying on activePageIndex (which may
    // point to a different page). This is the root fix for the
    // P0 finding that split silently targeted the wrong page.
    const owningClipIdx = timelineClips.findIndex((c) => c.id === op.clipId);
    if (owningClipIdx < 0) return;
    const owningPageIndex = clipPageIndices[owningClipIdx];
    if (owningPageIndex == null) return;

    // Page-cap guard BEFORE any mutation — without it the split
    // silently degrades into a trim of the first half (the new page
    // insert is skipped but the trim already committed).
    if (document.pages.length >= 10) {
      haptic.error();
      show(t('poster.timeline.clipLimitSplit'), 'info');
      return;
    }

    // The page surgery (trim first half, new page for the second,
    // transition migration, duration recompute, keyframe re-anchor,
    // freeze clearing) lives in the pure splitPageClip — one doc
    // mutation committed as ONE history entry, so a single undo
    // restores the pre-split state.
    const splitResult = splitPageClip(
      document,
      owningPageIndex,
      op.clipId,
      splitPoint,
    );
    if (!splitResult) {
      haptic.error();
      show(t('poster.timeline.cannotSplitHere'), 'info');
      return;
    }
    commitDocument(
      { ...splitResult.document, updatedAt: new Date().toISOString() },
      t('composer.history.splitClip'),
    );

    // Select the new second clip so the user can immediately edit
    // it. Without this, selection stays on the first half.
    setSelectedClipId(splitResult.secondClipLayerId);

    haptic.medium();
  }, [timelineClips, document, clipPageIndices, haptic, show, commitDocument, setSelectedClipId, t, editingTextLayerId]);

  const handleDuplicate = useCallback((op: DuplicateOp) => {
    if (editingTextLayerId) {
      show(t('poster.timeline.finishEditingTextDuplicate'), 'info');
      return;
    }
    if (!op.clipId) return;
    // One media layer per page — duplicating a clip means cloning
    // its owning PAGE (pure duplicateClipPage). Adding a second
    // media layer to the same page would produce an invisible
    // ghost the projector never renders.
    const dupClipIdx = timelineClips.findIndex((c) => c.id === op.clipId);
    const owningPageIndex = clipPageIndices[dupClipIdx];
    if (dupClipIdx < 0 || owningPageIndex == null) return;
    if (document.pages.length >= 10) {
      haptic.error();
      show(t('poster.timeline.clipLimitDuplicate'), 'info');
      return;
    }
    const dupResult = duplicateClipPage(document, owningPageIndex, op.clipId);
    if (!dupResult) return;
    commitDocument(
      { ...reflowOverlayTimeRanges(document, dupResult.document), updatedAt: new Date().toISOString() },
      t('composer.history.duplicateClip'),
    );
    setSelectedClipId(dupResult.duplicateClipLayerId);
    haptic.light();
  }, [timelineClips, clipPageIndices, document, haptic, show, commitDocument, setSelectedClipId, t, editingTextLayerId]);

  const handleDelete = useCallback((op: DeleteOp) => {
    if (editingTextLayerId) {
      show(t('poster.timeline.finishEditingTextDelete'), 'info');
      return;
    }
    if (!op.clipId) return;
    const delClipIdx = timelineClips.findIndex((c) => c.id === op.clipId);
    const owningPageIndex = clipPageIndices[delClipIdx];
    const owningPage = document.pages[owningPageIndex];
    const layer = owningPage?.layers.find((l) => l.id === op.clipId);
    // The clip's media layer IS the page's content — removing only
    // the layer would leave an empty page holding its durationMs as
    // a dead gap in the timeline. Remove the whole page instead.
    const deletedDoc = deleteClipPage(document, owningPageIndex);
    if (owningPage && layer?.type === 'media' && deletedDoc) {
      commitDocument(
        { ...reflowOverlayTimeRanges(document, deletedDoc), updatedAt: new Date().toISOString() },
        t('composer.history.deleteClip'),
      );
      // Keep the active page index inside bounds after removal.
      if (activePageIndex >= deletedDoc.pages.length) {
        setActivePageIndex(Math.max(0, deletedDoc.pages.length - 1));
      }
    } else {
      // Layer-only fallback (last page, or a non-media layer). Target the
      // clip's OWNING page — removeLayer defaults to activePageIndex, which
      // can point elsewhere during playback-follow, and a wrong-page removal
      // silently no-ops while selection is cleared below.
      removeLayer(op.clipId, owningPageIndex);
    }
    setSelectedClipId(null);
  }, [timelineClips, clipPageIndices, document, commitDocument, activePageIndex, setActivePageIndex, removeLayer, setSelectedClipId, editingTextLayerId, show, t]);

  const handleReplace = useCallback((op: ReplaceOp) => {
    setEditingLayer(
      document.pages.flatMap((p) => p.layers).find((l) => l.id === op.clipId) ?? null,
    );
    setPickerMode('media');
  }, [document, setEditingLayer, setPickerMode]);

  // ── Speed curve handler ─────────────────────────────────────────────
  // The curve is stored on the media layer's `speedCurve` field. When the
  // user clears the curve (back to constant), the field is removed.
  const handleSpeedCurveChange = useCallback((nextCurve: SpeedCurve) => {
    if (!selectedLayer || selectedLayer.type !== 'media') return;
    // Page-indexed write (updateLayer targets activePageIndex, which may
    // diverge from the clip's page during playback-follow) + overlay
    // reflow since the curve changes the page's wall-clock span.
    const curveClipIdx = timelineClips.findIndex((c) => c.id === selectedLayer.id);
    const curvePageIndex = curveClipIdx >= 0 ? clipPageIndices[curveClipIdx] : undefined;
    if (curvePageIndex == null) return;
    const curveDoc = updateLayerInPage(document, curvePageIndex, selectedLayer.id, {
      type: 'media',
      // Keep `speed` in sync with the curve's average so consumers that
      // read the constant field directly (viewers, fallbacks) agree with
      // the projected duration the curve produces.
      payload: {
        ...selectedLayer.payload,
        speedCurve: nextCurve,
        speed: averageSpeed(nextCurve),
      },
    });
    // Same two passes as a constant speed change — the curve changes the
    // page's wall-clock span, so its overlays scale and later pages shift.
    // page.durationMs follows the curve's average speed automatically —
    // updateLayerInPage refreshes it at the write funnel.
    const curvePageId = document.pages[curvePageIndex]?.id;
    commitDocument(
      {
        ...reflowOverlayTimeRanges(
          document,
          retimePageOverlays(document, curveDoc, curvePageId ?? '', 'scale'),
        ),
        updatedAt: new Date().toISOString(),
      },
      t('composer.history.editSpeedCurve'),
    );
  }, [selectedLayer, timelineClips, clipPageIndices, document, commitDocument, t]);

  // ── Clip lock toggle ────────────────────────────────────────────────
  // `toggleLayerLock` in the context only targets the active page; a
  // timeline clip can live on any page, so resolve the owning page via
  // clipPageIndices and commit through the document for a single history
  // entry.
  const toggleClipLock = useCallback(
    (clipId: string) => {
      const clipIdx = timelineClips.findIndex((c) => c.id === clipId);
      if (clipIdx < 0) return;
      const pageIndex = clipPageIndices[clipIdx];
      const layer = document.pages[pageIndex]?.layers.find((l) => l.id === clipId);
      if (!layer) return;
      const doc = updateLayerInPage(document, pageIndex, clipId, { locked: !layer.locked });
      commitDocument({ ...doc, updatedAt: new Date().toISOString() }, layer.locked ? t('composer.history.unlockClip') : t('composer.history.lockClip'));
      haptic.medium();
    },
    [timelineClips, clipPageIndices, document, commitDocument, haptic, t],
  );

  // ── Auto cut on beat (G4 residual) ─────────────────────────────────
  // planBeatAutoCuts resolves every eligible split up front; applying
  // them through splitPageClip in the plan's order (descending page,
  // descending source point) keeps every target page/layer id stable,
  // so the batch commits as ONE history entry — a single undo restores
  // the pre-cut edit.
  const handleAutoCutBeats = useCallback(() => {
    if (editingTextLayerId) {
      show(t('poster.timeline.finishEditingTextClipControls'), 'info');
      return;
    }
    const plan = planBeatAutoCuts(document, beatMarkers);
    if (plan.cuts.length === 0) {
      show(t('composer.autoCutNone'), 'info');
      return;
    }
    let next = document;
    let applied = 0;
    for (const cut of plan.cuts) {
      const result = splitPageClip(next, cut.pageIndex, cut.layerId, cut.sourceMs);
      if (!result) continue;
      next = result.document;
      applied += 1;
    }
    if (applied === 0) {
      haptic.error();
      show(t('composer.autoCutNone'), 'info');
      return;
    }
    commitDocument({ ...next, updatedAt: new Date().toISOString() }, t('composer.history.autoCutBeats'));
    haptic.medium();
    show(t('composer.autoCutApplied', { count: applied }), 'success');
  }, [document, beatMarkers, editingTextLayerId, commitDocument, haptic, show, t]);

  return {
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
  };
}
