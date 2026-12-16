import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi, beforeEach } from 'vitest';

/**
 * The unread-badge split: raw total / action-required subset / display cap.
 *
 * The store's `notificationCount` stays the RAW unread total — every
 * propagation path (realtime bump, mark-read decrement, feed resync) does
 * arithmetic on it — so the badge caps it at render time
 * (`notificationBadgeLabel`, the same 99 the server applies to
 * `displayCount`; parity-locked in notificationBackendParity.test.ts). The
 * urgent subset is payload-only: no badge surface renders notification
 * urgency today, so no client-side urgent state is invented here that could
 * drift from the server's classification.
 */

const mocks = vi.hoisted(() => ({
  fetchJson: vi.fn(),
  setCount: vi.fn(),
  storeState: {
    notificationCount: 0,
    setNotificationCount: null as unknown as (count: number) => void,
    isAuthenticated: true,
  },
}));

vi.mock('../lib/apiClient', () => ({ fetchJson: mocks.fetchJson }));

vi.mock('../store/useStore', () => ({
  useStore: Object.assign(
    (select: (state: typeof mocks.storeState) => unknown) =>
      select({ ...mocks.storeState, setNotificationCount: mocks.setCount }),
    { getState: () => ({ ...mocks.storeState, setNotificationCount: mocks.setCount }) },
  ),
}));

import { getUnreadCount } from '../services/notificationsApi';
import { useUnreadNotificationCount } from '../hooks/useUnreadNotificationCount';
import {
  notificationBadgeLabel,
  NOTIFICATION_BADGE_DISPLAY_CAP,
} from '../components/notifications/notificationViewModels';

describe('getUnreadCount — the split payload', () => {
  beforeEach(() => {
    mocks.fetchJson.mockReset();
  });

  it('returns the raw total, the urgent subset and the display cap', async () => {
    mocks.fetchJson.mockResolvedValue({
      ok: true,
      unreadCount: 12,
      urgentCount: 3,
      displayCount: 12,
    });

    await expect(getUnreadCount()).resolves.toEqual({
      unreadCount: 12,
      urgentCount: 3,
      displayCount: 12,
    });
    expect(mocks.fetchJson).toHaveBeenCalledWith('/notifications/unread-count');
  });

  it('treats a pre-split backend as unknown urgency, not zero', async () => {
    // Fail-closed: an absent urgentCount means the backend never said —
    // null tells a consumer "unknown", never "nothing urgent".
    mocks.fetchJson.mockResolvedValue({ ok: true, unreadCount: 7 });

    await expect(getUnreadCount()).resolves.toEqual({
      unreadCount: 7,
      urgentCount: null,
      // The raw total is the honest stand-in for the display number.
      displayCount: 7,
    });
  });
});

describe('notificationBadgeLabel — the display-capped badge form', () => {
  it('renders nothing at zero so the caller hides the badge', () => {
    expect(notificationBadgeLabel(0)).toBeNull();
    expect(notificationBadgeLabel(-3)).toBeNull();
  });

  it('renders the count up to the cap and the overflow form past it', () => {
    expect(notificationBadgeLabel(1)).toBe('1');
    expect(notificationBadgeLabel(12)).toBe('12');
    expect(notificationBadgeLabel(NOTIFICATION_BADGE_DISPLAY_CAP)).toBe('99');
    expect(notificationBadgeLabel(100)).toBe('99+');
    expect(notificationBadgeLabel(250)).toBe('99+');
  });
});

describe('useUnreadNotificationCount — badge propagation', () => {
  beforeEach(() => {
    mocks.fetchJson.mockReset();
    mocks.setCount.mockReset();
    mocks.storeState.isAuthenticated = true;
  });

  it('stores the raw unread total, not the display-capped value', async () => {
    // 150 raw / 7 urgent / 99 capped — the store must receive 150: the
    // mark-read and realtime paths subtract from it, and capping it here
    // would corrupt every downstream decrement.
    mocks.fetchJson.mockResolvedValue({
      ok: true,
      unreadCount: 150,
      urgentCount: 7,
      displayCount: 99,
    });

    let renderer!: ReactTestRenderer;
    function Harness() {
      useUnreadNotificationCount();
      return null;
    }
    await act(async () => {
      renderer = create(<Harness />);
    });
    await act(async () => {});

    expect(mocks.fetchJson).toHaveBeenCalledTimes(1);
    expect(mocks.setCount).toHaveBeenCalledWith(150);

    await act(async () => {
      renderer.unmount();
    });
  });

  it('resets the badge and skips the fetch when signed out', async () => {
    mocks.storeState.isAuthenticated = false;

    let renderer!: ReactTestRenderer;
    function Harness() {
      useUnreadNotificationCount();
      return null;
    }
    await act(async () => {
      renderer = create(<Harness />);
    });
    await act(async () => {});

    expect(mocks.setCount).toHaveBeenCalledWith(0);
    expect(mocks.fetchJson).not.toHaveBeenCalled();

    await act(async () => {
      renderer.unmount();
    });
    mocks.storeState.isAuthenticated = true;
  });
});