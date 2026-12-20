/**
 * moodboardImportService — device-media → moodboard item orchestration.
 *
 * Pure orchestration, no React. For each picked asset:
 *   presign → PUT → finalize → commit the item.add op
 *
 * `uploadMedia` does not expose `scopeRefId`, so the pipeline is composed
 * from the same primitives it uses (`presignUpload`, `uploadToPresignedUrl`,
 * `finalizePresignedMedia`) with folder 'moodboards' and scopeRefId = the
 * board id — the backend verifies the object through the finalization
 * receipt before the item can reference it.
 *
 * The add step is NOT this service's to own: the item must land through the
 * editor's canonical operation path (`item.add` — op-log row, post-COMMIT
 * realtime event, offline outbox), the same path the listing picker and look
 * pins use (wave 83). The legacy POST /moodboards/:id/items route wrote no
 * op-log row and emitted no event, so imported photos were invisible to
 * collaborators' realtime editors and to the op-log/version machinery. The
 * caller (the editor's mutations layer) injects `commitItem`, which carries
 * the finalized receipt id the op endpoint re-verifies server-side; this
 * service never calls a board-write route itself.
 *
 * Batch semantics: the op endpoint takes ONE op per request — there is no
 * item.add batch grammar. N photos are N independent upload→finalize→commit
 * cycles (each receipt belongs to one asset), submitted per job by the tray;
 * each job's outcome is honest on its own.
 *
 * Stage reporting is honest (AGENTS.md §11): 'preparing' covers the
 * size/MIME probe, 'uploading' covers the PUT (real byte progress is
 * forwarded when the transport reports it), 'finalizing' covers backend
 * verification + the op commit, 'added' is reported only after the server
 * has APPLIED the add, and 'pendingSync' when the op is durably queued in
 * the offline outbox — queued intent is never presented as applied. No
 * fabricated percentages.
 */
import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';

import {
  presignUpload,
  uploadToPresignedUrl,
  finalizePresignedMedia } from './mediaUpload';
import type { MoodboardItem } from './moodboardApi';
import { inferMimeTypeFromUri, resolveKind } from '../utils/mediaUploadAsset';
import { createStableId } from '../utils/createStableId';
import type { SelectedAsset } from '../creator/tools/MediaBrowser/mediaBrowserTypes';

/** Upload folder accepted by the backend for moodboard media. */
export const MOODBOARD_UPLOAD_FOLDER = 'moodboards';

/** Pipeline stages surfaced by the import tray — real work only. */
export type MoodboardImportStage =
  | 'preparing'
  | 'uploading'
  | 'finalizing'
  | 'added'
  /** The item.add op is durably queued in the offline outbox — persisted
   *  intent, NOT yet applied. Never rendered as 'added'. */
  | 'pendingSync';

/** Real byte progress during the 'uploading' stage — never synthesized. */
export interface MoodboardImportProgress {
  loadedBytes: number;
  totalBytes: number;
}

export type MoodboardImportStageHandler = (
  stage: MoodboardImportStage,
  progress?: MoodboardImportProgress,
) => void;

// ---------------------------------------------------------------------------
// The commit seam — the canonical op path, injected by the caller
// ---------------------------------------------------------------------------

/** The finalized-upload facts the `item.add` op payload is built from. The
 *  receipt id is the verified source key (the op endpoint re-verifies it via
 *  the same resolveItemSource trust boundary the REST route used); the URL
 *  and display fields are hints the server prefers its own resolution over. */
export interface MoodboardMediaCommitInput {
  finalizationId: string;
  publicUrl: string;
  mediaType: 'image' | 'video';
  title?: string;
  aspectRatio?: number;
}

/** The committed result — the placed item and how far the op got. */
export interface MoodboardImportCommitResult {
  item: MoodboardItem;
  /** 'applied' — the server persisted the item.add op.
   *  'queued'  — the op is durably queued in the offline outbox, not yet
   *              applied; callers must not present it as applied. */
  outcome: 'applied' | 'queued';
}

/** Submits the item.add op for a finalized upload. Returns null when the
 *  add did NOT persist (rejected/conflicted — the mutations layer already
 *  reconciled the optimistic mirror); resolves with the placed item and the
 *  applied/queued outcome otherwise. */
export type MoodboardMediaCommitFn = (
  input: MoodboardMediaCommitInput,
) => Promise<MoodboardImportCommitResult | null>;

export interface MoodboardImportAssetOptions {
  onStage?: MoodboardImportStageHandler;
  /** The canonical op-path commit (the editor's mutations layer). Required —
   *  the import pipeline has no legacy REST fallback to degrade to. */
  commitItem: MoodboardMediaCommitFn;
}

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/mov': 'mov',
  'video/x-m4v': 'm4v',
};

/**
 * Resolve the upload MIME type. inferMimeTypeFromUri falls back to
 * 'image/jpeg' when the extension is unrecognised — ph:// and content://
 * URIs often carry no extension at all — so its answer is trusted only
 * when it agrees with the picker's mediaType; otherwise a mediaType-correct
 * default is used.
 */
function resolveUploadMimeType(asset: SelectedAsset): string {
  const inferred = inferMimeTypeFromUri(asset.filename ?? asset.uri);
  if (resolveKind(inferred) === asset.mediaType) return inferred;
  return asset.mediaType === 'video' ? 'video/mp4' : 'image/jpeg';
}

/**
 * Resolve the real byte size for presign. Native uploads stream from disk
 * so only the byte count is needed; web must read a Blob to PUT one. The
 * Blob is returned when one was read so the PUT can reuse it. Throws when
 * no honest size can be determined — uploading unknown-size garbage is
 * worse than a clean failure.
 */
async function resolveUploadSize(
  fileUri: string,
): Promise<{ sizeBytes: number; blob?: Blob }> {
  if (Platform.OS === 'web') {
    const blob = await fetch(fileUri).then((response) => response.blob());
    return { sizeBytes: blob.size, blob };
  }
  try {
    const info = await FileSystem.getInfoAsync(fileUri);
    if (info.exists && typeof info.size === 'number' && info.size > 0) {
      return { sizeBytes: info.size };
    }
  } catch {
    // getInfoAsync may not support ph:// or content:// URIs — fall through
    // to the blob probe below.
  }
  try {
    const blob = await fetch(fileUri).then((response) => response.blob());
    if (blob.size > 0) {
      return { sizeBytes: blob.size, blob };
    }
  } catch {
    // fall through to the honest failure
  }
  throw new Error('Could not read this file. It may be inaccessible.');
}

/**
 * Upload one picked asset into the moodboards scope and commit its add
 * through the caller's canonical op path. Throws on any failure — upload,
 * finalization, or an add the server did not accept — so the caller can mark
 * the job failed; an unknown or rejected outcome is never reported as added.
 */
export async function importMoodboardAsset(
  moodboardId: string,
  asset: SelectedAsset,
  options: MoodboardImportAssetOptions,
): Promise<MoodboardImportCommitResult> {
  const { onStage, commitItem } = options;
  if (!moodboardId) {
    throw new Error('The moodboard is not ready yet.');
  }
  if (!asset || (asset.mediaType !== 'image' && asset.mediaType !== 'video')) {
    throw new Error('Only image and video files can be added.');
  }
  if (!asset.uri || asset.uri.trim().length === 0) {
    throw new Error('This file has no readable source.');
  }

  onStage?.('preparing');
  const contentType = resolveUploadMimeType(asset);
  const { sizeBytes, blob } = await resolveUploadSize(asset.uri);
  const fileName =
    asset.filename ??
    `moodboard_${createStableId()}.${MIME_TO_EXT[contentType] ?? 'jpg'}`;

  const presign = await presignUpload(
    fileName,
    contentType,
    MOODBOARD_UPLOAD_FOLDER,
    sizeBytes,
  );

  onStage?.('uploading');
  await uploadToPresignedUrl(presign.url, asset.uri, contentType, blob, {
    // Forward the transport's real byte counters only — no fake percent.
    onProgress: (loadedBytes, totalBytes) =>
      onStage?.('uploading', { loadedBytes, totalBytes }),
  });

  onStage?.('finalizing');
  const uploaded = await finalizePresignedMedia({
    presign,
    fileName,
    folder: MOODBOARD_UPLOAD_FOLDER,
    scopeRefId: moodboardId,
  });

  // The canonical commit — the finalized receipt travels as the op's verified
  // source key. A null result means the add did not persist (the caller's
  // sync machinery already reconciled); that is a failed job, never an add.
  const committed = await commitItem({
    finalizationId: uploaded.finalizationId,
    publicUrl: uploaded.publicUrl,
    mediaType: asset.mediaType,
    title: asset.filename,
    aspectRatio:
      asset.width != null && asset.height != null && asset.height > 0
        ? asset.width / asset.height
        : undefined,
  });
  if (!committed) {
    throw new Error('The photo could not be added to the board.');
  }

  onStage?.(committed.outcome === 'queued' ? 'pendingSync' : 'added');
  return committed;
}