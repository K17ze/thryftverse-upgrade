/**
 * Client-side media normalization — IG mediapublisher `UploadPhase.
 * TRANSCODING` / `TranscodeSettings` parity, honestly scoped.
 *
 * iOS captures portrait HEIC/HEIF images (and some JPEGs) with an EXIF
 * orientation tag rather than physically rotated pixels. Uploaded raw,
 * backends and CDNs that don't honour EXIF serve them sideways. Re-encoding
 * through `expo-image-manipulator` decodes the image (applying the EXIF
 * rotation) and writes a clean JPEG with no rotation tag — guaranteeing
 * correct orientation downstream.
 *
 * This is the full extent of client-side "transcoding": no video
 * transcode, no bitrate change, no super-resolution. Anything more would
 * be a fabricated capability, so those cases report
 * `outcome: 'skipped'` instead.
 */

import * as FileSystem from 'expo-file-system/legacy';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import type { PreparedUploadSource, UploadNormalization } from './UploadTypes';

/** Still-image MIME types subject to EXIF-orientation bake-in. */
export const ORIENTATION_NORMALIZE_MIME_TYPES: ReadonlySet<string> = new Set([
  'image/heic',
  'image/heif',
  'image/jpeg',
  'image/jpg',
]);

/** Result of a successful orientation bake-in. */
export interface NormalizedImage {
  uri: string;
  mimeType: string;
  width: number;
  height: number;
}

/**
 * Decode and re-encode an image through expo-image-manipulator to bake in
 * EXIF orientation. Returns `null` when normalization does not apply or
 * the decode fails — the caller proceeds with the original URI, matching
 * the pipeline's fail-open contract (the upload may still succeed and the
 * backend can attempt its own orientation handling).
 */
export async function normalizeImageOrientation(
  uri: string,
  mimeType: string,
): Promise<NormalizedImage | null> {
  if (!ORIENTATION_NORMALIZE_MIME_TYPES.has(mimeType.toLowerCase())) return null;
  // data: URIs are not supported by the manipulator's native decoder.
  if (uri.startsWith('data:')) return null;
  try {
    const result = await manipulateAsync(uri, [], {
      compress: 1,
      format: SaveFormat.JPEG,
    });
    if (!result?.uri) return null;
    return {
      uri: result.uri,
      mimeType: 'image/jpeg',
      width: result.width,
      height: result.height,
    };
  } catch {
    return null;
  }
}

/** Real byte size of a local file — never fabricated. */
async function localFileSize(uri: string): Promise<number | null> {
  try {
    const info = await FileSystem.getInfoAsync(uri);
    if (info.exists && typeof info.size === 'number' && info.size > 0) {
      return info.size;
    }
  } catch {
    // getInfoAsync may not support ph:// or content:// URIs.
  }
  try {
    const blob = await fetch(uri).then((response) => response.blob());
    if (blob.size > 0) return blob.size;
  } catch {
    // Unreadable — report as unknown rather than guessing.
  }
  return null;
}

/**
 * Whether a persisted {@link PreparedUploadSource} still points at a real
 * file. Prepared files live in the platform cache directory — the OS may
 * reclaim them between launches, so a stale reference is re-normalized
 * rather than trusted.
 */
export async function preparedSourceUsable(uri: string): Promise<boolean> {
  try {
    const info = await FileSystem.getInfoAsync(uri);
    return info.exists === true;
  } catch {
    return false;
  }
}

/** Swap a file name's extension after re-encode (HEIC/JPEG → .jpg). */
function replaceExtension(fileName: string, extension: string): string {
  const base = fileName.replace(/\.[^./\\]+$/, '');
  return `${base || 'media'}.${extension}`;
}

/**
 * Decide + run the prepare-phase normalization for one upload source.
 * Never throws for media reasons: a failed decode degrades to
 * `outcome: 'failed'` and the caller uploads the original bytes — an
 * honest fallback, not a fabricated success.
 */
export async function normalizeUploadSource(input: {
  localPath: string;
  fileName: string;
  mimeType: string;
}): Promise<{ prepared?: PreparedUploadSource; normalization: UploadNormalization }> {
  const base = { kind: 'orientation' as const, fromMimeType: input.mimeType };
  if (!input.mimeType.toLowerCase().startsWith('image/')) {
    // No client-side video transcode exists — record the honest skip.
    return { normalization: { ...base, outcome: 'skipped', reason: 'not_image' } };
  }
  if (!ORIENTATION_NORMALIZE_MIME_TYPES.has(input.mimeType.toLowerCase())) {
    return { normalization: { ...base, outcome: 'skipped', reason: 'mime_not_subject' } };
  }
  if (input.localPath.startsWith('data:')) {
    return { normalization: { ...base, outcome: 'skipped', reason: 'data_uri' } };
  }

  const normalized = await normalizeImageOrientation(input.localPath, input.mimeType);
  if (!normalized) {
    return { normalization: { ...base, outcome: 'failed', reason: 'decode_failed' } };
  }

  const sizeBytes = await localFileSize(normalized.uri);
  if (!sizeBytes) {
    return { normalization: { ...base, outcome: 'failed', reason: 'size_unresolved' } };
  }

  return {
    prepared: {
      uri: normalized.uri,
      mimeType: normalized.mimeType,
      sizeBytes,
      fileName: replaceExtension(input.fileName, 'jpg'),
      width: normalized.width,
      height: normalized.height,
    },
    normalization: {
      ...base,
      outcome: 'applied',
      toMimeType: normalized.mimeType,
      width: normalized.width,
      height: normalized.height,
    },
  };
}
