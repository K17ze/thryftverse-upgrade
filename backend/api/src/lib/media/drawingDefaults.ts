/**
 * The drawing defaults, written once.
 *
 * A stroke is allowed to omit the emoji-brush fields: documents written before they existed do,
 * `DrawStrokeSchema` leaves them optional or defaulted on both trees, and a payload that renders straight
 * out of the store never passes through the migrator. Until 2026-11-18 every consumer restated the values
 * instead of reading them — 32 / 24 / 0 appeared in the native schema, the web schema, the export renderer,
 * the web preview, the save adapter and the payload migrator; the ±15° rotation range appeared in
 * `emojiStampLayout`'s parameter default, three call sites and the stamp component's own prop default; the
 * default emoji character appeared in the authoring tool, the web preview and the migrator. Nothing held
 * those copies together, and one omitted field meant three different results: the web preview drew a flame,
 * the canvas threw "This emoji artwork is unavailable. Choose another emoji or remove its stroke.", and
 * export refused the layer.
 *
 * The numbers below are the ones every one of those files already used. What changes is that only this
 * file states them, so a value that belongs to the persisted contract cannot be re-declared by whichever
 * surface is being edited. This file imports nothing, so the store, the renderers and the migration seam
 * can all read it.
 *
 * `DEFAULT_EMOJI_ROTATION_RANGE` is what a stroke that never declared a rotation recovers to. The authoring
 * tool starts a new emoji brush unrotated, which is a different decision and is stated where it is made.
 */
export const DEFAULT_STROKE_COLOR = '#ffffff';
export const DEFAULT_STROKE_WIDTH = 4;
export const DEFAULT_DRAW_TOOL: 'pen' = 'pen';
export const DEFAULT_EMOJI_CHARACTER = '🔥';
export const DEFAULT_EMOJI_STAMP_SIZE = 32;
export const DEFAULT_EMOJI_STAMP_SPACING = 24;
export const DEFAULT_EMOJI_STAMP_JITTER = 0;
export const DEFAULT_EMOJI_ROTATION_RANGE = 15;
