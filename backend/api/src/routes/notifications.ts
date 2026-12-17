import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool } from "pg";
import { z } from "zod";
import { config } from "../config.js";
import { isAllowedWebPushEndpoint, isWebPushConfigured } from "../lib/webPushDelivery.js";
import {
  NOTIFICATION_EVENT_REGISTRY,
  NOTIFICATION_FILTER_EVENT_TYPES,
  upgradeNotificationEventV2,
} from "../lib/notificationEventRegistry.js";

type NotificationInput = {
  userId: string;
  title: string;
  body: string;
  payload?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
  eventType?: string;
  actorUserId?: string;
  imageUrl?: string;
  route?: Record<string, unknown>;
  idempotencyKey?: string;
};

type NotificationRouteDependencies = {
  app: FastifyInstance;
  db: Pool;
  notificationPushCategories: readonly string[];
  queueUserNotification: (input: NotificationInput) => Promise<string | null>;
  toJsonString: (value: unknown) => string;
};

const notificationDeviceSchema = z.object({
  token: z.string().min(16).max(4096),
  provider: z.enum(["expo"]).default("expo"),
  platform: z.enum(["ios", "android", "web"]),
  appVersion: z.string().max(120).optional(),
  metadata: z.record(z.unknown()).optional(),
});

const webPushSubscriptionSchema = z.object({
  endpoint: z.string().url().max(3072),
  expirationTime: z.number().int().positive().nullable().optional(),
  keys: z.object({
    p256dh: z.string().min(32).max(256).regex(/^[A-Za-z0-9_-]+$/),
    auth: z.string().min(16).max(128).regex(/^[A-Za-z0-9_-]+$/),
  }),
});


const notificationDeviceParamsSchema = z.object({
  deviceId: z.coerce.number().int().positive(),
});

const notificationEventsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(120).default(30),
  cursor: z.string().max(2048).optional(),
  /**
   * Server-side filters — the client previously filtered ≤30 loaded rows
   * locally, so filtered counts and empty states lied past page one.
   *
   * - `eventType`: comma-separated list of concrete event types
   *   (e.g. "auction_outbid,auction_won"). Unknown types simply match no rows.
   * - `role`: V2 semantic role — expands to every registered event type with
   *   that role, so the filter tracks the registry instead of a hardcoded
   *   client-side list.
   * - `unread`: "true" restricts to events with read_at IS NULL.
   *
   * `eventType` and `role` combine by intersection when both are present.
   */
  eventType: z.string().max(2048).optional(),
  role: z
    .enum(["social", "commerce", "auction", "financial", "system"])
    .optional(),
  unread: z.enum(["true", "false"]).optional(),
});

const notificationEventParamsSchema = z.object({
  eventId: z.string().min(4).max(128),
});

const quietHourValueSchema = z.union([
  // Canonical hour-of-day form
  z.number().int().min(0).max(23),
  // "HH:mm" — minutes are accepted for forward compatibility; the stored
  // contract is hour-granular (startHour/endHour), matching the reader.
  z.string().regex(/^([01]?\d|2[0-3]):[0-5]\d$/),
]);

const quietHoursSchema = z
  .object({
    enabled: z.boolean().default(true),
    start: quietHourValueSchema.optional(),
    end: quietHourValueSchema.optional(),
    // Legacy/explicit hour fields — same storage shape the push-time
    // quiet-hours reader already consumes.
    startHour: z.number().int().min(0).max(23).optional(),
    endHour: z.number().int().min(0).max(23).optional(),
    timezone: z.string().max(64).optional(),
  })
  .refine(
    (value) =>
      (value.start ?? value.startHour) !== undefined &&
      (value.end ?? value.endHour) !== undefined,
    { message: "quietHours requires a start and end" },
  );

function toQuietHour(value: number | string): number {
  if (typeof value === "number") return value;
  return Number.parseInt(value.split(":")[0], 10);
}

const PREVIEW_POLICIES = ["full", "sender_only", "hidden"] as const;

const notificationPreferencesSchema = z.object({
  // Existing contract — per-category on/off toggles. Optional now so a
  // client can persist quiet hours / preview policy alone.
  preferences: z.record(z.boolean()).default({}),
  // Master pause — persisted as the 'master' sentinel row in
  // notification_preferences and enforced at push time by workerRuntime.
  // Absent means "leave unchanged"; GET reports true when no row exists.
  masterEnabled: z.boolean().optional(),
  // User-level quiet window, persisted to every category row (the
  // push-time reader resolves quiet_hours per category).
  // `null` clears the window.
  quietHours: z.union([quietHoursSchema, z.null()]).optional(),
  // Per-category lock-screen preview policy: full | sender_only | hidden.
  // A scalar is the user-level form — applied uniformly to every
  // category — which is what the single-toggle preferences UI sends.
  previewPolicy: z
    .union([z.enum(PREVIEW_POLICIES), z.record(z.enum(PREVIEW_POLICIES))])
    .optional(),
});

const notificationPushTestSchema = z.object({
  title: z.string().min(2).max(160),
  body: z.string().min(2).max(500),
  payload: z.record(z.unknown()).optional(),
});

const unauthorized = (reply: FastifyReply) => {
  reply.code(401);
  return { ok: false, error: "Unauthorized", code: "UNAUTHORIZED" };
};

// event type → filter bucket. Built once from the registry mirror of the
// frontend FILTER_EVENT_TYPES mapping so badge counts cover exactly the
// types the corresponding `eventType` filter would list.
const EVENT_TYPE_TO_FILTER = new Map<string, string>();
for (const [filter, types] of Object.entries(NOTIFICATION_FILTER_EVENT_TYPES)) {
  for (const type of types) {
    EVENT_TYPE_TO_FILTER.set(type, filter);
  }
}

/**
 * Badge display cap — the largest unread number a badge renders before the
 * overflow form ("99+"). 99 is the iOS app-badge convention and the cap the
 * app's badge family already renders (HomeHeader bell, AppIconButton,
 * TabNavigator inbox, the web notifications page). GET
 * /notifications/unread-count caps `displayCount` at this value; the
 * frontend badge grammar applies the same cap to its live count —
 * notificationBackendParity.test.ts locks the two constants equal so the
 * server-canonical cap and the client-rendered cap cannot drift.
 */
export const NOTIFICATION_BADGE_DISPLAY_CAP = 99;

/**
 * The urgent subset of the unread badge: exactly the events the feed's
 * "Needs attention" section buckets. Derived from the V2 registry's
 * requiresAction classification — the same field `upgradeNotificationEventV2`
 * projects onto every event row and the feed's sectioning reads — plus the
 * producer payload raise (`payload.requiresAction === true`), the exact
 * expression the V2 projection computes. No new urgency taxonomy: the badge
 * and the feed section read one classification and cannot disagree.
 *
 * Deliberately NOT workerHelpers' CRITICAL_EVENT_TYPES: that set governs
 * quiet-hours push timing (order_cancelled and safety_outcome are critical
 * but ask nothing of the reader), so counting it as "urgent" would make the
 * badge claim urgency the feed's Needs-attention section does not show.
 */
export const ACTION_REQUIRED_EVENT_TYPES: readonly string[] = Object.entries(
  NOTIFICATION_EVENT_REGISTRY,
)
  .filter(([, metadata]) => metadata.requiresAction)
  .map(([eventType]) => eventType);

/**
 * Per-filter totals for the notification feed's tab badges, keyed by the
 * frontend NotificationFilter keys ('all' | 'unread' | the
 * NOTIFICATION_FILTER_EVENT_TYPES buckets). Counts describe the user's
 * whole non-suppressed set — not the loaded page — so badges stay
 * truthful while paginating.
 */
async function loadNotificationFilterCounts(
  db: Pool,
  userId: string,
): Promise<Record<string, number>> {
  const counts: Record<string, number> = { all: 0, unread: 0 };
  for (const filter of Object.keys(NOTIFICATION_FILTER_EVENT_TYPES)) {
    counts[filter] = 0;
  }

  const result = await db.query<{
    event_type: string;
    total: string;
    unread: string;
  }>(
    `
      SELECT ne.event_type,
             COUNT(*)::text AS total,
             COUNT(*) FILTER (WHERE ne.read_at IS NULL)::text AS unread
        FROM notification_events ne
       WHERE ne.user_id = $1
         AND ne.status != 'suppressed'
       GROUP BY ne.event_type
    `,
    [userId],
  );

  for (const row of result.rows) {
    const total = Number.parseInt(row.total, 10) || 0;
    counts.all += total;
    counts.unread += Number.parseInt(row.unread, 10) || 0;
    const filter = EVENT_TYPE_TO_FILTER.get(row.event_type);
    if (filter) {
      counts[filter] += total;
    }
  }
  return counts;
}

const decodeCursor = (
  cursor: string,
): { createdAt: string; id: string } | null => {
  try {
    const decoded = Buffer.from(cursor, "base64").toString("utf8");
    const separator = decoded.lastIndexOf("|");
    if (separator <= 0 || separator === decoded.length - 1) {
      return null;
    }
    const createdAt = decoded.slice(0, separator);
    const id = decoded.slice(separator + 1);
    // PG `::text` emits '2026-01-05 14:23:45.123456+00' — normalize to ISO
    // before Date.parse so a parser regression can't 400 every page-2. The
    // space becomes 'T' AND a bare hour offset ('+00') gains its minutes:
    // Date.parse rejects '+00' (NaN), which would reject every real cursor
    // the feed itself handed out. Mirrors the offers-list codec
    // (listingOffers.ts decodeOfferListCursor) — same wire format, same fix.
    const normalized = createdAt
      .replace(' ', 'T')
      .replace(/([+-]\d{2})$/, '$1:00');
    if (!Number.isFinite(Date.parse(normalized)) || id.length > 128) {
      return null;
    }
    return { createdAt, id };
  } catch {
    return null;
  }
};

export const registerNotificationRoutes = ({
  app,
  db,
  notificationPushCategories,
  queueUserNotification,
  toJsonString,
}: NotificationRouteDependencies) => {
  app.get('/notifications/web-push/config', async (request, reply) => {
    if (!request.authUser?.userId) return unauthorized(reply);
    const configured = isWebPushConfigured();
    return { ok: true, configured, publicKey: configured ? config.webPushVapidPublicKey : null };
  });

  app.post('/notifications/web-push/subscriptions', async (request, reply) => {
    const authUserId = request.authUser?.userId;
    if (!authUserId) return unauthorized(reply);
    if (!isWebPushConfigured()) {
      reply.code(503);
      return { ok: false, error: 'Browser push is not configured', code: 'WEB_PUSH_UNAVAILABLE' };
    }
    const payload = webPushSubscriptionSchema.parse(request.body ?? {});
    if (!isAllowedWebPushEndpoint(payload.endpoint)) {
      reply.code(400);
      return { ok: false, error: 'Unsupported push service endpoint', code: 'INVALID_PUSH_ENDPOINT' };
    }
    const token = JSON.stringify({ endpoint: payload.endpoint, expirationTime: payload.expirationTime ?? null, keys: payload.keys });
    const result = await db.query<{
      id: number; user_id: string; provider: string; platform: string; is_active: boolean;
      app_version: string | null; created_at: string; last_seen_at: string;
    }>(
      `INSERT INTO notification_devices (user_id, provider, platform, token, is_active, app_version, metadata, last_seen_at)
       VALUES ($1, 'webpush', 'web', $2, TRUE, 'web', $3::jsonb, NOW())
       ON CONFLICT (token) DO UPDATE SET user_id = EXCLUDED.user_id, provider = 'webpush', platform = 'web',
         is_active = TRUE, app_version = 'web', metadata = notification_devices.metadata || EXCLUDED.metadata, last_seen_at = NOW()
       RETURNING id, user_id, provider, platform, is_active, app_version, created_at, last_seen_at`,
      [authUserId, token, toJsonString({ endpointHost: new URL(payload.endpoint).hostname })],
    );
    const row = result.rows[0];
    reply.code(201);
    return { ok: true, device: {
      id: row.id, userId: row.user_id, provider: row.provider, platform: row.platform,
      token: undefined, tokenRedacted: true, platformLabel: 'Web browser', isActive: row.is_active,
      appVersion: row.app_version, createdAt: row.created_at, lastSeenAt: row.last_seen_at,
    } };
  });

  app.post("/notifications/devices/register", async (request, reply) => {
    const authUserId = request.authUser?.userId;
    if (!authUserId) {
      return unauthorized(reply);
    }

    const payload = notificationDeviceSchema.parse(request.body ?? {});
    const result = await db.query<{
      id: number;
      user_id: string;
      provider: string;
      platform: string;
      token: string;
      is_active: boolean;
      app_version: string | null;
      created_at: string;
      last_seen_at: string;
    }>(
      `
        INSERT INTO notification_devices (
          user_id, provider, platform, token, is_active, app_version, metadata, last_seen_at
        )
        VALUES ($1, $2, $3, $4, TRUE, $5, $6::jsonb, NOW())
        ON CONFLICT (token)
        DO UPDATE
          SET
            user_id = EXCLUDED.user_id,
            provider = EXCLUDED.provider,
            platform = EXCLUDED.platform,
            is_active = TRUE,
            app_version = EXCLUDED.app_version,
            metadata = notification_devices.metadata || EXCLUDED.metadata,
            last_seen_at = NOW()
        RETURNING id, user_id, provider, platform, token, is_active, app_version,
                  created_at, last_seen_at
      `,
      [
        authUserId,
        payload.provider,
        payload.platform,
        payload.token,
        payload.appVersion ?? null,
        toJsonString(payload.metadata ?? {}),
      ],
    );
    const row = result.rows[0];

    reply.code(201);
    return {
      ok: true,
      device: {
        id: row.id,
        userId: row.user_id,
        provider: row.provider,
        platform: row.platform,
        // P0 FIX: Never return the raw push token to the client. The token
        // is a server-side credential — exposing it enables impersonation.
        // The client uses the device id for management, not the token.
        token: undefined,
        tokenRedacted: true,
        platformLabel: row.platform === 'ios' ? 'iPhone' : row.platform === 'android' ? 'Android' : 'Web',
        isActive: row.is_active,
        appVersion: row.app_version,
        createdAt: row.created_at,
        lastSeenAt: row.last_seen_at,
      },
    };
  });

  app.get("/notifications/devices", async (request, reply) => {
    const authUserId = request.authUser?.userId;
    if (!authUserId) {
      return unauthorized(reply);
    }

    const result = await db.query<{
      id: number;
      provider: string;
      platform: string;
      token: string;
      is_active: boolean;
      app_version: string | null;
      created_at: string;
      last_seen_at: string;
    }>(
      `
        SELECT id, provider, platform, token, is_active, app_version, created_at, last_seen_at
        FROM notification_devices
        WHERE user_id = $1
        ORDER BY last_seen_at DESC
      `,
      [authUserId],
    );

    return {
      ok: true,
      devices: result.rows.map((row) => ({
        id: row.id,
        provider: row.provider,
        platform: row.platform,
        // P0 FIX: Redact raw tokens. Return only a platform label for display.
        token: undefined,
        tokenRedacted: true,
        platformLabel: row.platform === 'ios' ? 'iPhone' : row.platform === 'android' ? 'Android' : 'Web',
        isActive: row.is_active,
        appVersion: row.app_version,
        createdAt: row.created_at,
        lastSeenAt: row.last_seen_at,
      })),
    };
  });

  app.delete("/notifications/devices/:deviceId", async (request, reply) => {
    const { deviceId } = notificationDeviceParamsSchema.parse(request.params);
    const userId = request.authUser?.userId;
    if (!userId) {
      return unauthorized(reply);
    }

    const deleted = await db.query(
      `
        UPDATE notification_devices
        SET is_active = FALSE, token_status = 'revoked', last_seen_at = NOW()
        WHERE user_id = $1 AND id = $2
        RETURNING id
      `,
      [userId, deviceId],
    );

    if (!deleted.rowCount) {
      reply.code(404);
      return { ok: false, error: "Notification device not found" };
    }
    return { ok: true };
  });

  app.get("/notifications/events", async (request, reply) => {
    const authUserId = request.authUser?.userId;
    if (!authUserId) {
      return unauthorized(reply);
    }

    const { limit, cursor, eventType, role, unread } =
      notificationEventsQuerySchema.parse(request.query);
    const decodedCursor = cursor ? decodeCursor(cursor) : null;
    if (cursor && !decodedCursor) {
      reply.code(400);
      return {
        ok: false,
        error: "Invalid cursor format",
        code: "INVALID_NOTIFICATION_CURSOR",
      };
    }

    // ── Server-side filter resolution ─────────────────────────────────────
    // `eventType` is a comma-separated allowlist of concrete event types.
    // `role` expands to every registry type with that semantic role. When
    // both are given the intersection applies.
    let allowedTypes: Set<string> | null = null;
    if (eventType) {
      const requested = eventType
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean);
      const invalid = requested.find(
        (value) => !/^[A-Za-z0-9_.:-]{1,80}$/.test(value),
      );
      if (invalid) {
        reply.code(400);
        return {
          ok: false,
          error: `Invalid eventType filter value: ${invalid}`,
          code: "INVALID_NOTIFICATION_FILTER",
        };
      }
      allowedTypes = new Set(requested);
    }
    if (role) {
      const roleTypes = new Set(
        Object.entries(NOTIFICATION_EVENT_REGISTRY)
          .filter(([, metadata]) => metadata.semanticRole === role)
          .map(([type]) => type),
      );
      allowedTypes = allowedTypes
        ? new Set([...allowedTypes].filter((type) => roleTypes.has(type)))
        : roleTypes;
    }

    const isFiltered = allowedTypes !== null || unread === "true";

    // A filter set that resolves to zero types can never match — return an
    // empty page without running the list query. The badge counts are still
    // emitted so the tab row keeps truthful totals.
    if (allowedTypes !== null && allowedTypes.size === 0) {
      const filterCounts = await loadNotificationFilterCounts(db, authUserId);
      return {
        ok: true,
        items: [],
        nextCursor: null,
        filteredCount: 0,
        filterCounts,
      };
    }

    // $1 = user id, $2 = the probe count (limit + 1). Filter params come next,
    // cursor params last. The extra row is the only honest way to answer
    // "is there a next page": asking for exactly `limit` and reading a full
    // page as evidence of more promises a page to a client that lands exactly
    // on a page boundary.
    const params: (string | number | string[])[] = [authUserId, limit + 1];
    const filterConditions: string[] = [];
    if (allowedTypes) {
      params.push([...allowedTypes]);
      // Backed by notification_events_type_idx (user_id, event_type, created_at).
      filterConditions.push(`AND ne.event_type = ANY($${params.length}::text[])`);
    }
    if (unread === "true") {
      filterConditions.push("AND ne.read_at IS NULL");
    }
    const cursorCondition = decodedCursor
      ? `AND (ne.created_at, ne.id) < ($${params.length + 1}::timestamptz, $${params.length + 2})`
      : "";
    if (decodedCursor) {
      params.push(decodedCursor.createdAt, decodedCursor.id);
    }

    const result = await db.query<{
      id: string;
      user_id: string;
      channel: string;
      title: string;
      body: string;
      payload: Record<string, unknown>;
      status: "queued" | "ticketed" | "sent" | "failed" | "suppressed";
      provider_message_id: string | null;
      provider_error: string | null;
      created_at: string;
      sent_at: string | null;
      event_type: string;
      actor_user_id: string | null;
      read_at: string | null;
      image_url: string | null;
      route: Record<string, unknown> | null;
      actor_username: string | null;
      actor_display_name: string | null;
      actor_avatar: string | null;
    }>(
      `
        SELECT
          ne.id,
          ne.user_id,
          ne.channel,
          ne.title,
          ne.body,
          ne.payload,
          ne.status,
          ne.provider_message_id,
          ne.provider_error,
          ne.created_at::text,
          ne.sent_at::text,
          ne.event_type,
          ne.actor_user_id,
          ne.read_at::text,
          ne.image_url,
          ne.route,
          u.username AS actor_username,
          u.display_name AS actor_display_name,
          u.avatar AS actor_avatar
        FROM notification_events ne
        LEFT JOIN users u ON u.id = ne.actor_user_id
        WHERE ne.user_id = $1
          AND ne.status != 'suppressed'
        ${filterConditions.join("\n          ")}
        ${cursorCondition}
        ORDER BY ne.created_at DESC, ne.id DESC
        LIMIT $2
      `,
      params,
    );

    // When a filter is active the client needs the real match count, not the
    // size of the first page. The count ignores the cursor (it describes the
    // whole filtered set, like a filtered list header).
    let filteredCount: number | undefined;
    if (isFiltered) {
      const countParams: (string | string[])[] = [authUserId];
      const countConditions: string[] = [];
      if (allowedTypes) {
        countParams.push([...allowedTypes]);
        countConditions.push(`AND ne.event_type = ANY($${countParams.length}::text[])`);
      }
      if (unread === "true") {
        countConditions.push("AND ne.read_at IS NULL");
      }
      const countResult = await db.query<{ count: string }>(
        `
          SELECT COUNT(*)::text AS count
          FROM notification_events ne
          WHERE ne.user_id = $1
            AND ne.status != 'suppressed'
          ${countConditions.join("\n            ")}
        `,
        countParams,
      );
      filteredCount = Number.parseInt(countResult.rows[0].count, 10) || 0;
    }

    // The probe row is never serialized: the response carries `limit` rows and
    // the extra one only decides whether a cursor is offered.
    const hasMore = result.rows.length > limit;
    const windowRows = hasMore ? result.rows.slice(0, limit) : result.rows;

    const items = windowRows.map((row) => {
      const base = {
        id: row.id,
        userId: row.user_id,
        channel: row.channel,
        title: row.title,
        body: row.body,
        payload: row.payload,
        status: row.status,
        providerMessageId: row.provider_message_id,
        providerError: row.provider_error,
        createdAt: row.created_at,
        sentAt: row.sent_at,
        eventType: row.event_type,
        actorUserId: row.actor_user_id,
        actorUsername: row.actor_username,
        actorDisplayName: row.actor_display_name,
        actorAvatar: row.actor_avatar,
        readAt: row.read_at,
        imageUrl: row.image_url,
        route: row.route,
      };
      // Phase 5 V2: include structured semantic fields so the frontend
      // never needs to infer category from title/body text.
      return upgradeNotificationEventV2(base);
    });

    // The cursor names the last row this response actually carried, and it is
    // offered only when the probe proved a row exists beyond it. A feed that
    // ends mid-page says so instead of sending the client one request into an
    // empty page.
    const last = hasMore ? items.at(-1) : undefined;
    const nextCursor = last
      ? Buffer.from(`${last.createdAt}|${last.id}`).toString("base64")
      : null;

    // `filteredCount` is only present when a filter param was supplied —
    // additive field, the unfiltered response shape is unchanged.
    // `filterCounts` is always present: the client renders per-filter tab
    // badges from it, so it cannot be gated on the active filter.
    const filterCounts = await loadNotificationFilterCounts(db, authUserId);
    return { ok: true, items, nextCursor, filteredCount, filterCounts };
  });

  app.get("/notifications/unread-count", async (request, reply) => {
    const authUserId = request.authUser?.userId;
    if (!authUserId) {
      return unauthorized(reply);
    }

    // One pass, two counts: the raw unread total and its action-required
    // subset. The FILTER predicate is the V2 projection's requiresAction
    // expression verbatim — registry action types, plus a producer that
    // raised this particular event (`payload.requiresAction === true`) — so
    // `urgentCount` and the feed's "Needs attention" section can never
    // disagree. `displayCount` is the badge-ready cap (iOS convention: 99);
    // `urgentCount` stays the raw subset count — the cap is a display
    // concern, and a consumer that renders it caps it the same way.
    const result = await db.query<{ count: string; urgent: string }>(
      `
        SELECT COUNT(*)::text AS count,
               COUNT(*) FILTER (
                 WHERE ne.event_type = ANY($2::text[])
                    OR ne.payload->'requiresAction' = 'true'::jsonb
               )::text AS urgent
          FROM notification_events ne
         WHERE ne.user_id = $1 AND ne.read_at IS NULL AND ne.status != 'suppressed'
      `,
      [authUserId, ACTION_REQUIRED_EVENT_TYPES],
    );

    const unreadCount = Number.parseInt(result.rows[0].count, 10) || 0;
    const urgentCount = Number.parseInt(result.rows[0].urgent, 10) || 0;

    return {
      ok: true,
      unreadCount,
      urgentCount,
      displayCount: Math.min(unreadCount, NOTIFICATION_BADGE_DISPLAY_CAP),
    };
  });

  app.post("/notifications/events/:eventId/read", async (request, reply) => {
    const authUserId = request.authUser?.userId;
    if (!authUserId) {
      return unauthorized(reply);
    }

    const { eventId } = notificationEventParamsSchema.parse(request.params);
    const updated = await db.query(
      `
        UPDATE notification_events
        SET read_at = NOW()
        WHERE id = $1 AND user_id = $2 AND read_at IS NULL
        RETURNING id
      `,
      [eventId, authUserId],
    );

    if (!updated.rowCount) {
      reply.code(404);
      return {
        ok: false,
        error: "Notification not found or already read",
        code: "NOTIFICATION_NOT_FOUND",
      };
    }
    return { ok: true };
  });

  app.post("/notifications/read-all", async (request, reply) => {
    const authUserId = request.authUser?.userId;
    if (!authUserId) {
      return unauthorized(reply);
    }

    await db.query(
      "UPDATE notification_events SET read_at = NOW() WHERE user_id = $1 AND read_at IS NULL",
      [authUserId],
    );
    return { ok: true };
  });

  app.delete("/notifications/events/:eventId", async (request, reply) => {
    const authUserId = request.authUser?.userId;
    if (!authUserId) {
      return unauthorized(reply);
    }

    const { eventId } = notificationEventParamsSchema.parse(request.params);
    const deleted = await db.query(
      `
        DELETE FROM notification_events
        WHERE id = $1 AND user_id = $2
        RETURNING id
      `,
      [eventId, authUserId],
    );

    if (!deleted.rowCount) {
      reply.code(404);
      return {
        ok: false,
        error: "Notification not found",
        code: "NOTIFICATION_NOT_FOUND",
      };
    }
    return { ok: true };
  });

  app.get("/notifications/preferences", async (request, reply) => {
    const authUserId = request.authUser?.userId;
    if (!authUserId) {
      return unauthorized(reply);
    }

    const result = await db.query<{
      category: string;
      enabled: boolean;
      preview_policy: string;
      quiet_hours: Record<string, unknown> | null;
    }>(
      `
        SELECT category, enabled, preview_policy, quiet_hours
        FROM notification_preferences
        WHERE user_id = $1
        ORDER BY category
      `,
      [authUserId],
    );
    const storedPreferences = new Map(
      result.rows.map((row) => [row.category, row.enabled] as const),
    );
    const preferences = Object.fromEntries(
      notificationPushCategories.map((category) => [
        category,
        storedPreferences.get(category) ?? true,
      ]),
    );

    // Per-category preview policies (default 'full' per column default) and
    // the user-level quiet-hours window — quiet_hours is written uniformly
    // across category rows, so the first non-null row represents it.
    const previewPolicies = Object.fromEntries(
      notificationPushCategories.map((category) => [
        category,
        result.rows.find((row) => row.category === category)?.preview_policy ??
          "full",
      ]),
    );
    const quietHoursRow = result.rows.find((row) => row.quiet_hours != null);

    // Scalar form for single-toggle clients: the uniform value when every
    // category agrees; 'sender_only' honestly reports a mixed posture.
    const policyValues = Object.values(previewPolicies);
    const previewPolicy = policyValues.every((v) => v === policyValues[0])
      ? policyValues[0]
      : "sender_only";

    return {
      ok: true,
      preferences,
      previewPolicies,
      previewPolicy,
      quietHours: quietHoursRow?.quiet_hours ?? null,
      // 'master' is a sentinel row outside notificationPushCategories —
      // absent means the user never paused, i.e. enabled.
      masterEnabled: storedPreferences.get("master") ?? true,
    };
  });

  const upsertNotificationPreferences = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ) => {
    const authUserId = request.authUser?.userId;
    if (!authUserId) {
      return unauthorized(reply);
    }

    const payload = notificationPreferencesSchema.parse(request.body ?? {});
    const entries = Object.entries(payload.preferences);
    const invalidCategory = entries.find(
      ([category]) => !notificationPushCategories.includes(category),
    );
    if (invalidCategory) {
      reply.code(400);
      return {
        ok: false,
        error: `Invalid category: ${invalidCategory[0]}`,
        code: "INVALID_PREFERENCE_CATEGORY",
      };
    }
    const previewEntries = Object.entries(
      typeof payload.previewPolicy === "string"
        ? Object.fromEntries(
            notificationPushCategories.map((category) => [
              category,
              payload.previewPolicy as string,
            ]),
          )
        : (payload.previewPolicy ?? {}),
    );
    const invalidPreviewCategory = previewEntries.find(
      ([category]) => !notificationPushCategories.includes(category),
    );
    if (invalidPreviewCategory) {
      reply.code(400);
      return {
        ok: false,
        error: `Invalid category: ${invalidPreviewCategory[0]}`,
        code: "INVALID_PREFERENCE_CATEGORY",
      };
    }

    const hasWrites =
      entries.length > 0 ||
      previewEntries.length > 0 ||
      payload.quietHours !== undefined ||
      payload.masterEnabled !== undefined;

    if (hasWrites) {
      const client = await db.connect();
      try {
        await client.query("BEGIN");
        if (payload.masterEnabled !== undefined) {
          // Master pause — sentinel 'master' row, enforced at push time by
          // workerRuntime.queueUserNotification. Like a per-category
          // opt-out it marks events 'suppressed' (reason 'master_paused'),
          // which also hides them from the feed — the same scope the
          // category toggles already have.
          await client.query(
            `
              INSERT INTO notification_preferences (user_id, category, enabled, updated_at, revision)
              VALUES ($1, 'master', $2, NOW(), 1)
              ON CONFLICT (user_id, category)
              DO UPDATE SET enabled = EXCLUDED.enabled, updated_at = NOW(), revision = notification_preferences.revision + 1
            `,
            [authUserId, payload.masterEnabled],
          );
        }
        for (const [category, enabled] of entries) {
          await client.query(
            `
              INSERT INTO notification_preferences (user_id, category, enabled, updated_at, revision)
              VALUES ($1, $2, $3, NOW(), 1)
              ON CONFLICT (user_id, category)
              DO UPDATE SET enabled = EXCLUDED.enabled, updated_at = NOW(), revision = notification_preferences.revision + 1
            `,
            [authUserId, category, enabled],
          );
        }
        for (const [category, previewPolicy] of previewEntries) {
          await client.query(
            `
              INSERT INTO notification_preferences (user_id, category, enabled, updated_at, revision, preview_policy)
              VALUES ($1, $2, TRUE, NOW(), 1, $3)
              ON CONFLICT (user_id, category)
              DO UPDATE SET preview_policy = EXCLUDED.preview_policy, updated_at = NOW(), revision = notification_preferences.revision + 1
            `,
            [authUserId, category, previewPolicy],
          );
        }
        if (payload.quietHours !== undefined) {
          // Quiet hours are user-level, but the push-time reader resolves
          // quiet_hours on the event's category row — so the same window is
          // written uniformly across every category row for this user.
          const quietHoursValue =
            payload.quietHours === null
              ? null
              : toJsonString({
                  enabled: payload.quietHours.enabled,
                  startHour: toQuietHour(
                    payload.quietHours.start ?? payload.quietHours.startHour!,
                  ),
                  endHour: toQuietHour(
                    payload.quietHours.end ?? payload.quietHours.endHour!,
                  ),
                  ...(payload.quietHours.timezone
                    ? { timezone: payload.quietHours.timezone }
                    : {}),
                });
          for (const category of notificationPushCategories) {
            await client.query(
              `
                INSERT INTO notification_preferences (user_id, category, enabled, updated_at, revision, quiet_hours)
                VALUES ($1, $2, TRUE, NOW(), 1, $3::jsonb)
                ON CONFLICT (user_id, category)
                DO UPDATE SET quiet_hours = EXCLUDED.quiet_hours, updated_at = NOW(), revision = notification_preferences.revision + 1
              `,
              [authUserId, category, quietHoursValue],
            );
          }
        }
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    }

    return { ok: true };
  };

  app.put("/notifications/preferences", upsertNotificationPreferences);
  // Native clients POST preference writes; the contract is identical to PUT.
  app.post("/notifications/preferences", upsertNotificationPreferences);

  app.post("/notifications/push/test", async (request, reply) => {
    const authUserId = request.authUser?.userId;
    if (!authUserId) {
      return unauthorized(reply);
    }

    const payload = notificationPushTestSchema.parse(request.body ?? {});
    const eventId = await queueUserNotification({
      userId: authUserId,
      title: payload.title,
      body: payload.body,
      eventType: "generic",
      payload: payload.payload,
      metadata: { source: "manual_test" },
    });

    reply.code(202);
    return { ok: true, eventId, status: "queued" };
  });
};
