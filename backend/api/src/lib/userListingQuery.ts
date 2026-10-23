import { createHash } from 'node:crypto';
import { z } from 'zod';
import { buildListingSortPlan, type ListingCursor } from './listingSort.js';

export const userListingQuerySchema = z.object({
  status: z.enum(['draft', 'active', 'paused', 'sold', 'deleted']).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(60),
  cursor: z.string().max(500).optional(),
  q: z.string().trim().max(120).default(''),
  sort: z.enum(['newest', 'price_asc', 'price_desc']).default('newest'),
});

type Input = z.infer<typeof userListingQuerySchema>;
const timestamp = z.string().datetime({ offset: true });
const cursorSchema = z.object({
  id: z.string().min(1).max(128),
  ts: timestamp.optional(),
  scope: z.string().optional(),
  value: z.union([z.string(), z.number()]).optional(),
});

/** Seller scope and visibility are always applied before the optional search. */
export function buildUserListingQuery(userId: string, owner: boolean, input: Input) {
  const scope = createHash('sha256')
    .update(JSON.stringify([userId, owner, input.status ?? null, input.q, input.sort]))
    .digest('hex').slice(0, 32);
  const conditions = ['l.seller_id = $1'];
  const args: unknown[] = [userId];
  if (input.status) {
    args.push(input.status);
    conditions.push(`l.status = $${args.length}`);
  }
  if (!owner) conditions.push("l.status IN ('active', 'reserved', 'sold')");
  if (input.q) {
    // Treat %, _ and backslash as literal shop-search characters.
    args.push(`%${input.q.replace(/[\\%_]/g, '\\$&')}%`);
    const p = `$${args.length}`;
    conditions.push(`(l.title ILIKE ${p} OR l.brand ILIKE ${p} OR l.category ILIKE ${p} OR l.description ILIKE ${p})`);
  }
  let cursor: ListingCursor | null = null;
  if (input.cursor) {
    let raw: unknown;
    try { raw = JSON.parse(Buffer.from(input.cursor, 'base64url').toString('utf8')); }
    catch { raw = null; }
    const decoded = cursorSchema.parse(raw);
    const legacy = decoded.scope === undefined && !input.q && input.sort === 'newest' && decoded.ts;
    z.custom<boolean>(valid => valid === true, { message: 'Cursor does not match this shop query' })
      .parse(Boolean(decoded.scope === scope || legacy));
    const value = legacy ? decoded.ts : decoded.value;
    const sortValue = input.sort === 'newest'
      ? timestamp.parse(value)
      : z.string().regex(/^\d{1,10}(\.\d{1,2})?$/).parse(String(value));
    cursor = { id: decoded.id, sortValue };
  }
  const plan = buildListingSortPlan(input.sort, cursor, args.length);
  if (plan.cursorCondition) conditions.push(plan.cursorCondition);
  args.push(...plan.cursorArgs);
  return {
    conditions,
    args,
    orderBy: plan.orderBy,
    nextCursor(row: { id: string; created_at: string | Date; price_gbp: string | number }) {
      const value = input.sort === 'newest'
        ? new Date(row.created_at).toISOString()
        : String(row.price_gbp);
      return Buffer.from(JSON.stringify({ scope, id: row.id, value }), 'utf8').toString('base64url');
    },
  };
}
