/**
 * useAutoCaptions — the auto-caption flow inside the poster Captions sheet.
 *
 * Journey: tap "Auto captions" → the active page's video is uploaded if it
 * is still local → the working document is synced to the server row the
 * transcription API is scoped to → POST /creator/documents/:id/transcriptions
 * → poll the row until the worker finishes → preview the timed cues → apply
 * them as ordinary caption-cue layers in ONE history entry.
 *
 * Truthfulness rules this hook keeps:
 * - Every phase is real server state. 'transcribing' means a pending/
 *   processing row exists; 'ready' means status === 'completed' with cues.
 * - A failed or superseded request surfaces its honest reason (provider
 *   unavailable, media not finalized, still processing, access lost) —
 *   never a fabricated success, and never a generic spinner on a dead end.
 * - Polling is bounded (POLL_TIMEOUT_MS) and abortable; the controller is
 *   aborted on unmount and on cancel, so no timer or request leaks.
 * - The media-receipt substitution (local URI → finalized public URL +
 *   receipt ids) is applied through `setDocument` WITHOUT a history entry:
 *   it is the same receipt sync the publish flow performs, not an authored
 *   edit, and it must persist even if transcription later fails.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiRequestError } from '../../../lib/apiClient';
import {
  createCreatorDocument,
  fetchCreatorDocument,
  updateCreatorDocument,
} from '../../../services/creatorDocumentsApi';
import { uploadMedia } from '../../../services/mediaUpload';
import {
  classifyTranscriptionError,
  fetchCreatorTranscription,
  requestCreatorTranscription,
  type CreatorTranscription,
  type CreatorTranscriptionCue,
  type TranscriptionErrorReason,
} from '../../../services/creatorTranscriptionsApi';
import type { CreatorDocument } from '../../core/projectStore/composition';
import {
  applyCaptionCuesToDocument,
  findTranscribableVideoLayer,
} from '../../core/projectStore/composition';
import {
  hasTranscriptionCueTextEdits,
  patchTranscriptionCueText,
} from '../../core/projectStore/composition/captionTranscription';
import { isLocalUri } from '../../core/projectStore/mediaReferenceWalker';
import { replaceMediaReference } from '../../core/projectStore/mediaReferenceReplacement';
import type { CreatorContextValue } from '../../core/session/CreatorContext';

/** Poll cadence while the worker transcribes. */
const POLL_INTERVAL_MS = 2500;
/** Hard ceiling for the polling phase (provider timeout is 180s server-side). */
const POLL_TIMEOUT_MS = 300_000;

export type AutoCaptionFailureReason =
  | TranscriptionErrorReason
  /** The active page has no transcribable video clip. */
  | 'noVideo'
  /** The document save hit a concurrent-edit conflict (409). */
  | 'conflict'
  /** Every returned cue was unplaceable (empty text, missing page). */
  | 'noPlaceableCues';

export type AutoCaptionPhase =
  | { tag: 'idle' }
  /** Uploading the page's local video, if needed. */
  | { tag: 'preparing' }
  /** Syncing the working document to its server row. */
  | { tag: 'saving' }
  /** A pending/processing transcription row exists; polling. */
  | { tag: 'transcribing' }
  /** Completed — `transcription.cues` holds the timed segments. */
  | { tag: 'ready'; transcription: CreatorTranscription }
  /** Cues were applied to the document (count shown in the sheet). */
  | { tag: 'applied'; count: number }
  | { tag: 'failed'; reason: AutoCaptionFailureReason; canRetry: boolean }
  /** 503 — no STT provider configured; retrying cannot help. */
  | { tag: 'unavailable' };

export interface UseAutoCaptionsResult {
  phase: AutoCaptionPhase;
  /** Live elapsed seconds during the transcribing phase (0 otherwise). */
  elapsedSeconds: number;
  /** The editable pre-apply draft of the ready transcript's cues (null unless ready). */
  draftCues: CreatorTranscriptionCue[] | null;
  /** True when the draft text diverges from the server transcript. */
  edited: boolean;
  /** True when at least one draft cue has non-empty text (gates Apply). */
  canApply: boolean;
  /** Cue count of the ready transcription (0 elsewhere). */
  cueCount: number;
  /** Run the flow: upload → save → transcribe → poll. No-op while busy. */
  generate: () => Promise<void>;
  /** Apply the (possibly edited) draft cues as caption-cue layers — one history entry. */
  apply: () => void;
  /** Replace one draft cue's text (immutable; an out-of-range index is a no-op). */
  editDraftCue: (index: number, text: string) => void;
  /** Restore the draft to the untouched server transcript. */
  discardDraftEdits: () => void;
  /** Dismiss a terminal result / cancel an in-flight run. */
  reset: () => void;
}

export function useAutoCaptions(
  context: Pick<CreatorContextValue, 'document' | 'activePageIndex' | 'commitDocument' | 'setDocument'>,
  historyAddLabel: string,
): UseAutoCaptionsResult {
  const { document, activePageIndex, commitDocument, setDocument } = context;

  const [phase, setPhase] = useState<AutoCaptionPhase>({ tag: 'idle' });
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  /** Editable pre-apply draft of the ready transcript's cues. Null unless the
   *  flow is in 'ready'; text edits here are what `apply` writes to the doc —
   *  the server transcript is never mutated, so "Reset edits" can restore it. */
  const [draftCues, setDraftCues] = useState<CreatorTranscriptionCue[] | null>(null);

  /** Aborts the in-flight run (poll loop + any request wired to it). */
  const runRef = useRef<AbortController | null>(null);
  /** Latest phase for async bail checks without stale closures. */
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  // Elapsed ticker for the transcribing phase — cleaned up on unmount and
  // on every phase change, so no interval survives the sheet.
  useEffect(() => {
    if (phase.tag !== 'transcribing') {
      setElapsedSeconds(0);
      return;
    }
    const startedAt = Date.now();
    const timer = setInterval(() => {
      setElapsedSeconds(Math.round((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, [phase.tag]);

  // Unmount guard: abort whatever the run is waiting on.
  useEffect(() => () => runRef.current?.abort(), []);

  const reset = useCallback(() => {
    runRef.current?.abort();
    runRef.current = null;
    setDraftCues(null);
    setPhase({ tag: 'idle' });
  }, []);

  const fail = useCallback((reason: AutoCaptionFailureReason, canRetry: boolean) => {
    setPhase({ tag: 'failed', reason, canRetry });
  }, []);

  const generate = useCallback(async () => {
    if (phaseRef.current.tag === 'preparing'
      || phaseRef.current.tag === 'saving'
      || phaseRef.current.tag === 'transcribing') return;

    const controller = new AbortController();
    runRef.current?.abort();
    runRef.current = controller;
    const aborted = () => controller.signal.aborted;

    // ── 1. Fail fast on a page the server could not transcribe ──────────
    const page = document.pages[activePageIndex];
    const check = findTranscribableVideoLayer(page);
    if (!check.ok) {
      fail('noVideo', false);
      return;
    }
    const layer = check.layer;
    if (layer.type !== 'media') { fail('noVideo', false); return; }

    // ── 2. Upload the page's video when it is still a local file ────────
    let working: CreatorDocument = document;
    const mediaUri = layer.payload.mediaUri;
    if (mediaUri && isLocalUri(mediaUri)) {
      setPhase({ tag: 'preparing' });
      try {
        const receipt = await uploadMedia(mediaUri, 'posters');
        if (aborted()) return;
        // Receipt sync — not an authored edit, so no history entry; it must
        // persist even if transcription later fails (it is what publish
        // would upload anyway).
        working = replaceMediaReference(
          working,
          layer.id,
          'mediaUri',
          receipt.publicUrl,
          { finalizationId: receipt.finalizationId, mediaAssetId: receipt.mediaAssetId },
        );
        setDocument(working);
      } catch {
        if (aborted()) return;
        fail('network', true);
        return;
      }
    }
    if (aborted()) return;

    // ── 3. Sync the working document to its server row ──────────────────
    // The transcription API is scoped to creator_documents rows; a draft
    // that never reached the server 404s. Create-or-update with the same
    // self-heal the publish flow uses (428 → row exists → If-Match update).
    setPhase({ tag: 'saving' });
    try {
      try {
        await createCreatorDocument({ documentType: working.type, documentJson: working });
      } catch (err) {
        if (err instanceof ApiRequestError && err.status === 428) {
          const fetched = await fetchCreatorDocument(working.id);
          await updateCreatorDocument({
            documentId: working.id,
            documentJson: working,
            expectedLockVersion: fetched.lockVersion,
          });
        } else if (err instanceof ApiRequestError && err.status === 409) {
          fail('conflict', false);
          return;
        } else {
          throw err;
        }
      }
    } catch {
      if (aborted()) return;
      fail('network', true);
      return;
    }
    if (aborted()) return;

    // ── 4. Request transcription for the active page ────────────────────
    setPhase({ tag: 'transcribing' });
    let transcription: CreatorTranscription;
    try {
      const res = await requestCreatorTranscription({
        documentId: working.id,
        ...(page ? { pageId: page.id } : {}),
      });
      transcription = res.transcription;
    } catch (err) {
      if (aborted()) return;
      const reason = classifyTranscriptionError(err);
      if (reason === 'unavailable') {
        setPhase({ tag: 'unavailable' });
      } else {
        fail(reason, reason === 'notReady' || reason === 'network');
      }
      return;
    }
    if (aborted()) return;

    // ── 5. Poll until the worker reaches a terminal state ───────────────
    const deadline = Date.now() + POLL_TIMEOUT_MS;
    while (!aborted()) {
      if (transcription.status === 'completed' || transcription.status === 'failed') break;
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        fail('network', true); // treat as unknown outcome — retry is safe
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, Math.min(POLL_INTERVAL_MS, remaining)));
      if (aborted()) return;
      try {
        transcription = await fetchCreatorTranscription({
          documentId: working.id,
          transcriptionId: transcription.id,
        });
      } catch {
        if (aborted()) return;
        // A dropped poll is an unknown outcome, not a failure: the row keeps
        // running server-side. Retry re-requests; the backend dedupes the
        // active row, so no duplicate job is created.
        fail('network', true);
        return;
      }
    }
    if (aborted()) return;

    if (transcription.status === 'failed') {
      // Terminal worker failure (provider timeout/unreachable/HTTP, empty
      // audio, access revoked, …). A new request creates a fresh row, so
      // retry is always safe — the backend dedupes only ACTIVE rows.
      fail('providerFailed', true);
      return;
    }
    setPhase({ tag: 'ready', transcription });
    setDraftCues([...(transcription.cues ?? [])]);
  }, [document, activePageIndex, fail, setDocument]);

  const apply = useCallback(() => {
    if (phase.tag !== 'ready' || !draftCues) return;
    // Apply the EDITED draft, not the raw server transcript — the whole point
    // of the pre-apply review step. applyCaptionCuesToDocument still trims and
    // skips empty/unplaceable cues, so a cleared row is honestly dropped.
    const result = applyCaptionCuesToDocument(document, draftCues);
    if (result.appliedCount === 0) {
      // Every cue was unplaceable (empty text, degenerate range, missing
      // page). Say so honestly instead of claiming captions were added.
      fail('noPlaceableCues', true);
      return;
    }
    commitDocument(result.document, historyAddLabel);
    setPhase({ tag: 'applied', count: result.appliedCount });
  }, [phase, draftCues, document, commitDocument, historyAddLabel, fail]);

  const editDraftCue = useCallback((index: number, text: string) => {
    setDraftCues((prev) => (prev ? patchTranscriptionCueText(prev, index, text) : prev));
  }, []);

  const discardDraftEdits = useCallback(() => {
    const p = phaseRef.current;
    if (p.tag !== 'ready') return;
    setDraftCues([...(p.transcription.cues ?? [])]);
  }, []);

  const edited = phase.tag === 'ready' && draftCues != null
    ? hasTranscriptionCueTextEdits(phase.transcription.cues ?? [], draftCues)
    : false;
  const canApply = draftCues != null && draftCues.some((cue) => cue.text.trim().length > 0);

  return {
    phase,
    elapsedSeconds,
    draftCues,
    edited,
    canApply,
    cueCount: phase.tag === 'ready' ? (phase.transcription.cues?.length ?? 0) : 0,
    generate,
    apply,
    editDraftCue,
    discardDraftEdits,
    reset,
  };
}