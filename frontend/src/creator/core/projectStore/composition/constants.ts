// ── Canonical aspect-ratio constants ───────────────────────────────
// aspectRatio is ALWAYS width / height.
// Poster (Stories) default: 9:16 portrait → 9 / 16 = 0.5625
// Look default: 4:5 portrait → 4 / 5 = 0.8
// The bounds a format may be authored at are not repeated here: they are
// CREATOR_CANVAS_ASPECT_LIMITS in the domain vocabulary, which the document
// schema validates against and a canvas resize refuses outside of.

/**
 * The formats this app authors in. `label` is a ratio spelling, not prose — it reads the same in
 * every language, so it is deliberately not a translation key. Every ratio here sits inside
 * CREATOR_CANVAS_ASPECT_LIMITS; a format outside those bounds is not offered by either port.
 */
export const CANVAS_FORMATS = {
  portrait3x4: { ratio: 3 / 4, label: '3:4' },
  square: { ratio: 1, label: '1:1' },
  portrait4x5: { ratio: 4 / 5, label: '4:5' },
  story9x16: { ratio: 9 / 16, label: '9:16' },
} as const;

export type CanvasFormatId = keyof typeof CANVAS_FORMATS;

/** A Look is offered every format. A poster publishes vertically, so its own default leads and a
 *  landscape ratio it would never render in is not offered at all. */
export const LOOK_CANVAS_FORMATS: CanvasFormatId[] = [
  'portrait3x4',
  'square',
  'portrait4x5',
  'story9x16',
];
export const POSTER_CANVAS_FORMATS: CanvasFormatId[] = ['story9x16', 'square', 'portrait4x5'];

export const POSTER_DEFAULT_ASPECT_RATIO = CANVAS_FORMATS.story9x16.ratio;
export const LOOK_DEFAULT_ASPECT_RATIO = CANVAS_FORMATS.portrait4x5.ratio;

// Legacy Poster ratio that some old drafts may carry (16:9 landscape).
// Used by the migration path to detect and correct stale documents.
export const LEGACY_POSTER_LANDSCAPE_RATIO = 16 / 9; // 1.777…

// ── Default background colors ──────────────────────────────────────
// Used to detect whether the canvas background is still the factory
// default (no user customisation). When a full-bleed media layer is
// present AND the background is still the default, the renderer skips
// the background fill — the media IS the canvas surface, not a layer
// on top of a card. This eliminates the "card between media and edits"
// defect: edits land directly on the media, chrome floats over it.
export const LOOK_DEFAULT_BACKGROUND = '#000000';
export const POSTER_DEFAULT_BACKGROUND = '#1a1a1a';
