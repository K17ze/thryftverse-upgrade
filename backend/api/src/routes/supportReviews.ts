import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { z } from "zod";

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

type SupportReviewRouteDependencies = {
  app: FastifyInstance;
  db: Pool;
  createApiError: (code: string, message: string) => Error;
  queueUserNotification: (input: NotificationInput) => Promise<string | null>;
};

const supportTicketBodySchema = z.object({
  orderId: z.string().min(4).max(64),
  topicId: z.string().min(1).max(64),
  topicLabel: z.string().min(1).max(120),
  details: z.string().min(1).max(2000),
  evidenceMediaUrls: z.array(z.string().url()).max(5).optional(),
});

// A version-4 UUID is the wire format for client-generated high-entropy keys.
// Its constrained shape also makes the deterministic ticket id safe to persist
// in the existing TEXT primary key without a new table.
const supportTicketIdempotencyKeySchema = z.string()
  .uuid()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);

const orderIdParamsSchema = z.object({
  orderId: z.string().min(4).max(64),
});

const supportTicketIdParamsSchema = z.object({
  ticketId: z.string().min(4).max(120),
});

const supportTicketStatusSchema = z.object({
  status: z.enum(["open", "resolved", "closed"]),
});

const orderReviewBodySchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().min(1).max(2000).optional(),
  photoUrls: z.array(z.string().url()).max(4).optional(),
});

/**
 * Every submitted media URL must reference one of the requester's own
 * finalized uploads — arbitrary external URLs must never be persisted and
 * rendered inside the app. Mirrors the avatar/cover gate in users.ts.
 * Returns the subset of `urls` the user does not own.
 */
async function findUnownedMediaUrls(
  db: Pool,
  userId: string,
  urls: string[],
): Promise<string[]> {
  if (urls.length === 0) return [];
  // canonical_url lives on media_assets (joined via media_asset_id), not on
  // upload_finalizations — both URL shapes must be matched.
  const ownedCheck = await db.query<{ public_url: string | null; canonical_url: string | null }>(
    `SELECT uf.public_url, ma.canonical_url
     FROM upload_finalizations uf
     LEFT JOIN media_assets ma ON ma.id = uf.media_asset_id
     WHERE uf.owner_id = $1
       AND (uf.public_url = ANY($2) OR ma.canonical_url = ANY($2))`,
    [userId, urls],
  );
  const ownedUrls = new Set<string>();
  for (const row of ownedCheck.rows) {
    if (row.public_url) ownedUrls.add(row.public_url);
    if (row.canonical_url) ownedUrls.add(row.canonical_url);
  }
  return urls.filter((u) => !ownedUrls.has(u));
}

const reviewResponseBodySchema = z.object({
  text: z.string().min(1).max(500),
});

const reviewIdParamsSchema = z.object({
  reviewId: z.string().min(4).max(120),
});

const reviewReportBodySchema = z.object({
  reason: z.enum([
    "fake_or_incentivized",
    "harmful_or_abusive",
    "personal_data",
    "spam",
    "off_topic",
    "other",
  ]),
  details: z.string().max(1000).optional(),
});

const reviewReportsQueueQuerySchema = z.object({
  status: z.enum(["open", "actioned", "dismissed"]).default("open"),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().optional(),
});

const reviewModerationBodySchema = z.object({
  action: z.enum(["remove", "restore", "escalate", "warn_seller", "dismiss_report"]),
  reason: z.string().min(1).max(2000),
  policyReference: z.string().max(200).optional(),
});

const reviewAppealBodySchema = z.object({
  appealedActionId: z.string().min(4).max(120),
  grounds: z.enum(["factual_error", "policy_misapplied", "new_evidence", "proportionality"]),
  details: z.string().max(2000).optional(),
});

const reviewIncentiveDisclosureBodySchema = z.object({
  incentiveType: z.enum([
    "discount",
    "cashback",
    "free_item",
    "loyalty_points",
    "future_credit",
    "other",
  ]),
  description: z.string().min(1).max(2000),
});

type SupportTicketRow = {
  id: string;
  order_id: string;
  topic_id: string;
  topic_label: string;
  details: string;
  status: string;
  evidence_media_urls: string[] | null;
  created_at: string;
  updated_at: string;
};

const serializeSupportTicket = (row: SupportTicketRow) => ({
  id: row.id,
  orderId: row.order_id,
  topicId: row.topic_id,
  topicLabel: row.topic_label,
  details: row.details,
  status: row.status,
  evidenceMediaUrls: row.evidence_media_urls ?? [],
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

export const registerSupportReviewRoutes = ({
  app,
  db,
  createApiError,
  queueUserNotification,
}: SupportReviewRouteDependencies) => {
  app.post("/support/tickets", async (request, reply) => {
    const payload = supportTicketBodySchema.parse(request.body);
    const userId = request.authUser?.userId;

    if (!userId) {
      reply.code(401);
      return { ok: false, error: "Unauthorized", code: "UNAUTHORIZED" };
    }

    const rawIdempotencyKey = request.headers["idempotency-key"];
    const parsedIdempotencyKey = rawIdempotencyKey === undefined
      ? undefined
      : supportTicketIdempotencyKeySchema.safeParse(rawIdempotencyKey);
    if (parsedIdempotencyKey && !parsedIdempotencyKey.success) {
      reply.code(400);
      return {
        ok: false,
        error: "Idempotency-Key must be a version-4 UUID",
        code: "INVALID_IDEMPOTENCY_KEY",
      };
    }
    const idempotencyKey = parsedIdempotencyKey?.success
      ? parsedIdempotencyKey.data.toLowerCase()
      : undefined;
    const ticketId = idempotencyKey
      ? `ticket_${crypto.createHash("sha256").update(userId).update("\0").update(idempotencyKey).digest("hex")}`
      : `ticket_${crypto.randomUUID()}`;
    const evidenceUrls = payload.evidenceMediaUrls ?? [];

    const client = await db.connect();
    let createdTicket: SupportTicketRow | null = null;
    let orderParties: { buyer_id: string; seller_id: string } | null = null;
    try {
      await client.query("BEGIN");
      const orderResult = await client.query<{ id: string; buyer_id: string; seller_id: string }>(
        `SELECT id, buyer_id, seller_id FROM orders
         WHERE id = $1 AND (buyer_id = $2 OR seller_id = $2)
         LIMIT 1 FOR UPDATE`,
        [payload.orderId, userId],
      );

      if (!orderResult.rowCount) {
        await client.query("ROLLBACK");
        reply.code(403);
        return {
          ok: false,
          error: "Order not found or not accessible",
          code: "ORDER_ACCESS_DENIED",
        };
      }
      orderParties = orderResult.rows[0];

      // A keyed retry is resolved before the open-ticket gate. Its deterministic
      // primary key is scoped to this authenticated owner and the key itself,
      // while the stored request fields prove that the key was not recycled.
      if (idempotencyKey) {
        const replay = await client.query<SupportTicketRow>(
          `SELECT id, order_id, topic_id, topic_label, details, status,
                  evidence_media_urls, created_at, updated_at
           FROM support_tickets WHERE id = $1 AND user_id = $2 LIMIT 1`,
          [ticketId, userId],
        );
        if (replay.rowCount) {
          await client.query("COMMIT");
          const row = replay.rows[0];
          const sameRequest = row.order_id === payload.orderId
            && row.topic_id === payload.topicId
            && row.topic_label === payload.topicLabel
            && row.details === payload.details
            && JSON.stringify(row.evidence_media_urls ?? []) === JSON.stringify(evidenceUrls);
          if (!sameRequest) {
            reply.code(409);
            return {
              ok: false,
              error: "Idempotency key was already used with a different support ticket request",
              code: "IDEMPOTENCY_KEY_REUSED",
            };
          }
          reply.code(200);
          return { ok: true, ticket: serializeSupportTicket(row) };
        }
      }

      const existingOpen = await client.query<{ id: string }>(
        `SELECT id FROM support_tickets
         WHERE user_id = $1 AND order_id = $2 AND status = 'open'
         LIMIT 1`,
        [userId, payload.orderId],
      );

      if (existingOpen.rowCount) {
        await client.query("ROLLBACK");
        reply.code(409);
        return {
          ok: false,
          error: "You already have an open request for this order. Please close it before creating a new one.",
          code: "RESOLUTION_ALREADY_OPEN",
          ticketId: existingOpen.rows[0].id,
        };
      }

      const unownedEvidence = await findUnownedMediaUrls(db, userId, evidenceUrls);
      if (unownedEvidence.length > 0) {
        await client.query("ROLLBACK");
        reply.code(422);
        return {
          ok: false,
          error: "Evidence media must come from your own uploads",
          code: "MEDIA_NOT_OWNED",
        };
      }

      const inserted = await client.query<SupportTicketRow>(
        `INSERT INTO support_tickets (
           id, user_id, order_id, topic_id, topic_label, details, status,
           evidence_media_urls, created_at, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, 'open', $7, NOW(), NOW())
         RETURNING id, order_id, topic_id, topic_label, details, status,
                   evidence_media_urls, created_at, updated_at`,
        [ticketId, userId, payload.orderId, payload.topicId, payload.topicLabel, payload.details, evidenceUrls],
      );
      createdTicket = inserted.rows[0];
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }

    if (!createdTicket || !orderParties) throw new Error("Support ticket transaction completed without its canonical row");
    const otherPartyId = orderParties.buyer_id === userId
      ? orderParties.seller_id
      : orderParties.buyer_id;
    try {
      await queueUserNotification({
        userId: otherPartyId,
        title: "Support request opened",
        body: `A support request was opened for order: ${payload.topicLabel}`,
        eventType: "resolution_opened",
        actorUserId: userId,
        payload: {
          orderId: payload.orderId,
          topicLabel: payload.topicLabel,
        },
        route: { screen: "OrderDetail", params: { orderId: payload.orderId } },
        idempotencyKey: `resolution_opened_${ticketId}`,
        metadata: { source: "support_ticket" },
      });
    } catch (error) {
      app.log.error(
        { err: error, ticketId },
        "Failed to queue resolution_opened notification",
      );
    }

    reply.code(201);
    return { ok: true, ticket: serializeSupportTicket(createdTicket) };
  });

  app.get("/support/tickets", async (request) => {
    const userId = request.authUser?.userId;
    if (!userId) {
      throw createApiError("UNAUTHORIZED", "Unauthorized");
    }

    const result = await db.query<SupportTicketRow>(
      `
        SELECT id, order_id, topic_id, topic_label, details, status,
               evidence_media_urls, created_at, updated_at
        FROM support_tickets
        WHERE user_id = $1
        ORDER BY created_at DESC
      `,
      [userId],
    );

    return {
      ok: true,
      tickets: result.rows.map(serializeSupportTicket),
    };
  });

  app.get("/support/tickets/order/:orderId", async (request) => {
    const { orderId } = orderIdParamsSchema.parse(request.params);
    const userId = request.authUser?.userId;
    if (!userId) {
      throw createApiError("UNAUTHORIZED", "Unauthorized");
    }

    const result = await db.query<SupportTicketRow>(
      `
        SELECT id, order_id, topic_id, topic_label, details, status,
               evidence_media_urls, created_at, updated_at
        FROM support_tickets
        WHERE user_id = $1 AND order_id = $2
        ORDER BY created_at DESC
      `,
      [userId, orderId],
    );

    return {
      ok: true,
      tickets: result.rows.map(serializeSupportTicket),
    };
  });

  app.patch("/support/tickets/:ticketId/status", async (request, reply) => {
    const { ticketId } = supportTicketIdParamsSchema.parse(request.params);
    const { status } = supportTicketStatusSchema.parse(request.body);
    const userId = request.authUser?.userId;

    if (!userId) {
      reply.code(401);
      return { ok: false, error: "Unauthorized" };
    }

    const result = await db.query<SupportTicketRow>(
      `
        UPDATE support_tickets
        SET status = $1, updated_at = NOW()
        WHERE id = $2 AND user_id = $3
        RETURNING id, order_id, topic_id, topic_label, details, status,
                  evidence_media_urls, created_at, updated_at
      `,
      [status, ticketId, userId],
    );

    if (!result.rowCount) {
      reply.code(404);
      return { ok: false, error: "Ticket not found" };
    }

    return { ok: true, ticket: serializeSupportTicket(result.rows[0]) };
  });

  app.get("/orders/:orderId/review", async (request, reply) => {
    const { orderId } = orderIdParamsSchema.parse(request.params);
    const userId = request.authUser?.userId;

    if (!userId) {
      reply.code(401);
      return { ok: false, error: "Unauthorized", code: "UNAUTHORIZED" };
    }

    const orderResult = await db.query<{ buyer_id: string; seller_id: string }>(
      "SELECT buyer_id, seller_id FROM orders WHERE id = $1 LIMIT 1",
      [orderId],
    );

    if (!orderResult.rowCount) {
      reply.code(404);
      return { ok: false, error: "Order not found", code: "ORDER_NOT_FOUND" };
    }

    const order = orderResult.rows[0];
    if (order.buyer_id !== userId && order.seller_id !== userId) {
      reply.code(403);
      return {
        ok: false,
        error: "Order not accessible",
        code: "ORDER_ACCESS_DENIED",
      };
    }

    const reviewResult = await db.query<{
      id: string;
      rating: number;
      comment: string | null;
      is_auto: boolean;
      auto_reason: string | null;
      created_at: string;
      updated_at: string;
    }>(
      `SELECT id, rating, comment, is_auto, auto_reason, created_at, updated_at
       FROM order_reviews
       WHERE order_id = $1
       LIMIT 1`,
      [orderId],
    );

    if (!reviewResult.rowCount) {
      return { ok: true, review: null };
    }

    const row = reviewResult.rows[0];

    // Fetch media and seller response for the review.
    const [mediaResult, responseResult] = await Promise.all([
      db.query<{ media_url: string; position: number }>(
        `SELECT media_url, position FROM review_media
         WHERE review_id = $1 AND moderation_state = 'published'
         ORDER BY position`,
        [row.id],
      ),
      db.query<{ body: string; created_at: string }>(
        `SELECT body, created_at FROM review_responses
         WHERE review_id = $1 LIMIT 1`,
        [row.id],
      ),
    ]);

    return {
      ok: true,
      review: {
        id: row.id,
        orderId,
        rating: row.rating,
        comment: row.comment,
        photoUrls: mediaResult.rows.length > 0
          ? mediaResult.rows.map((m) => m.media_url)
          : undefined,
        sellerResponse: responseResult.rows[0]
          ? {
              text: responseResult.rows[0].body,
              createdAt: responseResult.rows[0].created_at,
            }
          : undefined,
        // Truthful provenance: auto rows are platform-generated feedback,
        // never buyer-authored reviews. Surfaces must render this.
        isAuto: row.is_auto === true,
        autoReason: row.auto_reason,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      },
    };
  });

  app.post("/orders/:orderId/review", async (request, reply) => {
    const { orderId } = orderIdParamsSchema.parse(request.params);
    const body = orderReviewBodySchema.parse(request.body);
    const userId = request.authUser?.userId;

    if (!userId) {
      reply.code(401);
      return { ok: false, error: "Unauthorized", code: "UNAUTHORIZED" };
    }

    const orderResult = await db.query<{
      buyer_id: string;
      seller_id: string;
      status: string;
    }>("SELECT buyer_id, seller_id, status FROM orders WHERE id = $1 LIMIT 1", [
      orderId,
    ]);

    if (!orderResult.rowCount) {
      reply.code(404);
      return { ok: false, error: "Order not found", code: "ORDER_NOT_FOUND" };
    }

    const order = orderResult.rows[0];
    if (order.buyer_id !== userId) {
      reply.code(403);
      return {
        ok: false,
        error: "Only the buyer can review this order",
        code: "ORDER_ACCESS_DENIED",
      };
    }

    if (order.status !== "delivered" && order.status !== "completed") {
      reply.code(409);
      return {
        ok: false,
        error: "Reviews are only allowed after delivery",
        code: "ORDER_ACTION_NOT_ALLOWED",
      };
    }

    // Idempotency: if an Idempotency-Key header is present, check for an
    // existing review first and return it rather than erroring. This makes
    // retries safe after network drops (unknown-outcome → safe replay).
    const idempotencyKey = (request.headers["idempotency-key"] as string | undefined)?.trim();

    const existingReview = await db.query<{ id: string; is_auto: boolean }>(
      "SELECT id, is_auto FROM order_reviews WHERE order_id = $1 LIMIT 1",
      [orderId],
    );
    const existing = existingReview.rows[0] ?? null;

    if (existing && existing.is_auto !== true) {
      // A buyer-authored review already exists. If an idempotency key is
      // present, this is a safe replay — return the existing review with
      // 200 instead of 409.
      if (idempotencyKey) {
        const existingRow = await db.query<{
          id: string;
          rating: number;
          comment: string | null;
          is_auto: boolean;
          auto_reason: string | null;
          created_at: string;
          updated_at: string;
        }>(
          `SELECT id, rating, comment, is_auto, auto_reason, created_at, updated_at
           FROM order_reviews WHERE order_id = $1 LIMIT 1`,
          [orderId],
        );
        const row = existingRow.rows[0];
        const mediaRows = await db.query<{ media_url: string; position: number }>(
          `SELECT media_url, position FROM review_media WHERE review_id = $1 ORDER BY position`,
          [row.id],
        );
        return {
          ok: true,
          review: {
            id: row.id,
            orderId,
            rating: row.rating,
            comment: row.comment,
            photoUrls: mediaRows.rows.map((m) => m.media_url),
            isAuto: row.is_auto === true,
            autoReason: row.auto_reason,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
          },
        };
      }
      reply.code(409);
      return {
        ok: false,
        error: "A review already exists for this order",
        code: "REVIEW_ALREADY_EXISTS",
      };
    }

    // An existing is_auto row is platform-generated placeholder feedback,
    // NOT a buyer submission — the buyer's POST supersedes it in place.
    // Updating the same row keeps UNIQUE(order_id) intact and preserves the
    // review id so dedupe/idempotent replays stay stable. Crucially, an
    // is_auto row is never echoed back as if the buyer authored it.
    const photoUrls = body.photoUrls ?? [];

    // Provenance: review photos must be URLs from the reviewer's own uploads
    // — previously any external URL was accepted into review_media and then
    // rendered on public seller profiles. Same gate as avatar/cover URLs.
    const unownedPhotos = await findUnownedMediaUrls(db, userId, photoUrls);
    if (unownedPhotos.length > 0) {
      reply.code(422);
      return {
        ok: false,
        error: "Review photos must come from your own uploads",
        code: "MEDIA_NOT_OWNED",
      };
    }

    let reviewId = `review_${crypto.randomUUID()}`;
    let supersededAutoReview = false;
    let supersededCreatedAt: string | null = null;

    // Insert/update review + media atomically on ONE checked-out connection
    // — running BEGIN/COMMIT on the Pool would scatter statements across
    // arbitrary pooled connections and could leak an open transaction.
    const client = await db.connect();
    try {
      await client.query("BEGIN");

      if (existing) {
        // Supersede the auto row in place. The `is_auto = TRUE` guard makes
        // the update conditional: if a buyer review raced in between the
        // check and this write, zero rows match and we 409 below.
        const updated = await client.query<{ id: string; created_at: string }>(
          `UPDATE order_reviews
           SET rating = $2,
               comment = $3,
               reviewer_id = $4,
               is_auto = FALSE,
               auto_reason = NULL,
               updated_at = NOW()
           WHERE id = $1 AND is_auto = TRUE
           RETURNING id, created_at::text`,
          [existing.id, body.rating, body.comment ?? null, userId],
        );

        if (!updated.rowCount) {
          await client.query("ROLLBACK");
          reply.code(409);
          return {
            ok: false,
            error: "A review already exists for this order",
            code: "REVIEW_ALREADY_EXISTS",
          };
        }

        reviewId = existing.id;
        supersededAutoReview = true;
        supersededCreatedAt = updated.rows[0].created_at;

        // Replace any media left on the auto row with the buyer's photos.
        await client.query("DELETE FROM review_media WHERE review_id = $1", [
          reviewId,
        ]);
      } else {
        const inserted = await client.query<{ id: string }>(
          `INSERT INTO order_reviews (
             id, order_id, reviewer_id, seller_id, rating, comment, created_at, updated_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW())
           ON CONFLICT (order_id) DO NOTHING
           RETURNING id`,
          [
            reviewId,
            orderId,
            userId,
            order.seller_id,
            body.rating,
            body.comment ?? null,
          ],
        );

        if (!inserted.rowCount) {
          // A review landed between the check and the insert (concurrent
          // sweep or buyer retry). If it is an auto row, supersede it in
          // place; otherwise it is a real buyer review → 409.
          const raced = await client.query<{ id: string; is_auto: boolean }>(
            "SELECT id, is_auto FROM order_reviews WHERE order_id = $1 LIMIT 1",
            [orderId],
          );
          const racedRow = raced.rows[0];
          const updated = racedRow?.is_auto === true
            ? await client.query<{ id: string; created_at: string }>(
                `UPDATE order_reviews
                 SET rating = $2,
                     comment = $3,
                     reviewer_id = $4,
                     is_auto = FALSE,
                     auto_reason = NULL,
                     updated_at = NOW()
                 WHERE id = $1 AND is_auto = TRUE
                 RETURNING id, created_at::text`,
                [racedRow.id, body.rating, body.comment ?? null, userId],
              )
            : { rowCount: 0, rows: [] as { id: string; created_at: string }[] };

          if (!updated.rowCount) {
            await client.query("ROLLBACK");
            reply.code(409);
            return {
              ok: false,
              error: "A review already exists for this order",
              code: "REVIEW_ALREADY_EXISTS",
            };
          }

          reviewId = racedRow!.id;
          supersededAutoReview = true;
          supersededCreatedAt = updated.rows[0].created_at;
          await client.query("DELETE FROM review_media WHERE review_id = $1", [
            reviewId,
          ]);
        }
      }

      // Persist media if provided.
      for (let i = 0; i < photoUrls.length; i++) {
        const mediaId = `revmedia_${crypto.randomUUID()}`;
        await client.query(
          `INSERT INTO review_media (id, review_id, media_url, position, created_at)
           VALUES ($1, $2, $3, $4, NOW())`,
          [mediaId, reviewId, photoUrls[i], i],
        );
      }

      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }

    try {
      await queueUserNotification({
        userId: order.seller_id,
        title: "New review received",
        body: body.comment
          ? `You received a ${body.rating}-star review: "${body.comment.slice(0, 80)}"`
          : `You received a ${body.rating}-star review`,
        eventType: "review_received",
        actorUserId: userId,
        payload: { reviewId, orderId, rating: body.rating },
        route: { screen: "OrderDetail", params: { orderId } },
        idempotencyKey: `review_received_${orderId}`,
        metadata: { source: "order_review" },
      });
    } catch (error) {
      app.log.error(
        { err: error, reviewId },
        "Failed to queue review_received notification",
      );
    }

    // 200 (not 201) when the buyer's review superseded a platform auto row —
    // it is an in-place update of an existing record, and the flag lets
    // callers distinguish "created" from "replaced automatic feedback".
    reply.code(supersededAutoReview ? 200 : 201);
    const now = new Date().toISOString();
    return {
      ok: true,
      supersededAutoReview,
      review: {
        id: reviewId,
        orderId,
        rating: body.rating,
        comment: body.comment ?? null,
        photoUrls: photoUrls.length > 0 ? photoUrls : undefined,
        // A buyer-submitted review is never platform-generated.
        isAuto: false,
        autoReason: null,
        createdAt: supersededCreatedAt ?? now,
        updatedAt: now,
      },
    };
  });

  // ── Seller response to a review ────────────────────────────────────────────
  // A seller may publish one public response per review. The response is
  // versioned — each edit creates an immutable revision row.
  app.post("/reviews/:reviewId/response", async (request, reply) => {
    const { reviewId } = reviewIdParamsSchema.parse(request.params);
    const body = reviewResponseBodySchema.parse(request.body);
    const userId = request.authUser?.userId;

    if (!userId) {
      reply.code(401);
      return { ok: false, error: "Unauthorized", code: "UNAUTHORIZED" };
    }

    // Verify the review exists and the user is the seller of the reviewed order.
    const reviewResult = await db.query<{
      id: string;
      seller_id: string;
      order_id: string;
    }>(
      `SELECT r.id, r.seller_id, r.order_id
       FROM order_reviews r
       WHERE r.id = $1 LIMIT 1`,
      [reviewId],
    );

    if (!reviewResult.rowCount) {
      reply.code(404);
      return { ok: false, error: "Review not found", code: "REVIEW_NOT_FOUND" };
    }

    const review = reviewResult.rows[0];
    if (review.seller_id !== userId) {
      reply.code(403);
      return {
        ok: false,
        error: "Only the seller of this order can respond",
        code: "RESPONSE_NOT_AUTHORIZED",
      };
    }

    // Check for existing response (one per review).
    const existingResponse = await db.query<{ id: string; edit_until: string }>(
      "SELECT id, edit_until FROM review_responses WHERE review_id = $1 LIMIT 1",
      [reviewId],
    );

    if (existingResponse.rowCount) {
      const existing = existingResponse.rows[0];
      // Allow editing within the edit window.
      if (new Date(existing.edit_until) < new Date()) {
        reply.code(409);
        return {
          ok: false,
          error: "The response edit window has closed",
          code: "RESPONSE_WINDOW_CLOSED",
        };
      }

      // Update the response and create a revision.
      await db.query("BEGIN");
      try {
        const versionResult = await db.query<{ next_version: number }>(
          `SELECT COALESCE(MAX(version), 0) + 1 AS next_version
           FROM review_response_revisions WHERE response_id = $1`,
          [existing.id],
        );
        const nextVersion = versionResult.rows[0].next_version;

        await db.query(
          `UPDATE review_responses SET body = $1, updated_at = NOW() WHERE id = $2`,
          [body.text, existing.id],
        );

        const revisionId = `revrev_${crypto.randomUUID()}`;
        await db.query(
          `INSERT INTO review_response_revisions (id, response_id, version, body, change_reason, created_by, created_at)
           VALUES ($1, $2, $3, $4, 'author_edit', $5, NOW())`,
          [revisionId, existing.id, nextVersion, body.text, userId],
        );

        await db.query("COMMIT");
      } catch (error) {
        await db.query("ROLLBACK");
        throw error;
      }

      return {
        ok: true,
        response: {
          reviewId,
          text: body.text,
          updatedAt: new Date().toISOString(),
        },
      };
    }

    // Create new response.
    const responseId = `revresp_${crypto.randomUUID()}`;
    await db.query("BEGIN");
    try {
      await db.query(
        `INSERT INTO review_responses (id, review_id, seller_id, body, created_at, updated_at)
         VALUES ($1, $2, $3, $4, NOW(), NOW())`,
        [responseId, reviewId, userId, body.text],
      );

      const revisionId = `revrev_${crypto.randomUUID()}`;
      await db.query(
        `INSERT INTO review_response_revisions (id, response_id, version, body, change_reason, created_by, created_at)
         VALUES ($1, $2, 1, $3, 'initial', $4, NOW())`,
        [revisionId, responseId, body.text, userId],
      );

      await db.query("COMMIT");
    } catch (error) {
      await db.query("ROLLBACK");
      throw error;
    }

    // Notify the reviewer that the seller responded.
    const reviewerResult = await db.query<{ reviewer_id: string }>(
      "SELECT reviewer_id FROM order_reviews WHERE id = $1 LIMIT 1",
      [reviewId],
    );
    if (reviewerResult.rows[0]) {
      try {
        await queueUserNotification({
          userId: reviewerResult.rows[0].reviewer_id,
          title: "Seller responded to your review",
          body: `The seller responded to your review: "${body.text.slice(0, 80)}"`,
          eventType: "review_response_received",
          actorUserId: userId,
          payload: { reviewId, responseId },
          route: { screen: "OrderDetail", params: { orderId: review.order_id } },
          idempotencyKey: `review_response_${reviewId}`,
          metadata: { source: "review_response" },
        });
      } catch (error) {
        app.log.error(
          { err: error, responseId },
          "Failed to queue review_response_received notification",
        );
      }
    }

    reply.code(201);
    return {
      ok: true,
      response: {
        reviewId,
        text: body.text,
        createdAt: new Date().toISOString(),
      },
    };
  });

  // ── Report a review ────────────────────────────────────────────────────────
  // Any authenticated user may report a review for policy review. Reports are
  // confidential — the reviewed user is NOT notified.
  app.post("/reviews/:reviewId/report", async (request, reply) => {
    const { reviewId } = reviewIdParamsSchema.parse(request.params);
    const body = reviewReportBodySchema.parse(request.body);
    const userId = request.authUser?.userId;

    if (!userId) {
      reply.code(401);
      return { ok: false, error: "Unauthorized", code: "UNAUTHORIZED" };
    }

    const reviewResult = await db.query<{ id: string }>(
      "SELECT id FROM order_reviews WHERE id = $1 LIMIT 1",
      [reviewId],
    );

    if (!reviewResult.rowCount) {
      reply.code(404);
      return { ok: false, error: "Review not found", code: "REVIEW_NOT_FOUND" };
    }

    const existingReport = await db.query<{ id: string }>(
      "SELECT id FROM review_reports WHERE review_id = $1 AND reporter_id = $2 LIMIT 1",
      [reviewId, userId],
    );

    if (existingReport.rowCount) {
      reply.code(409);
      return {
        ok: false,
        error: "You have already reported this review",
        code: "REPORT_ALREADY_EXISTS",
      };
    }

    const reportId = `revreport_${crypto.randomUUID()}`;

    await db.query(
      `INSERT INTO review_reports (id, review_id, reporter_id, reason, details, status, created_at)
       VALUES ($1, $2, $3, $4, $5, 'open', NOW())`,
      [reportId, reviewId, userId, body.reason, body.details ?? null],
    );

    reply.code(201);
    return { ok: true, reportId };
  });

  // ── Moderation queue ───────────────────────────────────────────────────────
  // Admins and moderators can browse the report queue with cursor pagination.
  app.get("/reviews/reports/queue", async (request, reply) => {
    const userId = request.authUser?.userId;
    if (!userId) {
      reply.code(401);
      return { ok: false, error: "Unauthorized", code: "UNAUTHORIZED" };
    }

    const role = request.authUser?.role;
    if (role !== "admin" && role !== "moderator") {
      reply.code(403);
      return {
        ok: false,
        error: "Admin or moderator access required",
        code: "FORBIDDEN",
      };
    }

    const query = reviewReportsQueueQuerySchema.parse(request.query);
    const limit = query.limit;
    const params: unknown[] = [query.status];
    let paramIdx = 2;

    let cursorCondition = "";
    if (query.cursor) {
      params.push(query.cursor);
      cursorCondition = ` AND r.created_at < $${paramIdx}`;
      paramIdx += 1;
    }
    params.push(limit + 1);
    const limitParam = `$${paramIdx}`;

    const result = await db.query<{
      id: string;
      review_id: string;
      reporter_id: string;
      reason: string;
      details: string | null;
      status: string;
      created_at: string;
      review_rating: number;
      review_comment: string | null;
      reporter_name: string | null;
    }>(
      `SELECT r.id, r.review_id, r.reporter_id, r.reason, r.details, r.status,
              r.created_at,
              rev.rating AS review_rating, rev.comment AS review_comment,
              u.name AS reporter_name
       FROM review_reports r
       JOIN order_reviews rev ON rev.id = r.review_id
       LEFT JOIN users u ON u.id = r.reporter_id
       WHERE r.status = $1${cursorCondition}
       ORDER BY r.created_at DESC
       LIMIT ${limitParam}`,
      params,
    );

    const rows = result.rows;
    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;
    const nextCursor =
      hasMore && items.length > 0
        ? items[items.length - 1].created_at
        : undefined;

    return {
      ok: true,
      reports: items.map((row) => ({
        id: row.id,
        reviewId: row.review_id,
        reporterId: row.reporter_id,
        reporterName: row.reporter_name,
        reason: row.reason,
        details: row.details,
        status: row.status,
        review: {
          rating: row.review_rating,
          comment: row.review_comment,
        },
        createdAt: row.created_at,
      })),
      nextCursor,
    };
  });

  // ── Moderate a review ──────────────────────────────────────────────────────
  // Admins and moderators can act on a review: remove, restore, escalate,
  // warn the seller, or dismiss an outstanding report.
  app.post("/reviews/:reviewId/moderate", async (request, reply) => {
    const { reviewId } = reviewIdParamsSchema.parse(request.params);
    const body = reviewModerationBodySchema.parse(request.body);
    const userId = request.authUser?.userId;

    if (!userId) {
      reply.code(401);
      return { ok: false, error: "Unauthorized", code: "UNAUTHORIZED" };
    }

    const role = request.authUser?.role;
    if (role !== "admin" && role !== "moderator") {
      reply.code(403);
      return {
        ok: false,
        error: "Admin or moderator access required",
        code: "FORBIDDEN",
      };
    }

    const reviewResult = await db.query<{
      id: string;
      reviewer_id: string;
      seller_id: string;
      order_id: string;
    }>(
      "SELECT id, reviewer_id, seller_id, order_id FROM order_reviews WHERE id = $1 LIMIT 1",
      [reviewId],
    );

    if (!reviewResult.rowCount) {
      reply.code(404);
      return { ok: false, error: "Review not found", code: "REVIEW_NOT_FOUND" };
    }

    const review = reviewResult.rows[0];
    const actionId = `revmod_${crypto.randomUUID()}`;

    // Determine the new publication state for state-changing actions.
    let newState: string | null = null;
    let stateReason: string | null = null;

    if (body.action === "remove") {
      newState = "removed";
      stateReason = "policy_violation";
    } else if (body.action === "restore") {
      newState = "restored";
      stateReason = "moderator_review";
    }

    await db.query("BEGIN");
    try {
      await db.query(
        `INSERT INTO review_moderation_actions (
           id, review_id, moderator_id, action, reason, policy_reference, created_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [
          actionId,
          reviewId,
          userId,
          body.action,
          body.reason,
          body.policyReference ?? null,
        ],
      );

      if (newState) {
        const stateId = `revstate_${crypto.randomUUID()}`;
        await db.query(
          `INSERT INTO review_publication_state (id, review_id, state, state_reason, actor_id, created_at)
           VALUES ($1, $2, $3, $4, $5, NOW())`,
          [stateId, reviewId, newState, stateReason, userId],
        );
      }

      if (body.action === "dismiss_report") {
        await db.query(
          `UPDATE review_reports SET status = 'dismissed', updated_at = NOW()
           WHERE review_id = $1 AND status = 'open'`,
          [reviewId],
        );
      } else if (body.action === "remove" || body.action === "escalate") {
        await db.query(
          `UPDATE review_reports SET status = 'actioned', updated_at = NOW()
           WHERE review_id = $1 AND status = 'open'`,
          [reviewId],
        );
      }

      await db.query("COMMIT");
    } catch (error) {
      await db.query("ROLLBACK");
      throw error;
    }

    // Notify the reviewer and seller of the action (except dismiss_report).
    if (body.action !== "dismiss_report") {
      const actionLabel = body.action.replace(/_/g, " ");
      const notificationBody = body.policyReference
        ? `${actionLabel}: ${body.reason} (policy: ${body.policyReference})`
        : `${actionLabel}: ${body.reason}`;

      for (const recipientId of [review.reviewer_id, review.seller_id]) {
        try {
          await queueUserNotification({
            userId: recipientId,
            title: `Review moderation: ${actionLabel}`,
            body: notificationBody,
            eventType: "review_moderated",
            actorUserId: userId,
            payload: {
              reviewId,
              actionId,
              action: body.action,
              reason: body.reason,
              policyReference: body.policyReference ?? null,
            },
            route: {
              screen: "OrderDetail",
              params: { orderId: review.order_id },
            },
            idempotencyKey: `review_moderated_${actionId}_${recipientId}`,
            metadata: { source: "review_moderation" },
          });
        } catch (error) {
          app.log.error(
            { err: error, actionId, recipientId },
            "Failed to queue review_moderated notification",
          );
        }
      }
    }

    return { ok: true, actionId };
  });

  // ── Appeal a moderation action ─────────────────────────────────────────────
  // The original reviewer or the seller of the order may appeal a moderation
  // action taken on a review.
  app.post("/reviews/:reviewId/appeal", async (request, reply) => {
    const { reviewId } = reviewIdParamsSchema.parse(request.params);
    const body = reviewAppealBodySchema.parse(request.body);
    const userId = request.authUser?.userId;

    if (!userId) {
      reply.code(401);
      return { ok: false, error: "Unauthorized", code: "UNAUTHORIZED" };
    }

    const reviewResult = await db.query<{
      id: string;
      reviewer_id: string;
      seller_id: string;
    }>(
      "SELECT id, reviewer_id, seller_id FROM order_reviews WHERE id = $1 LIMIT 1",
      [reviewId],
    );

    if (!reviewResult.rowCount) {
      reply.code(404);
      return { ok: false, error: "Review not found", code: "REVIEW_NOT_FOUND" };
    }

    const review = reviewResult.rows[0];
    if (review.reviewer_id !== userId && review.seller_id !== userId) {
      reply.code(403);
      return {
        ok: false,
        error: "Only the reviewer or seller can appeal this action",
        code: "APPEAL_NOT_AUTHORIZED",
      };
    }

    const actionResult = await db.query<{ id: string }>(
      "SELECT id FROM review_moderation_actions WHERE id = $1 AND review_id = $2 LIMIT 1",
      [body.appealedActionId, reviewId],
    );

    if (!actionResult.rowCount) {
      reply.code(404);
      return {
        ok: false,
        error: "Moderation action not found for this review",
        code: "MODERATION_ACTION_NOT_FOUND",
      };
    }

    const appealId = `revappeal_${crypto.randomUUID()}`;

    await db.query(
      `INSERT INTO review_appeals (
         id, review_id, action_id, appellant_id, grounds, details, status, created_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, 'open', NOW())`,
      [
        appealId,
        reviewId,
        body.appealedActionId,
        userId,
        body.grounds,
        body.details ?? null,
      ],
    );

    reply.code(201);
    return { ok: true, appealId };
  });

  // ── Incentive disclosure ───────────────────────────────────────────────────
  // The reviewer or seller may publicly disclose an incentive associated with
  // a review. The disclosure is visible on the review.
  app.post("/reviews/:reviewId/incentive-disclosure", async (request, reply) => {
    const { reviewId } = reviewIdParamsSchema.parse(request.params);
    const body = reviewIncentiveDisclosureBodySchema.parse(request.body);
    const userId = request.authUser?.userId;

    if (!userId) {
      reply.code(401);
      return { ok: false, error: "Unauthorized", code: "UNAUTHORIZED" };
    }

    const reviewResult = await db.query<{
      id: string;
      reviewer_id: string;
      seller_id: string;
    }>(
      "SELECT id, reviewer_id, seller_id FROM order_reviews WHERE id = $1 LIMIT 1",
      [reviewId],
    );

    if (!reviewResult.rowCount) {
      reply.code(404);
      return { ok: false, error: "Review not found", code: "REVIEW_NOT_FOUND" };
    }

    const review = reviewResult.rows[0];
    if (review.reviewer_id !== userId && review.seller_id !== userId) {
      reply.code(403);
      return {
        ok: false,
        error: "Only the reviewer or seller can disclose an incentive",
        code: "DISCLOSURE_NOT_AUTHORIZED",
      };
    }

    const disclosureId = `revdisc_${crypto.randomUUID()}`;

    await db.query(
      `INSERT INTO review_incentive_disclosures (
         id, review_id, discloser_id, incentive_type, description, created_at
       )
       VALUES ($1, $2, $3, $4, $5, NOW())`,
      [disclosureId, reviewId, userId, body.incentiveType, body.description],
    );

    reply.code(201);
    return { ok: true, disclosureId };
  });
};
