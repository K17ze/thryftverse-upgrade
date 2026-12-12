import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';

import {
  editorialBodyFromRow,
  excerptFromBlocks,
  flatBodyFromBlocks,
  readTimeMinutesFor,
  resolveEditorialBody,
} from '../lib/galleriaEditorial.js';

type ApiError = Error & { code: string; statusCode?: number };
type CreateApiError = (code: string, message: string, details?: Record<string, unknown>) => ApiError;
type ResolveAuthenticatedUserId = (request: FastifyRequest, requestedUserId?: string) => string;

type GalleriaRouteDependencies = {
  app: FastifyInstance;
  db: Pool;
  readDb: Pool;
  createApiError: CreateApiError;
  resolveAuthenticatedUserId: ResolveAuthenticatedUserId;
};

const listCollectionsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(24),
  offset: z.coerce.number().int().min(0).default(0),
});

const createCollectionSchema = z.object({
  title: z.string().trim().min(1).max(200),
  subtitle: z.string().trim().max(300).default(''),
  curatorName: z.string().trim().max(120).default(''),
  curatorAvatar: z.string().trim().max(500).default(''),
  coverImageUrl: z.string().trim().max(1000).default(''),
  description: z.string().trim().max(2000).default(''),
  theme: z.string().trim().max(80).default(''),
  status: z.enum(['draft', 'published']).default('published'),
  items: z.array(z.object({
    listingId: z.string().trim().max(120).optional(),
    mediaUrl: z.string().trim().max(1000).default(''),
    title: z.string().trim().max(200).default(''),
    caption: z.string().trim().max(500).default(''),
    valuation: z.coerce.number().min(0).default(0),
    story: z.string().trim().max(2000).default(''),
    aspectRatio: z.coerce.number().min(0.1).max(10).default(1.0),
  })).default([]),
});

type GalleriaCollectionRow = {
  id: string;
  title: string;
  curator_id: string;
  curator_name: string;
  curator_avatar: string;
  cover_image_url: string;
  description: string;
  subtitle: string;
  theme: string;
  status: string;
  created_at: string;
  published_at: string | null;
};

type GalleriaItemRow = {
  id: string;
  collection_id: string;
  listing_id: string | null;
  media_url: string;
  title: string;
  caption: string;
  valuation: string | number;
  story: string;
  aspect_ratio: string | number;
  sort_order: number;
};

type GalleriaEditorialRow = {
  id: string;
  title: string;
  excerpt: string;
  hero_image_url: string;
  author_name: string;
  author_avatar: string;
  body_content: string;
  body_blocks?: unknown;
  read_time_minutes: number;
  status: string;
  theme: string;
  created_at: string;
  published_at: string | null;
  author_id?: string | null;
  updated_at?: string;
};

const editorialBlockSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('p'), text: z.string().trim().min(1).max(5000) }),
  z.object({ kind: z.literal('h2'), text: z.string().trim().min(1).max(300) }),
  z.object({ kind: z.literal('list'), items: z.array(z.string().trim().min(1).max(2000)).min(1).max(100) }),
  z.object({ kind: z.literal('quote'), text: z.string().trim().min(1).max(5000), credit: z.string().trim().max(300).optional() }),
]);

const createEditorialSchema = z.object({
  title: z.string().trim().min(1).max(200),
  excerpt: z.string().trim().max(600).default(''),
  heroImageUrl: z.string().trim().max(1000).default(''),
  authorName: z.string().trim().max(120).default(''),
  authorAvatar: z.string().trim().max(500).default(''),
  bodyContent: z.array(z.string().trim().max(5000)).default([]),
  bodyBlocks: z.array(editorialBlockSchema).max(80).optional(),
  readTimeMinutes: z.coerce.number().int().min(1).max(120).default(5),
  status: z.enum(['draft', 'published']).default('published'),
  theme: z.string().trim().max(80).default(''),
});

/**
 * A patch is a partial create, and `status` is the only field with a rule of
 * its own: holding a draft is open to any member, publishing is the desk's
 * decision (see the role checks in the handlers below). An empty patch is
 * rejected rather than treated as a no-op, because a PATCH that changes
 * nothing is a client bug worth surfacing.
 */
const updateEditorialSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    excerpt: z.string().trim().max(600),
    heroImageUrl: z.string().trim().max(1000),
    authorName: z.string().trim().max(120),
    authorAvatar: z.string().trim().max(500),
    bodyContent: z.array(z.string().trim().max(5000)),
    bodyBlocks: z.array(editorialBlockSchema).max(80),
    readTimeMinutes: z.coerce.number().int().min(1).max(120),
    status: z.enum(['draft', 'published']),
    theme: z.string().trim().max(80),
  })
  .partial()
  .refine((patch) => Object.keys(patch).length > 0, { message: 'No fields to update' });

function mapEditorial(row: GalleriaEditorialRow) {
  // Read the story as it was composed. A row whose block column is null is a
  // flat row and is served as flat — nothing about it is invented.
  const body = editorialBodyFromRow(row);
  const excerpt = row.excerpt?.trim() || excerptFromBlocks(body);
  return {
    id: row.id,
    title: row.title,
    excerpt,
    heroImageUrl: row.hero_image_url,
    authorName: row.author_name,
    authorAvatar: row.author_avatar,
    publishedAt: row.published_at ?? row.created_at,
    // Derived from the words being served, so a reading time beside a headline
    // cannot disagree with the article under it.
    readTimeMinutes: readTimeMinutesFor(body),
    bodyBlocks: body,
    bodyContent: flatBodyFromBlocks(body),
    theme: row.theme,
    // The author's own desk needs the lifecycle facts the public reader never
    // sees: whether the piece is a draft, and when it last changed. Public
    // consumers simply ignore both fields — a published list only ever
    // carries 'published'.
    status: row.status,
    updatedAt: row.updated_at ?? row.published_at ?? row.created_at,
    isDemo: false,
  };
}

function mapCollection(row: GalleriaCollectionRow, itemIds: string[]) {
  return {
    id: row.id,
    title: row.title,
    subtitle: row.subtitle,
    curator: row.curator_name || row.curator_id,
    curatorAvatar: row.curator_avatar,
    coverImage: row.cover_image_url,
    theme: row.theme,
    publishedAt: row.published_at ?? row.created_at,
    itemIds,
    isDemo: false,
  };
}

function mapItem(row: GalleriaItemRow) {
  return {
    id: row.id,
    title: row.title,
    valuation: Number(row.valuation),
    image: row.media_url,
    collection: '',
    story: row.story,
    aspectRatio: Number(row.aspect_ratio),
    isDemo: false,
    referenceKind: 'co_own' as const,
    listingId: row.listing_id ?? undefined,
  };
}

export function registerGalleriaRoutes({
  app,
  db,
  readDb,
  createApiError: _createApiError,
  resolveAuthenticatedUserId,
}: GalleriaRouteDependencies): void {
  app.get('/galleria/collections', async (request) => {
    const { limit, offset } = listCollectionsQuerySchema.parse(request.query);

    const result = await readDb.query<GalleriaCollectionRow>(
      `
        SELECT id, title, curator_id, curator_name, curator_avatar,
               cover_image_url, description, subtitle, theme, status,
               created_at, published_at
        FROM galleria_collections
        WHERE status = 'published'
        ORDER BY published_at DESC NULLS LAST, created_at DESC
        LIMIT $1 OFFSET $2
      `,
      [limit, offset]
    );

    const collectionIds = result.rows.map((r) => r.id);
    const itemsResult = collectionIds.length
      ? await readDb.query<{ collection_id: string; id: string }>(
          `SELECT collection_id, id FROM galleria_collection_items WHERE collection_id = ANY($1) ORDER BY sort_order`,
          [collectionIds]
        )
      : { rows: [] };

    const itemIdsByCollection = new Map<string, string[]>();
    for (const item of itemsResult.rows) {
      const arr = itemIdsByCollection.get(item.collection_id) ?? [];
      arr.push(item.id);
      itemIdsByCollection.set(item.collection_id, arr);
    }

    return {
      items: result.rows.map((row) =>
        mapCollection(row, itemIdsByCollection.get(row.id) ?? [])
      ),
    };
  });

  app.get<{ Params: { collectionId: string } }>(
    '/galleria/collections/:collectionId',
    async (request, reply) => {
      const { collectionId } = request.params;
      // Same bounded page grammar the collection list above uses. An uncapped
      // read is not a contract a curator-authored table can honour: a
      // collection grows by curation, not by a schema limit.
      const { limit, offset } = listCollectionsQuerySchema.parse(request.query);

      const collectionResult = await readDb.query<GalleriaCollectionRow>(
        `
          SELECT id, title, curator_id, curator_name, curator_avatar,
                 cover_image_url, description, subtitle, theme, status,
                 created_at, published_at
          FROM galleria_collections
          WHERE id = $1
          LIMIT 1
        `,
        [collectionId]
      );

      if (!collectionResult.rowCount) {
        reply.code(404);
        return { ok: false, error: 'Collection not found' };
      }

      const collection = collectionResult.rows[0];

      // Membership and media are different shapes of the same collection.
      // `collection.itemIds` stays the complete ordered membership — an
      // id-only read, no media columns — because membership is a set that
      // consumers count, diff and resolve covers from. The rows that carry
      // media, copy and valuation are the page: they are what a reader can
      // actually render, and they are what must never arrive unbounded.
      const [membershipResult, totalResult, pageResult] = await Promise.all([
        readDb.query<{ id: string }>(
          `
            SELECT id
            FROM galleria_collection_items
            WHERE collection_id = $1
            ORDER BY sort_order
          `,
          [collectionId]
        ),
        readDb.query<{ total: string }>(
          `
            SELECT COUNT(*)::text AS total
            FROM galleria_collection_items
            WHERE collection_id = $1
          `,
          [collectionId]
        ),
        readDb.query<GalleriaItemRow>(
          `
            SELECT id, collection_id, listing_id, media_url, title, caption,
                   valuation, story, aspect_ratio, sort_order
            FROM galleria_collection_items
            WHERE collection_id = $1
            ORDER BY sort_order
            LIMIT $2 OFFSET $3
          `,
          [collectionId, limit, offset]
        ),
      ]);

      const total = Number(totalResult.rows[0]?.total ?? 0);
      const loaded = offset + pageResult.rows.length;

      return {
        collection: mapCollection(collection, membershipResult.rows.map((r) => r.id)),
        items: pageResult.rows.map(mapItem),
        // `nextOffset` is null on the last page, so the client never has to
        // infer an end from a short response.
        page: {
          limit,
          offset,
          total,
          nextOffset: loaded < total ? loaded : null,
        },
      };
    }
  );

  app.post('/galleria/collections', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    if (request.authUser?.role !== 'admin') {
      reply.code(403);
      return { ok: false, error: 'Forbidden: admin role required' };
    }

    const parsed = createCollectionSchema.safeParse(request.body);
    if (!parsed.success) {
      reply.code(400);
      return { ok: false, error: 'Invalid collection', details: parsed.error.flatten() };
    }

    const data = parsed.data;
    const collectionId = randomUUID();
    const now = new Date();

    await db.query(
      `
        INSERT INTO galleria_collections
          (id, title, curator_id, curator_name, curator_avatar, cover_image_url,
           description, subtitle, theme, status, created_at, published_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
      `,
      [
        collectionId,
        data.title,
        actorUserId,
        data.curatorName,
        data.curatorAvatar,
        data.coverImageUrl,
        data.description,
        data.subtitle,
        data.theme,
        data.status,
        now,
        data.status === 'published' ? now : null,
      ]
    );

    for (let i = 0; i < data.items.length; i++) {
      const item = data.items[i];
      await db.query(
        `
          INSERT INTO galleria_collection_items
            (id, collection_id, listing_id, media_url, title, caption,
             valuation, story, aspect_ratio, sort_order, created_at)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
        `,
        [
          randomUUID(),
          collectionId,
          item.listingId ?? null,
          item.mediaUrl,
          item.title,
          item.caption,
          item.valuation,
          item.story,
          item.aspectRatio,
          i,
          now,
        ]
      );
    }

    return {
      ok: true,
      id: collectionId,
    };
  });

  // ── Editorials ──
  app.get<{ Params: { id: string } }>('/galleria/editorials/:id', async (request, reply) => {
    const { id } = request.params;
    const result = await readDb.query<GalleriaEditorialRow>(
      `SELECT id, title, excerpt, hero_image_url, author_name, author_avatar,
              body_content, body_blocks, read_time_minutes, status, theme,
              created_at, published_at, updated_at
       FROM galleria_editorials
       WHERE id = $1`,
      [id]
    );
    const row = result.rows[0];
    // Unpublished pieces resolve identically to missing ones — a draft or
    // removed editorial must not be readable via a guessed id.
    if (!row || row.status !== 'published') {
      reply.code(404);
      return { ok: false, error: 'editorial_not_found' };
    }
    return { ok: true, editorial: mapEditorial(row) };
  });

  app.get('/galleria/editorials', async () => {
    const limit = 24;
    const offset = 0;
    const result = await readDb.query<GalleriaEditorialRow>(
      `SELECT id, title, excerpt, hero_image_url, author_name, author_avatar,
              body_content, body_blocks, read_time_minutes, status, theme,
              created_at, published_at, updated_at
       FROM galleria_editorials
       WHERE status = 'published'
       ORDER BY published_at DESC NULLS LAST, created_at DESC
       LIMIT $1 OFFSET $2`,
      [limit, offset]
    );
    return { items: result.rows.map(mapEditorial) };
  });

  /**
   * The caller's own desk: every editorial they authored, draft or published,
   * newest edit first. It exists because the published list cannot answer
   * "what have I written?" — a draft is deliberately absent from every public
   * read, so without this route a member's own work has no way back.
   */
  app.get('/galleria/editorials/mine', async (request) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const result = await readDb.query<GalleriaEditorialRow>(
      `SELECT id, title, excerpt, hero_image_url, author_name, author_avatar,
              body_content, body_blocks, read_time_minutes, status, theme,
              created_at, published_at, author_id, updated_at
       FROM galleria_editorials
       WHERE author_id = $1
       ORDER BY updated_at DESC
       LIMIT 50`,
      [actorUserId]
    );
    return { items: result.rows.map(mapEditorial) };
  });

  app.post('/galleria/editorials', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const isDesk = request.authUser?.role === 'admin';

    const parsed = createEditorialSchema.safeParse(request.body);
    if (!parsed.success) {
      reply.code(400);
      return { ok: false, error: 'Invalid editorial', details: parsed.error.flatten() };
    }

    // Writing is open; publishing is not. A draft is invisible to every
    // public read, so any member may hold one. Turning it into published
    // copy is the editorial desk's call, and `status` is already the field
    // that carries that distinction — no second approval table is invented.
    if (parsed.data.status === 'published' && !isDesk) {
      reply.code(403);
      return { ok: false, error: 'Forbidden: the editorial desk publishes' };
    }

    const data = parsed.data;
    const id = randomUUID();
    const now = new Date();

    // One body, derived once. `body_blocks` is what the story actually is;
    // `body_content` is its plain-text rendering, so the two columns cannot
    // disagree and a consumer that only reads text still gets the whole story.
    const blocks = resolveEditorialBody({ blocks: data.bodyBlocks, content: data.bodyContent });

    await db.query(
      `INSERT INTO galleria_editorials
         (id, title, excerpt, hero_image_url, author_name, author_avatar,
          body_content, body_blocks, read_time_minutes, status, theme, created_at, published_at,
          author_id, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
      [
        id,
        data.title,
        // An omitted dek is taken from the story's own opening rather than
        // stored empty; a dek the author wrote is kept.
        data.excerpt.trim() || excerptFromBlocks(blocks),
        data.heroImageUrl,
        data.authorName,
        data.authorAvatar,
        JSON.stringify(flatBodyFromBlocks(blocks)),
        JSON.stringify(blocks),
        readTimeMinutesFor(blocks),
        data.status,
        data.theme,
        now,
        data.status === 'published' ? now : null,
        actorUserId,
        now,
      ]
    );

    return { ok: true, id };
  });

  /**
   * Edit or unpublish one of your own pieces. The author owns their draft;
   * once a piece is published it belongs to the issue too, so a published
   * row stays editable by its author or the desk, and only the desk can put
   * a piece back into published state.
   */
  app.patch<{ Params: { id: string } }>(
    '/galleria/editorials/:id',
    async (request, reply) => {
      const actorUserId = resolveAuthenticatedUserId(request);
      const isDesk = request.authUser?.role === 'admin';
      const { id } = request.params;

      const existing = await readDb.query<GalleriaEditorialRow>(
        `SELECT id, title, excerpt, hero_image_url, author_name, author_avatar,
                body_content, body_blocks, read_time_minutes, status, theme,
                created_at, published_at, author_id, updated_at
         FROM galleria_editorials WHERE id = $1`,
        [id]
      );
      const row = existing.rows[0];
      if (!row) {
        reply.code(404);
        return { ok: false, error: 'editorial_not_found' };
      }
      if (row.author_id !== actorUserId && !isDesk) {
        reply.code(403);
        return { ok: false, error: 'Forbidden: not your editorial' };
      }

      const parsed = updateEditorialSchema.safeParse(request.body);
      if (!parsed.success) {
        reply.code(400);
        return { ok: false, error: 'Invalid editorial', details: parsed.error.flatten() };
      }
      const patch = parsed.data;
      if (patch.status === 'published' && row.status !== 'published' && !isDesk) {
        reply.code(403);
        return { ok: false, error: 'Forbidden: the editorial desk publishes' };
      }

      const now = new Date();
      const nextStatus = patch.status ?? row.status;
      // Whichever body representation the client sent becomes the new truth, and
      // both columns are rewritten from it. A patch that touches only the text
      // re-derives the blocks; a patch that touches neither keeps what is there.
      const bodyChanged = patch.bodyBlocks !== undefined || patch.bodyContent !== undefined;
      const blocks = bodyChanged
        ? resolveEditorialBody({ blocks: patch.bodyBlocks, content: patch.bodyContent })
        : editorialBodyFromRow(row);
      const next: GalleriaEditorialRow = {
        ...row,
        title: patch.title ?? row.title,
        excerpt: patch.excerpt?.trim() || row.excerpt || excerptFromBlocks(blocks),
        hero_image_url: patch.heroImageUrl ?? row.hero_image_url,
        author_name: patch.authorName ?? row.author_name,
        author_avatar: patch.authorAvatar ?? row.author_avatar,
        body_content: JSON.stringify(flatBodyFromBlocks(blocks)),
        body_blocks: blocks,
        read_time_minutes: readTimeMinutesFor(blocks),
        status: nextStatus,
        theme: patch.theme ?? row.theme,
      };

      await db.query(
        `UPDATE galleria_editorials
           SET title = $2, excerpt = $3, hero_image_url = $4, author_name = $5,
               author_avatar = $6, body_content = $7, body_blocks = $13, read_time_minutes = $8,
               status = $9, theme = $10, published_at = $11, updated_at = $12
         WHERE id = $1`,
        [
          id,
          next.title,
          next.excerpt,
          next.hero_image_url,
          next.author_name,
          next.author_avatar,
          next.body_content,
          next.read_time_minutes,
          next.status,
          next.theme,
          // First publication stamps the date; a re-edit never moves it.
          next.status === 'published' ? (row.published_at ?? now) : row.published_at,
          now,
          JSON.stringify(blocks),
        ]
      );

      return { ok: true, id };
    },
  );

  /** Withdraw a piece. The author may withdraw their own at any status;
   *  the desk may withdraw anything it has published. */
  app.delete<{ Params: { id: string } }>(
    '/galleria/editorials/:id',
    async (request, reply) => {
      const actorUserId = resolveAuthenticatedUserId(request);
      const isDesk = request.authUser?.role === 'admin';
      const { id } = request.params;

      const existing = await readDb.query<GalleriaEditorialRow>(
        `SELECT id, title, excerpt, hero_image_url, author_name, author_avatar,
                body_content, body_blocks, read_time_minutes, status, theme,
                created_at, published_at, author_id, updated_at
         FROM galleria_editorials WHERE id = $1`,
        [id]
      );
      const row = existing.rows[0];
      if (!row) {
        reply.code(404);
        return { ok: false, error: 'editorial_not_found' };
      }
      if (row.author_id !== actorUserId && !isDesk) {
        reply.code(403);
        return { ok: false, error: 'Forbidden: not your editorial' };
      }

      await db.query(`DELETE FROM galleria_editorials WHERE id = $1`, [id]);
      return { ok: true, id };
    },
  );
}
