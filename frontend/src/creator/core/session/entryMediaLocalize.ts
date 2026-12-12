// ── entryMediaLocalize — copy imported media into app-owned storage ──
//
// Reference grammar (IG/Snap): imported media is copied into app-private
// storage at selection time, so every downstream consumer — Skia
// (useSkiaImage cannot decode content:// or ph://), CachedImage's RN
// Image fallback, expo-video, the export pipeline, and the draft
// persistence walker — sees a stable file:// path. A photo-picker
// content:// URI granted at pick time is transient by design; pinning it
// into the document means an unedited draft can reopen to a blank layer
// and any effect/mask on the media silently drops on device.
//
// Ownership is decided by LOCATION, never by scheme. A `file://` URI is
// app-owned only when it lives under the document directory; VisionCamera
// writes captures to the cache directory (`saveToTemporaryFileAsync`, the
// recorder default), Photos can resolve to a cache path, and share-sheet
// handoffs can land in tmp — every one of those is OS-purgeable. Trusting
// the scheme alone leaked evictable paths into the persisted document: a
// cache eviction between seeding and the first autosave reopened the draft
// to blank layers. Remote (http/https) and inline (data/blob) sources have
// no local file to promote and pass through.
//
// Transient sources (content:// picker grants, ph:// Photos references,
// non-document file:// paths) are copied into documentDirectory/creator_entry/
// — the document-owned drafts already rewrite URIs at save time via
// persistOwnedDraft, so this only needs a durable app-private path, not
// the project package layout. Copy failures fall back to the original
// URI — a content URI that renders is strictly better than no media.

import * as FileSystem from 'expo-file-system/legacy';
import * as MediaLibrary from 'expo-media-library/legacy';
import type { CreatorInitialMedia } from '../../../navigation/types';
import { createStableId } from '../../../utils/createStableId';

const DOC_DIR = FileSystem.documentDirectory ?? '';
const ENTRY_DIR = `${DOC_DIR}creator_entry/`;

/** Remote and inline sources have no local file to promote. */
function isRemoteOrInline(uri: string): boolean {
  return /^(https?|data|blob):/i.test(uri);
}

/**
 * A `file://` URI is app-owned only under the document directory. When the
 * platform exposes no document root (web), ownership cannot be proven
 * either way — the legacy pass-through stands rather than fabricating a
 * copy that could never succeed.
 */
function isAppOwnedFileUri(uri: string): boolean {
  if (!DOC_DIR) return true;
  return uri.startsWith(DOC_DIR);
}

/** Best-effort filename extension for the local copy — mimeType wins,
 *  then the URI's own suffix, then the media kind's default. */
function inferExtension(asset: Pick<EntryLocalizableMedia, 'uri' | 'kind' | 'mimeType'>): string {
  const mime = asset.mimeType?.toLowerCase();
  if (mime) {
    if (mime.includes('png')) return 'png';
    if (mime.includes('webp')) return 'webp';
    if (mime.includes('heic') || mime.includes('heif')) return 'heic';
    if (mime.includes('gif')) return 'gif';
    if (mime.includes('quicktime') || mime.includes('mov')) return 'mov';
    if (mime.includes('webm')) return 'webm';
    if (mime.includes('mp4') || mime.includes('m4v')) return 'mp4';
    if (mime.includes('jpeg') || mime.includes('jpg')) return 'jpg';
  }
  const ext = asset.uri.match(/\.([a-z0-9]{2,5})(?:[?#]|$)/i)?.[1]?.toLowerCase();
  if (ext) return ext;
  return asset.kind === 'video' ? 'mp4' : 'jpg';
}

/**
 * Resolve a `ph://` (iOS Photos) or `assets-library://` URI to a real file
 * path via expo-media-library — the same metadata-only trick the upload
 * pipeline uses (MultipartUploader.resolveReadablePath). Returns null when
 * the asset can't be resolved (permission revoked, asset deleted) — the
 * caller falls back to the original URI.
 */
async function resolvePhotosUri(uri: string): Promise<string | null> {
  try {
    const info = await MediaLibrary.getAssetInfoAsync(uri);
    return info?.localUri ?? info?.uri ?? null;
  } catch {
    return null;
  }
}

let dirReady: Promise<void> | null = null;
function ensureEntryDir(): Promise<void> {
  if (!dirReady) {
    dirReady = FileSystem.makeDirectoryAsync(ENTRY_DIR, { intermediates: true })
      .then(() => undefined)
      .catch(() => {
        // Directory already exists or mkdir raced — safe to proceed; the
        // copy itself reports real failures.
        dirReady = null;
      });
  }
  return dirReady;
}

/**
 * The minimum a localizable asset needs — a URI and kind; every other
 * CreatorInitialMedia field (id, dims, duration, fitNatural…) is optional
 * and rides through the copy untouched.
 */
export type EntryLocalizableMedia =
  Pick<CreatorInitialMedia, 'uri' | 'kind'> & Partial<CreatorInitialMedia>;

/**
 * Localize one entry asset. App-owned file:// URIs (under the document
 * directory) and remote/inline sources pass through untouched; content://,
 * ph://, and non-document file:// paths — camera captures included — are
 * copied into the app's entry directory. Never throws — a failed copy
 * returns the original asset so seeding can still proceed (RN Image handles
 * most content:// URIs; Skia paths just lose effects, which is no worse
 * than today).
 */
export async function localizeEntryAsset<T extends EntryLocalizableMedia>(
  asset: T,
  index = 0,
): Promise<T> {
  const uri = asset.uri;
  if (!uri || isRemoteOrInline(uri)) return asset;
  try {
    let sourceUri = uri;
    let copiedFromPhotosLibrary = false;
    if (/^(ph|assets-library):/i.test(uri)) {
      const resolved = await resolvePhotosUri(uri);
      if (!resolved) return asset;
      sourceUri = resolved;
      // A Photos reference resolves to a cache file by design — always
      // promote, regardless of where the cache happens to sit.
      copiedFromPhotosLibrary = true;
    }
    const needsCopy = copiedFromPhotosLibrary
      || /^content:/i.test(sourceUri)
      || (/^file:/i.test(sourceUri) && !isAppOwnedFileUri(sourceUri));
    if (!needsCopy) return { ...asset, uri: sourceUri };
    await ensureEntryDir();
    const dest = `${ENTRY_DIR}${createStableId(`entry_${index}`)}.${inferExtension(asset)}`;
    await FileSystem.copyAsync({ from: sourceUri, to: dest });
    return { ...asset, uri: dest };
  } catch {
    return asset;
  }
}

/**
 * Localize a batch of entry media, preserving order and element types.
 * Each asset is copied independently — a single failure never sinks the
 * batch.
 *
 * Same-source picks (the user tapped one photo twice in the multi-select)
 * share ONE copy promise: destination names are unique per call, so two
 * concurrent copies of identical bytes would just write two files. The
 * localized URI is shared — layers never mutate their media file — while
 * every other asset field (dims, duration, capture meta) stays per-pick.
 */
export async function localizeEntryMedia<T extends EntryLocalizableMedia>(
  media: T[],
): Promise<T[]> {
  const bySource = new Map<string, Promise<T>>();
  return Promise.all(
    media.map((asset, i) => {
      const key = asset.uri;
      const inFlight = key ? bySource.get(key) : undefined;
      if (inFlight) {
        return inFlight.then((localized) => ({ ...asset, uri: localized.uri }));
      }
      const copy = localizeEntryAsset(asset, i);
      if (key) bySource.set(key, copy);
      return copy;
    }),
  );
}
