import { makeStableId } from '../../../utils/createStableId';
import {
  inferMimeTypeFromUri,
  resolveKind,
  type ListingMediaDraftItem,
} from '../../../utils/mediaUploadAsset';
import type { PublicationContext } from '../../../services/listingPublication';

/**
 * AI-listing draft model — the media-restore and draft-persist mappings for
 * the AI-powered listing flow.
 *
 * Media restore rule (F5): a persisted media item is only as trustworthy as
 * the durable publication linkage (`sellDraft.serverPublication`) that proves
 * the server actually finalized its bytes. Items whose upload claim cannot be
 * proven are marked `needsReupload` and demoted to `source: 'local'` /
 * `status: 'draft'` — the publication pipeline then re-attempts the upload
 * instead of trusting a fabricated 'remote'/'uploaded' record and dying at
 * the attach stage with "Media verification failed".
 *
 * NOTE (unification flag for F1): `useSellDraftPersistence` still holds the
 * older `uri.startsWith('http')` → remote/uploaded fabrication. This helper
 * is the F5-local implementation the brief allows while F1's shared
 * `restoreMediaItems` export does not exist yet; when F1 ships it, this
 * module should be replaced by the shared export.
 */

export interface RestoredListingMediaDraftItem extends ListingMediaDraftItem {
  /**
   * Set when the persisted remote/uploaded claim could not be verified
   * against the durable publication linkage — the publication pipeline must
   * treat the item as needing a fresh upload rather than trusting the
   * persisted flag. Honest early failure at the upload stage beats a
   * fabricated 'uploaded' record that dies at attach.
   */
  needsReupload?: boolean;
}

/** Slice of the persisted sell draft the media restore reads. */
export interface SellDraftMediaSeed {
  mediaDraftItems?: ListingMediaDraftItem[];
  /** Legacy flat URI array — pre-mediaDraftItems drafts may only carry this. */
  photos?: string[];
  /** Durable server-draft linkage; carries the uploaded/finalization records
   *  that prove which assets the server already holds. */
  serverPublication?: Pick<
    PublicationContext,
    'uploadedMediaByAssetId' | 'uploadedFinalizationByAssetId' | 'attachedAssetIds'
  > | null;
}

const isRemoteUri = (uri: string) => /^https?:\/\//i.test(uri);

/**
 * The renderable/display URI for a media item — the remote delivery URL when
 * the upload is proven, else the local capture URI. Matches the derivation
 * SellScreen uses for its photos[] projection.
 */
export function mediaItemDisplayUri(item: ListingMediaDraftItem): string {
  return item.publicUrl || item.uri;
}

/**
 * Restore persisted draft media into honest `ListingMediaDraftItem`s.
 *
 * - Proven uploads (a `serverPublication.uploadedFinalizationByAssetId` entry
 *   exists for the item id) keep their remote identity; `publicUrl` is
 *   repaired from the durable upload map when the item itself lost it — the
 *   URL comes from the recorded receipt, never fabricated.
 * - Unproven items (http URI with no finalization record, or a bare
 *   `photos[]` string draft) are demoted to `source:'local'` /
 *   `status:'draft'` with `needsReupload: true` so `executePublication`
 *   re-uploads them; a remote URI whose bytes cannot be re-read fails at the
 *   upload stage with a truthful error instead of at attach.
 * - `kind`/`mimeType` are preserved or inferred from the URI — never
 *   force-downgraded to 'image'.
 */
export function restoreSellDraftMedia(
  seed: SellDraftMediaSeed,
): RestoredListingMediaDraftItem[] {
  const provenFinalizations =
    seed.serverPublication?.uploadedFinalizationByAssetId ?? {};
  const provenUploads = seed.serverPublication?.uploadedMediaByAssetId ?? {};
  const attached = new Set(seed.serverPublication?.attachedAssetIds ?? []);

  const items = seed.mediaDraftItems;
  if (items && items.length > 0) {
    return items.map((m) => {
      const hasProof =
        attached.has(m.id) ||
        (typeof provenFinalizations[m.id] === 'string' &&
          provenFinalizations[m.id].length > 0);
      if (hasProof) {
        return {
          ...m,
          // The durable receipt wins over a stale item record — same asset
          // id, so reusing its URL is repair, not fabrication.
          publicUrl: provenUploads[m.id] ?? m.publicUrl,
          needsReupload: false,
        };
      }
      return {
        ...m,
        source: 'local',
        status: 'draft',
        // An unproven publicUrl must be cleared: executePublication would
        // otherwise register it as uploaded media with no finalization
        // record and fail at the attach stage.
        publicUrl: undefined,
        needsReupload: true,
      };
    });
  }

  // Legacy fallback — a bare photos[] URI list with no item records.
  const uris = seed.photos ?? [];
  return uris.map((uri) => {
    const mimeType = inferMimeTypeFromUri(uri);
    return {
      id: makeStableId('ai_photo'),
      uri,
      kind: resolveKind(mimeType),
      source: 'local',
      status: 'draft',
      mimeType,
      needsReupload: true,
    };
  });
}

/** Fields the AI listing screen can author + the sell-draft keys it must
 *  keep alive while the screen is open. */
export interface AISellDraftPatchInput {
  photos: string[];
  mediaDraftItems: ListingMediaDraftItem[];
  title: string;
  description: string;
  price: string;
  brand: string;
  size: string;
  condition: string;
  /** Category display name as stored by the picker (draft key categoryId). */
  category: string;
  /** Subcategory display name carried from the shared draft — the AI form
   *  has no subcategory picker, but the value must round-trip so the field
   *  is never silently cleared (reset only when the category itself
   *  changes, mirroring SellScreen). */
  subcategory: string;
  tags: string[];
  sustainabilityTags: string[];
  materialComposition: string;
  weightKg: string;
}

/** Draft patch shape — widened defensively: `DraftListing` gains
 *  sustainabilityTags/acceptsOffers/etc. via F1's type work; until that
 *  lands, the sustainability/material/weight keys are carried through a
 *  record widening so the persisted draft keeps them regardless. */
export type AISellDraftPatch = Record<string, unknown> & {
  photos?: string[];
  mediaDraftItems?: ListingMediaDraftItem[];
  title?: string;
  description?: string;
  price?: string;
  brand?: string;
  size?: string;
  condition?: string;
  categoryId?: string;
  subcategoryId?: string;
  tags?: string[];
  sustainabilityTags?: string[];
  materialComposition?: string;
  weightKg?: string;
};

/**
 * Build the sell-draft patch the persist effect writes on every change.
 * Every field the screen can author (or must keep alive) is carried —
 * sustainabilityTags/materialComposition/weightKg/subcategoryId included —
 * and `mediaDraftItems` are the REAL items, so a video item keeps
 * `kind:'video'` and no remote/uploaded state is fabricated from a URI
 * prefix.
 */
export function buildAISellDraftPatch(
  input: AISellDraftPatchInput,
): AISellDraftPatch {
  return {
    photos: input.photos,
    mediaDraftItems: input.mediaDraftItems,
    title: input.title,
    description: input.description,
    price: input.price,
    brand: input.brand,
    size: input.size,
    condition: input.condition,
    categoryId: input.category,
    subcategoryId: input.subcategory,
    tags: input.tags,
    sustainabilityTags: input.sustainabilityTags,
    materialComposition: input.materialComposition,
    weightKg: input.weightKg,
  };
}

/** Narrow a restored draft seed field — defensive optional access for
 *  DraftListing keys F1's type work may not have declared yet. */
export function draftSeedString(seed: Record<string, unknown>, key: string): string {
  const v = seed[key];
  return typeof v === 'string' ? v : '';
}

export function draftSeedStringArray(
  seed: Record<string, unknown>,
  key: string,
): string[] {
  const v = seed[key];
  return Array.isArray(v) ? (v as string[]) : [];
}
