/**
 * POST /posters provenance + ownership.
 *
 *  - A media poster must cite an upload receipt the actor owns; a bare
 *    client-supplied mediaUrl is refused (it had no provenance or scan).
 *  - The client-chosen poster id cannot overwrite another creator's row.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import type { Pool } from 'pg';
import { registerPosterRoutes } from './posters.js';

const ME = 'user-me';

function buildApp(opts: { receiptOwner?: string; existingPosterOwner?: string } = {}) {
  const inserts: unknown[][] = [];
  const db = {
    query: async (text: string, params: unknown[] = []) => {
      if (text.includes('FROM upload_finalizations')) {
        return opts.receiptOwner
          ? {
              rowCount: 1,
              rows: [{
                owner_id: opts.receiptOwner,
                status: 'finalized',
                public_url: 'https://cdn.test/media/a1/original.jpg',
                content_type: 'image/jpeg',
                canonical_url: 'https://cdn.test/media/a1/canonical.jpg',
                asset_poster_url: null,
              }],
            }
          : { rowCount: 0, rows: [] };
      }
      if (text.includes('INSERT INTO posters')) {
        inserts.push(params);
        // Mirrors ON CONFLICT ... WHERE posters.creator_id = EXCLUDED.creator_id
        const blocked = opts.existingPosterOwner && opts.existingPosterOwner !== params[1];
        return { rowCount: blocked ? 0 : 1, rows: [] };
      }
      return { rowCount: 0, rows: [] };
    },
  } as unknown as Pool;
  const app = Fastify();
  registerPosterRoutes({ app, db, resolveAuthenticatedUserId: () => ME });
  return { app, inserts };
}

test('a media poster without an upload receipt is refused and nothing is stored', async () => {
  const { app, inserts } = buildApp();
  const res = await app.inject({
    method: 'POST',
    url: '/posters',
    payload: { id: 'poster-1', mediaUrl: 'https://evil.example/x.jpg' },
  });
  assert.equal(res.statusCode, 422);
  assert.equal(res.json().code, 'MEDIA_RECEIPT_REQUIRED');
  assert.equal(inserts.length, 0);
});

test('an owned receipt stores the canonical URL, ignoring any client mediaUrl', async () => {
  const { app, inserts } = buildApp({ receiptOwner: ME });
  const res = await app.inject({
    method: 'POST',
    url: '/posters',
    payload: { id: 'poster-2', mediaFinalizationId: 'fin-1', mediaUrl: 'https://evil.example/x.jpg' },
  });
  assert.equal(res.statusCode, 201);
  assert.equal(inserts[0][2], 'https://cdn.test/media/a1/canonical.jpg');
});

test("reusing another creator's poster id is a 409, not a silent overwrite", async () => {
  const { app } = buildApp({ receiptOwner: ME, existingPosterOwner: 'user-other' });
  const res = await app.inject({
    method: 'POST',
    url: '/posters',
    payload: { id: 'poster-theirs', mediaFinalizationId: 'fin-1' },
  });
  assert.equal(res.statusCode, 409);
  assert.equal(res.json().code, 'POSTER_ID_CONFLICT');
});
