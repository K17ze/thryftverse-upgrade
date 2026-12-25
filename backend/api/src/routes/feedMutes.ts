/**
 * Feed mutes — the buyer's category/brand tuning (migration 427).
 *
 * Reference grammar: eBay Android 6.279.0.1 `com.ebay.mobile.feedpreferences.FeedPreferencesActivity`
 * (OBSERVED via REA), the same "tune your feed" lever Pinterest builds
 * interests on. ThryftVerse's per-listing negative loop (not_interested,
 * reversible, bound in search + recommendation retrieval) stays as-is; this
 * is the coarser taste statement on top: "stop showing me this category or
 * brand at all".
 *
 *   GET /me/feed-mutes       → the owner's mutes (newest last).
 *   POST /me/feed-mutes      → add one { kind: 'category'|'brand', value }.
 *                              Case-insensitive dedupe per (owner, kind):
 *                              re-adding returns the existing row. Cap 50.
 *   DELETE /me/feed-mutes/:id → owner-scoped removal; idempotent.
 *
 * Enforcement lives in /feed/home's listings query (in-SQL exclusion, the
 * same shape as the bidirectional block clause — never post-LIMIT). Guests
 * have no mutes and the feed pays nothing for them.
 */
import { z } from 'zod';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';

/** A taste list, not an archive. */
const MUTE_LIMIT = 50;

const MUTE_KINDS = ['category', 'brand'] as const;
type MuteKind = (typeof MUTE_KINDS)[number];

type FeedMuteRow = {
  id: string;
  kind: string;
  value: string;
  created_at: string;
};

function toPayload(row: FeedMuteRow) {
  return {
    id: row.id,
    kind: row.kind as MuteKind,
    value: row.value,
    createdAt: row.created_at,
  };
}

export interface FeedMutesRouteDependencies {
  app: FastifyInstance;
  db: Pool;
  resolveAuthenticatedUserId: (request: FastifyRequest) => string;
}

export const registerFeedMutesRoutes = ({
  app,
  db,
  resolveAuthenticatedUserId,
}: FeedMutesRouteDependencies): void => {
  app.get('/me/feed-mutes', async (request) => {
    const userId = resolveAuthenticatedUserId(request);
    const result = await db.query<FeedMuteRow>(
      `SELECT id, kind, value, created_at::text
         FROM feed_mutes
        WHERE user_id = $1
        ORDER BY created_at ASC
        LIMIT 200`,
      [userId],
    );
    return { ok: true, mutes: result.rows.map(toPayload) };
  });

  app.post('/me/feed-mutes', async (request, reply) => {
    const userId = resolveAuthenticatedUserId(request);
    const bodySchema = z.object({
      kind: z.enum(MUTE_KINDS),
      value: z.string().trim().min(1).max(60),
    });
    const parsed = bodySchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      reply.code(422);
      return { ok: false, error: 'Mutes are categories or brands (1–60 characters)' };
    }
    const { kind, value } = parsed.data;

    // Case-insensitive dedupe before insert — the unique index is the
    // backstop; this read is the honest answer path.
    const existing = await db.query<FeedMuteRow>(
      `SELECT id, kind, value, created_at::text
         FROM feed_mutes
        WHERE user_id = $1 AND kind = $2 AND lower(btrim(value)) = lower($3)
        LIMIT 1`,
      [userId, kind, value],
    );
    if (existing.rowCount) {
      return { ok: true, mute: toPayload(existing.rows[0]), alreadyPresent: true };
    }

    const count = await db.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM feed_mutes WHERE user_id = $1`,
      [userId],
    );
    if (Number(count.rows[0]?.total ?? 0) >= MUTE_LIMIT) {
      reply.code(409);
      return {
        ok: false,
        error: `Your feed tuning holds up to ${MUTE_LIMIT} mutes — remove one before adding another`,
        code: 'MUTE_LIMIT_REACHED',
      };
    }

    const inserted = await db.query<FeedMuteRow>(
      `INSERT INTO feed_mutes (user_id, kind, value)
       VALUES ($1, $2, $3)
       RETURNING id, kind, value, created_at::text`,
      [userId, kind, value],
    );
    return { ok: true, mute: toPayload(inserted.rows[0]) };
  });

  app.delete('/me/feed-mutes/:id', async (request) => {
    const userId = resolveAuthenticatedUserId(request);
    const paramsSchema = z.object({ id: z.string().min(4).max(120) });
    const { id } = paramsSchema.parse(request.params);
    // Owner-scoped; zero rows still answers ok — the end state is identical.
    await db.query(`DELETE FROM feed_mutes WHERE id = $1 AND user_id = $2`, [id, userId]);
    return { ok: true };
  });
};