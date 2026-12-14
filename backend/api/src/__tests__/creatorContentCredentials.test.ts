import { describe, expect, it } from 'vitest';
import Fastify from 'fastify';

// ── C2PA content-credential honesty contracts ─────────────────────────
// The credential endpoint records client-built manifests. What it must
// NOT do is accept arbitrary JSON as a credential (the pre-2026-12-14
// `z.record(z.unknown())`), imply verification nobody performs, or let a
// replaced manifest inherit verification state. REA grounding: Instagram's
// C2PA path is a native signed write with an explicit failure taxonomy
// (com.meta.genai.c2pa.ProvenanceWriteStatus: NO_SIGNER, SIGNING_ERROR,
// SOURCE_MANIFEST_INVALID, …) — never a client-posted blob. ThryftVerse
// has no signer, so the honest contract enforced here is structure
// validation with specific 400 reasons and recorded-unverified semantics.

process.env.DATABASE_URL ??= 'postgres://test:test@127.0.0.1:5432/test';
const { registerCreatorPublicationRoutes } = await import('../routes/creatorPublications.js');

type QueryResult = { rows: Array<Record<string, unknown>>; rowCount: number };

function setup(options: { ownerId?: string; actorUserId?: string } = {}) {
  const insertStatements: string[] = [];
  const insertValues: unknown[][] = [];
  const db = {
    async query(sql: string, values: unknown[] = []): Promise<QueryResult> {
      if (sql.includes('FROM media_assets')) {
        return {
          rows: [{ owner_id: options.ownerId ?? 'creator-1' }],
          rowCount: 1,
        };
      }
      if (sql.includes('INSERT INTO media_content_credentials')) {
        insertStatements.push(sql.replace(/\s+/g, ' ').trim());
        insertValues.push(values);
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
  };
  const app = Fastify();
  registerCreatorPublicationRoutes({
    app,
    db: db as never,
    resolveAuthenticatedUserId: () => options.actorUserId ?? 'creator-1',
  });
  return { app, insertStatements, insertValues };
}

const validManifest = {
  title: 'Creator media provenance',
  actions: [{ action: 'c2pa.created', softwareAgent: 'Thryftverse Creator Studio' }],
};

const validBody = {
  manifest: validManifest,
  assertionTypes: ['c2pa.actions'],
};

describe('POST /media/:assetId/content-credentials — honest structure validation', () => {
  it('records a well-formed manifest and the receipt says unverified', async () => {
    const { app, insertValues } = setup();
    const response = await app.inject({
      method: 'POST',
      url: '/media/asset-1/content-credentials',
      payload: validBody,
    });
    expect(response.statusCode).toBe(200);
    const json = response.json();
    expect(json.ok).toBe(true);
    expect(json.credentialId).toMatch(/^c2pa_/);
    // Fail-closed: the receipt states the verification state explicitly
    // instead of leaving `verified` implicit.
    expect(json.verified).toBe(false);
    // The manifest is stored as sent.
    expect(JSON.parse(String(insertValues[0]?.[2]))).toEqual(validManifest);
    await app.close();
  });

  it.each(['not-an-object', 42, null, ['array']])(
    'rejects a non-object manifest (%j) with a specific reason',
    async (manifest) => {
      const { app } = setup();
      const response = await app.inject({
        method: 'POST',
        url: '/media/asset-1/content-credentials',
        payload: { ...validBody, manifest },
      });
      expect(response.statusCode).toBe(400);
      const json = response.json();
      expect(json.ok).toBe(false);
      expect(json.error).toMatch(/manifest must be a JSON object/);
      await app.close();
    },
  );

  it('rejects an action entry without a non-empty action', async () => {
    const { app } = setup();
    const response = await app.inject({
      method: 'POST',
      url: '/media/asset-1/content-credentials',
      payload: { ...validBody, manifest: { actions: [{ softwareAgent: 'x' }] } },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error).toMatch(/non-empty action/);
    await app.close();
  });

  it('rejects a non-array actions field', async () => {
    const { app } = setup();
    const response = await app.inject({
      method: 'POST',
      url: '/media/asset-1/content-credentials',
      payload: { ...validBody, manifest: { actions: 'c2pa.created' } },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error).toMatch(/manifest\.actions must be an array/);
    await app.close();
  });

  it('rejects an oversized manifest', async () => {
    const { app } = setup();
    const response = await app.inject({
      method: 'POST',
      url: '/media/asset-1/content-credentials',
      payload: { ...validBody, manifest: { blob: 'x'.repeat(64 * 1024 + 1) } },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error).toMatch(/exceeds the 65536-byte limit/);
    await app.close();
  });

  it.each(['latest', '2', '2.4.1', '', 'v2'])(
    'rejects a malformed specVersion (%j)',
    async (specVersion) => {
      const { app } = setup();
      const response = await app.inject({
        method: 'POST',
        url: '/media/asset-1/content-credentials',
        payload: { ...validBody, specVersion },
      });
      expect(response.statusCode).toBe(400);
      expect(response.json().error).toMatch(/specVersion must look like/);
      await app.close();
    },
  );

  it('rejects an empty claimGenerator', async () => {
    const { app } = setup();
    const response = await app.inject({
      method: 'POST',
      url: '/media/asset-1/content-credentials',
      payload: { ...validBody, claimGenerator: '   ' },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error).toMatch(/claimGenerator/);
    await app.close();
  });

  it('rejects a malformed signatureFingerprint', async () => {
    const { app } = setup();
    const response = await app.inject({
      method: 'POST',
      url: '/media/asset-1/content-credentials',
      payload: { ...validBody, signatureFingerprint: 'not a fingerprint!' },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error).toMatch(/signatureFingerprint/);
    await app.close();
  });

  it('stores a valid hex signatureFingerprint as client-asserted data', async () => {
    const { app, insertValues } = setup();
    const response = await app.inject({
      method: 'POST',
      url: '/media/asset-1/content-credentials',
      payload: { ...validBody, signatureFingerprint: '3a7f'.padEnd(64, '0') },
    });
    expect(response.statusCode).toBe(200);
    expect(insertValues[0]?.[8]).toBe('3a7f'.padEnd(64, '0'));
    await app.close();
  });

  it("denies another user's asset", async () => {
    const { app } = setup({ ownerId: 'someone-else' });
    const response = await app.inject({
      method: 'POST',
      url: '/media/asset-1/content-credentials',
      payload: validBody,
    });
    expect(response.statusCode).toBe(403);
    await app.close();
  });

  it('resets verification state when a manifest is replaced', async () => {
    const { app, insertStatements } = setup();
    await app.inject({
      method: 'POST',
      url: '/media/asset-1/content-credentials',
      payload: validBody,
    });
    const upsert = insertStatements[0] ?? '';
    // A replaced manifest is a new client-asserted record: the upsert must
    // not preserve verified/verified_at from the manifest it replaces.
    expect(upsert).toMatch(/verified = FALSE/);
    expect(upsert).toMatch(/verified_at = NULL/);
    await app.close();
  });
});