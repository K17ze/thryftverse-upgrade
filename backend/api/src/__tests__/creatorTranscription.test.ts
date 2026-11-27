import { describe, expect, it, vi, beforeEach } from 'vitest';

// config.ts requires DATABASE_URL at module load and the service reads
// openAiApiKey for the provider gate — set both before imports evaluate.
vi.hoisted(() => {
  process.env.DATABASE_URL ??= 'postgres://test:test@127.0.0.1:5432/test';
  process.env.OPENAI_API_KEY ??= 'test-openai-key';
});

import {
  CreatorTranscriptionProviderError,
  parseVerboseJson,
  transcribeCreatorAudio,
} from '../lib/creatorTranscriptionProvider.js';
import {
  getCreatorTranscription,
  listCreatorTranscriptions,
  requestCreatorTranscription,
} from '../services/creatorTranscriptionService.js';
import { processCreatorTranscriptionJob } from '../workers/handlers/creatorTranscriptionHandler.js';

// ── Shared fixtures ────────────────────────────────────────────────────

const videoUrl = 'https://cdn.example/clip.mp4';

function videoDocument() {
  return {
    type: 'poster',
    pages: [{
      id: 'page-a',
      durationMs: 10_000,
      layers: [{
        id: 'video-a',
        type: 'media',
        payload: {
          mediaType: 'video',
          mediaUri: videoUrl,
          mediaFinalizationId: 'final-video',
          mediaAssetId: 'asset-video',
          videoDurationMs: 60_000,
          trimStartMs: 0,
          trimEndMs: 10_000,
          speed: 1,
        },
      }],
    }],
  };
}

function finalizationRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'final-video',
    owner_id: 'owner-a',
    public_url: videoUrl,
    canonical_url: videoUrl,
    content_type: 'video/mp4',
    status: 'finalized',
    scope_ref_id: 'document-a',
    media_asset_id: 'asset-video',
    media_asset_status: 'publishable',
    media_asset_processing_status: 'completed',
    media_asset_scan_status: 'clean',
    media_asset_moderation_status: 'approved',
    ...overrides,
  };
}

function transcriptionRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'ctx_1',
    document_id: 'document-a',
    page_id: null,
    requested_by_user_id: 'owner-a',
    status: 'pending',
    language: null,
    provider: 'openai-whisper',
    model: 'whisper-1',
    error: null,
    cue_count: 0,
    created_at: new Date('2026-01-01T00:00:00Z'),
    updated_at: new Date('2026-01-01T00:00:00Z'),
    started_at: null,
    completed_at: null,
    ...overrides,
  };
}

/**
 * Fake pg Pool/Client. `routes` maps SQL substrings → row arrays; queries
 * are recorded so tests can assert on them. `connect()` returns a client
 * whose queries run through the same router inside a fake transaction.
 */
function fakeDb(routes: Array<{ match: string | RegExp; rows: unknown[] }>) {
  const queries: Array<{ sql: string; params: unknown[] }> = [];
  const run = async (sql: string, params: unknown[] = []) => {
    queries.push({ sql, params });
    for (const route of routes) {
      const hit = typeof route.match === 'string' ? sql.includes(route.match) : route.match.test(sql);
      if (hit) return { rows: route.rows, rowCount: route.rows.length };
    }
    return { rows: [], rowCount: 0 };
  };
  const client = {
    query: run,
    release: vi.fn(),
  };
  return {
    queries,
    connect: vi.fn(async () => client),
    query: vi.fn(run),
  };
}

function serviceRoutes(overrides: {
  document?: unknown;
  creatorId?: string;
  collaboratorRole?: string | null;
  finalizations?: unknown[];
  activeTranscriptions?: unknown[];
  insertRow?: unknown;
} = {}) {
  const document = overrides.document ?? videoDocument();
  const creatorId = overrides.creatorId ?? 'owner-a';
  return [
    { match: 'SELECT creator_id FROM creator_documents', rows: [{ creator_id: creatorId }] },
    { match: 'SELECT role FROM creator_collaborators', rows: overrides.collaboratorRole ? [{ role: overrides.collaboratorRole }] : [] },
    { match: 'SELECT document_json::text', rows: [{ document_json: JSON.stringify(document), creator_id: creatorId }] },
    { match: 'FROM upload_finalizations', rows: overrides.finalizations ?? [finalizationRow()] },
    { match: "role IN ('owner', 'editor')", rows: [{ user_id: 'owner-a' }] },
    { match: 'INSERT INTO creator_transcriptions', rows: [overrides.insertRow ?? transcriptionRow()] },
    { match: 'status IN (\'pending\', \'processing\')', rows: overrides.activeTranscriptions ?? [] },
  ];
}

// ── Provider tests ─────────────────────────────────────────────────────

describe('transcribeCreatorAudio', () => {
  const okFetch = (payload: unknown) => vi.fn(async () => new Response(JSON.stringify(payload), { status: 200 }));

  it('posts multipart verbose_json and parses segments', async () => {
    const fetchImpl = okFetch({
      text: 'hello world', language: 'en', duration: 2.5,
      segments: [{ start: 0.1, end: 1.2, text: ' hello ' }, { start: 1.2, end: 2.4, text: 'world' }],
    });
    const result = await transcribeCreatorAudio({
      audio: Buffer.from('wav'), apiKey: 'sk-test', fetchImpl: fetchImpl as never,
    });
    expect(result).toMatchObject({ text: 'hello world', language: 'en', durationMs: 2500 });
    expect(result.segments).toEqual([
      { startMs: 100, endMs: 1200, text: 'hello' },
      { startMs: 1200, endMs: 2400, text: 'world' },
    ]);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.openai.com/v1/audio/transcriptions');
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer sk-test');
    expect(init.body).toBeInstanceOf(FormData);
  });

  it('fails fast without an API key', async () => {
    const fetchImpl = vi.fn();
    await expect(transcribeCreatorAudio({ audio: Buffer.from('x'), apiKey: null, fetchImpl: fetchImpl as never }))
      .rejects.toMatchObject({ code: 'provider_not_configured' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('rejects empty audio before any request', async () => {
    const fetchImpl = vi.fn();
    await expect(transcribeCreatorAudio({ audio: Buffer.alloc(0), apiKey: 'k', fetchImpl: fetchImpl as never }))
      .rejects.toMatchObject({ code: 'provider_empty_audio' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('maps non-2xx to provider_http_<status>', async () => {
    const fetchImpl = vi.fn(async () => new Response('rate limited', { status: 429 }));
    await expect(transcribeCreatorAudio({ audio: Buffer.from('x'), apiKey: 'k', fetchImpl: fetchImpl as never }))
      .rejects.toMatchObject({ code: 'provider_http_429', status: 429 });
  });

  it('maps fetch failure to provider_unreachable', async () => {
    const fetchImpl = vi.fn(async () => { throw new Error('ECONNREFUSED'); });
    await expect(transcribeCreatorAudio({ audio: Buffer.from('x'), apiKey: 'k', fetchImpl: fetchImpl as never }))
      .rejects.toMatchObject({ code: 'provider_unreachable' });
  });

  it('honours baseUrl override (OpenAI-compatible gateways)', async () => {
    const fetchImpl = okFetch({ text: '', segments: [] });
    await transcribeCreatorAudio({
      audio: Buffer.from('x'), apiKey: 'k', baseUrl: 'https://gateway.example/v1/', fetchImpl: fetchImpl as never,
    });
    expect((fetchImpl.mock.calls[0] as unknown as [string])[0]).toBe('https://gateway.example/v1/audio/transcriptions');
  });
});

describe('parseVerboseJson', () => {
  it('drops malformed segments defensively', () => {
    const result = parseVerboseJson({
      text: 't', language: 'EN', duration: 1,
      segments: [
        { start: 0, end: 0.5, text: 'ok' },
        { start: 'bad', end: 1, text: 'x' },
        { start: 0.5, end: 0.5, text: 'zero' },
        { start: 0.5, end: 0.7, text: '  ' },
        'not-a-record',
      ],
    });
    expect(result.language).toBe('en');
    expect(result.segments).toEqual([{ startMs: 0, endMs: 500, text: 'ok' }]);
  });

  it('returns empty segments for non-object payloads', () => {
    expect(parseVerboseJson(null).segments).toEqual([]);
    expect(parseVerboseJson('x').segments).toEqual([]);
  });
});

// ── Service tests ──────────────────────────────────────────────────────

describe('requestCreatorTranscription', () => {
  beforeEach(() => vi.clearAllMocks());

  it('creates a pending row for an authorized editor', async () => {
    const db = fakeDb(serviceRoutes());
    const result = await requestCreatorTranscription({
      db: db as never, documentId: 'document-a', actorUserId: 'owner-a',
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.deduplicated).toBe(false);
      expect(result.value.transcription.status).toBe('pending');
      expect(result.value.transcription.provider).toBe('openai-whisper');
    }
    expect(db.queries.some((q) => q.sql.includes('INSERT INTO creator_transcriptions'))).toBe(true);
  });

  it('denies viewers (cost-bearing → editor minimum)', async () => {
    const db = fakeDb(serviceRoutes({ collaboratorRole: 'viewer' }));
    const result = await requestCreatorTranscription({
      db: db as never, documentId: 'document-a', actorUserId: 'viewer-u',
    });
    expect(result).toMatchObject({ ok: false, status: 403, code: 'CREATOR_DOCUMENT_FORBIDDEN' });
  });

  it('allows an editor collaborator', async () => {
    const db = fakeDb(serviceRoutes({ collaboratorRole: 'editor' }));
    const result = await requestCreatorTranscription({
      db: db as never, documentId: 'document-a', actorUserId: 'editor-u',
    });
    expect(result.ok).toBe(true);
  });

  it('returns 404 for missing documents', async () => {
    const db = fakeDb([{ match: 'SELECT creator_id FROM creator_documents', rows: [] }]);
    const result = await requestCreatorTranscription({
      db: db as never, documentId: 'missing', actorUserId: 'owner-a',
    });
    expect(result).toMatchObject({ ok: false, status: 404 });
  });

  it('deduplicates against an active row for the same scope', async () => {
    const active = transcriptionRow({ status: 'processing', started_at: new Date() });
    const db = fakeDb(serviceRoutes({ activeTranscriptions: [active] }));
    const result = await requestCreatorTranscription({
      db: db as never, documentId: 'document-a', actorUserId: 'owner-a',
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.deduplicated).toBe(true);
    expect(db.queries.some((q) => q.sql.includes('INSERT INTO creator_transcriptions'))).toBe(false);
  });

  it('supersedes a stale active row then inserts fresh', async () => {
    const stale = transcriptionRow({
      status: 'processing',
      started_at: new Date(Date.now() - 2 * 60 * 60 * 1000), // 2h ago > 60min stale
    });
    // The stale UPDATE runs first (returns the row), then the active SELECT
    // finds nothing → INSERT proceeds.
    const routes = serviceRoutes();
    routes.push({ match: "status = 'failed', error = 'stale_active_superseded'", rows: [stale] });
    const db = fakeDb(routes);
    const result = await requestCreatorTranscription({
      db: db as never, documentId: 'document-a', actorUserId: 'owner-a',
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.deduplicated).toBe(false);
    expect(db.queries.some((q) => q.sql.includes('stale_active_superseded'))).toBe(true);
  });

  it('rejects documents with no transcribable video', async () => {
    const imageDoc = { type: 'poster', pages: [{ id: 'p', durationMs: 5000, layers: [{ id: 'i', type: 'media', payload: { mediaType: 'image' } }] }] };
    const db = fakeDb(serviceRoutes({ document: imageDoc }));
    const result = await requestCreatorTranscription({
      db: db as never, documentId: 'document-a', actorUserId: 'owner-a',
    });
    expect(result).toMatchObject({ ok: false, status: 422, code: 'NO_TRANSCRIBABLE_VIDEO' });
  });

  it('fails fast when media lacks a finalized receipt', async () => {
    const doc = videoDocument();
    // strip the finalization id → receipt missing
    (doc.pages[0]!.layers[0]!.payload as Record<string, unknown>)['mediaFinalizationId'] = undefined;
    const db = fakeDb(serviceRoutes({ document: doc }));
    const result = await requestCreatorTranscription({
      db: db as never, documentId: 'document-a', actorUserId: 'owner-a',
    });
    expect(result).toMatchObject({ ok: false, status: 422, code: 'MEDIA_RECEIPT_MISSING' });
  });
});

describe('getCreatorTranscription / listCreatorTranscriptions', () => {
  it('returns detail with cues for the document owner', async () => {
    const cue = {
      id: 'ctxcue_1', transcription_id: 'ctx_1', cue_index: 0, page_id: 'page-a',
      layer_id: 'video-a', start_ms: 100, end_ms: 900, text: 'hi',
      confidence: null, speaker: null,
    };
    const db = fakeDb([
      { match: 'SELECT creator_id FROM creator_documents', rows: [{ creator_id: 'owner-a' }] },
      { match: 'SELECT * FROM creator_transcriptions WHERE id', rows: [transcriptionRow({ status: 'completed', cue_count: 1 })] },
      { match: 'FROM creator_transcription_cues', rows: [cue] },
    ]);
    const result = await getCreatorTranscription({
      db: db as never, documentId: 'document-a', transcriptionId: 'ctx_1', actorUserId: 'owner-a',
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.transcription.cues).toHaveLength(1);
      expect(result.value.transcription.cues![0]).toMatchObject({ startMs: 100, endMs: 900, text: 'hi' });
    }
  });

  it('404s when the transcription belongs to another document', async () => {
    const db = fakeDb([
      { match: 'SELECT creator_id FROM creator_documents', rows: [{ creator_id: 'owner-a' }] },
      { match: 'SELECT * FROM creator_transcriptions WHERE id', rows: [] },
    ]);
    const result = await getCreatorTranscription({
      db: db as never, documentId: 'document-a', transcriptionId: 'ctx_other', actorUserId: 'owner-a',
    });
    expect(result).toMatchObject({ ok: false, status: 404, code: 'TRANSCRIPTION_NOT_FOUND' });
  });

  it('lists transcriptions newest-first without cues', async () => {
    const db = fakeDb([
      { match: 'SELECT creator_id FROM creator_documents', rows: [{ creator_id: 'owner-a' }] },
      { match: 'FROM creator_transcriptions', rows: [transcriptionRow()] },
    ]);
    const result = await listCreatorTranscriptions({
      db: db as never, documentId: 'document-a', actorUserId: 'owner-a',
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.transcriptions).toHaveLength(1);
      expect(result.value.transcriptions[0]!.cues).toBeUndefined();
    }
  });
});

// ── Handler tests ──────────────────────────────────────────────────────

describe('processCreatorTranscriptionJob', () => {
  function handlerDb(overrides: { status?: string; document?: unknown } = {}) {
    const document = overrides.document ?? videoDocument();
    const status = overrides.status ?? 'pending';
    return fakeDb([
      { match: 'SELECT id, document_id, page_id', rows: [transcriptionRow({ status })] },
      { match: 'SELECT creator_id FROM creator_documents', rows: [{ creator_id: 'owner-a' }] },
      { match: 'SELECT document_json::text', rows: [{ document_json: JSON.stringify(document) }] },
      { match: 'FROM upload_finalizations', rows: [finalizationRow()] },
      { match: "role IN ('owner', 'editor')", rows: [{ user_id: 'owner-a' }] },
      { match: 'SELECT user_id FROM creator_collaborators', rows: [] },
      // persistTranscriptionResult's guarded status flip — RETURNING id.
      { match: "status = 'completed'", rows: [{ id: 'ctx_1' }] },
    ]);
  }

  it('skips terminal rows idempotently', async () => {
    const db = handlerDb({ status: 'completed' });
    const prepare = vi.fn();
    const transcribe = vi.fn();
    await processCreatorTranscriptionJob(
      { transcriptionId: 'ctx_1' },
      { db: db as never, prepareClipAudio: prepare, transcribeAudio: transcribe },
    );
    expect(prepare).not.toHaveBeenCalled();
    expect(transcribe).not.toHaveBeenCalled();
  });

  it('runs the full pipeline and persists mapped cues', async () => {
    const db = handlerDb();
    const prepare = vi.fn(async () => Buffer.from('wav-bytes'));
    const transcribe = vi.fn(async () => ({
      text: 'hello', language: 'en', durationMs: 2000,
      segments: [{ startMs: 500, endMs: 1500, text: 'hello' }],
    }));
    await processCreatorTranscriptionJob(
      { transcriptionId: 'ctx_1' },
      { db: db as never, prepareClipAudio: prepare, transcribeAudio: transcribe },
    );
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(transcribe).toHaveBeenCalledTimes(1);
    // provider segment 500–1500ms on a 1x 10s clip → document-timeline 500–1500
    const cueInsert = db.queries.find((q) => q.sql.includes('INSERT INTO creator_transcription_cues'));
    expect(cueInsert).toBeTruthy();
    expect(cueInsert!.params).toContain(500);
    expect(cueInsert!.params).toContain(1500);
    expect(cueInsert!.params).toContain('hello');
    const done = db.queries.find((q) => q.sql.includes("status = 'completed'"));
    expect(done).toBeTruthy();
  });

  it('marks the row failed on provider errors without throwing', async () => {
    const db = handlerDb();
    const transcribe = vi.fn(async () => { throw new CreatorTranscriptionProviderError('provider_http_500', 'boom', 500); });
    await expect(processCreatorTranscriptionJob(
      { transcriptionId: 'ctx_1' },
      { db: db as never, prepareClipAudio: async () => Buffer.from('w'), transcribeAudio: transcribe },
    )).resolves.toBeUndefined();
    const fail = db.queries.find((q) => q.sql.includes("status = 'failed'"));
    expect(fail).toBeTruthy();
    expect(fail!.params[1]).toContain('provider_http_500');
  });

  it('fails honestly when the requester lost access', async () => {
    const db = fakeDb([
      { match: 'SELECT id, document_id, page_id', rows: [transcriptionRow()] },
      { match: 'SELECT creator_id FROM creator_documents', rows: [] }, // doc gone → not_found
    ]);
    const transcribe = vi.fn();
    await processCreatorTranscriptionJob(
      { transcriptionId: 'ctx_1' },
      { db: db as never, prepareClipAudio: async () => Buffer.from('w'), transcribeAudio: transcribe },
    );
    expect(transcribe).not.toHaveBeenCalled();
    const fail = db.queries.find((q) => q.sql.includes("status = 'failed'"));
    expect(fail!.params[1]).toContain('access_revoked');
  });
});
