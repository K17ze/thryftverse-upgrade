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
import { TRANSITION_ENGINE } from '../../../../modules/thryft-media-export/src/transitionGraph';

export const TRANSITION_PRESETS: TransitionPreset[] = [
  // ── Core set (legacy ids — preserved verbatim) ────────────────────
  { id: 'cut', family: TRANSITION_ENGINE['cut'].family, name: 'Cut', nameKey: 'poster.transitions.name.cut', durationMs: TRANSITION_ENGINE['cut'].durationMs },
  { id: 'fade', family: TRANSITION_ENGINE['fade'].family, name: 'Fade', nameKey: 'poster.transitions.name.fade', durationMs: TRANSITION_ENGINE['fade'].durationMs },
  { id: 'dissolve', family: TRANSITION_ENGINE['dissolve'].family, name: 'Dissolve', nameKey: 'poster.transitions.name.dissolve', durationMs: TRANSITION_ENGINE['dissolve'].durationMs },
  { id: 'slide', family: TRANSITION_ENGINE['slide'].family, name: 'Slide', nameKey: 'poster.transitions.name.slide', durationMs: TRANSITION_ENGINE['slide'].durationMs },
  { id: 'zoom', family: TRANSITION_ENGINE['zoom'].family, name: 'Zoom', nameKey: 'poster.transitions.name.zoom', durationMs: TRANSITION_ENGINE['zoom'].durationMs },
  { id: 'wipe', family: TRANSITION_ENGINE['wipe'].family, name: 'Wipe', nameKey: 'poster.transitions.name.wipe', durationMs: TRANSITION_ENGINE['wipe'].durationMs },
  { id: 'flash', family: TRANSITION_ENGINE['flash'].family, name: 'Flash', nameKey: 'poster.transitions.name.flash', durationMs: TRANSITION_ENGINE['flash'].durationMs },
  { id: 'spin', family: TRANSITION_ENGINE['spin'].family, name: 'Spin', nameKey: 'poster.transitions.name.spin', durationMs: TRANSITION_ENGINE['spin'].durationMs },

  // ── Directional slide variants ────────────────────────────────────
  { id: 'slide-right', family: TRANSITION_ENGINE['slide-right'].family, name: 'Slide R', nameKey: 'poster.transitions.name.slide-right', durationMs: TRANSITION_ENGINE['slide-right'].durationMs },
  { id: 'slide-up', family: TRANSITION_ENGINE['slide-up'].family, name: 'Slide Up', nameKey: 'poster.transitions.name.slide-up', durationMs: TRANSITION_ENGINE['slide-up'].durationMs },
  { id: 'slide-down', family: TRANSITION_ENGINE['slide-down'].family, name: 'Slide Dn', nameKey: 'poster.transitions.name.slide-down', durationMs: TRANSITION_ENGINE['slide-down'].durationMs },

  // ── Directional wipe variants ─────────────────────────────────────
  { id: 'wipe-right', family: TRANSITION_ENGINE['wipe-right'].family, name: 'Wipe R', nameKey: 'poster.transitions.name.wipe-right', durationMs: TRANSITION_ENGINE['wipe-right'].durationMs },
  { id: 'wipe-up', family: TRANSITION_ENGINE['wipe-up'].family, name: 'Wipe Up', nameKey: 'poster.transitions.name.wipe-up', durationMs: TRANSITION_ENGINE['wipe-up'].durationMs },
  { id: 'wipe-down', family: TRANSITION_ENGINE['wipe-down'].family, name: 'Wipe Dn', nameKey: 'poster.transitions.name.wipe-down', durationMs: TRANSITION_ENGINE['wipe-down'].durationMs },

  // ── Extended grammar (IG techniques, reimplemented) ───────────────
  { id: 'cube', family: TRANSITION_ENGINE['cube'].family, name: 'Cube', nameKey: 'poster.transitions.name.cube', durationMs: TRANSITION_ENGINE['cube'].durationMs },
  { id: 'exposure', family: TRANSITION_ENGINE['exposure'].family, name: 'Expose', nameKey: 'poster.transitions.name.exposure', durationMs: TRANSITION_ENGINE['exposure'].durationMs },
  { id: 'blur', family: TRANSITION_ENGINE['blur'].family, name: 'Blur', nameKey: 'poster.transitions.name.blur', durationMs: TRANSITION_ENGINE['blur'].durationMs },
  { id: 'glitch', family: TRANSITION_ENGINE['glitch'].family, name: 'Glitch', nameKey: 'poster.transitions.name.glitch', durationMs: TRANSITION_ENGINE['glitch'].durationMs },
  { id: 'checkerboard', family: TRANSITION_ENGINE['checkerboard'].family, name: 'Checker', nameKey: 'poster.transitions.name.checkerboard', durationMs: TRANSITION_ENGINE['checkerboard'].durationMs },
  { id: 'light-wipe', family: TRANSITION_ENGINE['light-wipe'].family, name: 'Light', nameKey: 'poster.transitions.name.light-wipe', durationMs: TRANSITION_ENGINE['light-wipe'].durationMs },
  { id: 'scanner', family: TRANSITION_ENGINE['scanner'].family, name: 'Scan', nameKey: 'poster.transitions.name.scanner', durationMs: TRANSITION_ENGINE['scanner'].durationMs },

  // ── IG multiclip grammar (techniques reimplemented) ───────────────
  { id: 'jump-cut', family: TRANSITION_ENGINE['jump-cut'].family, name: 'Jump', nameKey: 'poster.transitions.name.jump-cut', durationMs: TRANSITION_ENGINE['jump-cut'].durationMs },
  { id: 'blinds-horizontal', family: TRANSITION_ENGINE['blinds-horizontal'].family, name: 'Blinds', nameKey: 'poster.transitions.name.blinds-horizontal', durationMs: TRANSITION_ENGINE['blinds-horizontal'].durationMs },
  { id: 'blinds-vertical', family: TRANSITION_ENGINE['blinds-vertical'].family, name: 'Blinds V', nameKey: 'poster.transitions.name.blinds-vertical', durationMs: TRANSITION_ENGINE['blinds-vertical'].durationMs },
  { id: 'unfold', family: TRANSITION_ENGINE['unfold'].family, name: 'Unfold', nameKey: 'poster.transitions.name.unfold', durationMs: TRANSITION_ENGINE['unfold'].durationMs },
  { id: 'scroll', family: TRANSITION_ENGINE['scroll'].family, name: 'Scroll', nameKey: 'poster.transitions.name.scroll', durationMs: TRANSITION_ENGINE['scroll'].durationMs },
  { id: 'fall', family: TRANSITION_ENGINE['fall'].family, name: 'Fall', nameKey: 'poster.transitions.name.fall', durationMs: TRANSITION_ENGINE['fall'].durationMs },
  { id: 'rock', family: TRANSITION_ENGINE['rock'].family, name: 'Rock', nameKey: 'poster.transitions.name.rock', durationMs: TRANSITION_ENGINE['rock'].durationMs },
  { id: 'center-wipe', family: TRANSITION_ENGINE['center-wipe'].family, name: 'Center', nameKey: 'poster.transitions.name.center-wipe', durationMs: TRANSITION_ENGINE['center-wipe'].durationMs },
  { id: 'shape-wipe', family: TRANSITION_ENGINE['shape-wipe'].family, name: 'Shape', nameKey: 'poster.transitions.name.shape-wipe', durationMs: TRANSITION_ENGINE['shape-wipe'].durationMs },
  { id: 'diagonal-wipe', family: TRANSITION_ENGINE['diagonal-wipe'].family, name: 'Diag', nameKey: 'poster.transitions.name.diagonal-wipe', durationMs: TRANSITION_ENGINE['diagonal-wipe'].durationMs },

  // ── Shape-mask wipes (IG wipe_oval/circle, mask_wipe_heart) ───────
  { id: 'wipe-oval-in', family: TRANSITION_ENGINE['wipe-oval-in'].family, name: 'Oval In', nameKey: 'poster.transitions.name.wipe-oval-in', durationMs: TRANSITION_ENGINE['wipe-oval-in'].durationMs },
  { id: 'wipe-oval-out', family: TRANSITION_ENGINE['wipe-oval-out'].family, name: 'Oval', nameKey: 'poster.transitions.name.wipe-oval-out', durationMs: TRANSITION_ENGINE['wipe-oval-out'].durationMs },
  { id: 'wipe-circle-in', family: TRANSITION_ENGINE['wipe-circle-in'].family, name: 'Circ In', nameKey: 'poster.transitions.name.wipe-circle-in', durationMs: TRANSITION_ENGINE['wipe-circle-in'].durationMs },
  { id: 'wipe-circle-out', family: TRANSITION_ENGINE['wipe-circle-out'].family, name: 'Circle', nameKey: 'poster.transitions.name.wipe-circle-out', durationMs: TRANSITION_ENGINE['wipe-circle-out'].durationMs },
  { id: 'heart-wipe', family: TRANSITION_ENGINE['heart-wipe'].family, name: 'Heart', nameKey: 'poster.transitions.name.heart-wipe', durationMs: TRANSITION_ENGINE['heart-wipe'].durationMs },
  { id: 'gel-fill', family: TRANSITION_ENGINE['gel-fill'].family, name: 'Gel', nameKey: 'poster.transitions.name.gel-fill', durationMs: TRANSITION_ENGINE['gel-fill'].durationMs },

  // ── Displacement, flow, particles + scanner variant ───────────────
  { id: 'slide-bounce', family: TRANSITION_ENGINE['slide-bounce'].family, name: 'Bounce', nameKey: 'poster.transitions.name.slide-bounce', durationMs: TRANSITION_ENGINE['slide-bounce'].durationMs },
  { id: 'datamosh', family: TRANSITION_ENGINE['datamosh'].family, name: 'Mosh', nameKey: 'poster.transitions.name.datamosh', durationMs: TRANSITION_ENGINE['datamosh'].durationMs },
  { id: 'morph-flow', family: TRANSITION_ENGINE['morph-flow'].family, name: 'Morph', nameKey: 'poster.transitions.name.morph-flow', durationMs: TRANSITION_ENGINE['morph-flow'].durationMs },
  { id: 'frames', family: TRANSITION_ENGINE['frames'].family, name: 'Frames', nameKey: 'poster.transitions.name.frames', durationMs: TRANSITION_ENGINE['frames'].durationMs },
  { id: 'fireflies', family: TRANSITION_ENGINE['fireflies'].family, name: 'Firefly', nameKey: 'poster.transitions.name.fireflies', durationMs: TRANSITION_ENGINE['fireflies'].durationMs },
  { id: 'ripple', family: TRANSITION_ENGINE['ripple'].family, name: 'Ripple', nameKey: 'poster.transitions.name.ripple', durationMs: TRANSITION_ENGINE['ripple'].durationMs },
  { id: 'rotate-warp', family: TRANSITION_ENGINE['rotate-warp'].family, name: 'Warp', nameKey: 'poster.transitions.name.rotate-warp', durationMs: TRANSITION_ENGINE['rotate-warp'].durationMs },
  { id: 'scanner-vertical', family: TRANSITION_ENGINE['scanner-vertical'].family, name: 'Scan V', nameKey: 'poster.transitions.name.scanner-vertical', durationMs: TRANSITION_ENGINE['scanner-vertical'].durationMs },
  { id: 'spray-reveal', family: TRANSITION_ENGINE['spray-reveal'].family, name: 'Spray', nameKey: 'poster.transitions.name.spray-reveal', durationMs: TRANSITION_ENGINE['spray-reveal'].durationMs },
  { id: 'brush-reveal', family: TRANSITION_ENGINE['brush-reveal'].family, name: 'Brush', nameKey: 'poster.transitions.name.brush-reveal', durationMs: TRANSITION_ENGINE['brush-reveal'].durationMs },
  { id: 'doodles', family: TRANSITION_ENGINE['doodles'].family, name: 'Doodle', nameKey: 'poster.transitions.name.doodles', durationMs: TRANSITION_ENGINE['doodles'].durationMs },
  { id: 'clone-slide-h', family: TRANSITION_ENGINE['clone-slide-h'].family, name: 'Clone', nameKey: 'poster.transitions.name.clone-slide-h', durationMs: TRANSITION_ENGINE['clone-slide-h'].durationMs },
  { id: 'clone-slide-v', family: TRANSITION_ENGINE['clone-slide-v'].family, name: 'Clone V', nameKey: 'poster.transitions.name.clone-slide-v', durationMs: TRANSITION_ENGINE['clone-slide-v'].durationMs },
  { id: 'emphasis', family: TRANSITION_ENGINE['emphasis'].family, name: 'Pop', nameKey: 'poster.transitions.name.emphasis', durationMs: TRANSITION_ENGINE['emphasis'].durationMs },
];

/** Look up a preset by id. Returns undefined when not found. */
export function getPresetById(id: string): TransitionPreset | undefined {
  return TRANSITION_PRESETS.find((p) => p.id === id);
}
