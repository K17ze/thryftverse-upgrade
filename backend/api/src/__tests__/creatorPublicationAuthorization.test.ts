import crypto from 'node:crypto';
import type { Pool } from 'pg';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const renderer = vi.hoisted(() => ({ render: vi.fn() }));
vi.mock('../lib/media/compositionRenderer.js', () => ({ renderComposition: renderer.render,
  isCompositionNonTrivial: () => true, getVideoRenderPath: () => 'transcode' }));
const storage = vi.hoisted(() => ({ put: vi.fn() }));
vi.mock('../lib/s3.js', () => ({ putBinaryObject: storage.put, getObject: vi.fn() }));
vi.mock('../lib/media/pipeline.js', () => ({ generateRenderedVideoHls: vi.fn() }));
vi.mock('../lib/compositionValidation.js', () => ({ validateCompositionDocument: () => ({ ok: true }) }));

import { publishCreatorDocumentTransaction, publishCommandSchema } from '../services/creatorPublicationService.js';

const url = 'https://cdn.example.com/owned.jpg';
const command = () => publishCommandSchema.parse({ revision: 1, destination: 'look', audience: 'public',
  expectedMedia: [{ layerId: 'photo', finalizationId: 'finalization', assetId: 'asset', mediaType: 'image', role: 'primary', suppliedUrl: url }],
  compositionDocument: { type: 'look', canvas: { aspectRatio: 1, background: { type: 'color', value: '#ffffff' } },
    pages: [{ id: 'page', layers: [{ id: 'photo', type: 'media', payload: { mediaUri: url, mediaType: 'image' } }] }] },
});
const receipt = () => ({ id: 'finalization', owner_id: 'actor', public_url: url, content_type: 'image/jpeg',
  status: 'finalized', scope_ref_id: null, media_asset_id: 'asset', media_asset_status: 'publishable',
  media_asset_processing_status: 'completed', media_asset_moderation_status: 'approved',
  media_asset_scan_status: 'clean', canonical_url: url });
function database({ owner = 'actor', role, upload = receipt(), replay, exists = true }: {
  owner?: string; role?: string; upload?: ReturnType<typeof receipt> | null; exists?: boolean;
  replay?: { id: string; target_id: string; revision_number: number; state: string; payload_hash: string };
} = {}) {
  const timeline: string[] = [];
  const release = vi.fn(() => timeline.push('release'));
  const query = vi.fn(async (sql: string) => {
    timeline.push(sql.includes('upload_finalizations') ? 'receipt' : sql.includes('creator_publications') ? 'replay' : 'access');
    const rows = sql.includes('upload_finalizations') ? upload ? [upload] : []
      : sql.includes('creator_publications') ? replay ? [replay] : []
      : sql.includes('creator_collaborators') ? role ? [{ role }] : []
      : sql.includes('creator_documents') ? exists ? [{ creator_id: owner }] : [] : [];
    return { rows, rowCount: rows.length };
  });
  const connect = vi.fn(async () => ({ query, release }));
  return { db: { connect } as unknown as Pool, query, connect, release, timeline };
}
const publish = (db: Pool, body = command()) => publishCreatorDocumentTransaction({ db, command: body,
  documentId: 'document', actorUserId: 'actor', idempotencyKey: 'attempt' });

describe('publication authorization before rendering I/O', () => {
  beforeEach(() => { vi.clearAllMocks(); renderer.render.mockResolvedValue(null); });
  it('denies unrelated users before decoding, fetching or storing composition media', async () => {
    const db = database({ owner: 'owner' });
    expect(await publish(db.db)).toMatchObject({ ok: false, status: 403 });
    expect(renderer.render).not.toHaveBeenCalled(); expect(storage.put).not.toHaveBeenCalled();
    expect(db.timeline).not.toContain('receipt'); expect(db.release).toHaveBeenCalledOnce();
  });
  it('returns missing documents without any render side effects', async () => {
    const db = database({ exists: false });
    expect(await publish(db.db)).toMatchObject({ ok: false, status: 404 });
    expect(renderer.render).not.toHaveBeenCalled(); expect(db.release).toHaveBeenCalledOnce();
  });
  it.each(['viewer', 'unexpected-role'])('fails closed for collaborator role %s', async role => {
    const db = database({ owner: 'owner', role });
    expect(await publish(db.db)).toMatchObject({ ok: false, status: 403 });
    expect(renderer.render).not.toHaveBeenCalled();
  });
  it.each([
    { owner_id: 'other-user' }, { public_url: 'https://cdn.example.com/other.jpg', canonical_url: null },
    { scope_ref_id: 'other-document' }, { media_asset_moderation_status: 'rejected' },
    { media_asset_processing_status: 'failed' },
    { media_asset_status: 'deleted' }, { media_asset_status: 'revoked' },
    { media_asset_status: 'quarantined' }, { media_asset_moderation_status: 'pending' },
    { media_asset_moderation_status: 'failed' }, { media_asset_scan_status: 'infected' },
    { media_asset_scan_status: 'pending' },
  ])('does not fetch media for an unauthorized/unpublishable receipt %j', changes => {
    const db = database({ upload: { ...receipt(), ...changes } as ReturnType<typeof receipt> });
    return publish(db.db).then(result => {
      expect(result).toMatchObject({ ok: false, status: 422 });
      expect(renderer.render).not.toHaveBeenCalled(); expect(storage.put).not.toHaveBeenCalled();
      expect(db.release).toHaveBeenCalledOnce();
    });
  });
  it('releases the read connection before rendering an authorized editor composition', async () => {
    const db = database({ owner: 'owner', role: 'editor' });
    renderer.render.mockImplementation(async () => { db.timeline.push('render'); return null; });
    expect(await publish(db.db)).toMatchObject({ ok: false, code: 'MEDIA_RENDER_FAILED' });
    expect(db.timeline.indexOf('receipt')).toBeLessThan(db.timeline.indexOf('release'));
    expect(db.timeline.indexOf('release')).toBeLessThan(db.timeline.indexOf('render'));
    expect(db.connect).toHaveBeenCalledOnce();
    expect(db.query.mock.calls.find(([sql]) => sql.includes('upload_finalizations'))?.[0]).not.toContain('FOR UPDATE');
  });
  it('returns a confirmed replay before render or receipt reprocessing', async () => {
    const body = command();
    const db = database({ replay: { id: 'publication', target_id: 'look', revision_number: 2,
      state: 'published', payload_hash: crypto.createHash('sha256').update(JSON.stringify(body)).digest('hex') } });
    expect(await publish(db.db, body)).toMatchObject({ ok: true, targetId: 'look', idempotentReplay: true });
    expect(renderer.render).not.toHaveBeenCalled(); expect(db.timeline).not.toContain('receipt');
  });
  it('refuses key reuse with different content before rendering', async () => {
    const db = database({ replay: { id: 'publication', target_id: 'look', revision_number: 2,
      state: 'published', payload_hash: 'another-command' } });
    expect(await publish(db.db)).toMatchObject({ ok: false, code: 'IDEMPOTENCY_CONFLICT' });
    expect(renderer.render).not.toHaveBeenCalled();
  });
});
