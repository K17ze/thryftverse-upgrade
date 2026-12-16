import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { usePushNotificationTap } from '../hooks/usePushNotificationTap';
import { useNotificationRealtime } from '../hooks/notifications/useNotificationRealtime';
import { getActiveNotifications, __resetForTesting } from '../services/inAppNotificationsApi';
import type * as Notifications from 'expo-notifications';

/**
 * Item 3 — foreground single-surfacing.
 *
 * One foreground event used to bump the badge twice (the expo received
 * listener bumped unconditionally; the realtime bridge bumped on its own
 * claim, deduped only against the catch-up poll) and present twice (the OS
 * alert plus the in-app banner). The push-received path and the realtime
 * bridge now share one claim set: whichever delivers an event first claims
 * and presents it, the other no-ops, and the badge lands at exactly +1 per
 * event. This family had zero coverage before this file.
 */

const mocks = vi.hoisted(() => {
  const storeState = { count: 0, auth: true, userId: 'user_1' as string | null };
  return {
    storeState,
    setCount: vi.fn((next: number) => {
      storeState.count = next;
    }),
    markRead: vi.fn(() => Promise.resolve()),
    received: null as null | ((notification: unknown) => void),
    response: null as null | ((response: unknown) => void),
    rtHandler: null as null | ((envelope: { type: string; payload?: Record<string, unknown> }) => void),
    subscribe: vi.fn(),
    unsubscribe: vi.fn(),
  };
});

vi.mock('expo-notifications', () => ({
  addNotificationReceivedListener: (cb: (notification: unknown) => void) => {
    mocks.received = cb;
    return { remove: () => {} };
  },
  addNotificationResponseReceivedListener: (cb: (response: unknown) => void) => {
    mocks.response = cb;
    return { remove: () => {} };
  },
  getLastNotificationResponseAsync: () => Promise.resolve(null),
}));

vi.mock('../platform/realtime', () => ({
  useRealtimeSafe: () => ({
    client: {
      subscribe: mocks.subscribe,
      unsubscribe: mocks.unsubscribe,
      on: (_topic: string, cb: (envelope: { type: string; payload?: Record<string, unknown> }) => void) => {
        mocks.rtHandler = cb;
        return () => {};
      },
    },
  }),
}));

vi.mock('../store/useStore', () => ({
  useStore: Object.assign(
    (select: (s: Record<string, unknown>) => unknown) =>
      select({
        notificationCount: mocks.storeState.count,
        setNotificationCount: mocks.setCount,
        isAuthenticated: mocks.storeState.auth,
        currentUser: mocks.storeState.userId ? { id: mocks.storeState.userId } : null,
      }),
    {
      getState: () => ({
        notificationCount: mocks.storeState.count,
        setNotificationCount: mocks.setCount,
        isAuthenticated: mocks.storeState.auth,
        currentUser: mocks.storeState.userId ? { id: mocks.storeState.userId } : null,
      }),
    },
  ),
}));

vi.mock('../services/notificationsApi', () => ({
  markNotificationRead: mocks.markRead,
  listNotificationEvents: vi.fn(),
}));

vi.mock('../i18n/i18n', () => ({ namespaceT: () => (key: string) => key }));
vi.mock('../analytics', () => ({ track: vi.fn() }));

function pushNotification(
  data: Record<string, unknown>,
  title = 'Order shipped',
  body = 'Your order is on its way',
): Notifications.Notification {
  return {
    request: { content: { title, body, data } },
  } as unknown as Notifications.Notification;
}

function queuedEnvelope(payload: Record<string, unknown>) {
  return { type: 'notification.queued', payload };
}

function renderHooks(): ReactTestRenderer {
  let renderer!: ReactTestRenderer;
  function Harness() {
    usePushNotificationTap();
    useNotificationRealtime();
    return null;
  }
  act(() => {
    renderer = create(<Harness />);
  });
  return renderer;
}

describe('foreground single-surfacing (push received + realtime bridge)', () => {
  let renderer: ReactTestRenderer;

  beforeEach(() => {
    vi.useFakeTimers();
    __resetForTesting();
    mocks.storeState.count = 0;
    mocks.storeState.auth = true;
    mocks.storeState.userId = 'user_1';
    mocks.setCount.mockClear();
    mocks.markRead.mockClear();
    mocks.received = null;
    mocks.response = null;
    mocks.rtHandler = null;
    renderer = renderHooks();
  });

  afterEach(async () => {
    await act(async () => {
      renderer.unmount();
    });
    vi.useRealTimers();
  });

  it('an event delivered by both paths surfaces exactly once — badge +1, one banner', () => {
    // Realtime first, push second — the order a healthy connection delivers.
    act(() => {
      mocks.rtHandler?.(
        queuedEnvelope({ id: 'evt_1', title: 'You were outbid', body: 'New high bid', eventType: 'auction_outbid' }),
      );
    });
    act(() => {
      mocks.received?.(pushNotification({ eventId: 'evt_1', eventType: 'auction_outbid' }, 'You were outbid', 'New high bid'));
    });

    expect(mocks.setCount).toHaveBeenCalledTimes(1);
    expect(mocks.storeState.count).toBe(1);
    expect(getActiveNotifications()).toHaveLength(1);
  });

  it('the push-first order also surfaces exactly once', () => {
    act(() => {
      mocks.received?.(pushNotification({ eventId: 'evt_2', eventType: 'order_dispatched' }, 'Order dispatched', 'On its way'));
    });
    act(() => {
      mocks.rtHandler?.(queuedEnvelope({ id: 'evt_2', title: 'Order dispatched', body: 'On its way', eventType: 'order_dispatched' }));
    });

    expect(mocks.setCount).toHaveBeenCalledTimes(1);
    expect(mocks.storeState.count).toBe(1);
    expect(getActiveNotifications()).toHaveLength(1);
  });

  it('two distinct events bump the badge exactly twice', () => {
    act(() => {
      mocks.rtHandler?.(queuedEnvelope({ id: 'evt_a', title: 'A', body: 'a', eventType: 'chat_message' }));
    });
    act(() => {
      mocks.rtHandler?.(queuedEnvelope({ id: 'evt_b', title: 'B', body: 'b', eventType: 'order_paid' }));
    });

    expect(mocks.storeState.count).toBe(2);
    expect(getActiveNotifications()).toHaveLength(2);
  });

  it('the realtime-disconnected fallback: the push path alone presents and counts', () => {
    // No realtime envelope is ever delivered — the WS is down. The push is
    // the only signal, so it must claim, present the in-app banner, and bump.
    act(() => {
      mocks.received?.(pushNotification({ eventId: 'evt_9', eventType: 'order_dispatched' }, 'Order dispatched', 'On its way'));
    });

    expect(mocks.storeState.count).toBe(1);
    const banners = getActiveNotifications();
    expect(banners).toHaveLength(1);
    expect(banners[0].title).toBe('Order dispatched');
    expect(banners[0].persistedEventId).toBe('evt_9');
  });

  it('the push-path banner carries the resolved route for its action', () => {
    act(() => {
      mocks.received?.(
        pushNotification({
          eventId: 'evt_r',
          eventType: 'order_shipped',
          route: { screen: 'OrderDetail', params: { orderId: 'ord_1' } },
        }),
      );
    });

    const banner = getActiveNotifications()[0];
    expect(banner.actionTarget).toBe('OrderDetail:{"orderId":"ord_1"}');
  });

  it('a quiet-hours-deferred event claims and counts without banner; its late push no-ops', () => {
    act(() => {
      mocks.rtHandler?.(
        queuedEnvelope({
          id: 'evt_d',
          title: 'New message',
          body: 'Hey',
          eventType: 'chat_message',
          deferredUntil: '2026-12-16T09:00:00.000Z',
        }),
      );
    });
    expect(mocks.storeState.count).toBe(1);
    expect(getActiveNotifications()).toHaveLength(0);

    // The deferred push lands after the DND window. The claim already stands
    // — a second presentation or bump would violate single-surfacing.
    act(() => {
      mocks.received?.(pushNotification({ eventId: 'evt_d', eventType: 'chat_message' }, 'New message', 'Hey'));
    });
    expect(mocks.setCount).toHaveBeenCalledTimes(1);
    expect(mocks.storeState.count).toBe(1);
    expect(getActiveNotifications()).toHaveLength(0);
  });

  it('a payload with no event id keeps the badge-only fallback and queues nothing', () => {
    // The current backend always sends eventId; this is the defensive branch
    // for a payload that carries neither id key — nothing claimable, nothing
    // dedupable, so the pre-existing badge-only behaviour stands.
    act(() => {
      mocks.received?.(pushNotification({ eventType: 'generic' }));
    });

    expect(mocks.storeState.count).toBe(1);
    expect(getActiveNotifications()).toHaveLength(0);
  });

  it('a signed-out session touches neither the badge nor the queue', () => {
    mocks.storeState.auth = false;
    // The realtime bridge's effect bails before subscribing when signed
    // out, so a stale handler from the authenticated render must not be
    // callable — drop it, then re-render so the push listener re-registers
    // with the signed-out closure.
    mocks.rtHandler = null;
    act(() => {
      renderer.unmount();
    });
    renderer = renderHooks();

    act(() => {
      mocks.received?.(pushNotification({ eventId: 'evt_x', eventType: 'chat_message' }));
    });

    expect(mocks.setCount).not.toHaveBeenCalled();
    expect(mocks.storeState.count).toBe(0);
    expect(getActiveNotifications()).toHaveLength(0);
  });
});
