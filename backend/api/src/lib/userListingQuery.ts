import { createHash } from 'node:crypto';
import { z } from 'zod';
import {
  buildListingSortPlan,
  listingSortCursorFromRow,
  listingSortCursorKind,
  type ListingCursor,
  type ListingCursorRow,
} from './listingSort.js';
import { buyerVisibleStatusSql } from './listingPredicates.js';

/**
 * A seller's own browse scopes. Every status the platform can put a listing in
 * is requestable by its owner.
 *
 * `scheduled` and `risk_pending` were missing, which is what made the seller's
 * inventory rail unable to ask the server for a bucket it was already counting:
 * a queued listing and a listing held by review are real inventory the seller is
 * waiting on, and both are non-public.
 */
const STATUS_PARAMS = [
  'draft',
  'active',
  'paused',
  'sold',
  'scheduled',
  'risk_pending',
  'deleted',
] as const;

/**
 * Which persisted rows belong to a requested bucket: each one is the spelling the schema holds.
 *
 * `reserved` is deliberately not here. It is the legacy spelling of a sale awaiting payment, and the
 * shared vocabulary resolves it to Sold — but no migration has ever admitted it to `listings.status`
 * (031, 157 and 395 all spell the column without it), so it is a value a *payload* may still claim
 * and a column can never hold. Naming it in a WHERE would assert rows that the schema forbids, and
 * the row's badge, the tab's count and the owner's actions already resolve it to Sold, which is
 * where the row is filed.
 */

export const userListingQuerySchema = z.object({
  status: z.enum(STATUS_PARAMS).optional(),
  // A cross-cutting filter, not a status: a pending offer is something a listing
  // holds while it is in some lifecycle bucket. Declaring it as its own parameter
  // is what lets the Offers tab be answered by the server instead of picked out
  // of whatever rows the client happened to load.
  offers: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  limit: z.coerce.number().int().min(1).max(200).default(60),
  cursor: z.string().max(500).optional(),
  q: z.string().trim().max(120).default(''),
  // Every sort the sort engine implements. A scope the app offers in its sort
  // menu has to be a scope the server can answer, or the menu can only order
  // the page the client already has.
  sort: z.enum([
    'newest',
    'oldest',
    'recently_updated',
    'price_asc',
    'price_desc',
    'most_liked',
    'ending_soon',
  ]).default('newest'),
});

type Input = z.infer<typeof userListingQuerySchema>;
const timestamp = z.string().datetime({ offset: true });
const decimal = z.string().regex(/^\d{1,10}(\.\d{1,2})?$/);
const integer = z.coerce.number().int().min(0).max(1_000_000);
const cursorSchema = z.object({
  id: z.string().min(1).max(128),
  ts: timestamp.optional(),
  scope: z.string().optional(),
  // `null` is a real cursor: it means the page stopped inside a NULLS LAST tail,
  // where the next page continues on the tail's own ordering.
  value: z.union([z.string(), z.number()]).nullable().optional(),
  // The recency tiebreak a `nullableTimestamp` cursor needs to continue inside that tail.
  tiebreak: timestamp.optional(),
});

/** The row values a cursor is built from — the shape the sort engine declares. */
export type UserListingCursorRow = ListingCursorRow;

/** Seller scope and visibility are always applied before the optional search. */
export function buildUserListingQuery(userId: string, owner: boolean, input: Input) {
  const scope = createHash('sha256')
    .update(JSON.stringify([userId, owner, input.status ?? null, input.offers, input.q, input.sort]))
    .digest('hex').slice(0, 32);
  const conditions = ['l.seller_id = $1'];
  const args: unknown[] = [userId];
  if (input.offers) {
    // The same definition the row's own offer badge and the totals aggregate use:
    // a listing is "in offers" while a buyer's offer on it is pending the
    // seller's answer.
    conditions.push(
      "EXISTS (SELECT 1 FROM listing_offers lo WHERE lo.listing_id = l.id AND lo.status = 'pending')",
    );
  }
  if (input.status) {
    args.push(input.status);
    conditions.push(`l.status = $${args.length}`);
  }
  // A visitor is not browsing the seller's whole shelf. The same status leg the
  // public catalogue, the market book and the detail gate use — one definition of
  // what a buyer may be served, so a shop page and a search cannot disagree about
  // whether a row exists.
  if (!owner) conditions.push(buyerVisibleStatusSql('l', true));
  if (input.q) {
    // Treat %, _ and backslash as literal shop-search characters.
    args.push(`%${input.q.replace(/[\\%_]/g, '\\$&')}%`);
    const p = `$${args.length}`;
    conditions.push(`(l.title ILIKE ${p} OR l.brand ILIKE ${p} OR l.category ILIKE ${p} OR l.description ILIKE ${p})`);
  }
  const cursorKind = listingSortCursorKind(input.sort);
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
    const sortValue = cursorKind === 'decimal'
      // Exact decimal text, not a float: the keyset boundary has to be the price
      // the database actually stored.
      ? decimal.parse(String(value))
      : cursorKind === 'integer'
        ? integer.parse(value)
        : cursorKind === 'nullableTimestamp'
          ? value === undefined || value === null ? null : timestamp.parse(String(value))
          : timestamp.parse(String(value));
    cursor = { id: decoded.id, sortValue, tiebreak: decoded.tiebreak };
  }
  const plan = buildListingSortPlan(input.sort, cursor, args.length);
  if (plan.cursorCondition) conditions.push(plan.cursorCondition);
  args.push(...plan.cursorArgs);
  return {
    conditions,
    args,
    orderBy: plan.orderBy,
    nextCursor(row: UserListingCursorRow) {
      // Read the cursor out of the row the page stopped on, using the columns the sort engine
      // says its own ORDER BY compares. A second place choosing those columns is where a cursor
      // silently ends up carrying the wrong type — or the wrong page forever.
      const built = listingSortCursorFromRow(row, input.sort);
      return Buffer.from(
        JSON.stringify({ scope, id: row.id, value: built.sortValue, tiebreak: built.tiebreak }),
        'utf8',
      ).toString('base64url');
    },
  };
}
