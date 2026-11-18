/**
 * TransitionTypes — frame-to-frame transition model for the Poster composer.
 *
 * A Poster can be composed of multiple frames (pages) played in sequence as a
 * short video. The transition between two consecutive frames is described by
 * a {@link TransitionPreset} (the visual style + default duration) and a
 * {@link FrameTransition} instance (which preset is applied to a specific
 * frame pair, with an optional duration override).
 *
 * The preset catalog is driven by the shared engine spec in
 * `engine/transitionGraph.ts` — the same table the backend vendors for its
 * FFmpeg `xfade` mapping, so the rail, the preview compositor, and export
 * can never disagree about what a preset is.
 *
 * Design references:
 *   - AGENTS.md §17: motion is deliberate and bounded; transition durations
 *     stay within the 120–1500ms band except for `cut` (0ms).
 *   - 09_VISUAL_SYSTEM: transitions are a creator tool, not a decorative
 *     effect — every preset maps to a real, renderable animation.
 */

import type { TransitionFamily } from '../../../../modules/thryft-media-export/src/transitionGraph';

/**
 * Backward-compatible alias for the preset id union. The catalog is
 * engine-table-driven; the stable ids (cut/fade/dissolve/slide/zoom/wipe/
 * flash/spin and the extended IG grammar set) are preserved in
 * `TRANSITION_ENGINE`.
 */
export type TransitionType = string;

/**
 * A reusable transition definition. Presets are static catalog entries
 * surfaced by the {@link TransitionPreviewRail}; the user picks one to apply
 * to a frame boundary. `id` is the document-facing key stored on
 * `page.transitionId`.
 */
export interface TransitionPreset {
  /** Stable unique id — the `TRANSITION_ENGINE` key stored on the page. */
  id: string;
  /** Visual grammar family (from the engine spec) — informational grouping. */
  family: TransitionFamily;
  /** Human-readable label shown under the preview tile. */
  name: string;
  /** Locale key resolving `name` at render time (creator namespace). */
  nameKey: string;
  /** Default duration in milliseconds. `cut` is 0. */
  durationMs: number;
}

/**
 * The transition applied between two consecutive frames. `fromFrameId` and
 * `toFrameId` identify the boundary; `presetId` selects the style; the
 * duration may override the preset default.
 */
export interface FrameTransition {
  fromFrameId: string;
  toFrameId: string;
  presetId: string;
  durationMs: number;
}
