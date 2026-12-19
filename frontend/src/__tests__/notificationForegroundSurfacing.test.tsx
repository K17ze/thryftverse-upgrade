import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { usePushNotificationTap } from '../hooks/usePushNotificationTap';
import { useNotificationRealtime } from '../hooks/notifications/useNotificationRealtime';
import {
  dismissNotification,
  getActiveNotifications,
  __resetForTesting,
} from '../services/inAppNotificationsApi';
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
    sendReply: vi.fn(() => Promise.resolve('sent' as const)),
    navigate: vi.fn(),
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

// The Reply action's send path is its own contract (pushChatReply.test.ts);
// the tap-handler tests here assert the ROUTING — that a reply with text and
// a conversation id is handed to it and consumes the action (no navigation),
// and that a reply missing either degrades to navigation instead of
// pretending. The navigation ref is mockable so "did not navigate" is an
// observation, not an absence of side effects.
vi.mock('../services/pushChatReply', () => ({
  sendPushChatReply: mocks.sendReply,
}));
vi.mock('../platform/monitoring/appNavigation', () => ({
  getAppNavigationRef: () => ({
    isReady: () => true,
    navigate: mocks.navigate,
    // The feed-focus check reads the current route; an unregistered ref in
    // the old tests resolved to null and read as "not focused" — mirror that.
    getCurrentRoute: () => null,
  }),
}));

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

// ---------------------------------------------------------------------------
// Item 4 — the notification 'Reply' action is a reply, not a navigation.
//
// The action's textInput delivers the typed text as `userText`; the handler
// must hand it to the canonical chat send path and CONSUME the action (no
// navigation — reply-and-dismiss). A reply missing the text (iOS drops empty
// submissions) or the conversation id cannot be performed, so it degrades to
// the navigation the action used to be — it never claims a send it did not
// make. The send grammar itself is locked in pushChatReply.test.ts.
// ---------------------------------------------------------------------------

const CHAT_PUSH_DATA: Record<string, unknown> = {
  eventId: 'evt_chat',
  eventType: 'chat_message',
  conversationId: 'conv_1',
  route: { screen: 'Chat', params: { conversationId: 'conv_1' } },
};

function pushResponse(
  data: Record<string, unknown>,
  actionIdentifier: string,
  userText?: string,
): Notifications.NotificationResponse {
  return {
    actionIdentifier,
    userText,
    notification: pushNotification(data, 'tester', 'hey — you available?'),
  } as unknown as Notifications.NotificationResponse;
}

describe('push Reply action routing', () => {
  let renderer: ReactTestRenderer;

  beforeEach(() => {
    vi.useFakeTimers();
    __resetForTesting();
    mocks.storeState.count = 0;
    mocks.storeState.auth = true;
    mocks.storeState.userId = 'user_1';
    mocks.setCount.mockClear();
    mocks.markRead.mockClear();
    mocks.sendReply.mockClear();
    mocks.navigate.mockClear();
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

  it('a reply with text and a conversation id sends through the chat send path and consumes the action', () => {
    act(() => {
      mocks.response?.(pushResponse(CHAT_PUSH_DATA, 'reply', 'On my way!'));
    });

    expect(mocks.sendReply).toHaveBeenCalledTimes(1);
    expect(mocks.sendReply).toHaveBeenCalledWith('conv_1', 'On my way!');
    // The reply IS the action — the app must not also navigate somewhere.
    expect(mocks.navigate).not.toHaveBeenCalled();
    // Responding to a notification marks it read, same as any tap.
    expect(mocks.markRead).toHaveBeenCalled();
  });

  it('an empty reply submission degrades to navigation instead of a fabricated send', () => {
    // The iOS bridge delivers empty textInput submissions with NO userText
    // (NotificationRecords drops the empty string) — the handler must not
    // send an empty message.
    act(() => {
      mocks.response?.(pushResponse(CHAT_PUSH_DATA, 'reply'));
    });

    expect(mocks.sendReply).not.toHaveBeenCalled();
    expect(mocks.navigate).toHaveBeenCalledWith(
      'Chat',
      expect.objectContaining({ conversationId: 'conv_1' }),
    );
  });

  it('a whitespace-only reply degrades to navigation', () => {
    act(() => {
      mocks.response?.(pushResponse(CHAT_PUSH_DATA, 'reply', '   '));
    });

    expect(mocks.sendReply).not.toHaveBeenCalled();
    expect(mocks.navigate).toHaveBeenCalledWith(
      'Chat',
      expect.objectContaining({ conversationId: 'conv_1' }),
    );
  });

  it('a reply on a payload without a conversation id cannot be performed — nothing is sent', () => {
    // A chat-shaped payload that carries no conversation anywhere (every
    // real fan-out site carries one — this is the malformed-payload
    // branch). The reply cannot target anything, so nothing is sent, and
    // the tap follows the family's existing route-less behaviour: marked
    // read, no navigation, no invented destination.
    act(() => {
      mocks.response?.(pushResponse({ eventId: 'evt_orphan', eventType: 'chat_message' }, 'reply', 'hello?'));
    });

    expect(mocks.sendReply).not.toHaveBeenCalled();
    expect(mocks.markRead).toHaveBeenCalled();
  });

  it('other inline actions still navigate — the reply grammar is not universal', () => {
    act(() => {
      mocks.response?.(
        pushResponse(
          {
            eventId: 'evt_a',
            eventType: 'auction_outbid',
            route: { screen: 'AuctionDetail', params: { auctionId: 'auc_1' } },
          },
          'view_bid',
        ),
      );
    });

    expect(mocks.sendReply).not.toHaveBeenCalled();
    expect(mocks.navigate).toHaveBeenCalledWith(
      'AuctionDetail',
      expect.objectContaining({ auctionId: 'auc_1' }),
    );
  });

  it('a plain notification tap still navigates', () => {
    act(() => {
      mocks.response?.(
        pushResponse(CHAT_PUSH_DATA, 'expo.modules.notifications.actions.DEFAULT'),
      );
    });

    expect(mocks.sendReply).not.toHaveBeenCalled();
    expect(mocks.navigate).toHaveBeenCalledWith(
      'Chat',
      expect.objectContaining({ conversationId: 'conv_1' }),
    );
  });
});

// ---------------------------------------------------------------------------
// Badge-decrement idempotency across the dismissal paths.
//
// The tray-tap path and the banner-dismiss path both mark the persisted
// event read and drop the badge it carried — and both can fire for the
// SAME event within the banner's 4–6s window (tap the OS tray
// notification, then dismiss the still-visible banner). The claim set
// gates the +1; consumeNotificationBadgeDecrement gates the −1, so one
// event decrements exactly once no matter how many dismissal paths fire.
// The badge starts at 3 (prior unread) so an under-report is observable:
// the Math.max(0, …) clamp would hide a double-decrement only at zero.
// ---------------------------------------------------------------------------

describe('badge decrement idempotency across dismissal paths', () => {
  let renderer: ReactTestRenderer;

  beforeEach(() => {
    vi.useFakeTimers();
    __resetForTesting();
    mocks.storeState.count = 3;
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

  function deliverEvent(id: string) {
    act(() => {
      mocks.rtHandler?.(
        queuedEnvelope({ id, title: 'Order dispatched', body: 'On its way', eventType: 'order_dispatched' }),
      );
    });
  }

  function tapTray(id: string) {
    return act(async () => {
      mocks.response?.(
        pushResponse({ eventId: id, eventType: 'order_dispatched' }, 'expo.modules.notifications.actions.DEFAULT'),
      );
    });
  }

  it('tray-tap then banner dismiss decrements the badge exactly once', async () => {
    deliverEvent('evt_dd1');
    expect(mocks.storeState.count).toBe(4);
    const banner = getActiveNotifications()[0];

    // Tray tap: mark-read resolves, the badge drops to 3.
    await tapTray('evt_dd1');
    expect(mocks.storeState.count).toBe(3);

    // The banner is still on screen. Dismissing it marks the event read
    // again (idempotent server-side) but must NOT decrement a second time.
    act(() => {
      dismissNotification(banner.id);
    });

    expect(mocks.markRead).toHaveBeenCalledTimes(2);
    // +1 on arrival, −1 on the tray tap — and nothing from the dismiss.
    expect(mocks.setCount.mock.calls.map((call) => call[0])).toEqual([4, 3]);
    expect(mocks.storeState.count).toBe(3);
  });

  it('banner dismiss then tray tap also decrements exactly once', async () => {
    deliverEvent('evt_dd2');
    expect(mocks.storeState.count).toBe(4);
    const banner = getActiveNotifications()[0];

    // Banner dismiss first: it consumes this event's decrement.
    act(() => {
      dismissNotification(banner.id);
    });
    expect(mocks.storeState.count).toBe(3);

    // The tray tap still marks read (idempotent) but does not decrement.
    await tapTray('evt_dd2');

    expect(mocks.markRead).toHaveBeenCalledTimes(2);
    expect(mocks.setCount.mock.calls.map((call) => call[0])).toEqual([4, 3]);
    expect(mocks.storeState.count).toBe(3);
  });

  it('the same tray notification tapped twice decrements exactly once', async () => {
    deliverEvent('evt_dd3');
    expect(mocks.storeState.count).toBe(4);

    await tapTray('evt_dd3');
    expect(mocks.storeState.count).toBe(3);

    // The OS tray keeps the notification — a second tap marks read again
    // but must not drop the badge a second time.
    await tapTray('evt_dd3');

    expect(mocks.markRead).toHaveBeenCalledTimes(2);
    expect(mocks.setCount.mock.calls.map((call) => call[0])).toEqual([4, 3]);
    expect(mocks.storeState.count).toBe(3);
  });
});
