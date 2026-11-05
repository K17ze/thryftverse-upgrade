import { afterEach, describe, expect, it, vi } from 'vitest';

const push = vi.hoisted(() => ({ setVapidDetails: vi.fn(), sendNotification: vi.fn() }));
vi.mock('web-push', () => ({ default: push }));
vi.mock('../config.js', () => ({ config: {
  webPushVapidPublicKey: 'public-key',
  webPushVapidPrivateKey: 'private-key',
  webPushVapidSubject: 'mailto:push@example.com',
} }));

import { deliverWebPush, deliverWebPushForEvent, isAllowedWebPushEndpoint, parseBrowserPushSubscription, safeWebPushNavigationUrl } from './webPushDelivery.js';

const token = JSON.stringify({ endpoint: 'https://fcm.googleapis.com/fcm/send/subscription-token', keys: { p256dh: 'A'.repeat(44), auth: 'B'.repeat(24) } });

afterEach(() => vi.clearAllMocks());

describe('browser push delivery boundary', () => {
  it('accepts only HTTPS push-provider hosts and same-origin path targets', () => {
    expect(isAllowedWebPushEndpoint('https://updates.push.services.mozilla.com/a')).toBe(true);
    expect(isAllowedWebPushEndpoint('https://wns2.notify.windows.com/a')).toBe(true);
    expect(isAllowedWebPushEndpoint('http://fcm.googleapis.com/a')).toBe(false);
    expect(isAllowedWebPushEndpoint('https://127.0.0.1/a')).toBe(false);
    expect(safeWebPushNavigationUrl({ href: '/orders/order-1?tab=updates' })).toBe('/orders/order-1?tab=updates');
    expect(safeWebPushNavigationUrl({ url: '//attacker.example/path' })).toBe('/notifications');
    expect(safeWebPushNavigationUrl({ url: 'https://attacker.example/path' })).toBe('/notifications');
    expect(parseBrowserPushSubscription(token).keys.auth).toBe('B'.repeat(24));
  });

  it('sets VAPID and sends the encrypted browser payload through web-push', async () => {
    push.sendNotification.mockResolvedValue({ statusCode: 201 });
    const db = { query: vi.fn() } as never;
    await expect(deliverWebPush(db, token, { title: 'Order update', body: 'Your order shipped', url: '/orders/1' })).resolves.toBe('accepted');
    expect(push.setVapidDetails).toHaveBeenCalledWith('mailto:push@example.com', 'public-key', 'private-key');
    expect(push.sendNotification).toHaveBeenCalledWith(expect.objectContaining({ endpoint: expect.stringContaining('fcm.googleapis.com') }), JSON.stringify({ title: 'Order update', body: 'Your order shipped', url: '/orders/1' }), { TTL: 3600, topic: expect.any(String) });
  });

  it('records acceptance per event/device and suppresses queue replays', async () => {
    push.sendNotification.mockResolvedValue({ statusCode: 201 });
    let metadata: Record<string, unknown> = {};
    const query = vi.fn(async (sql: string) => {
      if (sql.startsWith('SELECT metadata')) return { rows: [{ metadata }], rowCount: 1 };
      if (sql.startsWith('UPDATE notification_events')) {
        metadata = { webPushAcceptedDeviceIds: [...((metadata.webPushAcceptedDeviceIds as string[] | undefined) ?? []), '91'] };
      }
      return { rows: [], rowCount: 1 };
    });
    const db = { query } as never;
    await expect(deliverWebPushForEvent(db, 'event-1', '91', token, { eventId: 'event-1', title: 'A', body: 'B' })).resolves.toBe('accepted');
    await expect(deliverWebPushForEvent(db, 'event-1', '91', token, { eventId: 'event-1', title: 'A', body: 'B' })).resolves.toBe('already_accepted');
    expect(push.sendNotification).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("'{webPushAcceptedDeviceIds}'"), ['event-1', '91']);
  });

  it('revokes an expired subscription on provider 404/410 instead of retrying it forever', async () => {
    push.sendNotification.mockRejectedValue({ statusCode: 410 });
    const query = vi.fn().mockResolvedValue({ rowCount: 1, rows: [] });
    await expect(deliverWebPush({ query } as never, token, { title: 'n', body: 'b' })).resolves.toBe('expired');
    expect(query).toHaveBeenCalledWith(expect.stringContaining("token_status = 'expired'"), [token]);
  });
});
