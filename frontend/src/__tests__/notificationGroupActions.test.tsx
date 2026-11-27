import React from 'react';
import { act, create } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useNotificationActions } from '../hooks/notifications/useNotificationActions';
import type { NotificationCard } from '../components/notifications/notificationViewModels';

const mocks = vi.hoisted(() => ({ userId: 'a' as string | null, count: 2, mark: vi.fn(), bulkRead: vi.fn(), remove: vi.fn(), setCount: vi.fn(), show: vi.fn() }));
vi.mock('@react-navigation/native', () => ({ useNavigation: () => ({ navigate: vi.fn() }) }));
vi.mock('../context/ToastContext', () => ({ useToast: () => ({ show: mocks.show }) }));
vi.mock('../store/useStore', () => {
  const state = () => ({ currentUser: mocks.userId ? { id: mocks.userId } : null, notificationCount: mocks.count, setNotificationCount: mocks.setCount });
  return { useStore: Object.assign((select: (s: ReturnType<typeof state>) => unknown) => select(state()), { getState: state }) };
});
vi.mock('../services/notificationsApi', () => ({ markNotificationRead: mocks.mark, markAllNotificationsRead: mocks.bulkRead, deleteNotificationEvent: mocks.remove }));
vi.mock('../lib/apiClient', () => ({ ApiRequestError: class extends Error {} }));
vi.mock('../utils/notificationRouting', () => ({ resolveNotificationRoute: () => null }));
vi.mock('../i18n/i18n', () => ({ namespaceT: () => (key: string) => key }));
vi.mock('../utils/haptics', () => ({ haptics: { tap: vi.fn(), success: vi.fn() } }));

const card = (id: string, read = false) => ({ id, read, v2Event: {} } as NotificationCard);
const group = { ...card('agg:one'), aggregatedIds: ['one', 'two', 'three'], aggregatedUnreadIds: ['one', 'two'], aggregatedUnreadCount: 2 } as NotificationCard;

describe('notification group mutations', () => {
  beforeEach(() => { mocks.userId = 'a'; mocks.count = 2; vi.clearAllMocks(); });

  it('coalesces repeated mark-all presses and restores failed optimistic reads', async () => {
    let reject!: (error: Error) => void;
    mocks.bulkRead.mockReturnValue(new Promise<void>((_, fail) => { reject = fail; }));
    let actions!: ReturnType<typeof useNotificationActions>;
    let rows!: NotificationCard[];
    function Harness() {
      const [notifications, setNotifications] = React.useState([card('one'), card('two', true)]);
      rows = notifications;
      actions = useNotificationActions({ notifications, setNotifications, hasUnread: true });
      return null;
    }
    let renderer!: ReturnType<typeof create>;
    await act(async () => { renderer = create(<Harness />); });
    let pending!: Promise<void>;
    await act(async () => {
      pending = actions.handleMarkAllAsRead();
      await actions.handleMarkAllAsRead();
    });
    expect(mocks.bulkRead).toHaveBeenCalledOnce();
    expect(actions.isMarkingAllRead).toBe(true);
    expect(rows.map((row) => row.read)).toEqual([true, true]);
    await act(async () => { reject(new Error('offline')); await pending; });
    expect(actions.isMarkingAllRead).toBe(false);
    expect(rows.map((row) => row.read)).toEqual([false, true]);
    expect(mocks.show).toHaveBeenCalledWith('toasts.markAllFailed', 'error');
    await act(async () => { renderer.unmount(); });
  });
  it('marks the underlying unread members and preserves already-read members', async () => {
    mocks.mark.mockResolvedValue(undefined);
    let actions!: ReturnType<typeof useNotificationActions>;
    let rows!: NotificationCard[];
    function Harness() {
      const [notifications, setNotifications] = React.useState([card('one'), card('two'), card('three', true)]);
      rows = notifications;
      actions = useNotificationActions({ notifications, setNotifications, hasUnread: true });
      return null;
    }
    let renderer!: ReturnType<typeof create>;
    await act(async () => { renderer = create(<Harness />); });
    await act(async () => { await actions.handleSwipeMarkRead(group); });
    expect(rows.map((row) => row.read)).toEqual([true, true, true]);
    expect(mocks.mark.mock.calls.map(([id]) => id)).toEqual(['one', 'two']);
    await act(async () => { renderer.unmount(); });
  });
  it('removes all member rows immediately while group deletion is pending', async () => {
    mocks.remove.mockReturnValue(new Promise(() => {}));
    let actions!: ReturnType<typeof useNotificationActions>;
    let rows!: NotificationCard[];
    function Harness() {
      const [notifications, setNotifications] = React.useState([card('one'), card('two'), card('three', true), card('other')]);
      rows = notifications;
      actions = useNotificationActions({ notifications, setNotifications, hasUnread: true });
      return null;
    }
    let renderer!: ReturnType<typeof create>;
    await act(async () => { renderer = create(<Harness />); });
    await act(async () => { actions.handleSwipeDismiss(group); });
    expect(rows.map((row) => row.id)).toEqual(['other']);
    expect(mocks.remove.mock.calls.map(([id]) => id)).toEqual(['one', 'two', 'three']);
    await act(async () => { renderer.unmount(); });
  });
  it('requests a resync if only some grouped mark-read requests succeed', async () => {
    mocks.mark.mockImplementation((id: string) => id === 'two' ? Promise.reject(new Error('offline')) : Promise.resolve());
    const onMutated = vi.fn();
    let actions!: ReturnType<typeof useNotificationActions>;
    function Harness() {
      const [notifications, setNotifications] = React.useState([card('one'), card('two')]);
      actions = useNotificationActions({ notifications, setNotifications, hasUnread: true, onMutated });
      return null;
    }
    let renderer!: ReturnType<typeof create>;
    await act(async () => { renderer = create(<Harness />); });
    await act(async () => { await actions.handleSwipeMarkRead(group); });
    expect(onMutated).toHaveBeenCalledOnce();
    await act(async () => { renderer.unmount(); });
  });
  it('waits for all grouped writes before reconciling a partial failure', async () => {
    let finish!: () => void;
    mocks.mark.mockImplementation((id: string) => id === 'one'
      ? Promise.reject(new Error('offline'))
      : new Promise<void>((resolve) => { finish = resolve; }));
    const onMutated = vi.fn();
    let actions!: ReturnType<typeof useNotificationActions>;
    function Harness() {
      const [notifications, setNotifications] = React.useState([card('one'), card('two')]);
      actions = useNotificationActions({ notifications, setNotifications, hasUnread: true, onMutated });
      return null;
    }
    let renderer!: ReturnType<typeof create>;
    await act(async () => { renderer = create(<Harness />); });
    let pending!: Promise<void>;
    await act(async () => { pending = actions.handleSwipeMarkRead(group); await Promise.resolve(); });
    expect(onMutated).not.toHaveBeenCalled();
    await act(async () => { finish(); await pending; });
    expect(onMutated).toHaveBeenCalledOnce();
    await act(async () => { renderer.unmount(); });
  });
  it('does not restore another account’s rows when an old deletion fails', async () => {
    let reject!: (reason: Error) => void;
    mocks.remove.mockReturnValue(new Promise((_, fail) => { reject = fail; }));
    let actions!: ReturnType<typeof useNotificationActions>;
    let setRows!: React.Dispatch<React.SetStateAction<NotificationCard[]>>;
    let rows!: NotificationCard[];
    function Harness({ revision }: { revision: number }) {
      const [notifications, setNotifications] = React.useState([card('one')]);
      void revision;
      rows = notifications; setRows = setNotifications;
      actions = useNotificationActions({ notifications, setNotifications, hasUnread: true });
      return null;
    }
    let renderer!: ReturnType<typeof create>;
    await act(async () => { renderer = create(<Harness revision={0} />); });
    await act(async () => { actions.handleSwipeDismiss(card('one')); });
    await act(async () => { mocks.userId = 'b'; setRows([card('new-account')]); renderer.update(<Harness revision={1} />); });
    await act(async () => { reject(new Error('offline')); await Promise.resolve(); });
    expect(rows.map((row) => row.id)).toEqual(['new-account']);
    expect(mocks.show).not.toHaveBeenCalled();
    await act(async () => { renderer.unmount(); });
  });
});
