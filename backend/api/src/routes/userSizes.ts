/**
 * My Sizes — the buyer's declared size profile (migration 426).
 *
 * Reference grammar: eBay Android 6.279.0.1 `com.ebay.mobile.ui.MySizesActivity`
 * (OBSERVED via REA), the same profile shape Vinted builds its size
 * preferences on. ThryftVerse already carries a broad preferred-size MIX via
 * /users/me/personalisation and saved searches already match `filters.sizes`
 * — this is the concrete per-buyer record ("UK 9", "M", "42") those consumers
 * read.
 *
 *   GET /me/sizes      → the owner's profile, oldest declaration first.
 *   POST /me/sizes     → add one size. Case-insensitive dedupe per owner:
 *                        "uk 9" and "UK 9" are one size and the existing row
 *                        is returned, not a duplicate. Capped at 20.
 *   DELETE /me/sizes/:id → owner-scoped removal; deleting a size that is
 *                        already gone answers ok (idempotent).
 *
 * Owner-only everywhere — the profile is never public, and no route here
 * projects it to another user.
 */
import { z } from 'zod';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';

/** The profile is a profile, not an archive — the same bound the saved-search
 *  families use for per-owner collections. */
const SIZE_LIMIT = 20;

type UserSizeRow = {
  id: string;
  size_label: string;
  created_at: string;
};

function toPayload(row: UserSizeRow) {
  return {
    id: row.id,
    sizeLabel: row.size_label,
    createdAt: row.created_at,
  };
}

export interface UserSizesRouteDependencies {
  app: FastifyInstance;
  db: Pool;
  resolveAuthenticatedUserId: (request: FastifyRequest) => string;
}

export const registerUserSizesRoutes = ({
  app,
  db,
  resolveAuthenticatedUserId,
}: UserSizesRouteDependencies): void => {
  app.get('/me/sizes', async (request) => {
    const userId = resolveAuthenticatedUserId(request);
    const result = await db.query<UserSizeRow>(
      `SELECT id, size_label, created_at::text
         FROM user_sizes
        WHERE user_id = $1
        ORDER BY created_at ASC
        LIMIT 100`,
      [userId],
    );
    return { ok: true, sizes: result.rows.map(toPayload) };
  });

  app.post('/me/sizes', async (request, reply) => {
    const userId = resolveAuthenticatedUserId(request);
    const bodySchema = z.object({ sizeLabel: z.string().trim().min(1).max(24) });
    const parsed = bodySchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      reply.code(422);
      return { ok: false, error: 'Enter a size (1–24 characters)' };
    }
    const label = parsed.data.sizeLabel;

    // Case-insensitive dedupe before insert — the unique index is the backstop,
    // this read is the honest answer path (the caller gets the existing row).
    const existing = await db.query<UserSizeRow>(
      `SELECT id, size_label, created_at::text
         FROM user_sizes
        WHERE user_id = $1 AND lower(btrim(size_label)) = lower($2)
        LIMIT 1`,
      [userId, label],
    );
    if (existing.rowCount) {
      return { ok: true, size: toPayload(existing.rows[0]), alreadyPresent: true };
    }

    const count = await db.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM user_sizes WHERE user_id = $1`,
      [userId],
    );
    if (Number(count.rows[0]?.total ?? 0) >= SIZE_LIMIT) {
      reply.code(409);
      return {
        ok: false,
        error: `Your size profile holds up to ${SIZE_LIMIT} sizes — remove one before adding another`,
        code: 'SIZE_LIMIT_REACHED',
      };
    }

    try {
      const inserted = await db.query<UserSizeRow>(
        `INSERT INTO user_sizes (user_id, size_label)
         VALUES ($1, $2)
         RETURNING id, size_label, created_at::text`,
        [userId, label],
      );
      return { ok: true, size: toPayload(inserted.rows[0]) };
    } catch (error) {
      // 23505 = the unique index (user_sizes_owner_label_key) caught a
      // concurrent add of the same size — the dedupe read above is the honest
      // path, but two simultaneous submits (a double-tap, a network retry)
      // race past it. The end state is identical: the size IS on the profile.
      // Re-read the winning row and answer idempotently instead of surfacing a
      // 500 for a valid request — the same discipline the coupon code
      // generation applies to its uniqueness backstop.
      if ((error as { code?: string }).code !== '23505') throw error;
      const winner = await db.query<UserSizeRow>(
        `SELECT id, size_label, created_at::text
           FROM user_sizes
          WHERE user_id = $1 AND lower(btrim(size_label)) = lower($2)
          LIMIT 1`,
        [userId, label],
      );
      if (winner.rowCount) {
        return { ok: true, size: toPayload(winner.rows[0]), alreadyPresent: true };
      }
      // The row vanished between the conflict and the re-read (a concurrent
      // delete in a vanishingly rare interleave). State the truth rather than
      // dereferencing an absent row into a 500.
      reply.code(409);
      return {
        ok: false,
        error: 'That size could not be saved — please try again',
        code: 'SIZE_SAVE_RACE',
      };
    }
  });

  app.delete('/me/sizes/:id', async (request) => {
    const userId = resolveAuthenticatedUserId(request);
    const paramsSchema = z.object({ id: z.string().min(4).max(120) });
    const { id } = paramsSchema.parse(request.params);
    // Owner-scoped; zero rows (already gone, or never yours) still answers ok —
    // the desired end state is identical either way.
    await db.query(`DELETE FROM user_sizes WHERE id = $1 AND user_id = $2`, [id, userId]);
    return { ok: true };
  });
};