import { z } from 'zod';
import { MAX_TEXT_COLOR_RANGES } from '../../../../../modules/thryft-media-export/src/textColorRanges';
import { TEXT_ANIMATION_IDS, TEXT_TREATMENT_IDS } from '../../../../../modules/thryft-media-export/src/textTreatments';
import { MOTION_EFFECT_IDS } from '../../../../../modules/thryft-media-export/src/motionEffects';
import { GRID_LAYOUT_MAX_INTRO_MS, GRID_LAYOUT_MAX_SIZE, GRID_LAYOUT_MIN_SIZE } from '../../../../../modules/thryft-media-export/src/gridLayout';
import type { GreenScreenRecipe } from '../../../../../modules/thryft-media-export/src/chromaKey';
import {
  DEFAULT_DRAW_TOOL,
  DEFAULT_EMOJI_STAMP_JITTER,
  DEFAULT_EMOJI_STAMP_SIZE,
  DEFAULT_EMOJI_STAMP_SPACING,
  DEFAULT_STROKE_COLOR,
  DEFAULT_STROKE_WIDTH,
} from '../../../../../modules/thryft-media-export/src/drawingDefaults';
// The speed bounds, easing set and curve record come from the same vendored
// contract the backend mirrors (`backend/api/src/lib/media/speedCurve.ts`) and
// both native export paths read the same numbers
// (`VideoExportRequestAnalysis.swift` / `.kt`). This file keeps the validator.
import {
  FREEZE_SPEED,
  SPEED_CURVE_EASINGS,
  SPEED_MAX,
  SPEED_MIN,
  type SpeedCurve,
  type SpeedCurveEasing,
  type SpeedPoint,
} from '../../../../../modules/thryft-media-export/src/speedCurve';
// Composition-local vocabularies — the same zero-import domain module the web
// port (web/src/lib/creator/document.ts) reads, so an enum member or geometry
// bound added on one surface cannot drift on the other. The drift gate
// packages/domain/creatorCompositionSchema.test.cjs asserts both schemas
// consume these and that the z.literal discriminants still match.
import {
  CREATOR_CONTENT_FITS,
  CREATOR_DECORATIVE_SHAPES,
  CREATOR_DRAW_TOOL_IDS,
  CREATOR_KEYFRAME_EASINGS,
  CREATOR_KEYFRAME_PROPERTIES,
  CREATOR_LAYER_GEOMETRY_LIMITS,
  CREATOR_MEDIA_TYPES,
  CREATOR_PRODUCT_AVAILABILITIES,
  CREATOR_TEXT_ALIGNMENTS,
  CREATOR_TEXT_BACKGROUND_STYLES,
  CREATOR_TEXT_EFFECT_IDS,
  CREATOR_TEXT_ENTRANCE_ANIMATIONS,
  CREATOR_TEXT_STYLE_IDS,
  CREATOR_TIME_FORMATS,
} from '../../../../../../packages/domain/creatorCompositionVocabulary';

// ── Layer payload schemas ──────────────────────────────────────────

// Effect node — a single adjustment/filter step in a media layer's effect stack.
// Used by the media layer `effects` field (Phase 8 render pipeline).
/**
 * Recipe nodes — the render-graph subset that registry effects
 * (`packages/domain/creatorEffectRegistry`) emit from `render(intensity)`. A
 * `filter` node persists its recipe so registry/composed effects survive
 * export and backend rendering even when the `id` is not one of the 10
 * named `FILTER_PRESET_MATRICES` presets. Without it, an unknown filter
 * id fails closed to identity and the authored effect silently drops.
 */
const CurvePointSchema = z.tuple([z.number(), z.number()]);

/** Bound on the base64 `data` payload of a recipe `lut` node — 256 KiB
 *  covers a 33³ table (~144 KB encoded) plus headroom while keeping a
 *  document field from carrying unbounded binary. */
const MAX_LUT_DATA_CHARS = 262144;

export const RecipeNodeSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('matrix'),
    matrix: z.array(z.number()).length(20),
  }),
  z.object({
    type: z.literal('adjust'),
    exposure: z.number().optional(),
    contrast: z.number().optional(),
    highlights: z.number().optional(),
    shadows: z.number().optional(),
    saturation: z.number().optional(),
    vibrance: z.number().optional(),
    temperature: z.number().optional(),
    tint: z.number().optional(),
    fade: z.number().optional(),
    vignette: z.number().optional(),
    sharpness: z.number().optional(),
    grain: z.number().optional(),
  }),
  z.object({
    type: z.literal('blur'),
    radius: z.number(),
  }),
  z.object({
    type: z.literal('grain'),
    amount: z.number(),
  }),
  z.object({
    type: z.literal('vignette'),
    amount: z.number(),
  }),
  // Tone curves — recipe-only (never a top-level effect node). Points are
  // [input, output] in 0..1, evaluated as a Fritsch–Carlson monotone cubic
  // by colorPipeline.evalCurve identically on every renderer.
  z.object({
    type: z.literal('curves'),
    master: z.array(CurvePointSchema).optional(),
    r: z.array(CurvePointSchema).optional(),
    g: z.array(CurvePointSchema).optional(),
    b: z.array(CurvePointSchema).optional(),
  }),
  // Packed 3-D LUT — base64 RGB8 in canonical lattice order (index
  // (r,g,b) at (g·size² + b·size + r)·3, matching bakeLut's strip layout).
  // This is the persistence form registry `ai:` effects need for inline
  // LUT recipes — RecipeNodeLike in colorPipeline already evaluates the
  // same shape on every renderer, so without this variant a layer whose
  // recipe carries a LUT node dropped wholesale in salvage. The data cap
  // bounds a single doc field (~144 KB for a 33³ table) without admitting
  // unbounded payloads.
  z.object({
    type: z.literal('lut'),
    size: z.number().int().min(2).max(64),
    data: z.string().min(1).max(MAX_LUT_DATA_CHARS),
  }),
]);
export type RecipeNode = z.infer<typeof RecipeNodeSchema>;

export const EffectNodeSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('filter'),
    id: z.string(),
    amount: z.number(),
    /** Baked render recipe (matrix/adjust/blur/grain/vignette/curves nodes
     *  at intensity 1) for registry effects. Absent for the named presets,
     *  which resolve by `id` through NAMED_FILTER_RECIPES. */
    recipe: z.array(RecipeNodeSchema).optional(),
  }),
  z.object({
    type: z.literal('adjust'),
    exposure: z.number().optional(),
    contrast: z.number().optional(),
    highlights: z.number().optional(),
    shadows: z.number().optional(),
    saturation: z.number().optional(),
    vibrance: z.number().optional(),
    temperature: z.number().optional(),
    tint: z.number().optional(),
    fade: z.number().optional(),
    vignette: z.number().optional(),
    sharpness: z.number().optional(),
    grain: z.number().optional(),
  }),
  z.object({
    type: z.literal('blur'),
    radius: z.number(),
  }),
  z.object({
    type: z.literal('vignette'),
    amount: z.number(),
  }),
]);

export type EffectNode = z.infer<typeof EffectNodeSchema>;

// Mask ref — alpha mask for true cutout (Phase 8 segmentation).
// Stored by ID in the document's asset registry; layers reference it via `maskRef`.
//
// Per §8.3: mask dimensions, source checksum, model/version, and manual
// refinements are persisted so the cutout is reproducible and auditable.
// The generated cutout is NOT a trustless permanent replacement for the
// original — the source image URI is preserved on the layer and the mask
// is applied non-destructively at render time.
export type MaskRef = {
  type: 'alpha-mask';
  uri: string;            // local mask URI
  sourceAssetId: string;  // original asset
  modelVersion?: string;  // segmentation model version
  featherPx?: number;     // edge feathering
  invert?: boolean;       // invert mask
  maskWidth?: number;     // mask pixel width (persisted for reproducibility)
  maskHeight?: number;    // mask pixel height (persisted for reproducibility)
  sourceChecksum?: string; // checksum of the source image (detect drift)
  strokeCount?: number;   // number of manual refinement strokes applied
};

// ── Per-layer animation keyframe model ───────────────────────────────
// The keyframe model is declared here and nowhere else. It is the same object
// that every layer payload accepts below, the same one the playback evaluator
// reads, and the same one the Poster keyframe panel authors.
//
// Before 2026-11-10 (wave 18) the model existed twice: here as inline enum
// literals inside each layer payload schema, and again as hand-written
// interfaces in `creator/poster/keyframes/KeyframeTypes.ts`. Two definitions
// of one persisted record is how field drift starts, and the second copy was
// the one the engine imported — a capability layer depending on a feature. The
// reference apps do not have this shape: eBay generates its contract types from
// one definition (10,718 classes under `fgql`), and Instagram's editor keeps
// the document model in `creation.base`/persistence rather than in one feature.
// The enums are named consts so the schema, the inferred types, and the editor
// cannot disagree without TypeScript saying so.
export const KEYFRAME_PROPERTIES = CREATOR_KEYFRAME_PROPERTIES;
export const KEYFRAME_EASINGS = CREATOR_KEYFRAME_EASINGS;

// `position` is the legacy X-axis track; `positionX`/`positionY` are the
// split-axis tracks the renderer and evaluator already apply (positionX wins
// over position for X). Both must persist or authored tracks are stripped.
export const KeyframePropertySchema = z.enum(KEYFRAME_PROPERTIES);
export const KeyframeEasingSchema = z.enum(KEYFRAME_EASINGS);

/** One keyed value on one animatable property of one layer. */
export const KeyframeSchema = z.object({
  id: z.string(),
  layerId: z.string(),
  property: KeyframePropertySchema,
  timeMs: z.number().min(0),
  value: z.number(),
  easing: KeyframeEasingSchema,
});

export type Keyframe = z.infer<typeof KeyframeSchema>;
export type KeyframeProperty = z.infer<typeof KeyframePropertySchema>;
export type KeyframeEasing = z.infer<typeof KeyframeEasingSchema>;

// ── Variable speed ramping model ─────────────────────────────────────
// The numbers, the easing set, the record and the sampling maths are declared once,
// in the shared media contract `modules/thryft-media-export/src/speedCurve.ts` —
// byte-identical at `backend/api/src/lib/media/speedCurve.ts` — because the preview,
// the server render and both native export paths all have to agree about them. What
// lives here is the validator a persisted document is checked against, built from
// those constants so the document and the engines cannot disagree about what a legal
// speed is. It is the arrangement the keyframe record, the grid-layout bounds and the
// text-recipe limits above already use.
//
// Two floors exist on purpose, and they are named:
//   - SPEED_MIN (0.25) is the lowest speed a control may author or clamp to;
//     SPEED_MAX (4.0) is the ceiling for both.
//   - FREEZE_SPEED (0.01) is the value a persisted curve *point* may hold so a
//     near-still authored on the curve survives the document. Curve points are
//     validated against FREEZE_SPEED, not SPEED_MIN; the scalar `speed` field is
//     validated against SPEED_MIN.
//
// The same two floors are what the backend accepts on the way in — that route
// imports these constants (`backend/api/src/routes/creatorDocuments.ts`) — and what
// both native paths validate on the way out: 0.01–4.0 in
// `frontend/modules/thryft-video-export/ios/VideoExportRequestAnalysis.swift` and
// `android/.../VideoExportRequestAnalysis.kt`. Until 2026-11-11 the server's renderer
// was the one place that clamped curve points up to SPEED_MIN, which silently
// reinterpreted a value it had just accepted: a hold authored at 0.01 sampled as 0.01
// in the preview and 0.25 in the export, and the FFmpeg segment boundaries were built
// from the reinterpreted numbers. That clamp now reads FREEZE_SPEED; the audio graph
// can express it (`buildAtempoChain` decomposes any speed below 0.5 into chained 0.5
// factors plus a residual), and the export itself has not been exercised here.
export { FREEZE_SPEED, SPEED_CURVE_EASINGS, SPEED_MAX, SPEED_MIN };
export type { SpeedCurve, SpeedCurveEasing, SpeedPoint };

export const SpeedCurveEasingSchema = z.enum(SPEED_CURVE_EASINGS);

/** One control point on a speed curve: a normalized clip position and a speed. */
export const SpeedCurvePointSchema = z.object({
  id: z.string(),
  position: z.number().min(0).max(1),
  speed: z.number().min(FREEZE_SPEED).max(SPEED_MAX),
});

/** An ordered list of control points plus the interpolation between them. */
export const SpeedCurveSchema = z.object({
  points: z.array(SpeedCurvePointSchema),
  easing: SpeedCurveEasingSchema,
});

/**
 * Resolves to `true` only while the record this schema validates and the record the
 * shared contract declares describe the same fields, in both directions. The
 * assignment below is the gate: add a field on one side only and `tsc` fails there
 * instead of the document validating and then rendering as something else.
 */
export type SpeedCurveContractConformance = [z.infer<typeof SpeedCurveSchema>] extends [SpeedCurve]
  ? [SpeedCurve] extends [z.infer<typeof SpeedCurveSchema>] ? true : never
  : never;
export const SPEED_CURVE_CONTRACT_CONFORMANCE: SpeedCurveContractConformance = true;

const TextFillSchema = z.object({
  space: z.literal('srgb'),
  r: z.number().min(0).max(1),
  g: z.number().min(0).max(1),
  b: z.number().min(0).max(1),
  a: z.number().min(0).max(1).default(1),
});

// Unbounded sRGB colour — the nested colour objects on text
// background/stroke/shadow. Factored to one declaration so the web port
// (web document.ts CreatorColorSchema — the identical shape) cannot drift;
// the composition drift gate asserts the two files declare it the same way.
const CreatorColorSchema = z.object({
  space: z.literal('srgb'),
  r: z.number(),
  g: z.number(),
  b: z.number(),
  a: z.number(),
});

const TextLayerPayloadSchema = z.object({
  text: z.string().min(1).max(500),
  textStyle: z.enum(CREATOR_TEXT_STYLE_IDS).default('clean'),
  // Canonical fill as structured RGBA (CreatorColor). Source of truth for
  // text color (spec 06_TEXT_TYPOGRAPHY §1). Optional — the migration
  // function and renderer default to white when absent, preserving
  // backward compat with legacy text layers that only have textColor.
  fill: TextFillSchema.optional(),
  // UTF-16 source offsets match native selection. Empty regions use `fill`.
  colorRanges: z.array(z.object({
    start: z.number().int().min(0),
    end: z.number().int().min(0),
    fill: TextFillSchema,
  }).refine(range => range.end > range.start, 'A text color range must contain text'))
    .max(MAX_TEXT_COLOR_RANGES).optional(),
  // Backward compat: legacy textColor string. Migrated to `fill` on load
  // by migrateTextLayerPayload. Kept optional so old documents validate.
  textColor: z.string().optional(),
  // Background/pill with real color + padding + radius (spec §1).
  background: z.object({
    color: CreatorColorSchema,
    radius: z.number().min(0).default(4),
    paddingX: z.number().min(0).default(8),
    paddingY: z.number().min(0).default(4),
    // Silhouette: absent/'block' = one rounded rect around the text box
    // (what every historical layer drew), 'highlight' = per-line joined
    // shape with rounded step corners (Snap-style caption highlight).
    style: z.enum(CREATOR_TEXT_BACKGROUND_STYLES).optional(),
  }).optional(),
  // Backward compat: legacy backgroundColor string.
  backgroundColor: z.string().optional(),
  // Stroke (outline) with real width + color (spec §1).
  stroke: z.object({
    color: CreatorColorSchema,
    width: z.number().min(0).max(20).default(2),
  }).optional(),
  // Shadow with real blur + offset + color (spec §1).
  shadow: z.object({
    color: CreatorColorSchema,
    blur: z.number().min(0).max(30).default(4),
    offsetX: z.number().default(0),
    offsetY: z.number().default(2),
  }).optional(),
  // Backward compat: legacy textEffect enum. Migrated to stroke/shadow
  // on load by migrateTextLayerPayload.
  textEffect: z.enum(CREATOR_TEXT_EFFECT_IDS).optional(),
  // Composed glyph treatment (IG text_* technique family — extrusion,
  // colour offset, hard offset, lift shadow). Rendered by stacking tinted
  // copies of the glyph silhouette behind the fill via the shared
  // evaluator in modules/thryft-media-export/src/textTreatments.ts —
  // identical on the canvas, the device exporter and the server renderer.
  // Distinct from the legacy `textEffect` enum: that field keeps its
  // stroke/shadow migration and never carries a treatment id. `.catch`
  // keeps a treatment written by a newer build from dropping the whole
  // layer in salvage — the text survives with the effect omitted.
  textTreatment: z.enum(TEXT_TREATMENT_IDS).optional().catch(undefined),
  // Typography
  fontFamilyId: z.string().optional(),
  // Explicit authoring width opts into proportional typography. Absent
  // on historical layers, whose original canvas appearance is retained.
  fontReferenceWidth: z.number().min(128).max(10000).optional(),
  fontWeight: z.union([z.string(), z.number()]).optional(),
  fontSize: z.number().min(8).max(200).optional(),
  bold: z.boolean().optional(),
  italic: z.boolean().optional(),
  underline: z.boolean().optional(),
  letterSpacing: z.number().optional(),
  lineHeight: z.number().min(0.8).max(3).optional(),
  alignment: z.enum(CREATOR_TEXT_ALIGNMENTS).default('center'),
  opacity: z.number().min(0).max(1).default(1),
  // Entrance/loop animation. The id list is published once in
  // thryft-media-export/src/textTreatments.ts so this schema and the
  // save-route schema accept the same vocabulary; `.catch` degrades an
  // unknown value (a newer build's id) to no animation rather than
  // dropping the layer. Playback-time only — export renders rest state.
  textAnimation: z.enum(TEXT_ANIMATION_IDS).optional().catch(undefined),
  // Animation timing for text layer entrance (Phase 8 motion)
  animation: z.object({
    type: z.enum(CREATOR_TEXT_ENTRANCE_ANIMATIONS),
    durationMs: z.number().min(0),
    delayMs: z.number().min(0).optional(),
  }).optional(),
  isCaption: z.boolean().optional(),
  // Emoji sticker — placed via the sticker browser rather than authored as
  // prose. Visually a text layer (the emoji glyph is the text), but the
  // tool-context resolver routes it to the sticker rail so font/align
  // tools are not offered on it.
  isEmojiSticker: z.boolean().optional(),
});

/**
 * The green-screen recipe as a persisted record. Named so it can be asserted against the contract it
 * persists: the keying maths, the defaults and the field meanings live in the shared chroma-key module,
 * and this is the document-side validator for the same record. Three hand-written copies of the shape
 * existed — here, in `creator/camera/GreenScreenSheet.tsx` (which authors it) and in the entry record
 * (which carries it from a camera session). The sheet and the entry record now use the contract; this
 * validator stays, because a document schema must bound what it accepts, and it is now tied to the
 * contract it bounds instead of being a fourth opinion about the same fields.
 */
export const GreenScreenRecipeSchema = z.object({
  backgroundUri: z.string(),
  keyColor: z.string(),
  tolerance: z.number().min(0).max(1),
  feather: z.number().min(0),
  // Spill suppression 0–1 (dominant-channel clamp). Optional — documents authored before the field
  // existed resolve DEFAULT_DESPILL in the shared contract, so the field round-trips without a migration.
  despill: z.number().min(0).max(1).optional(),
});

/** Same conformance gate as the speed curve above: a field added on either side fails `tsc` here rather
 *  than validating a document that then renders as something else. */
export type GreenScreenContractConformance = [z.infer<typeof GreenScreenRecipeSchema>] extends [GreenScreenRecipe]
  ? [GreenScreenRecipe] extends [z.infer<typeof GreenScreenRecipeSchema>] ? true : never
  : never;
export const GREEN_SCREEN_CONTRACT_CONFORMANCE: GreenScreenContractConformance = true;

const MediaLayerPayloadSchema = z.object({
  mediaUri: z.string(),
  /** Durable upload evidence for the primary media object. */
  mediaFinalizationId: z.string().optional(),
  mediaAssetId: z.string().optional(),
  // Set by web legacy-draft migration when the stored media URL still needs
  // a real upload receipt; declared so every authoring parse preserves it.
  legacyDraftNeedsReupload: z.boolean().optional(),
  mediaType: z.enum(CREATOR_MEDIA_TYPES).default('image'),
  contentFit: z.enum(CREATOR_CONTENT_FITS).default('cover'),
  thumbnailUri: z.string().optional(),
  thumbnailFinalizationId: z.string().optional(),
  thumbnailMediaAssetId: z.string().optional(),
  videoDurationMs: z.number().nullable().optional(),
  filterId: z.string().optional(),
  trimStartMs: z.number().min(0).optional(),
  trimEndMs: z.number().min(0).optional(),
  opacity: z.number().min(0).max(1).default(1),
  // Timeline operations (speed/volume) — Phase 8 timeline foundation
  speed: z.number().min(SPEED_MIN).max(SPEED_MAX).optional(),      // playback speed 0.25-4.0, default 1.0
  volume: z.number().min(0).max(1).optional(),         // audio volume 0.0-1.0, default 1.0
  // Variable speed curve — precise, dynamic speed ramping along a
  // customizable curve (Instagram Edits parity, August 2026). When present,
  // the renderer samples the curve to compute instantaneous speed at each
  // timeline position. Optional — absent on clips with a single constant speed.
  // The record itself is `SpeedCurveSchema` above: one definition, imported by
  // the projector, the timeline operations and the curve editor alike.
  speedCurve: SpeedCurveSchema.optional(),
  // Reverse playback (P1). When true, the clip plays from end to start.
  reversed: z.boolean().optional(),
  // Freeze frame (P1). When set, the clip holds on this timestamp (ms from
  // clip start) for `freezeDurationMs` before continuing playback. Used for
  // dramatic emphasis (Snapchat/Instagram Edits parity).
  freezeFrameMs: z.number().min(0).optional(),
  freezeDurationMs: z.number().min(0).max(10000).optional(),
  // Audio fade in/out (linear ramp) in milliseconds. Applied to the video's
  // embedded audio track. 0 = no fade. Max 5000ms (5s) matches
  // AudioFadeControls. These are committed via the AudioFadeControls sheet
  // and read by the playback pipeline to ramp volume at clip boundaries.
  fadeInMs: z.number().min(0).max(5000).optional(),
  fadeOutMs: z.number().min(0).max(5000).optional(),
  // Focal point for art-directed crops (AGENTS.md §4 — no blind `cover`).
  // Normalized 0–1 for both x and y. When present and contentFit is 'cover',
  // the renderer shifts the crop window so the focal point stays in frame.
  // Defaults to center (0.5, 0.5) when absent.
  focalPoint: z.object({
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
  }).optional(),
  // Green-screen (chroma key) capture metadata — the backdrop chosen in the green-screen sheet plus the
  // keying recipe, carried from capture through `CreatorInitialMedia.greenScreen` (owned by
  // `composition/entryMedia.ts`) so the composite re-renders identically in any engine that supports it.
  // `backgroundUri` is a media-bearing field: mediaReferenceWalker emits it with role
  // 'green-screen-background' so it uploads + binds a receipt like every other layer media path.
  greenScreen: GreenScreenRecipeSchema.optional(),
  /** Durable upload evidence for the green-screen background image. */
  greenScreenBackgroundFinalizationId: z.string().optional(),
  greenScreenBackgroundMediaAssetId: z.string().optional(),
  // Effect stack — ordered list of adjustments/filters applied to the media
  effects: z.array(EffectNodeSchema).optional(),
  // Motion effect — an animated transform overlay (handheld wobble,
  // ken-burns drift-zoom, zoom pulses, sway, settle) evaluated per frame
  // by the shared `motionEffects` evaluator in thryft-media-export (canvas
  // transform, viewer, and the backend FFmpeg staircase — NOT a recipe
  // color node). `.catch` keeps an id written by a newer build from
  // dropping the layer in salvage — the media survives, motion omitted.
  motionEffect: z.object({
    id: z.enum(MOTION_EFFECT_IDS),
    intensity: z.number().min(0).max(1).default(1),
  }).optional().catch(undefined),
  // Grid collage — a renderer-level LAYOUT, not a transform: the media
  // tiles into an N×N grid where every cell shows the whole layer
  // content (IG `video_grid_collage`/`video_static_grid`/`fract(uv*N)`
  // grammar). `size` is the square dimension (2–8); `introMs` is the
  // linear zoom-out reveal over the clip start (0 = static grid from
  // frame 1). Evaluated by the shared `gridLayout` module in
  // thryft-media-export: the Skia preview tiles via a repeat ImageShader,
  // still export tiles the fitted raster, and the backend tiles the video
  // stream via FFmpeg split+xstack. `.catch` keeps a value written by a
  // newer build from dropping the layer in salvage.
  gridLayout: z.object({
    size: z.number().int().min(GRID_LAYOUT_MIN_SIZE).max(GRID_LAYOUT_MAX_SIZE),
    introMs: z.number().min(0).max(GRID_LAYOUT_MAX_INTRO_MS).default(0),
  }).optional().catch(undefined),
});

const ProductLayerPayloadSchema = z.object({
  listingId: z.string().min(1),
  snapshotTitle: z.string().default(''),
  snapshotImageUrl: z.string().optional(),
  snapshotMediaFinalizationId: z.string().optional(),
  snapshotMediaAssetId: z.string().optional(),
  snapshotPriceGbp: z.number().optional(),
  availability: z.enum(CREATOR_PRODUCT_AVAILABILITIES).default('active'),
  hotspotLabel: z.string().optional(),
});

const MentionLayerPayloadSchema = z.object({
  userId: z.string().min(1),
  username: z.string().min(1),
});

const LookLayerPayloadSchema = z.object({
  lookId: z.string().min(1),
  snapshotCaption: z.string().default(''),
  snapshotImageUrl: z.string().optional(),
  snapshotMediaFinalizationId: z.string().optional(),
  snapshotMediaAssetId: z.string().optional(),
});

const VoteLayerPayloadSchema = z.object({
  question: z.string().min(1).max(100),
  options: z.array(z.object({ id: z.string(), label: z.string().min(1).max(50) })).min(2).max(4),
  votes: z.array(z.number()).optional(),
  timerMs: z.number().min(1000).max(604800000).optional(),
  backgroundColor: z.string().optional(),
});

// Quiz sticker — multiple-choice with a correct answer (Instagram 2026 parity)
const QuizLayerPayloadSchema = z.object({
  question: z.string().min(1).max(100),
  options: z.array(z.object({ id: z.string(), label: z.string().min(1).max(50) })).min(2).max(4),
  correctOptionId: z.string().min(1),
  emoji: z.string().default('🎯'),
  timerMs: z.number().min(1000).max(604800000).optional(),
});

// Question box sticker — open-ended text responses (Instagram 2026 parity)
const QuestionLayerPayloadSchema = z.object({
  prompt: z.string().min(1).max(100),
  placeholder: z.string().max(80).default('Type something...'),
  backgroundColor: z.string().default('#9b0202'),
  textColor: z.string().default('#ffffff'),
  timerMs: z.number().min(1000).max(604800000).optional(),
});

// Emoji slider sticker — intensity measurement (Instagram 2026 parity)
const EmojiSliderLayerPayloadSchema = z.object({
  question: z.string().min(1).max(80),
  emoji: z.string().default('😍'),
  endLabel: z.string().max(20).default(''),
  sliderColor: z.string().default('#C9A46A'),
});

// Countdown sticker — count down to a date/time (Instagram 2026 parity)
// The default ground is `#C9A46A`; white on it is 2.33:1, so the default ink is
// the dark one. `surfaces/pickers/stickerInk.ts` measures the same pairing for
// every ground a sheet offers, and a payload built without a sheet - an import,
// a server-created draft - gets the pair these defaults state.
const CountdownLayerPayloadSchema = z.object({
  label: z.string().min(1).max(40),
  endDateTime: z.string().datetime(),
  color: z.string().default('#C9A46A'),
  textColor: z.string().default('#000000'),
});

// Link sticker — clickable URL with custom CTA text (Instagram 2026 parity)
// See the countdown note: the default ground and the default ink are one pair,
// measured against each other (2.33:1 is what white on `#C9A46A` reaches).
const LinkLayerPayloadSchema = z.object({
  url: z.string().url(),
  ctaText: z.string().max(40).default('Link'),
  backgroundColor: z.string().default('#C9A46A'),
  textColor: z.string().default('#000000'),
});

// Location sticker — place name with optional place ID (Instagram/Snapchat parity)
const LocationLayerPayloadSchema = z.object({
  placeName: z.string().min(1).max(80),
  placeId: z.string().optional(),
  countryCode: z.string().max(3).optional(),
});

// Hashtag sticker — clickable hashtag (Instagram parity)
// Same pairing as the countdown and the link above.
const HashtagLayerPayloadSchema = z.object({
  tag: z.string().min(1).max(100),
  backgroundColor: z.string().default('#C9A46A'),
  textColor: z.string().default('#000000'),
});

// Time sticker — current timestamp, live-updating (Instagram/Snapchat parity)
const TimeLayerPayloadSchema = z.object({
  displayTime: z.string().default(() => new Date().toISOString()),
  format: z.enum(CREATOR_TIME_FORMATS).default('time'),
  // The clock string the author saw when the sticker was placed. Stored so all
  // three renderers draw the same words regardless of the host locale that
  // happens to run them; documents without it fall back to formatting
  // `displayTime` on the engine that draws them.
  label: z.string().max(48).optional(),
  textColor: z.string().default('#ffffff'),
  backgroundColor: z.string().optional(),
});

// Weather sticker — current conditions at a location (Instagram/Snapchat parity)
const WeatherLayerPayloadSchema = z.object({
  temperature: z.number(),
  condition: z.string().min(1).max(40),
  locationName: z.string().max(80).default(''),
  emoji: z.string().default('☀️'),
  textColor: z.string().default('#ffffff'),
  backgroundColor: z.string().optional(),
});

const DecorativeLayerPayloadSchema = z.object({
  shape: z.enum(CREATOR_DECORATIVE_SHAPES),
  color: z.string().default('#ffffff'),
  fillColor: z.string().optional(),
  /** Ionicons glyph name when the sticker is icon-based (arrows, symbols,
   *  decorative icons). When set, the renderer draws this glyph — the
   *  picked sticker — instead of the generic `shape` primitive. */
  icon: z.string().optional(),
  opacity: z.number().min(0).max(1).default(1),
});

// Draw layer — freehand strokes. The tool list is `CREATOR_DRAW_TOOL_IDS` (the brush catalog's ids), not a
// list restated here. Points are normalized 0-1 relative to layer bounds.
const DrawStrokeSchema = z.object({
  points: z.array(z.object({ x: z.number(), y: z.number() })),
  color: z.string().default(DEFAULT_STROKE_COLOR),
  width: z.number().min(0.05).max(10000).default(DEFAULT_STROKE_WIDTH),
  opacity: z.number().min(0).max(1).optional(),
  tool: z.enum(CREATOR_DRAW_TOOL_IDS).default(DEFAULT_DRAW_TOOL),
  // Emoji brush config — present only when tool === 'emoji'.
  emoji: z.string().optional(),
  // These are authored units, not the physical slider range. Transformed
  // layers legitimately store smaller values to retain the chosen screen size.
  // The value a stroke recovers to is `modules/thryft-media-export/src/drawingDefaults.ts` — the same file
  // the web schema defaults to, the migration seam reads, and both renderers read. A stored record and the
  // picture drawn from it cannot disagree about what an omitted field meant.
  emojiSize: z.number().positive().max(10000).default(DEFAULT_EMOJI_STAMP_SIZE),
  emojiSpacing: z.number().positive().max(10000).default(DEFAULT_EMOJI_STAMP_SPACING),
  emojiJitter: z.number().min(0).max(1).default(DEFAULT_EMOJI_STAMP_JITTER),
  emojiRotation: z.number().min(0).max(180).optional(),
  emojiArtworkId: z.string().max(80).optional(),
  // Logical size of the drawing surface the stroke was authored on — emoji
  // size/spacing are authored in those pixels and scaled by the renderer's
  // layer size. Optional for backward compatibility with strokes saved
  // before the workspace tracked its dimensions.
  sourceWidth: z.number().optional(),
  sourceHeight: z.number().optional(),
});

const DrawLayerPayloadSchema = z.object({
  strokes: z.array(DrawStrokeSchema).default([]),
  opacity: z.number().min(0).max(1).default(1),
});

// GIF layer — animated sticker from GIPHY search
const GifLayerPayloadSchema = z.object({
  gifUrl: z.string(),
  stillUrl: z.string().optional(),
  stillFinalizationId: z.string().optional(),
  stillMediaAssetId: z.string().optional(),
  altText: z.string().max(100).default(''),
  source: z.string().optional(),
  opacity: z.number().min(0).max(1).default(1),
});

// Music layer — track sticker (Instagram-style music sticker) and
// timeline audio citizen (spec 09_POSTER_TIMELINE_CAMERA_AUDIO §10).
// Extended for timeline integration: volume, fades, trim, and a
// timeRange so the music track is a real timeline citizen rather than
// just a sticker.
const MusicLayerPayloadSchema = z.object({
  trackName: z.string().min(1).max(120),
  artistName: z.string().max(120).default(''),
  artworkUrl: z.string().optional(),
  previewUrl: z.string().optional(),
  // Upload receipts for the audio + artwork assets — mediaReferenceWalker
  // emits them with roles 'music-audio' / 'music-artwork' so they upload,
  // bind receipts, and pass server coverage like every other media path.
  previewFinalizationId: z.string().optional(),
  previewMediaAssetId: z.string().optional(),
  artworkFinalizationId: z.string().optional(),
  artworkMediaAssetId: z.string().optional(),
  trackId: z.string().optional(),
  startOffsetMs: z.number().min(0).optional(),
  durationMs: z.number().min(1000).optional(),
  isExplicit: z.boolean().optional(),
  opacity: z.number().min(0).max(1).default(1),
  // ── Timeline integration (spec 09 §10 P0) ──
  // Volume for the music track, separate from the original video audio.
  volume: z.number().min(0).max(1).default(1),
  // Fade in/out (linear ramp) in milliseconds.
  fadeInMs: z.number().min(0).default(0),
  fadeOutMs: z.number().min(0).default(0),
  // Trim: where in the source track playback starts/ends.
  trimStartMs: z.number().min(0).optional(),
  trimEndMs: z.number().min(0).optional(),
  // Mix volume for the video's original audio (0.0–1.0; 0 mutes it).
  // Authored in the audio sheet alongside the track mix; the export
  // contract carries it as a mixdown parameter for the backend render
  // (partial volume is not expressible as the contract's mute flag).
  originalVolume: z.number().min(0).max(1).optional(),
  // Audio ducking (P1) — when enabled, original/background audio is
  // lowered to `duckingLevel` while this track plays.
  duckingEnabled: z.boolean().optional(),
  duckingLevel: z.number().min(0).max(1).optional(),
  // Timeline time range — when the music track is visible/audible
  // within the composition. Inherits from BaseLayerSchema.timeRange
  // but duplicated here for explicit music-layer access.
  timeRange: z.object({
    startMs: z.number(),
    endMs: z.number(),
  }).optional(),
});

// ── Base layer schema ──────────────────────────────────────────────

const BaseLayerSchema = z.object({
  id: z.string().min(1),
  // Geometry bounds come from the shared composition vocabulary — the same
  // table the web port's BaseLayerSchema and the editor's clampLayerPatch
  // read, so the write contract cannot drift between surfaces.
  x: z.number().min(CREATOR_LAYER_GEOMETRY_LIMITS.x.min).max(CREATOR_LAYER_GEOMETRY_LIMITS.x.max).default(0.5),
  y: z.number().min(CREATOR_LAYER_GEOMETRY_LIMITS.y.min).max(CREATOR_LAYER_GEOMETRY_LIMITS.y.max).default(0.5),
  width: z.number().min(CREATOR_LAYER_GEOMETRY_LIMITS.width.min).max(CREATOR_LAYER_GEOMETRY_LIMITS.width.max).default(0.4),
  height: z.number().min(CREATOR_LAYER_GEOMETRY_LIMITS.height.min).max(CREATOR_LAYER_GEOMETRY_LIMITS.height.max).default(0.4),
  scale: z.number().min(CREATOR_LAYER_GEOMETRY_LIMITS.scale.min).max(CREATOR_LAYER_GEOMETRY_LIMITS.scale.max).default(1),
  rotation: z.number().min(CREATOR_LAYER_GEOMETRY_LIMITS.rotation.min).max(CREATOR_LAYER_GEOMETRY_LIMITS.rotation.max).default(0),
  zIndex: z.number().int().default(0),
  locked: z.boolean().default(false),
  hidden: z.boolean().default(false),
  opacity: z.number().min(CREATOR_LAYER_GEOMETRY_LIMITS.opacity.min).max(CREATOR_LAYER_GEOMETRY_LIMITS.opacity.max).default(1),
  // Per §8.3: auto-layout NEVER silently moves a manually positioned
  // object after the creator has edited. This flag is set to true when
  // the user manually drags, scales, or rotates a layer. Auto-layout
  // skips layers with this flag set, preserving authored positions.
  // Optional — absent (undefined) is treated as false (auto-arrangeable).
  manuallyPositioned: z.boolean().optional(),
  // Timed overlay range for Poster timeline (Phase 8). When present, the layer
  // is only visible during this time window within the page's clip.
  timeRange: z.object({
    startMs: z.number(),
    endMs: z.number(),
  }).optional(),
  // Reference to a MaskRef (alpha mask) stored in the document's asset
  // registry, enabling true cutout via segmentation (Phase 8).
  maskRef: z.string().optional(),
  // Upload receipts for the mask PNG — the mask is a media-bearing ref
  // walked by walkMediaReferences (role 'mask'), so the cutout asset is
  // uploaded and coverage-verified like every other media reference.
  maskFinalizationId: z.string().optional(),
  maskMediaAssetId: z.string().optional(),
  // Per-layer animation keyframes (Phase 9). When present, the composer
  // interpolates the keyed properties between keyframes over the layer's
  // timeline. Optional — absent on layers without keyframe animation.
  keyframes: z.array(KeyframeSchema).optional(),
  // Object pin — binds this layer to a normalized anchor point on another
  // (typically media) layer so it follows that point as the target layer
  // moves/scales/rotates over time via keyframes. Optional — absent on
  // layers that are not pinned. The pin-resolution module lives in git
  // history (StickerPinTracker) — reintroduce it when a UI wires pinning
  // end-to-end (anchor pick → render resolve → publish parity).
  pin: z.object({
    layerId: z.string().min(1),
    anchor: z.object({
      x: z.number().min(0).max(1),
      y: z.number().min(0).max(1),
    }),
  }).optional(),
  // Clip anchor — binds this overlay/timed layer to a specific media clip
  // so it follows the clip when the clip is reordered, trimmed, or split.
  // When absent, the overlay's timeRange is relative to the page/clip it
  // lives on (legacy behavior). When present, the overlay's timeRange is
  // relative to the anchored clip's start, and the overlay moves with
  // the clip on reorder. See PosterComposerScreen overlay derivation.
  clipId: z.string().optional(),
});

// Adjustment layer payload — applies an effect stack as an adjustment
// layer across the whole timeline (Meta Edits August 2026 feature).
// Unlike visible layers, an adjustment layer is not rendered directly;
// instead, its effects are merged with each clip's own effects during
// playback. The `scope` field controls which clips the adjustment
// applies to: 'all' for every clip, or an explicit list of clip IDs.
const AdjustmentLayerPayloadSchema = z.object({
  // The ordered effect stack to apply to targeted clips.
  effects: z.array(EffectNodeSchema).default([]),
  // Which clips this adjustment layer applies to.
  // 'all' = every clip in the timeline; { clipIds } = only the listed clips.
  scope: z.union([
    z.literal('all'),
    z.object({ clipIds: z.array(z.string()) }),
  ]).default('all'),
  // Whether the adjustment layer is active.
  enabled: z.boolean().default(true),
  // Blend opacity for the effect (0..1). At 1, the full effect is
  // applied; at 0, no effect is applied. Intermediate values blend
  // the effect with the original via intensity interpolation.
  opacity: z.number().min(0).max(1).default(1),
});

// ── Discriminated union of layer types ─────────────────────────────

export const CreatorLayerSchema = z.discriminatedUnion('type', [
  BaseLayerSchema.extend({ type: z.literal('media'), payload: MediaLayerPayloadSchema }),
  BaseLayerSchema.extend({ type: z.literal('text'), payload: TextLayerPayloadSchema }),
  BaseLayerSchema.extend({ type: z.literal('product'), payload: ProductLayerPayloadSchema }),
  BaseLayerSchema.extend({ type: z.literal('mention'), payload: MentionLayerPayloadSchema }),
  BaseLayerSchema.extend({ type: z.literal('look'), payload: LookLayerPayloadSchema }),
  BaseLayerSchema.extend({ type: z.literal('vote'), payload: VoteLayerPayloadSchema }),
  BaseLayerSchema.extend({ type: z.literal('quiz'), payload: QuizLayerPayloadSchema }),
  BaseLayerSchema.extend({ type: z.literal('question'), payload: QuestionLayerPayloadSchema }),
  BaseLayerSchema.extend({ type: z.literal('emojiSlider'), payload: EmojiSliderLayerPayloadSchema }),
  BaseLayerSchema.extend({ type: z.literal('countdown'), payload: CountdownLayerPayloadSchema }),
  BaseLayerSchema.extend({ type: z.literal('decorative'), payload: DecorativeLayerPayloadSchema }),
  BaseLayerSchema.extend({ type: z.literal('draw'), payload: DrawLayerPayloadSchema }),
  BaseLayerSchema.extend({ type: z.literal('gif'), payload: GifLayerPayloadSchema }),
  BaseLayerSchema.extend({ type: z.literal('music'), payload: MusicLayerPayloadSchema }),
  BaseLayerSchema.extend({ type: z.literal('link'), payload: LinkLayerPayloadSchema }),
  BaseLayerSchema.extend({ type: z.literal('location'), payload: LocationLayerPayloadSchema }),
  BaseLayerSchema.extend({ type: z.literal('hashtag'), payload: HashtagLayerPayloadSchema }),
  BaseLayerSchema.extend({ type: z.literal('time'), payload: TimeLayerPayloadSchema }),
  BaseLayerSchema.extend({ type: z.literal('weather'), payload: WeatherLayerPayloadSchema }),
  BaseLayerSchema.extend({ type: z.literal('adjustment'), payload: AdjustmentLayerPayloadSchema }),
]);

export type CreatorLayer = z.infer<typeof CreatorLayerSchema>;

export type LayerType = CreatorLayer['type'];

// ── Adjustment layer (Meta Edits August 2026) ───────────────────────
// Convenience type for the adjustment layer payload and the layer itself.
export type AdjustmentLayerPayload = z.infer<typeof AdjustmentLayerPayloadSchema>;
export type AdjustmentLayer = Extract<CreatorLayer, { type: 'adjustment' }>;

// ── Named single-type layer aliases ──────────────────────────────────
// Derived from the union so a picker, a canvas renderer, an export adapter and a
// migration all narrow the same record the schema validates. Before this block,
// `textAppearance.ts` and `textLayerFit.ts` each carried their own
// `Extract<CreatorLayer, { type: 'text' }>` and `replaceMediaLayer.ts` its own
// media one — three private ideas of the same document object, and the text
// layer was re-exported from a feature so the record layer could name it.
export type TextLayerPayload = z.infer<typeof TextLayerPayloadSchema>;
export type TextLayer = Extract<CreatorLayer, { type: 'text' }>;
export type MediaLayer = Extract<CreatorLayer, { type: 'media' }>;
