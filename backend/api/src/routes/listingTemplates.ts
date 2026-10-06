import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';

/**
 * W26-H: Listing templates — reusable sell-form scaffolding per seller.
 *
 * A template is the sell composer's draft field subset (category,
 * subcategory, condition, size, brand, description boilerplate, discovery
 * tags, price defaults, sustainability tags, postage choices) saved under
 * a name, so repeat sellers re-list without re-entering the shared fields.
 *
 * Form fields only — the `.strict()` schema REJECTS `photos`, `media`,
 * `title` and any other key outside the template vocabulary, so media and
 * per-item identity can never be persisted into a template (migration 347).
 *
 * All routes are member-scoped via the global auth preHandler +
 * resolveAuthenticatedUserId: a seller can only ever read/write their own
 * rows (`seller_id = actor` is enforced in every query, never trusted from
 * the body).
 */

type ListingTemplateRouteDependencies = {
  app: FastifyInstance;
  db: Pool;
  readDb: Pool;
  resolveAuthenticatedUserId: (request: FastifyRequest) => string;
};

/** Per-seller ceiling — templates are scaffolding, not an inventory dump. */
const MAX_TEMPLATES_PER_SELLER = 50;
const MAX_NAME_LENGTH = 80;

/**
 * The template field vocabulary — a subset of the composer's persisted
 * draft shape (web PersistedSellDraft / mobile sell draft) minus `title`
 * (item identity) and `photos` (per-item media). `.strict()` is the
 * contract: anything outside this list is a client bug and 400s (ZodError
 * → 400 via the global error handler) rather than silently persisting
 * media references into listing_templates.
 */
const templateFieldsSchema = z
  .object({
    brand: z.string().max(80).optional(),
    category: z.string().max(120).optional(),
    subcategory: z.string().max(120).optional(),
    condition: z.string().max(60).optional(),
    size: z.string().max(60).optional(),
    description: z.string().max(2000).optional(),
    tags: z.array(z.string().max(40)).max(16).optional(),
    price: z.string().max(24).optional(),
    originalPrice: z.string().max(24).optional(),
    sustainabilityTags: z.array(z.string().max(60)).max(12).optional(),
    shippingMethod: z.string().max(24).optional(),
    shippingPayer: z.string().max(24).optional(),
  })
  .strict();

const createSchema = z.object({
  name: z.string().trim().min(1).max(MAX_NAME_LENGTH),
  fields: templateFieldsSchema,
});

const updateSchema = z.object({
  name: z.string().trim().min(1).max(MAX_NAME_LENGTH).optional(),
  fields: templateFieldsSchema.optional(),
});

const templateParamsSchema = z.object({
  templateId: z.string().min(1).max(120),
});

type TemplateRow = {
  id: string;
  name: string;
  payload: unknown;
  use_count: number;
  last_used_at: string | null;
  created_at: string;
  updated_at: string;
};

function mapRow(row: TemplateRow) {
  return {
    id: row.id,
    name: row.name,
    fields: row.payload,
    useCount: row.use_count,
    lastUsedAt: row.last_used_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const TEMPLATE_COLUMNS = `id, name, payload, use_count,
  last_used_at::text, created_at::text, updated_at::text`;

export const registerListingTemplateRoutes = ({
  app,
  db,
  readDb,
  resolveAuthenticatedUserId,
}: ListingTemplateRouteDependencies) => {
  /**
   * GET /listing-templates — the caller's templates, most recently touched
   * first (a template that's actually used should surface ahead of one
   * saved once and forgotten).
   */
  app.get('/listing-templates', async (request) => {
    const sellerId = resolveAuthenticatedUserId(request);
    const result = await readDb.query<TemplateRow>(
      `SELECT ${TEMPLATE_COLUMNS}
       FROM listing_templates
       WHERE seller_id = $1
       ORDER BY last_used_at DESC NULLS LAST, updated_at DESC
       LIMIT 200`,
      [sellerId],
    );
    return { ok: true, templates: result.rows.map(mapRow) };
  });

  /**
   * POST /listing-templates — save the current form's fields under a name.
   * `fields` is validated against the draft-subset schema; photos/title or
   * any unknown key 400s (ZodError → 400). Per-seller ceiling keeps the
   * picker honest.
   */
  app.post('/listing-templates', async (request, reply) => {
    const sellerId = resolveAuthenticatedUserId(request);
    const body = createSchema.parse(request.body);

    const id = `ltpl_${Date.now().toString(36)}_${Math.random()
      .toString(36)
      .slice(2, 10)}`;

    // The ceiling is checked and written inside one transaction under a
    // per-seller advisory lock — a concurrent create for the same seller
    // serialises on the lock, then re-counts on a fresh snapshot, so two
    // in-flight inserts can never both pass the check.
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`,
        [sellerId],
      );

      const count = await client.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM listing_templates WHERE seller_id = $1`,
        [sellerId],
      );
      if (Number(count.rows[0]?.count ?? 0) >= MAX_TEMPLATES_PER_SELLER) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: `You can keep up to ${MAX_TEMPLATES_PER_SELLER} templates — delete one first.`,
          code: 'TEMPLATE_LIMIT_REACHED',
        };
      }

      const result = await client.query<TemplateRow>(
        `INSERT INTO listing_templates (id, seller_id, name, payload)
         VALUES ($1, $2, $3, $4::jsonb)
         RETURNING ${TEMPLATE_COLUMNS}`,
        [id, sellerId, body.name, JSON.stringify(body.fields)],
      );
      await client.query('COMMIT');
      reply.code(201);
      return { ok: true, template: mapRow(result.rows[0]) };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {
        // The transaction may already be aborted — releasing the client
        // back to the pool is what matters.
      });
      throw err;
    } finally {
      client.release();
    }
  });

  /**
   * PATCH /listing-templates/:templateId — rename and/or replace the field
   * payload. Owner-scoped: a template id the caller doesn't own 404s rather
   * than leaking existence.
   */
  app.patch('/listing-templates/:templateId', async (request, reply) => {
    const sellerId = resolveAuthenticatedUserId(request);
    const { templateId } = templateParamsSchema.parse(request.params);
    const body = updateSchema.parse(request.body ?? {});

    if (body.name === undefined && body.fields === undefined) {
      reply.code(400);
      return { ok: false, error: 'Nothing to update' };
    }

    const result = await db.query<TemplateRow>(
      `UPDATE listing_templates
       SET name = COALESCE($3, name),
           payload = COALESCE($4::jsonb, payload),
           updated_at = NOW()
       WHERE id = $1 AND seller_id = $2
       RETURNING ${TEMPLATE_COLUMNS}`,
      [
        templateId,
        sellerId,
        body.name ?? null,
        body.fields !== undefined ? JSON.stringify(body.fields) : null,
      ],
    );
    if (!result.rowCount) {
      reply.code(404);
      return { ok: false, error: 'Template not found' };
    }
    return { ok: true, template: mapRow(result.rows[0]) };
  });

  /**
   * POST /listing-templates/:templateId/apply — the composer applied this
   * template: bump the honest usage signal (use_count / last_used_at) that
   * the list ordering and seller analytics read. Returns the template so
   * the client needs no second fetch.
   */
  app.post('/listing-templates/:templateId/apply', async (request, reply) => {
    const sellerId = resolveAuthenticatedUserId(request);
    const { templateId } = templateParamsSchema.parse(request.params);
    const result = await db.query<TemplateRow>(
      `UPDATE listing_templates
       SET use_count = use_count + 1, last_used_at = NOW()
       WHERE id = $1 AND seller_id = $2
       RETURNING ${TEMPLATE_COLUMNS}`,
      [templateId, sellerId],
    );
    if (!result.rowCount) {
      reply.code(404);
      return { ok: false, error: 'Template not found' };
    }
    return { ok: true, template: mapRow(result.rows[0]) };
  });

  /**
   * DELETE /listing-templates/:templateId — remove one of the caller's
   * templates. Deleting a missing id returns ok (idempotent) but only the
   * owner's row can ever match the predicate.
   */
  app.delete('/listing-templates/:templateId', async (request) => {
    const sellerId = resolveAuthenticatedUserId(request);
    const { templateId } = templateParamsSchema.parse(request.params);
    await db.query(
      `DELETE FROM listing_templates WHERE id = $1 AND seller_id = $2`,
      [templateId, sellerId],
    );
    return { ok: true };
  });
};
