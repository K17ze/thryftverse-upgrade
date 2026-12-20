/**
 * Category-gated email emitter contract (wave 96).
 *
 * Locks the read side of user_email_preferences — the dead store the
 * EmailNotificationsScreen wrote rows into for waves before this:
 *
 *   - category gate: preference off → no send, recorded skipped_preference;
 *     missing preference row → the table default (both wired categories
 *     default true, migration 106);
 *   - delivery recorded honestly: sent carries provider + provider message
 *     id, a throwing sender records failed with the reason, no email on file
 *     records skipped_no_email;
 *   - idempotency: the email_deliveries claim (UNIQUE user+category+event_key)
 *     collapses a replay to one evaluation — no second send, no further
 *     preference or recipient reads;
 *   - best-effort: the function never rejects, whatever the ledger or the
 *     sender does.
 *
 * Dialect: node:test (no vitest import) — picked up by scripts/run-unit-tests.mjs
 * and the offline sweep. No module-level top-level await (the offline
 * runner's --test-force-exit trap).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  sendCategoryEmail,
  escapeHtml,
  type SendEmailFn,
} from './emailNotifications.js';
import type { DbQueryable } from './workerHelpers.js';

interface LedgerUpdate {
  status: string;
  params: unknown[];
}

interface FakeState {
  /** What the claim INSERT returns — rowCount 0 simulates a replay. */
  claim: { rowCount: number; rows: { id: string }[] };
  /** The user_email_preferences row as the SELECT aliases it
   *  (`<category> AS enabled`); null = no row → table default. */
  preferenceRow: { enabled: boolean } | null;
  /** The users row for the recipient lookup (null = no email on file). */
  userRow: { email: string | null } | null;
  ledgerUpdates: LedgerUpdate[];
  queries: string[];
}

function fakeDb(state: FakeState): DbQueryable {
  const query = async (text: string, params?: unknown[]) => {
    const t = text.replace(/\s+/g, ' ').trim();
    state.queries.push(t);
    if (t.startsWith('INSERT INTO email_deliveries')) {
      return { rows: state.claim.rows, rowCount: state.claim.rowCount };
    }
    if (t.includes('FROM user_email_preferences')) {
      return {
        rows: state.preferenceRow ? [state.preferenceRow] : [],
        rowCount: state.preferenceRow ? 1 : 0,
      };
    }
    if (t.includes('SELECT email FROM users')) {
      return {
        rows: state.userRow ? [state.userRow] : [],
        rowCount: state.userRow ? 1 : 0,
      };
    }
    if (t.startsWith('UPDATE email_deliveries')) {
      // Capture the status written by each update (the honest record).
      const status = /status = '([a-z_]+)'/.exec(t)?.[1] ?? '?';
      state.ledgerUpdates.push({ status, params: [...(params ?? [])] });
      return { rows: [], rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
  };
  return { query: query as unknown as DbQueryable['query'] } as DbQueryable;
}

function recordingSend(): { send: SendEmailFn; calls: { to: string; subject: string }[] } {
  const calls: { to: string; subject: string }[] = [];
  return {
    calls,
    send: async (input) => {
      calls.push({ to: input.to, subject: input.subject });
      return { accepted: true, provider: 'resend', providerMessageId: 'msg_1' };
    },
  };
}

function baseState(overrides: Partial<FakeState> = {}): FakeState {
  return {
    claim: { rowCount: 1, rows: [{ id: 'dl_1' }] },
    preferenceRow: null,
    userRow: { email: 'buyer@example.com' },
    ledgerUpdates: [],
    queries: [],
    ...overrides,
  };
}

const EMAIL_INPUT = {
  userId: 'usr_1',
  category: 'order_updates' as const,
  eventKey: 'order_dispatched:ord_1',
  subject: 'Your order is on its way',
  html: '<p>shipped</p>',
  text: 'shipped',
};

describe('sendCategoryEmail — the category gate', () => {
  it('sends and records sent with the provider identity when the preference is on', async () => {
    const state = baseState({ preferenceRow: { enabled: true } });
    const { send, calls } = recordingSend();

    await sendCategoryEmail(fakeDb(state), EMAIL_INPUT, send);

    assert.equal(calls.length, 1);
    assert.equal(calls[0]!.to, 'buyer@example.com');
    assert.equal(calls[0]!.subject, 'Your order is on its way');
    const sent = state.ledgerUpdates.find((u) => u.status === 'sent');
    assert.ok(sent, 'a sent row must be recorded');
    // The sent update carries the delivery id, provider and message id.
    assert.deepEqual(sent!.params, ['dl_1', 'resend', 'msg_1']);
  });

  it('does not send when the category preference is off, and records the skip', async () => {
    const state = baseState({ preferenceRow: { enabled: false } });
    const { send, calls } = recordingSend();

    await sendCategoryEmail(fakeDb(state), EMAIL_INPUT, send);

    assert.equal(calls.length, 0, 'a preference-off category must never send');
    const skipped = state.ledgerUpdates.find((u) => u.status === 'skipped_preference');
    assert.ok(skipped, 'the skip must be recorded honestly');
    assert.deepEqual(skipped!.params, ['dl_1']);
  });

  it('falls back to the table default when no preference row exists', async () => {
    // Both wired categories default TRUE (migration 106) — a missing row is
    // the default, not silence.
    const state = baseState({ preferenceRow: null });
    const { send, calls } = recordingSend();

    await sendCategoryEmail(fakeDb(state), EMAIL_INPUT, send);

    assert.equal(calls.length, 1);
    assert.ok(state.ledgerUpdates.some((u) => u.status === 'sent'));
  });

  it('records skipped_no_email and sends nothing when the account has no email', async () => {
    const state = baseState({ preferenceRow: { enabled: true }, userRow: { email: null } });
    const { send, calls } = recordingSend();

    await sendCategoryEmail(fakeDb(state), EMAIL_INPUT, send);

    assert.equal(calls.length, 0);
    assert.ok(state.ledgerUpdates.some((u) => u.status === 'skipped_no_email'));
  });
});

describe('sendCategoryEmail — idempotency and failure', () => {
  it('collapses a replay: the lost claim race stops before any send or read', async () => {
    const state = baseState({
      claim: { rowCount: 0, rows: [] },
      preferenceRow: { enabled: true },
    });
    const { send, calls } = recordingSend();

    await sendCategoryEmail(fakeDb(state), EMAIL_INPUT, send);

    assert.equal(calls.length, 0, 'a replayed event must not send again');
    // The claim is the gate — nothing after it runs on a lost race.
    assert.equal(
      state.queries.filter((q) => q.includes('user_email_preferences')).length,
      0,
    );
    assert.equal(state.ledgerUpdates.length, 0);
  });

  it('records failed with the reason when the sender throws, and never rethrows', async () => {
    const state = baseState({ preferenceRow: { enabled: true } });
    const send: SendEmailFn = async () => {
      throw new Error('Resend delivery failed (502): bad gateway');
    };

    await sendCategoryEmail(fakeDb(state), EMAIL_INPUT, send);

    const failed = state.ledgerUpdates.find((u) => u.status === 'failed');
    assert.ok(failed, 'the failure must be recorded honestly');
    assert.equal(failed!.params[0], 'dl_1');
    assert.match(String(failed!.params[1]), /Resend delivery failed \(502\)/);
  });

  it('never rejects when the ledger itself errors', async () => {
    const db: DbQueryable = {
      query: (async () => {
        throw new Error('connection lost');
      }) as unknown as DbQueryable['query'],
    };
    const { send, calls } = recordingSend();

    // Must resolve, not reject — the caller's committed state is untouched.
    await sendCategoryEmail(db, EMAIL_INPUT, send);
    assert.equal(calls.length, 0);
  });
});

describe('escapeHtml', () => {
  it('escapes the HTML-significant characters', () => {
    assert.equal(
      escapeHtml(`<script>alert("x & y")</script>`),
      '&lt;script&gt;alert(&quot;x &amp; y&quot;)&lt;/script&gt;',
    );
  });
});
