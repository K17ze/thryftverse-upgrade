/**
 * creatorTranscriptionProvider — the Whisper-compatible transcription
 * boundary for creator document clips.
 *
 * One call = one clip's extracted audio (mono 16 kHz WAV of the authored
 * trim window) → `POST {baseUrl}/audio/transcriptions` with
 * `response_format=verbose_json` + `timestamp_granularities[]=segment`,
 * returning timed segments. This is the same endpoint shape the OpenAI
 * Node SDK's `audio.transcriptions.create` produces — implemented on bare
 * `fetch` + `FormData`/`Blob` (Node 18+ globals) so no SDK dependency is
 * added, and `OPENAI_BASE_URL` keeps working for compatible gateways.
 *
 * Honesty contract:
 *   - no API key → `provider_not_configured` BEFORE any request;
 *   - non-2xx → `provider_http_<status>` with a bounded body snippet;
 *   - malformed/missing `segments` → an empty segment list (the caller
 *     persists zero cues — never fabricated timings);
 *   - every segment is defensively parsed: finite start/end SECONDS are
 *     converted to ms, empty text and non-positive intervals are dropped.
 *
 * The module takes `baseUrl`/`apiKey`/`fetchImpl` as parameters so tests
 * never touch the network or config — the worker passes `config.*`.
 */

export interface CreatorTranscriptionProviderSegment {
  /** Segment start in milliseconds (provider seconds × 1000, rounded). */
  startMs: number;
  /** Segment end in milliseconds. Always > startMs after filtering. */
  endMs: number;
  /** Recognized text, trimmed. */
  text: string;
}

export interface CreatorTranscriptionProviderResult {
  /** Full transcript text when the provider returns it (may be ''). */
  text: string;
  /** Provider-detected language code (e.g. 'en'), or null. */
  language: string | null;
  /** Provider-reported audio duration in ms, or null. */
  durationMs: number | null;
  /** Timed segments in provider order. Empty when none were returned. */
  segments: CreatorTranscriptionProviderSegment[];
}

/** Typed failure so callers can distinguish configuration from transport. */
export class CreatorTranscriptionProviderError extends Error {
  readonly code: string;
  readonly status: number | null;

  constructor(code: string, message: string, status: number | null = null) {
    super(message);
    this.name = 'CreatorTranscriptionProviderError';
    this.code = code;
    this.status = status;
  }
}

/** Bound on how much of an error body we keep for diagnostics. */
const ERROR_BODY_SNIPPET_CHARS = 400;
/** Defensive cap on segments accepted from one response. */
const MAX_PROVIDER_SEGMENTS = 5_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Transcribe one audio buffer through a Whisper-compatible endpoint.
 *
 * @param audio      WAV bytes (mono 16 kHz from the clip's trim window).
 * @param fileName   Multipart filename — affects provider-side type sniffing.
 * @param language   Optional language hint (e.g. 'en'); omitted = auto-detect.
 * @param model      Provider model id (e.g. 'whisper-1').
 * @param timeoutMs  Whole-request deadline.
 * @param baseUrl    e.g. config.openAiBaseUrl ('https://api.openai.com/v1').
 * @param apiKey     Bearer token; null/empty → provider_not_configured.
 * @param fetchImpl  Injectable fetch for tests (defaults to global fetch).
 */
export async function transcribeCreatorAudio(params: {
  audio: Buffer;
  fileName?: string;
  language?: string | null;
  model?: string;
  timeoutMs?: number;
  baseUrl?: string;
  apiKey?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<CreatorTranscriptionProviderResult> {
  const {
    audio,
    fileName = 'clip.wav',
    language = null,
    model = 'whisper-1',
    timeoutMs = 120_000,
    baseUrl = 'https://api.openai.com/v1',
    apiKey = null,
    fetchImpl = fetch,
  } = params;

  if (!apiKey || !apiKey.trim()) {
    throw new CreatorTranscriptionProviderError(
      'provider_not_configured',
      'Speech-to-text provider is not configured on this deployment',
    );
  }
  if (!audio || audio.length === 0) {
    throw new CreatorTranscriptionProviderError(
      'provider_empty_audio',
      'Refusing to transcribe an empty audio buffer',
    );
  }

  const form = new FormData();
  // Uint8Array view — Buffer<ArrayBufferLike> is not assignable to BlobPart
  // under this tsconfig's lib types; the bytes are identical.
  form.append('file', new Blob([new Uint8Array(audio)], { type: 'audio/wav' }), fileName);
  form.append('model', model);
  form.append('response_format', 'verbose_json');
  // Segment granularity is what caption cues need; word timestamps would
  // multiply payload size without changing the cue contract.
  form.append('timestamp_granularities[]', 'segment');
  if (language && language.trim()) {
    form.append('language', language.trim());
  }

  const url = `${baseUrl.replace(/\/+$/, '')}/audio/transcriptions`;
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: { authorization: `Bearer ${apiKey.trim()}` },
      body: form,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const name = error instanceof Error ? error.name : '';
    const timedOut = name === 'TimeoutError' || name === 'AbortError';
    throw new CreatorTranscriptionProviderError(
      timedOut ? 'provider_timeout' : 'provider_unreachable',
      timedOut
        ? `Transcription provider did not respond within ${timeoutMs}ms`
        : `Transcription provider request failed: ${error instanceof Error ? error.message : 'network error'}`,
    );
  }

  if (!response.ok) {
    let snippet = '';
    try {
      snippet = (await response.text()).slice(0, ERROR_BODY_SNIPPET_CHARS);
    } catch {
      // Body unreadable — status alone still classifies the failure.
    }
    throw new CreatorTranscriptionProviderError(
      `provider_http_${response.status}`,
      `Transcription provider returned HTTP ${response.status}${snippet ? `: ${snippet}` : ''}`,
      response.status,
    );
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new CreatorTranscriptionProviderError(
      'provider_bad_response',
      'Transcription provider returned a non-JSON response',
      response.status,
    );
  }

  return parseVerboseJson(payload);
}

/**
 * Defensive verbose_json parser — exported for direct unit testing.
 * Whisper's verbose_json shape:
 *   { task, language, duration, text,
 *     segments: [{ id, seek, start, end, text, ... }] }   // start/end SECONDS
 * Anything missing or malformed degrades to empty — never invented.
 */
export function parseVerboseJson(payload: unknown): CreatorTranscriptionProviderResult {
  const root = isRecord(payload) ? payload : {};

  const text = typeof root['text'] === 'string' ? root['text'] : '';
  const language = typeof root['language'] === 'string' && root['language'].trim()
    ? root['language'].trim().toLowerCase().slice(0, 16)
    : null;
  const durationSec = typeof root['duration'] === 'number' && Number.isFinite(root['duration'])
    ? root['duration']
    : null;
  const durationMs = durationSec !== null ? Math.round(durationSec * 1000) : null;

  const segments: CreatorTranscriptionProviderSegment[] = [];
  const rawSegments = Array.isArray(root['segments']) ? root['segments'] : [];
  for (const raw of rawSegments.slice(0, MAX_PROVIDER_SEGMENTS)) {
    if (!isRecord(raw)) continue;
    const startSec = typeof raw['start'] === 'number' && Number.isFinite(raw['start']) ? raw['start'] : null;
    const endSec = typeof raw['end'] === 'number' && Number.isFinite(raw['end']) ? raw['end'] : null;
    const segText = typeof raw['text'] === 'string' ? raw['text'].trim() : '';
    if (startSec === null || endSec === null || !segText) continue;
    const startMs = Math.round(startSec * 1000);
    const endMs = Math.round(endSec * 1000);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) continue;
    segments.push({ startMs, endMs, text: segText });
  }

  return { text, language, durationMs, segments };
}
