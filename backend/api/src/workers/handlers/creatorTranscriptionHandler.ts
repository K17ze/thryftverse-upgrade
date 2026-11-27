/**
 * creator_transcription BullMQ job handler.
 *
 * One job = one `creator_transcriptions` row. The handler:
 *
 *   1. loads the row and re-validates the requester's document access
 *      (collaborator removal between enqueue and run must fail the job,
 *      not transcribe for a revoked user);
 *   2. re-walks the CURRENT document_json for transcribable clips — the
 *      document may have been edited between request and run, so the
 *      request-time clip set is never trusted;
 *   3. re-resolves each clip's media through the finalized-receipt binding
 *      (same checks as the video export);
 *   4. per clip: fetch the verified source → FFmpeg `atrim` the authored
 *      window to mono 16 kHz WAV → Whisper-compatible transcription →
 *      re-time each provider segment onto the document timeline via the
 *      export-mirroring segment model in creatorTranscriptionTiming;
 *   5. persists cues + terminal status in ONE transaction — cues are
 *      wiped and rewritten so a retried job is idempotent.
 *
 * Failure honesty: every classified failure lands on the row's `error`
 * (bounded, never a raw provider body or signed URL) and flips status to
 * 'failed'. A 'failed' row is terminal — re-running is a NEW transcription
 * row, which is also what keeps provider spend deliberate. Unexpected
 * errors (DB faults, bugs) rethrow so BullMQ retries/DLQs them.
 */

import crypto from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Pool, PoolClient } from 'pg';
import { db as sharedDb } from '../../db/pool.js';
import { config } from '../../config.js';
import { logger } from '../../lib/logger.js';
import { requireDraftRole } from '../../lib/creatorDocumentAccess.js';
import { fetchReceiptMediaSource } from '../../lib/receiptMediaSource.js';
import { FfmpegError, runFfmpeg } from '../../lib/media/ffmpeg.js';
import {
  CreatorTranscriptionProviderError,
  transcribeCreatorAudio,
  type CreatorTranscriptionProviderResult,
} from '../../lib/creatorTranscriptionProvider.js';
import {
  findTranscribableClips,
  mapSourceIntervalToClipOutput,
  transcriptionPageTimelineStarts,
  type CreatorTranscriptionClipSpec,
} from '../../lib/media/creatorTranscriptionTiming.js';
import {
  resolveClipMediaSources,
  type ResolvedClipSource,
} from '../../services/creatorTranscriptionService.js';
import type { CreatorTranscriptionJobData } from '../../lib/queues.js';

// ── Bounds (mirroring the export's source-fetch contract) ──────────────

/** Same ceiling the video export applies to a primary source. */
const SOURCE_MAX_BYTES = 500 * 1024 * 1024;
const SOURCE_FETCH_TIMEOUT_MS = 30_000;
/** FFmpeg audio extraction is decode-bound; 2 min is generous for clips. */
const AUDIO_EXTRACT_TIMEOUT_MS = 120_000;
/** Bound on the persisted error string. */
const MAX_ERROR_CHARS = 400;

// ── Injectable seams (tests substitute these; production uses defaults) ──

export interface CreatorTranscriptionHandlerDeps {
  /** Defaults to the shared pg Pool. */
  db?: Pool;
  /**
   * Fetch + extract + read one clip's WAV. Defaults to
   * {@link extractClipAudioWav} (receipt-pinned fetch → temp file →
   * ffmpeg atrim → 16 kHz mono WAV). Tests inject a fake returning bytes.
   */
  prepareClipAudio?: (source: ResolvedClipSource) => Promise<Buffer>;
  /** Defaults to the real Whisper-compatible provider call. */
  transcribeAudio?: (params: {
    audio: Buffer;
    fileName?: string;
    language?: string | null;
    model?: string;
    timeoutMs?: number;
    baseUrl?: string;
    apiKey?: string | null;
  }) => Promise<CreatorTranscriptionProviderResult>;
}

interface TranscriptionRow {
  id: string;
  document_id: string;
  page_id: string | null;
  requested_by_user_id: string;
  status: string;
  language: string | null;
  provider: string;
  model: string | null;
}

/** Classified job failure — always lands on the row, never retried. */
class TranscriptionJobError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'TranscriptionJobError';
    this.code = code;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

// ── Audio extraction ───────────────────────────────────────────────────

/**
 * FFmpeg arg vector for clip-audio extraction — exported for tests.
 *
 * `atrim` cuts the authored source window sample-accurately (input-side
 * `-ss` is only keyframe-accurate and would shift every cue), `asetpts`
 * rebases the output clock to 0 so provider times land on the segment
 * model's window-relative base, and `-vn -ac 1 -ar 16000 -f wav` produces
 * the mono 16 kHz WAV Whisper expects. `-map 0:a:0` pins the FIRST audio
 * stream so a video with cover-art/data streams can't confuse the graph;
 * a clip with no audio stream fails honestly (no map match).
 */
export function buildClipAudioExtractionArgs(params: {
  inputPath: string;
  outputPath: string;
  spec: CreatorTranscriptionClipSpec;
}): string[] {
  const { inputPath, outputPath, spec } = params;
  const startSec = (spec.trimStartMs / 1000).toFixed(3);
  const endSec = (spec.trimEndMs / 1000).toFixed(3);
  return [
    '-y',
    '-i', inputPath,
    '-map', '0:a:0',
    '-af', `atrim=start=${startSec}:end=${endSec},asetpts=PTS-STARTPTS`,
    '-vn',
    '-ac', '1',
    '-ar', '16000',
    '-f', 'wav',
    outputPath,
  ];
}

/**
 * Default audio preparation: receipt-pinned fetch of the verified source
 * → temp file → ffmpeg atrim → read the WAV → cleanup. The full source is
 * fetched (not ranged) because ffmpeg needs a seekable input for atrim;
 * the fetch is bounded by the same 500 MB ceiling the export uses.
 */
export async function extractClipAudioWav(source: ResolvedClipSource): Promise<Buffer> {
  const dir = await mkdtemp(path.join(tmpdir(), 'creator-transcribe-'));
  const inputPath = path.join(dir, 'source.bin');
  const wavPath = path.join(dir, 'clip.wav');
  try {
    const bytes = await fetchReceiptMediaSource(
      source.sourceUrl,
      source.allowedSourceUrls,
      SOURCE_MAX_BYTES,
      SOURCE_FETCH_TIMEOUT_MS,
    );
    await writeFile(inputPath, bytes);
    await runFfmpeg(
      buildClipAudioExtractionArgs({ inputPath, outputPath: wavPath, spec: source.clip.spec }),
      undefined,
      { timeoutMs: AUDIO_EXTRACT_TIMEOUT_MS },
    );
    return await readFile(wavPath);
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

// ── Persistence ────────────────────────────────────────────────────────

interface NewCue {
  pageId: string;
  layerId: string;
  startMs: number;
  endMs: number;
  text: string;
}

const CUE_INSERT_CHUNK = 200;
const CUE_COLUMNS = 10;

/**
 * Persist the completed transcription atomically: wipe any cues a prior
 * attempt wrote, insert the new set (cue_index = sorted position), and
 * flip the row to 'completed' — all in one transaction. The status UPDATE
 * is guarded to active states and RETURNING-checked: if a concurrent
 * supersede already failed the row, the whole transaction rolls back so
 * orphaned cues can never attach to a failed transcription.
 */
async function persistTranscriptionResult(
  db: Pool,
  transcriptionId: string,
  cues: NewCue[],
  detectedLanguage: string | null,
): Promise<void> {
  const client: PoolClient = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `DELETE FROM creator_transcription_cues WHERE transcription_id = $1`,
      [transcriptionId],
    );

    for (let offset = 0; offset < cues.length; offset += CUE_INSERT_CHUNK) {
      const chunk = cues.slice(offset, offset + CUE_INSERT_CHUNK);
      const params: unknown[] = [];
      const tuples = chunk.map((cue, i) => {
        const base = i * CUE_COLUMNS;
        params.push(
          `ctxcue_${crypto.randomUUID()}`,
          transcriptionId,
          offset + i,
          cue.pageId,
          cue.layerId,
          cue.startMs,
          cue.endMs,
          cue.text,
          null, // confidence — Whisper verbose_json reports none; NULL is honest
          null, // speaker — Whisper does not diarize
        );
        const p = (n: number) => `$${base + n + 1}`;
        return `(${p(0)}, ${p(1)}, ${p(2)}, ${p(3)}, ${p(4)}, ${p(5)}, ${p(6)}, ${p(7)}, ${p(8)}, ${p(9)})`;
      });
      await client.query(
        `INSERT INTO creator_transcription_cues
           (id, transcription_id, cue_index, page_id, layer_id, start_ms, end_ms, text, confidence, speaker)
         VALUES ${tuples.join(', ')}`,
        params,
      );
    }

    const updated = await client.query(
      `UPDATE creator_transcriptions
          SET status = 'completed',
              cue_count = $2,
              language = COALESCE($3, language),
              error = NULL,
              completed_at = NOW()
        WHERE id = $1 AND status IN ('pending', 'processing')
        RETURNING id`,
      [transcriptionId, cues.length, detectedLanguage],
    );
    if (!updated.rowCount) {
      throw new Error('transcription row is no longer active — refusing to persist cues');
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/** Bounded, safe failure text for the `error` column — never a raw body/URL. */
function safeJobError(error: unknown): string {
  if (error instanceof TranscriptionJobError) {
    return `${error.code}: ${error.message}`.slice(0, MAX_ERROR_CHARS);
  }
  if (error instanceof CreatorTranscriptionProviderError) {
    return `provider_${error.code}: ${error.message}`.slice(0, MAX_ERROR_CHARS);
  }
  if (error instanceof FfmpegError) {
    return `ffmpeg_${error.category}`.slice(0, MAX_ERROR_CHARS);
  }
  return 'unexpected_error';
}

async function markFailed(db: Pool, transcriptionId: string, error: unknown): Promise<void> {
  await db.query(
    `UPDATE creator_transcriptions
        SET status = 'failed', error = $2, completed_at = NOW()
      WHERE id = $1 AND status IN ('pending', 'processing')`,
    [transcriptionId, safeJobError(error)],
  ).catch((updateError) => {
    logger.error({ err: updateError, transcriptionId }, '[creatorTranscription] failed to mark transcription failed');
  });
}

// ── Job entry point ────────────────────────────────────────────────────

/**
 * Process one `creator_transcription` job. Idempotent: terminal rows are
 * skipped, active rows are (re)processed — cue persistence wipes and
 * rewrites so a BullMQ retry after a mid-job crash converges.
 */
export async function processCreatorTranscriptionJob(
  data: CreatorTranscriptionJobData,
  deps: CreatorTranscriptionHandlerDeps = {},
): Promise<void> {
  const db = deps.db ?? sharedDb;
  const prepareClipAudio = deps.prepareClipAudio ?? extractClipAudioWav;
  const transcribeAudio = deps.transcribeAudio ?? ((params) => transcribeCreatorAudio(params));

  const loaded = await db.query<TranscriptionRow>(
    `SELECT id, document_id, page_id, requested_by_user_id, status, language, provider, model
       FROM creator_transcriptions WHERE id = $1 LIMIT 1`,
    [data.transcriptionId],
  );
  const row = loaded.rows[0];
  if (!row) {
    logger.info({ transcriptionId: data.transcriptionId }, '[creatorTranscription] row gone — skipping');
    return;
  }
  if (row.status === 'completed' || row.status === 'failed') {
    logger.info(
      { transcriptionId: row.id, status: row.status },
      '[creatorTranscription] terminal row — idempotent skip',
    );
    return;
  }

  await db.query(
    `UPDATE creator_transcriptions
        SET status = 'processing', started_at = COALESCE(started_at, NOW())
      WHERE id = $1 AND status IN ('pending', 'processing')`,
    [row.id],
  );

  const jobStart = Date.now();
  logger.info(
    { transcriptionId: row.id, documentId: row.document_id, pageId: row.page_id },
    '[creatorTranscription] job started',
  );

  try {
    // Re-validate access at run time — a collaborator removed between
    // enqueue and run must not get free transcription.
    const access = await requireDraftRole(db, row.document_id, row.requested_by_user_id, 'viewer');
    if (access.status !== 'ok') {
      throw new TranscriptionJobError(
        'access_revoked',
        'The transcription requester no longer has access to this document',
      );
    }

    const docResult = await db.query<{ document_json: string }>(
      `SELECT document_json::text AS document_json FROM creator_documents WHERE id = $1 LIMIT 1`,
      [row.document_id],
    );
    const docRow = docResult.rows[0];
    if (!docRow) {
      throw new TranscriptionJobError('document_missing', 'The source document no longer exists');
    }
    let document: unknown;
    try {
      document = JSON.parse(docRow.document_json);
    } catch {
      throw new TranscriptionJobError('document_invalid', 'The saved draft is not valid JSON');
    }
    if (!isRecord(document) || !Array.isArray(document['pages']) || document['pages'].length === 0) {
      throw new TranscriptionJobError('document_invalid', 'The saved draft has no renderable pages');
    }

    const clips = findTranscribableClips(document, row.page_id ?? undefined);
    if (clips.length === 0) {
      throw new TranscriptionJobError(
        'no_transcribable_video',
        row.page_id
          ? 'The selected page has no transcribable video clip'
          : 'This document has no transcribable video clip',
      );
    }

    const resolved = await resolveClipMediaSources({
      db,
      document,
      clips,
      documentId: row.document_id,
      actorUserId: row.requested_by_user_id,
      creatorId: access.creatorId,
    });
    if (!resolved.ok) {
      throw new TranscriptionJobError(resolved.code.toLowerCase(), resolved.error);
    }

    const pageStarts = transcriptionPageTimelineStarts(document['pages']);
    const cues: NewCue[] = [];
    let detectedLanguage: string | null = null;

    for (const source of resolved.sources) {
      const wav = await prepareClipAudio(source);
      const result = await transcribeAudio({
        audio: wav,
        fileName: `clip-${source.clip.layerId}.wav`,
        language: row.language,
        model: row.model ?? config.creatorTranscriptionModel,
        timeoutMs: config.creatorTranscriptionTimeoutMs,
        baseUrl: config.openAiBaseUrl,
        apiKey: config.openAiApiKey,
      });
      detectedLanguage ??= result.language;

      const pageStartMs = pageStarts[source.clip.pageIndex] ?? 0;
      for (const segment of result.segments) {
        for (const interval of mapSourceIntervalToClipOutput(
          source.clip.spec,
          segment.startMs,
          segment.endMs,
        )) {
          const startMs = Math.round(pageStartMs + interval.startMs);
          const endMs = Math.round(pageStartMs + interval.endMs);
          if (endMs <= startMs) continue;
          cues.push({
            pageId: source.clip.pageId,
            layerId: source.clip.layerId,
            startMs,
            endMs,
            text: segment.text,
          });
        }
      }
    }

    // Deterministic cue order: document-timeline start, then end, then the
    // producing clip — identical inputs always produce identical cue_index.
    cues.sort((a, b) =>
      a.startMs - b.startMs
      || a.endMs - b.endMs
      || a.pageId.localeCompare(b.pageId)
      || a.layerId.localeCompare(b.layerId));

    await persistTranscriptionResult(db, row.id, cues, detectedLanguage);

    logger.info(
      { transcriptionId: row.id, cueCount: cues.length, durationMs: Date.now() - jobStart },
      '[creatorTranscription] job completed',
    );
  } catch (error) {
    await markFailed(db, row.id, error);
    logger.warn(
      { transcriptionId: row.id, err: error, durationMs: Date.now() - jobStart },
      '[creatorTranscription] job failed',
    );
    if (error instanceof TranscriptionJobError
      || error instanceof CreatorTranscriptionProviderError
      || error instanceof FfmpegError) {
      // Classified failure — the row now carries the honest terminal
      // state; the job itself completes so BullMQ does not retry a
      // deterministic outcome or dead-letter it.
      return;
    }
    // Unexpected (DB fault, bug) — let BullMQ retry; the row stays
    // 'processing' and the next attempt reprocesses idempotently.
    throw error;
  }
}
