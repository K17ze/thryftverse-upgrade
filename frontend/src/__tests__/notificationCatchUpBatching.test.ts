import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';

/**
 * Item 6 — catch-up banner batching + in-app suppression.
 *
 * surfacePersistedNotifications used to queue every unread event (up to
 * 60: two pages of 30) as a sequential 4–6s banner slideshow on every
 * foreground, including while the user was already reading the Notifications
 * feed. It now batches: at most two fresh events surface individually;
 * beyond that ONE summary banner ("N new notifications") opens the feed.
 * While the feed is the focused screen nothing is presented — the feed
 * resyncs those events itself — but the claims stand, so an event is never
 * re-bannered on a later foreground.
 */

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  markRead: vi.fn(() => Promise.resolve()),
  setCount: vi.fn(),
  navRoute: null as { name: string } | null,
}));

vi.mock('../services/notificationsApi', () => ({
  listNotificationEvents: mocks.list,
  markNotificationRead: mocks.markRead,
}));

vi.mock('../store/useStore', () => ({
  useStore: Object.assign(
    (select: (s: Record<string, unknown>) => unknown) =>
      select({ notificationCount: 3, setNotificationCount: mocks.setCount }),
    { getState: () => ({ notificationCount: 3, setNotificationCount: mocks.setCount }) },
  ),
}));

// The copy resolver renders the plural pair with its count so the summary
// title is assertable without booting the real i18next bundle.
vi.mock('../i18n/i18n', () => ({
  namespaceT: () => (key: string, params?: { count?: number }) =>
    params && typeof params.count === 'number' ? `${key}_${params.count}` : key,
}));

vi.mock('../platform/monitoring/appNavigation', () => ({
  getAppNavigationRef: () =>
    mocks.navRoute === null
      ? null
      : { isReady: () => true, getCurrentRoute: () => mocks.navRoute },
}));

import {
  surfacePersistedNotifications,
  claimPersistedEventSurface,
  dismissNotification,
  getActiveNotifications,
  __resetForTesting,
} from '../services/inAppNotificationsApi';

interface FakeEvent {
  id: string;
  readAt: string | null;
  title?: string;
  body?: string;
  eventType?: string;
  route?: { screen: string; params?: Record<string, unknown> } | null;
}

function event(overrides: Partial<FakeEvent> & { id: string }): Record<string, unknown> {
  return {
    userId: 'user_1',
    channel: 'push',
    status: 'sent',
    payload: {},
    createdAt: '2026-12-16T08:00:00.000Z',
    sentAt: null,
    providerMessageId: null,
    providerError: null,
    actorUserId: null,
    actorUsername: null,
    actorDisplayName: null,
    actorAvatar: null,
    imageUrl: null,
    readAt: null,
    route: null,
    // The events endpoint always carries the event type (a NOT NULL column);
    // the helper defaults it so a bare fixture still exercises the real path.
    eventType: 'generic',
    ...overrides,
  };
}

function page(items: Record<string, unknown>[], nextCursor: string | null = null) {
  return { items, nextCursor, unreadCount: items.length };
}

describe('catch-up batching', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    __resetForTesting();
    mocks.list.mockReset();
    mocks.markRead.mockClear();
    mocks.setCount.mockClear();
    mocks.navRoute = { name: 'Discover' };
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('one or two fresh events each surface as their own banner', async () => {
    mocks.list.mockResolvedValueOnce(
      page([event({ id: 'evt_1', title: 'Order shipped', eventType: 'order_shipped', route: { screen: 'OrderDetail', params: { orderId: 'ord_1' } } })]),
    );

    const surfaced = await surfacePersistedNotifications();

    expect(surfaced).toBe(1);
    const banners = getActiveNotifications();
    expect(banners).toHaveLength(1);
    expect(banners[0].title).toBe('Order shipped');
    expect(banners[0].persistedEventId).toBe('evt_1');
    expect(banners[0].actionTarget).toBe('OrderDetail:{"orderId":"ord_1"}');
  });

  it('three or more fresh events collapse into ONE summary banner', async () => {
    mocks.list.mockResolvedValueOnce(
      page([
        event({ id: 'evt_1', title: 'A', eventType: 'chat_message' }),
        event({ id: 'evt_2', title: 'B', eventType: 'order_paid' }),
        event({ id: 'evt_3', title: 'C', eventType: 'auction_outbid' }),
      ]),
    );

    const surfaced = await surfacePersistedNotifications();

    expect(surfaced).toBe(3);
    const banners = getActiveNotifications();
    expect(banners).toHaveLength(1);
    // The count-aware copy resolver renders the plural key with the count.
    expect(banners[0].title).toBe('banner.catchUpSummary_3');
    expect(banners[0].actionTarget).toBe('NotificationsList');
    // A summary is a pointer to the feed, not an event: engaging with it
    // must not mark a single event read or drop the badge (G8).
    expect(banners[0].persistedEventId).toBeUndefined();
  });

  it('the summary batch spans the two-page fetch window', async () => {
    mocks.list
      .mockResolvedValueOnce(page([event({ id: 'evt_1' }), event({ id: 'evt_2' })], 'cursor_2'))
      .mockResolvedValueOnce(page([event({ id: 'evt_3' }), event({ id: 'evt_4' })]));

    const surfaced = await surfacePersistedNotifications();

    expect(surfaced).toBe(4);
    expect(mocks.list).toHaveBeenCalledTimes(2);
    const banners = getActiveNotifications();
    expect(banners).toHaveLength(1);
    expect(banners[0].title).toBe('banner.catchUpSummary_4');
  });

  it('read events are never claimed or surfaced', async () => {
    mocks.list.mockResolvedValueOnce(
      page([
        event({ id: 'evt_read', readAt: '2026-12-16T07:00:00.000Z' }),
        event({ id: 'evt_fresh' }),
      ]),
    );

    const surfaced = await surfacePersistedNotifications();

    expect(surfaced).toBe(1);
    expect(getActiveNotifications()).toHaveLength(1);
    expect(getActiveNotifications()[0].persistedEventId).toBe('evt_fresh');
  });

  it('the poll never bumps the badge — the server count and live paths own it', async () => {
    mocks.list.mockResolvedValueOnce(
      page([event({ id: 'evt_1' }), event({ id: 'evt_2' }), event({ id: 'evt_3' })]),
    );

    await surfacePersistedNotifications();

    expect(mocks.setCount).not.toHaveBeenCalled();
  });

  it('an event another path already claimed is skipped — the shared claim set', async () => {
    // Simulates the push-received or realtime path having claimed this event
    // first; the catch-up poll must not re-banner or re-count it.
    expect(claimPersistedEventSurface('evt_1')).toBe(true);
    mocks.list.mockResolvedValueOnce(page([event({ id: 'evt_1' }), event({ id: 'evt_2' })]));

    const surfaced = await surfacePersistedNotifications();

    expect(surfaced).toBe(1);
    const banners = getActiveNotifications();
    expect(banners).toHaveLength(1);
    expect(banners[0].persistedEventId).toBe('evt_2');
  });

  it('a repeated catch-up never re-banners an event it already surfaced', async () => {
    mocks.list.mockResolvedValue(page([event({ id: 'evt_1' }), event({ id: 'evt_2' })]));

    await surfacePersistedNotifications();
    expect(getActiveNotifications()).toHaveLength(2);

    await surfacePersistedNotifications();
    expect(getActiveNotifications()).toHaveLength(2);
    expect(mocks.list).toHaveBeenCalledTimes(2);
  });

  it('dismissal of an individual banner marks its event read; the summary marks nothing', async () => {
    mocks.list.mockResolvedValueOnce(page([event({ id: 'evt_1' }), event({ id: 'evt_2' })]));
    await surfacePersistedNotifications();
    const individual = getActiveNotifications();
    expect(individual).toHaveLength(2);

    dismissNotification(individual[0].id);
    expect(mocks.markRead).toHaveBeenCalledWith('evt_1');
    expect(mocks.setCount).toHaveBeenCalledWith(2);

    // Now a backlog: the summary banner carries no event — dismissing it is
    // a pure UI action.
    __resetForTesting();
    mocks.markRead.mockClear();
    mocks.setCount.mockClear();
    mocks.list.mockResolvedValueOnce(
      page([event({ id: 'evt_a' }), event({ id: 'evt_b' }), event({ id: 'evt_c' })]),
    );
    await surfacePersistedNotifications();
    const summary = getActiveNotifications();
    expect(summary).toHaveLength(1);

    dismissNotification(summary[0].id);
    expect(mocks.markRead).not.toHaveBeenCalled();
    expect(mocks.setCount).not.toHaveBeenCalled();
  });
});

describe('catch-up focus suppression (Notifications feed focused)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    __resetForTesting();
    mocks.list.mockReset();
    mocks.markRead.mockClear();
    mocks.setCount.mockClear();
    // The user is reading the Notifications feed when the app foregrounds.
    mocks.navRoute = { name: 'NotificationsList' };
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('surfaces nothing over the focused feed, even for a backlog', async () => {
    mocks.list.mockResolvedValueOnce(
      page([event({ id: 'evt_1' }), event({ id: 'evt_2' }), event({ id: 'evt_3' })]),
    );

    const surfaced = await surfacePersistedNotifications();

    expect(surfaced).toBe(3);
    expect(getActiveNotifications()).toHaveLength(0);
  });

  it('claims stand while suppressed — a later foreground never re-banners them', async () => {
    mocks.list.mockResolvedValue(page([event({ id: 'evt_1' }), event({ id: 'evt_2' })]));

    // Focused: claimed, not presented.
    await surfacePersistedNotifications();
    expect(getActiveNotifications()).toHaveLength(0);

    // The user leaves the feed and foregrounds again: the events were
    // already accounted for, so nothing banners now.
    mocks.navRoute = { name: 'Discover' };
    await surfacePersistedNotifications();
    expect(getActiveNotifications()).toHaveLength(0);
  });

  it('the suppression decision is read at present time, not boot time', async () => {
    // The feed is NOT focused when the poll starts; the user navigates onto
    // it while the fetch is in flight. The banner must not draw over the
    // feed that just took focus.
    mocks.navRoute = { name: 'Discover' };
    let resolvePage!: (value: { items: Record<string, unknown>[]; nextCursor: string | null }) => void;
    mocks.list.mockReturnValueOnce(
      new Promise((resolve) => {
        resolvePage = resolve;
      }),
    );

    const pending = surfacePersistedNotifications();
    mocks.navRoute = { name: 'NotificationsList' };
    resolvePage(page([event({ id: 'evt_1' }), event({ id: 'evt_2' }), event({ id: 'evt_3' })]));
    await pending;

    expect(getActiveNotifications()).toHaveLength(0);
  });
});
