import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';

/**
 * RN-report G8 — banner read-state truth.
 *
 * A persisted notification surfaced as a banner stays unread until the user
 * ENGAGES with it. The old dismissNotification marked the event read on ANY
 * dismissal — including the auto-dismiss timer — so a banner that timed out
 * after 4s consumed the unread state of an event the user may never have
 * seen, and the feed lost it.
 */

const mocks = vi.hoisted(() => ({
  markRead: vi.fn(() => Promise.resolve()),
  setCount: vi.fn(),
}));

vi.mock('../services/notificationsApi', () => ({
  markNotificationRead: mocks.markRead,
  listNotificationEvents: vi.fn(),
}));
vi.mock('../store/useStore', () => ({
  useStore: Object.assign(
    (select: (s: unknown) => unknown) =>
      select({ notificationCount: 3, setNotificationCount: mocks.setCount }),
    { getState: () => ({ notificationCount: 3, setNotificationCount: mocks.setCount }) },
  ),
}));
vi.mock('../i18n/i18n', () => ({ namespaceT: () => (key: string) => key }));

import {
  showNotification,
  dismissNotification,
  getActiveNotifications,
  __resetForTesting,
} from '../services/inAppNotificationsApi';

function persistedBanner(duration = 50) {
  return showNotification({
    type: 'info',
    title: 'Order update',
    body: 'Your order shipped',
    duration,
    priority: 'normal',
    persistedEventId: 'evt_persisted_1',
  });
}

describe('in-app banner read-state contract (G8)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    __resetForTesting();
    mocks.markRead.mockClear();
    mocks.setCount.mockClear();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('auto-expiry leaves the persisted event unread and the badge intact', async () => {
    persistedBanner(50);
    expect(getActiveNotifications()).toHaveLength(1);

    // Let the auto-dismiss timer fire.
    await vi.advanceTimersByTimeAsync(60);

    expect(getActiveNotifications()).toHaveLength(0);
    expect(mocks.markRead).not.toHaveBeenCalled();
    expect(mocks.setCount).not.toHaveBeenCalled();
  });

  it('manual dismiss marks the persisted event read and drops the badge', () => {
    const id = persistedBanner(0); // sticky — no auto-dismiss
    dismissNotification(id);

    expect(getActiveNotifications()).toHaveLength(0);
    expect(mocks.markRead).toHaveBeenCalledWith('evt_persisted_1');
    expect(mocks.setCount).toHaveBeenCalledWith(2);
  });

  it('surfacing a banner alone never marks the event read', () => {
    persistedBanner(0);
    // Still queued and visible — nothing has been consumed.
    expect(getActiveNotifications()).toHaveLength(1);
    expect(mocks.markRead).not.toHaveBeenCalled();
    expect(mocks.setCount).not.toHaveBeenCalled();
  });
});
