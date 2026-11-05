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

  it('round-trips a multi-frame native video document without dropping timeline fields', async () => {
    const api = route();
    const body = {
      id: 'payload_doc', type: 'poster', version: 4,
      canvas: { aspectRatio: 9 / 16, background: { type: 'color', value: '#111111' }, fps: 30 },
      pages: [
        { id: 'page_a', durationMs: 4200, layers: [baseLayer('media', 'clip_a', {
          mediaUri: 'https://cdn.example.test/a.mp4', mediaType: 'video', trimStartMs: 120,
          speedCurve: { points: [{ id: 'p1', position: 0, speed: 1 }, { id: 'p2', position: 1, speed: 1.5 }], easing: 'smooth' },
          reversed: false, effects: [{ type: 'adjust', saturation: 0.8 }],
        })] },
        { id: 'page_b', durationMs: 6400, layers: [baseLayer('text', 'caption_b', { text: 'second frame', textStyle: 'editorial' })] },
      ],
      metadata: { title: 'Story', caption: 'Two frames', visibility: 'public' },
      renderVersion: 8,
      audioMix: { masterVolume: 0.75, keyframes: [{ atMs: 900, volume: 0.3 }] },
    };
    expect(await api.save(body)).toMatchObject({ ok: true });
    const saved = JSON.parse(api.persisted());
    expect(saved.pages).toHaveLength(2);
    expect(saved.pages[0].durationMs).toBe(4200);
    expect(saved.pages[0].layers[0].payload.speedCurve.easing).toBe('smooth');
    expect(saved.audioMix.keyframes[0].volume).toBe(0.3);
    expect(saved.renderVersion).toBe(8);
  });

  it('preserves an unrecognized native layer while allowing browser edits to other fields', async () => {
    const api = route();
    const opaqueNativeLayer = {
      id: 'native_shader_1', type: 'shader', x: 0.4, y: 0.6, width: 0.9, height: 0.8,
      scale: 1, rotation: 0, zIndex: 4, opacity: 0.8,
      payload: { shaderId: 'native:glass-v3', uniforms: { refraction: 0.72 }, extension: { revision: 3 } },
      nativeExtension: { compositing: 'screen' },
    };
    expect(await api.save(document([
      baseLayer('text', 'caption_1', { text: 'Edited in browser', textStyle: 'clean' }),
      opaqueNativeLayer,
    ]))).toMatchObject({ ok: true });
    const saved = JSON.parse(api.persisted());
    expect(saved.pages[0].layers[1]).toEqual(opaqueNativeLayer);
    expect(saved.pages[0].layers[0].payload.text).toBe('Edited in browser');
  });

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

describe('canonical native document discovery contract', () => {
  it('lists native drafts and pending invitations by authenticated collaborator', async () => {
    const handlers = new Map<string, (request: FastifyRequest) => Promise<unknown>>();
    const stored = JSON.stringify({ ...document([{ ...baseLayer('text', 'caption_1', { text: 'Native authored', textStyle: 'clean' }), nativeNote: { revision: 3 } }]), type: 'poster', metadata: { title: 'Native story' } });
    const dbQuery = vi.fn(async (sql: string) => sql.includes("cc.state = 'invited'")
      ? { rowCount: 1, rows: [{ document_json: stored, role: 'editor', updated_at: '2026-10-30T00:00:00.000Z' }] }
      : { rowCount: 1, rows: [{ id: 'payload_doc', type: 'poster', document_json: stored, status: 'draft', lock_version: 7, updated_at: '2026-10-30T00:00:00.000Z', collaborator_role: 'owner' }] });
    const app = { get(path: string, handler: (request: FastifyRequest) => Promise<unknown>) { handlers.set(path, handler); }, post() {}, put() {}, delete() {}, log: { error: vi.fn() } } as unknown as FastifyInstance;
    registerCreatorDocumentRoutes({ app, db: { query: dbQuery } as unknown as Pool, resolveAuthenticatedUserId: () => 'native_creator' });
    const list = handlers.get('/creator/documents'); const invites = handlers.get('/creator/document-invitations');
    if (!list || !invites) throw new Error('Canonical discovery routes were not registered');
    const documents = await list({ headers: {} } as FastifyRequest) as { documents: Array<Record<string, unknown>> };
    const pending = await invites({ headers: {} } as FastifyRequest) as { invitations: Array<Record<string, unknown>> };
    expect(documents.documents[0]).toMatchObject({ id: 'payload_doc', status: 'draft', serverVersion: 7, collaboratorRole: 'owner', metadata: { title: 'Native story' } });
    expect(pending.invitations[0]).toMatchObject({ id: 'payload_doc', status: 'draft', collaboratorRole: 'editor', collaboratorState: 'invited', serverVersion: 0 });
    expect(JSON.parse(stored).pages[0].layers[0].nativeNote).toEqual({ revision: 3 });
    expect(dbQuery).toHaveBeenCalledTimes(2);
  });
});

describe('textTreatment / textAnimation save contract', () => {
  const TREATMENTS = ['extrude', 'block', 'chromatic', 'offset', 'lift', 'matcha'] as const;
  const ANIMATIONS = [
    'none', 'typewriter', 'bounce', 'fade', 'slide',
    'glitchIn', 'glitchOut', 'wave', 'karaoke',
    'blurIn', 'blurOut', 'displaceIn', 'displaceOut',
    'stretch', 'bulge', 'softMaskIn', 'softMaskOut',
    'path', 'crafty', 'spooky',
  ] as const;

  it.each(TREATMENTS)(
    'carries textTreatment %s into the canonical document write',
    async (textTreatment) => {
      const api = route();
      const layer = baseLayer('text', 'fx_1', { text: 'Treated', textStyle: 'clean', textTreatment });
      expect(await api.save(document([layer]))).toMatchObject({ ok: true });
      expect(JSON.parse(api.persisted())).toMatchObject({
        pages: [{ layers: [{ payload: { textTreatment } }] }],
      });
    },
  );

  it.each(ANIMATIONS)(
    'carries textAnimation %s into the canonical document write',
    async (textAnimation) => {
      const api = route();
      const layer = baseLayer('text', 'anim_1', { text: 'Moving', textStyle: 'clean', textAnimation });
      expect(await api.save(document([layer]))).toMatchObject({ ok: true });
      expect(JSON.parse(api.persisted())).toMatchObject({
        pages: [{ layers: [{ payload: { textAnimation } }] }],
      });
    },
  );

  it('treatment and the legacy textEffect mirror coexist on one payload', async () => {
    const api = route();
    const layer = baseLayer('text', 'fx_2', {
      text: 'Both', textStyle: 'clean', textEffect: 'neon', textTreatment: 'chromatic',
    });
    expect(await api.save(document([layer]))).toMatchObject({ ok: true });
    expect(JSON.parse(api.persisted())).toMatchObject({
      pages: [{ layers: [{ payload: { textEffect: 'neon', textTreatment: 'chromatic' } }] }],
    });
  });

  it('rejects a treatment id outside the published catalog', async () => {
    const api = route();
    const layer = baseLayer('text', 'fx_3', {
      text: 'Nope', textStyle: 'clean', textTreatment: 'iridescent-shimmer',
    });
    await expect(api.save(document([layer]))).rejects.toBeInstanceOf(ZodError);
    expect(api.connect).not.toHaveBeenCalled();
  });

  it('rejects an animation id outside the published vocabulary', async () => {
    const api = route();
    const layer = baseLayer('text', 'anim_2', {
      text: 'Nope', textStyle: 'clean', textAnimation: 'explode',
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

describe('media layer filter recipe save contract', () => {
  // Registry (ai:) effects persist their baked render recipe on the filter
  // node — including inline 3-D LUT nodes authored by the binary-derived
  // IG recipes. The route schema must carry every recipe node verbatim:
  // the renderer (compileEffectStack) resolves them at publish time.
  it('carries an inline lut recipe node into the canonical document write', async () => {
    const api = route();
    const layer = baseLayer('media', 'media_1', {
      mediaUri: 'https://cdn.example.com/img.jpg',
      mediaType: 'image',
      effects: [{
        type: 'filter',
        id: 'ai:ludwig',
        amount: 1,
        recipe: [
          { type: 'lut', size: 33, data: 'QUJD' },
          { type: 'adjust', saturation: 0.12 },
        ],
      }],
    });
    expect(await api.save(document([layer]))).toMatchObject({ ok: true });
    expect(JSON.parse(api.persisted())).toMatchObject({
      pages: [{
        layers: [{
          payload: {
            effects: [{
              type: 'filter',
              id: 'ai:ludwig',
              recipe: [
                { type: 'lut', size: 33, data: 'QUJD' },
                { type: 'adjust', saturation: 0.12 },
              ],
            }],
          },
        }],
      }],
    });
  });

  it('carries reversed and gridLayout capture metadata into the document write', async () => {
    const api = route();
    const layer = baseLayer('media', 'media_2', {
      mediaUri: 'https://cdn.example.com/clip.mp4',
      mediaType: 'video',
      videoDurationMs: 1600,
      reversed: true,
      gridLayout: { size: 3, introMs: 0 },
    });
    expect(await api.save(document([layer]))).toMatchObject({ ok: true });
    expect(JSON.parse(api.persisted())).toMatchObject({
      pages: [{
        layers: [{
          payload: { reversed: true, gridLayout: { size: 3, introMs: 0 } },
        }],
      }],
    });
  });
});
