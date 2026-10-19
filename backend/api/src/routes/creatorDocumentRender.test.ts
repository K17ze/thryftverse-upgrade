import Fastify from 'fastify';
import type { Pool } from 'pg';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// ---------------------------------------------------------------------------
// What this file covers
//
// POST /creator/documents/:documentId/renders is a new public capability: one
// flattened frame of a draft a person is still editing. The renderer's own
// behaviour is covered in __tests__/compositionRenderer.test.ts; here the
// subject is the route — which requests it refuses and with which code, which
// URLs the renderer is allowed to fetch, and what it hands back. The draft
// access helper is stubbed so the access decision is stated rather than
// reached through the collaborator tables.
// ---------------------------------------------------------------------------

const renderMock = vi.hoisted(() => vi.fn());
const accessMock = vi.hoisted(() => vi.fn());

vi.mock('../lib/media/compositionRenderer.js', () => ({ renderComposition: renderMock }));
vi.mock('../lib/creatorDocumentAccess.js', () => ({
  requireDraftRole: accessMock,
  insertOwnerCollaboratorRow: vi.fn(),
}));

import { registerCreatorDocumentRoutes } from './creatorDocuments.js';

const MEDIA_URL = 'https://cdn.example.com/photo.jpg';
const SECOND_URL = 'https://cdn.example.com/mask.png';

const readyAsset = {
  id: 'asset-1', status: 'published', scan_status: 'clean', moderation_status: 'approved',
  processing_status: 'completed', failure_code: null, failure_reason: null,
  quarantine_reason: null, revocation_reason: null,
};

const mediaLayer = (over: {
  id?: string;
  maskRef?: string;
  hidden?: boolean;
  payload?: Record<string, unknown>;
} = {}) => ({
  id: over.id ?? 'media-1',
  type: 'media',
  zIndex: 0,
  ...(over.maskRef ? { maskRef: over.maskRef } : {}),
  ...(over.hidden !== undefined ? { hidden: over.hidden } : {}),
  payload: { mediaUri: MEDIA_URL, mediaType: 'image', mediaAssetId: 'asset-1', ...(over.payload ?? {}) },
});

const documentJson = (pages: unknown[]) => ({
  id: 'doc-1', type: 'poster', version: 1,
  canvas: { aspectRatio: 1, background: { type: 'color', value: '#101010' } },
  pages,
  metadata: { title: '' },
});

const framePage = (id: string, layers: unknown[]) => ({ id, layers });

async function call(options: {
  document?: unknown;
  body?: unknown;
  assets?: unknown[];
  ifNoneMatch?: string;
  access?: { status: 'ok' | 'denied'; role?: string };
  method?: 'GET' | 'POST';
  query?: Record<string, string | number>;
}) {
  accessMock.mockResolvedValue(options.access ?? { status: 'ok', role: 'owner' });
  const assets = options.assets ?? [readyAsset];
  const db = {
    query: vi.fn(async (sql: string) => {
      if (sql.includes('FROM creator_documents')) {
        const row = options.document ? [{ document_json: JSON.stringify(options.document) }] : [];
        return { rows: row, rowCount: row.length };
      }
      if (sql.includes('FROM media_assets')) return { rows: assets, rowCount: assets.length };
      return { rows: [], rowCount: 0 };
    }),
  };
  const app = Fastify();
  registerCreatorDocumentRoutes({
    app,
    db: db as unknown as Pool,
    resolveAuthenticatedUserId: () => 'actor',
  });
  try {
    const method = options.method ?? 'POST';
    const query = options.query
      ? `?${new URLSearchParams(Object.entries(options.query).map(([k, v]) => [k, String(v)]))}`
      : '';
    const response = await app.inject({
      method,
      url: `/creator/documents/doc-1/renders${query}`,
      headers: options.ifNoneMatch ? { 'if-none-match': options.ifNoneMatch } : undefined,
      ...(method === 'POST' ? { payload: (options.body ?? {}) as Record<string, unknown> } : {}),
    });
    const text = response.rawPayload.toString('utf8');
    let parsed: unknown = null;
    try {
      parsed = text.length > 0 ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }
    return {
      status: response.statusCode,
      headers: response.headers as Record<string, string>,
      bytes: response.rawPayload,
      text,
      body: parsed as Record<string, unknown> | null,
      queries: db.query.mock.calls.map(([sql]) => String(sql)),
    };
  } finally {
    await app.close();
  }
}

beforeEach(() => {
  renderMock.mockReset();
  accessMock.mockReset();
  renderMock.mockResolvedValue({
    buffer: Buffer.from('frame-bytes'), contentType: 'image/jpeg', width: 1080, height: 1080,
  });
});

describe('POST /creator/documents/:documentId/renders', () => {
  const twoPages = documentJson([
    framePage('p0', [mediaLayer()]),
    framePage('p1', [mediaLayer({ id: 'media-2', maskRef: 'mask-ref' })]),
  ]);

  it('renders the requested page of a draft and returns its bytes', async () => {
    const result = await call({ document: twoPages, body: { pageIndex: 1 } });

    expect(result.status).toBe(200);
    expect(result.bytes.toString()).toBe('frame-bytes');
    expect(result.headers['content-type']).toContain('image/jpeg');
    expect(result.headers['x-render-page']).toBe('1');
    expect(result.headers['cache-control']).toBe('no-cache');

    expect(renderMock).toHaveBeenCalledTimes(1);
    const [doc, source, options] = renderMock.mock.calls[0]!;
    expect(source).toBe(MEDIA_URL);
    expect(options.pageIndex).toBe(1);
    // The document itself decides what the renderer may fetch: the media URI it
    // carries, and nothing a caller could have named.
    expect(options.allowedSourceUrls).toBeInstanceOf(Set);
    expect([...options.allowedSourceUrls]).toContain(MEDIA_URL);
    expect(doc.pages).toHaveLength(2);
  });

  it('refuses a page the draft does not have before rendering anything', async () => {
    const result = await call({ document: twoPages, body: { pageIndex: 2 } });

    expect(result.status).toBe(404);
    expect(result.body, `body text: ${JSON.stringify(result.text)}`).toMatchObject({ ok: false, code: 'CREATOR_RENDER_NO_PAGE' });
    expect(renderMock).not.toHaveBeenCalled();
  });

  it('refuses a frame whose own media has not passed the readiness gate', async () => {
    const result = await call({
      document: twoPages,
      body: { pageIndex: 0 },
      assets: [{ ...readyAsset, processing_status: 'processing' }],
    });

    expect(result.status).toBe(422);
    expect(result.body).toMatchObject({ ok: false, code: 'MEDIA_NOT_READY' });
    const readiness = result.body?.['mediaReadiness'] as Array<Record<string, unknown>> | undefined;
    expect(readiness?.[0]).toMatchObject({ assetId: 'asset-1', layerId: 'media-1' });
    expect(renderMock).not.toHaveBeenCalled();
  });

  it('does not withhold a page for an asset on another page', async () => {
    // The gate is scoped to the page being asked for: page 0 names no asset, so
    // a quarantined asset belonging to page 1 cannot make page 0 unrenderable.
    const document = documentJson([
      framePage('p0', [
        { id: 'cap-1', type: 'text', zIndex: 1, payload: { text: 'Frame', fontSize: 40 } },
        mediaLayer({ payload: { mediaAssetId: undefined } }),
      ]),
      framePage('p1', [mediaLayer()]),
    ]);
    const result = await call({ document, body: { pageIndex: 0 }, assets: [{ ...readyAsset, status: 'quarantined' }] });

    expect(result.queries.some((sql) => sql.includes('FROM media_assets'))).toBe(false);
    expect(result.status).toBe(200);
    expect(renderMock).toHaveBeenCalledTimes(1);
  });

  it('refuses a video page instead of returning a frame that is not one', async () => {
    const document = documentJson([framePage('p0', [mediaLayer({ payload: { mediaUri: MEDIA_URL, mediaType: 'video' } })])]);
    const result = await call({ document, body: { pageIndex: 0 } });

    expect(result.status).toBe(415);
    expect(result.body).toMatchObject({ ok: false, code: 'CREATOR_RENDER_VIDEO_PAGE', pageIndex: 0 });
    expect(renderMock).not.toHaveBeenCalled();
  });

  it('refuses a frame with no media layer rather than rendering an empty canvas', async () => {
    const document = documentJson([framePage('p0', [{ id: 'cap-1', type: 'text', zIndex: 1, payload: { text: 'Just words', fontSize: 40 } }])]);
    const result = await call({ document, body: { pageIndex: 0 } });

    expect(result.status).toBe(409);
    expect(result.body).toMatchObject({ ok: false, code: 'CREATOR_RENDER_MEDIA_UNBOUND' });
    expect(renderMock).not.toHaveBeenCalled();
  });

  it('answers a matching validator with no body and no second render', async () => {
    const first = await call({ document: twoPages, body: { pageIndex: 0 } });
    expect(first.status).toBe(200);
    const etag = first.headers['etag'];
    expect(etag).toMatch(/^"[0-9a-f]{64}-p0"$/);

    renderMock.mockClear();
    const again = await call({ document: twoPages, body: { pageIndex: 0 }, ifNoneMatch: etag });

    expect(again.status).toBe(304);
    expect(again.bytes.length).toBe(0);
    expect(renderMock).not.toHaveBeenCalled();

    // An edited draft fails the validator it is holding, which is the point of it.
    const editedDocument = documentJson([
      framePage('p0', [mediaLayer(), { id: 'cap-2', type: 'text', zIndex: 1, payload: { text: 'Added after the first frame', fontSize: 40 } }]),
    ]);
    const edited = await call({ document: editedDocument, body: { pageIndex: 0 }, ifNoneMatch: etag });
    expect(edited.status).toBe(200);
    expect(edited.headers['etag']).not.toBe(etag);
  });

  it('denies a reader without draft access before touching media tables', async () => {
    const result = await call({
      document: twoPages, body: { pageIndex: 0 }, access: { status: 'denied' },
    });

    expect(result.status).toBe(403);
    expect(result.body).toMatchObject({ ok: false, error: 'Access denied' });
    expect(result.queries.some((sql) => sql.includes('FROM media_assets'))).toBe(false);
    expect(renderMock).not.toHaveBeenCalled();
  });

  it('reports a failed render as a typed 502, never as an empty success', async () => {
    renderMock.mockResolvedValue(null);
    const result = await call({ document: twoPages, body: { pageIndex: 0 } });

    expect(result.status).toBe(502);
    expect(result.body).toMatchObject({ ok: false, code: 'CREATOR_RENDER_FAILED', pageIndex: 0 });
  });

  it('names a document it cannot read as a document', async () => {
    const result = await call({ document: { id: 'doc-1', type: 'poster' } });

    expect(result.status).toBe(422);
    expect(result.body).toMatchObject({ ok: false, code: 'CREATOR_DOCUMENT_INVALID' });
    expect(Array.isArray(result.body?.['issues'])).toBe(true);
  });

  it('answers a GET with the same frame, so the device can download it', async () => {
    // `FileSystem.downloadAsync` on the device carries headers but not a body:
    // the read half of this route is what makes the server-rendered frame
    // reachable from the app with the download tooling it already has.
    const result = await call({ document: twoPages, method: 'GET', query: { pageIndex: 1 } });

    expect(result.status).toBe(200);
    expect(result.bytes.toString()).toBe('frame-bytes');
    expect(renderMock).toHaveBeenCalledTimes(1);
    expect(renderMock.mock.calls[0]![2].pageIndex).toBe(1);

    const missing = await call({ document: twoPages, method: 'GET', query: { pageIndex: 9 } });
    expect(missing.status).toBe(404);
    expect(missing.body).toMatchObject({ code: 'CREATOR_RENDER_NO_PAGE' });
  });

  it('returns 404 for a draft that does not exist', async () => {
    const result = await call({ body: { pageIndex: 0 } });
    expect(result.status).toBe(404);
    expect(renderMock).not.toHaveBeenCalled();
  });
});
