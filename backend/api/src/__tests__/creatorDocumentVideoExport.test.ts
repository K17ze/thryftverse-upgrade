import { describe, expect, it, vi, beforeEach } from 'vitest';

const renderer = vi.hoisted(() => ({ render: vi.fn() }));
vi.mock('../lib/media/compositionVideoSequence.js', () => ({ renderCompositionVideoSequence: renderer.render }));

import { renderCreatorDocumentVideoExport } from '../services/creatorDocumentVideoExport.js';

const videoUrl = 'https://cdn.example/owner-video.mp4';
const audioUrl = 'https://cdn.example/owner-music.wav';
const document = {
  type: 'poster',
  canvas: { aspectRatio: 1, background: { type: 'color', value: '#000000' } },
  pages: [{ id: 'page-a', durationMs: 1500, layers: [
    { id: 'video-a', type: 'media', payload: { mediaUri: videoUrl, mediaType: 'video', mediaFinalizationId: 'final-video', mediaAssetId: 'asset-video' } },
    { id: 'music-a', type: 'music', payload: { previewUrl: audioUrl, previewFinalizationId: 'final-audio', previewMediaAssetId: 'asset-audio' } },
  ] }],
};

function row(id: string, owner = 'owner-a', url = id === 'final-video' ? videoUrl : audioUrl, mediaAssetId = id === 'final-video' ? 'asset-video' : 'asset-audio') {
  return {
    id, owner_id: owner, public_url: url, canonical_url: url, content_type: id === 'final-video' ? 'video/mp4' : 'audio/wav',
    status: 'finalized', scope_ref_id: 'document-a', media_asset_id: mediaAssetId,
    media_asset_status: 'publishable', media_asset_processing_status: 'completed',
    media_asset_scan_status: 'clean', media_asset_moderation_status: 'approved',
  };
}

function database(options: { owner?: string; rows?: ReturnType<typeof row>[] } = {}) {
  const creator = options.owner ?? 'owner-a';
  return {
    async query(sql: string, params: unknown[] = []) {
      if (sql.includes('SELECT creator_id FROM creator_documents')) return { rows: [{ creator_id: creator }], rowCount: 1 };
      if (sql.includes('SELECT document_json::text')) return { rows: [{ document_json: JSON.stringify(document) }], rowCount: 1 };
      if (sql.includes('FROM upload_finalizations')) return { rows: options.rows ?? [row('final-video'), row('final-audio')], rowCount: 2 };
      if (sql.includes('SELECT user_id FROM creator_collaborators')) return { rows: [{ user_id: 'owner-a' }], rowCount: 1 };
      if (sql.includes('FROM creator_collaborators')) return { rows: [], rowCount: 0 };
      throw new Error(`Unexpected export authorization query: ${sql} ${JSON.stringify(params)}`);
    },
  } as never;
}

describe('owner-authorized creator video export service', () => {
  beforeEach(() => {
    renderer.render.mockReset();
    renderer.render.mockResolvedValue({ buffer: Buffer.from('mp4'), contentType: 'video/mp4', width: 1080, height: 1080, durationMs: 1500 });
  });

  it('uses only stored, exact receipt-bound sources and returns the rendered video', async () => {
    const result = await renderCreatorDocumentVideoExport({ db: database(), documentId: 'document-a', actorUserId: 'owner-a' });
    expect(result).toMatchObject({ ok: true, contentType: 'video/mp4', durationMs: 1500 });
    expect(renderer.render).toHaveBeenCalledWith(document, expect.objectContaining({
      mediaUrlsByLayerId: new Map([['video-a', videoUrl], ['music-a', audioUrl]]),
      allowedSourceUrls: new Set([videoUrl, audioUrl]),
    }));
  });

  it('rejects an edited source URL before calling the renderer', async () => {
    const result = await renderCreatorDocumentVideoExport({
      db: database({ rows: [row('final-video', 'owner-a', 'https://cdn.example/wrong.mp4'), row('final-audio')] }),
      documentId: 'document-a', actorUserId: 'owner-a',
    });
    expect(result).toMatchObject({ ok: false, status: 422, code: 'MEDIA_RECEIPT_MISMATCH' });
    expect(renderer.render).not.toHaveBeenCalled();
  });

  it('rejects expired finalizations and foreign-owned receipts before rendering', async () => {
    const expired = { ...row('final-video'), status: 'expired' };
    const expiredResult = await renderCreatorDocumentVideoExport({
      db: database({ rows: [expired, row('final-audio')] }),
      documentId: 'document-a', actorUserId: 'owner-a',
    });
    expect(expiredResult).toMatchObject({ ok: false, status: 422, code: 'MEDIA_RECEIPT_MISMATCH' });
    const foreignResult = await renderCreatorDocumentVideoExport({
      db: database({ rows: [row('final-video', 'another-user'), row('final-audio')] }),
      documentId: 'document-a', actorUserId: 'owner-a',
    });
    expect(foreignResult).toMatchObject({ ok: false, status: 422, code: 'MEDIA_RECEIPT_MISMATCH' });
    expect(renderer.render).not.toHaveBeenCalled();
  });

  it('rejects a user with no active document capability before media lookup', async () => {
    const result = await renderCreatorDocumentVideoExport({ db: database(), documentId: 'document-a', actorUserId: 'other-user' });
    expect(result).toMatchObject({ ok: false, status: 403, code: 'CREATOR_DOCUMENT_FORBIDDEN' });
    expect(renderer.render).not.toHaveBeenCalled();
  });

  it('distinguishes owned processing media from an invalid receipt and a rejected source', async () => {
    const pending = { ...row('final-audio'), media_asset_status: 'processing', media_asset_processing_status: 'processing', media_asset_scan_status: 'pending', media_asset_moderation_status: 'pending' };
    expect(await renderCreatorDocumentVideoExport({ db: database({ rows: [row('final-video'), pending] }), documentId: 'document-a', actorUserId: 'owner-a' })).toMatchObject({ ok: false, status: 425, code: 'MEDIA_NOT_READY' });
    expect(await renderCreatorDocumentVideoExport({ db: database({ rows: [row('final-video'), { ...pending, media_asset_status: 'rejected' }] }), documentId: 'document-a', actorUserId: 'owner-a' })).toMatchObject({ ok: false, status: 422, code: 'MEDIA_UNAVAILABLE' });
    expect(renderer.render).not.toHaveBeenCalled();
  });
});
