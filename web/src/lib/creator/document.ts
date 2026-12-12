/**
 * CreatorDocument schema — web port of the native composition contract
 * (frontend/src/creator/core/projectStore/composition/{document,layers,
 * pages,metadata,constants}.ts). Verbatim field-for-field: a document
 * that validates on the native viewer must validate here, or the web
 * poster viewer would degrade an authored frame to raw media.
 *
 * The publish pipeline stores this document on the story
 * (`compositionDocument`, posters.ts) so viewers render the same
 * WYSIWYG composition the author built — pages map 1:1 to story
 * frames; layers carry normalized geometry (x/y = centre, width/height
 * as canvas fractions, scale, rotation, zIndex).
 *
 * Rendering support lives in
 * components/poster/composition/PosterCompositionCanvas — every layer
 * type the publish path can emit is drawn there except `adjustment`,
 * which is an effect container with no visual of its own (the native
 * render dispatch returns null for it too).
 */

import { z } from 'zod';
// Shared media-contract vocabularies — the same zero-import modules the
// native composition schema and the byte-mirrored backend copy read. Importing
// them (rather than re-listing the enums) is what keeps this port from
// drifting again: a capability added on native validates here on the same
// commit that adds it there.
import {
  FREEZE_SPEED,
  SPEED_CURVE_EASINGS,
  SPEED_MAX,
  SPEED_MIN,
} from '../../../../frontend/modules/thryft-media-export/src/speedCurve';
import {
  TEXT_ANIMATION_IDS,
  TEXT_TREATMENT_IDS,
} from '../../../../frontend/modules/thryft-media-export/src/textTreatments';
import { MOTION_EFFECT_IDS } from '../../../../frontend/modules/thryft-media-export/src/motionEffects';
import {
  GRID_LAYOUT_MAX_INTRO_MS,
  GRID_LAYOUT_MAX_SIZE,
  GRID_LAYOUT_MIN_SIZE,
} from '../../../../frontend/modules/thryft-media-export/src/gridLayout';
import { MAX_TEXT_COLOR_RANGES } from '../../../../frontend/modules/thryft-media-export/src/textColorRanges';
import {
  DEFAULT_DRAW_TOOL,
  DEFAULT_EMOJI_STAMP_JITTER,
  DEFAULT_EMOJI_STAMP_SIZE,
  DEFAULT_EMOJI_STAMP_SPACING,
  DEFAULT_STROKE_COLOR,
  DEFAULT_STROKE_WIDTH,
} from '../../../../frontend/modules/thryft-media-export/src/drawingDefaults';
// Composition-local vocabularies — the same zero-import domain module the
// native composition schema reads, so an enum member added on native cannot
// drift here. The drift gate packages/domain/creatorCompositionSchema.test.cjs
// asserts both schemas consume these consts and that the z.literal
// discriminants still match.
import {
  CREATOR_BACKGROUND_TYPES,
  CREATOR_CANVAS_ASPECT_LIMITS,
  CREATOR_CHROME_THEMES,
  CREATOR_CONTENT_FITS,
  CREATOR_DECORATIVE_SHAPES,
  CREATOR_DOCUMENT_TYPES,
  CREATOR_DRAW_TOOL_IDS,
  CREATOR_KEYFRAME_EASINGS,
  CREATOR_KEYFRAME_PROPERTIES,
  CREATOR_LAYER_GEOMETRY_FIELDS,
  CREATOR_LAYER_GEOMETRY_LIMITS,
  CREATOR_MEDIA_TYPES,
  CREATOR_PRODUCT_AVAILABILITIES,
  CREATOR_TEXT_ALIGNMENTS,
  CREATOR_TEXT_BACKGROUND_STYLES,
  CREATOR_TEXT_EFFECT_IDS,
  CREATOR_TEXT_ENTRANCE_ANIMATIONS,
  CREATOR_TEXT_STYLE_IDS,
  CREATOR_TIME_FORMATS,
  CREATOR_VISIBILITIES,
} from '../../../../packages/domain/creatorCompositionVocabulary';

// ── Canonical aspect-ratio constants ───────────────────────────────
// aspectRatio is ALWAYS width / height.
// Poster (Stories) default: 9:16 portrait → 9 / 16 = 0.5625
// Look default: 4:5 portrait → 4 / 5 = 0.8
export const POSTER_DEFAULT_ASPECT_RATIO = 9 / 16; // 0.5625
export const LOOK_DEFAULT_ASPECT_RATIO = 4 / 5; // 0.8

// ── Default background colors ──────────────────────────────────────
// Used to detect whether the canvas background is still the factory
// default (no user customisation). When a full-bleed media layer is
// present AND the background is still the default, the renderer skips
// the background fill — the media IS the canvas surface, not a layer
// on top of a card.
export const LOOK_DEFAULT_BACKGROUND = '#000000';
export const POSTER_DEFAULT_BACKGROUND = '#1a1a1a';

// Max UTF-16 colour ranges per text layer — imported from the shared
// textColorRanges module above (was a local 2048 copy of the same bound).

/** [input, output] pair in 0..1 — the `curves` recipe node's point shape,
 *  evaluated as a Fritsch–Carlson monotone cubic by colorPipeline on every
 *  renderer (native layers.ts CurvePointSchema). */
const CurvePointSchema = z.tuple([z.number(), z.number()]);

// ── Layer payload schemas ──────────────────────────────────────────

/** Recipe nodes — persisted render-graph steps for registry effects. */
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
  // [input, output] in 0..1, evaluated identically on every renderer.
  z.object({
    type: z.literal('curves'),
    master: z.array(CurvePointSchema).optional(),
    r: z.array(CurvePointSchema).optional(),
    g: z.array(CurvePointSchema).optional(),
    b: z.array(CurvePointSchema).optional(),
  }),
  // Packed 3-D LUT — base64 RGB8 in canonical lattice order. Mirrors the
  // frontend RecipeNodeSchema variant added for registry `ai:` inline LUT
  // recipes; without it the web parse drops layers carrying them.
  z.object({
    type: z.literal('lut'),
    size: z.number().int().min(2).max(64),
    data: z.string().min(1).max(262144),
  }),
]);
export type RecipeNode = z.infer<typeof RecipeNodeSchema>;

export const EffectNodeSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('filter'),
    id: z.string(),
    amount: z.number(),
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

const TextFillSchema = z.object({
  space: z.literal('srgb'),
  r: z.number().min(0).max(1),
  g: z.number().min(0).max(1),
  b: z.number().min(0).max(1),
  a: z.number().min(0).max(1).default(1),
});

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
  // Canonical fill as structured RGBA. Source of truth for text colour;
  // optional — legacy text layers that only carry textColor still
  // validate (the renderer defaults to white when both are absent).
  fill: TextFillSchema.optional(),
  // UTF-16 source offsets match native selection. Empty regions use `fill`.
  colorRanges: z
    .array(
      z
        .object({
          start: z.number().int().min(0),
          end: z.number().int().min(0),
          fill: TextFillSchema,
        })
        .refine((range) => range.end > range.start, {
          message: 'A text color range must contain text',
        }),
    )
    .max(MAX_TEXT_COLOR_RANGES)
    .optional(),
  // Backward compat: legacy textColor string.
  textColor: z.string().optional(),
  // Background/pill with real color + padding + radius.
  background: z
    .object({
      color: CreatorColorSchema,
      radius: z.number().min(0).default(4),
      paddingX: z.number().min(0).default(8),
      paddingY: z.number().min(0).default(4),
      // 'block' = one rounded rect around the text box, 'highlight' =
      // per-line joined shape (Snap-style caption highlight).
      style: z.enum(CREATOR_TEXT_BACKGROUND_STYLES).optional(),
    })
    .optional(),
  // Backward compat: legacy backgroundColor string.
  backgroundColor: z.string().optional(),
  // Stroke (outline) with real width + color.
  stroke: z
    .object({
      color: CreatorColorSchema,
      width: z.number().min(0).max(20).default(2),
    })
    .optional(),
  // Shadow with real blur + offset + color.
  shadow: z
    .object({
      color: CreatorColorSchema,
      blur: z.number().min(0).max(30).default(4),
      offsetX: z.number().default(0),
      offsetY: z.number().default(2),
    })
    .optional(),
  // Backward compat: legacy textEffect enum.
  textEffect: z.enum(CREATOR_TEXT_EFFECT_IDS).optional(),
  // Composed treatment — the id list is owned by the shared
  // thryft-media-export textTreatments module (imported above), the same
  // source the native schema and the save route read. `.catch` keeps a
  // treatment written by a newer build from dropping the whole layer in
  // salvage — the text survives with the effect omitted.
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
  // Entrance/loop animation — id list owned by the shared textTreatments
  // module; `.catch` degrades an unknown value (a newer build's id) to no
  // animation rather than dropping the layer. Playback-time only — export
  // renders rest state.
  textAnimation: z.enum(TEXT_ANIMATION_IDS).optional().catch(undefined),
  animation: z
    .object({
      type: z.enum(CREATOR_TEXT_ENTRANCE_ANIMATIONS),
      durationMs: z.number().min(0),
      delayMs: z.number().min(0).optional(),
    })
    .optional(),
  isCaption: z.boolean().optional(),
  // Emoji sticker — placed via the sticker browser rather than authored as
  // prose. Visually a text layer; the tool-context resolver routes it to
  // the sticker rail so font/align tools are not offered on it.
  isEmojiSticker: z.boolean().optional(),
});

/**
 * The green-screen recipe as a persisted record — mirrors the native
 * GreenScreenRecipeSchema (bounded validator for the shared chromaKey
 * contract; the field meanings and defaults live there).
 */
const GreenScreenRecipeSchema = z.object({
  backgroundUri: z.string(),
  keyColor: z.string(),
  tolerance: z.number().min(0).max(1),
  feather: z.number().min(0),
  // Spill suppression 0–1 (dominant-channel clamp). Optional — documents
  // authored before the field existed resolve the contract default.
  despill: z.number().min(0).max(1).optional(),
});

const MediaLayerPayloadSchema = z.object({
  mediaUri: z.string(),
  mediaFinalizationId: z.string().optional(),
  mediaAssetId: z.string().optional(),
  // Set by legacy-draft migration when the stored media URL still needs a
  // real upload receipt; declared so every authoring parse preserves it.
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
  // Two floors, both from the shared contract: SPEED_MIN/SPEED_MAX bound the
  // scalar field; curve POINTS may hold FREEZE_SPEED so an authored near-still
  // survives the document (native layers.ts documents why they differ).
  speed: z.number().min(SPEED_MIN).max(SPEED_MAX).optional(),
  volume: z.number().min(0).max(1).optional(),
  speedCurve: z
    .object({
      points: z.array(
        z.object({
          id: z.string(),
          position: z.number().min(0).max(1),
          speed: z.number().min(FREEZE_SPEED).max(SPEED_MAX),
        }),
      ),
      easing: z.enum(SPEED_CURVE_EASINGS),
    })
    .optional(),
  reversed: z.boolean().optional(),
  freezeFrameMs: z.number().min(0).optional(),
  freezeDurationMs: z.number().min(0).max(10000).optional(),
  fadeInMs: z.number().min(0).max(5000).optional(),
  fadeOutMs: z.number().min(0).max(5000).optional(),
  // Green-screen (chroma key) capture metadata + its upload receipts —
  // carried from capture so the composite re-renders identically in any
  // engine that supports it (native layers.ts GreenScreenRecipeSchema).
  greenScreen: GreenScreenRecipeSchema.optional(),
  greenScreenBackgroundFinalizationId: z.string().optional(),
  greenScreenBackgroundMediaAssetId: z.string().optional(),
  // Focal point for art-directed crops. Normalized 0–1 for both x and y.
  // Only meaningful when contentFit is 'cover'; defaults to centre.
  focalPoint: z
    .object({
      x: z.number().min(0).max(1),
      y: z.number().min(0).max(1),
    })
    .optional(),
  // Effect stack — ordered list of adjustments/filters applied to the media.
  effects: z.array(EffectNodeSchema).optional(),
  // Motion effect — animated transform overlay (handheld wobble, ken-burns
  // drift-zoom, zoom pulses, sway, settle). `.catch` keeps an id written by
  // a newer build from dropping the layer in salvage — media survives,
  // motion omitted (native layers.ts).
  motionEffect: z
    .object({
      id: z.enum(MOTION_EFFECT_IDS),
      intensity: z.number().min(0).max(1).default(1),
    })
    .optional()
    .catch(undefined),
  // Grid collage — renderer-level LAYOUT: the media tiles into an N×N grid.
  // `.catch` degrades newer-build values the same way motionEffect does.
  gridLayout: z
    .object({
      size: z.number().int().min(GRID_LAYOUT_MIN_SIZE).max(GRID_LAYOUT_MAX_SIZE),
      introMs: z.number().min(0).max(GRID_LAYOUT_MAX_INTRO_MS).default(0),
    })
    .optional()
    .catch(undefined),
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
  options: z
    .array(z.object({ id: z.string(), label: z.string().min(1).max(50) }))
    .min(2)
    .max(4),
  votes: z.array(z.number()).optional(),
  timerMs: z.number().min(1000).max(604800000).optional(),
  backgroundColor: z.string().optional(),
});

const QuizLayerPayloadSchema = z.object({
  question: z.string().min(1).max(100),
  options: z
    .array(z.object({ id: z.string(), label: z.string().min(1).max(50) }))
    .min(2)
    .max(4),
  correctOptionId: z.string().min(1),
  emoji: z.string().default('🎯'),
  timerMs: z.number().min(1000).max(604800000).optional(),
});

const QuestionLayerPayloadSchema = z.object({
  prompt: z.string().min(1).max(100),
  placeholder: z.string().max(80).default('Type something...'),
  backgroundColor: z.string().default('#9b0202'),
  textColor: z.string().default('#ffffff'),
  timerMs: z.number().min(1000).max(604800000).optional(),
});

const EmojiSliderLayerPayloadSchema = z.object({
  question: z.string().min(1).max(80),
  emoji: z.string().default('😍'),
  endLabel: z.string().max(20).default(''),
  sliderColor: z.string().default('#C9A46A'),
});

const CountdownLayerPayloadSchema = z.object({
  label: z.string().min(1).max(40),
  endDateTime: z.iso.datetime(),
  color: z.string().default('#C9A46A'),
  textColor: z.string().default('#000000'),
});

const LinkLayerPayloadSchema = z.object({
  url: z.url(),
  ctaText: z.string().max(40).default('Link'),
  backgroundColor: z.string().default('#C9A46A'),
  textColor: z.string().default('#000000'),
});

const LocationLayerPayloadSchema = z.object({
  placeName: z.string().min(1).max(80),
  placeId: z.string().optional(),
  countryCode: z.string().max(3).optional(),
});

const HashtagLayerPayloadSchema = z.object({
  tag: z.string().min(1).max(100),
  backgroundColor: z.string().default('#C9A46A'),
  textColor: z.string().default('#000000'),
});

const TimeLayerPayloadSchema = z.object({
  displayTime: z.string().default(() => new Date().toISOString()),
  format: z.enum(CREATOR_TIME_FORMATS).default('time'),
  // The clock string the author saw when the sticker was placed — stored so
  // every renderer draws the same words regardless of host locale.
  label: z.string().max(48).optional(),
  textColor: z.string().default('#ffffff'),
  backgroundColor: z.string().optional(),
});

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
  // Ionicons glyph name when the sticker is icon-based (arrows, symbols,
  // decorative icons) — rendered instead of the generic shape primitive.
  icon: z.string().optional(),
  opacity: z.number().min(0).max(1).default(1),
});

// Draw layer — freehand strokes. Points are normalized 0-1 relative to
// layer bounds.
const DrawStrokeSchema = z.object({
  points: z.array(z.object({ x: z.number(), y: z.number() })),
  color: z.string().default(DEFAULT_STROKE_COLOR),
  width: z.number().min(0.05).max(10000).default(DEFAULT_STROKE_WIDTH),
  opacity: z.number().min(0).max(1).optional(),
  // Full tool vocabulary shared with native — glow/chalk/wiggle/
  // electricity/glitter/water/pixelate strokes authored on a newer build
  // must not be rejected here. The default a stroke without one recovers to is the same constant the
  // native schema and the migration seam use.
  tool: z.enum(CREATOR_DRAW_TOOL_IDS).default(DEFAULT_DRAW_TOOL),
  emoji: z.string().optional(),
  // The value a stroke recovers to is the shared `drawingDefaults.ts`, the file the native schema defaults
  // to and both renderers read. Two documents cannot mean two different drawings.
  emojiSize: z.number().positive().max(10000).default(DEFAULT_EMOJI_STAMP_SIZE),
  emojiSpacing: z.number().positive().max(10000).default(DEFAULT_EMOJI_STAMP_SPACING),
  emojiJitter: z.number().min(0).max(1).default(DEFAULT_EMOJI_STAMP_JITTER),
  emojiRotation: z.number().min(0).max(180).optional(),
  emojiArtworkId: z.string().max(80).optional(),
  // Logical size of the drawing surface the stroke was authored on.
  sourceWidth: z.number().optional(),
  sourceHeight: z.number().optional(),
});

const DrawLayerPayloadSchema = z.object({
  strokes: z.array(DrawStrokeSchema).default([]),
  opacity: z.number().min(0).max(1).default(1),
});

const GifLayerPayloadSchema = z.object({
  gifUrl: z.string(),
  stillUrl: z.string().optional(),
  stillFinalizationId: z.string().optional(),
  stillMediaAssetId: z.string().optional(),
  altText: z.string().max(100).default(''),
  source: z.string().optional(),
  opacity: z.number().min(0).max(1).default(1),
});

const MusicLayerPayloadSchema = z.object({
  trackName: z.string().min(1).max(120),
  artistName: z.string().max(120).default(''),
  artworkUrl: z.string().optional(),
  previewUrl: z.string().optional(),
  // Upload receipts for the audio + artwork assets — the media-reference
  // walker emits them so they upload, bind receipts, and pass server
  // coverage like every other media path (native layers.ts).
  previewFinalizationId: z.string().optional(),
  previewMediaAssetId: z.string().optional(),
  artworkFinalizationId: z.string().optional(),
  artworkMediaAssetId: z.string().optional(),
  trackId: z.string().optional(),
  startOffsetMs: z.number().min(0).optional(),
  durationMs: z.number().min(1000).optional(),
  isExplicit: z.boolean().optional(),
  opacity: z.number().min(0).max(1).default(1),
  volume: z.number().min(0).max(1).default(1),
  fadeInMs: z.number().min(0).default(0),
  fadeOutMs: z.number().min(0).default(0),
  trimStartMs: z.number().min(0).optional(),
  trimEndMs: z.number().min(0).optional(),
  // Mix volume for the video's original audio (0 = mute). The native
  // export contract carries it as a mixdown parameter for the backend
  // render (partial volume is not expressible as the mute flag).
  originalVolume: z.number().min(0).max(1).optional(),
  // Audio ducking — lowers original/background audio to duckingLevel while
  // this track plays.
  duckingEnabled: z.boolean().optional(),
  duckingLevel: z.number().min(0).max(1).optional(),
  timeRange: z
    .object({
      startMs: z.number(),
      endMs: z.number(),
    })
    .optional(),
});

// Adjustment layer — an effect stack applied across targeted clips.
// Not rendered directly.
const AdjustmentLayerPayloadSchema = z.object({
  effects: z.array(EffectNodeSchema).default([]),
  scope: z
    .union([z.literal('all'), z.object({ clipIds: z.array(z.string()) })])
    .default('all'),
  enabled: z.boolean().default(true),
  opacity: z.number().min(0).max(1).default(1),
});

// ── Base layer schema ──────────────────────────────────────────────

// Named so the editor's typed patch API and keyframe controls can reference
// the same member unions the schema enforces (native layers.ts KeyframeSchema).
export const CreatorKeyframeSchema = z.object({
  id: z.string(),
  layerId: z.string(),
  // `position` is the legacy X-axis track; positionX/positionY are the
  // split-axis tracks the renderer and evaluator apply — positionX
  // wins over position for X. All three must persist or authored
  // tracks are stripped (native KEYFRAME_PROPERTIES).
  property: z.enum(CREATOR_KEYFRAME_PROPERTIES),
  timeMs: z.number().min(0),
  value: z.number(),
  easing: z.enum(CREATOR_KEYFRAME_EASINGS),
});
export type CreatorKeyframe = z.infer<typeof CreatorKeyframeSchema>;
export type CreatorKeyframeProperty = CreatorKeyframe['property'];
export type CreatorKeyframeEasing = CreatorKeyframe['easing'];

const BaseLayerSchema = z.object({
  id: z.string().min(1),
  // Centre position in normalized 0–1 canvas coords (may bleed off-canvas).
  // Bounds come from the shared composition vocabulary — the same table the
  // native BaseLayerSchema and the editor's clampLayerPatch read.
  x: z.number().min(CREATOR_LAYER_GEOMETRY_LIMITS.x.min).max(CREATOR_LAYER_GEOMETRY_LIMITS.x.max).default(0.5),
  y: z.number().min(CREATOR_LAYER_GEOMETRY_LIMITS.y.min).max(CREATOR_LAYER_GEOMETRY_LIMITS.y.max).default(0.5),
  // Size as a fraction of the canvas on each axis.
  width: z.number().min(CREATOR_LAYER_GEOMETRY_LIMITS.width.min).max(CREATOR_LAYER_GEOMETRY_LIMITS.width.max).default(0.4),
  height: z.number().min(CREATOR_LAYER_GEOMETRY_LIMITS.height.min).max(CREATOR_LAYER_GEOMETRY_LIMITS.height.max).default(0.4),
  scale: z.number().min(CREATOR_LAYER_GEOMETRY_LIMITS.scale.min).max(CREATOR_LAYER_GEOMETRY_LIMITS.scale.max).default(1),
  rotation: z.number().min(CREATOR_LAYER_GEOMETRY_LIMITS.rotation.min).max(CREATOR_LAYER_GEOMETRY_LIMITS.rotation.max).default(0),
  zIndex: z.number().int().default(0),
  locked: z.boolean().default(false),
  hidden: z.boolean().default(false),
  opacity: z.number().min(CREATOR_LAYER_GEOMETRY_LIMITS.opacity.min).max(CREATOR_LAYER_GEOMETRY_LIMITS.opacity.max).default(1),
  manuallyPositioned: z.boolean().optional(),
  // Timed overlay range — only visible during this window (ms).
  timeRange: z
    .object({
      startMs: z.number(),
      endMs: z.number(),
    })
    .optional(),
  // Alpha-mask reference stored in the document's asset registry.
  maskRef: z.string().optional(),
  maskFinalizationId: z.string().optional(),
  maskMediaAssetId: z.string().optional(),
  keyframes: z.array(CreatorKeyframeSchema).optional(),
  // Object pin — binds this layer to an anchor on another layer.
  pin: z
    .object({
      layerId: z.string().min(1),
      anchor: z.object({
        x: z.number().min(0).max(1),
        y: z.number().min(0).max(1),
      }),
    })
    .optional(),
  // Clip anchor — binds this overlay to a specific media clip.
  clipId: z.string().optional(),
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
/** Pre-parse layer shape — fields carrying `.default()` are optional on input. */
export type CreatorLayerInput = z.input<typeof CreatorLayerSchema>;
export type LayerType = CreatorLayer['type'];
export type AdjustmentLayerPayload = z.infer<typeof AdjustmentLayerPayloadSchema>;
export type AdjustmentLayer = Extract<CreatorLayer, { type: 'adjustment' }>;

// ── Typed layer-edit API ───────────────────────────────────────────
// The web editor's write boundary, derived from the schema union itself so
// an invalid layer patch is unrepresentable at compile time.
// clampLayerPatch in CanonicalLayerEditor remains the runtime guard for
// values that arrive from HTML inputs or dynamic data — types cannot see
// those. Native keeps its own store-side patch types; these mirror the
// contract, they do not replace it.

/** Payload union member for a layer type on a parsed document. */
export type CreatorLayerPayloadFor<T extends LayerType> = Extract<
  CreatorLayer,
  { type: T }
>['payload'];

/** Payload union member for a layer type on pre-parse input (defaults optional). */
export type CreatorLayerPayloadInputFor<T extends LayerType> = Extract<
  CreatorLayerInput,
  { type: T }
>['payload'];

/** Layer fields a patch may carry — everything except id/type/payload. */
export type CreatorLayerPatch = Partial<Omit<CreatorLayer, 'id' | 'type' | 'payload'>>;

/** Per-layer-type partial payload patch — updatePayload takes this union,
 *  so a text-only field cannot be written onto a media payload. */
export type CreatorLayerPayloadPatch = {
  [T in LayerType]: Partial<CreatorLayerPayloadFor<T>>;
}[LayerType];

/** The geometry subset a layer patch may carry (x/y/w/h/scale/rotation/opacity). */
export type CreatorLayerGeometryPatch = Partial<
  Pick<CreatorLayer, (typeof CREATOR_LAYER_GEOMETRY_FIELDS)[number]>
>;

/** The typed layer-creation signature the create controls receive. */
export type CreatorLayerAdder = <T extends LayerType>(
  pageIndex: number,
  type: T,
  payload: CreatorLayerPayloadInputFor<T>,
  geometry?: CreatorLayerGeometryPatch,
) => void;

// ── Named payload aliases the editor/controls consume ──────────────

export type MediaLayerPayload = Extract<CreatorLayer, { type: 'media' }>['payload'];
export type MusicLayerPayload = Extract<CreatorLayer, { type: 'music' }>['payload'];
export type TextLayerPayload = Extract<CreatorLayer, { type: 'text' }>['payload'];
export type DrawLayerPayload = Extract<CreatorLayer, { type: 'draw' }>['payload'];
export type DecorativeLayerPayload = Extract<
  CreatorLayer,
  { type: 'decorative' }
>['payload'];

// ── Page schema ────────────────────────────────────────────────────

export const CreatorPageSchema = z.object({
  id: z.string().min(1),
  durationMs: z.number().int().min(500).max(60000).optional(),
  layers: z.array(CreatorLayerSchema).default([]),
  transitionId: z.string().optional(),
  // Optional transition window length (ms) — the engine clamps to the
  // preset's bounds; absent → the preset default applies.
  transitionDurationMs: z.number().min(80).max(2000).optional(),
});

export type CreatorPage = z.infer<typeof CreatorPageSchema>;

// ── Background schema ──────────────────────────────────────────────

export const CreatorBackgroundSchema = z.object({
  type: z.enum(CREATOR_BACKGROUND_TYPES).default('color'),
  value: z.string().default('#1a1a1a'),
  secondaryValue: z.string().optional(),
  // Custom gradient stops — 0..1 position + hex color. Absent → the
  // two-stop value/secondaryValue preset gradient.
  gradientStops: z
    .array(
      z.object({
        position: z.number().min(0).max(1),
        color: z.string(),
      }),
    )
    .optional(),
  // Gradient angle in degrees (0..360) — native canvas convention
  // (90 = top→bottom; see gradientEndpoints in backgroundGeometry.ts).
  gradientAngle: z.number().min(0).max(360).optional(),
  // For 'blur' type — the asset ID of the source image to blur.
  blurAssetId: z.string().optional(),
  blurRadius: z.number().min(0).max(50).optional(),
  // For 'image' type — optional blur intensity (0–20).
  imageBlur: z.number().min(0).max(20).optional(),
  mediaFinalizationId: z.string().optional(),
  mediaAssetId: z.string().optional(),
});

export type CreatorBackground = z.infer<typeof CreatorBackgroundSchema>;

// ── Metadata schema ────────────────────────────────────────────────

export const CreatorMetadataSchema = z.object({
  caption: z.string().max(2200).default(''),
  title: z.string().max(120).default(''),
  visibility: z.enum(CREATOR_VISIBILITIES).default('public'),
  allowReplies: z.boolean().default(true),
  allowReactions: z.boolean().default(true),
  expiresInHours: z.number().int().min(1).max(168).optional(),
  accessibilityDescription: z.string().max(300).optional(),
  allowRemix: z.boolean().default(false),
  sourceDocumentId: z.string().optional(),
  sourceCreatorId: z.string().optional(),
  scheduledFor: z.iso.datetime().optional(),
  coverPageIndex: z.number().int().min(0).optional(),
  playheadMs: z.number().nonnegative().optional(),
  // Page the editor was focused on when the draft last saved — restored on
  // reopen alongside playheadMs. Session state, not content.
  activePageIndex: z.number().int().min(0).optional(),
});

export type CreatorMetadata = z.infer<typeof CreatorMetadataSchema>;

// ── Full document schema ───────────────────────────────────────────

const AssetRegistryEntrySchema = z.object({
  uri: z.string(),
  type: z.enum(CREATOR_MEDIA_TYPES),
  mimeType: z.string().optional(),
  width: z.number().optional(),
  height: z.number().optional(),
});

export type AssetRegistryEntry = z.infer<typeof AssetRegistryEntrySchema>;

/**
 * Document-level audio mix — consumed by the server video exporter
 * (backend compositionVideoSequence → buildAudioMixGraph). Authored on web
 * (CanonicalAudioTracksEditor); declared on every authoring surface so a
 * parse→resave cycle preserves it instead of stripping the user's mix.
 */
const AudioMixSchema = z.object({
  masterVolume: z.number().min(0).max(1).optional(),
  originalVolume: z.number().min(0).max(1).optional(),
  trackVolumes: z.record(z.string(), z.number().min(0).max(1)).optional(),
});

export const CreatorDocumentSchema = z.object({
  id: z.string().min(1),
  type: z.enum(CREATOR_DOCUMENT_TYPES),
  version: z.number().int().min(1).default(1),
  // WYSIWYG render contract version. Optional; absent on legacy docs.
  renderVersion: z.string().optional(),
  canvas: z.object({
    aspectRatio: z
      .number()
      .min(CREATOR_CANVAS_ASPECT_LIMITS.min)
      .max(CREATOR_CANVAS_ASPECT_LIMITS.max)
      .default(LOOK_DEFAULT_ASPECT_RATIO),
    background: CreatorBackgroundSchema,
    fps: z.number().min(1).max(120).optional(),
    // The app theme the author composed sticker chrome in — the server
    // renderer paints published frames from this so the frame matches what
    // the author saw. Absent on legacy docs → dark.
    chromeTheme: z.enum(CREATOR_CHROME_THEMES).optional(),
  }),
  pages: z.array(CreatorPageSchema).min(1).max(10),
  metadata: CreatorMetadataSchema,
  assetRegistry: z.record(z.string(), AssetRegistryEntrySchema).optional(),
  audioMix: AudioMixSchema.optional(),
  updatedAt: z.string().default(() => new Date().toISOString()),
});

export type CreatorDocument = z.infer<typeof CreatorDocumentSchema>;

// ── Validation helpers ─────────────────────────────────────────────

export function validateDocument(doc: unknown): CreatorDocument {
  return CreatorDocumentSchema.parse(doc);
}

export function safeValidateDocument(doc: unknown): {
  success: boolean;
  data?: CreatorDocument;
  error?: string;
} {
  const result = CreatorDocumentSchema.safeParse(doc);
  if (result.success) {
    return { success: true, data: result.data };
  }
  return { success: false, error: result.error.message };
}
