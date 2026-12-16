/**
 * useConversationMessages — chat sync request-ordering guards + open
 * head-sync + terminal send rejections.
 *
 * Ordering contracts under test:
 *   1. syncRequestIdRef + conversationEpochRef: a head-sync response that
 *      resolves after a newer sync started — or after the conversation
 *      switched — is dropped entirely (no store write, no cursor writes,
 *      no loading/error bookkeeping).
 *   2. olderPageRequestIdRef + conversationEpochRef: an older-history page
 *      fetch that resolves after the conversation switched can never
 *      prepend the previous thread's messages into the new one.
 *
 * The same screen instance can be re-paramed with a different
 * conversationId (navigate/deep-link), which is the case the epoch covers
 * that a plain request id cannot.
 *
 * Open head-sync contract: the hook fetches the thread head on mount and
 * on every conversation switch WITHOUT a manual trigger — the inbox
 * hydrates conversations with an empty message list, so this initial
 * fetch is what makes the open flow truthful (no false empty state,
 * pagination cursors seeded, syncError retry reachable).
 *
 * Terminal-rejection contract: a 400 (scam block) or 403 (recipient
 * block / membership loss) on a voice or media send fails the bubble
 * visibly and is NEVER queued to the durable outbox — retrying can never
 * succeed, so 'reconciling' would promise an impossible delivery. An
 * unknown-outcome (network drop) still reconciles + queues (control).
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useConversationMessages } from './useConversationMessages';
import { ApiRequestError } from '../../lib/apiClient';
import { localDayKey } from '../../utils/dateFormat';
import type { Message } from './types';

// ── House renderHook with props (mirrors hooks/useDebouncedValue.test.ts) ──
function renderHook<TProps, TResult>(
  render: (props: TProps) => TResult,
  initialProps: TProps,
) {
  const result = { current: undefined as unknown as TResult };

  function TestComponent({ hookProps }: { hookProps: TProps }) {
    result.current = render(hookProps);
    return null;
  }

  let testRenderer: TestRenderer.ReactTestRenderer;
  act(() => {
    testRenderer = TestRenderer.create(
      React.createElement(TestComponent, { hookProps: initialProps }),
    );
  });

  return {
    result,
    rerender: (newProps: TProps) => {
      act(() => {
        testRenderer.update(
          React.createElement(TestComponent, { hookProps: newProps }),
        );
      });
    },
    unmount: () => {
      act(() => {
        testRenderer.unmount();
      });
    },
  };
}

// ── Module mocks ────────────────────────────────────────────────────

const storeState = vi.hoisted(() => ({
  conversations: [] as unknown[],
}));
vi.mock('../../store/useStore', () => {
  const useStore: any = () => ({});
  useStore.getState = () => ({
    ...storeState,
    patchConversationMessage: vi.fn(),
    removeConversationMessage: vi.fn(),
  });
  useStore.setState = vi.fn();
  return { useStore };
});

const fetchMessagesMock = vi.hoisted(() => vi.fn());
const sendMessageMock = vi.hoisted(() => vi.fn());
const uploadMediaMock = vi.hoisted(() => vi.fn());
const enqueueMock = vi.hoisted(() => vi.fn());
const removeOutboxMock = vi.hoisted(() => vi.fn());
// The send-failure classifier asks chatOutbox.isDeviceOffline() to tell an
// offline send ('queued') from a genuinely unknown outcome ('reconciling').
// Default: online, matching the pre-queued-state behaviour every existing
// case asserts.
const isDeviceOfflineMock = vi.hoisted(() => vi.fn());
vi.mock('../../services/chatApi', () => ({
  fetchConversationMessagesFromApi: (...args: unknown[]) =>
    fetchMessagesMock(...args),
  sendConversationMessageOnApi: (...args: unknown[]) =>
    sendMessageMock(...args),
  editConversationMessageOnApi: vi.fn(async () => ({})),
  deleteConversationMessageOnApi: vi.fn(async () => ({})),
  saveMessageInChatOnApi: vi.fn(async () => ({})),
  unsaveMessageInChatOnApi: vi.fn(async () => ({})),
  markConversationReadBatchOnApi: vi.fn(async () => ({})),
  mapApiMessageToConversationMessage: (p: Record<string, unknown>) => ({
    id: p.id,
    sender: 'other',
    senderId: p.senderUserId ?? 'other',
    text: p.body ?? '',
    timestamp: p.createdAt ?? '',
    date: p.createdAt ?? '',
    type: 'text',
  }),
}));

vi.mock('../../services/mediaUpload', () => ({
  uploadMedia: (...args: unknown[]) => uploadMediaMock(...args),
}));
vi.mock('../../services/chatOutbox', () => ({
  enqueueChatMessage: (...args: unknown[]) => enqueueMock(...args),
  drainChatOutbox: vi.fn(async () => undefined),
  removeChatOutboxEntry: (...args: unknown[]) => removeOutboxMock(...args),
  isDeviceOffline: (...args: unknown[]) => isDeviceOfflineMock(...args),
}));

// The reaction handler is captured so a test can fire realtime reaction
// events at the mounted hook — the who-reacted view renders from the
// reactor set this handler maintains.
const reactionHandlers = vi.hoisted(() => ({
  current: null as null | ((event: {
    messageId: string;
    emoji: string;
    userId: string;
    action: 'added' | 'removed';
  }) => void),
}));

vi.mock('../../services/realtimeClient', () => ({
  useChatMessageEvent: vi.fn(),
  useChatMessageDeletedEvent: vi.fn(),
  useChatMessageEditedEvent: vi.fn(),
  useChatMessageSaveEvent: vi.fn(),
  useChatReactionEvent: (_conversationId: unknown, handler: unknown) => {
    reactionHandlers.current = handler as typeof reactionHandlers.current;
  },
  useChatReadReceiptEvent: vi.fn(),
  useChatPollVotedEvent: vi.fn(),
  realtimePayloadToMessage: (p: unknown) => p,
  chatConversationTopic: (id: string) => `chat.conversation:${id}`,
}));

vi.mock('../../platform/realtime', () => ({
  useRealtimeResnapshot: () => false,
}));

vi.mock('../../lib/pushPermission', () => ({
  requestPushPermissionWithSoftAsk: vi.fn(async () => undefined),
}));

vi.mock('../../lib/apiClient', () => ({
  ApiRequestError: class ApiRequestError extends Error {
    status?: number;
    details?: unknown;
  },
  // The real parser reads the refusal code off the response body the error
  // carries; the stub does the same so code-aware terminal branches
  // (BLOCKED_BY_RECIPIENT, MESSAGING_NOT_ALLOWED) are testable.
  parseApiError: (err: unknown) => ({
    message: 'error',
    code: (err as { details?: { code?: string } } | undefined)?.details?.code ?? null,
  }),
}));

vi.mock('../../utils/media', () => ({ isVideoUri: () => false }));
vi.mock('../../utils/chatScrollAnchor', () => ({
  shouldAutoScrollOnIncomingMessage: () => false,
}));

let stableIdCounter = 0;
vi.mock('../../utils/createStableId', () => ({
  makeStableId: () => `stable-${++stableIdCounter}`,
  createStableId: () => `stable-${++stableIdCounter}`,
}));

vi.mock('../../utils/chatSenderName', () => ({
  describeChatSenderName: () => 'sender',
}));

vi.mock('../../i18n', () => ({ t: (key: string) => key }));
vi.mock('../../i18n/i18n', () => ({
  namespaceT: () => (key: string) => key,
}));

// ── Fixtures ────────────────────────────────────────────────────────

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

type Options = Parameters<typeof useConversationMessages>[0];

function makeOptions(overrides: Partial<Options> = {}): Options {
  return {
    conversationId: 'conv-1',
    hydratedMessages: [] as Message[],
    formatFromFiat: (amount: number) => `£${amount}`,
    show: vi.fn(),
    haptic: {
      light: vi.fn(),
      medium: vi.fn(),
      success: vi.fn(),
      selection: vi.fn(),
    },
    onOfferSent: vi.fn(),
    clearComposerState: vi.fn(async () => undefined),
    navigation: { setParams: vi.fn(), navigate: vi.fn() },
    isGroup: false,
    conversationUnread: false,
    markConversationRead: vi.fn(),
    appendConversationMessage: vi.fn(),
    replaceConversationMessages: vi.fn(),
    currentUser: { id: 'me', username: 'me' },
    ...overrides,
  } as Options;
}

function apiPage(overrides: Record<string, unknown> = {}) {
  return {
    messages: [
      {
        id: 'srv-1',
        body: 'hello',
        senderUserId: 'them',
        senderType: 'user',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    oldestCursor: 'cur-1',
    newestCursor: 'cur-n',
    hasMore: true,
    ...overrides,
  };
}

function makeApiError(status: number, code?: string) {
  const err = new ApiRequestError('rejected');
  err.status = status;
  if (code !== undefined) err.details = { code };
  return err;
}

const voiceDraft = {
  uri: 'file:///voice.m4a',
  fileName: 'voice.m4a',
  contentType: 'audio/m4a',
  durationMs: 1200,
  sizeBytes: 2048,
};

beforeEach(() => {
  vi.clearAllMocks();
  fetchMessagesMock.mockReset();
  sendMessageMock.mockReset();
  sendMessageMock.mockResolvedValue({ id: 'srv-sent' });
  uploadMediaMock.mockReset();
  // Presign→PUT→finalize resolves to a canonical remote URL derived from
  // the local file name, mirroring the real upload contract.
  uploadMediaMock.mockImplementation(async (uri: string) => ({
    publicUrl: `https://cdn.example/${String(uri).split('/').pop()}`,
  }));
  enqueueMock.mockReset();
  enqueueMock.mockResolvedValue(undefined);
  removeOutboxMock.mockReset();
  removeOutboxMock.mockResolvedValue(undefined);
  isDeviceOfflineMock.mockReset();
  isDeviceOfflineMock.mockResolvedValue(false);
  stableIdCounter = 0;
});

describe('useConversationMessages sync ordering', () => {
  it('drops a head-sync response that resolves after the conversation switched', async () => {
    const pending = deferred<ReturnType<typeof apiPage>>();
    fetchMessagesMock.mockImplementationOnce(() => pending.promise);

    const options = makeOptions();
    const { result, rerender } = renderHook(
      (props: Options) => useConversationMessages(props),
      options,
    );

    // The mount head-sync for conv-1 starts and stays in flight.
    await act(async () => {});
    expect(fetchMessagesMock).toHaveBeenCalledWith('conv-1');
    expect(result.current.isSyncing).toBe(true);

    // The same screen instance is re-paramed to conv-2 before the
    // conv-1 response lands. The switch epoch-bumps and conv-2's own
    // mount head-sync starts (kept in flight too).
    const conv2Sync = deferred<ReturnType<typeof apiPage>>();
    fetchMessagesMock.mockImplementationOnce(() => conv2Sync.promise);
    const options2 = makeOptions({ conversationId: 'conv-2' });
    rerender(options2);
    await act(async () => {});
    expect(fetchMessagesMock).toHaveBeenLastCalledWith('conv-2');

    await act(async () => {
      pending.resolve(apiPage());
    });

    // The stale conv-1 response must not write conv-1's store, and its
    // completion must not clear the spinner owned by conv-2's in-flight
    // sync (nor flip its error flag).
    expect(options.replaceConversationMessages).not.toHaveBeenCalled();
    expect(result.current.isSyncing).toBe(true);
    expect(result.current.syncError).toBe(false);

    // conv-2's own sync still lands normally.
    await act(async () => {
      conv2Sync.resolve(apiPage());
    });
    expect(options2.replaceConversationMessages).toHaveBeenCalledTimes(1);
    expect(result.current.isSyncing).toBe(false);
    expect(result.current.syncError).toBe(false);
  });

  it('drops an older-page response that resolves after the conversation switched', async () => {
    // The mount head-sync for conv-1 populates oldestCursor/hasMoreOlder.
    const headSync = deferred<ReturnType<typeof apiPage>>();
    fetchMessagesMock.mockImplementationOnce(() => headSync.promise);

    const options = makeOptions();
    const { result, rerender } = renderHook(
      (props: Options) => useConversationMessages(props),
      options,
    );

    await act(async () => {
      headSync.resolve(apiPage());
    });
    expect(options.replaceConversationMessages).toHaveBeenCalledTimes(1);

    // Scroll-up pagination for conv-1 starts and stays in flight.
    const olderPage = deferred<ReturnType<typeof apiPage>>();
    fetchMessagesMock.mockImplementationOnce(() => olderPage.promise);
    await act(async () => {
      void result.current.loadOlderMessages();
    });
    expect(fetchMessagesMock).toHaveBeenLastCalledWith('conv-1', {
      before: 'cur-1',
    });
    expect(result.current.isLoadingOlder).toBe(true);

    // Conversation switches while the page fetch is in flight; conv-2's
    // mount head-sync stays in flight (never resolved in this test).
    const conv2Sync = deferred<ReturnType<typeof apiPage>>();
    fetchMessagesMock.mockImplementationOnce(() => conv2Sync.promise);
    rerender(makeOptions({ conversationId: 'conv-2' }));
    expect(result.current.isLoadingOlder).toBe(false);

    await act(async () => {
      olderPage.resolve(
        apiPage({
          messages: [
            {
              id: 'srv-0',
              body: 'older conv-1 message',
              senderUserId: 'them',
              senderType: 'user',
              createdAt: '2025-12-31T00:00:00.000Z',
            },
          ],
          oldestCursor: 'cur-0',
        }),
      );
    });

    // conv-1's older page must never prepend into conv-2's list.
    expect(result.current.messages).toHaveLength(0);
    expect(result.current.isLoadingOlder).toBe(false);
  });

  it('still applies an older page for the same conversation (control)', async () => {
    const headSync = deferred<ReturnType<typeof apiPage>>();
    fetchMessagesMock.mockImplementationOnce(() => headSync.promise);

    const options = makeOptions();
    const { result } = renderHook(
      (props: Options) => useConversationMessages(props),
      options,
    );

    await act(async () => {
      headSync.resolve(apiPage());
    });

    const olderPage = deferred<ReturnType<typeof apiPage>>();
    fetchMessagesMock.mockImplementationOnce(() => olderPage.promise);
    await act(async () => {
      void result.current.loadOlderMessages();
    });
    await act(async () => {
      olderPage.resolve(
        apiPage({
          messages: [
            {
              id: 'srv-0',
              body: 'older message',
              senderUserId: 'them',
              senderType: 'user',
              createdAt: '2025-12-31T00:00:00.000Z',
            },
          ],
          oldestCursor: 'cur-0',
        }),
      );
    });

    expect(result.current.messages).toHaveLength(1);
    expect(result.current.messages[0]?.id).toBe('srv-0');
    expect(result.current.isLoadingOlder).toBe(false);
    expect(result.current.olderHistoryError).toBe(false);
  });

  it('does not re-read a history page that already failed while the reader scrolls', async () => {
    const headSync = deferred<ReturnType<typeof apiPage>>();
    fetchMessagesMock.mockImplementationOnce(() => headSync.promise);

    const options = makeOptions();
    const { result } = renderHook(
      (props: Options) => useConversationMessages(props),
      options,
    );

    await act(async () => {
      headSync.resolve(apiPage());
    });

    fetchMessagesMock.mockImplementationOnce(() => Promise.reject(new Error('offline')));
    await act(async () => {
      void result.current.loadOlderMessages();
    });

    // The thread the reader has stays on screen and stays true; what failed is
    // one page, and it is stated as one page where they ran out of history.
    expect(result.current.olderHistoryError).toBe(true);
    expect(result.current.messages).toHaveLength(0);
    expect(result.current.isLoadingOlder).toBe(false);
    // The cursor is held, not advanced: the retry asks for the same page.
    expect(result.current.hasMoreOlder).toBe(true);

    // The near-top scroll handler fires on every scroll event in that region.
    // Without the cursor guard a dropped connection turns reading a thread into
    // a request loop.
    const callsAfterFailure = fetchMessagesMock.mock.calls.length;
    await act(async () => {
      void result.current.loadOlderMessages();
      void result.current.loadOlderMessages();
    });
    expect(fetchMessagesMock.mock.calls.length).toBe(callsAfterFailure);

    // The row's retry is the deliberate ask, and it re-reads the same cursor.
    const olderPage = deferred<ReturnType<typeof apiPage>>();
    fetchMessagesMock.mockImplementationOnce(() => olderPage.promise);
    await act(async () => {
      void result.current.retryOlderMessages();
    });
    expect(fetchMessagesMock).toHaveBeenLastCalledWith('conv-1', { before: 'cur-1' });

    await act(async () => {
      olderPage.resolve(
        apiPage({
          messages: [
            {
              id: 'srv-0',
              body: 'older message',
              senderUserId: 'them',
              senderType: 'user',
              createdAt: '2025-12-31T00:00:00.000Z',
            },
          ],
          oldestCursor: 'cur-0',
        }),
      );
    });

    expect(result.current.messages[0]?.id).toBe('srv-0');
    expect(result.current.olderHistoryError).toBe(false);
  });
});

describe('useConversationMessages open head-sync', () => {
  it('fetches the thread head on mount and on conversation switch without a manual trigger', async () => {
    fetchMessagesMock.mockResolvedValue(apiPage());

    const options = makeOptions();
    const { result, rerender } = renderHook(
      (props: Options) => useConversationMessages(props),
      options,
    );

    // Mount alone seeds the list, cursors and loading bookkeeping — the
    // inbox hydrates conversations with an empty message list, so this
    // initial fetch is the only thing standing between a cold open and a
    // false "Start the conversation" empty state.
    await act(async () => {});
    expect(fetchMessagesMock).toHaveBeenCalledTimes(1);
    expect(fetchMessagesMock).toHaveBeenCalledWith('conv-1');
    expect(options.replaceConversationMessages).toHaveBeenCalledTimes(1);
    expect(result.current.isSyncing).toBe(false);
    expect(result.current.syncError).toBe(false);

    const options2 = makeOptions({ conversationId: 'conv-2' });
    rerender(options2);
    await act(async () => {});
    expect(fetchMessagesMock).toHaveBeenCalledTimes(2);
    expect(fetchMessagesMock).toHaveBeenLastCalledWith('conv-2');
    expect(options2.replaceConversationMessages).toHaveBeenCalledTimes(1);
    // The previous thread's store writer is never touched again.
    expect(options.replaceConversationMessages).toHaveBeenCalledTimes(1);
  });

  it('surfaces syncError on a failed open head-sync so the retry state is reachable', async () => {
    fetchMessagesMock.mockRejectedValue(new Error('network down'));

    const options = makeOptions();
    const { result } = renderHook(
      (props: Options) => useConversationMessages(props),
      options,
    );

    await act(async () => {});
    expect(result.current.syncError).toBe(true);
    expect(result.current.isSyncing).toBe(false);
    expect(result.current.messages).toHaveLength(0);
  });
});

describe('useConversationMessages terminal send rejections', () => {
  it('fails a text send terminally on a privacy refusal (403 MESSAGING_NOT_ALLOWED) — no reconciling, no outbox', async () => {
    fetchMessagesMock.mockResolvedValue(apiPage({ messages: [] }));
    const options = makeOptions();
    const { result } = renderHook(
      (props: Options) => useConversationMessages(props),
      options,
    );
    await act(async () => {});

    // The recipient tightened "Who can message me" — the send is refused
    // with a distinct code. Terminal like a block: never reconciling, never
    // outbox-queued (a retry can never succeed), and the toast names the
    // privacy refusal instead of a closed conversation.
    sendMessageMock.mockRejectedValueOnce(makeApiError(403, 'MESSAGING_NOT_ALLOWED'));
    act(() => {
      result.current.sendMessage('hello', null, vi.fn(), vi.fn());
    });
    await act(async () => {});

    const outgoing = result.current.messages.find((m) => m.text === 'hello');
    expect(outgoing?.status).toBe('failed');
    expect(enqueueMock).not.toHaveBeenCalled();
    // The suite stubs translation as identity, so the key is what arrives.
    expect(options.show).toHaveBeenCalledWith(
      'outcomes.messagingNotAllowed',
      'error',
    );
  });

  it('fails a voice send terminally on 403 — no reconciling, no outbox', async () => {
    fetchMessagesMock.mockResolvedValue(apiPage({ messages: [] }));
    const options = makeOptions();
    const { result } = renderHook(
      (props: Options) => useConversationMessages(props),
      options,
    );
    await act(async () => {});

    sendMessageMock.mockRejectedValueOnce(makeApiError(403));
    await act(async () => {
      await result.current.handleSendVoice(voiceDraft);
    });
    // The send is fire-and-forget after the upload — flush its catch.
    await act(async () => {});

    const voice = result.current.messages.find((m) => m.type === 'voice');
    expect(voice?.status).toBe('failed');
    expect(voice?.uploadStatus).toBe('sent');
    expect(voice?.voiceUri).toBe('https://cdn.example/voice.m4a');
    expect(enqueueMock).not.toHaveBeenCalled();
    // The hook asks for the shipped localised outcome; this suite stubs translation as identity,
    // so the key is what arrives. What matters here is that the send failed terminally with no outbox.
    expect(options.show).toHaveBeenCalledWith(
      'outcomes.cannotSend',
      'error',
    );
  });

  it('fails a voice send terminally on 400 (scam block) — no outbox', async () => {
    fetchMessagesMock.mockResolvedValue(apiPage({ messages: [] }));
    const options = makeOptions();
    const { result } = renderHook(
      (props: Options) => useConversationMessages(props),
      options,
    );
    await act(async () => {});

    sendMessageMock.mockRejectedValueOnce(makeApiError(400));
    await act(async () => {
      await result.current.handleSendVoice(voiceDraft);
    });
    await act(async () => {});

    const voice = result.current.messages.find((m) => m.type === 'voice');
    expect(voice?.status).toBe('failed');
    expect(enqueueMock).not.toHaveBeenCalled();
    expect(options.show).toHaveBeenCalledWith(
      'safety.scamBlockToast',
      'error',
    );
  });

  it('fails an image send terminally on 403 — no reconciling, no outbox', async () => {
    fetchMessagesMock.mockResolvedValue(apiPage({ messages: [] }));
    const options = makeOptions();
    const { result } = renderHook(
      (props: Options) => useConversationMessages(props),
      options,
    );
    await act(async () => {});

    sendMessageMock.mockRejectedValueOnce(makeApiError(403));
    await act(async () => {
      result.current.handleSendPendingAttachments(
        '',
        [{ uri: 'file:///photo.jpg', mediaType: 'image' }],
        vi.fn(),
      );
    });
    await act(async () => {});

    const media = result.current.messages.find((m) => m.type === 'media');
    expect(media?.status).toBe('failed');
    expect(media?.uploadStatus).toBe('sent');
    expect(media?.mediaUri).toBe('https://cdn.example/photo.jpg');
    expect(enqueueMock).not.toHaveBeenCalled();
    // The hook asks for the shipped localised outcome; this suite stubs translation as identity,
    // so the key is what arrives. What matters here is that the send failed terminally with no outbox.
    expect(options.show).toHaveBeenCalledWith(
      'outcomes.cannotSend',
      'error',
    );
  });

  it('keeps an unknown-outcome voice send reconciling and queues it to the outbox (control)', async () => {
    fetchMessagesMock.mockResolvedValue(apiPage({ messages: [] }));
    const options = makeOptions();
    const { result } = renderHook(
      (props: Options) => useConversationMessages(props),
      options,
    );
    await act(async () => {});

    // A dropped response is NOT a terminal rejection — the server may
    // have accepted the message. Reconcile + durable idempotent replay.
    sendMessageMock.mockRejectedValueOnce(new Error('network dropped'));
    await act(async () => {
      await result.current.handleSendVoice(voiceDraft);
    });
    await act(async () => {});

    const voice = result.current.messages.find((m) => m.type === 'voice');
    expect(voice?.status).toBe('reconciling');
    expect(voice?.voiceUri).toBe('https://cdn.example/voice.m4a');
    expect(enqueueMock).toHaveBeenCalledTimes(1);
    expect(enqueueMock).toHaveBeenCalledWith(
      expect.objectContaining({
        conversationId: 'conv-1',
        metadata: expect.objectContaining({
          type: 'voice',
          mediaUri: 'https://cdn.example/voice.m4a',
        }),
      }),
    );
  });

  it('labels an offline send queued — waiting for connection, not confirming delivery', async () => {
    fetchMessagesMock.mockResolvedValue(apiPage({ messages: [] }));
    const options = makeOptions();
    const { result } = renderHook(
      (props: Options) => useConversationMessages(props),
      options,
    );
    await act(async () => {});

    // The device is disconnected: the send never left (or its reply was
    // lost to the dropped link). "Confirming delivery" about a message
    // that was never sent is a fabricated claim — the honest pending
    // state is 'queued', and the durable outbox still carries the replay.
    isDeviceOfflineMock.mockResolvedValue(true);
    sendMessageMock.mockRejectedValueOnce(new Error('Network request failed'));
    await act(async () => {
      result.current.sendMessage('hello offline', null, vi.fn(), vi.fn());
    });
    await act(async () => {});

    const outgoing = result.current.messages.find((m) => m.text === 'hello offline');
    expect(outgoing?.status).toBe('queued');
    expect(enqueueMock).toHaveBeenCalledTimes(1);
    expect(enqueueMock).toHaveBeenCalledWith(
      expect.objectContaining({
        conversationId: 'conv-1',
        clientMessageId: outgoing!.clientMessageId,
        text: 'hello offline',
      }),
    );
  });

  it('clears the durable outbox row when a retried send succeeds', async () => {
    fetchMessagesMock.mockResolvedValue(apiPage({ messages: [] }));
    const options = makeOptions();
    const { result } = renderHook(
      (props: Options) => useConversationMessages(props),
      options,
    );
    await act(async () => {});

    // The send's response dropped while online: the bubble is pending and
    // the row is in the durable outbox. (The drain settling that row to
    // 'failed' after exhausted retries is chatOutbox's contract, pinned in
    // chatOutboxDrainTruth — what the hook owns is the retry's end.)
    sendMessageMock.mockRejectedValueOnce(new Error('network dropped'));
    act(() => {
      result.current.sendMessage('retry me', null, vi.fn(), vi.fn());
    });
    await act(async () => {});

    const pending = result.current.messages.find((m) => m.text === 'retry me');
    expect(pending?.status).toBe('reconciling');
    expect(enqueueMock).toHaveBeenCalledTimes(1);

    // The retry re-sends with the SAME clientMessageId and wins.
    await act(async () => {
      result.current.handleRetrySendMessage(pending!.id);
    });
    await act(async () => {});

    const retried = result.current.messages.find((m) => m.text === 'retry me');
    expect(retried?.status).toBe('sent');
    // The row that carried the pending send must not survive the win —
    // the operation id IS the clientMessageId the retry reuses.
    expect(removeOutboxMock).toHaveBeenCalledWith(pending!.clientMessageId);
  });
});

describe('useConversationMessages optimistic timestamps', () => {
  it('stamps `date` on optimistic sends so bubbles render time/separators before resync', async () => {
    fetchMessagesMock.mockResolvedValue(apiPage({ messages: [] }));
    const options = makeOptions();
    const { result } = renderHook(
      (props: Options) => useConversationMessages(props),
      options,
    );
    await act(async () => {});

    act(() => {
      result.current.sendMessage('hello', null, vi.fn(), vi.fn());
    });
    await act(async () => {});

    const outgoing = result.current.messages.find((m) => m.text === 'hello');
    // `date` is the alias every renderer/separator path reads — it must be
    // present and ISO-parseable from the moment the bubble is optimistic.
    expect(outgoing?.date).toBeTruthy();
    expect(outgoing?.date).toBe(outgoing?.timestamp);
    expect(Number.isNaN(Date.parse(outgoing!.date!))).toBe(false);
  });

  it('stamps `date` on optimistic media and voice sends', async () => {
    fetchMessagesMock.mockResolvedValue(apiPage({ messages: [] }));
    const options = makeOptions();
    const { result } = renderHook(
      (props: Options) => useConversationMessages(props),
      options,
    );
    await act(async () => {});

    act(() => {
      result.current.handleSendPendingAttachments(
        'cap',
        [{ uri: 'file:///photo.jpg', mediaType: 'image' }],
        vi.fn(),
      );
    });
    await act(async () => {
      await result.current.handleSendVoice(voiceDraft);
    });

    const media = result.current.messages.find((m) => m.type === 'media');
    const voice = result.current.messages.find((m) => m.type === 'voice');
    expect(media?.date).toBeTruthy();
    expect(voice?.date).toBeTruthy();
  });
});

describe('useConversationMessages typed retry dispatch', () => {
  it('retries a failed media send as media — never as caption-only text', async () => {
    fetchMessagesMock.mockResolvedValue(apiPage({ messages: [] }));
    const options = makeOptions();
    const { result } = renderHook(
      (props: Options) => useConversationMessages(props),
      options,
    );
    await act(async () => {});

    // First send dies terminally AFTER upload — status 'failed',
    // uploadStatus 'sent', canonical mediaUri on the row.
    sendMessageMock.mockRejectedValueOnce(makeApiError(403));
    await act(async () => {
      result.current.handleSendPendingAttachments(
        'see this',
        [{ uri: 'file:///photo.jpg', mediaType: 'image' }],
        vi.fn(),
      );
    });
    await act(async () => {});

    const media = result.current.messages.find((m) => m.type === 'media');
    expect(media?.status).toBe('failed');
    const callsBefore = sendMessageMock.mock.calls.length;

    await act(async () => {
      result.current.handleRetrySendMessage(media!.id);
    });
    await act(async () => {});

    // The retry must re-enter the media send path with the SAME
    // clientMessageId and the canonical URL — not a bare text send of
    // the caption (which would silently drop the photo).
    const retryCall = sendMessageMock.mock.calls[callsBefore];
    expect(retryCall).toBeTruthy();
    expect(retryCall![4]).toEqual(
      expect.objectContaining({ type: 'image', mediaUri: 'https://cdn.example/photo.jpg' }),
    );
    expect(retryCall![3]).toBe(media!.clientMessageId);
  });

  it('retries a failed voice send through the voice path instead of no-oping', async () => {
    fetchMessagesMock.mockResolvedValue(apiPage({ messages: [] }));
    const options = makeOptions();
    const { result } = renderHook(
      (props: Options) => useConversationMessages(props),
      options,
    );
    await act(async () => {});

    sendMessageMock.mockRejectedValueOnce(makeApiError(403));
    await act(async () => {
      await result.current.handleSendVoice(voiceDraft);
    });
    await act(async () => {});

    const voice = result.current.messages.find((m) => m.type === 'voice');
    expect(voice?.status).toBe('failed');
    const callsBefore = sendMessageMock.mock.calls.length;

    await act(async () => {
      result.current.handleRetrySendMessage(voice!.id);
    });
    await act(async () => {});

    // Voice rows carry no `text` — the old text-only retry guard returned
    // without sending anything. The retry must reach the API as a voice
    // message reusing the canonical URL and clientMessageId.
    const retryCall = sendMessageMock.mock.calls[callsBefore];
    expect(retryCall).toBeTruthy();
    expect(retryCall![4]).toEqual(
      expect.objectContaining({ type: 'voice', mediaUri: 'https://cdn.example/voice.m4a' }),
    );
    expect(retryCall![3]).toBe(voice!.clientMessageId);
  });

  it('retries a failed document send through the document path', async () => {
    fetchMessagesMock.mockResolvedValue(apiPage({ messages: [] }));
    const options = makeOptions();
    const { result } = renderHook(
      (props: Options) => useConversationMessages(props),
      options,
    );
    await act(async () => {});

    sendMessageMock.mockRejectedValueOnce(makeApiError(403));
    await act(async () => {
      result.current.handleSendPendingDocument(
        'the signed lease',
        { uri: 'file:///doc.pdf', name: 'lease.pdf', mimeType: 'application/pdf' },
        vi.fn(),
      );
    });
    await act(async () => {});

    const doc = result.current.messages.find((m) => m.type === 'document');
    expect(doc?.status).toBe('failed');
    const callsBefore = sendMessageMock.mock.calls.length;

    await act(async () => {
      result.current.handleRetrySendMessage(doc!.id);
    });
    await act(async () => {});

    const retryCall = sendMessageMock.mock.calls[callsBefore];
    expect(retryCall).toBeTruthy();
    expect(retryCall![4]).toEqual(
      expect.objectContaining({ type: 'document' }),
    );
    expect(retryCall![3]).toBe(doc!.clientMessageId);
  });
});

describe('useConversationMessages listing share lifecycle', () => {
  const listing = {
    id: 'listing-1',
    title: 'Vintage jacket',
    price: 42,
  };

  it('fails a listing share terminally on 403 — no reconciling, no outbox', async () => {
    fetchMessagesMock.mockResolvedValue(apiPage({ messages: [] }));
    const options = makeOptions();
    const { result } = renderHook(
      (props: Options) => useConversationMessages(props),
      options,
    );
    await act(async () => {});

    sendMessageMock.mockRejectedValueOnce(makeApiError(403));
    await act(async () => {
      result.current.sendListingShare(listing);
    });
    await act(async () => {});

    const share = result.current.messages.find((m) => m.type === 'listing_share');
    expect(share?.status).toBe('failed');
    expect(enqueueMock).not.toHaveBeenCalled();
  });

  it('reconciles + queues an unknown-outcome listing share to the outbox', async () => {
    fetchMessagesMock.mockResolvedValue(apiPage({ messages: [] }));
    const options = makeOptions();
    const { result } = renderHook(
      (props: Options) => useConversationMessages(props),
      options,
    );
    await act(async () => {});

    sendMessageMock.mockRejectedValueOnce(new Error('network dropped'));
    await act(async () => {
      result.current.sendListingShare(listing);
    });
    await act(async () => {});

    const share = result.current.messages.find((m) => m.type === 'listing_share');
    expect(share?.status).toBe('reconciling');
    // The listingShare snapshot must ride the durable payload so the drain
    // replays the card, not a bare text row.
    expect(enqueueMock).toHaveBeenCalledWith(
      expect.objectContaining({
        conversationId: 'conv-1',
        clientMessageId: share!.clientMessageId,
        metadata: { listingShare: { listingId: 'listing-1' } },
      }),
    );
  });
});

describe('useConversationMessages staged media batch', () => {
  it('carries the caption a document review asked for', async () => {
    fetchMessagesMock.mockResolvedValue(apiPage({ messages: [] }));
    const options = makeOptions();
    const { result } = renderHook(
      (props: Options) => useConversationMessages(props),
      options,
    );
    await act(async () => {});

    await act(async () => {
      result.current.handleSendPendingDocument(
        'the signed lease',
        { uri: 'file:///lease.pdf', name: 'lease.pdf', mimeType: 'application/pdf' },
        vi.fn(),
      );
    });
    await act(async () => {});

    const doc = result.current.messages.find((m) => m.type === 'document');
    expect(doc?.text).toBe('the signed lease');
    // The review sheet asks for a caption. A send that dropped it would make
    // that field a lie, and the file name alone is not what the writer said.
    expect(sendMessageMock.mock.calls[0][1]).toBe('the signed lease');
  });

  it('sends every staged photo as its own message with its own idempotency key', async () => {
    fetchMessagesMock.mockResolvedValue(apiPage({ messages: [] }));
    const options = makeOptions();
    const { result } = renderHook(
      (props: Options) => useConversationMessages(props),
      options,
    );
    await act(async () => {});

    const clearAttachments = vi.fn();
    await act(async () => {
      result.current.handleSendPendingAttachments(
        'the sole, then the label',
        [
          { uri: 'file:///sole.jpg', mediaType: 'image' },
          { uri: 'file:///label.jpg', mediaType: 'image' },
        ],
        clearAttachments,
      );
    });
    await act(async () => {});

    const media = result.current.messages.filter((m) => m.type === 'media');
    expect(media).toHaveLength(2);
    // Two photos must never share one clientMessageId: a retry is per bubble,
    // and a shared key would replay both when only one failed.
    expect(new Set(media.map((m) => m.clientMessageId)).size).toBe(2);
    // The caption describes the set once. Repeating it under both photos would
    // be two messages saying the same thing.
    expect(media[0].text).toBe('the sole, then the label');
    expect(media[1].text).toBe('');
    expect(sendMessageMock).toHaveBeenCalledTimes(2);
    expect(clearAttachments).toHaveBeenCalledTimes(1);
  });

  it('keeps the media type the composer stated when the URI itself says nothing', async () => {
    fetchMessagesMock.mockResolvedValue(apiPage({ messages: [] }));
    const options = makeOptions();
    const { result } = renderHook(
      (props: Options) => useConversationMessages(props),
      options,
    );
    await act(async () => {});

    // An Android gallery URI: no extension to read, and this suite's isVideoUri
    // mock answers false. The type the picker stated about the asset has to
    // survive into the payload, because that row is what every other device reads.
    await act(async () => {
      result.current.handleSendPendingAttachments(
        '',
        [{ uri: 'content://media/external/video/media/17', mediaType: 'video' }],
        vi.fn(),
      );
    });
    await act(async () => {});

    const media = result.current.messages.find((m) => m.type === 'media');
    expect(media?.mediaType).toBe('video');
    expect(sendMessageMock.mock.calls[0][4]).toMatchObject({ type: 'video' });
  });

  it('carries the reply the user armed on the message that carries the caption', async () => {
    fetchMessagesMock.mockResolvedValue(apiPage({ messages: [] }));
    const options = makeOptions();
    const { result } = renderHook(
      (props: Options) => useConversationMessages(props),
      options,
    );
    await act(async () => {});

    await act(async () => {
      result.current.handleSendPendingAttachments(
        'here are both angles',
        [
          { uri: 'file:///angle-one.jpg', mediaType: 'image' },
          { uri: 'file:///angle-two.jpg', mediaType: 'image' },
        ],
        vi.fn(),
        'msg-quoted',
      );
    });
    await act(async () => {});

    const media = result.current.messages.filter((m) => m.type === 'media');
    expect(media[0]?.replyToMessageId).toBe('msg-quoted');
    expect(media[1]?.replyToMessageId).toBeUndefined();
    // The quote is part of what the user composed: a media send that drops it
    // silently would show a reply the recipient never received.
    expect(sendMessageMock.mock.calls[0][4]).toMatchObject({ replyToMessageId: 'msg-quoted' });
    expect(sendMessageMock.mock.calls[1][4]).not.toHaveProperty('replyToMessageId');
  });
});

/**
 * A thread's day structure.
 *
 * The backend selects every chat row as `m.created_at::text` and `chatApi`
 * carries that value straight into `Message.date` (chatApi.ts:133-134). Hermes
 * reads that spelling as an invalid date, and the boundary computation used to
 * fall back to comparing the raw strings — so on a device, four messages sent
 * across two evenings looked like four different days, and the heading each one
 * would have carried came back `null`. A real conversation showed no day
 * structure at all.
 */
describe('useConversationMessages day structure', () => {
  /** The rows as `fetchConversationMessagesFromApi` hands them over. */
  const serverRows = () => [
    {
      id: 'srv-1',
      body: 'is this still available?',
      senderUserId: 'them',
      senderType: 'user',
      createdAt: '2026-11-27 09:04:11.123456+00',
    },
    {
      id: 'srv-2',
      body: 'yes, taking offers',
      senderUserId: 'me',
      senderType: 'user',
      createdAt: '2026-11-27 09:06:02.987654+00',
    },
    {
      id: 'srv-3',
      body: 'sending you the second angle',
      senderUserId: 'me',
      senderType: 'user',
      createdAt: '2026-11-28 22:58:40.000000+00',
    },
    {
      id: 'srv-4',
      body: 'got it, thank you',
      senderUserId: 'them',
      senderType: 'user',
      createdAt: '2026-11-28 23:41:07.500000+00',
    },
  ];

  /**
   * The thread as the screen holds it. The hook reads its messages from the
   * store through `hydratedMessages`; `replaceConversationMessages` is a mock
   * here, so a fetched page never round-trips back into the component. Seeding
   * `hydratedMessages` is how a real thread reaches this hook.
   */
  const threadFixture = (): Message[] =>
    serverRows().map((row) => ({
      id: String(row.id),
      sender: row.senderUserId === 'me' ? 'me' : 'other',
      senderId: row.senderUserId,
      text: row.body,
      timestamp: row.createdAt,
      date: row.createdAt,
      type: 'text',
      status: 'sent',
    }));

  it('reads the backend’s timestamps as real days', async () => {
    fetchMessagesMock.mockResolvedValue(apiPage({ messages: serverRows(), hasMore: false }));
    const { result } = renderHook(
      (props: Options) => useConversationMessages(props),
      makeOptions({ hydratedMessages: threadFixture() }),
    );
    await act(async () => {});

    const days = result.current.messages.map((m) => localDayKey(m.date));
    expect(days).toHaveLength(4);
    // Nothing fell through as unreadable: a thread whose rows have no day is a
    // thread with no headings, which is what this looked like on a device.
    expect(days.every((day) => day !== null)).toBe(true);
    expect(new Set(days).size).toBe(2);
  });

  it('marks one boundary per day change, not one per message', async () => {
    fetchMessagesMock.mockResolvedValue(apiPage({ messages: serverRows(), hasMore: false }));
    const { result } = renderHook(
      (props: Options) => useConversationMessages(props),
      makeOptions({ hydratedMessages: threadFixture() }),
    );
    await act(async () => {});

    const days = result.current.messages.map((m) => localDayKey(m.date));
    const expected = days.reduce<number[]>((indices, day, index) => {
      if (index === 0) return [0]; // a thread opens with its heading
      if (day && day !== days[index - 1]) indices.push(index);
      return indices;
    }, []);

    expect([...result.current.dateSeparatorIndices].sort((a, b) => a - b)).toEqual(expected);
    expect(expected).toEqual([0, 2]);
  });
});

describe('useConversationMessages reaction realtime events', () => {
  /**
   * The reactor set (userIds) is the source of truth: the count is its
   * length and reactedByMe is membership in it. Bumping only the count —
   * the old shape — left the set stale (a who-reacted view would name the
   * wrong people) and double-counted a replayed event.
   */
  it('maintains the reactor set across add, replay, and remove', async () => {
    fetchMessagesMock.mockResolvedValue(apiPage({ messages: [], hasMore: false }));

    // A real thread reaches this hook through the store's hydratedMessages.
    const { result } = renderHook(
      (props: Options) => useConversationMessages(props),
      makeOptions({
        hydratedMessages: [
          {
            id: 'srv-1',
            sender: 'other',
            senderId: 'them',
            text: 'Dinner at 7?',
            timestamp: '2026-01-01T00:00:00.000Z',
            date: '2026-01-01T00:00:00.000Z',
            type: 'text',
            status: 'sent',
          },
        ],
      }),
    );
    await act(async () => {});

    const messageReactions = () =>
      result.current.messages.find((m) => m.id === 'srv-1')?.reactions;

    const fire = (
      action: 'added' | 'removed',
      userId: string,
      emoji = '❤️',
    ) => {
      act(() => {
        reactionHandlers.current?.({ messageId: 'srv-1', emoji, userId, action });
      });
    };

    // A fresh emoji creates the entry from the event's reactor.
    fire('added', 'user-a');
    expect(messageReactions()).toEqual([
      { emoji: '❤️', userIds: ['user-a'], count: 1, reactedByMe: false },
    ]);

    // A replayed add (reconnect replay) does not double-count — the
    // reactor is already in the set.
    fire('added', 'user-a');
    expect(messageReactions()).toEqual([
      { emoji: '❤️', userIds: ['user-a'], count: 1, reactedByMe: false },
    ]);

    // A second reactor joins; the reader's own reaction marks reactedByMe.
    fire('added', 'me');
    expect(messageReactions()).toEqual([
      { emoji: '❤️', userIds: ['user-a', 'me'], count: 2, reactedByMe: true },
    ]);

    // Removal filters the set; the count follows it down.
    fire('removed', 'user-a');
    expect(messageReactions()).toEqual([
      { emoji: '❤️', userIds: ['me'], count: 1, reactedByMe: true },
    ]);

    // The last reactor leaving removes the entry entirely.
    fire('removed', 'me');
    expect(messageReactions()).toEqual([]);
  });
});
