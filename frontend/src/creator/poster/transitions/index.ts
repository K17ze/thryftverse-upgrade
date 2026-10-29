// Barrel export for the Poster transitions module.
// Frame-to-frame transition types, the built-in preset catalog, the shared
// pure engine (mirrored into the backend), the timing/compositor pieces,
// and the horizontal preview rail used in the Poster composer.

export type {
  TransitionType,
  TransitionPreset,
  FrameTransition,
} from './TransitionTypes';

export { TRANSITION_PRESETS, getPresetById } from './TransitionPresets';

// ── Shared engine contract (mirrored into backend/api/src/lib/media) ──
export {
  TRANSITION_ENGINE,
  resolveTransitionSpec,
  resolveTransitionDurationMs,
  xfadeTransitionName,
  evaluateTransition,
  rasterizeTransitionMask,
  MASK_RASTER_COLUMNS,
} from './engine/transitionGraph';
export type {
  TransitionFamily,
  TransitionDirection,
  TransitionMaskShape,
  TransitionSpec,
  TransitionNodeSpec,
  TransitionOverlaySpec,
  TransitionClipInsets,
  TransitionMaskSpec,
  TransitionParticle,
  TransitionFrameSpec,
} from './engine/transitionGraph';

// ── Timing + compositor ──────────────────────────────────────────────
export {
  computePageSpans,
  computeActiveTransition,
} from './engine/transitionTiming';
export type { PageSpan, ActiveTransition } from './engine/transitionTiming';
export { usePosterPageTransition } from './engine/usePosterPageTransition';
export { TransitionStage, transitionNodeStyle } from './engine/TransitionStage';

export { TransitionPreviewRail } from './TransitionPreviewRail';
export type { TransitionPreviewRailProps } from './TransitionPreviewRail';
