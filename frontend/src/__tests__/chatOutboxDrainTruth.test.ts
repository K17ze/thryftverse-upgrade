/**
 * chatOutbox drain — the settlement the local bubble can see.
 *
 * Wave 9 R2, per audit. The drain used to have three dishonest endings:
 *
 * 1. A 400 (scam-blocked / invalid payload) deleted the row silently while
 *    the local bubble stayed 'reconciling' forever — the UI promised a
 *    delivery the server had already refused.
 * 2. A 403 (recipient block / membership loss) spent five backoff retries
 *    on a delivery the send paths' own assertions say can never succeed.
 * 3. A successful drain reconciled nothing the user could see unless the
 *    next thread sync happened to land first.
 *
 * The contract pinned here:
 *   - success → row deleted + `onReconciled(conversationId, clientMessageId)`
 *     (the settlement the App/store wiring turns into a visible 'sent');
 *   - 400 → row deleted + `onRejected(..., 'invalid')` — a visible failure,
 *     never a silent drop;
 *   - 403 → row deleted + `onRejected(..., 'forbidden')` and NO further
 *     send attempts on later drains (fail fast, no backoff retries);
 *   - transient failure → row stays pending for the next drain (backoff
 *     preserved) and is never reported as a terminal rejection;
 *   - `settleDrainedChatMessage` patches the conversation store matched by
 *     clientMessageId — the endpoint that makes the settlement visible
 *     without racing the next thread sync — and is a no-op shape that never
 *     fabricates a row.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { rows, sendMock, patchMock } = vi.hoisted(() => {
  type Row = {
    seq: number;
    operation_id: string;
    entity_type: string;
    entity_id: string;
    payload_json: string;
    state: string;
    attempt_count: number;
    last_error: string | null;
  };
  const rows: Row[] = [];
  return {
    rows,
    sendMock: vi.fn(),
    patchMock: vi.fn(),
  };
});

let nextSeq = 1;

vi.mock('../storage/db', () => ({
  isDbAvailable: () => true,
  getDb: async () => ({
    execute(sql: string, ...params: (string | number | null)[]) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (/^INSERT OR REPLACE INTO mutation_outbox/i.test(normalized)) {
        const [operationId, entityId, payloadJson] = params;
        const next = {
          seq: nextSeq++,
          operation_id: String(operationId),
          entity_type: 'chat_message',
          entity_id: String(entityId),
          payload_json: String(payloadJson),
          state: 'pending',
          attempt_count: 0,
          last_error: null,
        };
        const index = rows.findIndex((row) => row.operation_id === next.operation_id);
        if (index >= 0) rows[index] = next;
        else rows.push(next);
        return { rows: { length: 0, item: () => undefined }, rowsAffected: 0 };
      }
      if (/^SELECT seq, operation_id, entity_id, payload_json/i.test(normalized)) {
        const pending = rows.filter((row) =>
          row.entity_type === 'chat_message' && ['pending', 'conflict'].includes(row.state),
        );
        return {
          rows: { length: pending.length, item: (index: number) => pending[index] },
          rowsAffected: 0,
        };
      }
      if (/^DELETE FROM mutation_outbox WHERE operation_id = \?/i.test(normalized)) {
        const index = rows.findIndex((row) => row.operation_id === String(params[0]));
        if (index >= 0) rows.splice(index, 1);
        return { rows: { length: 0, item: () => undefined }, rowsAffected: index >= 0 ? 1 : 0 };
      }
      if (/^UPDATE mutation_outbox SET attempt_count/i.test(normalized)) {
        const row = rows.find((candidate) => candidate.operation_id === String(params[1]));
        if (row) {
          row.attempt_count += 1;
          row.last_error = String(params[0]);
          row.state = row.attempt_count >= 4 ? 'failed' : 'pending';
        }
        return { rows: { length: 0, item: () => undefined }, rowsAffected: row ? 1 : 0 };
      }
      throw new Error(`Unhandled fake SQL: ${normalized}`);
    },
  }),
}));

vi.mock('../lib/accountScope', () => ({
  getAccountScope: () => ({ ownerId: 'account-a' }),
  isAccountScopeCurrent: () => true,
}));

vi.mock('../services/chatApi', () => ({
  sendConversationMessageOnApi: (...args: unknown[]) => sendMock(...args),
}));

// The real chatOutbox checks `error instanceof ApiRequestError`; the mock
// carries the same shape the production class exposes (status/details) so
// the drain's classification runs against faithful errors.
vi.mock('../lib/apiClient', () => {
  class ApiRequestError extends Error {
    status?: number;
    details?: unknown;
    constructor(message: string, status?: number, details?: unknown) {
      super(message);
      this.name = 'ApiRequestError';
      this.status = status;
      this.details = details;
    }
  }
  return { ApiRequestError, fetchJson: vi.fn() };
});

vi.mock('../store/useStore', () => ({
  useStore: { getState: () => ({ patchConversationMessage: patchMock }) },
}));

import { ApiRequestError } from '../lib/apiClient';
import {
  drainChatOutbox,
  enqueueChatMessage,
  settleDrainedChatMessage,
} from '../services/chatOutbox';

function queuedEntry(conversationId = 'conv-1', clientMessageId = 'cmsg-1') {
  return enqueueChatMessage({ conversationId, clientMessageId, text: 'hello' });
}

function apiError(status: number) {
  return new ApiRequestError(`Request failed (${status}) for /chat/conversations/conv-1/messages`, status, {
    ok: false,
    error: status === 400 ? 'Message blocked by safety review' : 'You cannot message this user',
  });
}

beforeEach(async () => {
  vi.clearAllMocks();
  rows.length = 0;
  nextSeq = 1;
  sendMock.mockReset();
});

describe('drainChatOutbox — settlement visibility', () => {
  it('a successful drain removes the row and reports the reconciliation', async () => {
    await queuedEntry();
    sendMock.mockResolvedValue({ id: 'srv-1' });

    const onReconciled = vi.fn();
    const onRejected = vi.fn();
    await drainChatOutbox(onReconciled, onRejected);

    expect(rows).toHaveLength(0);
    expect(onReconciled).toHaveBeenCalledWith('conv-1', 'cmsg-1');
    expect(onRejected).not.toHaveBeenCalled();
  });

  it('a 400 removes the row and reports a visible rejection — never a silent drop', async () => {
    await queuedEntry();
    sendMock.mockRejectedValue(apiError(400));

    const onReconciled = vi.fn();
    const onRejected = vi.fn();
    await drainChatOutbox(onReconciled, onRejected);

    expect(rows).toHaveLength(0);
    expect(onRejected).toHaveBeenCalledWith('conv-1', 'cmsg-1', 'invalid');
    expect(onReconciled).not.toHaveBeenCalled();
  });

  it('a 403 fails fast: the row is gone and later drains never retry it', async () => {
    await queuedEntry();
    sendMock.mockRejectedValue(apiError(403));

    const onReconciled = vi.fn();
    const onRejected = vi.fn();
    await drainChatOutbox(onReconciled, onRejected);

    expect(rows).toHaveLength(0);
    expect(onRejected).toHaveBeenCalledWith('conv-1', 'cmsg-1', 'forbidden');
    expect(onReconciled).not.toHaveBeenCalled();
    // Fail fast — no backoff retries on an impossible delivery.
    await drainChatOutbox(onReconciled, onRejected);
    expect(sendMock).toHaveBeenCalledTimes(1);
    expect(onRejected).toHaveBeenCalledTimes(1);
  });

  it('a transient failure keeps the row pending for the next drain and is not terminal', async () => {
    await queuedEntry();
    sendMock.mockRejectedValue(new ApiRequestError('Network request failed for /chat: dropped'));

    const onReconciled = vi.fn();
    const onRejected = vi.fn();
    await drainChatOutbox(onReconciled, onRejected);

    expect(rows).toHaveLength(1);
    expect(rows[0].state).toBe('pending');
    expect(onRejected).not.toHaveBeenCalled();
    expect(onReconciled).not.toHaveBeenCalled();

    // The backoff path is preserved: the next drain retries it.
    sendMock.mockResolvedValue({ id: 'srv-1' });
    await drainChatOutbox(onReconciled, onRejected);
    expect(sendMock).toHaveBeenCalledTimes(2);
    expect(onReconciled).toHaveBeenCalledWith('conv-1', 'cmsg-1');
    expect(rows).toHaveLength(0);
  });
});

describe('settleDrainedChatMessage — the store endpoint', () => {
  it('patches the stored row matched by clientMessageId with the settled status', () => {
    settleDrainedChatMessage('conv-1', 'cmsg-1', 'sent');
    expect(patchMock).toHaveBeenCalledWith(
      'conv-1',
      { clientMessageId: 'cmsg-1' },
      { status: 'sent' },
    );

    settleDrainedChatMessage('conv-1', 'cmsg-2', 'failed');
    expect(patchMock).toHaveBeenCalledWith(
      'conv-1',
      { clientMessageId: 'cmsg-2' },
      { status: 'failed' },
    );
  });
});