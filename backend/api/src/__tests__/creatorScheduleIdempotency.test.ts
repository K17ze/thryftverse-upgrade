import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import test from 'node:test';
import { canonicalizeJson } from '../lib/canonicalJson.js';

process.env.DATABASE_URL ??= 'postgres://test:test@127.0.0.1:5432/test';
const { registerCreatorPublicationRoutes } = await import('../routes/creatorPublications.js');

type QueryResult = { rows: Array<Record<string, unknown>>; rowCount: number };

function setup(options: {
  schedules?: Array<{ id: string; due_at: string; timezone: string; request_hash: string | null }>;
  actorUserId?: string;
  documentLockVersion?: number;
} = {}) {
  const statements: string[] = [];
  const lookupStatements: string[] = [];
  const schedules = options.schedules ?? [];
  const client = {
    async query(sql: string, values: unknown[] = []): Promise<QueryResult> {
      statements.push(sql.replace(/\s+/g, ' ').trim());
      if (sql.includes('FROM creator_documents')) return { rows: [{ creator_id: 'creator-1', status: 'draft', lock_version: options.documentLockVersion ?? 1, document_hash: 'document-hash-1', document_json: '{}', head_revision: 1, updated_at: new Date().toISOString() }], rowCount: 1 };
      if (sql.includes('FROM creator_schedules') && sql.includes('idempotency_key = $2')) return { rows: schedules, rowCount: schedules.length };
      if (sql.includes('RETURNING id') && sql.includes('domain_outbox')) return { rows: [{ id: 'evt-1' }], rowCount: 1 };
      if (sql.includes('INSERT INTO creator_schedules')) return { rows: [], rowCount: 1 };
      return { rows: [], rowCount: 1 };
    },
    release() {},
  };
  const db = {
    connect: async () => client,
    async query(sql: string, _values?: unknown[]): Promise<QueryResult> {
      if (sql.includes('FROM creator_schedules s')) {
        lookupStatements.push(sql.replace(/\s+/g, ' ').trim());
        return { rows: schedules, rowCount: schedules.length };
      }
      if (sql.includes('SELECT creator_id FROM creator_documents')) return { rows: [{ creator_id: 'creator-1' }], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    },
  };
  const app = Fastify();
  registerCreatorPublicationRoutes({
    app,
    db: db as never,
    resolveAuthenticatedUserId: () => options.actorUserId ?? 'creator-1',
  });
  return { app, statements, lookupStatements };
}

const dueAt = new Date(Date.now() + 60_000).toISOString();
const command = { revision: 3, destination: 'poster', expectedMedia: [] };
const payload = { dueAt, timezone: 'UTC', publishCommand: command };
const normalizedCommand = { revision: 3, destination: 'poster', audience: 'public', expiresInHours: 24, expectedMedia: [] };
const fingerprint = crypto.createHash('sha256').update(canonicalizeJson({ dueAt, timezone: 'UTC', immediate: false, publishCommand: normalizedCommand })).digest('hex');

test('same-key schedule retry replays the original row without mutating schedule state', async () => {
  const { app, statements } = setup({ schedules: [{ id: 'sched-existing', due_at: dueAt, timezone: 'UTC', request_hash: fingerprint }] });
  const queryResult = await app.inject({ method: 'POST', url: '/creator/documents/doc-1/schedule', headers: { 'idempotency-key': 'request-key-1' }, payload });
  assert.equal(queryResult.statusCode, 200);
  assert.equal(queryResult.json().scheduleId, 'sched-existing');
  assert.equal(queryResult.json().idempotentReplay, true);
  assert.match(statements.find((sql) => sql.includes('FROM creator_documents')) ?? '', /FOR UPDATE$/);
  assert.equal(statements.some((sql) => sql.startsWith('UPDATE creator_schedules')), false);
  assert.equal(statements.some((sql) => sql.startsWith('INSERT INTO creator_schedules')), false);
  assert.equal(statements.some((sql) => sql.startsWith('UPDATE creator_documents')), false);
  await app.close();
});

test('same-key replay succeeds after dueAt passes and the document has advanced', async () => {
  const pastDueAt = new Date(Date.now() - 60_000).toISOString();
  const originalCommand = { revision: 3, destination: 'poster', audience: 'public', expiresInHours: 24, expectedMedia: [], expectedLockVersion: 1 };
  const originalHash = crypto.createHash('sha256').update(canonicalizeJson({ dueAt: pastDueAt, timezone: 'UTC', immediate: false, publishCommand: originalCommand })).digest('hex');
  const { app, statements } = setup({ documentLockVersion: 2, schedules: [{ id: 'sched-prior', due_at: pastDueAt, timezone: 'UTC', request_hash: originalHash }] });
  const response = await app.inject({
    method: 'POST',
    url: '/creator/documents/doc-1/schedule',
    headers: { 'idempotency-key': 'passed-due-key' },
    payload: { dueAt: pastDueAt, timezone: 'UTC', publishCommand: { ...command, expectedLockVersion: 1 } },
  });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().scheduleId, 'sched-prior');
  assert.equal(response.json().idempotentReplay, true);
  assert.equal(statements.some((sql) => sql.startsWith('UPDATE creator_schedules')), false);
  await app.close();
});

test('fingerprint migration preserves legacy duplicate rows and indexes only fingerprinted keys', async () => {
  const migration = await readFile(fileURLToPath(new URL('../db/migrations/403_creator_schedule_request_fingerprints.sql', import.meta.url)), 'utf8');
  assert.match(migration, /ADD COLUMN IF NOT EXISTS request_hash TEXT/);
  assert.match(migration, /WHERE idempotency_key IS NOT NULL AND request_hash IS NOT NULL/);
  assert.doesNotMatch(migration, /\bDELETE\s+FROM\s+creator_schedules\b/i);
  assert.doesNotMatch(migration, /\bUPDATE\s+creator_schedules\b/i);
  assert.match(migration, /old API instances have been drained/);
});

test('same key with changed request payload returns conflict without cancellation or recreation', async () => {
  const { app, statements } = setup({ schedules: [{ id: 'sched-existing', due_at: dueAt, timezone: 'UTC', request_hash: fingerprint }] });
  const response = await app.inject({ method: 'POST', url: '/creator/documents/doc-1/schedule', headers: { 'idempotency-key': 'request-key-1' }, payload: { ...payload, timezone: 'Europe/London' } });
  assert.equal(response.statusCode, 409);
  assert.equal(response.json().code, 'IDEMPOTENCY_CONFLICT');
  assert.equal(statements.some((sql) => sql.startsWith('UPDATE creator_schedules')), false);
  assert.equal(statements.some((sql) => sql.startsWith('INSERT INTO creator_schedules')), false);
  await app.close();
});

test('legacy same-key row without a fingerprint fails closed', async () => {
  const { app, statements } = setup({ schedules: [{ id: 'sched-legacy', due_at: dueAt, timezone: 'UTC', request_hash: null }] });
  const response = await app.inject({ method: 'POST', url: '/creator/documents/doc-1/schedule', headers: { 'idempotency-key': 'request-key-1' }, payload });
  assert.equal(response.statusCode, 409);
  assert.equal(response.json().code, 'IDEMPOTENCY_REPLAY_UNVERIFIABLE');
  assert.equal(statements.some((sql) => sql.startsWith('UPDATE creator_schedules')), false);
  await app.close();
});

test('schedule replay lookup remains behind editor authorization', async () => {
  const { app, statements } = setup({ actorUserId: 'unauthorized-user', schedules: [{ id: 'sched-existing', due_at: dueAt, timezone: 'UTC', request_hash: fingerprint }] });
  const response = await app.inject({ method: 'POST', url: '/creator/documents/doc-1/schedule', headers: { 'idempotency-key': 'request-key-1' }, payload });
  assert.equal(response.statusCode, 403);
  assert.equal(statements.some((sql) => sql.includes('FROM creator_schedules')), false);
  await app.close();
});

test('schedule command accepts audio media evidence supported by canonical publish commands', async () => {
  const { app } = setup();
  const response = await app.inject({
    method: 'POST',
    url: '/creator/documents/doc-1/schedule',
    headers: { 'idempotency-key': 'audio-key-1' },
    payload: {
      dueAt,
      timezone: 'UTC',
      publishCommand: {
        revision: 4,
        destination: 'poster',
        expectedMedia: [{ layerId: 'music-layer', finalizationId: 'finalization-audio', mediaType: 'audio', suppliedUrl: 'https://media.example/audio.mp3', role: 'music' }],
      },
    },
  });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().ok, true);
  await app.close();
});

test('schedule lookup fails closed on duplicate keys after authorizing the caller', async () => {
  const duplicateRows = [
    { id: 'sched-a', due_at: dueAt, timezone: 'UTC', version: 1, state: 'pending', attempts: 0, publication_id: null, failure_reason: null, target_id: null, request_hash: null },
    { id: 'sched-b', due_at: dueAt, timezone: 'UTC', version: 1, state: 'cancelled', attempts: 0, publication_id: null, failure_reason: null, target_id: null, request_hash: null },
  ];
  const authorized = setup({ schedules: duplicateRows });
  const authorizedResponse = await authorized.app.inject({ method: 'GET', url: '/creator/documents/doc-1/schedule/duplicate-key' });
  assert.equal(authorizedResponse.statusCode, 409);
  assert.equal(authorizedResponse.json().code, 'SCHEDULE_LOOKUP_AMBIGUOUS');
  assert.equal(authorizedResponse.json().scheduleId, undefined);
  assert.match(authorized.lookupStatements[0] ?? '', /LIMIT 2$/);
  await authorized.app.close();

  const denied = setup({ actorUserId: 'unauthorized-user', schedules: duplicateRows });
  const deniedResponse = await denied.app.inject({ method: 'GET', url: '/creator/documents/doc-1/schedule/duplicate-key' });
  assert.equal(deniedResponse.statusCode, 403);
  assert.equal(denied.lookupStatements.length, 0);
  await denied.app.close();
});
