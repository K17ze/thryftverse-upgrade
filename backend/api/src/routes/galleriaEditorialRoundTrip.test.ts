/**
 * Round-trip tests for the Galleria editorial write and read paths.
 *
 * The unit rules in lib/galleriaEditorial.ts are one half. This file tests the
 * thing the member actually experiences: a story composed as a subhead, a
 * checklist and a credited quote must arrive back with that structure, and a row
 * that never had structure must not be given any.
 *
 * A stub pool is used instead of a database because the property being tested is
 * what the route sends and what it returns — the SQL placeholder count included,
 * since a renumbered parameter is exactly the way an INSERT like this breaks.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import Fastify, { type FastifyRequest } from 'fastify';
import type { Pool } from 'pg';

import { registerGalleriaRoutes } from './galleria.js';
import { flatBodyFromBlocks, readTimeMinutesFor } from '../lib/galleriaEditorial.js';

declare module 'fastify' {
  interface FastifyRequest {
    authUser?: { userId: string; role: 'user' | 'seller' | 'moderator' | 'admin'; sessionId: string };
  }
}

interface Write {
  sql: string;
  params: unknown[];
}

function stubPool(row: Record<string, unknown> | null) {
  const writes: Write[] = [];
  const pool = {
    async query(sql: string, params: unknown[] = []) {
      if (/^\s*(INSERT|UPDATE)/i.test(sql)) {
        writes.push({ sql: sql.trim(), params });
        return { rows: [], rowCount: 1 };
      }
      return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
    },
  } as unknown as Pool;
  return { pool, writes };
}

/** The route's parameter list and its values are written by hand in two places;
 *  this catches them drifting, which is the failure mode of this change. */
function assertPlaceholdersMatch(sql: string, params: unknown[]) {
  const used = [...sql.matchAll(/\$(\d+)/g)].map((m) => Number.parseInt(m[1], 10));
  const highest = Math.max(...used);
  assert.equal(highest, params.length, `${sql.slice(0, 40)}… has $${highest} but ${params.length} values`);
}

async function mount(row: Record<string, unknown> | null) {
  const { pool, writes } = stubPool(row);
  const app = Fastify();
  app.addHook('preHandler', (request: FastifyRequest, _reply, done) => {
    request.authUser = { userId: 'member-1', role: 'admin', sessionId: 'session-1' };
    done();
  });
  registerGalleriaRoutes({
    app,
    db: pool,
    readDb: pool,
    createApiError: (code, message) => Object.assign(new Error(message), { code }),
    resolveAuthenticatedUserId: () => 'member-1',
  });
  await app.ready();
  return { app, writes };
}

const composed = [
  { kind: 'p', text: 'One coat, one good week.' },
  { kind: 'h2', text: 'What to look for' },
  { kind: 'list', items: ['the seam', 'the label'] },
  { kind: 'quote', text: 'Sold in nine minutes.', credit: 'listing 4412' },
] as const;

// ── 1. The write keeps the structure ─────────────────────────────────────────

test('POST stores the story with its structure, not as flat paragraphs', async () => {
  const { app, writes } = await mount(null);
  const response = await app.inject({
    method: 'POST',
    url: '/galleria/editorials',
    payload: {
      title: 'A coat has one good week',
      bodyBlocks: composed,
      status: 'published',
    },
  });

  assert.equal(response.statusCode, 200);
  const insert = writes.find((w) => w.sql.startsWith('INSERT'));
  assert.ok(insert, 'no INSERT reached the pool');
  assertPlaceholdersMatch(insert.sql, insert.params);

  const blocksIndex = insert.sql.indexOf('body_blocks') !== -1 ? 7 : -1;
  assert.ok(blocksIndex !== -1, 'the INSERT does not write body_blocks');
  const stored = JSON.parse(String(insert.params[blocksIndex]));
  assert.deepEqual(stored, composed);

  // The flat column is the rendering of the stored blocks, so it cannot disagree.
  const flat = JSON.parse(String(insert.params[6]));
  assert.deepEqual(flat, flatBodyFromBlocks(composed as unknown as never[]));

  // A dek is taken from the story itself rather than left empty.
  assert.ok(String(insert.params[2]).length > 10, 'the dek was stored empty');
  assert.equal(insert.params[8], readTimeMinutesFor(composed as unknown as never[]));

  await app.close();
});

// ── 2. The read returns what was written ─────────────────────────────────────

test('GET returns a stored story with its subhead, its list and its credited quote', async () => {
  const { app } = await mount({
    id: 'e-1',
    title: 'A coat has one good week',
    excerpt: '',
    hero_image_url: '',
    author_name: 'A member',
    author_avatar: '',
    body_content: JSON.stringify(flatBodyFromBlocks(composed as unknown as never[])),
    body_blocks: JSON.stringify(composed),
    read_time_minutes: 5,
    status: 'published',
    theme: '',
    created_at: '2026-10-01T00:00:00.000Z',
    published_at: '2026-10-01T00:00:00.000Z',
  });

  const response = await app.inject({ method: 'GET', url: '/galleria/editorials/e-1' });
  assert.equal(response.statusCode, 200);
  const editorial = response.json().editorial;

  assert.deepEqual(editorial.bodyBlocks, composed);
  const quote = editorial.bodyBlocks.find((b: { kind: string }) => b.kind === 'quote');
  assert.equal(quote.credit, 'listing 4412', 'the credit was lost on the way out');
  assert.deepEqual(editorial.bodyContent, flatBodyFromBlocks(composed as unknown as never[]));
  assert.equal(editorial.readTimeMinutes, readTimeMinutesFor(composed as unknown as never[]));
  assert.ok(editorial.excerpt.length > 10, 'an empty dek was served empty');

  await app.close();
});

test('a legacy flat row comes back flat: no heading inferred, no credit invented', async () => {
  const { app } = await mount({
    id: 'e-2',
    title: 'An older row',
    excerpt: 'Written before the block column existed.',
    hero_image_url: '',
    author_name: 'Desk',
    author_avatar: '',
    body_content: JSON.stringify(['A short line.', 'Notes - all of them - about the lining.']),
    body_blocks: null,
    read_time_minutes: 1,
    status: 'published',
    theme: '',
    created_at: '2026-01-01T00:00:00.000Z',
    published_at: '2026-01-01T00:00:00.000Z',
  });

  const response = await app.inject({ method: 'GET', url: '/galleria/editorials/e-2' });
  const editorial = response.json().editorial;

  assert.deepEqual(editorial.bodyBlocks, [
    { kind: 'p', text: 'A short line.' },
    { kind: 'p', text: 'Notes - all of them - about the lining.' },
  ]);
  assert.equal(editorial.bodyBlocks.some((b: { kind: string }) => b.kind === 'h2'), false);
  assert.equal(editorial.bodyBlocks.some((b: { kind: string }) => b.kind === 'quote'), false);
  assert.equal(editorial.excerpt, 'Written before the block column existed.');

  await app.close();
});

// ── 3. A text-only edit re-derives the structure ─────────────────────────────

test('a patch that sends only flat text rewrites both columns from it', async () => {
  const { app, writes } = await mount({
    id: 'e-3',
    title: 'Editing from a plain client',
    excerpt: 'Kept dek.',
    hero_image_url: '',
    author_name: 'Desk',
    author_avatar: '',
    body_content: JSON.stringify(['the old body']),
    body_blocks: JSON.stringify([{ kind: 'p', text: 'the old body' }]),
    read_time_minutes: 1,
    status: 'published',
    theme: '',
    created_at: '2026-02-01T00:00:00.000Z',
    published_at: '2026-02-01T00:00:00.000Z',
  });

  const response = await app.inject({
    method: 'PATCH',
    url: '/galleria/editorials/e-3',
    payload: { bodyContent: ['## Now structured', '- one', '- two'] },
  });
  assert.equal(response.statusCode, 200);

  const update = writes.find((w) => w.sql.startsWith('UPDATE'));
  assert.ok(update, 'no UPDATE reached the pool');
  assertPlaceholdersMatch(update.sql, update.params);

  const blocksParam = update.params[12];
  assert.deepEqual(JSON.parse(String(blocksParam)), [
    { kind: 'h2', text: 'Now structured' },
    { kind: 'list', items: ['one', 'two'] },
  ]);
  assert.ok(update.sql.includes('body_blocks'), 'the UPDATE does not write body_blocks');
  assert.equal(update.params[7], readTimeMinutesFor(JSON.parse(String(blocksParam))));
  assert.equal(update.params[2], 'Kept dek.', 'an authored dek was overwritten');

  await app.close();
});
