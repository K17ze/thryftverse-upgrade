// Barrel export for the Poster transitions surface.
// Frame-to-frame transition types, the built-in preset catalog, the horizontal
// preview rail and the compositor stage used by the Poster composer.
//
// The shared contract is not declared here: the pure render table is
// `modules/thryft-media-export/src/transitionGraph.ts` (the copy the backend
// vendors, beside colorPipeline/brushGraph/chromaKey) and the window rule is
// `creator/core/playback/transitionTiming.ts`, because the playback layer folds
// those boundaries into the timeline. This barrel re-exports both so existing
// Poster consumers keep one import path.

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
} from '../../../../modules/thryft-media-export/src/transitionGraph';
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
} from '../../../../modules/thryft-media-export/src/transitionGraph';

// ── Timing + compositor ──────────────────────────────────────────────
export {
  computePageSpans,
  computeActiveTransition,
} from '../../core/playback/transitionTiming';
export type { PageSpan, ActiveTransition } from '../../core/playback/transitionTiming';
export { usePosterPageTransition } from './engine/usePosterPageTransition';
export { TransitionStage, transitionNodeStyle } from './engine/TransitionStage';

export { TransitionPreviewRail } from './TransitionPreviewRail';
export type { TransitionPreviewRailProps } from './TransitionPreviewRail';
