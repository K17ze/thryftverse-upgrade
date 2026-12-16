/**
 * chatOutbox drain — the settlement the local bubble can see.
 *
 * Wave 9 R2, per audit. The drain used to have three dishonest endings:
 *
 * 1. A 400 (scam-blocked / invalid payload) deleted the row silently while
 *    the local bubble stayed 'reconciling' forever — the UI promised a
 *    delivery the server had already refused.
 * 2. A 403 (recipient block / membership loss) spent backoff retries
 *    on a delivery the send paths' own assertions say can never succeed.
 * 3. A successful drain reconciled nothing the user could see unless the
 *    next thread sync happened to land first.
 *
 * The messages-department wave added two more honest endings and one guard:
 *
 * 4. Exhausted transient retries: when the attempt budget ran out the row
 *    settled as 'failed' and left the pending set — but nothing told the
 *    bubble, which kept the 'reconciling' sync glyph forever with no retry
 *    affordance (the retry badge requires status 'failed'). The entry now
 *    reports through `onExhausted` so the bubble shows the failure with a
 *    retry that re-sends with the same clientMessageId.
 * 5. An offline drain burned `attempt_count` on sends the device could not
 *    make — four flaps of connectivity exhausted an entry that was simply
 *    waiting for a connection. The drain now waits for connectivity
 *    instead of spending attempts on it.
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
 *   - exhausted retries → row settles 'failed', leaves the pending set, and
 *     reports through `onExhausted` — never through `onRejected` (a manual
 *     retry can still succeed, where a terminal refusal can never);
 *   - offline → the drain neither sends nor touches a row;
 *   - `settleDrainedChatMessage` patches the conversation store matched by
 *     clientMessageId — the endpoint that makes the settlement visible
 *     without racing the next thread sync — and is a no-op shape that never
 *     fabricates a row.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { rows, sendMock, patchMock, netInfoState } = vi.hoisted(() => {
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
    // The drain's connectivity guard asks NetInfo.fetch(); the test controls
    // the answer per case. Default: online, so the pre-existing settlement
    // cases exercise the drain itself.
    netInfoState: { isConnected: true as boolean | null },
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
          // Mirrors the production SQL's `attempt_count + 1 >= threshold`:
          // the entry exhausts when the count THIS failure produces reaches
          // CHAT_OUTBOX_MAX_ATTEMPTS (4).
          row.state = row.attempt_count >= 4 ? 'failed' : 'pending';
        }
        return { rows: { length: 0, item: () => undefined }, rowsAffected: row ? 1 : 0 };
      }
      if (/^SELECT state FROM mutation_outbox WHERE operation_id = \?/i.test(normalized)) {
        const row = rows.find((candidate) => candidate.operation_id === String(params[0]));
        const settled = row ? [{ state: row.state }] : [];
        return { rows: { length: settled.length, item: (index: number) => settled[index] }, rowsAffected: 0 };
      }
      throw new Error(`Unhandled fake SQL: ${normalized}`);
    },
  }),
}));

vi.mock('../lib/accountScope', () => ({
  getAccountScope: () => ({ ownerId: 'account-a' }),
  isAccountScopeCurrent: () => true,
}));

vi.mock('@react-native-community/netinfo', () => ({
  default: {
    addEventListener: () => () => undefined,
    fetch: async () => ({
      isConnected: netInfoState.isConnected,
      isInternetReachable: netInfoState.isConnected,
      type: 'wifi',
    }),
  },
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
  netInfoState.isConnected = true;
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

  it('exhausted transient retries settle the entry as failed and report the settlement — never a terminal rejection', async () => {
    await queuedEntry();
    sendMock.mockRejectedValue(new ApiRequestError('Network request failed for /chat: dropped'));

    const onReconciled = vi.fn();
    const onRejected = vi.fn();
    const onExhausted = vi.fn();

    // Three transient failures: the entry is still pending, still owed its
    // retries, and no settlement has been reported yet.
    for (let attempt = 0; attempt < 3; attempt++) {
      await drainChatOutbox(onReconciled, onRejected, onExhausted);
    }
    expect(rows).toHaveLength(1);
    expect(rows[0].state).toBe('pending');
    expect(rows[0].attempt_count).toBe(3);
    expect(onExhausted).not.toHaveBeenCalled();
    expect(onRejected).not.toHaveBeenCalled();

    // The fourth failure exhausts the entry: the row settles 'failed' and
    // leaves the pending set. The settlement is reported so the bubble can
    // show the failure with its retry affordance instead of sitting in
    // 'reconciling' forever.
    await drainChatOutbox(onReconciled, onRejected, onExhausted);
    expect(rows).toHaveLength(1);
    expect(rows[0].state).toBe('failed');
    expect(onExhausted).toHaveBeenCalledTimes(1);
    expect(onExhausted).toHaveBeenCalledWith(
      'conv-1',
      'cmsg-1',
      expect.stringContaining('dropped'),
    );
    // Exhaustion is NOT a terminal refusal — it must never be reported
    // through the callback that means "retrying can never succeed".
    expect(onRejected).not.toHaveBeenCalled();
    expect(onReconciled).not.toHaveBeenCalled();

    // A later drain never retries an exhausted entry automatically — the
    // retry is the user's, through the bubble's affordance, reusing the
    // same clientMessageId.
    await drainChatOutbox(onReconciled, onRejected, onExhausted);
    expect(sendMock).toHaveBeenCalledTimes(4);
    expect(onExhausted).toHaveBeenCalledTimes(1);
  });

  it('an offline drain neither sends nor burns attempts — it waits for connectivity', async () => {
    netInfoState.isConnected = false;
    await queuedEntry();
    sendMock.mockRejectedValue(new ApiRequestError('Network request failed for /chat: dropped'));

    const onReconciled = vi.fn();
    const onRejected = vi.fn();
    const onExhausted = vi.fn();
    await drainChatOutbox(onReconciled, onRejected, onExhausted);

    // The device could not have delivered anything: no send was attempted,
    // no attempt_count was spent, and no settlement was fabricated.
    expect(sendMock).not.toHaveBeenCalled();
    expect(rows).toHaveLength(1);
    expect(rows[0].state).toBe('pending');
    expect(rows[0].attempt_count).toBe(0);
    expect(onReconciled).not.toHaveBeenCalled();
    expect(onRejected).not.toHaveBeenCalled();
    expect(onExhausted).not.toHaveBeenCalled();

    // Connectivity returns: the same rows drain normally — nothing was lost
    // by waiting.
    netInfoState.isConnected = true;
    sendMock.mockResolvedValue({ id: 'srv-1' });
    await drainChatOutbox(onReconciled, onRejected, onExhausted);
    expect(sendMock).toHaveBeenCalledTimes(1);
    expect(rows).toHaveLength(0);
    expect(onReconciled).toHaveBeenCalledWith('conv-1', 'cmsg-1');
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