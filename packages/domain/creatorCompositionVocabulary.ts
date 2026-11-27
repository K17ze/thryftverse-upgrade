/**
 * Creator composition vocabulary — the single source for every enum member
 * list and geometry bound the persisted CreatorDocument schema declares.
 *
 * Three surfaces validate the same document contract:
 *
 *   - native authoring: frontend/src/creator/core/projectStore/composition/*
 *   - web authoring:    web/src/lib/creator/document.ts
 *   - API boundary:     backend/api/src/routes/creatorDocuments.ts (lenient
 *                       passthrough subset — same vocabularies, wider bounds)
 *
 * The vocabularies that already live in the shared media contract
 * (frontend/modules/thryft-media-export: SPEED_*, TEXT_TREATMENT_IDS,
 * TEXT_ANIMATION_IDS, MOTION_EFFECT_IDS, GRID_LAYOUT_*, MAX_TEXT_COLOR_RANGES)
 * are NOT re-declared here — both schemas import those directly. What lives
 * here is the composition-local vocabulary that used to be hand-copied as
 * inline `z.enum([...])` literals into every schema copy.
 *
 * Discriminated-union member literals (`type: z.literal('media')`, recipe and
 * effect node `type` discriminants) cannot be `z.enum`'d idiomatically, so
 * they stay inline in the schemas — CREATOR_LAYER_TYPES /
 * CREATOR_RECIPE_NODE_TYPES / CREATOR_EFFECT_NODE_TYPES below are the
 * canonical member lists the drift gate
 * (creatorCompositionSchema.test.cjs) asserts those literals against.
 *
 * Pure data, zero imports — safe for Metro (frontend), Next (web), and
 * node:test (packages/domain), same contract as creatorCatalogs.ts.
 */

// ── Discriminated-union member vocabularies ─────────────────────────
// Canonical member lists for the z.literal discriminants. Order matches the
// CreatorLayerSchema union order; the gate compares as sets.

/** Every layer type the composition document can carry (20). */
export const CREATOR_LAYER_TYPES = [
  'media',
  'text',
  'product',
  'mention',
  'look',
  'vote',
  'quiz',
  'question',
  'emojiSlider',
  'countdown',
  'decorative',
  'draw',
  'gif',
  'music',
  'link',
  'location',
  'hashtag',
  'time',
  'weather',
  'adjustment',
] as const;

/** Recipe-node discriminants (render-graph steps inside a filter node's recipe). */
export const CREATOR_RECIPE_NODE_TYPES = [
  'matrix',
  'adjust',
  'blur',
  'grain',
  'vignette',
  'curves',
  'lut',
] as const;

/** Top-level effect-node discriminants (media `effects` stack + adjustment scope). */
export const CREATOR_EFFECT_NODE_TYPES = [
  'filter',
  'adjust',
  'blur',
  'vignette',
] as const;

// ── Enum-field vocabularies (consumed via z.enum(...) by both schemas) ──

/** textStyle — the composed typography presets (matches CREATOR_TEXT_STYLE_CATALOG + TEXT_STYLES keys; gate-verified). */
export const CREATOR_TEXT_STYLE_IDS = [
  'headline',
  'editorial',
  'clean',
  'compact',
  'handwritten',
  'bubble',
  'deco',
  'poster',
  'squeeze',
  'signature',
] as const;

/** Legacy textEffect enum — kept for backward compat with pre-treatment documents. */
export const CREATOR_TEXT_EFFECT_IDS = [
  'none',
  'shadow',
  'neon',
  'outline',
  'glow',
] as const;

/** Text background silhouette: 'block' = one rounded rect, 'highlight' = per-line joined shape. */
export const CREATOR_TEXT_BACKGROUND_STYLES = ['block', 'highlight'] as const;

export const CREATOR_TEXT_ALIGNMENTS = ['left', 'center', 'right', 'justify'] as const;

/** Entrance/loop animation types (playback-time only — distinct from TEXT_ANIMATION_IDS treatments). */
export const CREATOR_TEXT_ENTRANCE_ANIMATIONS = [
  'fade',
  'rise',
  'type',
  'pop',
  'slide',
] as const;

/** Media kind — shared by mediaType (media payload) and assetRegistry entry type. */
export const CREATOR_MEDIA_TYPES = ['image', 'video'] as const;

export const CREATOR_CONTENT_FITS = ['cover', 'contain', 'fill'] as const;

/** Keyframe animatable properties — `position` is the legacy X track; positionX/Y are split-axis. */
export const CREATOR_KEYFRAME_PROPERTIES = [
  'position',
  'positionX',
  'positionY',
  'scale',
  'rotation',
  'opacity',
] as const;

export const CREATOR_KEYFRAME_EASINGS = [
  'linear',
  'ease-in',
  'ease-out',
  'ease-in-out',
  'spring',
] as const;

/** Draw-stroke tool vocabulary — matches CREATOR_DRAWING_TOOL_CATALOG (gate-verified). */
export const CREATOR_DRAW_TOOL_IDS = [
  'pen',
  'marker',
  'highlighter',
  'neon',
  'glow',
  'chalk',
  'eraser',
  'emoji',
  'wiggle',
  'electricity',
  'glitter',
  'water',
  'pixelate',
] as const;

export const CREATOR_DECORATIVE_SHAPES = [
  'circle',
  'square',
  'line',
  'arrow',
  'star',
  'heart',
  'triangle',
  'hexagon',
] as const;

export const CREATOR_PRODUCT_AVAILABILITIES = ['active', 'sold', 'deleted'] as const;

export const CREATOR_TIME_FORMATS = ['time', 'date', 'datetime'] as const;

export const CREATOR_DOCUMENT_TYPES = ['look', 'poster'] as const;

export const CREATOR_BACKGROUND_TYPES = ['color', 'gradient', 'image', 'blur'] as const;

export const CREATOR_CHROME_THEMES = ['dark', 'light'] as const;

export const CREATOR_VISIBILITIES = ['public', 'closeFriends', 'private'] as const;

// ── Layer geometry contract ──────────────────────────────────────────
// The write bounds BaseLayerSchema enforces on every renderer. These used to
// be inline `.min()/.max()` literals duplicated in each schema copy AND
// hand-mirrored again in the web layer editor's clampLayerPatch — three
// declarations of one contract. Now the schemas and the editor clamp all
// read this table; the drift gate pins it against the backend's literal copy.

/** The geometry fields a layer patch may carry (x/y centre, w/h canvas fractions, scale, rotation, opacity). */
export const CREATOR_LAYER_GEOMETRY_FIELDS = [
  'x',
  'y',
  'width',
  'height',
  'scale',
  'rotation',
  'opacity',
] as const;

export const CREATOR_LAYER_GEOMETRY_LIMITS = {
  // Centre position in normalized 0–1 canvas coords (may bleed off-canvas).
  x: { min: -0.5, max: 1.5 },
  y: { min: -0.5, max: 1.5 },
  // Size as a fraction of the canvas on each axis.
  width: { min: 0.05, max: 2 },
  height: { min: 0.05, max: 2 },
  scale: { min: 0.2, max: 5 },
  rotation: { min: -360, max: 360 },
  opacity: { min: 0, max: 1 },
} as const;

// The bounds a document's output format may be authored at. `aspectRatio` is
// width / height, so 1 is square and anything below 1 is portrait. These used to
// be inline `.min()/.max()` literals in the native document schema, the web
// document schema and the route that accepts the document, plus a third copy as
// clamp constants in the renderers — four declarations of one contract, with
// nothing between them stopping a format one surface allowed from being rejected
// or silently clamped by another. The document schemas validate against this
// table and a canvas resize refuses anything outside it before it changes
// anything (frontend/src/creator/core/projectStore/composition/resizeAspect.ts);
// the backend keeps its literal copies, and the drift gate below pins them here.
export const CREATOR_CANVAS_ASPECT_LIMITS = {
  min: 0.3,
  max: 3,
} as const;
