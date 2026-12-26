import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { Kysely } from "kysely";
import { sql } from "kysely";
import { z } from "zod";
import type { Pool } from "pg";
import type { Database } from "../lib/database-types.js";
import { loadListingMedia } from "../lib/media/listingMediaProjection.js";

type CollectionRouteDependencies = {
  app: FastifyInstance;
  /** Kysely instance — type-safe query builder over the existing pg.Pool. */
  db: Kysely<Database>;
  mediaDb: Pool;
  createApiError: (code: string, message: string) => Error;
};

type CollectionContent = { itemIds: string[]; coverImages: string[] };

/** Membership and covers come from persisted rows, independently of feed pages. */
async function loadCollectionContent(
  db: Kysely<Database>, mediaDb: Pool, collectionIds: string[],
): Promise<Map<string, CollectionContent>> {
  const content = new Map<string, CollectionContent>();
  if (!collectionIds.length) return content;
  const { rows } = await sql<{
    collection_id: string; listing_id: string; image_url: string | null; status: string | null;
  }>`SELECT ci.collection_id, ci.listing_id, l.image_url, l.status
     FROM collection_items ci LEFT JOIN listings l ON l.id = ci.listing_id
     WHERE ci.collection_id = ANY(${collectionIds}::text[])
     ORDER BY ci.sort_order ASC, ci.added_at DESC, ci.listing_id`.execute(db);
  const candidates = new Map<string, typeof rows>();
  for (const row of rows) {
    const entry = content.get(row.collection_id) ?? { itemIds: [], coverImages: [] };
    entry.itemIds.push(row.listing_id);
    content.set(row.collection_id, entry);
    const covers = candidates.get(row.collection_id) ?? [];
    // Retain membership but never expose draft/deleted/risk media as covers.
    if (covers.length < 3 && row.status && ['active', 'sold', 'paused'].includes(row.status)) {
      covers.push(row);
      candidates.set(row.collection_id, covers);
    }
  }
  const listingIds = [...new Set([...candidates.values()].flatMap((items) => items.map((item) => item.listing_id)))];
  const media = await loadListingMedia(mediaDb, listingIds);
  for (const [collectionId, items] of candidates) {
    const covers = items.flatMap((item) => {
      const projected = media.get(item.listing_id) ?? [];
      // An image loader must never receive an unprocessed video URI.
      const still = projected.map((entry) => entry.kind === 'video' ? entry.poster : entry.uri).find(Boolean);
      const legacyImage = !projected.length && item.image_url && !/\.(mp4|mov|webm|m3u8)(?:[?#]|$)/i.test(item.image_url)
        ? item.image_url : null;
      const cover = still || legacyImage;
      return cover ? [cover] : [];
    });
    const entry = content.get(collectionId);
    if (entry) entry.coverImages = [...new Set(covers)];
  }
  return content;
}

const createCollectionSchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(500).optional(),
  isPrivate: z.boolean().default(false),
});

const collectionIdSchema = z.object({
  collectionId: z.string().min(4).max(120),
});

const collectionItemSchema = z.object({
  listingId: z.string().min(2).max(120),
});

const collectionItemParamsSchema = collectionIdSchema.extend({
  listingId: z.string().min(2).max(120),
});

const reorderCollectionItemsSchema = z.object({
  orderedListingIds: z.array(z.string().min(2).max(120)).max(2000),
});

const updateCollectionSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    description: z.string().trim().max(500).nullable().optional(),
    isPrivate: z.boolean().optional(),
    // Migration 434 — archive/unarchive. Each field updates only when the
    // request carries it, so an archive write never touches name/description
    // /privacy (the same independence discipline the transfer memo applies).
    archived: z.boolean().optional(),
  })
  .refine(
    (value) =>
      value.name !== undefined ||
      value.description !== undefined ||
      value.isPrivate !== undefined ||
      value.archived !== undefined,
    { message: "At least one collection field is required" },
  );

/**
 * Check that a collection exists and is owned by the given user.
 * Uses Kysely's type-safe selectFrom — no hand-maintained row types.
 */
const findOwnedCollection = async (
  db: Kysely<Database>,
  collectionId: string,
  userId: string,
) => {
  return db
    .selectFrom("collections")
    .select("id")
    .where("id", "=", collectionId)
    .where("user_id", "=", userId)
    .limit(1)
    .executeTakeFirst();
};

export const registerCollectionRoutes = ({
  app,
  db,
  mediaDb,
  createApiError,
}: CollectionRouteDependencies) => {
  app.post("/collections", async (request, reply) => {
    const payload = createCollectionSchema.parse(request.body);
    const userId = request.authUser?.userId;

    if (!userId) {
      reply.code(401);
      return { ok: false, error: "Unauthorized" };
    }

    // eBay's watch-list grammar (bc_watch_common_list_rename_name_not_unique,
    // OBSERVED string key in the 6.280.0.4 resource table): two collections
    // with the same name are indistinguishable in the grid — the server
    // rejects a duplicate case-insensitively. Application-level check: a
    // UNIQUE index would fail outright on databases that already carry
    // duplicates from before this rule, and merging them is a product
    // decision, not a migration's to make.
    const duplicate = await sql<{ id: string }>`
      SELECT id FROM collections
      WHERE user_id = ${userId} AND lower(name) = lower(${payload.name})
      LIMIT 1
    `.execute(db);
    if (duplicate.rows.length > 0) {
      reply.code(409);
      return {
        ok: false,
        error: "You already have a collection with this name",
        code: "COLLECTION_NAME_IN_USE",
      };
    }

    const collectionId = `collection_${crypto.randomUUID()}`;
    const row = await db
      .insertInto("collections")
      .values({
        id: collectionId,
        user_id: userId,
        name: payload.name,
        description: payload.description ?? null,
        is_private: payload.isPrivate,
      })
      .returning([
        "id",
        "name",
        "description",
        "is_private",
        "archived_at",
        "created_at",
        "updated_at",
      ])
      .executeTakeFirstOrThrow();

    reply.code(201);
    return {
      ok: true,
      collection: {
        id: row.id,
        name: row.name,
        description: row.description,
        isPrivate: row.is_private,
        archivedAt: row.archived_at,
        itemIds: [],
        coverImages: [],
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      },
    };
  });

  app.get("/collections", async (request) => {
    const userId = request.authUser?.userId;
    if (!userId) {
      throw createApiError("UNAUTHORIZED", "Unauthorized");
    }

    // Migration 434 — the default list is the ACTIVE collections (what the
    // closet browses); `?archived=true` is the archive view (most recently
    // archived first). Archived rows are never mixed into the default list —
    // an archived collection that reappears in the grid is not archived.
    const querySchema = z.object({
      archived: z.enum(["true", "false"]).optional(),
    });
    const query = querySchema.parse(request.query);
    const archivedOnly = query.archived === "true";

    const collections = await db
      .selectFrom("collections")
      .select([
        "id",
        "name",
        "description",
        "is_private",
        "archived_at",
        "created_at",
        "updated_at",
      ])
      .where("user_id", "=", userId)
      .where("archived_at", archivedOnly ? "is not" : "is", null)
      .orderBy(archivedOnly ? "archived_at" : "created_at", "desc")
      .execute();

    const collectionIds = collections.map((row) => row.id);
    const content = await loadCollectionContent(db, mediaDb, collectionIds);

    return {
      ok: true,
      collections: collections.map((row) => ({
        id: row.id,
        name: row.name,
        description: row.description,
        isPrivate: row.is_private,
        archivedAt: row.archived_at,
        itemIds: content.get(row.id)?.itemIds ?? [],
        coverImages: content.get(row.id)?.coverImages ?? [],
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      })),
    };
  });

  app.get("/collections/:collectionId", async (request, reply) => {
    const { collectionId } = collectionIdSchema.parse(request.params);
    const userId = request.authUser?.userId;

    if (!userId) {
      reply.code(401);
      return { ok: false, error: "Unauthorized" };
    }

    const row = await db
      .selectFrom("collections")
      .select([
        "id",
        "name",
        "description",
        "is_private",
        "archived_at",
        "created_at",
        "updated_at",
      ])
      .where("id", "=", collectionId)
      .where("user_id", "=", userId)
      .limit(1)
      .executeTakeFirst();

    if (!row) {
      reply.code(404);
      return { ok: false, error: "Collection not found" };
    }

    const content = await loadCollectionContent(db, mediaDb, [collectionId]);

    return {
      ok: true,
      collection: {
        id: row.id,
        name: row.name,
        description: row.description,
        isPrivate: row.is_private,
        // An archived collection stays reachable by id — the archive view and
        // any deep link resolve it, and the client renders its archive state.
        archivedAt: row.archived_at,
        itemIds: content.get(collectionId)?.itemIds ?? [],
        coverImages: content.get(collectionId)?.coverImages ?? [],
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      },
    };
  });

  app.post("/collections/:collectionId/items", async (request, reply) => {
    const { collectionId } = collectionIdSchema.parse(request.params);
    const { listingId } = collectionItemSchema.parse(request.body);
    const userId = request.authUser?.userId;

    if (!userId) {
      reply.code(401);
      return { ok: false, error: "Unauthorized" };
    }

    if (!(await findOwnedCollection(db, collectionId, userId))) {
      reply.code(403);
      return { ok: false, error: "Collection not found or not owned" };
    }

    // A collection is a bookmark, not a purchase — sold and paused listings
    // remain viewable PDPs and are legitimate to save. Only unviewable
    // states (draft / deleted / risk_pending) are rejected.
    const listing = await db
      .selectFrom("listings")
      .select("id")
      .where("id", "=", listingId)
      .where("status", "in", ["active", "sold", "paused"])
      .limit(1)
      .executeTakeFirst();
    if (!listing) {
      reply.code(404);
      return { ok: false, error: "Listing not found" };
    }

    await db
      .insertInto("collection_items")
      .values({
        collection_id: collectionId,
        listing_id: listingId,
      })
      .onConflict((conflict) =>
        conflict.columns(["collection_id", "listing_id"]).doNothing(),
      )
      .execute();

    return { ok: true };
  });

  app.post(
    "/collections/:collectionId/items/reorder",
    async (request, reply) => {
      const { collectionId } = collectionIdSchema.parse(request.params);
      const parsed = reorderCollectionItemsSchema.safeParse(request.body);
      if (!parsed.success) {
        reply.code(400);
        return {
          ok: false,
          error: "Invalid reorder payload",
          details: parsed.error.flatten(),
        };
      }
      const userId = request.authUser?.userId;

      if (!userId) {
        reply.code(401);
        return { ok: false, error: "Unauthorized" };
      }

      const orderedListingIds = [...new Set(parsed.data.orderedListingIds)];

      // Whole-order commit — the client sends the effective itemIds order
      // and every row's sort_order is rewritten in one transaction. This
      // mirrors the moodboard_items mechanism (integer sort_order rewritten
      // under the parent lock), but takes the full order rather than a
      // front/back direction because the grid gesture is drop-target
      // placement, not a canvas layer move.
      const outcome = await db.transaction().execute(async (trx) => {
        // Lock the collection row — serializes reorder writes and proves
        // ownership in one statement (moodboards locks the board the same
        // way before rewriting sort_order).
        const owned = await trx
          .selectFrom("collections")
          .select("id")
          .where("id", "=", collectionId)
          .where("user_id", "=", userId)
          .forUpdate()
          .executeTakeFirst();
        if (!owned) return "not-owned" as const;

        const existing = await trx
          .selectFrom("collection_items")
          .select("listing_id")
          .where("collection_id", "=", collectionId)
          .execute();
        const existingIds = new Set(existing.map((row) => row.listing_id));
        // A reorder must cover exactly the stored membership — a stale
        // client order (missing or extra ids) is rejected so the caller
        // refetches rather than silently dropping items.
        if (
          existingIds.size !== orderedListingIds.length ||
          orderedListingIds.some((listingId) => !existingIds.has(listingId))
        ) {
          return "stale" as const;
        }

        await sql`UPDATE collection_items ci
             SET sort_order = ordered.pos
             FROM (
               SELECT listing_id, pos::integer AS pos
               FROM unnest(${orderedListingIds}::text[])
                 WITH ORDINALITY AS u(listing_id, pos)
             ) AS ordered
             WHERE ci.collection_id = ${collectionId}
               AND ci.listing_id = ordered.listing_id`.execute(trx);

        await trx
          .updateTable("collections")
          .set({ updated_at: new Date() })
          .where("id", "=", collectionId)
          .execute();
        return "ok" as const;
      });

      if (outcome === "not-owned") {
        reply.code(403);
        return { ok: false, error: "Collection not found or not owned" };
      }
      if (outcome === "stale") {
        reply.code(409);
        return {
          ok: false,
          error: "Collection contents changed — refresh before reordering",
        };
      }
      return { ok: true, collectionId };
    },
  );

  app.delete(
    "/collections/:collectionId/items/:listingId",
    async (request, reply) => {
      const { collectionId, listingId } = collectionItemParamsSchema.parse(
        request.params,
      );
      const userId = request.authUser?.userId;

      if (!userId) {
        reply.code(401);
        return { ok: false, error: "Unauthorized" };
      }

      if (!(await findOwnedCollection(db, collectionId, userId))) {
        reply.code(403);
        return { ok: false, error: "Collection not found or not owned" };
      }

      await db
        .deleteFrom("collection_items")
        .where("collection_id", "=", collectionId)
        .where("listing_id", "=", listingId)
        .execute();

      return { ok: true };
    },
  );

  app.patch("/collections/:collectionId", async (request, reply) => {
    const { collectionId } = collectionIdSchema.parse(request.params);
    const body = updateCollectionSchema.parse(request.body);
    const userId = request.authUser?.userId;

    if (!userId) {
      reply.code(401);
      return { ok: false, error: "Unauthorized" };
    }

    if (!(await findOwnedCollection(db, collectionId, userId))) {
      reply.code(403);
      return { ok: false, error: "Collection not found or not owned" };
    }

    // A rename obeys the same uniqueness rule as creation (eBay
    // bc_watch_common_list_rename_name_not_unique grammar) — excluding the
    // row being renamed, so re-saving the same name is not a conflict.
    if (body.name !== undefined) {
      const duplicate = await sql<{ id: string }>`
        SELECT id FROM collections
        WHERE user_id = ${userId} AND lower(name) = lower(${body.name})
          AND id <> ${collectionId}
        LIMIT 1
      `.execute(db);
      if (duplicate.rows.length > 0) {
        reply.code(409);
        return {
          ok: false,
          error: "You already have a collection with this name",
          code: "COLLECTION_NAME_IN_USE",
        };
      }
    }

    // Kysely's updateTable with dynamic set — type-safe column names,
    // no hand-built SQL string interpolation.
    await db
      .updateTable("collections")
      .set({
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.description !== undefined
          ? { description: body.description }
          : {}),
        ...(body.isPrivate !== undefined ? { is_private: body.isPrivate } : {}),
        // Migration 434 — archive stamps NOW(), unarchive clears to NULL.
        ...(body.archived !== undefined
          ? { archived_at: body.archived ? new Date() : null }
          : {}),
        updated_at: new Date(),
      })
      .where("id", "=", collectionId)
      .where("user_id", "=", userId)
      .execute();

    return { ok: true, collectionId };
  });

  app.delete("/collections/:collectionId", async (request, reply) => {
    const { collectionId } = collectionIdSchema.parse(request.params);
    const userId = request.authUser?.userId;

    if (!userId) {
      reply.code(401);
      return { ok: false, error: "Unauthorized" };
    }

    const result = await db
      .deleteFrom("collections")
      .where("id", "=", collectionId)
      .where("user_id", "=", userId)
      .returning("id")
      .executeTakeFirst();

    if (!result) {
      reply.code(403);
      return { ok: false, error: "Collection not found or not owned" };
    }

    return { ok: true, collectionId };
  });
};
