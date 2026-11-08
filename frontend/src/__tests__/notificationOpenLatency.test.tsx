import React from 'react';
import { act, create } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { useNotificationActions } from '../hooks/notifications/useNotificationActions';
import type { NotificationCard } from '../components/notifications/notificationViewModels';
const mocks = vi.hoisted(() => ({ navigate: vi.fn(), markRead: vi.fn(), setCount: vi.fn() }));
vi.mock('@react-navigation/native', () => ({ useNavigation: () => ({ navigate: mocks.navigate }) }));
vi.mock('../context/ToastContext', () => ({ useToast: () => ({ show: vi.fn() }) }));
vi.mock('../store/useStore', () => ({ useStore: Object.assign((select: (s: unknown) => unknown) => select({ setNotificationCount: mocks.setCount }), { getState: () => ({ notificationCount: 1 }) }) }));
vi.mock('../services/notificationsApi', () => ({ markNotificationRead: mocks.markRead, markAllNotificationsRead: vi.fn(), deleteNotificationEvent: vi.fn() }));
vi.mock('../lib/apiClient', () => ({ ApiRequestError: class extends Error {} }));
vi.mock('../utils/notificationRouting', () => ({ resolveNotificationRoute: () => ({ screen: 'ItemDetail', params: { id: 'item-1' } }) }));
vi.mock('../i18n/i18n', () => ({ namespaceT: () => (key: string) => key }));
vi.mock('../utils/haptics', () => ({ haptics: { tap: vi.fn(), success: vi.fn() } }));
describe('opening notifications', () => {
  it('navigates while the mark-read request is still pending', async () => {
    let finish!: () => void;
    mocks.markRead.mockReturnValue(new Promise<void>((resolve) => { finish = resolve; }));
    let actions!: ReturnType<typeof useNotificationActions>;
    const notification = { id: 'event-1', read: false, route: {}, payload: {}, v2Event: {} } as NotificationCard;
    function Harness() {
      const [notifications, setNotifications] = React.useState([notification]);
      actions = useNotificationActions({ notifications, setNotifications, hasUnread: true });
      return null;
    }
    let renderer!: ReturnType<typeof create>;
    await act(async () => { renderer = create(<Harness />); });
    await act(async () => { actions.handleOpenNotification(notification); });
    expect(mocks.navigate).toHaveBeenCalledWith('ItemDetail', { id: 'item-1' });
    expect(mocks.setCount).not.toHaveBeenCalled();
    await act(async () => { finish(); await Promise.resolve(); });
    expect(mocks.setCount).toHaveBeenCalledWith(0);
    await act(async () => { renderer.unmount(); });
  });
});
