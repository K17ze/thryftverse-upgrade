import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

/**
 * Scheduled→live transition — the parked viewer converges without re-entry.
 *
 * The scheduled branch of useLiveStreamSession used to return BEFORE any
 * subscription was set up, so a viewer waiting for a scheduled show had no
 * way to learn it started (the live_started push only reaches followers and
 * reminder-holders, and only after they left the app). The host's /start now
 * publishes live.session.started on the session topic; the hook subscribes
 * before parking and transitions through the one recovery path (full reset +
 * effect re-run) — the effect cleanup unsubscribes every subscription
 * atomically before the re-run, so no listener survives the transition.
 *
 * These FAIL on the pre-fix hook: the scheduled branch set up no subscription
 * at all, so the event landed on nobody and the screen stayed terminal.
 */

// ── Service boundary ─────────────────────────────────────────────────────
const connectToStreamMock = vi.fn<(id: string) => Promise<unknown>>();
const fetchStreamChatSnapshotMock = vi.fn<
  (id: string) => Promise<{ messages: unknown[]; pinnedMessage: unknown | null }>
>();
const disconnectFromStreamMock = vi.fn();
const fetchCurrentLotMock = vi.fn<() => Promise<unknown>>();

// Captured stream-event subscriptions — each entry records the handler and
// how many times its unsubscribe ran, so the atomicity claims are
// observable: the parked subscription is torn down by the effect cleanup
// before the re-run establishes the live set.
interface CapturedSubscription {
  handler: (event: { type: string; payload: unknown }) => void;
  unsubCalls: number;
}
const streamEventSubscriptions: CapturedSubscription[] = [];

vi.mock('../services/liveShoppingApi', () => ({
  connectToStream: (id: string) => connectToStreamMock(id),
  disconnectFromStream: (id: string) => disconnectFromStreamMock(id),
  fetchStreamChatSnapshot: (id: string) => fetchStreamChatSnapshotMock(id),
  subscribeToStreamEvents: (_id: string, cb: (event: { type: string; payload: unknown }) => void) => {
    const entry: CapturedSubscription = { handler: cb, unsubCalls: 0 };
    streamEventSubscriptions.push(entry);
    return () => {
      entry.unsubCalls += 1;
    };
  },
  fetchCurrentLot: () => fetchCurrentLotMock(),
  subscribeToChat: () => () => {},
  subscribeToViewerCount: () => () => {},
  subscribeToBids: () => () => {},
  subscribeToLotChanges: () => () => {},
  subscribeToLikes: () => () => {},
  subscribeToPinnedMessage: () => () => {},
  liveSessionTopic: (id: string) => `live.session:${id}`,
}));

vi.mock('../services/profileApi', () => ({
  fetchPublicProfile: vi.fn(() => Promise.resolve(null)),
}));

vi.mock('../analytics', () => ({
  track: vi.fn(),
  identifyUser: vi.fn(),
  resetIdentity: vi.fn(),
}));

// ── Realtime boundary — fake client exposing the resnapshot listener the
//    parked branch subscribes to. ──
type ResnapshotHandler = (topic: string) => void;
const resnapshotHandlers = new Set<ResnapshotHandler>();

const fakeRealtimeClient = {
  getState: () => 'connected',
  subscribe: vi.fn(),
  unsubscribe: vi.fn(),
  on: vi.fn(() => () => {}),
  onStateChange: () => () => {},
  onResnapshot: (handler: ResnapshotHandler) => {
    resnapshotHandlers.add(handler);
    return () => {
      resnapshotHandlers.delete(handler);
    };
  },
};

const emitResnapshot = (topic: string) =>
  resnapshotHandlers.forEach((handler) => handler(topic));

vi.mock('../platform/realtime', () => ({
  useRealtimeSafe: () => ({ client: fakeRealtimeClient, connectionState: 'connected' }),
  getRealtimeClient: () => fakeRealtimeClient,
}));
import { useLiveStreamSession } from '../hooks/livestream/useLiveStreamSession';
import type { LiveStream } from '../services/liveShoppingApi';

const makeStream = (overrides: Partial<LiveStream> = {}): LiveStream => ({
  id: 'session-1',
  sellerId: 'host-1',
  sellerName: 'host',
  title: 'Friday drop',
  status: 'scheduled',
  scheduledStartAt: '2026-12-20T19:30:00.000Z',
  viewerCount: 0,
  likeCount: 0,
  currentLotIndex: 0,
  lots: [],
  chatEnabled: false,
  isDemo: false,
  ...overrides,
});

type SessionHook = ReturnType<typeof useLiveStreamSession>;
let latest: SessionHook | null = null;

function Harness() {
  latest = useLiveStreamSession('session-1', 'viewer-1');
  return null;
}

async function mount() {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(<Harness />);
  });
  return renderer;
}

/** Flush the retry's re-run: cleanup → effect re-run → connect → live path. */
async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

const emitStreamStart = async (sessionId = 'session-1') => {
  await act(async () => {
    streamEventSubscriptions.forEach((sub) =>
      sub.handler({ type: 'stream_start', payload: { sessionId, startedAt: '2026-12-17T10:00:00.000Z' } }),
    );
  });
  await flush();
};

beforeEach(() => {
  connectToStreamMock.mockReset().mockResolvedValue(makeStream());
  fetchStreamChatSnapshotMock.mockReset().mockResolvedValue({ messages: [], pinnedMessage: null });
  disconnectFromStreamMock.mockReset();
  fetchCurrentLotMock.mockReset().mockResolvedValue(null);
  streamEventSubscriptions.length = 0;
  resnapshotHandlers.clear();
  latest = null;
});

describe('useLiveStreamSession — scheduled→live transition', () => {
  it('parks with exactly the go-live subscription — no live-path subscriptions before the show starts', async () => {
    await mount();
    expect(latest?.connectionState).toBe('scheduled');
    // The scheduled branch subscribes to the session topic and nothing else:
    // the lot/chat/bid subscriptions belong to the live stage, which does
    // not exist yet.
    expect(streamEventSubscriptions.length).toBe(1);
    expect(connectToStreamMock).toHaveBeenCalledTimes(1);
    // No chat snapshot is fetched for a show that has not started.
    expect(fetchStreamChatSnapshotMock).not.toHaveBeenCalled();
  });

  it('transitions to the live stage when live.session.started lands — no re-entry', async () => {
    // The parked connect sees scheduled; the re-run after the event sees live.
    connectToStreamMock
      .mockResolvedValueOnce(makeStream({ status: 'scheduled' }))
      .mockResolvedValueOnce(
        makeStream({ status: 'live', startedAt: '2026-12-17T10:00:00.000Z' }),
      );
    await mount();
    expect(latest?.connectionState).toBe('scheduled');

    await emitStreamStart();

    // The screen never left the hook: the same session id re-connected and
    // the state machine moved to live — no navigation, no remount.
    expect(connectToStreamMock).toHaveBeenCalledTimes(2);
    expect(connectToStreamMock).toHaveBeenLastCalledWith('session-1');
    expect(latest?.connectionState).toBe('live');
    expect(latest?.stream?.status).toBe('live');
    // The live path established its subscriptions (lot lifecycle, stream
    // end, moderation) and fetched the chat snapshot.
    expect(streamEventSubscriptions.length).toBe(4);
    expect(fetchStreamChatSnapshotMock).toHaveBeenCalledTimes(1);
  });

  it('the parked subscription is torn down atomically — the cleanup unsubscribes before the re-run', async () => {
    connectToStreamMock
      .mockResolvedValueOnce(makeStream({ status: 'scheduled' }))
      .mockResolvedValueOnce(makeStream({ status: 'live' }));
    await mount();
    const parked = streamEventSubscriptions[0];

    await emitStreamStart();

    // The effect cleanup ran exactly once on the parked subscription — the
    // atomicity guarantee: no listener survives the transition.
    expect(parked.unsubCalls).toBe(1);
    // And the stale handler is inert: a duplicate event on it changes nothing.
    const callsBefore = connectToStreamMock.mock.calls.length;
    await act(async () => {
      parked.handler({
        type: 'stream_start',
        payload: { sessionId: 'session-1', startedAt: null },
      });
    });
    await flush();
    expect(connectToStreamMock.mock.calls.length).toBe(callsBefore);
    expect(latest?.connectionState).toBe('live');
  });

  it('a duplicate go-live event after the transition does not re-connect', async () => {
    connectToStreamMock
      .mockResolvedValueOnce(makeStream({ status: 'scheduled' }))
      .mockResolvedValueOnce(makeStream({ status: 'live' }));
    await mount();

    await emitStreamStart();
    expect(latest?.connectionState).toBe('live');
    const callsAfterTransition = connectToStreamMock.mock.calls.length;

    // Every captured handler (parked + the live path's three) receives the
    // duplicate; the live path ignores stream_start, the parked handler is
    // cancelled — the connect count must not move.
    await emitStreamStart();
    expect(connectToStreamMock.mock.calls.length).toBe(callsAfterTransition);
    expect(latest?.connectionState).toBe('live');
  });

  it('unmounting while parked unsubscribes the go-live listener', async () => {
    const renderer = await mount();
    const parked = streamEventSubscriptions[0];
    expect(parked.unsubCalls).toBe(0);

    await act(async () => {
      renderer.unmount();
    });
    expect(parked.unsubCalls).toBe(1);
    expect(disconnectFromStreamMock).toHaveBeenCalledWith('session-1');
  });

  it('a gap-overflow resnapshot while parked re-reads the session instead of trusting the missed event', async () => {
    // Still scheduled after the re-read — the viewer re-parks with a fresh
    // subscription pair.
    connectToStreamMock.mockResolvedValue(makeStream({ status: 'scheduled' }));
    await mount();
    const parked = streamEventSubscriptions[0];

    await act(async () => {
      emitResnapshot('live.session:session-1');
    });
    await flush();

    expect(connectToStreamMock).toHaveBeenCalledTimes(2);
    expect(latest?.connectionState).toBe('scheduled');
    // The old subscription pair is torn down and re-armed by the re-run.
    expect(parked.unsubCalls).toBe(1);
    expect(streamEventSubscriptions.length).toBe(2);
  });

  it('a resnapshot addressed to another topic leaves the parked viewer alone', async () => {
    await mount();
    expect(connectToStreamMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      emitResnapshot('chat.conv-9');
      emitResnapshot('live.session:someone-else');
    });
    await flush();

    expect(connectToStreamMock).toHaveBeenCalledTimes(1);
    expect(latest?.connectionState).toBe('scheduled');
  });
});