// Barrel export for the Poster timeline foundation.
// Genuine video timeline editor model + UI components.

export type {
  TimeRange,
  PosterClip,
  PosterBeatMarkers,
  OverlayLayer,
  TimelineState,
  TimelineOperation,
} from './TimelineTypes';

export {
  computeTotalDuration,
} from './TimelineTypes';

export { TimelineTrack } from './TimelineTrack';
export type { TimelineTrackProps } from './TimelineTrack';

export { ClipThumb } from './ClipThumb';
export type { ClipThumbProps } from './ClipThumb';

export { Playhead } from './Playhead';
export type { PlayheadProps } from './Playhead';

export { OverlayTrack } from './OverlayTrack';
export type { OverlayTrackProps } from './OverlayTrack';

export { TimelineToolbar } from './TimelineToolbar';
export type { TimelineToolbarProps } from './TimelineToolbar';

export { TimelineRuler } from './TimelineRuler';
export type { TimelineRulerProps } from './TimelineRuler';

export { WaveformTrack } from '../../canvas/timeline/WaveformTrack';
export type { WaveformTrackProps } from '../../canvas/timeline/WaveformTrack';

// Mid-gesture flag (Snap's "mid-dragging" veto) + send-validity duration
// gate (Snap's isDurationValidForSend / showInvalidDurationAlertIfNeeded).
export {
  beginTimelineGesture,
  endTimelineGesture,
  isTimelineGestureActive,
  subscribeTimelineGestures,
  useTimelineGestureActive,
} from './TimelineGestureRegistry';
export {
  TIMELINE_CLIP_MIN_DURATION_MS,
  TIMELINE_CLIP_MAX_DURATION_MS,
  evaluateDurationForSend,
  isDurationValidForSend,
  invalidDurationAlertIfNeeded,
} from './TimelineDurationGate';
export type {
  DurationInvalidReason,
  DurationValidity,
} from './TimelineDurationGate';

// Pure timeline operations (immutable clip mutations).
export {
  trimClipStart,
  trimClipEnd,
  splitClip,
  duplicateClip,
  replaceClipAsset,
  reorderClip,
  setClipSpeed,
  setClipSpeedCurve,
  setClipVolume,
  cropClip,
  rotateClip,
  addTransition,
  removeTransition,
  recomputeTotalDuration,
} from './TimelineOperations';
