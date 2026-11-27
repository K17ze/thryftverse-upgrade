import { z } from 'zod';

import { CreatorPageSchema } from './pages';
import { CreatorBackgroundSchema } from './pages';
import { CreatorMetadataSchema } from './metadata';
import { LOOK_DEFAULT_ASPECT_RATIO } from './constants';
import {
  CREATOR_CANVAS_ASPECT_LIMITS,
  CREATOR_CHROME_THEMES,
  CREATOR_DOCUMENT_TYPES,
  CREATOR_MEDIA_TYPES,
} from '../../../../../../packages/domain/creatorCompositionVocabulary';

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
  // WYSIWYG render contract version — identifies the render pipeline revision
  // the authored document targets (Phase 8). Optional; absent on legacy docs.
  renderVersion: z.string().optional(),
  canvas: z.object({
    aspectRatio: z
      .number()
      .min(CREATOR_CANVAS_ASPECT_LIMITS.min)
      .max(CREATOR_CANVAS_ASPECT_LIMITS.max)
      .default(LOOK_DEFAULT_ASPECT_RATIO),
    background: CreatorBackgroundSchema,
    /**
     * Project frame rate — the output/timeline frame grid (CapCut's
     * `draft.fps`, not source fps). Trim/slip/split quantize to this
     * grid and export encodes at it. Absent on legacy docs → 30.
     */
    fps: z.number().min(1).max(120).optional(),
    /**
     * The app theme the author composed sticker chrome in. Card surfaces,
     * outlines and secondary ink are drawn from the live theme on the canvas;
     * the server renderer paints a published frame from this field so the
     * frame matches what the author saw. Set at publish time from the live
     * theme (`withAuthoredChromeTheme`). Absent on legacy docs → dark, the
     * only palette published frames used before the field existed.
     */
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

export function safeValidateDocument(doc: unknown): { success: boolean; data?: CreatorDocument; error?: string } {
  const result = CreatorDocumentSchema.safeParse(doc);
  if (result.success) {
    return { success: true, data: result.data };
  }
  return { success: false, error: result.error.message };
}
