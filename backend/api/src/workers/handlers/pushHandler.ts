/**
 * Push notification queue job handler.
 *
 * Extracted verbatim from `src/index.ts` (`processPushQueueJob`). Uses the
 * shared `db` pool singleton and lib modules directly so it is self-contained
 * and does not reference any `src/index.ts` local variables.
 */
import { config } from '../../config.js';
import { db } from '../../db/pool.js';
import { recordPushDelivery, recordPushTicketError } from '../../lib/metrics.js';
import { publishRealtimeEvent } from '../../lib/realtime.js';
import { toJsonString, mapEventTypeToChannelId, mapEventTypeToInterruptionLevel, mapEventTypeToRelevanceScore, mapEventToPushCategory, mapEventTypeToIosCategory, projectPushPreview } from '../../lib/workerHelpers.js';
import type { PushJobData } from '../../lib/queues.js';
import { deliverWebPushForEvent, safeWebPushNavigationUrl } from '../../lib/webPushDelivery.js';

export type PushHandlerDeps = {
  /** Injected for symmetry with the other handlers; push delivery uses the shared db singleton. */
};

/**
 * G5: Derive an iOS thread identifier from the event type and payload so
 * related notifications stack into a group instead of flooding the lock
 * screen. Messages from the same conversation, events for the same order,
 * and bids on the same auction are grouped together.
 */
function deriveThreadIdentifier(eventType: string, payload: Record<string, unknown>): string | undefined {
  if (eventType === 'chat_message') {
    const conversationId = typeof payload.conversationId === 'string' ? payload.conversationId : null;
    return conversationId ? `msg:${conversationId}` : undefined;
  }
  if (eventType.startsWith('order_')) {
    const orderId = typeof payload.orderId === 'string' ? payload.orderId : null;
    return orderId ? `order:${orderId}` : undefined;
  }
  if (eventType.startsWith('auction_')) {
    const auctionId = typeof payload.auctionId === 'string' ? payload.auctionId : null;
    const listingId = typeof payload.listingId === 'string' ? payload.listingId : null;
    return auctionId ? `auction:${auctionId}` : listingId ? `auction:${listingId}` : undefined;
  }
  // No grouping for social, price drops, or generic news
  return undefined;
}

export async function processPushQueueJob(job: PushJobData): Promise<void> {
  const devicesResult = await db.query<{
    id: string;
    token: string;
    provider: string;
    platform: string;
  }>(
    `
      SELECT id::text AS id, token, provider, platform
      FROM notification_devices
      WHERE user_id = $1
        AND is_active = TRUE
      ORDER BY last_seen_at DESC
    `,
    [job.userId]
  );

  if (!devicesResult.rowCount) {
    await db.query(
      `
        UPDATE notification_events
        SET
          status = 'failed',
          provider_error = $2,
          metadata = metadata || $3::jsonb
        WHERE id = $1
      `,
      [job.eventId, 'no_active_device', toJsonString({ reason: 'No active device token' })]
    );

    recordPushDelivery({ provider: 'expo', status: 'failed' });
    return;
  }

  const expoResponses: Array<Record<string, unknown>> = [];
  const webPushResponses: Array<Record<string, unknown>> = [];
  let webPushAcceptedCount = 0;
  let webPushErrorCount = 0;
  const ticketIdTokenPairs: Array<{ ticketId: string; token: string }> = [];
  const tokensToRevoke: string[] = [];
  let ticketedCount = 0;
  let ticketErrorCount = 0;

  // Preview policy enforcement — transform title/body based on user preference.
  // 'full': show actual title and body (default)
  // 'sender_only': show title but replace body with generic text
  // 'hidden': replace both title and body with generic text
  let pushTitle = job.title;
  let pushBody = job.body;
  const previewCategory = mapEventToPushCategory(job.eventType ?? 'generic');
  if (previewCategory) {
    const previewResult = await db.query<{ preview_policy: string }>(
      `SELECT preview_policy FROM notification_preferences WHERE user_id = $1 AND category = $2 LIMIT 1`,
      [job.userId, previewCategory]
    );
    const policy = previewResult.rows[0]?.preview_policy ?? 'full';
    ({ title: pushTitle, body: pushBody } = projectPushPreview(pushTitle, pushBody, policy));
  }

  for (const device of devicesResult.rows.filter((item) => item.provider === 'webpush')) {
    try {
      const delivery = await deliverWebPushForEvent(db, job.eventId, device.id, device.token, {
        title: pushTitle,
        body: pushBody,
        eventId: job.eventId,
        eventType: job.eventType ?? 'generic',
        url: safeWebPushNavigationUrl(job.route),
      });
      if (delivery === 'accepted' || delivery === 'already_accepted') webPushAcceptedCount += 1;
      webPushResponses.push({ provider: 'webpush', status: delivery });
    } catch (error) {
      webPushErrorCount += 1;
      webPushResponses.push({ provider: 'webpush', status: 'failed', errorCode: (error as { statusCode?: number }).statusCode ?? 'send_failed' });
    }
  }
  if (devicesResult.rows.some((item) => item.provider === 'webpush')) {
    recordPushDelivery({ provider: 'webpush', status: webPushAcceptedCount > 0 ? 'accepted' : 'failed' });
  }

  // Per-device send idempotency — BullMQ retries (attempts: 4) re-execute
  // the whole send loop after transient failures. Skip devices that
  // already hold a ticket for this event so a retry cannot double-push.
  const priorTickets = await db.query<{ provider_ticket_ids: unknown }>(
    `SELECT provider_ticket_ids FROM notification_events WHERE id = $1`,
    [job.eventId]
  );
  const alreadyTicketedTokens = new Set<string>();
  const priorPairs = priorTickets.rows[0]?.provider_ticket_ids;
  if (Array.isArray(priorPairs)) {
    for (const pair of priorPairs) {
      const token = pair && typeof pair === 'object'
        ? (pair as { token?: string }).token
        : undefined;
      if (token) alreadyTicketedTokens.add(token);
    }
  }

  for (const device of devicesResult.rows.filter((item) => item.provider !== 'webpush')) {
    if (alreadyTicketedTokens.has(device.token)) continue;
    try {
      const response = await fetch(config.expoPushApiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: toJsonString({
          to: device.token,
          title: pushTitle,
          body: pushBody,
          // P0 FIX: Map event type to the correct Android channel ID.
          // Previously all notifications went to 'default', ignoring the
          // per-category channels the user configured on their device.
          channelId: mapEventTypeToChannelId(job.eventType ?? 'generic'),
          // G5: iOS notification category — triggers inline action buttons
          // (Reply, Track, View bid, etc.) registered in App.tsx.
          category: mapEventTypeToIosCategory(job.eventType ?? 'generic') ?? undefined,
          // G5: iOS thread identifier — groups related notifications so they
          // stack instead of flooding the lock screen. Messages from the same
          // conversation, events for the same order, and bids on the same
          // auction are grouped together.
          threadIdentifier: deriveThreadIdentifier(job.eventType ?? 'generic', job.payload ?? {}),
          // iOS interruption level — timeSensitive breaks through Focus
          interruptionLevel: mapEventTypeToInterruptionLevel(job.eventType ?? 'generic'),
          // iOS relevance score for Notification Summary ranking (0.0–1.0)
          relevanceScore: mapEventTypeToRelevanceScore(job.eventType ?? 'generic'),
          data: {
            ...(job.payload ?? {}),
            eventId: job.eventId,
            eventType: job.eventType ?? 'generic',
            actorUserId: job.actorUserId ?? null,
            route: job.route ?? null,
          },
        }),
        // Expo push API — bound the request so a hung provider does not
        // stall the notification worker.
        signal: AbortSignal.timeout(10_000),
      });

      if (!response.ok) {
        // HTTP 4xx/5xx — entire request failed for this device
        expoResponses.push({
          token: device.token,
          provider: device.provider,
          platform: device.platform,
          ok: false,
          error: `http_${response.status}`,
        });
        ticketErrorCount += 1;
        continue;
      }

      const payload = (await response.json()) as Record<string, unknown>;
      // Expo returns { data: [tickets...] } for array sends, or { data: ticket }
      // for single sends. We send one per device, so data is a single ticket
      // or an array with one element.
      const tickets = Array.isArray(payload.data) ? payload.data : [payload.data];

      for (const ticket of tickets) {
        const t = ticket as Record<string, unknown>;
        const ticketStatus = t.status as string;
        const ticketId = t.id as string | undefined;
        const ticketMessage = t.message as string | undefined;
        const ticketDetails = t.details as Record<string, unknown> | undefined;
        const ticketError = ticketDetails?.error as string | undefined;

        expoResponses.push({
          token: device.token,
          provider: device.provider,
          platform: device.platform,
          ticketStatus,
          ticketId: ticketId ?? null,
          message: ticketMessage ?? null,
          error: ticketError ?? null,
          ok: ticketStatus === 'ok',
        });

        if (ticketStatus === 'ok' && ticketId) {
          ticketIdTokenPairs.push({ ticketId, token: device.token });
          ticketedCount += 1;
        } else {
          ticketErrorCount += 1;
          recordPushTicketError({ provider: 'expo', error: ticketError ?? 'unknown' });
          // DeviceNotRegistered — revoke the token immediately
          if (ticketError === 'DeviceNotRegistered') {
            tokensToRevoke.push(device.token);
          }
        }
      }
    } catch (error) {
      expoResponses.push({
        token: device.token,
        provider: device.provider,
        platform: device.platform,
        ok: false,
        error: (error as Error).message,
      });
      ticketErrorCount += 1;
    }
  }

  // Revoke DeviceNotRegistered tokens
  if (tokensToRevoke.length > 0) {
    await db.query(
      `UPDATE notification_devices
       SET is_active = FALSE, token_status = 'not_registered', last_seen_at = NOW()
       WHERE token = ANY($1::text[])`,
      [tokensToRevoke]
    );
  }

  // P0 FIX: Use 'ticketed' instead of 'sent'. A ticket status=ok means Expo
  // accepted the payload, NOT that the device received it. The actual delivery
  // status is only known after checking the push receipt. The event transitions
  // to 'sent' only after the receipt reconciler confirms receipt status=ok.
  // Merge prior tickets so a retry's empty send-loop can't overwrite them
  // or downgrade the status to 'failed'.
  const priorTicketPairs = (Array.isArray(priorPairs) ? priorPairs : [])
    .filter((pair) => pair && typeof pair === 'object' && (pair as { ticketId?: string }).ticketId)
    .map((pair) => pair as { ticketId: string; token: string });
  const mergedTicketPairs = [...priorTicketPairs, ...ticketIdTokenPairs];
  const totalTicketed = ticketedCount + priorTicketPairs.length;
  const status = totalTicketed > 0 ? 'ticketed' : webPushAcceptedCount > 0 ? 'accepted' : 'failed';
  const firstTicketId = mergedTicketPairs[0]?.ticketId ?? null;

  await db.query(
    `
      UPDATE notification_events
      SET
        status = $2,
        sent_at = CASE WHEN $2 = 'sent' THEN NOW() ELSE sent_at END,
        provider_message_id = COALESCE(provider_message_id, $3),
        provider_ticket_ids = $4::jsonb,
        provider_error = CASE WHEN $2 = 'failed' THEN $5 ELSE NULL END,
        metadata = metadata || $6::jsonb
      WHERE id = $1
    `,
    [
      job.eventId,
      status,
      firstTicketId,
      toJsonString(mergedTicketPairs),
      totalTicketed > 0 ? null : 'delivery_failed',
      toJsonString({
        providerResponses: expoResponses,
        webPushResponses,
        webPushAcceptedCount,
        webPushErrorCount,
        ticketedCount,
        ticketErrorCount,
        tokensRevoked: tokensToRevoke.length,
      }),
    ]
  );

  if (devicesResult.rows.some((item) => item.provider !== 'webpush')) {
    recordPushDelivery({
      provider: 'expo',
      status: ticketedCount > 0 ? 'ticketed' : 'failed',
    });
  }

  publishRealtimeEvent({
    topic: `notifications.user:${job.userId}`,
    type: ticketedCount > 0 ? 'notification.ticketed' : status === 'accepted' ? 'notification.accepted' : 'notification.failed',
    userId: job.userId,
    payload: {
      id: job.eventId,
      title: job.title,
      body: job.body,
      ticketedCount,
      ticketErrorCount,
      webPushAcceptedCount,
      webPushErrorCount,
    },
  });
}
