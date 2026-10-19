/**
 * ScrimChrome — shared on-media chrome constants for the creator editor.
 *
 * The editor is a dark room in BOTH app themes (EditorCanvas). Chrome that
 * floats over media — docks, rails, timeline tracks, chips, handles —
 * therefore uses theme-independent scrim values, not themed surface/text
 * tokens that flip dark↔light. This module is the single source of truth
 * for the translucent fills and hairlines the scrim text tokens
 * (colors.scrimTextPrimary/Secondary/Tertiary) are designed to sit on.
 *
 * Anti-AI policy: transparent overlays over media, hairline grammar, one
 * radius family, no shadows/gradients/glass on these surfaces.
 */

export const ScrimChrome = {
  /** Hairline edge on translucent on-media surfaces (docks, pills, chips).
   *  Matches the CreatorIconButton overlay-plate hairline. */
  hairline: 'rgba(255,255,255,0.14)',
  /** Recessed well inside a scrim dock (timeline clip/overlay tracks) —
   *  slightly darker than the dock fill so the track reads as a slot. */
  trackWell: 'rgba(0,0,0,0.35)',
  /** Unselected stroke on media thumbnails/clips over a dark track. */
  thumbnailEdge: 'rgba(255,255,255,0.16)',
  /** Inactive track fill for progress segments and slider tracks over media. */
  inactiveTrack: 'rgba(255,255,255,0.28)',
  /** Small solid chip over media (badge backplates, transition nodes). */
  chip: 'rgba(0,0,0,0.55)',
  /** Backplate for the selected tool state on the on-media tool rail. */
  selectedPlate: 'rgba(255,255,255,0.18)',
  /** Warning ink on scrim surfaces. Fixed to the dark-palette amber —
   *  themed warningText flips to a dark brown (#8F5A10) in light mode,
   *  which is illegible on EditorCanvas. */
  warning: '#D49454',
} as const;
