// ───────────────────────────────────────────────────────────────────────────
// CaptionTranscription — turning server speech-to-text cues into caption
// cues in the document.
//
// The backend transcription pipeline (POST /creator/documents/:id/
// transcriptions → BullMQ worker → Whisper) returns cues as plain rows:
// `{ pageId, startMs, endMs, text }` with ABSOLUTE document-timeline times
// (the worker already folded page transitions, clip speed curves and
// freeze frames — see backend/api/src/lib/media/creatorTranscriptionTiming.ts).
// This module is the client half of that contract: it plans which page each
// cue lands on and applies them as ordinary caption-cue text layers through
// `addCaptionCueToDocument`, so the result is byte-identical to hand-authored
// cues — same renderer, same export parity, same editing ops.
//
// The transcribable-clip predicate mirrors the server's
// `findTranscribableClips` (first visible, unmuted video media layer with a
// positive trim window and a server-side media reference) so the UI can fail
// fast with an honest message instead of a 422 round-trip. The server remains
// the authority — a client-side pass only avoids the obvious dead ends.
//
// Every function is immutable and pure; history lives above this module
// (callers commit the returned document exactly once per user action).
// ───────────────────────────────────────────────────────────────────────────

import type { CreatorDocument, CreatorLayer } from './index';
import { addCaptionCueToDocument, normalizeCaptionCueRange } from './index';

/** A cue row as returned by the transcription endpoints (wire shape). */
export interface TranscriptionCueInput {
  pageId: string | null;
  startMs: number;
  endMs: number;
  text: string;
}

/** Why a layer is (not) transcribable — surfaced as honest UI copy. */
export type TranscribableCheck =
  | { ok: true; layer: CreatorLayer }
  | { ok: false; reason: 'noMediaLayer' | 'notVideo' | 'muted' | 'noMediaReceipt' };

/**
 * True when the layer can carry speech the server will transcribe: a media
 * layer, visible, not fully muted, with a positive trim window and a
 * server-side media reference (remote URI or finalization receipt).
 * Mirrors `findTranscribableClips` in
 * backend/api/src/lib/media/creatorTranscriptionTiming.ts.
 */
export function isTranscribableVideoLayer(layer: CreatorLayer): boolean {
  if (layer.type !== 'media') return false;
  if (layer.hidden || layer.opacity <= 0) return false;
  const payload = layer.payload;
  if (payload.mediaType !== 'video') return false;
  const volume = typeof payload.volume === 'number' ? payload.volume : 1;
  if (volume <= 0) return false;
  const start = Number.isFinite(payload.trimStartMs) ? payload.trimStartMs! : 0;
  const end = Number.isFinite(payload.trimEndMs)
    ? payload.trimEndMs!
    : Number.isFinite(payload.videoDurationMs)
      ? payload.videoDurationMs!
      : 0;
  if (!(end > start)) return false;
  return Boolean(payload.mediaUri || payload.mediaFinalizationId);
}

/**
 * The layer a transcription request would target on `page`: the first
 * transcribable video media layer in document order — the same choice the
 * server makes. Null with a reason when the page cannot be transcribed.
 */
export function findTranscribableVideoLayer(
  page: CreatorDocument['pages'][number] | undefined,
): TranscribableCheck {
  if (!page || page.layers.length === 0) return { ok: false, reason: 'noMediaLayer' };
  let sawMedia = false;
  let sawVideo = false;
  for (const layer of page.layers) {
    if (layer.type !== 'media') continue;
    sawMedia = true;
    if (layer.hidden || layer.opacity <= 0) continue;
    if (layer.payload.mediaType !== 'video') continue;
    sawVideo = true;
    const volume = typeof layer.payload.volume === 'number' ? layer.payload.volume : 1;
    if (volume <= 0) continue;
    if (!isTranscribableVideoLayer(layer)) {
      // Video, audible, but no usable trim window or no server receipt yet.
      continue;
    }
    return { ok: true, layer };
  }
  if (!sawMedia) return { ok: false, reason: 'noMediaLayer' };
  if (!sawVideo) return { ok: false, reason: 'notVideo' };
  return { ok: false, reason: 'muted' };
}

export interface ApplyCaptionCuesResult {
  document: CreatorDocument;
  /** Cues written as caption-cue layers. */
  appliedCount: number;
  /** Cues skipped: empty text, degenerate range, or a pageId not in the doc. */
  skippedCount: number;
}

/**
 * Apply transcription cues to `doc` as caption-cue layers. Cues are placed
 * on the page whose id matches `cue.pageId` (cues for pages the document no
 * longer has are skipped, not re-homed — an invented page would lie about
 * timing). Each applied cue carries its absolute `timeRange`, so it renders
 * and exports exactly where the transcript placed it.
 *
 * Never returns null: an all-skipped batch yields the untouched document
 * with `appliedCount: 0`, which the caller treats as "nothing to commit".
 */
export function applyCaptionCuesToDocument(
  doc: CreatorDocument,
  cues: readonly TranscriptionCueInput[],
): ApplyCaptionCuesResult {
  let working = doc;
  let appliedCount = 0;
  let skippedCount = 0;
  for (const cue of cues) {
    const pageIndex = doc.pages.findIndex((p) => p.id === cue.pageId);
    const text = cue.text.trim();
    const range = normalizeCaptionCueRange(cue.startMs, cue.endMs);
    if (pageIndex < 0 || !text || !range) {
      skippedCount += 1;
      continue;
    }
    const result = addCaptionCueToDocument(working, pageIndex, { text, timeRange: range });
    if (!result) {
      skippedCount += 1;
      continue;
    }
    working = result.document;
    appliedCount += 1;
  }
  return { document: working, appliedCount, skippedCount };
}

/**
 * Replace one cue's text in an immutable copy of the list — the pre-apply
 * draft edit the Captions sheet makes before `applyCaptionCuesToDocument`
 * runs. Generic over the row shape so the wire cue's `id`/`cueIndex` survive
 * (React keys stay stable across edits). An out-of-range index returns a copy
 * of the input — a content no-op, never a partial write. Text is
 * stored exactly as typed; trimming and empty-cue skipping happen at apply
 * time (in `applyCaptionCuesToDocument`), not here, so a half-typed row is
 * never silently rewritten under the user.
 */
export function patchTranscriptionCueText<T extends TranscriptionCueInput>(
  cues: readonly T[],
  index: number,
  text: string,
): T[] {
  if (index < 0 || index >= cues.length) return [...cues];
  return cues.map((cue, i) => (i === index ? { ...cue, text } : cue));
}

/**
 * True when `draft` diverges from the `original` transcript in any cue's
 * pageId, window, or text — this drives the "Reset edits" affordance so it
 * appears only when there is something to reset. A length mismatch counts as
 * edited (defensive; the draft is always seeded from the transcript).
 */
export function hasTranscriptionCueTextEdits(
  original: readonly TranscriptionCueInput[],
  draft: readonly TranscriptionCueInput[],
): boolean {
  if (original.length !== draft.length) return true;
  return draft.some((cue, i) => {
    const o = original[i];
    return o.pageId !== cue.pageId
      || o.startMs !== cue.startMs
      || o.endMs !== cue.endMs
      || o.text !== cue.text;
  });
}