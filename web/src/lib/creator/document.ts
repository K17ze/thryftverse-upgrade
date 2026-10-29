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

/** Max UTF-16 colour ranges per text layer (textColorRanges.ts). */
const MAX_TEXT_COLOR_RANGES = 2048;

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
    temperature: z.number().optional(),
    tint: z.number().optional(),
    fade: z.number().optional(),
    vignette: z.number().optional(),
    sharpness: z.number().optional(),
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
    temperature: z.number().optional(),
    tint: z.number().optional(),
    fade: z.number().optional(),
    vignette: z.number().optional(),
    sharpness: z.number().optional(),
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
  textStyle: z
    .enum([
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
    ])
    .default('clean'),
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
      style: z.enum(['block', 'highlight']).optional(),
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
  textEffect: z.enum(['none', 'shadow', 'neon', 'outline', 'glow']).optional(),
  // Composed treatment — mirrors TEXT_TREATMENT_IDS in
  // modules/thryft-media-export/src/textTreatments.ts (vendored list;
  // keep in sync or the web doc parser rejects newer documents).
  textTreatment: z
    .enum(['extrude', 'block', 'chromatic', 'offset', 'lift', 'matcha'])
    .optional(),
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
  alignment: z.enum(['left', 'center', 'right', 'justify']).default('center'),
  opacity: z.number().min(0).max(1).default(1),
  // Mirrors TEXT_ANIMATION_IDS in the shared textTreatments module —
  // a hard-coded subset here would reject documents authored on newer
  // builds.
  textAnimation: z
    .enum([
      'none', 'typewriter', 'bounce', 'fade', 'slide',
      'glitchIn', 'glitchOut', 'wave', 'karaoke',
      'blurIn', 'blurOut', 'displaceIn', 'displaceOut',
      'stretch', 'bulge', 'softMaskIn', 'softMaskOut',
      'path', 'crafty', 'spooky',
    ])
    .optional(),
  animation: z
    .object({
      type: z.enum(['fade', 'rise', 'type', 'pop', 'slide']),
      durationMs: z.number().min(0),
      delayMs: z.number().min(0).optional(),
    })
    .optional(),
  isCaption: z.boolean().optional(),
});

const MediaLayerPayloadSchema = z.object({
  mediaUri: z.string(),
  mediaFinalizationId: z.string().optional(),
  mediaAssetId: z.string().optional(),
  mediaType: z.enum(['image', 'video']).default('image'),
  contentFit: z.enum(['cover', 'contain', 'fill']).default('cover'),
  thumbnailUri: z.string().optional(),
  thumbnailFinalizationId: z.string().optional(),
  thumbnailMediaAssetId: z.string().optional(),
  videoDurationMs: z.number().nullable().optional(),
  filterId: z.string().optional(),
  trimStartMs: z.number().min(0).optional(),
  trimEndMs: z.number().min(0).optional(),
  opacity: z.number().min(0).max(1).default(1),
  speed: z.number().min(0.25).max(4).optional(),
  volume: z.number().min(0).max(1).optional(),
  speedCurve: z
    .object({
      points: z.array(
        z.object({
          id: z.string(),
          position: z.number().min(0).max(1),
          speed: z.number().min(0.01).max(4),
        }),
      ),
      easing: z.enum(['linear', 'smooth', 'hold']),
    })
    .optional(),
  reversed: z.boolean().optional(),
  freezeFrameMs: z.number().min(0).optional(),
  freezeDurationMs: z.number().min(0).max(10000).optional(),
  fadeInMs: z.number().min(0).max(5000).optional(),
  fadeOutMs: z.number().min(0).max(5000).optional(),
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
});

const ProductLayerPayloadSchema = z.object({
  listingId: z.string().min(1),
  snapshotTitle: z.string().default(''),
  snapshotImageUrl: z.string().optional(),
  snapshotMediaFinalizationId: z.string().optional(),
  snapshotMediaAssetId: z.string().optional(),
  snapshotPriceGbp: z.number().optional(),
  availability: z.enum(['active', 'sold', 'deleted']).default('active'),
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
  format: z.enum(['time', 'date', 'datetime']).default('time'),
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
  shape: z.enum(['circle', 'square', 'line', 'arrow', 'star', 'heart', 'triangle', 'hexagon']),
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
  color: z.string().default('#ffffff'),
  width: z.number().min(0.05).max(10000).default(4),
  opacity: z.number().min(0).max(1).optional(),
  tool: z.enum(['pen', 'marker', 'highlighter', 'neon', 'eraser', 'emoji']).default('pen'),
  emoji: z.string().optional(),
  emojiSize: z.number().positive().max(10000).default(32),
  emojiSpacing: z.number().positive().max(10000).default(24),
  emojiJitter: z.number().min(0).max(1).default(0),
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

const BaseLayerSchema = z.object({
  id: z.string().min(1),
  // Centre position in normalized 0–1 canvas coords (may bleed off-canvas).
  x: z.number().min(-0.5).max(1.5).default(0.5),
  y: z.number().min(-0.5).max(1.5).default(0.5),
  // Size as a fraction of the canvas on each axis.
  width: z.number().min(0.05).max(2).default(0.4),
  height: z.number().min(0.05).max(2).default(0.4),
  scale: z.number().min(0.2).max(5).default(1),
  rotation: z.number().min(-360).max(360).default(0),
  zIndex: z.number().int().default(0),
  locked: z.boolean().default(false),
  hidden: z.boolean().default(false),
  opacity: z.number().min(0).max(1).default(1),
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
  keyframes: z
    .array(
      z.object({
        id: z.string(),
        layerId: z.string(),
        property: z.enum(['position', 'scale', 'rotation', 'opacity']),
        timeMs: z.number().min(0),
        value: z.number(),
        easing: z.enum(['linear', 'ease-in', 'ease-out', 'ease-in-out', 'spring']),
      }),
    )
    .optional(),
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
export type LayerType = CreatorLayer['type'];
export type AdjustmentLayerPayload = z.infer<typeof AdjustmentLayerPayloadSchema>;
export type AdjustmentLayer = Extract<CreatorLayer, { type: 'adjustment' }>;

// ── Page schema ────────────────────────────────────────────────────

export const CreatorPageSchema = z.object({
  id: z.string().min(1),
  durationMs: z.number().int().min(500).max(60000).optional(),
  layers: z.array(CreatorLayerSchema).default([]),
  transitionId: z.string().optional(),
});

export type CreatorPage = z.infer<typeof CreatorPageSchema>;

// ── Background schema ──────────────────────────────────────────────

export const CreatorBackgroundSchema = z.object({
  type: z.enum(['color', 'gradient', 'image', 'blur']).default('color'),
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
  visibility: z.enum(['public', 'closeFriends', 'private']).default('public'),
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
});

export type CreatorMetadata = z.infer<typeof CreatorMetadataSchema>;

// ── Full document schema ───────────────────────────────────────────

const AssetRegistryEntrySchema = z.object({
  uri: z.string(),
  type: z.enum(['image', 'video']),
  mimeType: z.string().optional(),
  width: z.number().optional(),
  height: z.number().optional(),
});

export type AssetRegistryEntry = z.infer<typeof AssetRegistryEntrySchema>;

export const CreatorDocumentSchema = z.object({
  id: z.string().min(1),
  type: z.enum(['look', 'poster']),
  version: z.number().int().min(1).default(1),
  // WYSIWYG render contract version. Optional; absent on legacy docs.
  renderVersion: z.string().optional(),
  canvas: z.object({
    aspectRatio: z.number().min(0.3).max(3).default(0.8),
    background: CreatorBackgroundSchema,
    fps: z.number().min(1).max(120).optional(),
  }),
  pages: z.array(CreatorPageSchema).min(1).max(10),
  metadata: CreatorMetadataSchema,
  assetRegistry: z.record(z.string(), AssetRegistryEntrySchema).optional(),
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
