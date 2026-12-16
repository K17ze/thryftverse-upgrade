import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { databaseFor, resetDatabases, fetchJsonMock, sendMessageMock } = vi.hoisted(() => {
  type Row = {
    seq: number;
    operation_id: string;
    entity_type: string;
    entity_id: string;
    operation: string;
    payload_json: string;
    base_rev: number;
    state: string;
    attempt_count: number;
    last_error: string | null;
  };
  const byOwner = new Map<string, { rows: Row[]; nextSeq: number }>();
  const result = (rows: unknown[] = []) => ({
    rows: { length: rows.length, item: (index: number) => rows[index] },
    rowsAffected: 0,
  });
  const databaseFor = (ownerId: string | null) => {
    const key = ownerId ?? '<guest>';
    let state = byOwner.get(key);
    if (!state) {
      state = { rows: [], nextSeq: 1 };
      byOwner.set(key, state);
    }
    return {
      execute(sql: string, ...params: (string | number | null)[]) {
        const normalized = sql.replace(/\s+/g, ' ').trim();
        if (/^INSERT OR REPLACE INTO mutation_outbox/i.test(normalized)) {
          const isMoodboard = normalized.includes("'moodboard'");
          const [operationId, entityId] = params;
          const operation = isMoodboard ? params[2] : 'send';
          const payloadJson = isMoodboard ? params[3] : params[2];
          const baseRev = isMoodboard ? params[4] : 0;
          state!.rows = state!.rows.filter((row) => row.operation_id !== operationId);
          state!.rows.push({
            seq: state!.nextSeq++,
            operation_id: String(operationId),
            entity_type: isMoodboard ? 'moodboard' : 'chat_message',
            entity_id: String(entityId),
            operation: String(operation),
            payload_json: String(payloadJson),
            base_rev: Number(baseRev),
            state: 'pending',
            attempt_count: 0,
            last_error: null,
          });
          return result();
        }
        if (/^SELECT COUNT\(\*\) AS count FROM mutation_outbox/i.test(normalized)) {
          const count = state!.rows.filter((row) => row.entity_type === 'moodboard' &&
            ['pending', 'pushing', 'conflict'].includes(row.state)).length;
          return result([{ count }]);
        }
        if (/^SELECT seq, operation_id, entity_type/i.test(normalized)) {
          return result(state!.rows.filter((row) => row.state === 'pending' &&
            (!normalized.includes("entity_type NOT IN ('chat_message', 'moodboard')") ||
              !['chat_message', 'moodboard'].includes(row.entity_type))).map((row) => ({ ...row })));
        }
        if (/^SELECT seq, operation_id, entity_id, operation, payload_json/i.test(normalized)) {
          return result(state!.rows.filter((row) => row.entity_type === 'moodboard' &&
            ['pending', 'pushing', 'conflict'].includes(row.state)).map((row) => ({ ...row })));
        }
        if (/^SELECT seq, operation_id, entity_id, payload_json/i.test(normalized)) {
          return result(state!.rows.filter((row) => row.entity_type === 'chat_message' &&
            ['pending', 'conflict'].includes(row.state)).map((row) => ({ ...row })));
        }
        if (/^UPDATE mutation_outbox SET state = 'pushing'/i.test(normalized)) {
          const row = state!.rows.find((candidate) => candidate.seq === Number(params[0]));
          if (row) row.state = 'pushing';
          return result();
        }
        if (/^UPDATE mutation_outbox SET state = 'pending'/i.test(normalized)) {
          const row = state!.rows.find((candidate) => candidate.seq === Number(params[0]));
          if (row) row.state = 'pending';
          return result();
        }
        if (/^DELETE FROM mutation_outbox WHERE seq = \?/i.test(normalized)) {
          state!.rows = state!.rows.filter((row) => row.seq !== Number(params[0]));
          return result();
        }
        if (/^DELETE FROM mutation_outbox WHERE operation_id = \?/i.test(normalized)) {
          state!.rows = state!.rows.filter((row) => row.operation_id !== String(params[0]));
          return result();
        }
        if (/^UPDATE mutation_outbox/i.test(normalized)) return result();
        throw new Error(`Unhandled fake SQL: ${normalized}`);
      },
      transaction: async (callback: () => void | Promise<void>) => callback(),
      rows: state.rows,
    };
  };
  return {
    databaseFor,
    resetDatabases: () => byOwner.clear(),
    fetchJsonMock: vi.fn(),
    sendMessageMock: vi.fn(),
  };
});

vi.mock('../storage/db', () => ({
  isDbAvailable: () => true,
  getDb: async (scope: { ownerId: string | null }) => databaseFor(scope.ownerId),
}));
vi.mock('../lib/apiClient', () => ({ fetchJson: (...args: unknown[]) => fetchJsonMock(...args) }));
vi.mock('../services/chatApi', () => ({
  sendConversationMessageOnApi: (...args: unknown[]) => sendMessageMock(...args),
}));
// The chat drain's connectivity guard asks NetInfo.fetch() before it
// attempts any send — the mock must model the surface the drain actually
// uses, or a drain that correctly waits for connectivity reads as broken.
vi.mock('@react-native-community/netinfo', () => ({
  default: {
    addEventListener: () => () => undefined,
    fetch: async () => ({ isConnected: true, isInternetReachable: true, type: 'wifi' }),
  },
}));

import { setAccountScope } from '../lib/accountScope';
import {
  drainMoodboardOutbox,
  enqueueMoodboardOperation,
  getMoodboardOutboxPendingCount,
} from '../storage/moodboardOutbox';
import { drainChatOutbox, enqueueChatMessage } from '../services/chatOutbox';
import { pushOutbox, runSync } from '../storage/syncEngine';

describe('account scoped SQLite outboxes', () => {
  beforeEach(() => {
    setAccountScope(null);
    vi.clearAllMocks();
    resetDatabases();
  });

  afterEach(() => setAccountScope(null));

  it('does not pull or replay during guest/bootstrap identity restoration', async () => {
    await enqueueMoodboardOperation({
      operationId: 'guest-board', boardId: 'board-guest', operation: 'board.rename',
      payload: { title: 'unattributed local intent' }, baseRev: 1,
    });
    await enqueueChatMessage({ conversationId: 'guest-conversation', clientMessageId: 'guest-message', text: 'guest text' });
    await runSync('listing_draft');
    await pushOutbox();
    await drainMoodboardOutbox();
    await drainChatOutbox();
    expect(fetchJsonMock).not.toHaveBeenCalled();
    expect(sendMessageMock).not.toHaveBeenCalled();
    expect(databaseFor(null).rows).toHaveLength(2);
  });

  it('keeps queued moodboard work in its owner database', async () => {
    setAccountScope('account-a');
    await enqueueMoodboardOperation({
      operationId: 'op-a', boardId: 'board-a', operation: 'board.rename',
      payload: { title: 'private A' }, baseRev: 1,
    });

    setAccountScope('account-b');
    expect(await getMoodboardOutboxPendingCount()).toBe(0);
    await drainMoodboardOutbox();
    expect(fetchJsonMock).not.toHaveBeenCalled();

    setAccountScope('account-a');
    expect(await getMoodboardOutboxPendingCount()).toBe(1);
  });

  it('vetoes a chat replay response after the account changes in flight', async () => {
    let resolveSend!: () => void;
    sendMessageMock.mockImplementation(() => new Promise<void>((resolve) => { resolveSend = resolve; }));
    setAccountScope('account-a');
    await enqueueChatMessage({ conversationId: 'conversation-a', clientMessageId: 'message-a', text: 'private A' });
    const reconciled = vi.fn();
    const draining = drainChatOutbox(reconciled);
    await vi.waitFor(() => expect(sendMessageMock).toHaveBeenCalled());

    setAccountScope('account-b');
    resolveSend();
    await draining;

    expect(reconciled).not.toHaveBeenCalled();
    expect(databaseFor('account-a').rows).toHaveLength(1);
    expect(databaseFor('account-b').rows).toHaveLength(0);
  });

  it('vetoes moodboard response reconciliation after the account changes in flight', async () => {
    let resolveFetch!: (response: { outcome: string; revision: number }) => void;
    fetchJsonMock.mockImplementation(() => new Promise((resolve) => { resolveFetch = resolve; }));
    setAccountScope('account-a');
    await enqueueMoodboardOperation({
      operationId: 'op-race', boardId: 'board-a', operation: 'board.rename',
      payload: { title: 'private A' }, baseRev: 1,
    });
    const draining = drainMoodboardOutbox();
    await vi.waitFor(() => expect(fetchJsonMock).toHaveBeenCalled());

    setAccountScope('account-b');
    resolveFetch({ outcome: 'applied', revision: 2 });
    await draining;

    expect(databaseFor('account-a').rows).toHaveLength(1);
    expect(databaseFor('account-b').rows).toHaveLength(0);
  });

  it('routes only generic entities through sync push and preserves specialized queues', async () => {
    setAccountScope('account-a');
    await enqueueChatMessage({ conversationId: 'conversation-a', clientMessageId: 'message-a', text: 'private A' });
    await enqueueMoodboardOperation({
      operationId: 'board-op-a', boardId: 'board-a', operation: 'board.rename',
      payload: { title: 'board A' }, baseRev: 1,
    });
    const rows = databaseFor('account-a').rows;
    rows.push({
      seq: 99, operation_id: 'generic-a', entity_type: 'listing_draft', entity_id: 'listing-a',
      operation: 'update', payload_json: '{}', base_rev: 1, state: 'pending', attempt_count: 0, last_error: null,
    });
    fetchJsonMock.mockResolvedValue({ status: 'applied', rev: 2 });

    await pushOutbox();

    expect(fetchJsonMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(fetchJsonMock.mock.calls[0][1].body)).entityType).toBe('listing_draft');
    expect(databaseFor('account-a').rows.map((row) => row.entity_type).sort()).toEqual(['chat_message', 'moodboard']);
  });

  it('releases a generic row for its original owner when a push resolves after switching accounts', async () => {
    setAccountScope('account-a');
    databaseFor('account-a').rows.push({
      seq: 99, operation_id: 'generic-race', entity_type: 'listing_draft', entity_id: 'listing-a',
      operation: 'update', payload_json: '{}', base_rev: 1, state: 'pending', attempt_count: 0, last_error: null,
    });
    let resolvePush!: (response: { status: string; rev: number }) => void;
    fetchJsonMock.mockImplementation(() => new Promise((resolve) => { resolvePush = resolve; }));
    const pushing = pushOutbox();
    await vi.waitFor(() => expect(fetchJsonMock).toHaveBeenCalled());

    setAccountScope('account-b');
    resolvePush({ status: 'applied', rev: 2 });
    await pushing;

    expect(databaseFor('account-a').rows[0].state).toBe('pending');
    expect(databaseFor('account-b').rows).toHaveLength(0);
  });
});
