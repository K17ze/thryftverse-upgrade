import { fetchJson } from '../lib/apiClient';

/**
 * Creator transcription service — client for the async speech-to-text
 * pipeline (backend/api/src/routes/creatorTranscriptions.ts).
 *
 * Cues carry ABSOLUTE document-timeline milliseconds: the backend worker
 * already folded page transitions, clip speed curves and freeze frames into
 * each cue window (creatorTranscriptionTiming.ts), so the client renders
 * them as-is against the playback clock.
 *
 * POST is editor-gated and cost-bearing (provider spend); both GETs are
 * viewer-readable. The service is fail-closed server-side — no provider
 * key yields 503 TRANSCRIPTION_UNAVAILABLE before any row is inserted,
 * and un-finalized or un-publishable media yields 422/425 receipt errors.
 */

export type CreatorTranscriptionStatus = 'pending' | 'processing' | 'completed' | 'failed';

export interface CreatorTranscriptionCue {
  id: string;
  /** Deterministic display order (sorted by start, end, page, layer). */
  cueIndex: number;
  pageId: string | null;
  /** The source media layer the audio was extracted from (nullable). */
  layerId: string | null;
  /** Absolute document-timeline window, half-open [startMs, endMs). */
  startMs: number;
  endMs: number;
  text: string;
  confidence: number | null;
  speaker: string | null;
}

export interface CreatorTranscription {
  id: string;
  documentId: string;
  pageId: string | null;
  status: CreatorTranscriptionStatus;
  language: string | null;
  provider: string;
  model: string | null;
  /** Failure reason code when status === 'failed' (e.g. provider_timeout). */
  error: string | null;
  cueCount: number;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  completedAt: string | null;
  /** Present only on the detail GET; the list never carries cues. */
  cues?: CreatorTranscriptionCue[];
}

export interface RequestCreatorTranscriptionResult {
  transcription: CreatorTranscription;
  /** True when an active (pending/processing) transcription already exists
   *  for this scope — no new job was enqueued. */
  deduplicated?: boolean;
}

/**
 * Request transcription for a document (or one page of it). Returns the
 * pending row (or the existing active one when `deduplicated`). Throws
 * ApiRequestError with the server's `code` on failure.
 */
export async function requestCreatorTranscription(options: {
  documentId: string;
  pageId?: string;
  language?: string;
}): Promise<RequestCreatorTranscriptionResult> {
  const { documentId, pageId, language } = options;
  const body = JSON.stringify({
    ...(pageId ? { pageId } : {}),
    ...(language ? { language } : {}),
  });
  return fetchJson<RequestCreatorTranscriptionResult>(
    `/creator/documents/${encodeURIComponent(documentId)}/transcriptions`,
    { method: 'POST', body },
  );
}

/** Detail GET — the only shape that includes `cues`. */
export async function fetchCreatorTranscription(options: {
  documentId: string;
  transcriptionId: string;
}): Promise<CreatorTranscription> {
  const { documentId, transcriptionId } = options;
  const res = await fetchJson<{ ok: boolean; transcription: CreatorTranscription }>(
    `/creator/documents/${encodeURIComponent(documentId)}/transcriptions/${encodeURIComponent(transcriptionId)}`,
    { method: 'GET' },
  );
  return res.transcription;
}

/** List GET — newest first, capped at 50, without cues. */
export async function listCreatorTranscriptions(options: {
  documentId: string;
}): Promise<CreatorTranscription[]> {
  const { documentId } = options;
  const res = await fetchJson<{ ok: boolean; transcriptions: CreatorTranscription[] }>(
    `/creator/documents/${encodeURIComponent(documentId)}/transcriptions`,
    { method: 'GET' },
  );
  return res.transcriptions;
}

/**
 * Closed set of failure reasons the auto-caption UI can honestly render —
 * mapped from the server's error codes and HTTP statuses. Each reason has
 * a dedicated i18n message; nothing here invents a success state.
 */
export type TranscriptionErrorReason =
  /** 503 TRANSCRIPTION_UNAVAILABLE — no STT provider configured. */
  | 'unavailable'
  /** 422 MEDIA_RECEIPT_MISSING — the clip's media was never uploaded/finalized. */
  | 'receiptMissing'
  /** 422 MEDIA_RECEIPT_MISMATCH — stored URI diverges from the receipt. */
  | 'receiptMismatch'
  /** 425 MEDIA_NOT_READY — processing/moderation not finished yet. */
  | 'notReady'
  /** 422 MEDIA_UNAVAILABLE — rejected/quarantined media. */
  | 'mediaUnavailable'
  /** 403 — actor lost editor access on the document. */
  | 'forbidden'
  /** 404 — document row missing. */
  | 'notFound'
  /** Row terminal-failed by the worker (provider_timeout, provider_http_*, …). */
  | 'providerFailed'
  /** Network/transport failure or an unmapped server error. */
  | 'network';

/** Extract the server's error code from a thrown API error, when present. */
function serverErrorCode(err: unknown): string | null {
  if (!(err instanceof Error)) return null;
  const details = (err as { details?: unknown }).details;
  if (details && typeof details === 'object') {
    const code = (details as { code?: unknown }).code;
    if (typeof code === 'string' && code) return code;
  }
  return null;
}

/** Map a thrown error (or a failed row's `error` code) to the UI reason set. */
export function classifyTranscriptionError(
  err: unknown,
  status?: number,
): TranscriptionErrorReason {
  const code = serverErrorCode(err);
  const effectiveStatus = status ?? (err as { status?: number } | null)?.status;
  if (code === 'TRANSCRIPTION_UNAVAILABLE' || effectiveStatus === 503) return 'unavailable';
  if (code === 'MEDIA_RECEIPT_MISSING') return 'receiptMissing';
  if (code === 'MEDIA_RECEIPT_MISMATCH') return 'receiptMismatch';
  if (code === 'MEDIA_NOT_READY' || effectiveStatus === 425) return 'notReady';
  if (code === 'MEDIA_UNAVAILABLE') return 'mediaUnavailable';
  if (effectiveStatus === 403) return 'forbidden';
  if (effectiveStatus === 404) return 'notFound';
  if (code && code.startsWith('provider_')) return 'providerFailed';
  return 'network';
}