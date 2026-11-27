/**
 * Creator transcription wire contracts — the
 * `/creator/documents/:documentId/transcriptions` surface shared by the
 * mobile app, the web app and the API.
 *
 * Source of truth:
 *   - backend/api/src/routes/creatorTranscriptions.ts (HTTP surface)
 *   - backend/api/src/services/creatorTranscriptionService.ts (row → wire
 *     serializers and request orchestration)
 *   - backend/api/src/db/migrations/399_creator_transcriptions.sql (durable
 *     schema the serializers read)
 *
 * What a transcription IS: one asynchronous speech-to-text run over the
 * audio of a creator document's video clip(s). The `creator_transcription`
 * BullMQ job fetches each clip's finalized upload, extracts a mono 16 kHz
 * WAV of the authored trim window, sends it to a Whisper-compatible
 * endpoint, and re-times the returned segments onto the document timeline.
 *
 * Cue timing contract (the part Phase-1 caption materialization depends on):
 *   - `startMs`/`endMs` are ABSOLUTE document-timeline milliseconds in the
 *     same coordinate space `compositionPageTimelineStarts` produces for
 *     the stitched export — NOT clip-relative, NOT page-local.
 *   - The interval is half-open `[startMs, endMs)`, matching the layer
 *     `timeRange` visibility rule the renderer already uses.
 *   - `pageId`/`layerId` name the clip that produced the cue so a
 *     whole-document run can be split back per page.
 *   - Cues are DERIVED DATA: they may be recomputed, replaced, or deleted
 *     with the transcription row. They are never authoritative document
 *     content — Phase-1 turns them into real caption layers, at which point
 *     the layers (not these rows) become the source of truth.
 *
 * Honesty contract:
 *   - `provider`/`model` always name the engine that ran (or will run);
 *     there is no anonymous transcription.
 *   - `confidence`/`speaker` are NULL unless the provider actually reports
 *     them — Whisper's verbose_json does not, so NULL is the common case.
 *   - A `failed` row carries a safe bounded `error`; raw provider bodies
 *     and signed URLs are never persisted or returned.
 *
 * Type-only module: consumers use `import type`.
 */

/** Lifecycle of one transcription job. Terminal states never reopen. */
export type CreatorTranscriptionStatus =
  | 'pending'
  | 'processing'
  | 'completed'
  | 'failed';

/**
 * One timed caption cue, already re-timed onto the document timeline.
 * Emitted only for `completed` transcriptions (the table is written
 * atomically with the status flip, so a non-completed row never has cues).
 */
export interface CreatorTranscriptionCue {
  id: string;
  /** Parent transcription id (denormalized for client convenience). */
  transcriptionId: string;
  /** Deterministic order within the transcription, sorted by startMs. */
  cueIndex: number;
  /** Page whose clip produced this cue; NULL only on legacy/malformed rows. */
  pageId: string | null;
  /** Media layer id inside that page; NULL only on legacy/malformed rows. */
  layerId: string | null;
  /** Absolute document-timeline start, half-open [startMs, endMs). */
  startMs: number;
  /** Absolute document-timeline end, exclusive. Always > startMs. */
  endMs: number;
  /** Recognized text for this interval. */
  text: string;
  /** Provider confidence in [0,1], or NULL when unreported. */
  confidence: number | null;
  /** Speaker label when the provider diarizes, else NULL. */
  speaker: string | null;
}

/**
 * The transcription record as returned by GET endpoints. `cues` is present
 * only on the detail response and only populated for `completed` rows;
 * list responses omit it entirely.
 */
export interface CreatorTranscription {
  id: string;
  documentId: string;
  /** NULL = the run covered every transcribable video clip in the document. */
  pageId: string | null;
  status: CreatorTranscriptionStatus;
  /** Language hint the request carried, or the provider-reported language. */
  language: string | null;
  /** Provider identifier, e.g. 'openai-whisper'. */
  provider: string;
  /** Provider model identifier, e.g. 'whisper-1'. */
  model: string | null;
  /** Safe bounded failure detail; NULL unless status === 'failed'. */
  error: string | null;
  /** Number of persisted cues (0 until completed). */
  cueCount: number;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  completedAt: string | null;
  /** Detail-response only: the timed cues, ordered by startMs. */
  cues?: CreatorTranscriptionCue[];
}

/** Successful POST /creator/documents/:documentId/transcriptions. */
export interface CreatorTranscriptionCreatedResponse {
  ok: true;
  /**
   * The queued (or already-active, when deduplicated) transcription.
   * `deduplicated: true` means an active row for the same scope already
   * existed and no new job was enqueued — clients should poll that row.
   */
  transcription: CreatorTranscription;
  deduplicated?: boolean;
}

/** Successful GET .../transcriptions (list). */
export interface CreatorTranscriptionListResponse {
  ok: true;
  transcriptions: CreatorTranscription[];
}

/** Successful GET .../transcriptions/:id (detail, includes cues). */
export interface CreatorTranscriptionDetailResponse {
  ok: true;
  transcription: CreatorTranscription;
}

/** Shared error envelope shape used across the transcription routes. */
export interface CreatorTranscriptionErrorResponse {
  ok: false;
  error: string;
  /** Machine-readable failure code when the route emits one. */
  code?: string;
}

/**
 * POST body: optional scope + language hint.
 * `pageId` restricts the run to that page's video clip; absent = all clips.
 */
export interface RequestCreatorTranscriptionBody {
  pageId?: string;
  /** BCP-47-ish hint forwarded to the provider (e.g. 'en'). */
  language?: string;
}

// ── Failure codes emitted by the routes/service ──────────────────────
//
// These are the stable `code` values clients may switch on. Anything not
// listed is a generic HTTP failure.
//
//   CREATOR_DOCUMENT_NOT_FOUND  — document missing or not visible (404)
//   CREATOR_DOCUMENT_FORBIDDEN  — authenticated but lacks access (403)
//   CREATOR_DOCUMENT_INVALID    — stored document_json is unusable (422)
//   PAGE_NOT_FOUND              — pageId scope names no page (404)
//   NO_TRANSCRIBABLE_VIDEO      — scope has no video clip to transcribe (422)
//   TRANSCRIPTION_UNAVAILABLE   — provider not configured on this deploy (503)
//   MEDIA_RECEIPT_MISSING       — clip media lacks a finalized upload receipt (422)
//   MEDIA_RECEIPT_MISMATCH      — receipt/URL/asset binding check failed (422)
//   MEDIA_NOT_READY             — asset still processing/scanning (425)
//   MEDIA_UNAVAILABLE           — asset failed review or is gone (422)
//   TRANSCRIPTION_NOT_FOUND     — transcription id unknown for this document (404)
//   VALIDATION_ERROR            — Zod rejection (400/422 per route convention)
//   ENQUEUE_FAILED              — row created but the queue rejected it (500)
//   INTERNAL_ERROR              — unexpected failure (500)
