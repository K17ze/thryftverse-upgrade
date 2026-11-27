import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { useNotificationFeed } from '../hooks/notifications/useNotificationFeed';

const mocks = vi.hoisted(() => ({ list: vi.fn(), setCount: vi.fn(), userId: null as string | null }));
vi.mock('@react-navigation/native', () => ({ useFocusEffect: () => {} }));
vi.mock('react-native-gesture-handler', () => ({}));
vi.mock('../platform/realtime', () => ({ useRealtimeSafe: () => null }));
vi.mock('../store/useStore', () => ({ useStore: (select: (state: unknown) => unknown) => select({ setNotificationCount: mocks.setCount, currentUser: mocks.userId ? { id: mocks.userId } : null }) }));
vi.mock('../services/notificationsApi', () => ({ listNotificationEvents: mocks.list }));
vi.mock('../utils/haptics', () => ({ haptics: { press: vi.fn() } }));
vi.mock('../components/notifications/notificationViewModels', () => ({
  FILTER_EVENT_TYPES: { social: ['follow'] },
  mapEventToCard: (event: unknown) => event,
  aggregateNotifications: (items: unknown) => items,
  groupNotifications: (items: unknown) => items,
  flattenNotificationSections: (items: unknown) => items,
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

describe('notification feed request ordering', () => {
  it('keeps the newer filter results when an older request finishes later', async () => {
    const first = deferred<unknown>();
    const second = deferred<unknown>();
    mocks.list.mockReset().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    let feed!: ReturnType<typeof useNotificationFeed>;
    function Harness() { feed = useNotificationFeed(); return null; }
    let renderer!: ReactTestRenderer;
    await act(async () => { renderer = create(<Harness />); });
    let oldRequest!: Promise<void>;
    await act(async () => { oldRequest = feed.syncNotifications(); });
    await act(async () => { feed.setActiveFilter('unread'); });
    await act(async () => { second.resolve({ items: [{ id: 'new', read: false }], nextCursor: null, filterCounts: { unread: 1 } }); await second.promise; });
    await act(async () => { first.resolve({ items: [{ id: 'old', read: false }], nextCursor: null, filterCounts: { unread: 99 } }); await oldRequest; });
    expect(feed.notifications.map((item) => item.id)).toEqual(['new']);
    expect(mocks.setCount).toHaveBeenLastCalledWith(1);
    await act(async () => { renderer.unmount(); });
  });

  it("clears account A's rows and ignores its late response after switching accounts", async () => {
    const oldAccount = deferred<unknown>();
    const newAccount = deferred<unknown>();
    mocks.userId = 'user_a';
    mocks.setCount.mockClear();
    mocks.list.mockReset().mockReturnValueOnce(oldAccount.promise).mockReturnValueOnce(newAccount.promise);
    let feed!: ReturnType<typeof useNotificationFeed>;
    function Harness() { feed = useNotificationFeed(); return null; }
    let renderer!: ReactTestRenderer;
    await act(async () => { renderer = create(<Harness />); });
    let oldRequest!: Promise<void>;
    await act(async () => { oldRequest = feed.syncNotifications(); });

    await act(async () => {
      mocks.userId = 'user_b';
      renderer.update(<Harness />);
    });
    expect(mocks.list).toHaveBeenCalledTimes(2);

    await act(async () => {
      newAccount.resolve({ items: [{ id: 'user_b_event', read: false }], nextCursor: null, filterCounts: { unread: 1 } });
      await newAccount.promise;
    });
    await act(async () => {
      oldAccount.resolve({ items: [{ id: 'user_a_event', read: false }], nextCursor: null, filterCounts: { unread: 91 } });
      await oldRequest;
    });

    expect(feed.notifications.map((item) => item.id)).toEqual(['user_b_event']);
    expect(feed.unreadCount).toBe(1);
    expect(mocks.setCount).toHaveBeenLastCalledWith(1);
    await act(async () => { renderer.unmount(); });
    mocks.userId = null;
  });

  it('clears loading on logout and does not fetch a signed-out feed', async () => {
    const pending = deferred<unknown>();
    mocks.userId = 'user_a';
    mocks.list.mockReset().mockReturnValueOnce(pending.promise);
    let feed!: ReturnType<typeof useNotificationFeed>;
    function Harness() { feed = useNotificationFeed(); return null; }
    let renderer!: ReactTestRenderer;
    await act(async () => { renderer = create(<Harness />); });
    let oldRequest!: Promise<void>;
    await act(async () => { oldRequest = feed.syncNotifications(); });
    expect(feed.isLoading).toBe(true);

    await act(async () => {
      mocks.userId = null;
      renderer.update(<Harness />);
    });

    expect(feed.isLoading).toBe(false);
    expect(feed.notifications).toEqual([]);
    expect(mocks.list).toHaveBeenCalledTimes(1);

    await act(async () => {
      pending.resolve({ items: [{ id: 'signed_out_stale_event', read: false }], nextCursor: null });
      await oldRequest;
    });
    expect(feed.notifications).toEqual([]);
    expect(feed.isLoading).toBe(false);
    expect(mocks.list).toHaveBeenCalledTimes(1);

    await act(async () => { renderer.unmount(); });
  });
});

describe('notification feed window continuation', () => {
  it('does not re-read a page that already failed while the user scrolls', async () => {
    mocks.userId = 'user_a';
    mocks.list
      .mockReset()
      .mockResolvedValueOnce({
        items: [{ id: 'n1', read: false }],
        nextCursor: 'CURSOR_1',
        filterCounts: { unread: 1 },
      })
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({
        items: [{ id: 'n2', read: false }],
        nextCursor: null,
        filterCounts: { unread: 2 },
      });

    let feed!: ReturnType<typeof useNotificationFeed>;
    function Harness() { feed = useNotificationFeed(); return null; }
    let renderer!: ReactTestRenderer;
    await act(async () => { renderer = create(<Harness />); });
    await act(async () => { feed.syncNotifications(); });

    await act(async () => { feed.loadMore(); });
    // The rows already fetched stay; the failure is the footer's, not the feed's.
    expect(feed.notifications.map((item) => item.id)).toEqual(['n1']);
    expect(feed.loadMoreFailed).toBe(true);

    // Reaching the end of the feed is a passive ask. Left unchecked it becomes a
    // request loop against the same broken page while the user reads.
    const callsAfterFailure = mocks.list.mock.calls.length;
    await act(async () => { feed.loadMore(); feed.loadMore(); });
    expect(mocks.list.mock.calls.length).toBe(callsAfterFailure);

    // The footer's retry is deliberate, and asks for the same page.
    await act(async () => { feed.retryPage(); });
    expect(mocks.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ cursor: 'CURSOR_1' }),
    );
    expect(feed.notifications.map((item) => item.id)).toEqual(['n1', 'n2']);
    expect(feed.loadMoreFailed).toBe(false);

    await act(async () => { renderer.unmount(); });
  });
});
