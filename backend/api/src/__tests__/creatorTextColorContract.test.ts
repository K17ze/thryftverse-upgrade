import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { ZodError } from 'zod';
import { describe, expect, it, vi } from 'vitest';
import { registerCreatorDocumentRoutes } from '../routes/creatorDocuments.js';

const red = { space: 'srgb', r: 1, g: 0, b: 0, a: 0.38 };
const selected = [{ start: 2, end: 6, fill: red }];
const document = (colorRanges: unknown) => ({
  id: 'caption_doc', type: 'look', version: 1,
  canvas: { aspectRatio: 1, background: { type: 'color', value: '#ffffff' } },
  pages: [{ id: 'page_1', layers: [{
    id: 'caption_1', type: 'text', x: 0.5, y: 0.5, width: 0.7, height: 0.2,
    scale: 1, rotation: 0, zIndex: 0, locked: false, hidden: false, opacity: 1,
    payload: { text: 'A caption', textStyle: 'clean', colorRanges },
  }] }], metadata: {},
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

describe('creator text color save contract', () => {
  it('carries selected RGBA ranges into the canonical document write', async () => {
    const api = route();
    expect(await api.save(document(selected))).toMatchObject({ ok: true, documentId: 'caption_doc', serverVersion: 1 });
    expect(JSON.parse(api.persisted())).toMatchObject({ pages: [{ layers: [{ payload: { colorRanges: selected } }] }] });
    expect(api.query).toHaveBeenCalledWith('COMMIT');
  });

  it('rejects malformed offsets and colors before opening a database transaction', async () => {
    for (const ranges of [
      [{ start: 0.5, end: 3, fill: red }],
      [{ start: 4, end: 1, fill: red }],
      [{ start: 1, end: 3, fill: { ...red, a: 2 } }],
      [{ start: 1, end: 3, fill: { ...red, space: 'display-p3' } }],
    ]) {
      const api = route();
      await expect(api.save(document(ranges))).rejects.toBeInstanceOf(ZodError);
      expect(api.connect).not.toHaveBeenCalled();
    }
  });
});
