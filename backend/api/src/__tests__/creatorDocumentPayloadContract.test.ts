/**
 * creatorDocumentPayloadContract — save-route schema parity with the
 * frontend authoring schemas (projectStore/composition/layers.ts).
 *
 * The document is stored as opaque JSONB, so validation must never
 * silently drop editor fields. Two failure modes are covered:
 *
 *  1. A nested strict object stripping a declared field — the text-layer
 *     `background` shape swallowed `style`, degrading authored
 *     'highlight' captions to 'block' on every save while the renderer
 *     still consumes the field (captionHighlightPath).
 *  2. Bounds narrower than the authoring schema rejecting whole saves —
 *     the draw stroke width range (1–50) refused legitimately migrated
 *     strokes (authoring range is 0.05–10000) with an untyped ZodError.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { ZodError } from 'zod';
import { describe, expect, it, vi } from 'vitest';
import { registerCreatorDocumentRoutes } from '../routes/creatorDocuments.js';

const ink = { space: 'srgb', r: 0, g: 0, b: 0, a: 1 };

const baseLayer = (type: string, id: string, payload: Record<string, unknown>) => ({
  id, type, x: 0.5, y: 0.5, width: 0.7, height: 0.2,
  scale: 1, rotation: 0, zIndex: 0, locked: false, hidden: false, opacity: 1,
  payload,
});

const document = (layers: unknown[]) => ({
  id: 'payload_doc', type: 'look', version: 1,
  canvas: { aspectRatio: 1, background: { type: 'color', value: '#ffffff' } },
  pages: [{ id: 'page_1', layers }], metadata: {},
});

function route() {
  type Handler = (request: FastifyRequest, reply: FastifyReply) => Promise<unknown>;
  const handlers = new Map<string, Handler>();
  let persisted = '';
  const query = vi.fn(async (sql: string, params?: unknown[]) => {
    if (sql.includes('INSERT INTO creator_documents')) {
      if (typeof params?.[4] !== 'string') throw new Error('Expected serialized document');
      persisted = params[4];
      return { rowCount: 1, rows: [{ lock_version: 1, head_revision: 0 }] };
    }
    return { rowCount: 0, rows: [] };
  });
  const connect = vi.fn(async () => ({ query, release: vi.fn() }));
  const app = {
    post(path: string, handler: Handler) { handlers.set(path, handler); },
    get() {}, put() {}, delete() {}, log: { error: vi.fn() },
  } as unknown as FastifyInstance;
  registerCreatorDocumentRoutes({ app, db: { connect } as unknown as Pool, resolveAuthenticatedUserId: () => 'creator_1' });
  const save = handlers.get('/creator/documents');
  if (!save) throw new Error('Save route was not registered');
  return { connect, query, persisted: () => persisted,
    save: (body: unknown) => save({ body, headers: {} } as FastifyRequest, { code: vi.fn() } as unknown as FastifyReply),
  };
}

describe('text layer background.style save contract', () => {
  it.each(['block', 'highlight'] as const)(
    "carries background.style '%s' into the canonical document write",
    async (style) => {
      const api = route();
      const layer = baseLayer('text', 'caption_1', {
        text: 'A caption', textStyle: 'clean',
        background: { color: ink, radius: 8, paddingX: 12, paddingY: 6, style },
      });
      expect(await api.save(document([layer]))).toMatchObject({ ok: true });
      expect(JSON.parse(api.persisted())).toMatchObject({
        pages: [{ layers: [{ payload: { background: { style } } }] }],
      });
    },
  );

  it('keeps the other declared typography fields the authoring schema writes', async () => {
    const api = route();
    const layer = baseLayer('text', 'caption_1', {
      text: 'A caption', textStyle: 'clean',
      fontReferenceWidth: 1080, fontSize: 42, bold: true, isCaption: true,
    });
    expect(await api.save(document([layer]))).toMatchObject({ ok: true });
    expect(JSON.parse(api.persisted())).toMatchObject({
      pages: [{ layers: [{ payload: {
        fontReferenceWidth: 1080, fontSize: 42, bold: true, isCaption: true,
      } }] }],
    });
  });

  it('rejects a background.style outside the authoring enum', async () => {
    const api = route();
    const layer = baseLayer('text', 'caption_1', {
      text: 'A caption',
      background: { color: ink, radius: 4, paddingX: 8, paddingY: 4, style: 'neon' },
    });
    await expect(api.save(document([layer]))).rejects.toBeInstanceOf(ZodError);
    expect(api.connect).not.toHaveBeenCalled();
  });
});

describe('draw stroke width save contract', () => {
  const stroke = (width: number) => ({
    points: [{ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 }],
    color: '#ffffff', width, opacity: 1,
  });

  it.each([0.05, 4, 10000])(
    'accepts a stroke width of %s — the full authoring range',
    async (width) => {
      const api = route();
      const layer = baseLayer('draw', 'draw_1', { strokes: [stroke(width)] });
      expect(await api.save(document([layer]))).toMatchObject({ ok: true });
      expect(JSON.parse(api.persisted())).toMatchObject({
        pages: [{ layers: [{ payload: { strokes: [{ width }] } }] }],
      });
    },
  );

  it.each([0.01, -1, 10001])(
    'still rejects a stroke width of %s — outside the authoring range',
    async (width) => {
      const api = route();
      const layer = baseLayer('draw', 'draw_1', { strokes: [stroke(width)] });
      await expect(api.save(document([layer]))).rejects.toBeInstanceOf(ZodError);
      expect(api.connect).not.toHaveBeenCalled();
    },
  );
});
