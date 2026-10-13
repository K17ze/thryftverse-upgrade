import Fastify from 'fastify';
import type { Pool } from 'pg';
import { describe, expect, it, vi } from 'vitest';
vi.mock('../lib/s3.js', () => ({ deleteObject: vi.fn() }));
vi.mock('../lib/moderation/index.js', () => ({ createModerationProvider: vi.fn() }));
vi.mock('../lib/moderation/moderationService.js', () => ({ moderateImageAsset: vi.fn() }));
import { registerMediaAssetRoutes } from './mediaAssets.js';

const asset = () => ({ id: 'asset', upload_finalization_id: 'finalization', owner_id: 'actor',
  file_name: 'test.mp4', intended_purpose: 'creator', media_kind: 'video', declared_content_type: 'video/mp4',
  detected_content_type: 'video/mp4', declared_size_bytes: 100, detected_size_bytes: 100, checksum_sha256: null,
  status: 'publishable', scan_status: 'clean', moderation_status: 'approved', processing_status: 'completed',
  original_object_url: 'https://cdn.example.com/source.mp4', canonical_url: 'https://cdn.example.com/video.m3u8' as string | null,
  metadata: { posterUrl: 'https://cdn.example.com/poster.jpg' }, width: 1080, height: 1920, duration_ms: 1000,
  focal_x: null, focal_y: null });
async function read(row: ReturnType<typeof asset>) {
  const app = Fastify();
  registerMediaAssetRoutes({ app, db: { query: vi.fn(async () => ({ rows: [row], rowCount: 1 })) } as unknown as Pool,
    resolveAuthenticatedUserId: () => 'actor', authorizeInternalServiceRequest: () => false });
  try {
    const response = await app.inject({ method: 'GET', url: '/media/assets/asset' });
    return { status: response.statusCode, body: response.json() };
  } finally { await app.close(); }
}

describe('media URL exposure readiness', () => {
  it.each([
    { status: 'deleted' }, { status: 'quarantined' }, { status: 'revoked' },
    { status: 'processing' }, { scan_status: 'pending' }, { scan_status: 'failed' },
    { moderation_status: 'review' }, { moderation_status: 'pending' }, { processing_status: 'processing' },
  ])('withholds every media URL for an unpublishable row %j', async changes => {
    const result = await read({ ...asset(), ...changes });
    expect(result.status).toBe(200);
    expect(result.body.asset).toMatchObject({ publishable: false, canonicalUrl: null, posterUrl: null, downloadUrl: null });
    expect(result.body.asset.status).toBe(changes.status ?? 'publishable');
  });
  it.each(['publishable', 'published'])('exposes canonical, poster and download URLs for verified %s media', async status => {
    const result = await read({ ...asset(), status });
    expect(result.body.asset).toMatchObject({ publishable: true, canonicalUrl: 'https://cdn.example.com/video.m3u8',
      posterUrl: 'https://cdn.example.com/poster.jpg', downloadUrl: 'https://cdn.example.com/source.mp4' });
  });
  it('denies another owner before serializing media details', async () => {
    const result = await read({ ...asset(), owner_id: 'another-user' });
    expect(result.status).toBe(403); expect(result.body).not.toHaveProperty('asset');
  });
});

async function publish(row: ReturnType<typeof asset>, operation: 'publish' | 'bind' = 'publish') {
  const app = Fastify();
  const query = vi.fn(async (sql: string) => {
    if (sql.includes('SELECT')) return { rows: [row], rowCount: 1 };
    if (sql.includes('UPDATE media_assets')) return { rows: [{ ...row, status: 'published' }], rowCount: 1 };
    if (sql.includes('INSERT INTO media_bindings')) return { rows: [{ id: 'binding', created_at: '2026-10-13' }], rowCount: 1 };
    return { rows: [], rowCount: 0 };
  });
  const release = vi.fn();
  registerMediaAssetRoutes({ app,
    db: { connect: async () => ({ query, release }) } as unknown as Pool,
    resolveAuthenticatedUserId: () => 'actor', authorizeInternalServiceRequest: () => false });
  try {
    const response = await app.inject({ method: 'POST', url: `/media/assets/asset/${operation}`,
      payload: operation === 'publish' ? {} : { targetType: 'profile', targetRefId: 'actor', role: 'avatar' } });
    return { status: response.statusCode, body: response.json(), queries: query.mock.calls.map(([sql]) => sql), release };
  } finally { await app.close(); }
}

describe('media publication readiness', () => {
  it.each([
    { status: 'deleted' }, { scan_status: 'infected' }, { scan_status: 'pending' },
    { moderation_status: 'review' }, { processing_status: 'failed' },
    { status: 'published', moderation_status: 'pending' },
    { status: 'published', scan_status: 'failed' }, { canonical_url: null },
  ])('rejects an unready locked row without publication or a replay %j', async changes => {
    const result = await publish({ ...asset(), ...changes });
    expect(result.status).toBe(409); expect(result.body.ok).toBe(false);
    expect(result.queries).not.toContain('COMMIT');
    expect(result.queries.some(sql => /^\s*UPDATE\b/.test(sql))).toBe(false);
    expect(result.queries).toContain('ROLLBACK'); expect(result.release).toHaveBeenCalledOnce();
  });
  it('publishes verified media and returns canonical readiness', async () => {
    const result = await publish(asset());
    expect(result.status).toBe(200);
    expect(result.body.asset).toMatchObject({ status: 'published', publishable: true, canonicalUrl: asset().canonical_url });
    expect(result.queries.some(sql => sql.includes('UPDATE media_assets'))).toBe(true);
    expect(result.queries).toContain('COMMIT'); expect(result.release).toHaveBeenCalledOnce();
  });
  it('replays only a still-verified publication', async () => {
    const result = await publish({ ...asset(), status: 'published' });
    expect(result.status).toBe(200); expect(result.body.replayed).toBe(true);
    expect(result.body.asset.publishable).toBe(true);
    expect(result.queries.some(sql => /^\s*UPDATE\b/.test(sql))).toBe(false);
  });
  it('denies publication by another owner before mutation', async () => {
    const result = await publish({ ...asset(), owner_id: 'another-user' });
    expect(result.status).toBe(403);
    expect(result.queries.some(sql => /^\s*UPDATE\b/.test(sql))).toBe(false);
  });
  it.each([{ scan_status: 'failed' }, { moderation_status: 'review' }, { processing_status: 'processing' },
    { canonical_url: null }, { status: 'publishable' }])('rejects an unready media binding %j', async changes => {
    const result = await publish({ ...asset(), status: 'published', ...changes }, 'bind');
    expect(result.status).toBe(409);
    expect(result.queries.some(sql => /^\s*(INSERT|UPDATE)\b/.test(sql))).toBe(false);
    expect(result.queries).toContain('ROLLBACK');
  });
  it('binds still-verified published media to an owned target', async () => {
    const result = await publish({ ...asset(), status: 'published' }, 'bind');
    expect(result.status).toBe(201); expect(result.body.binding).toMatchObject({ assetId: 'asset', targetRefId: 'actor' });
    expect(result.queries).toContain('COMMIT');
  });
});
