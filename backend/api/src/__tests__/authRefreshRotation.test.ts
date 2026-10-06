import { describe, test, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { db } from '../db/pool.js';
import { rotateRefreshSession } from '../lib/auth.js';

/**
 * Refresh-rotation security contract (OAuth 2.0 BCP / Auth0 semantics):
 *
 *  - A live token rotates: old row revoked, a successor minted with lineage.
 *  - A *just-rotated* token presented again inside the leeway window is a
 *    benign race (two tabs / a retried response), not a theft — the rotation
 *    issues a second successor instead of killing the session. This is what
 *    keeps parallel web + mobile sessions alive on refresh races.
 *  - A revoked token presented *outside* the leeway window is a reuse
 *    signal: the whole token family and its session are revoked atomically.
 *  - A token whose session was deliberately revoked (logout) is a plain
 *    rejection — not a theft signal and no further writes.
 */

interface FakeRow {
  id: number;
  user_id: string;
  session_id: string;
  expires_at: string;
  revoked_at: string | null;
  session_revoked_at: string | null;
  role: string;
}

interface QueryRecord {
  text: string;
  params: unknown[];
}

function makeClient(opts: { lookupRow?: FakeRow | null; successorRows?: { id: number }[] } = {}) {
  const queries: QueryRecord[] = [];
  const client = {
    async query(text: string, params: unknown[] = []) {
      queries.push({ text, params });
      const t = text.replace(/\s+/g, ' ').trim();
      if (t === 'BEGIN' || t === 'COMMIT' || t === 'ROLLBACK') return { rows: [], rowCount: 0 };
      if (t.startsWith('SELECT pg_advisory_xact_lock')) return { rows: [], rowCount: 0 };
      if (t.startsWith('SELECT entry_hash')) return { rows: [], rowCount: 0 };
      if (t.includes('INSERT INTO compliance_audit_log')) return { rows: [{ id: 1 }], rowCount: 1 };
      if (t.includes('FROM refresh_tokens rt')) {
        return { rows: opts.lookupRow ? [opts.lookupRow] : [], rowCount: opts.lookupRow ? 1 : 0 };
      }
      if (t.startsWith('SELECT id FROM refresh_tokens')) {
        const rows = opts.successorRows ?? [];
        return { rows, rowCount: rows.length };
      }
      return { rows: [], rowCount: 1 };
    },
    release() {
      /* noop */
    },
  };
  return { client, queries };
}

function row(overrides: Partial<FakeRow> = {}): FakeRow {
  return {
    id: 7,
    user_id: 'u1',
    session_id: 's1',
    expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    revoked_at: null,
    session_revoked_at: null,
    role: 'user',
    ...overrides,
  };
}

const originalConnect = db.connect;
let activeClient: ReturnType<typeof makeClient>['client'] | null = null;

(db as unknown as { connect: unknown }).connect = async () => {
  if (!activeClient) throw new Error('test did not install a fake client');
  return activeClient;
};

afterEach(() => {
  activeClient = null;
});

// The suite runs every test file in one process — restore the pool's real
// connect so sibling files keep their real binding.
after(() => {
  (db as unknown as { connect: unknown }).connect = originalConnect;
});

describe('rotateRefreshSession', () => {
  test('rotates a live token: successor minted with lineage, source revoked', async () => {
    const { client, queries } = makeClient({ lookupRow: row() });
    activeClient = client;

    const session = await rotateRefreshSession('rft_valid_token_value', {
      ipAddress: '127.0.0.1',
      userAgent: 'test',
    });

    assert.equal(session.userId, 'u1');
    assert.equal(session.sessionId, 's1');
    assert.ok(session.accessToken.length > 0);
    assert.ok(session.refreshToken.startsWith('rft_'));
    assert.ok(queries.some((q) => q.text.includes('INSERT INTO refresh_tokens')));
    assert.ok(
      queries.some(
        (q) =>
          q.text.includes('UPDATE refresh_tokens') &&
          q.text.includes('revoked_at = NOW()') &&
          q.params[0] === 7,
      ),
    );
  });

  test('rejects an unknown token', async () => {
    const { client } = makeClient({ lookupRow: null });
    activeClient = client;
    await assert.rejects(() => rotateRefreshSession('rft_missing', {}), /Invalid refresh token/);
  });

  test('rejects an expired token', async () => {
    const { client } = makeClient({
      lookupRow: row({ expires_at: new Date(Date.now() - 1000).toISOString() }),
    });
    activeClient = client;
    await assert.rejects(() => rotateRefreshSession('rft_expired', {}), /expired/);
  });

  test('leeway: a just-rotated token with a live successor gets a second successor', async () => {
    const { client, queries } = makeClient({
      lookupRow: row({ revoked_at: new Date(Date.now() - 5_000).toISOString() }),
      successorRows: [{ id: 9 }],
    });
    activeClient = client;

    const session = await rotateRefreshSession('rft_racing_token', {});

    assert.equal(session.userId, 'u1');
    assert.ok(session.refreshToken.startsWith('rft_'));
    assert.ok(queries.some((q) => q.text.includes('INSERT INTO refresh_tokens')));
    // The benign-race path must NOT kill the session or its token family.
    assert.ok(!queries.some((q) => q.text.includes('UPDATE user_sessions') && q.text.includes('revoked_at')));
    assert.ok(
      !queries.some(
        (q) =>
          q.text.includes('UPDATE refresh_tokens') &&
          q.text.includes('session_id'),
      ),
    );
  });

  test('stale reuse: revoked token outside leeway kills the session family', async () => {
    const { client, queries } = makeClient({
      lookupRow: row({ revoked_at: new Date(Date.now() - 10 * 60_000).toISOString() }),
    });
    activeClient = client;

    await assert.rejects(() => rotateRefreshSession('rft_stolen', {}), /reuse detected/i);

    assert.ok(
      queries.some(
        (q) =>
          q.text.includes('UPDATE refresh_tokens') &&
          q.text.includes('session_id = $1') &&
          q.params[0] === 's1',
      ),
      'expected family-wide token revocation',
    );
    assert.ok(
      queries.some(
        (q) =>
          q.text.includes('UPDATE user_sessions') &&
          q.text.includes('revoked_at') &&
          q.params[0] === 's1',
      ),
      'expected session revocation',
    );
    assert.ok(!queries.some((q) => q.text.includes('INSERT INTO refresh_tokens')));
  });

  test('revoked token with no live successor is treated as stale reuse', async () => {
    const { client, queries } = makeClient({
      lookupRow: row({ revoked_at: new Date(Date.now() - 2_000).toISOString() }),
      successorRows: [],
    });
    activeClient = client;

    await assert.rejects(() => rotateRefreshSession('rft_dead_line', {}), /reuse detected/i);
    assert.ok(
      queries.some((q) => q.text.includes('UPDATE user_sessions') && q.text.includes('revoked_at')),
    );
  });

  test('deliberately revoked session is a plain rejection, not reuse', async () => {
    const { client, queries } = makeClient({
      lookupRow: row({
        revoked_at: new Date(Date.now() - 60_000).toISOString(),
        session_revoked_at: new Date(Date.now() - 60_000).toISOString(),
      }),
    });
    activeClient = client;

    await assert.rejects(() => rotateRefreshSession('rft_logged_out', {}), /revoked/);
    assert.ok(!queries.some((q) => q.text.includes('INSERT INTO refresh_tokens')));
    // No extra writes beyond the initial lookup.
    assert.ok(!queries.some((q) => q.text.includes('UPDATE user_sessions')));
  });
});
