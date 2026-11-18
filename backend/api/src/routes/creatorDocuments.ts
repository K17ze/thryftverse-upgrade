import crypto from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { appendDomainEvent } from '../lib/domainOutbox.js';
import { canonicalizeJson } from '../lib/canonicalJson.js';
import {
  insertOwnerCollaboratorRow,
  requireDraftRole,
} from '../lib/creatorDocumentAccess.js';
import {
  isMediaAssetPublishable,
  projectMediaReadiness,
} from '../lib/mediaLifecycle.js';
import { renderComposition } from '../lib/media/compositionRenderer.js';
import { renderCreatorDocumentVideoExport } from '../services/creatorDocumentVideoExport.js';
import { MAX_TEXT_COLOR_RANGES } from '../lib/media/textColorRanges.js';
import { TEXT_ANIMATION_IDS, TEXT_TREATMENT_IDS } from '../lib/media/textTreatments.js';
import { MOTION_EFFECT_IDS } from '../lib/media/motionEffects.js';
// The speed bounds and easing set come from the same vendored contract the
// frontend validates its own document against
// (`frontend/modules/thryft-media-export/src/speedCurve.ts`, byte-identical copy
// at `backend/api/src/lib/media/speedCurve.ts`). This route is where a document
// is accepted, so it must not be the place that quietly re-types the numbers.
import {
  FREEZE_SPEED,
  SPEED_CURVE_EASINGS,
  SPEED_MAX,
  SPEED_MIN,
} from '../lib/media/speedCurve.js';

type CreatorDocumentsRouteDependencies = {
  app: FastifyInstance;
  db: Pool;
  resolveAuthenticatedUserId: (request: FastifyRequest) => string;
};

// ── Layer payload schemas (parity with frontend composition.ts) ──────

// Effect node — a single adjustment/filter step in a media layer's effect
// stack. `.passthrough()` on every member so newer node fields (e.g. the
// filter node's `recipe` render-graph) round-trip through save instead of
// being stripped — the document is stored as opaque JSONB per
// lib/compositionValidation.ts, so validation must never silently drop
// fields the editor writes.
const EffectNodeSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('filter'),
    id: z.string(),
    amount: z.number(),
  }).passthrough(),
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
  }).passthrough(),
  z.object({
    type: z.literal('blur'),
    radius: z.number(),
  }).passthrough(),
  z.object({
    type: z.literal('vignette'),
    amount: z.number(),
  }).passthrough(),
]);

// Structured RGBA color (CreatorColor)
const ColorSchema = z.object({
  space: z.literal('srgb'),
  r: z.number().min(0).max(1),
  g: z.number().min(0).max(1),
  b: z.number().min(0).max(1),
  a: z.number().min(0).max(1).default(1),
});

const TextLayerPayloadSchema = z.object({
  text: z.string().min(1).max(500),
  textStyle: z.enum(['headline', 'editorial', 'clean', 'compact', 'handwritten', 'bubble', 'deco', 'poster', 'squeeze', 'signature']).default('clean'),
  // Canonical fill as structured RGBA
  fill: ColorSchema.optional(),
  colorRanges: z.array(z.object({
    start: z.number().int().min(0),
    end: z.number().int().min(0),
    fill: ColorSchema,
  }).refine(range => range.end > range.start, 'A text color range must contain text'))
    .max(MAX_TEXT_COLOR_RANGES).optional(),
  // Backward compat: legacy textColor string
  textColor: z.string().optional(),
  // Background/pill with real color + padding + radius
  background: z.object({
    color: ColorSchema,
    radius: z.number().min(0).default(4),
    paddingX: z.number().min(0).default(8),
    paddingY: z.number().min(0).default(4),
    // Silhouette: absent/'block' = one rounded rect around the text box,
    // 'highlight' = per-line joined shape (Snap-style caption highlight).
    // The renderer consumes this (creatorTextRenderer → captionHighlightPath)
    // — dropping it here degraded authored highlight captions to block.
    style: z.enum(['block', 'highlight']).optional(),
  }).optional(),
  // Backward compat: legacy backgroundColor string
  backgroundColor: z.string().optional(),
  // Stroke (outline)
  stroke: z.object({
    color: ColorSchema,
    width: z.number().min(0).max(20).default(2),
  }).optional(),
  // Shadow
  shadow: z.object({
    color: ColorSchema,
    blur: z.number().min(0).max(30).default(4),
    offsetX: z.number().default(0),
    offsetY: z.number().default(2),
  }).optional(),
  // Backward compat: legacy textEffect enum
  textEffect: z.enum(['none', 'shadow', 'neon', 'outline', 'glow']).optional(),
  // Composed glyph treatment (frontend textTreatment field). The id list
  // is published once in lib/media/textTreatments.ts — mirrored verbatim
  // from the thryft-media-export module — so the save schema accepts the
  // same vocabulary the editor writes and the renderer consumes.
  textTreatment: z.enum(TEXT_TREATMENT_IDS).optional(),
  // Typography
  fontFamilyId: z.string().optional(),
  // Explicit authoring width opts into proportional typography (frontend
  // TextLayerPayloadSchema). Absent on historical layers.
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
  // Same published id list as the frontend schema — glitchIn/glitchOut,
  // wave, karaoke, blurIn/blurOut, displaceIn/displaceOut included.
  textAnimation: z.enum(TEXT_ANIMATION_IDS).optional(),
  // Animation timing for text layer entrance
  animation: z.object({
    type: z.enum(['fade', 'rise', 'type', 'pop', 'slide']),
    durationMs: z.number().min(0),
    delayMs: z.number().min(0).optional(),
  }).optional(),
  isCaption: z.boolean().optional(),
}).passthrough();

const MediaLayerPayloadSchema = z.object({
  mediaUri: z.string(),
  // Durable upload evidence
  mediaFinalizationId: z.string().optional(),
  mediaAssetId: z.string().optional(),
  mediaType: z.enum(['image', 'video']).default('image'),
  contentFit: z.enum(['cover', 'contain', 'fill']).default('cover'),
  thumbnailUri: z.string().optional(),
  thumbnailFinalizationId: z.string().optional(),
  thumbnailMediaAssetId: z.string().optional(),
  videoDurationMs: z.number().nullable().optional(),
  filterId: z.string().optional(),
  // Timeline operations
  trimStartMs: z.number().min(0).optional(),
  trimEndMs: z.number().min(0).optional(),
  opacity: z.number().min(0).max(1).default(1),
  speed: z.number().min(SPEED_MIN).max(SPEED_MAX).optional(),
  volume: z.number().min(0).max(1).optional(),
  // Variable speed curve. The point floor is FREEZE_SPEED, not SPEED_MIN: a
  // control point may hold a near-still that a scalar speed may not be set to.
  speedCurve: z.object({
    points: z.array(z.object({
      id: z.string(),
      position: z.number().min(0).max(1),
      speed: z.number().min(FREEZE_SPEED).max(SPEED_MAX),
    })),
    easing: z.enum(SPEED_CURVE_EASINGS),
  }).optional(),
  // Reverse playback
  reversed: z.boolean().optional(),
  // Freeze frame
  freezeFrameMs: z.number().min(0).optional(),
  freezeDurationMs: z.number().min(0).max(10000).optional(),
  // Effect stack
  effects: z.array(EffectNodeSchema).optional(),
  // Motion effect — animated transform overlay on the media layer
  // (frontend motionEffect field). The id list is published once in
  // lib/media/motionEffects.ts — mirrored verbatim from the
  // thryft-media-export module — so the save schema accepts the same
  // vocabulary the editor writes and the video renderer consumes.
  motionEffect: z.object({
    id: z.enum(MOTION_EFFECT_IDS),
    intensity: z.number().min(0).max(1).default(1),
  }).optional(),
  // Grid collage — N×N tiling of the media layer (frontend gridLayout
  // field). The bounds are published once in lib/media/gridLayout.ts —
  // mirrored verbatim from the thryft-media-export module — so the save
  // schema accepts the same vocabulary the editor writes and the video
  // renderer (split→scale→xstack) consumes.
  gridLayout: z.object({
    size: z.number().int().min(2).max(8),
    introMs: z.number().min(0).max(5000).default(0),
  }).optional(),
}).passthrough();

const ProductLayerPayloadSchema = z.object({
  listingId: z.string().min(1),
  snapshotTitle: z.string().default(''),
  snapshotImageUrl: z.string().optional(),
  snapshotMediaFinalizationId: z.string().optional(),
  snapshotMediaAssetId: z.string().optional(),
  snapshotPriceGbp: z.number().optional(),
  availability: z.enum(['active', 'sold', 'deleted']).default('active'),
  hotspotLabel: z.string().optional(),
}).passthrough();

const MentionLayerPayloadSchema = z.object({
  userId: z.string().min(1),
  username: z.string().min(1),
}).passthrough();

const LookLayerPayloadSchema = z.object({
  lookId: z.string().min(1),
  snapshotCaption: z.string().default(''),
  snapshotImageUrl: z.string().optional(),
  snapshotMediaFinalizationId: z.string().optional(),
  snapshotMediaAssetId: z.string().optional(),
}).passthrough();

const VoteLayerPayloadSchema = z.object({
  question: z.string().min(1).max(100),
  // Frontend allows 2–4 options (Instagram poll parity).
  options: z.array(z.object({ id: z.string(), label: z.string().min(1).max(50) })).min(2).max(4),
}).passthrough();

const QuizLayerPayloadSchema = z.object({
  question: z.string().min(1).max(100),
  options: z.array(z.object({ id: z.string(), label: z.string().min(1).max(50) })).min(2).max(4),
  correctOptionId: z.string(),
}).passthrough();

const QuestionLayerPayloadSchema = z.object({
  prompt: z.string().min(1).max(200),
  placeholder: z.string().max(100).optional(),
}).passthrough();

const EmojiSliderLayerPayloadSchema = z.object({
  question: z.string().min(1).max(100),
  emoji: z.string().default('😍'),
}).passthrough();

const CountdownLayerPayloadSchema = z.object({
  label: z.string().max(50).optional(),
  endDateTime: z.string(),
  endLabel: z.string().max(50).optional(),
}).passthrough();

const DrawLayerPayloadSchema = z.object({
  strokes: z.array(z.object({
    points: z.array(z.object({ x: z.number(), y: z.number() })),
    color: z.string().default('#ffffff'),
    // Bounds mirror the authoring DrawStrokeSchema (frontend layers.ts):
    // transformed/emoji strokes legitimately store widths the old 1–50
    // range rejected outright on save.
    width: z.number().min(0.05).max(10000).default(4),
    opacity: z.number().min(0).max(1).default(1),
  }).passthrough()),
  width: z.number().min(1).default(1080),
  height: z.number().min(1).default(1920),
}).passthrough();

const GifLayerPayloadSchema = z.object({
  // Frontend writes `gifUrl`; `gifUri` is the legacy field. Accept either.
  gifUri: z.string().optional(),
  gifUrl: z.string().optional(),
  stickerId: z.string().optional(),
}).passthrough();

const MusicLayerPayloadSchema = z.object({
  // Frontend sends trackId optionally (picker results may lack it).
  trackId: z.string().min(1).optional(),
  trackName: z.string().max(120).optional(),
  artistName: z.string().max(120).optional(),
  artworkUrl: z.string().optional(),
  previewUrl: z.string().optional(),
  // Upload receipts for the audio + artwork assets — walked by the
  // server's extractMediaReferences (roles 'music-audio'/'music-artwork').
  previewFinalizationId: z.string().optional(),
  previewMediaAssetId: z.string().optional(),
  artworkFinalizationId: z.string().optional(),
  artworkMediaAssetId: z.string().optional(),
  startTimeMs: z.number().min(0).optional(),
  durationMs: z.number().min(0).optional(),
  volume: z.number().min(0).max(1).default(1),
}).passthrough();

const LinkLayerPayloadSchema = z.object({
  url: z.string().url(),
  title: z.string().max(200).optional(),
  description: z.string().max(300).optional(),
  imageUrl: z.string().optional(),
}).passthrough();

const LocationLayerPayloadSchema = z.object({
  // Frontend writes `placeName`; `name`/`lat`/`lng` are the legacy shape.
  name: z.string().min(1).max(120).optional(),
  placeName: z.string().min(1).max(120).optional(),
  lat: z.number().optional(),
  lng: z.number().optional(),
  placeId: z.string().optional(),
}).passthrough();

const HashtagLayerPayloadSchema = z.object({
  tag: z.string().min(1).max(100),
}).passthrough();

const DecorativeLayerPayloadSchema = z.object({
  shape: z.enum(['circle', 'square', 'line', 'arrow', 'star', 'heart', 'triangle', 'hexagon']),
  color: z.string().default('#ffffff'),
  opacity: z.number().min(0).max(1).default(1),
}).passthrough();

// Time sticker — live timestamp overlay (frontend TimeLayerPayloadSchema).
const TimeLayerPayloadSchema = z.object({
  displayTime: z.string().optional(),
  format: z.enum(['time', 'date', 'datetime']).optional(),
}).passthrough();

// Weather sticker — current conditions overlay (frontend WeatherLayerPayloadSchema).
const WeatherLayerPayloadSchema = z.object({
  temperature: z.number().optional(),
  condition: z.string().min(1).max(40).optional(),
  locationName: z.string().max(80).optional(),
}).passthrough();

// Adjustment layer — timeline-wide effect stack (Meta Edits parity).
// Not rendered directly; its effects merge into each targeted clip.
const AdjustmentLayerPayloadSchema = z.object({
  effects: z.array(EffectNodeSchema).default([]),
  scope: z.union([
    z.literal('all'),
    z.object({ clipIds: z.array(z.string()) }),
  ]).default('all'),
  enabled: z.boolean().default(true),
  opacity: z.number().min(0).max(1).default(1),
}).passthrough();

const BaseLayerSchema = z.object({
  id: z.string().min(1),
  x: z.number().min(-0.5).max(1.5).default(0.5),
  y: z.number().min(-0.5).max(1.5).default(0.5),
  width: z.number().min(0.05).max(2).default(0.4),
  height: z.number().min(0.05).max(2).default(0.4),
  scale: z.number().min(0.2).max(5).default(1),
  rotation: z.number().min(-360).max(360).default(0),
  zIndex: z.number().int().default(0),
  locked: z.boolean().default(false),
  hidden: z.boolean().default(false),
  opacity: z.number().min(0).max(1).default(1),
  // Timeline/overlay citizenship — passthrough preserves keyframes, pin,
  // clipId, maskRef and future layer fields instead of silently stripping
  // them on every save.
  timeRange: z.object({
    startMs: z.number(),
    endMs: z.number(),
  }).optional(),
  maskRef: z.string().optional(),
  maskFinalizationId: z.string().optional(),
  maskMediaAssetId: z.string().optional(),
}).passthrough();

const KnownLayerSchema = z.discriminatedUnion('type', [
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

// Forward-compat catch-all: a layer type this backend does not know yet
// (a newer native surface writing e.g. 'shader') must be preserved
// verbatim rather than rejected — the document is stored as opaque JSONB
// and validation bounds known shapes; it must never drop authored
// content. Known types are excluded so a KNOWN type with a malformed
// payload still fails strict validation instead of slipping through.
const KNOWN_LAYER_TYPES = new Set(
  KnownLayerSchema.options.map(
    (option) =>
      (option.shape as unknown as Record<string, z.ZodLiteral<string>>).type.value,
  ),
);
const OpaqueLayerSchema = z.object({
  id: z.string(),
  type: z.string().refine(
    (t) => !KNOWN_LAYER_TYPES.has(t),
    { message: 'known layer type failed strict validation' },
  ),
  // Unvalidated by definition — `any` keeps downstream payload access
  // honest about the opacity rather than inventing a shape.
  payload: z.any().optional(),
}).passthrough();
const CreatorLayerSchema = z.union([KnownLayerSchema, OpaqueLayerSchema]);

const CreatorPageSchema = z.object({
  id: z.string().min(1).max(120),
  durationMs: z.number().int().min(500).max(60_000).optional(),
  layers: z.array(CreatorLayerSchema).default([]),
}).passthrough();

const creatorDocumentBodySchema = z.object({
  id: z.string().min(2).max(120),
  type: z.enum(['look', 'poster']),
  version: z.number().int().min(1).max(10),
  canvas: z.object({
    aspectRatio: z.number().min(0.3).max(3),
    background: z.object({
      // 'blur' and the gradient/image fields are the frontend's
      // CreatorBackgroundSchema — passthrough preserves gradientStops,
      // gradientAngle, blurAssetId, imageBlur, and upload receipts.
      type: z.enum(['color', 'gradient', 'image', 'blur']),
      value: z.string().max(500),
    }).passthrough(),
    // Project frame rate — timeline quantization/export grid.
    fps: z.number().min(1).max(120).optional(),
  }).passthrough(),
  pages: z.array(CreatorPageSchema).min(1).max(10),
  metadata: z.object({
    title: z.string().max(120).default(''),
    caption: z.string().max(2200).default(''),
    visibility: z.enum(['public', 'private', 'closeFriends']).default('public'),
    allowReplies: z.boolean().default(true),
    allowReactions: z.boolean().default(true),
    expiresInHours: z.number().int().min(1).max(168).optional(),
    accessibilityDescription: z.string().max(300).optional(),
    allowRemix: z.boolean().default(false),
    sourceDocumentId: z.string().max(120).optional(),
    sourceCreatorId: z.string().max(120).optional(),
  }).passthrough(),
  // Server-owned timestamps — optional in the request body so the client
  // never reconstructs authoritative metadata from new Date(). The server
  // injects createdAt (preserved across updates) and updatedAt (this commit).
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
  // renderVersion, assetRegistry and future top-level fields ride through
  // passthrough — the stored document is opaque JSONB.
}).passthrough();

const documentIdParamsSchema = z.object({
  documentId: z.string().min(2).max(120),
});

const remixBodySchema = z.object({
  newDocumentId: z.string().min(2).max(120),
});

const publishBodySchema = z.object({
  idempotencyKey: z.string().trim().min(8).max(160).optional(),
});

function parseIfMatchVersion(request: FastifyRequest): number | null {
  const raw = Array.isArray(request.headers['if-match'])
    ? request.headers['if-match'][0]
    : request.headers['if-match'];
  if (!raw) {
    return null;
  }
  const normalized = raw.trim().replace(/^W\//, '').replace(/^"|"$/g, '');
  const value = Number(normalized);
  return Number.isInteger(value) && value > 0 ? value : null;
}

const LOCAL_URI_PREFIXES = ['file://', 'ph://', 'asset://', 'data:', 'content://', 'assets-library://'];

function isLocalUri(uri: string): boolean {
  return LOCAL_URI_PREFIXES.some((prefix) => uri.startsWith(prefix));
}

/**
 * Media references that point at device-local URIs. Publishing rejects them
 * and — because the canonical row is the cross-device source of truth — the
 * save route rejects them too (the publish client uploads + substitutes all
 * local media before saving, so a local URI in a save is always a bug).
 */
function findLocalMediaUriErrors(doc: z.infer<typeof creatorDocumentBodySchema>): string[] {
  const errors: string[] = [];
  for (const page of doc.pages) {
    for (const layer of page.layers) {
      if (layer.type === 'media') {
        if (isLocalUri(layer.payload.mediaUri)) {
          errors.push(`Layer ${layer.id}: mediaUri is a local URI — must be uploaded before publish`);
        }
        if (layer.payload.thumbnailUri && isLocalUri(layer.payload.thumbnailUri)) {
          errors.push(`Layer ${layer.id}: thumbnailUri is a local URI — must be uploaded before publish`);
        }
      }
      if (layer.type === 'product' && layer.payload.snapshotImageUrl) {
        if (isLocalUri(layer.payload.snapshotImageUrl)) {
          errors.push(`Layer ${layer.id}: product snapshotImageUrl is a local URI`);
        }
      }
      if (layer.type === 'look' && layer.payload.snapshotImageUrl) {
        if (isLocalUri(layer.payload.snapshotImageUrl)) {
          errors.push(`Layer ${layer.id}: look snapshotImageUrl is a local URI`);
        }
      }
    }
  }
  return errors;
}

function validateForPublish(doc: z.infer<typeof creatorDocumentBodySchema>): string[] {
  const errors: string[] = [];

  if (doc.pages.length === 0) {
    errors.push('Document must have at least one page');
  }

  if (doc.type === 'look' && doc.pages.length !== 1) {
    errors.push('Look documents must have exactly one page');
  }

  if (doc.pages.length > 10) {
    errors.push('Documents cannot have more than 10 pages');
  }

  errors.push(...findLocalMediaUriErrors(doc));

  if (doc.type === 'look') {
    const hasMedia = doc.pages[0]?.layers.some((l) => l.type === 'media') ?? false;
    if (!hasMedia) {
      errors.push('Look documents must contain at least one media layer');
    }
  }

  if (doc.type === 'poster') {
    for (const page of doc.pages) {
      const hasContent = page.layers.some((l) => l.type === 'media' || l.type === 'text');
      if (!hasContent) {
        errors.push(`Page ${page.id}: must contain at least one media or text layer`);
      }
    }
  }

  return errors;
}

/**
 * Every media-asset reference a document layer carries, with the layer/field
 * that declared it — publish needs to re-verify them against `media_assets`
 * server truth (the same readiness gate creatorPublicationService applies
 * on the canonical path). Deduped by asset id, first referencer wins.
 */
function collectMediaAssetReferences(
  doc: z.infer<typeof creatorDocumentBodySchema>,
): Array<{ assetId: string; layerId: string; field: string }> {
  const seen = new Set<string>();
  const refs: Array<{ assetId: string; layerId: string; field: string }> = [];
  const add = (assetId: unknown, layerId: string, field: string) => {
    // Opaque (unknown-type) layers surface base fields as unknown — only
    // string ids are referenceable anyway.
    if (typeof assetId !== 'string' || !assetId || seen.has(assetId)) return;
    seen.add(assetId);
    refs.push({ assetId, layerId, field });
  };

  for (const page of doc.pages) {
    for (const layer of page.layers) {
      add(layer.maskMediaAssetId, layer.id, 'maskMediaAssetId');
      if (layer.type === 'media') {
        add(layer.payload.mediaAssetId, layer.id, 'mediaAssetId');
        add(layer.payload.thumbnailMediaAssetId, layer.id, 'thumbnailMediaAssetId');
      }
      if (layer.type === 'product' || layer.type === 'look') {
        add(layer.payload.snapshotMediaAssetId, layer.id, 'snapshotMediaAssetId');
      }
    }
  }
  return refs;
}

/**
 * The remote URLs a frame render is allowed to fetch, taken from the document
 * itself. `renderComposition` refuses every URL outside its allowlist (see
 * `RenderCompositionOptions.allowedSourceUrls` in
 * lib/media/compositionRenderer.ts), and a draft has no publication receipts
 * to build the set from — so the document's own references ARE the allowlist,
 * and a request can never aim the renderer at a URL the author did not put in
 * the document. Field names mirror `collectMediaAssetReferences` above, which
 * walks the same fields for asset ids; a value stored as an assetRegistry key
 * is resolved to its URI the same way `extractMediaReferences` resolves it.
 */
function resolveDocumentUri(doc: unknown, value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const registry = (doc as { assetRegistry?: Record<string, { uri?: unknown }> }).assetRegistry ?? {};
  const uri = registry[value]?.uri;
  return typeof uri === 'string' ? uri : value;
}

function collectRenderSourceUrls(
  doc: z.infer<typeof creatorDocumentBodySchema>,
): string[] {
  const urls = new Set<string>();
  const add = (value: unknown) => {
    const resolved = resolveDocumentUri(doc, value);
    if (resolved && /^https?:\/\//i.test(resolved)) urls.add(resolved);
  };

  const background = doc.canvas.background;
  if (background.type === 'image' || background.type === 'blur') add(background['value']);
  for (const page of doc.pages) {
    for (const layer of page.layers) {
      const payload = layer.payload as Record<string, unknown>;
      add((layer as Record<string, unknown>)['maskRef']);
      if (layer.type === 'media') {
        add(payload['mediaUri']);
        add(payload['thumbnailUri']);
      }
      if (layer.type === 'product' || layer.type === 'look') add(payload['snapshotImageUrl']);
      if (layer.type === 'gif') add(payload['stillUrl']);
    }
  }
  return [...urls];
}

export const registerCreatorDocumentRoutes = ({
  app,
  db,
  resolveAuthenticatedUserId,
}: CreatorDocumentsRouteDependencies) => {
  app.post('/creator/documents', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const payload = creatorDocumentBodySchema.parse(request.body);

    // The canonical row is the source the publisher renders from and other
    // devices sync. A device-local media URI here can never render anywhere
    // else — the publish path uploads and substitutes remote URIs before
    // saving, so a local URI reaching this route is always a client bug.
    const localMediaErrors = findLocalMediaUriErrors(payload);
    if (localMediaErrors.length > 0) {
      reply.code(422);
      return { ok: false, error: 'Document contains local media URIs', details: localMediaErrors };
    }

    const client = await db.connect();
    try {
      await client.query('BEGIN');

      const existing = await client.query<{
        creator_id: string;
        status: string;
        lock_version: number;
        created_at: Date;
      }>(
        `SELECT creator_id, status, lock_version, created_at
         FROM creator_documents
         WHERE id = $1
         LIMIT 1
         FOR UPDATE`,
        [payload.id]
      );

      // Co-editing: the owner and active editors can save; viewers and
      // non-collaborators are denied (fail-closed — see
      // lib/creatorDocumentAccess.ts).
      if (existing.rowCount) {
        const access = await requireDraftRole(client, payload.id, actorUserId, 'editor', {
          isAdmin: request.authUser?.role === 'admin',
        });
        if (access.status !== 'ok') {
          await client.query('ROLLBACK');
          reply.code(403);
          return { ok: false, error: 'Access denied — only the owner or editors can edit' };
        }
      }

      // ── Server-owned canonical timestamps ────────────────────────
      // The server injects createdAt/updatedAt so the client never
      // reconstructs authoritative metadata from new Date(). createdAt
      // is preserved across updates; updatedAt always reflects this commit.
      const now = new Date();
      const createdAt = existing.rowCount && existing.rows[0].created_at
        ? new Date(existing.rows[0].created_at).toISOString()
        : now.toISOString();
      const canonicalDoc = { ...payload, createdAt, updatedAt: now.toISOString() };
      const documentJson = JSON.stringify(canonicalDoc);
      const documentHash = crypto
        .createHash('sha256')
        .update(canonicalizeJson(canonicalDoc))
        .digest('hex');

      let serverVersion = 1;
      let headRevision = 0;
      if (existing.rowCount) {
        if (existing.rows[0].status !== 'draft') {
          await client.query('ROLLBACK');
          reply.code(409);
          return {
            ok: false,
            error: 'Published or archived documents are immutable; create a new draft',
            code: 'CREATOR_DOCUMENT_IMMUTABLE',
          };
        }
        const expectedVersion = parseIfMatchVersion(request);
        if (expectedVersion === null) {
          await client.query('ROLLBACK');
          reply.code(428);
          return {
            ok: false,
            error: 'If-Match with the current server version is required',
            code: 'CREATOR_DOCUMENT_VERSION_REQUIRED',
            serverVersion: existing.rows[0].lock_version,
          };
        }
        if (expectedVersion !== existing.rows[0].lock_version) {
          await client.query('ROLLBACK');
          reply.code(409);
          return {
            ok: false,
            error: 'The document changed on another device',
            code: 'CREATOR_DOCUMENT_VERSION_CONFLICT',
            serverVersion: existing.rows[0].lock_version,
          };
        }
        const updated = await client.query<{ lock_version: number; head_revision: number }>(
          `UPDATE creator_documents
           SET type = $2,
               version = $3,
               document_json = $4,
               document_hash = $6,
               lock_version = lock_version + 1,
               updated_at = NOW()
           WHERE id = $1 AND status = 'draft' AND lock_version = $5
           RETURNING lock_version, head_revision`,
          // actorUserId used to sit at $2 unreferenced — Postgres 42P18'd
          // every draft save. Params now map 1:1 with the placeholders.
          [
            payload.id,
            payload.type,
            payload.version,
            documentJson,
            expectedVersion,
            documentHash,
          ],
        );
        if (!updated.rowCount) {
          await client.query('ROLLBACK');
          reply.code(409);
          return {
            ok: false,
            error: 'The document changed while it was being saved',
            code: 'CREATOR_DOCUMENT_VERSION_CONFLICT',
          };
        }
        serverVersion = updated.rows[0].lock_version;
        headRevision = updated.rows[0].head_revision;
      } else {
        const inserted = await client.query<{ lock_version: number; head_revision: number }>(
          `INSERT INTO creator_documents (
             id, creator_id, type, version, document_json, document_hash, lock_version, updated_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, 1, NOW())
           RETURNING lock_version, head_revision`,
          [payload.id, actorUserId, payload.type, payload.version, documentJson, documentHash],
        );
        serverVersion = inserted.rows[0].lock_version;
        headRevision = inserted.rows[0].head_revision;

        // Provision the owner collaborator row atomically with the document,
        // mirroring moodboard_members (migration 186). This makes
        // creator_collaborators the complete membership source of truth for
        // listing — see migration 329 for the historical backfill.
        await insertOwnerCollaboratorRow(client, payload.id, actorUserId);
      }

      await client.query('COMMIT');
      return {
        ok: true,
        documentId: payload.id,
        serverVersion,
        documentHash,
        headRevision,
        etag: String(serverVersion),
        updatedAt: now.toISOString(),
      };
    } catch (error) {
      await client.query('ROLLBACK');
      app.log.error({ err: error }, 'Failed to save creator document');
      reply.code(500);
      return { ok: false, error: 'Failed to save document' };
    } finally {
      client.release();
    }
  });

  app.get('/creator/documents', async (request) => {
    const actorUserId = resolveAuthenticatedUserId(request);

    // Own drafts plus drafts shared with the actor as an active collaborator
    // (editor/viewer). Mirrors moodboards: members see boards they did not
    // create. collaboratorRole tells the client which capability applies.
    const result = await db.query<{
      id: string;
      type: string;
      document_json: string;
      status: string;
      lock_version: number;
      updated_at: string;
      collaborator_role: string;
    }>(
      `SELECT d.id, d.type, d.document_json::text AS document_json, d.status,
              d.lock_version, d.updated_at,
              CASE WHEN d.creator_id = $1 THEN 'owner' ELSE cc.role END AS collaborator_role
       FROM creator_documents d
       LEFT JOIN creator_collaborators cc
         ON cc.document_id = d.id AND cc.user_id = $1 AND cc.state = 'active'
       WHERE d.creator_id = $1 OR cc.user_id IS NOT NULL
       ORDER BY d.updated_at DESC
       LIMIT 100`,
      [actorUserId]
    );

    const documents = result.rows.map((row) => ({
      ...JSON.parse(row.document_json),
      status: row.status,
      serverVersion: row.lock_version,
      serverUpdatedAt: row.updated_at,
      // Fail-closed: only emit a recognised role; anything else reads as
      // viewer (least privilege).
      collaboratorRole:
        row.collaborator_role === 'owner' || row.collaborator_role === 'editor'
          ? row.collaborator_role
          : 'viewer',
    }));

    return { ok: true, documents };
  });

  // GET /creator/document-invitations — drafts shared WITH the actor whose
  // collaborator row is still 'invited' (not yet accepted). This is the
  // invitee-side discovery feed that pairs with POST
  // /creator/documents/:documentId/collaborators: the owner sees pending
  // invites on the document's collaborator list, the invitee sees them here
  // so the draft tray can offer "accept" before the document joins the
  // active list (which only surfaces state='active' rows).
  //
  // Scope notes:
  //  - Drafts only (d.status = 'draft'): this feed exists for the draft
  //    tray — both clients filter to drafts anyway, and a published
  //    document's pending invite stays manageable through the document's
  //    own collaborator list, so surfacing it here would only produce a row
  //    no client can act on.
  //  - creator_id <> actor: an invitation is addressed TO the actor; the
  //    owner's own row is always 'active', so this also guards the edge case
  //    where a self-invite flipped the owner row to 'invited' (the owner
  //    must never see their own document listed as an invitation).
  //  - serverVersion is the document's real lock_version when the row
  //    carries one; the invitee cannot save until they accept (the access
  //    gate denies state='invited'), so clients re-fetch after accepting
  //    rather than trusting this value.
  app.get('/creator/document-invitations', async (request) => {
    const actorUserId = resolveAuthenticatedUserId(request);

    const result = await db.query<{
      document_json: string;
      role: string;
      lock_version: number | null;
      updated_at: string;
    }>(
      `SELECT d.document_json::text AS document_json, cc.role,
              d.lock_version, d.updated_at
       FROM creator_collaborators cc
       JOIN creator_documents d ON d.id = cc.document_id
       WHERE cc.user_id = $1
         AND cc.state = 'invited'
         AND d.status = 'draft'
         AND d.creator_id <> $1
       ORDER BY d.updated_at DESC
       LIMIT 100`,
      [actorUserId]
    );

    const invitations = result.rows.map((row) => ({
      ...JSON.parse(row.document_json),
      status: 'draft',
      serverVersion: row.lock_version ?? 0,
      serverUpdatedAt: row.updated_at,
      // Fail-closed role mapping — same contract as GET /creator/documents:
      // only a recognised role is emitted; anything else reads as viewer.
      collaboratorRole:
        row.role === 'owner' || row.role === 'editor' ? row.role : 'viewer',
      collaboratorState: 'invited',
    }));

    return { ok: true, invitations };
  });

  app.get('/creator/documents/:documentId', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { documentId } = documentIdParamsSchema.parse(request.params);

    const result = await db.query<{
      id: string;
      creator_id: string;
      document_json: string;
      status: string;
      lock_version: number;
      head_revision: number;
      updated_at: string;
    }>(
      `SELECT id, creator_id, document_json::text AS document_json, status, lock_version, head_revision, updated_at
       FROM creator_documents
       WHERE id = $1 LIMIT 1`,
      [documentId]
    );

    if (!result.rowCount) {
      reply.code(404);
      return { ok: false, error: 'Document not found' };
    }

    // Read access: owner, editors, and viewers can all read the draft.
    const access = await requireDraftRole(db, documentId, actorUserId, 'viewer', {
      isAdmin: request.authUser?.role === 'admin',
    });
    if (access.status === 'denied') {
      reply.code(403);
      return { ok: false, error: 'Access denied' };
    }

    const storedDoc = JSON.parse(result.rows[0].document_json);
    const documentHash = crypto
      .createHash('sha256')
      .update(canonicalizeJson(storedDoc))
      .digest('hex');

    return {
      ok: true,
      document: {
        ...storedDoc,
        status: result.rows[0].status,
        serverVersion: result.rows[0].lock_version,
        serverUpdatedAt: result.rows[0].updated_at,
        documentHash,
        headRevision: result.rows[0].head_revision,
        collaboratorRole: access.status === 'ok' ? access.role : 'viewer',
      },
    };
  });

  // POST /creator/documents/:documentId/renders — one still frame of a DRAFT.
  //
  // The publication path already burns a document into flattened media, but
  // nothing in the API can render a frame a person is still editing. On the
  // device the editor draws the frames its renderer has a face for and refuses
  // the layer kinds it does not; without this endpoint a draft holding one of
  // those kinds has no exportable frame anywhere, and a document that was never
  // published has no server-side frame at all.
  //
  // Three things are deliberately not taken from the request: the page's media
  // source (resolved from the stored document, so a request cannot aim the
  // renderer at a URL the author did not put in the document), the fetch
  // allowlist (the document's own references), and the readiness verdict (the
  // same media_assets gate the publish route applies, scoped to the page being
  // asked for). The only thing a caller chooses is which page.
  const draftRenderBodySchema = z.object({
    pageIndex: z.number().int().min(0).default(0),
  });
  const draftRenderQuerySchema = z.object({
    pageIndex: z.coerce.number().int().min(0).default(0),
  });

  const renderDraftFrame = async (
    request: FastifyRequest,
    reply: FastifyReply,
    pageIndex: number,
  ) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { documentId } = documentIdParamsSchema.parse(request.params);

    const result = await db.query<{ document_json: string }>(
      `SELECT document_json::text AS document_json
         FROM creator_documents
        WHERE id = $1 LIMIT 1`,
      [documentId],
    );
    if (!result.rowCount) {
      reply.code(404);
      return { ok: false, error: 'Document not found' };
    }

    const access = await requireDraftRole(db, documentId, actorUserId, 'viewer', {
      isAdmin: request.authUser?.role === 'admin',
    });
    if (access.status === 'denied') {
      reply.code(403);
      return { ok: false, error: 'Access denied' };
    }

    const storedDoc = JSON.parse(result.rows[0].document_json);
    const parsed = creatorDocumentBodySchema.safeParse(storedDoc);
    if (!parsed.success) {
      reply.code(422);
      return {
        ok: false,
        error: 'The stored draft does not validate as a renderable document',
        code: 'CREATOR_DOCUMENT_INVALID',
        issues: parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
      };
    }
    const doc = parsed.data;

    if (pageIndex >= doc.pages.length) {
      reply.code(404);
      return {
        ok: false,
        error: `The draft has ${doc.pages.length} page(s); page ${pageIndex} does not exist`,
        code: 'CREATOR_RENDER_NO_PAGE',
      };
    }
    const page = doc.pages[pageIndex]!;

    // Server-truth media gate, same as publish: a layer that names a media
    // asset must point at one that actually passed processing and moderation.
    // Scoped to this page — an asset on another page must not withhold a frame
    // that never references it.
    const mediaRefs = collectMediaAssetReferences({ ...doc, pages: [page] });
    if (mediaRefs.length > 0) {
      const assetRows = await db.query<{
        id: string;
        status: string;
        scan_status: string;
        moderation_status: string;
        processing_status: string;
        failure_code: string | null;
        failure_reason: string | null;
        quarantine_reason: string | null;
        revocation_reason: string | null;
      }>(
        `SELECT id, status, scan_status, moderation_status, processing_status,
                failure_code, failure_reason, quarantine_reason, revocation_reason
         FROM media_assets
         WHERE id = ANY($1::text[])`,
        [mediaRefs.map((ref) => ref.assetId)],
      );
      const assetsById = new Map(assetRows.rows.map((row) => [row.id, row]));
      const unready = mediaRefs.flatMap((ref) => {
        const row = assetsById.get(ref.assetId);
        if (
          row
          && isMediaAssetPublishable({
            status: row.status,
            scanStatus: row.scan_status,
            moderationStatus: row.moderation_status,
            processingStatus: row.processing_status,
          })
        ) {
          return [];
        }
        return [{
          assetId: ref.assetId,
          layerId: ref.layerId,
          field: ref.field,
          readiness: row
            ? projectMediaReadiness({
              status: row.status,
              failureCode: row.failure_code,
              failureReason: row.failure_reason,
              quarantineReason: row.quarantine_reason,
              revocationReason: row.revocation_reason,
            })
            : {
              mediaStatus: 'error' as const,
              stage: 'failed' as const,
              terminal: true,
              retryable: false,
              failure: {
                code: 'source_missing' as const,
                message: 'No media asset exists for this reference',
              },
            },
        }];
      });
      if (unready.length > 0) {
        reply.code(422);
        return {
          ok: false,
          error: 'Referenced media has not passed processing and moderation',
          code: 'MEDIA_NOT_READY',
          mediaReadiness: unready,
        };
      }
    }

    const mediaLayer = page.layers.find(
      (layer) => layer.type === 'media' && (layer as Record<string, unknown>)['hidden'] !== true,
    );
    const mediaPayload = mediaLayer?.payload as Record<string, unknown> | undefined;
    const sourceUrl = resolveDocumentUri(doc, mediaPayload?.['mediaUri']);

    if (!mediaLayer || !sourceUrl) {
      reply.code(409);
      return {
        ok: false,
        error: 'This frame carries no media layer the renderer can read. Publish the document to render it as a poster frame.',
        code: 'CREATOR_RENDER_MEDIA_UNBOUND',
        pageIndex,
      };
    }
    if (mediaPayload?.['mediaType'] === 'video') {
      reply.code(415);
      return {
        ok: false,
        error: 'This frame is a video page. A still frame is not rendered from it; the publication path transcodes video pages into a clip.',
        code: 'CREATOR_RENDER_VIDEO_PAGE',
        pageIndex,
      };
    }

    // A draft changes while it is being edited, so a frame is never reused
    // without checking. The validator is the document's own canonical hash plus
    // the page index — which is exactly what a render is a function of.
    const documentHash = crypto
      .createHash('sha256')
      .update(canonicalizeJson(storedDoc))
      .digest('hex');
    const etag = `"${documentHash}-p${pageIndex}"`;
    if (request.headers['if-none-match'] === etag) {
      reply.code(304);
      return;
    }

    let rendered;
    try {
      rendered = await renderComposition(doc, sourceUrl, {
        pageIndex,
        allowedSourceUrls: new Set(collectRenderSourceUrls(doc)),
      });
    } catch (error) {
      reply.code(502);
      return {
        ok: false,
        error: `Frame render failed: ${String(error)}`,
        code: 'CREATOR_RENDER_FAILED',
        pageIndex,
      };
    }

    if (!rendered?.buffer) {
      reply.code(502);
      return {
        ok: false,
        error: 'Frame render returned no artifact for this page',
        code: 'CREATOR_RENDER_FAILED',
        pageIndex,
      };
    }

    reply
      .code(200)
      .header('etag', etag)
      .header('cache-control', 'no-cache')
      .header('x-render-page', String(pageIndex))
      .header('x-render-width', String(rendered.width))
      .header('x-render-height', String(rendered.height))
      .type(rendered.contentType)
      .send(rendered.buffer);
  };

  // A draft frame is a read: the document does not change, and the same request
  // against the same document answers the same bytes. GET is the verb the
  // device's own download tooling can use — `FileSystem.downloadAsync` carries
  // headers — so the frame the server renders is reachable from the app without
  // inventing a second transport for it. POST answers the same behaviour for
  // callers that already post an intent.
  app.get('/creator/documents/:documentId/renders', (request, reply) => {
    const { pageIndex } = draftRenderQuerySchema.parse(request.query ?? {});
    return renderDraftFrame(request, reply, pageIndex);
  });

  app.post('/creator/documents/:documentId/renders', (request, reply) => {
    const { pageIndex } = draftRenderBodySchema.parse(request.body ?? {});
    return renderDraftFrame(request, reply, pageIndex);
  });

  // GET /creator/documents/:documentId/exports?format=video — renders the
  // saved canonical document to a stitched MP4. All media inputs come from
  // the owner-scoped document row and finalized upload receipts inside the
  // service; the request supplies no payload, URL, or receipt list. Client
  // disconnect aborts the render through the shared AbortController.
  const exportQuerySchema = z.object({
    format: z.literal('video').optional(),
  });
  app.get('/creator/documents/:documentId/exports', async (request, reply) => {
    const { documentId } = documentIdParamsSchema.parse(request.params);
    exportQuerySchema.parse(request.query ?? {});
    const actorUserId = resolveAuthenticatedUserId(request);

    const abort = new AbortController();
    const onRequestAborted = () => abort.abort();
    const onReplyClose = () => {
      if (!reply.raw.writableEnded) abort.abort();
    };
    request.raw.once('aborted', onRequestAborted);
    reply.raw.once('close', onReplyClose);
    try {
      const result = await renderCreatorDocumentVideoExport({
        db,
        documentId,
        actorUserId,
        isAdmin: request.authUser?.role === 'admin',
        signal: abort.signal,
      });
      if (!result.ok) {
        reply.code(result.status);
        return { ok: false, error: result.error, code: result.code };
      }
      return reply
        .code(200)
        .header('cache-control', 'no-store')
        .header('content-disposition', 'inline; filename="creator-export.mp4"')
        .header('x-video-duration-ms', String(result.durationMs))
        .type(result.contentType)
        .send(result.buffer);
    } finally {
      request.raw.off('aborted', onRequestAborted);
      reply.raw.off('close', onReplyClose);
    }
  });

  app.delete('/creator/documents/:documentId', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { documentId } = documentIdParamsSchema.parse(request.params);

    const result = await db.query<{ creator_id: string; status: string }>(
      `SELECT creator_id, status FROM creator_documents WHERE id = $1 LIMIT 1`,
      [documentId]
    );

    if (!result.rowCount) {
      reply.code(404);
      return { ok: false, error: 'Document not found' };
    }

    // Delete is owner-only — editors can edit and publish but cannot delete
    // or manage collaborators (migration 206 role contract).
    const access = await requireDraftRole(db, documentId, actorUserId, 'owner', {
      isAdmin: request.authUser?.role === 'admin',
    });
    if (access.status !== 'ok') {
      reply.code(403);
      return { ok: false, error: 'Access denied — only the owner can delete' };
    }
    if (result.rows[0].status !== 'draft') {
      reply.code(409);
      return {
        ok: false,
        error: 'Published or archived documents cannot be deleted',
        code: 'CREATOR_DOCUMENT_IMMUTABLE',
      };
    }

    await db.query(`DELETE FROM creator_documents WHERE id = $1`, [documentId]);
    return { ok: true };
  });

  // POST /creator/documents/:documentId/publish — DEPRECATED.
  //
  // This endpoint records an internal revision and flips the document status
  // to 'published', but it does NOT create a public Look or Poster projection.
  // It was the source of the P0 architectural disconnect identified in the
  // publishing-lifecycle research report (23): the native publisher bypassed
  // it, and calling it 'publish' created two divergent truths — "document
  // status is published" and "content is publicly available" — which could
  // drift apart.
  //
  // The canonical publish command is now:
  //   POST /creator/documents/:documentId/publications
  // (see routes/creatorPublications.ts), which creates the public projection
  // transactionally inside the same commit that writes the publication row.
  //
  // This legacy endpoint is retained for backward compatibility but is
  // clearly labelled as revision-only. New clients must use the publications
  // orchestrator. The response includes a `deprecation` notice.
  app.post('/creator/documents/:documentId/publish', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { documentId } = documentIdParamsSchema.parse(request.params);
    const body = publishBodySchema.parse(request.body ?? {});
    const rawHeaderKey = Array.isArray(request.headers['idempotency-key'])
      ? request.headers['idempotency-key'][0]
      : request.headers['idempotency-key'];
    const headerKey = rawHeaderKey
      ? z.string().trim().min(8).max(160).parse(rawHeaderKey)
      : undefined;

    const client = await db.connect();
    try {
      await client.query('BEGIN');

      // Lock the owner row before validation and revision allocation. This
      // serializes concurrent publish attempts for the same document.
      const result = await client.query<{
        creator_id: string;
        document_json: string;
        lock_version: number;
        head_revision: number;
      }>(
        `SELECT creator_id, document_json::text AS document_json, lock_version, head_revision
         FROM creator_documents
         WHERE id = $1
         LIMIT 1
         FOR UPDATE`,
        [documentId]
      );

      if (!result.rowCount) {
        await client.query('ROLLBACK');
        reply.code(404);
        return { ok: false, error: 'Document not found' };
      }
      // Owner and editors can publish — the same gate the canonical
      // publications orchestrator applies (creatorPublicationService.ts).
      const access = await requireDraftRole(client, documentId, actorUserId, 'editor', {
        isAdmin: request.authUser?.role === 'admin',
      });
      if (access.status !== 'ok') {
        await client.query('ROLLBACK');
        reply.code(403);
        return { ok: false, error: 'Access denied — only the owner or editors can publish' };
      }

      const doc = creatorDocumentBodySchema.parse(JSON.parse(result.rows[0].document_json));
      const publishErrors = validateForPublish(doc);
      if (publishErrors.length > 0) {
        await client.query('ROLLBACK');
        reply.code(422);
        return { ok: false, error: 'Publish validation failed', details: publishErrors };
      }

      const documentJson = JSON.stringify(doc);
      const documentHash = crypto.createHash('sha256').update(canonicalizeJson(doc)).digest('hex');
      const publishKey = body.idempotencyKey ?? headerKey ?? `content:${documentHash}`;

      const existingRevision = await client.query<{
        id: string;
        revision_number: number;
      }>(
        `SELECT id, revision_number
         FROM creator_document_revisions
         WHERE document_id = $1 AND publish_key = $2
         LIMIT 1`,
        [documentId, publishKey],
      );
      if (existingRevision.rowCount) {
        await client.query('COMMIT');
        reply.header('Deprecation', 'true');
        reply.header('Link', '</creator/documents/' + documentId + '/publications>; rel="successor-version"');
        return {
          ok: true,
          documentId,
          status: 'published',
          revisionNumber: existingRevision.rows[0].revision_number,
          idempotentReplay: true,
          deprecation: 'Use POST /creator/documents/:id/publications to create a public projection',
        };
      }

      // Server-truth media gate: a layer that carries mediaAssetId must point
      // at an asset that actually passed processing and moderation — a remote
      // mediaUri alone is not proof (mirrors creatorPublicationService's
      // isMediaAssetPublishable gate on the canonical publications path).
      // Documents without asset references skip the query entirely.
      const mediaRefs = collectMediaAssetReferences(doc);
      if (mediaRefs.length > 0) {
        const assetRows = await client.query<{
          id: string;
          status: string;
          scan_status: string;
          moderation_status: string;
          processing_status: string;
          failure_code: string | null;
          failure_reason: string | null;
          quarantine_reason: string | null;
          revocation_reason: string | null;
        }>(
          `SELECT id, status, scan_status, moderation_status, processing_status,
                  failure_code, failure_reason, quarantine_reason, revocation_reason
           FROM media_assets
           WHERE id = ANY($1::text[])`,
          [mediaRefs.map((ref) => ref.assetId)],
        );
        const assetsById = new Map(assetRows.rows.map((row) => [row.id, row]));
        const unready = mediaRefs.flatMap((ref) => {
          const row = assetsById.get(ref.assetId);
          if (
            row
            && isMediaAssetPublishable({
              status: row.status,
              scanStatus: row.scan_status,
              moderationStatus: row.moderation_status,
              processingStatus: row.processing_status,
            })
          ) {
            return [];
          }
          return [{
            assetId: ref.assetId,
            layerId: ref.layerId,
            field: ref.field,
            readiness: row
              ? projectMediaReadiness({
                status: row.status,
                failureCode: row.failure_code,
                failureReason: row.failure_reason,
                quarantineReason: row.quarantine_reason,
                revocationReason: row.revocation_reason,
              })
              : {
                mediaStatus: 'error' as const,
                stage: 'failed' as const,
                terminal: true,
                retryable: false,
                failure: {
                  code: 'source_missing' as const,
                  message: 'No media asset exists for this reference',
                },
              },
          }];
        });
        if (unready.length > 0) {
          await client.query('ROLLBACK');
          reply.code(422);
          return {
            ok: false,
            error: 'Referenced media has not passed processing and moderation',
            code: 'MEDIA_NOT_READY',
            mediaReadiness: unready,
          };
        }
      }

      const headRevision = result.rows[0].head_revision;
      const nextRevision = headRevision + 1;
      const revisionId = `rev_${crypto.randomUUID()}`;

      await client.query(
        `UPDATE creator_documents
         SET next_revision_number = $2 + 1,
             head_revision = $2,
             published_revision = $2,
             status = 'published',
             lock_version = lock_version + 1,
             published_at = COALESCE(published_at, NOW()),
             updated_at = NOW()
         WHERE id = $1`,
        [documentId, nextRevision],
      );

      await client.query(
        `INSERT INTO creator_document_revisions (
           id, document_id, creator_id, revision_number,
           document_json, publish_key, document_hash
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          revisionId,
          documentId,
          actorUserId,
          nextRevision,
          documentJson,
          publishKey,
          documentHash,
        ],
      );

      // Emit a content.published domain event inside the same transaction.
      // Analytics subscribes to this via the outbox drain — it does NOT
      // accept forgeable client POSTs for content lifecycle events.
      await appendDomainEvent(client, {
        aggregateType: 'creator_document',
        aggregateId: documentId,
        eventType: 'content.published',
        payload: {
          documentId,
          revisionId,
          revisionNumber: nextRevision,
          creatorId: actorUserId,
          contentType: doc.type,
          publishedAt: new Date().toISOString(),
        },
        actorId: actorUserId,
        idempotencyKey: publishKey,
        deduplicationKey: `content.published:${documentId}:${publishKey}`,
      });

      await client.query('COMMIT');

      reply.header('Deprecation', 'true');
      reply.header('Link', '</creator/documents/' + documentId + '/publications>; rel="successor-version"');
      return {
        ok: true,
        documentId,
        status: 'published',
        revisionNumber: nextRevision,
        idempotentReplay: false,
        deprecation: 'Use POST /creator/documents/:id/publications to create a public projection',
      };
    } catch (error) {
      await client.query('ROLLBACK');
      app.log.error({ err: error }, 'Failed to publish creator document');
      reply.code(500);
      return { ok: false, error: 'Failed to publish document' };
    } finally {
      client.release();
    }
  });

  app.get('/creator/documents/:documentId/revisions', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { documentId } = documentIdParamsSchema.parse(request.params);

    // Revision history is a read path — any collaborator (owner, editor,
    // viewer) can view it.
    const access = await requireDraftRole(db, documentId, actorUserId, 'viewer', {
      isAdmin: request.authUser?.role === 'admin',
    });
    if (access.status === 'not_found') {
      reply.code(404);
      return { ok: false, error: 'Document not found' };
    }
    if (access.status === 'denied') {
      reply.code(403);
      return { ok: false, error: 'Access denied' };
    }

    const result = await db.query<{
      id: string;
      revision_number: string;
      published_at: string;
    }>(
      `SELECT id, revision_number::text, published_at
       FROM creator_document_revisions
       WHERE document_id = $1
       ORDER BY revision_number DESC`,
      [documentId]
    );

    return {
      ok: true,
      revisions: result.rows.map((row) => ({
        id: row.id,
        revisionNumber: parseInt(row.revision_number, 10),
        publishedAt: row.published_at,
      })),
    };
  });

  app.post('/creator/documents/:documentId/remix', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { documentId } = documentIdParamsSchema.parse(request.params);
    const { newDocumentId } = remixBodySchema.parse(request.body);

    const result = await db.query<{
      creator_id: string;
      document_json: string;
    }>(
      `SELECT creator_id, document_json::text AS document_json FROM creator_documents WHERE id = $1 LIMIT 1`,
      [documentId]
    );

    if (!result.rowCount) {
      reply.code(404);
      return { ok: false, error: 'Source document not found' };
    }

    const sourceDoc = JSON.parse(result.rows[0].document_json);
    if (!sourceDoc.metadata?.allowRemix) {
      reply.code(403);
      return { ok: false, error: 'Remix not allowed for this document' };
    }

    const remixedDoc = {
      ...sourceDoc,
      id: newDocumentId,
      metadata: {
        ...sourceDoc.metadata,
        sourceDocumentId: documentId,
        sourceCreatorId: result.rows[0].creator_id,
        allowRemix: false,
        title: `Recreated from ${sourceDoc.metadata?.title || 'Untitled'}`,
      },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const client = await db.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO creator_documents (id, creator_id, type, version, document_json, document_hash, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [
          newDocumentId,
          actorUserId,
          remixedDoc.type,
          remixedDoc.version,
          JSON.stringify(remixedDoc),
          crypto.createHash('sha256').update(canonicalizeJson(remixedDoc)).digest('hex'),
        ]
      );
      // The remixed document is owned by the actor — provision its owner
      // collaborator row atomically, same as the create path.
      await insertOwnerCollaboratorRow(client, newDocumentId, actorUserId);
      await client.query('COMMIT');
      return { ok: true, document: remixedDoc };
    } catch (error) {
      await client.query('ROLLBACK');
      app.log.error({ err: error }, 'Failed to create remix');
      reply.code(500);
      return { ok: false, error: 'Failed to create remix' };
    } finally {
      client.release();
    }
  });
};
