import webpush from 'web-push';
import { createHash } from 'node:crypto';
import type { Pool } from 'pg';
import { config } from '../config.js';

export interface BrowserPushSubscription {
  endpoint: string;
  expirationTime?: number | null;
  keys: { p256dh: string; auth: string };
}

let vapidConfigurationValid: boolean | null = null;

export function isWebPushConfigured(): boolean {
  if (!config.webPushVapidPublicKey || !config.webPushVapidPrivateKey || !config.webPushVapidSubject) return false;
  if (vapidConfigurationValid !== null) return vapidConfigurationValid;
  try {
    webpush.setVapidDetails(config.webPushVapidSubject, config.webPushVapidPublicKey, config.webPushVapidPrivateKey);
    vapidConfigurationValid = true;
  } catch {
    vapidConfigurationValid = false;
  }
  return vapidConfigurationValid;
}

function ensureVapidConfigured(): void {
  if (!isWebPushConfigured()) throw new Error('Browser push is unavailable until VAPID is configured');
}

export function isAllowedWebPushEndpoint(endpoint: string): boolean {
  try {
    const url = new URL(endpoint);
    const approvedHost = [
      'fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com',
    ].includes(url.hostname) || url.hostname === 'notify.windows.com' || url.hostname.endsWith('.notify.windows.com');
    return url.protocol === 'https:' && !url.username && !url.password && !url.port && !url.hash && approvedHost;
  } catch {
    return false;
  }
}

export function safeWebPushNavigationUrl(route: Record<string, unknown> | null | undefined): string {
  const candidate = typeof route?.href === 'string' ? route.href : typeof route?.url === 'string' ? route.url : '/notifications';
  if (!candidate.startsWith('/') || candidate.startsWith('//')) return '/notifications';
  try {
    const resolved = new URL(candidate, 'https://thryftverse.invalid');
    return resolved.origin === 'https://thryftverse.invalid' ? `${resolved.pathname}${resolved.search}${resolved.hash}` : '/notifications';
  } catch { return '/notifications'; }
}

export function parseBrowserPushSubscription(token: string): BrowserPushSubscription {
  const value = JSON.parse(token) as Partial<BrowserPushSubscription>;
  if (typeof value.endpoint !== 'string' || !value.keys || typeof value.keys.p256dh !== 'string' || typeof value.keys.auth !== 'string') {
    throw new Error('Stored browser push subscription is invalid');
  }
  if (!isAllowedWebPushEndpoint(value.endpoint)) throw new Error('Stored browser push endpoint is not supported');
  return value as BrowserPushSubscription;
}

/** Sends one real Web Push notification. The `sent` result means the push
 * push service accepted it (HTTP 2xx); it does not claim browser display. */
export async function deliverWebPush(
  db: Pool,
  token: string,
  payload: Record<string, unknown>,
): Promise<'accepted' | 'expired'> {
  ensureVapidConfigured();
  const subscription = parseBrowserPushSubscription(token);
  try {
    const eventId = typeof payload.eventId === 'string' ? payload.eventId : JSON.stringify(payload);
    const topic = createHash('sha256').update(eventId).digest('base64url').slice(0, 32);
    await webpush.sendNotification(subscription, JSON.stringify(payload), { TTL: 60 * 60, topic });
    return 'accepted';
  } catch (error) {
    const statusCode = (error as { statusCode?: number }).statusCode;
    if (statusCode === 404 || statusCode === 410) {
      await db.query(
        `UPDATE notification_devices SET is_active = FALSE, token_status = 'expired', last_seen_at = NOW() WHERE provider = 'webpush' AND token = $1`,
        [token],
      );
      return 'expired';
    }
    throw error;
  }
}

/** Event/device idempotency shared by both API and standalone workers. The
 * event journal is updated after provider acceptance so queue retries skip
 * a browser already accepted for this event; the provider topic also
 * coalesces a retry while the message is still queued at the push service. */
export async function deliverWebPushForEvent(
  db: Pool,
  eventId: string,
  deviceId: string,
  token: string,
  payload: Record<string, unknown>,
): Promise<'accepted' | 'already_accepted' | 'expired'> {
  const prior = await db.query<{ metadata: unknown }>(
    'SELECT metadata FROM notification_events WHERE id = $1', [eventId],
  );
  const metadata = prior.rows[0]?.metadata;
  const acceptedIds = metadata && typeof metadata === 'object' && !Array.isArray(metadata)
    ? (metadata as { webPushAcceptedDeviceIds?: unknown }).webPushAcceptedDeviceIds
    : null;
  if (Array.isArray(acceptedIds) && acceptedIds.some((id) => String(id) === deviceId)) return 'already_accepted';

  const result = await deliverWebPush(db, token, payload);
  if (result === 'accepted') {
    await db.query(
      `UPDATE notification_events SET metadata = jsonb_set(
         COALESCE(metadata, '{}'::jsonb), '{webPushAcceptedDeviceIds}',
         COALESCE(metadata->'webPushAcceptedDeviceIds', '[]'::jsonb) || jsonb_build_array($2::text), TRUE
       ) WHERE id = $1`,
      [eventId, deviceId],
    );
  }
  return result;
}
