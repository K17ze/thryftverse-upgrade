/**
 * TransitionPresets — the built-in transition catalog.
 *
 * Every preset is backed by a real engine spec in
 * `engine/transitionGraph.ts` — the same table the backend vendors for its
 * FFmpeg `xfade` mapping — so each entry renders identically in the rail
 * preview, the playback compositor, and export. IDs are stable: documents
 * persist `page.transitionId`, so existing ids (the original eight:
 * cut/fade/dissolve/slide/zoom/wipe/flash/spin) are preserved verbatim and
 * new presets only extend the set.
 *
 * The catalog covers the IG transition grammar: fade/dissolve, the four
 * directional slide and wipe families, zoom + pseudo-3D cube, flash and
 * exposure (dip-to-white families), blur, datamosh-lite glitch, quantized
 * checkerboard, spin, the colored-edge light wipes (light-wipe, scanner),
 * and the IG multiclip set — jump-cut, horizontal/vertical blinds, unfold,
 * scroll, fall, rock, center/shape/diagonal wipes.
 *
 * Duration band (AGENTS.md §17): 0ms for `cut`, 120–1500ms for the rest.
 */

import type { TransitionPreset } from './TransitionTypes';
import { TRANSITION_ENGINE } from './engine/transitionGraph';

export const TRANSITION_PRESETS: TransitionPreset[] = [
  // ── Core set (legacy ids — preserved verbatim) ────────────────────
  { id: 'cut', family: TRANSITION_ENGINE['cut'].family, name: 'Cut', durationMs: TRANSITION_ENGINE['cut'].durationMs },
  { id: 'fade', family: TRANSITION_ENGINE['fade'].family, name: 'Fade', durationMs: TRANSITION_ENGINE['fade'].durationMs },
  { id: 'dissolve', family: TRANSITION_ENGINE['dissolve'].family, name: 'Dissolve', durationMs: TRANSITION_ENGINE['dissolve'].durationMs },
  { id: 'slide', family: TRANSITION_ENGINE['slide'].family, name: 'Slide', durationMs: TRANSITION_ENGINE['slide'].durationMs },
  { id: 'zoom', family: TRANSITION_ENGINE['zoom'].family, name: 'Zoom', durationMs: TRANSITION_ENGINE['zoom'].durationMs },
  { id: 'wipe', family: TRANSITION_ENGINE['wipe'].family, name: 'Wipe', durationMs: TRANSITION_ENGINE['wipe'].durationMs },
  { id: 'flash', family: TRANSITION_ENGINE['flash'].family, name: 'Flash', durationMs: TRANSITION_ENGINE['flash'].durationMs },
  { id: 'spin', family: TRANSITION_ENGINE['spin'].family, name: 'Spin', durationMs: TRANSITION_ENGINE['spin'].durationMs },

  // ── Directional slide variants ────────────────────────────────────
  { id: 'slide-right', family: TRANSITION_ENGINE['slide-right'].family, name: 'Slide R', durationMs: TRANSITION_ENGINE['slide-right'].durationMs },
  { id: 'slide-up', family: TRANSITION_ENGINE['slide-up'].family, name: 'Slide Up', durationMs: TRANSITION_ENGINE['slide-up'].durationMs },
  { id: 'slide-down', family: TRANSITION_ENGINE['slide-down'].family, name: 'Slide Dn', durationMs: TRANSITION_ENGINE['slide-down'].durationMs },

  // ── Directional wipe variants ─────────────────────────────────────
  { id: 'wipe-right', family: TRANSITION_ENGINE['wipe-right'].family, name: 'Wipe R', durationMs: TRANSITION_ENGINE['wipe-right'].durationMs },
  { id: 'wipe-up', family: TRANSITION_ENGINE['wipe-up'].family, name: 'Wipe Up', durationMs: TRANSITION_ENGINE['wipe-up'].durationMs },
  { id: 'wipe-down', family: TRANSITION_ENGINE['wipe-down'].family, name: 'Wipe Dn', durationMs: TRANSITION_ENGINE['wipe-down'].durationMs },

  // ── Extended grammar (IG techniques, reimplemented) ───────────────
  { id: 'cube', family: TRANSITION_ENGINE['cube'].family, name: 'Cube', durationMs: TRANSITION_ENGINE['cube'].durationMs },
  { id: 'exposure', family: TRANSITION_ENGINE['exposure'].family, name: 'Expose', durationMs: TRANSITION_ENGINE['exposure'].durationMs },
  { id: 'blur', family: TRANSITION_ENGINE['blur'].family, name: 'Blur', durationMs: TRANSITION_ENGINE['blur'].durationMs },
  { id: 'glitch', family: TRANSITION_ENGINE['glitch'].family, name: 'Glitch', durationMs: TRANSITION_ENGINE['glitch'].durationMs },
  { id: 'checkerboard', family: TRANSITION_ENGINE['checkerboard'].family, name: 'Checker', durationMs: TRANSITION_ENGINE['checkerboard'].durationMs },
  { id: 'light-wipe', family: TRANSITION_ENGINE['light-wipe'].family, name: 'Light', durationMs: TRANSITION_ENGINE['light-wipe'].durationMs },
  { id: 'scanner', family: TRANSITION_ENGINE['scanner'].family, name: 'Scan', durationMs: TRANSITION_ENGINE['scanner'].durationMs },

  // ── IG multiclip grammar (techniques reimplemented) ───────────────
  { id: 'jump-cut', family: TRANSITION_ENGINE['jump-cut'].family, name: 'Jump', durationMs: TRANSITION_ENGINE['jump-cut'].durationMs },
  { id: 'blinds-horizontal', family: TRANSITION_ENGINE['blinds-horizontal'].family, name: 'Blinds', durationMs: TRANSITION_ENGINE['blinds-horizontal'].durationMs },
  { id: 'blinds-vertical', family: TRANSITION_ENGINE['blinds-vertical'].family, name: 'Blinds V', durationMs: TRANSITION_ENGINE['blinds-vertical'].durationMs },
  { id: 'unfold', family: TRANSITION_ENGINE['unfold'].family, name: 'Unfold', durationMs: TRANSITION_ENGINE['unfold'].durationMs },
  { id: 'scroll', family: TRANSITION_ENGINE['scroll'].family, name: 'Scroll', durationMs: TRANSITION_ENGINE['scroll'].durationMs },
  { id: 'fall', family: TRANSITION_ENGINE['fall'].family, name: 'Fall', durationMs: TRANSITION_ENGINE['fall'].durationMs },
  { id: 'rock', family: TRANSITION_ENGINE['rock'].family, name: 'Rock', durationMs: TRANSITION_ENGINE['rock'].durationMs },
  { id: 'center-wipe', family: TRANSITION_ENGINE['center-wipe'].family, name: 'Center', durationMs: TRANSITION_ENGINE['center-wipe'].durationMs },
  { id: 'shape-wipe', family: TRANSITION_ENGINE['shape-wipe'].family, name: 'Shape', durationMs: TRANSITION_ENGINE['shape-wipe'].durationMs },
  { id: 'diagonal-wipe', family: TRANSITION_ENGINE['diagonal-wipe'].family, name: 'Diag', durationMs: TRANSITION_ENGINE['diagonal-wipe'].durationMs },

  // ── Shape-mask wipes (IG wipe_oval/circle, mask_wipe_heart) ───────
  { id: 'wipe-oval-in', family: TRANSITION_ENGINE['wipe-oval-in'].family, name: 'Oval In', durationMs: TRANSITION_ENGINE['wipe-oval-in'].durationMs },
  { id: 'wipe-oval-out', family: TRANSITION_ENGINE['wipe-oval-out'].family, name: 'Oval', durationMs: TRANSITION_ENGINE['wipe-oval-out'].durationMs },
  { id: 'wipe-circle-in', family: TRANSITION_ENGINE['wipe-circle-in'].family, name: 'Circ In', durationMs: TRANSITION_ENGINE['wipe-circle-in'].durationMs },
  { id: 'wipe-circle-out', family: TRANSITION_ENGINE['wipe-circle-out'].family, name: 'Circle', durationMs: TRANSITION_ENGINE['wipe-circle-out'].durationMs },
  { id: 'heart-wipe', family: TRANSITION_ENGINE['heart-wipe'].family, name: 'Heart', durationMs: TRANSITION_ENGINE['heart-wipe'].durationMs },
  { id: 'gel-fill', family: TRANSITION_ENGINE['gel-fill'].family, name: 'Gel', durationMs: TRANSITION_ENGINE['gel-fill'].durationMs },

  // ── Displacement, flow, particles + scanner variant ───────────────
  { id: 'slide-bounce', family: TRANSITION_ENGINE['slide-bounce'].family, name: 'Bounce', durationMs: TRANSITION_ENGINE['slide-bounce'].durationMs },
  { id: 'datamosh', family: TRANSITION_ENGINE['datamosh'].family, name: 'Mosh', durationMs: TRANSITION_ENGINE['datamosh'].durationMs },
  { id: 'morph-flow', family: TRANSITION_ENGINE['morph-flow'].family, name: 'Morph', durationMs: TRANSITION_ENGINE['morph-flow'].durationMs },
  { id: 'frames', family: TRANSITION_ENGINE['frames'].family, name: 'Frames', durationMs: TRANSITION_ENGINE['frames'].durationMs },
  { id: 'fireflies', family: TRANSITION_ENGINE['fireflies'].family, name: 'Firefly', durationMs: TRANSITION_ENGINE['fireflies'].durationMs },
  { id: 'ripple', family: TRANSITION_ENGINE['ripple'].family, name: 'Ripple', durationMs: TRANSITION_ENGINE['ripple'].durationMs },
  { id: 'rotate-warp', family: TRANSITION_ENGINE['rotate-warp'].family, name: 'Warp', durationMs: TRANSITION_ENGINE['rotate-warp'].durationMs },
  { id: 'scanner-vertical', family: TRANSITION_ENGINE['scanner-vertical'].family, name: 'Scan V', durationMs: TRANSITION_ENGINE['scanner-vertical'].durationMs },
  { id: 'spray-reveal', family: TRANSITION_ENGINE['spray-reveal'].family, name: 'Spray', durationMs: TRANSITION_ENGINE['spray-reveal'].durationMs },
  { id: 'brush-reveal', family: TRANSITION_ENGINE['brush-reveal'].family, name: 'Brush', durationMs: TRANSITION_ENGINE['brush-reveal'].durationMs },
  { id: 'doodles', family: TRANSITION_ENGINE['doodles'].family, name: 'Doodle', durationMs: TRANSITION_ENGINE['doodles'].durationMs },
  { id: 'clone-slide-h', family: TRANSITION_ENGINE['clone-slide-h'].family, name: 'Clone', durationMs: TRANSITION_ENGINE['clone-slide-h'].durationMs },
  { id: 'clone-slide-v', family: TRANSITION_ENGINE['clone-slide-v'].family, name: 'Clone V', durationMs: TRANSITION_ENGINE['clone-slide-v'].durationMs },
  { id: 'emphasis', family: TRANSITION_ENGINE['emphasis'].family, name: 'Pop', durationMs: TRANSITION_ENGINE['emphasis'].durationMs },
];

/** Look up a preset by id. Returns undefined when not found. */
export function getPresetById(id: string): TransitionPreset | undefined {
  return TRANSITION_PRESETS.find((p) => p.id === id);
}
