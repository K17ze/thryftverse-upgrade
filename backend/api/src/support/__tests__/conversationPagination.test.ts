import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Pool } from 'pg';
import { listMessages } from '../conversationService.js';

describe('support conversation message pagination', () => {
  it('uses a composite timestamp and id cursor to preserve messages sharing a timestamp', async () => {
    const queryCalls: Array<{ sql: string; params: unknown[] }> = [];
    const db = {
      query: async (sql: string, params: unknown[]) => {
        queryCalls.push({ sql, params });
        return { rows: [], rowCount: 0 };
      },
    } as unknown as Pool;

    await listMessages(db, 'conversation-1', 25, 'sm1|2026-10-30T12:34:56.000Z|message-100');

    assert.equal(queryCalls.length, 1);
    assert.deepEqual(queryCalls[0].params, ['conversation-1', '2026-10-30T12:34:56.000Z', 'message-100', 25]);
    assert.match(queryCalls[0].sql, /\(created_at, id\) > \(\$2::timestamptz, \$3::text\)/);
    assert.match(queryCalls[0].sql, /ORDER BY created_at ASC, id ASC/);
  });

  it('continues to accept existing timestamp-only cursors from older clients', async () => {
    const queryCalls: Array<{ sql: string; params: unknown[] }> = [];
    const db = {
      query: async (sql: string, params: unknown[]) => {
        queryCalls.push({ sql, params });
        return { rows: [], rowCount: 0 };
      },
    } as unknown as Pool;

    await listMessages(db, 'conversation-1', 10, '2026-10-30T12:34:56.000Z');

    assert.deepEqual(queryCalls[0].params, ['conversation-1', '2026-10-30T12:34:56.000Z', null, 10]);
    assert.match(queryCalls[0].sql, /created_at > \$2::timestamptz/);
  });
});
