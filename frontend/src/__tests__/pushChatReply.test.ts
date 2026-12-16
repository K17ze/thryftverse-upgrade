import { describe, expect, it, vi, beforeEach } from 'vitest';
import { ApiRequestError } from '../lib/apiClient';

/**
 * Item 4 — the notification Reply action's send grammar.
 *
 * sendPushChatReply must behave exactly like the chat composer's send: a
 * stable clientMessageId generated BEFORE the first attempt and reused on
 * every layer (optimistic row → API call → outbox), terminal refusals
 * settled as failed without an outbox row, and an unknown outcome durably
 * enqueued with the same id — never a fabricated success. The tap-side
 * routing (which action reaches this function, and the navigation
 * degradation) is locked in notificationForegroundSurfacing.test.tsx.
 */

const mocks = vi.hoisted(() => ({
  sendOnApi: vi.fn(),
  enqueue: vi.fn(),
  isOffline: vi.fn(),
  append: vi.fn(),
  patch: vi.fn(),
  currentUser: { id: 'user_1', username: 'tester' } as { id: string; username: string } | null,
}));

vi.mock('../services/chatApi', () => ({
  sendConversationMessageOnApi: mocks.sendOnApi,
}));

vi.mock('../services/chatOutbox', () => ({
  enqueueChatMessage: mocks.enqueue,
  isDeviceOffline: mocks.isOffline,
}));

vi.mock('../store/useStore', () => ({
  useStore: Object.assign(
    () => ({}),
    {
      getState: () => ({
        currentUser: mocks.currentUser,
        appendConversationMessage: mocks.append,
        patchConversationMessage: mocks.patch,
      }),
    },
  ),
}));

import { sendPushChatReply } from '../services/pushChatReply';

const CONVERSATION_ID = 'conv_1';

function firstCallArg(mock: ReturnType<typeof vi.fn>, index = 0): Record<string, unknown> {
  const call = mock.mock.calls[index];
  expect(call, `expected ${index} call(s) on the mock`).toBeTruthy();
  return call[0] as Record<string, unknown>;
}

describe('sendPushChatReply — the notification reply send grammar', () => {
  beforeEach(() => {
    mocks.sendOnApi.mockReset();
    mocks.enqueue.mockReset();
    mocks.isOffline.mockReset();
    mocks.append.mockReset();
    mocks.patch.mockReset();
    mocks.currentUser = { id: 'user_1', username: 'tester' };
    mocks.isOffline.mockResolvedValue(false);
    // The real enqueueChatMessage resolves (it self-guards on DB
    // availability); the mock must too — sendPushChatReply awaits it.
    mocks.enqueue.mockResolvedValue(undefined);
  });

  it('a confirmed reply appends an optimistic sending row, sends with a stable clientMessageId, and settles sent', async () => {
    mocks.sendOnApi.mockResolvedValue({
      id: 'srv_1',
      date: '2026-12-16T10:00:00.000Z',
      moderationState: undefined,
    });

    const outcome = await sendPushChatReply(CONVERSATION_ID, 'On my way!');

    expect(outcome).toBe('sent');

    // The optimistic row: 'me', text, sending, carrying the client id.
    // appendConversationMessage is called as (conversationId, message).
    expect(mocks.append).toHaveBeenCalledTimes(1);
    expect(mocks.append.mock.calls[0][0]).toBe(CONVERSATION_ID);
    const optimistic = mocks.append.mock.calls[0][1] as Record<string, unknown>;
    expect(optimistic.sender).toBe('me');
    expect(optimistic.text).toBe('On my way!');
    expect(optimistic.status).toBe('sending');
    const clientMessageId = optimistic.clientMessageId as string;
    expect(clientMessageId).toBeTruthy();

    // The API call carries the SAME clientMessageId — the idempotency anchor
    // every later layer reuses.
    expect(mocks.sendOnApi).toHaveBeenCalledTimes(1);
    const apiArgs = mocks.sendOnApi.mock.calls[0];
    expect(apiArgs[0]).toBe(CONVERSATION_ID);
    expect(apiArgs[1]).toBe('On my way!');
    expect(apiArgs[3]).toBe(clientMessageId);
    expect(apiArgs[5]).toBe('user_1');

    // The settlement adopts the server's id, time and verdict.
    const patchArgs = mocks.patch.mock.calls[0];
    expect(patchArgs[0]).toBe(CONVERSATION_ID);
    expect(patchArgs[1]).toEqual({ clientMessageId });
    expect(patchArgs[2]).toMatchObject({ id: 'srv_1', status: 'sent', readStatus: 'sent' });

    // A confirmed send leaves no outbox row behind.
    expect(mocks.enqueue).not.toHaveBeenCalled();
  });

  it('a terminal refusal (400 scam block) fails the row and queues nothing', async () => {
    mocks.sendOnApi.mockRejectedValue(new ApiRequestError('blocked', 400));

    const outcome = await sendPushChatReply(CONVERSATION_ID, 'free money click');

    expect(outcome).toBe('failed');
    expect(mocks.patch).toHaveBeenCalledWith(
      CONVERSATION_ID,
      { clientMessageId: expect.any(String) },
      { status: 'failed' },
    );
    // Retrying a scam block can never succeed — no outbox row, no retry.
    expect(mocks.enqueue).not.toHaveBeenCalled();
  });

  it('a terminal refusal (403 membership loss) fails the row and queues nothing', async () => {
    mocks.sendOnApi.mockRejectedValue(new ApiRequestError('forbidden', 403));

    const outcome = await sendPushChatReply(CONVERSATION_ID, 'hello?');

    expect(outcome).toBe('failed');
    expect(mocks.enqueue).not.toHaveBeenCalled();
  });

  it('a dropped response is an unknown outcome: enqueued with the same clientMessageId, never a success', async () => {
    mocks.sendOnApi.mockRejectedValue(new Error('Network request failed'));

    const outcome = await sendPushChatReply(CONVERSATION_ID, 'on my way');

    expect(outcome).toBe('reconciling');

    // The durable row and the API attempt share ONE clientMessageId — the
    // drain replays it and the server deduplicates instead of doubling.
    const enqueued = firstCallArg(mocks.enqueue);
    expect(enqueued.conversationId).toBe(CONVERSATION_ID);
    expect(enqueued.text).toBe('on my way');
    const apiClientId = mocks.sendOnApi.mock.calls[0][3];
    expect(enqueued.clientMessageId).toBe(apiClientId);

    // The row's status names what the device knows — not 'sent'.
    expect(mocks.patch).toHaveBeenCalledWith(
      CONVERSATION_ID,
      { clientMessageId: apiClientId },
      { status: 'reconciling' },
    );
  });

  it('a send that failed while offline is durably queued, not reconciling', async () => {
    mocks.isOffline.mockResolvedValue(true);
    mocks.sendOnApi.mockRejectedValue(new ApiRequestError('offline', undefined));

    const outcome = await sendPushChatReply(CONVERSATION_ID, 'reply text');

    expect(outcome).toBe('queued');
    expect(mocks.enqueue).toHaveBeenCalledTimes(1);
    expect(mocks.patch).toHaveBeenCalledWith(
      CONVERSATION_ID,
      { clientMessageId: expect.any(String) },
      { status: 'queued' },
    );
  });

  it('a server 5xx is an unknown outcome, not a terminal failure', async () => {
    mocks.sendOnApi.mockRejectedValue(new ApiRequestError('gateway', 502));

    const outcome = await sendPushChatReply(CONVERSATION_ID, 'retry me');

    expect(outcome).toBe('reconciling');
    expect(mocks.enqueue).toHaveBeenCalledTimes(1);
  });

  it('never sends on an empty or blank text — nothing is attempted and nothing claimed', async () => {
    const outcome = await sendPushChatReply(CONVERSATION_ID, '   ');

    expect(outcome).toBe('failed');
    expect(mocks.append).not.toHaveBeenCalled();
    expect(mocks.sendOnApi).not.toHaveBeenCalled();
    expect(mocks.enqueue).not.toHaveBeenCalled();
    expect(mocks.patch).not.toHaveBeenCalled();
  });
});