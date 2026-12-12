/**
 * Pure sort/cursor-clause builder for GET /listings.
 *
 * Extracted from the route handler so the keyset-pagination semantics are
 * unit-testable without a database. All SQL fragments use the `l.` (listings),
 * `li.` (likes aggregate) and `a.` (live auctions) aliases the handler's
 * FROM/JOIN clauses define.
 */

export type ListingSort =
  | 'newest'
  | 'oldest'
  | 'recently_updated'
  | 'price_asc'
  | 'price_desc'
  | 'most_liked'
  | 'recommended'
  | 'ending_soon';

export interface ListingCursor {
  sortValue: string | number | null;
  id: string;
  /**
   * The ORDER BY's second key, for the sorts that have one.
   *
   * `ending_soon` ranks live auctions by end time and then the whole auction-less tail by
   * recency. A cursor carrying only the auction end cannot continue inside that tail — which is
   * why it used to continue on `l.id`, and `listings.id` is a random UUID (001_init declares it
   * TEXT with no default; `createId('listing')` and `lst_${crypto.randomUUID()}` generate it), so
   * an auction-less catalogue answering "Ending soonest" came back in an arbitrary order.
   */
  tiebreak?: string;
}

/**
 * Where a cursor from an older build (no tiebreak) resumes inside the recency tail.
 *
 * Deliberately the newest possible position rather than the oldest: a page would otherwise stop
 * forever on a cursor this version cannot fully read, and dropping the rest of a shelf is worse
 * than repeating rows the reader has already seen while the next request carries a real cursor.
 */
const RECENCY_TAIL_START = '9999-12-31T23:59:59.999Z';

export interface ListingSortPlan {
  orderBy: string;
  /** Keyset predicate to AND into WHERE, or null for the first page. */
  cursorCondition: string | null;
  /** Values appended to the query args, in placeholder order. */
  cursorArgs: Array<string | number>;
}

/**
 * What a cursor must carry for each sort, so the caller reads the right column
 * out of the row it paginated on.
 *
 * The cursor codec lives here, beside the clauses it has to match, on purpose.
 * It used to be spelled by the query builder as `sort === 'newest' ? timestamp
 * : price` in three places, which is the shape of bug where adding a sort
 * silently produces a cursor that decodes as the wrong type — or as the first
 * page forever.
 *
 * - `timestamp` — the row's own value is required; a page cannot continue without it.
 * - `nullableTimestamp` — the sort has a NULLS LAST tail, so a cursor sitting in
 *   that tail legitimately carries no value. Its tail is ordered by recency, so this
 *   kind also needs `ListingCursor.tiebreak`.
 * - `decimal` — a money column: the value is carried as the exact decimal string
 *   the database produced, because a float round-trip can move a price and land
 *   the next page on the wrong side of the boundary.
 * - `integer` — a counted aggregate; zero is a real position, not an absence.
 */
export type ListingSortCursorKind = 'timestamp' | 'nullableTimestamp' | 'decimal' | 'integer';

export function listingSortCursorKind(sort: ListingSort): ListingSortCursorKind {
  if (sort === 'ending_soon') return 'nullableTimestamp';
  if (sort === 'price_asc' || sort === 'price_desc') return 'decimal';
  if (sort === 'most_liked' || sort === 'recommended') return 'integer';
  return 'timestamp';
}

/**
 * Whether this sort's clauses reference the `li.` wishlist aggregate.
 *
 * Declared by the engine because the engine owns the clause: a caller that adds
 * `ORDER BY COALESCE(li.like_count, 0)` without the join gets a query that names
 * something which is not there, and a caller that always adds the join pays for
 * an aggregate on every page load. The surface asks for the ordering it wants and
 * the engine says what that ordering needs.
 */
export function listingSortRanksByLikes(sort: ListingSort): boolean {
  return sort === 'most_liked' || sort === 'recommended';
}

/**
 * The row values a cursor is read from. `updated_at` is only required by a surface that offers
 * `recently_updated`; `like_count` only by a likes-ranked sort; `auction_ends_at` only by
 * `ending_soon`. Each is the column the matching ORDER BY expression names.
 */
export interface ListingCursorRow {
  id: string;
  created_at: string | Date;
  price_gbp: string | number;
  updated_at?: string | Date | null;
  like_count?: string | number | null;
  auction_ends_at?: string | null;
}

const asIso = (value: string | Date) => new Date(value).toISOString();

/**
 * Read the cursor a page's last row produces.
 *
 * Declared beside the clauses on purpose: the engine owns the ORDER BY, so it is the only place
 * that knows which columns a page must carry to continue. The public catalogue used to spell this
 * out itself as `sort === 'price_asc' ? Number(price) : … ? like_count : … ? auction_ends_at :
 * created_at`, which is how a money column ended up in a float cursor on one route while the shop
 * route carried the exact decimal the database stored, and how adding a sort here would silently
 * leave that route building a cursor out of the wrong column.
 */
export function listingSortCursorFromRow(row: ListingCursorRow, sort: ListingSort): ListingCursor {
  const kind = listingSortCursorKind(sort);
  if (kind === 'decimal') {
    // The exact decimal text the database produced. A float round-trip can move a price and land
    // the next page on the wrong side of the keyset boundary.
    return { id: row.id, sortValue: String(row.price_gbp) };
  }
  if (kind === 'integer') {
    // Zero is a real position in a counted ranking, not an absence.
    return { id: row.id, sortValue: Number(row.like_count ?? 0) };
  }
  if (kind === 'nullableTimestamp') {
    return { id: row.id, sortValue: row.auction_ends_at ?? null, tiebreak: asIso(row.created_at) };
  }
  return {
    id: row.id,
    // The same expression the ORDER BY ranks on, or a page continues on a value the
    // ordering never compared.
    sortValue: asIso(sort === 'recently_updated' ? row.updated_at ?? row.created_at : row.created_at),
  };
}

/**
 * Build the ORDER BY clause and (when a cursor is present) the keyset
 * predicate + args for a listings page request.
 *
 * `argOffset` is the number of args already bound, so placeholders start at
 * `$argOffset + 1`.
 */
export function buildListingSortPlan(
  sort: ListingSort,
  cursor: ListingCursor | null,
  argOffset: number,
): ListingSortPlan {
  const p = (n: number) => `$${argOffset + n}`;

  const orderBy =
    sort === 'price_asc'
      ? 'l.price_gbp ASC, l.id ASC'
      : sort === 'price_desc'
        ? 'l.price_gbp DESC, l.id DESC'
        : sort === 'most_liked' || sort === 'recommended'
          // 'Recommended' shares the client-side likes-desc semantic —
          // engagement-ranked, deterministic tiebreak by id.
          ? 'COALESCE(li.like_count, 0) DESC, l.id DESC'
          : sort === 'ending_soon'
            // Live auctions first, soonest first; everything with no live auction after them,
            // newest first. The tail's tiebreak is the same one searchExtended.ts and the
            // search-eval comparator already use (`… NULLS LAST, l.created_at DESC, l.id DESC`),
            // so the two browse paths that answer "Ending soonest" agree on what it means.
            ? 'a.ends_at ASC NULLS LAST, l.created_at DESC, l.id DESC'
            : sort === 'oldest'
              // The seller's view backwards through their own shelf.
              ? 'l.created_at ASC, l.id ASC'
              : sort === 'recently_updated'
                // 'Updated' is the COALESCE the caller paginates on: rows written
                // before updated_at existed still have a position, and a cursor
                // must rank them by the same expression the ORDER BY uses.
                ? 'COALESCE(l.updated_at, l.created_at) DESC, l.id DESC'
                : 'l.created_at DESC, l.id DESC';

  if (!cursor) {
    return { orderBy, cursorCondition: null, cursorArgs: [] };
  }

  if (sort === 'price_asc') {
    return {
      orderBy,
      cursorCondition: `(l.price_gbp, l.id) > (${p(1)}, ${p(2)})`,
      cursorArgs: [cursor.sortValue ?? 0, cursor.id],
    };
  }
  if (sort === 'price_desc') {
    return {
      orderBy,
      cursorCondition: `(l.price_gbp, l.id) < (${p(1)}, ${p(2)})`,
      cursorArgs: [cursor.sortValue ?? 0, cursor.id],
    };
  }
  if (sort === 'most_liked' || sort === 'recommended') {
    return {
      orderBy,
      cursorCondition: `(COALESCE(li.like_count, 0), l.id) < (${p(1)}, ${p(2)})`,
      cursorArgs: [cursor.sortValue ?? 0, cursor.id],
    };
  }
  if (sort === 'ending_soon') {
    const tail = cursor.tiebreak ?? RECENCY_TAIL_START;
    if (cursor.sortValue === null) {
      // Inside the recency tail: the only rows that follow are other tail rows, ordered by
      // recency. A row comparison alone would evaluate `a.ends_at` as NULL and drop them.
      return {
        orderBy,
        cursorCondition: `a.ends_at IS NULL AND (l.created_at, l.id) < (${p(1)}, ${p(2)})`,
        cursorArgs: [tail, cursor.id],
      };
    }
    // From a live-auction row, everything after it is: a later-ending auction, the same
    // auction end time at a later position in its recency tiebreak, or the entire
    // auction-less tail. Row comparison has no NULLS LAST behaviour, so the tail leg
    // has to be written out.
    return {
      orderBy,
      cursorCondition:
        `(a.ends_at IS NULL OR a.ends_at > ${p(1)}` +
        ` OR (a.ends_at = ${p(1)} AND (l.created_at, l.id) < (${p(2)}, ${p(3)})))`,
      cursorArgs: [cursor.sortValue, tail, cursor.id],
    };
  }
  if (sort === 'oldest') {
    return {
      orderBy,
      cursorCondition: `(l.created_at, l.id) > (${p(1)}, ${p(2)})`,
      cursorArgs: [cursor.sortValue ?? '', cursor.id],
    };
  }
  if (sort === 'recently_updated') {
    return {
      orderBy,
      cursorCondition: `(COALESCE(l.updated_at, l.created_at), l.id) < (${p(1)}, ${p(2)})`,
      cursorArgs: [cursor.sortValue ?? '', cursor.id],
    };
  }
  return {
    orderBy,
    cursorCondition: `(l.created_at, l.id) < (${p(1)}, ${p(2)})`,
    cursorArgs: [cursor.sortValue ?? '', cursor.id],
  };
}
