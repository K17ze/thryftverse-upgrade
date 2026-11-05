import Fastify from 'fastify';
import type { FastifyRequest } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';

const allowlisted = vi.hoisted(() => vi.fn((endpoint: string) => endpoint.startsWith('https://fcm.googleapis.com/')));
vi.mock('../config.js', () => ({ config: { webPushVapidPublicKey: 'public-vapid-key' } }));
vi.mock('../lib/webPushDelivery.js', () => ({
  isWebPushConfigured: () => true,
  isAllowedWebPushEndpoint: allowlisted,
}));

import { registerNotificationRoutes } from './notifications.js';

describe('web-push subscription registration route', () => {
  let app: ReturnType<typeof Fastify> | null = null;
  afterEach(async () => { await app?.close(); app = null; });

  it('stores an allowed subscription for the authenticated owner and redacts it in the response', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [{
      id: 91, user_id: 'owner-a', provider: 'webpush', platform: 'web', is_active: true,
      app_version: 'web', created_at: 'created', last_seen_at: 'seen',
    }], rowCount: 1 });
    app = Fastify({ logger: false });
    app.addHook('preHandler', async (request: FastifyRequest) => {
      if (request.headers['x-user-id']) (request as unknown as { authUser: { userId: string } }).authUser = { userId: String(request.headers['x-user-id']) };
    });
    registerNotificationRoutes({ app, db: { query } as never, notificationPushCategories: [], queueUserNotification: async () => null, toJsonString: (value) => JSON.stringify(value) });

    const response = await app.inject({ method: 'POST', url: '/notifications/web-push/subscriptions', headers: { 'x-user-id': 'owner-a' }, payload: {
      endpoint: 'https://fcm.googleapis.com/fcm/send/private-endpoint', expirationTime: null,
      keys: { p256dh: 'A'.repeat(44), auth: 'B'.repeat(24) },
    } });
    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({ ok: true, device: { id: 91, userId: 'owner-a', provider: 'webpush', platform: 'web', tokenRedacted: true } });
    expect(JSON.stringify(response.json())).not.toContain('private-endpoint');
    expect(query).toHaveBeenCalledWith(expect.stringContaining("VALUES ($1, 'webpush', 'web'"), [
      'owner-a',
      JSON.stringify({ endpoint: 'https://fcm.googleapis.com/fcm/send/private-endpoint', expirationTime: null, keys: { p256dh: 'A'.repeat(44), auth: 'B'.repeat(24) } }),
      JSON.stringify({ endpointHost: 'fcm.googleapis.com' }),
    ]);
  });

  it('rejects untrusted endpoints before writing any device record', async () => {
    const query = vi.fn();
    app = Fastify({ logger: false });
    app.addHook('preHandler', async (request: FastifyRequest) => { (request as unknown as { authUser: { userId: string } }).authUser = { userId: 'owner-a' }; });
    registerNotificationRoutes({ app, db: { query } as never, notificationPushCategories: [], queueUserNotification: async () => null, toJsonString: (value) => JSON.stringify(value) });
    const response = await app.inject({ method: 'POST', url: '/notifications/web-push/subscriptions', payload: {
      endpoint: 'https://attacker.invalid/subscription', keys: { p256dh: 'A'.repeat(44), auth: 'B'.repeat(24) },
    } });
    expect(response.statusCode).toBe(400);
    expect(query).not.toHaveBeenCalled();
  });
});
