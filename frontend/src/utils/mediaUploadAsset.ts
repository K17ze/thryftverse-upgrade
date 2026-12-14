import * as ImagePicker from 'expo-image-picker';
import { makeStableId } from './createStableId';

export interface MediaUploadAsset {
  id: string;
  uri: string;
  fileName: string;
  mimeType: string;
  fileSize?: number;
  width?: number;
  height?: number;
  durationMs?: number;
  kind: 'image' | 'video';
}

export interface MediaValidationError {
  field: 'mimeType' | 'kind' | 'duplicate' | 'count' | 'size' | 'dimensions' | 'duration' | 'uri' | 'general';
  message: string;
  assetId?: string;
}

export interface MediaValidationResult {
  valid: boolean;
  errors: MediaValidationError[];
  assets: MediaUploadAsset[];
}

const SUPPORTED_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/heic',
  'image/heif',
]);

const SUPPORTED_VIDEO_TYPES = new Set([
  'video/mp4',
  'video/quicktime',
  'video/mov',
  'video/x-m4v',
]);

const SUPPORTED_TYPES = new Set([...SUPPORTED_IMAGE_TYPES, ...SUPPORTED_VIDEO_TYPES]);

const EXT_TO_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  m4v: 'video/x-m4v',
  qt: 'video/quicktime',
};

/* ── collision-resistant filename ── */
function generateFileName(originalName: string): string {
  const clean = originalName
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_{2,}/g, '_')
    .substring(0, 64);
  const base = clean.replace(/\.[^.]+$/, '') || 'media';
  const ext = clean.split('.').pop() || 'jpg';
  const validExt = EXT_TO_MIME[ext.toLowerCase()] ? ext.toLowerCase() : 'jpg';
  const timestamp = Date.now();
  const random = Math.floor(Math.random() * 1_000_000).toString(36);
  return `${base}_${timestamp}_${random}.${validExt}`;
}

/* ── MIME resolution ── */
function resolveMimeType(asset: ImagePicker.ImagePickerAsset): string {
  // 1. Trust asset.mimeType if present and supported
  if (asset.mimeType && SUPPORTED_TYPES.has(asset.mimeType)) {
    return asset.mimeType;
  }
  // 2. Infer from fileName
  if (asset.fileName) {
    const ext = asset.fileName.split('.').pop()?.toLowerCase();
    if (ext && EXT_TO_MIME[ext]) return EXT_TO_MIME[ext];
  }
  // 3. Infer from URI
  const uriExt = asset.uri.split('.').pop()?.toLowerCase();
  if (uriExt && EXT_TO_MIME[uriExt]) return EXT_TO_MIME[uriExt];
  // 4. Controlled fallback
  return 'image/jpeg';
}

export function resolveKind(mimeType: string): 'image' | 'video' {
  return SUPPORTED_VIDEO_TYPES.has(mimeType) ? 'video' : 'image';
}

/**
 * Infer a MIME type from a URI's file extension. Falls back to `image/jpeg`
 * when no recognised extension is found — this is the same controlled
 * fallback used by `resolveMimeType` for picker assets.
 *
 * Used by the upload pipeline for URIs that lack picker metadata (e.g. URIs
 * scanned directly from the creator document).
 */
export function inferMimeTypeFromUri(uri: string): string {
  const uriExt = uri.split('.').pop()?.toLowerCase();
  if (uriExt && EXT_TO_MIME[uriExt]) return EXT_TO_MIME[uriExt];
  return 'image/jpeg';
}

/* ── conversion ── */

/**
 * Converts a raw capture URI (from CreatorCamera / ListingCameraSheet) into a
 * MediaUploadAsset. Unlike `convertPickerAsset`, only the URI is available —
 * dimensions and fileSize are resolved downstream by the upload pipeline.
 */
export function convertCaptureUri(uri: string): MediaUploadAsset {
  const mimeType = inferMimeTypeFromUri(uri);
  const ext = uri.split('.').pop()?.toLowerCase() ?? 'jpg';
  return {
    id: makeStableId('asset'),
    uri,
    fileName: generateFileName(`capture.${ext}`),
    mimeType,
    kind: resolveKind(mimeType),
  };
}

export function convertPickerAsset(asset: ImagePicker.ImagePickerAsset): MediaUploadAsset {
  const mimeType = resolveMimeType(asset);
  const fileName = asset.fileName
    ? generateFileName(asset.fileName)
    : generateFileName('picked_media.jpg');
  return {
    id: makeStableId('asset'),
    uri: asset.uri,
    fileName,
    mimeType,
    fileSize: asset.fileSize ?? undefined,
    width: asset.width ?? undefined,
    height: asset.height ?? undefined,
    durationMs: 'duration' in asset && typeof (asset as { duration?: number }).duration === 'number'
      ? Math.round((asset as { duration: number }).duration)
      : undefined,
    kind: resolveKind(mimeType),
  };
}

/** App-owned cache directory for draft media materialized at pick time. */
const SELL_DRAFT_MEDIA_DIR = 'sell-draft-media';

/**
 * Copy picked assets whose URI is a provider grant (`content://`) into the
 * app-owned cache, so a draft's media survives a process death.
 *
 * Android `content://` picker grants die with the process: a draft persisted
 * with a raw grant can never upload after a kill, and every retry re-adds
 * the dead URI with generic "N upload(s) failed" copy. Materializing at pick
 * time replaces the grant with a real file path the upload pipeline can read
 * in any later session. `file://` URIs (camera captures, iOS picker copies)
 * are already app-owned and pass through untouched.
 *
 * Fail open at every step: no content:// assets, a failed module import, a
 * missing cache directory, or a per-asset copy error all keep the original
 * URI — a working-now grant beats nothing, and the publish path's
 * readability check (listingPublication.checkLocalUriReadability) states
 * the truth if the source dies anyway.
 *
 * `expo-file-system/legacy` is imported lazily: this module sits on many
 * departments' test module graphs, and a top-level native-bridge import
 * would force every one of them to mock it.
 */
export async function materializePickedAssets(
  assets: MediaUploadAsset[],
): Promise<MediaUploadAsset[]> {
  if (!assets.some((a) => a.uri.startsWith('content://'))) return assets;
  const FileSystem = await import('expo-file-system/legacy').catch(() => null);
  if (!FileSystem) return assets;
  const cacheDir = FileSystem.cacheDirectory;
  if (!cacheDir) return assets;
  const dir = `${cacheDir}${SELL_DRAFT_MEDIA_DIR}/`;
  try {
    const info = await FileSystem.getInfoAsync(dir);
    if (!info.exists) {
      await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
    }
  } catch {
    // Best effort — a copyAsync failure below still fails open per asset.
  }
  const materialized: MediaUploadAsset[] = [];
  for (const asset of assets) {
    if (!asset.uri.startsWith('content://')) {
      materialized.push(asset);
      continue;
    }
    // Keep the picker-resolved extension (generateFileName guarantees a
    // valid one) so downstream MIME inference stays truthful.
    const ext = asset.fileName.includes('.')
      ? asset.fileName.slice(asset.fileName.lastIndexOf('.'))
      : '.jpg';
    const dest = `${dir}${asset.id}${ext}`;
    try {
      await FileSystem.copyAsync({ from: asset.uri, to: dest });
      materialized.push({ ...asset, uri: dest });
    } catch {
      materialized.push(asset);
    }
  }
  return materialized;
}

/* ── validation ── */
export interface MediaValidationOptions {
  maxTotalCount?: number;
  maxImageSizeBytes?: number;
  maxVideoSizeBytes?: number;
  maxVideoDurationMs?: number;
  minImageWidth?: number;
  minImageHeight?: number;
  /** Spec-driven accepted MIME set (docs 121 §C.2 / D14). When provided it
   *  replaces the built-in SUPPORTED_TYPES list — the server-driven spec is
   *  the source of truth for what the picker may admit. */
  acceptedTypes?: ReadonlySet<string>;
}

const DEFAULT_OPTIONS: Required<MediaValidationOptions> = {
  acceptedTypes: SUPPORTED_TYPES,
  maxTotalCount: 10,
  maxImageSizeBytes: 20 * 1024 * 1024, // 20 MB
  maxVideoSizeBytes: 100 * 1024 * 1024, // 100 MB
  maxVideoDurationMs: 60 * 1000, // 60 seconds
  minImageWidth: 200,
  minImageHeight: 200,
};

export function validateMediaAssets(
  assets: MediaUploadAsset[],
  existingAssets: MediaUploadAsset[] = [],
  options: MediaValidationOptions = {}
): MediaValidationResult {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  const errors: MediaValidationError[] = [];
  const seenUris = new Set<string>(existingAssets.map((a) => a.uri));
  const validAssets: MediaUploadAsset[] = [];

  for (const asset of assets) {
    // URI unusable
    if (!asset.uri || asset.uri.trim().length === 0) {
      errors.push({ field: 'uri', message: 'Asset has no usable URI', assetId: asset.id });
      continue;
    }

    // Duplicate
    if (seenUris.has(asset.uri)) {
      errors.push({ field: 'duplicate', message: `Duplicate asset: ${asset.fileName}`, assetId: asset.id });
      continue;
    }
    seenUris.add(asset.uri);

    // MIME type — the spec's accepted formats win when supplied.
    const acceptedTypes = opts.acceptedTypes ?? SUPPORTED_TYPES;
    if (!acceptedTypes.has(asset.mimeType)) {
      errors.push({ field: 'mimeType', message: `Unsupported format: ${asset.mimeType}`, assetId: asset.id });
      continue;
    }

    // Total count
    const totalCount = existingAssets.length + validAssets.length;
    if (totalCount >= opts.maxTotalCount) {
      errors.push({ field: 'count', message: `Maximum ${opts.maxTotalCount} assets allowed. Skipped: ${asset.fileName}`, assetId: asset.id });
      continue;
    }

    // File size
    if (asset.fileSize !== undefined && asset.fileSize !== null) {
      if (asset.kind === 'image' && asset.fileSize > opts.maxImageSizeBytes) {
        errors.push({ field: 'size', message: `Image too large: ${asset.fileName}`, assetId: asset.id });
        continue;
      }
      if (asset.kind === 'video' && asset.fileSize > opts.maxVideoSizeBytes) {
        errors.push({ field: 'size', message: `Video too large: ${asset.fileName}`, assetId: asset.id });
        continue;
      }
    }

    // Image dimensions
    if (asset.kind === 'image' && asset.width !== undefined && asset.height !== undefined) {
      if (asset.width < opts.minImageWidth || asset.height < opts.minImageHeight) {
        errors.push({ field: 'dimensions', message: `Image too small: ${asset.fileName}`, assetId: asset.id });
        continue;
      }
    }

    // Video duration
    if (asset.kind === 'video' && asset.durationMs !== undefined && asset.durationMs > opts.maxVideoDurationMs) {
      errors.push({ field: 'duration', message: `Video too long: ${asset.fileName}`, assetId: asset.id });
      continue;
    }

    validAssets.push(asset);
  }

  return { valid: errors.length === 0, errors, assets: validAssets };
}

/* ── per-slot edit/crop result (docs 121 §C.2 / D14) ── */

/**
 * Crop window in the coordinate space the editor applied it — source-image
 * pixels for the current crop sheet.
 */
export interface MediaCropRect {
  originX: number;
  originY: number;
  width: number;
  height: number;
}

/** Geometric transforms the editor applied before/at crop. */
export interface MediaEditTransform {
  /** Right-angle rotation applied after crop, in degrees. */
  rotationDeg?: number;
  /** Free-angle straighten applied before crop, in degrees. */
  straightenDeg?: number;
  flippedHorizontal?: boolean;
  flippedVertical?: boolean;
}

/**
 * Typed picker/editor result — the `CroppingInfoWrapper` analog: per-slot
 * crop geometry and transforms are first-class fields of the result model,
 * not a side-channel URI. `cropRect`/`transform` are populated only when the
 * editing surface reports its applied geometry — they are never fabricated.
 */
export interface MediaEditResult {
  /** URI of the transformed asset — replaces the item's uri when changed. */
  uri: string;
  /** Output pixel geometry after the edit. */
  width?: number;
  height?: number;
  /** Normalized focal point in OUTPUT space (0–1), persisted for FocalImage. */
  focalPoint?: { x: number; y: number };
  cropRect?: MediaCropRect;
  transform?: MediaEditTransform;
}

export interface ListingMediaDraftItem {
  id: string;
  uri: string;
  kind: 'image' | 'video';
  source: 'local' | 'remote';
  /** Backend media ID for remote items (from the listing's `media` array).
   *  Used to build `attachmentOrder` and `removedAttachmentIds` on edit. */
  mediaId?: string;
  fileName?: string;
  mimeType?: string;
  fileSize?: number;
  width?: number;
  height?: number;
  durationMs?: number;
  publicUrl?: string;
  /** Normalized (0-1) cover-fit anchor set via the crop sheet's focal mode. */
  focalPoint?: { x: number; y: number };
  /** The last applied edit/crop result for this slot — the typed
   *  CroppingInfo carried with the item, not a side-channel string. */
  editResult?: MediaEditResult;
  /** Decodable BlurHash placeholder — populated for remote items loaded
   *  from `media[]`, or from the finalized media asset after upload. */
  blurhash?: string | null;
  /** Video poster frame URL for remote items loaded from `media[]`. */
  posterUrl?: string | null;
  status:
    | 'draft'
    | 'pending'
    | 'preparing'
    | 'uploading'
    /** Upload finalized; server-side pipeline still processing the asset. */
    | 'processing'
    | 'uploaded'
    | 'failed'
    | 'cancelled';
  error?: string;
}

export function isImageAsset(asset: MediaUploadAsset): boolean {
  return asset.kind === 'image';
}

export function isVideoAsset(asset: MediaUploadAsset): boolean {
  return asset.kind === 'video';
}
