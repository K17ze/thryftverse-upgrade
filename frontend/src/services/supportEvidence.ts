import { uploadMedia, type UploadedMedia, MediaProcessingError } from './mediaUpload';
import { isAbortError } from '../platform/media/nativeUploadTransport';
import { ApiRequestError } from '../lib/apiClient';
import { makeStableId } from '../utils/createStableId';

/**
 * Support/claims evidence file list — Thryftverse's answer to eBay's
 * `AfterSalesFileListUploaderImpl` (docs 121 §C.3 / D15).
 *
 * Every picked file is a first-class row with a typed lifecycle
 * (uploading → uploaded | failed) and, once the upload pipeline confirms,
 * the server-side file ids (media asset id / upload finalization id). The
 * ticket / appeal / return-case contracts only accept the verified URL, so
 * `uploadedEvidenceUrls` is the single honest projection used at submit.
 *
 * Server-parity note: the backend exposes upload presign/finalize but no
 * file-delete route. `remove` therefore detaches the file from the pending
 * submission honestly — it never claims the stored object was deleted.
 */

export type SupportEvidenceKind = 'image' | 'document';

export type SupportEvidenceStatus = 'uploading' | 'uploaded' | 'failed';

/** Typed upload failure taxonomy (the `FileUploadError` analog). */
export type SupportEvidenceErrorKind =
  | 'too_large'
  | 'unsupported_type'
  | 'unauthorized'
  | 'network'
  | 'server'
  | 'rejected'
  | 'unknown';

export interface SupportEvidenceError {
  kind: SupportEvidenceErrorKind;
  /** Diagnostic detail — user-facing copy is resolved from `kind` in i18n. */
  message: string;
}

export interface SupportEvidenceFile {
  /** Stable client id for the row (keys, retry, remove). */
  id: string;
  kind: SupportEvidenceKind;
  /** Display name from the picker (documents) or a generated name (photos). */
  fileName: string;
  /** Local picker URI — retained so a failed file can retry without re-picking. */
  localUri: string;
  mimeType: string;
  sizeBytes?: number;
  status: SupportEvidenceStatus;
  /** Server file id — media asset id when the pipeline issued one, else the
   *  durable upload finalization id (`FileUploadResponse` parity). */
  fileId?: string;
  finalizationId?: string;
  /** Verified URL accepted by the evidence-bearing contracts. */
  publicUrl?: string;
  error?: SupportEvidenceError;
}

/** Input describing a picked file before it is enqueued for upload. */
export interface SupportEvidenceInput {
  kind: SupportEvidenceKind;
  localUri: string;
  fileName: string;
  mimeType: string;
  sizeBytes?: number;
}

// ── Server-side caps mirrored from the contracts ─────────────────────────
// POST /support/tickets accepts evidenceMediaUrls max 5 — the tightest
// contract cap across the claims surfaces (appeals allow 10, return cases
// 20). Surfaces may pass a lower product cap, never a higher one.
export const SUPPORT_EVIDENCE_MAX_FILES = 5;

/** Backend media kind for the file — documents go through the same
 *  'evidence' upload folder and scope as photos. */
const EVIDENCE_UPLOAD_FOLDER = 'evidence';

// ── Error taxonomy ───────────────────────────────────────────────────────

/**
 * Map an upload-pipeline rejection onto the typed evidence error taxonomy.
 * Presign/finalize failures arrive as `ApiRequestError` (status + payload
 * code); the PUT transport throws mapped messages; media processing throws
 * `MediaProcessingError` with a terminal asset status.
 */
export function classifyEvidenceUploadError(error: unknown): SupportEvidenceError {
  if (error instanceof ApiRequestError) {
    const details = error.details;
    const code =
      details && typeof details === 'object' && 'code' in details
        ? String((details as { code?: unknown }).code ?? '')
        : '';
    if (code === 'FILE_TOO_LARGE' || error.status === 413) {
      return { kind: 'too_large', message: error.message };
    }
    if (code === 'UPLOAD_INVALID' || error.status === 400 || error.status === 422) {
      return { kind: 'unsupported_type', message: error.message };
    }
    if (error.status === 401 || error.status === 403) {
      return { kind: 'unauthorized', message: error.message };
    }
    if (error.status !== undefined && error.status >= 500) {
      return { kind: 'server', message: error.message };
    }
    if (error.status === undefined) {
      return { kind: 'network', message: error.message };
    }
    return { kind: 'unknown', message: error.message };
  }

  if (error instanceof MediaProcessingError) {
    return { kind: 'rejected', message: error.message };
  }

  const message = error instanceof Error ? error.message : String(error);
  const lowered = message.toLowerCase();
  if (lowered.includes('too large') || lowered.includes('exceeds maximum')) {
    return { kind: 'too_large', message };
  }
  if (lowered.includes('not supported') || lowered.includes('not allowed')) {
    return { kind: 'unsupported_type', message };
  }
  if (lowered.includes('network request failed') || lowered.includes('offline')) {
    return { kind: 'network', message };
  }
  if (
    lowered.includes('corrupted') ||
    lowered.includes('rejected') ||
    lowered.includes('couldn\'t be verified') ||
    lowered.includes('no longer available')
  ) {
    return { kind: 'rejected', message };
  }
  return { kind: 'unknown', message };
}

// ── File-list state machine ──────────────────────────────────────────────

export type SupportEvidenceAction =
  | { type: 'enqueue'; files: SupportEvidenceFile[] }
  | {
      type: 'uploaded';
      id: string;
      fileId?: string;
      finalizationId?: string;
      publicUrl: string;
      sizeBytes?: number;
    }
  | { type: 'failed'; id: string; error: SupportEvidenceError }
  | { type: 'retry'; id: string }
  | { type: 'remove'; id: string }
  | { type: 'clear' };

/**
 * Reducer for the evidence file list. `retry` only revives `failed` rows —
 * an in-flight or confirmed file can never be silently re-uploaded. `remove`
 * detaches the row; the caller aborts any in-flight upload and the backend
 * is never told a lie about deletion (no delete endpoint exists).
 */
export function supportEvidenceReducer(
  state: SupportEvidenceFile[],
  action: SupportEvidenceAction,
): SupportEvidenceFile[] {
  switch (action.type) {
    case 'enqueue':
      return [...state, ...action.files];
    case 'uploaded':
      return state.map((file) =>
        file.id === action.id
          ? {
              ...file,
              status: 'uploaded',
              fileId: action.fileId ?? file.fileId,
              finalizationId: action.finalizationId ?? file.finalizationId,
              publicUrl: action.publicUrl,
              sizeBytes: action.sizeBytes ?? file.sizeBytes,
              error: undefined,
            }
          : file,
      );
    case 'failed':
      return state.map((file) =>
        file.id === action.id && file.status === 'uploading'
          ? { ...file, status: 'failed', error: action.error }
          : file,
      );
    case 'retry':
      return state.map((file) =>
        file.id === action.id && file.status === 'failed'
          ? { ...file, status: 'uploading', error: undefined }
          : file,
      );
    case 'remove':
      return state.filter((file) => file.id !== action.id);
    case 'clear':
      return [];
    default:
      return state;
  }
}

// ── Selectors ────────────────────────────────────────────────────────────

/** The honest submit projection: only files the pipeline confirmed. Failed
 *  and in-flight rows are never silently promoted into the contract. */
export function uploadedEvidenceUrls(files: SupportEvidenceFile[]): string[] {
  return files
    .filter((file) => file.status === 'uploaded' && !!file.publicUrl)
    .map((file) => file.publicUrl as string);
}

export function hasPendingEvidenceUploads(files: SupportEvidenceFile[]): boolean {
  return files.some((file) => file.status === 'uploading');
}

/** Server-side file ids of confirmed uploads — the `FileUploadResponse`
 *  parity projection (media asset id, else upload finalization id). Only
 *  `uploaded` rows appear; a localUri is never a substitute for a server id. */
export function uploadedEvidenceFileIds(files: SupportEvidenceFile[]): string[] {
  return files
    .filter((file) => file.status === 'uploaded')
    .map((file) => file.fileId ?? file.finalizationId)
    .filter((id): id is string => typeof id === 'string' && id.length > 0);
}

export function failedEvidenceFiles(files: SupportEvidenceFile[]): SupportEvidenceFile[] {
  return files.filter((file) => file.status === 'failed');
}

/** True when the URL looks like a displayable image. Evidence lists may
 *  carry PDFs — renderers must not hand a document URL to an image view. */
export function isImageEvidenceUrl(url: string): boolean {
  const path = url.split('?')[0].toLowerCase();
  return /\.(jpe?g|png|gif|webp|heic|heif)$/.test(path);
}

/** Best-effort file-name recovery from a stored evidence URL (the ticket
 *  contract persists only the URL, not the original name). */
export function evidenceFileNameFromUrl(url: string): string {
  const path = url.split('?')[0];
  const last = path.split('/').pop() ?? '';
  // Presign keys are `<folder>/<owner>/<uuid>_<safeName>` — strip the uuid
  // prefix when present so the row shows the original name, not the key.
  const match = last.match(/^[0-9a-f-]{36}_(.+)$/i);
  return match ? match[1] : last;
}

// ── Upload ───────────────────────────────────────────────────────────────

/** Build a new uploading-state row for a picked file. */
export function createEvidenceFile(input: SupportEvidenceInput): SupportEvidenceFile {
  return {
    id: makeStableId('evidence'),
    kind: input.kind,
    fileName: input.fileName,
    localUri: input.localUri,
    mimeType: input.mimeType,
    sizeBytes: input.sizeBytes,
    status: 'uploading',
  };
}

/**
 * Upload one evidence file through the presign → PUT → finalize pipeline.
 * Returns the server-confirmed ids and URL; callers must treat a throw as
 * "not attached" — never fall back to an unverified URL.
 */
export async function uploadEvidenceFile(
  file: SupportEvidenceFile,
  signal?: AbortSignal,
): Promise<UploadedMedia> {
  return uploadMedia(file.localUri, EVIDENCE_UPLOAD_FOLDER, {
    fileName: file.fileName,
    contentType: file.mimeType,
    signal,
  });
}

/** True when a rejection is a caller-initiated abort — aborted rows are
 *  detached silently rather than flipped to `failed`. */
export function isEvidenceAbortError(error: unknown): boolean {
  return isAbortError(error);
}
