import type { QueryResultRow } from 'pg';
import type { DbQueryable } from './workerHelpers.js';

/**
 * Shared-listing card facts — the server's reading of the item a chat message
 * points at.
 *
 * A shared listing is a record inside a conversation: both people read the title,
 * the price and the seller's standing as facts about a real item. Until this pass
 * `chat_messages.metadata.listingShare` was the only card on the message surface
 * whose content the sending app wrote. The send path denies server-owned keys
 * (`commerceState`, `offerCard`, `event`, `scamWarning`, `mediaUri`, …) but not
 * this one, so a client could put any price, any title and any star rating into a
 * card the other party had no way to question.
 *
 * Two precedents in this repository already draw the line being closed here:
 *  - `lib/orderChatCards.ts` re-reads the order and listing snapshot because
 *    "the emit is always derived from durable state, never from caller-supplied
 *    claims", including the cover-media LATERAL grammar reused below.
 *  - The review aggregate below is the published/restored filter
 *    `routes/sellers.ts` uses for the public seller profile: the average excludes
 *    `is_auto` rows so an automated 5★ never moves a score, while the count
 *    includes them because they render in the review list the reader sees.
 *
 * Reference evidence, verified against the shipped eBay APK
 * (.flagship/oct13-rea/com.ebay.mobile/base.apk, traces in .flagship/w194/):
 *  - `memberchat.inbox.chat.conversation.domain.ItemCard`
 *    ev_aad2b09010170033689b7826d64314f4bcadb5da4c97c5be75047a4318432127 —
 *    13 fields: itemTitle, itemPrice, imageUrl, imageZoomGuid, orderNumber,
 *    buyerProtection and the card's actions, all held as data values.
 *  - `memberchat.inbox.chat.itemcard.ui.ItemCardUxState`
 *    ev_847ec336b33a25f301621ab08191547964bc0064c5b50e4a1ae78a9956b5005a —
 *    9 fields, each one a display string or an authored SpanText list.
 *  - `memberchat.inbox.chat.itemcard.ui.ItemCardState`
 *    ev_902d0311fac29a00e9eb703a9ebb56dee73b9bc03e756ccb16adcb43bcd65bc5 —
 *    the UxState plus click events, and nothing else.
 * The card's content is authored upstream and mapped into a UI state; the renderer
 * composes none of it. Thryftverse already keeps that boundary for order cards
 * and offer cards — this moves the shared-listing card to the same side of it.
 */

export interface ListingShareFacts {
  listingId: string;
  title: string;
  /** Minor units, matching every other money field on the chat surface. */
  price: number;
  originalPrice: number | null;
  image: string | null;
  brand: string | null;
  size: string | null;
  condition: string | null;
  sellerId: string;
  sellerUsername: string | null;
  /** null when the seller has no scored review — never a fabricated 0.0. */
  sellerRating: number | null;
  sellerReviewCount: number;
  isSold: boolean;
}

/**
 * The one thing a client may assert about a shared listing: which listing it means.
 * Everything else on the card is looked up. A reference without an id is not a
 * listing card at all.
 */
export function readListingShareReference(value: unknown): { listingId: string } | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const listingId = (value as Record<string, unknown>).listingId;
  if (typeof listingId !== 'string' || listingId.trim() === '') return null;
  return { listingId: listingId.trim() };
}

interface ListingFactRow extends QueryResultRow {
  id: string;
  title: string;
  price_gbp: string | number;
  original_price_gbp: string | number | null;
  cover_image: string | null;
  brand: string | null;
  size: string | null;
  condition: string | null;
  status: string;
  seller_id: string;
  seller_username: string | null;
  avg_rating: string | number | null;
  review_count: string | number | null;
}

const MINOR_UNITS = 100;

/**
 * The published-review aggregate, correlated on `l.seller_id`. One rule, interpolated by every
 * chat query that states a standing: the average excludes `is_auto` rows so an automated 5★
 * never moves a score, while the count includes them because they render in the review list the
 * reader sees. Same filter `routes/sellers.ts` uses for the public seller profile, so a card and
 * a profile cannot disagree about the same seller.
 *
 * The three pieces below are the whole rule. Both shapes — the scalar-subquery SELECT-list
 * fragment used by the chat queries and `publishedReviewJoinSql` used by row-set readers such as
 * search cards — interpolate exactly these, so a change to eligibility or to either aggregate
 * cannot drift between the two.
 */
const PUBLISHED_REVIEW_ELIGIBILITY = `COALESCE(ps.state, 'published') IN ('published', 'restored')`;
const PUBLISHED_REVIEW_AVG_EXPRESSION = 'AVG(r.rating) FILTER (WHERE NOT r.is_auto)::numeric(3,2)';
const PUBLISHED_REVIEW_COUNT_EXPRESSION = 'COUNT(*)::text';

/** The FROM/WHERE half of the rule, bound to the seller column of the driving row. */
const publishedReviewSource = (sellerRef: string): string => `
            FROM order_reviews r
            LEFT JOIN review_publication_state ps ON ps.review_id = r.id
           WHERE r.seller_id = ${sellerRef}
             AND ${PUBLISHED_REVIEW_ELIGIBILITY}`;

const PUBLISHED_REVIEW_AGGREGATE = `
        (SELECT ${PUBLISHED_REVIEW_AVG_EXPRESSION}${publishedReviewSource('l.seller_id')}
        ) AS avg_rating,
        (SELECT ${PUBLISHED_REVIEW_COUNT_EXPRESSION}${publishedReviewSource('l.seller_id')}
        ) AS review_count`;

/**
 * The same rule as a LEFT JOIN LATERAL fragment over `sellerRef` (a seller-id column on the
 * driving row — the alias-parameter grammar `reachJoinSql` uses in sellerReach.ts). It exists for
 * readers that project MANY rows at once: a search page joins the aggregate once per statement
 * instead of running a query per card, and a caller that exposes a rating floor can put its
 * predicate on `seller_reviews.avg_rating` before LIMIT/OFFSET, so the page, the match count and
 * the floor all describe the same seller set. The chat queries keep the scalar-subquery shape
 * above because their SELECT lists already carry it; both shapes are built from the SAME three
 * pieces, so the rule is defined once.
 *
 * `sellerRef` is interpolated into SQL, so callers must pass a trusted column reference (the
 * repo's existing SQL-fragment helpers take the same contract) — never user input.
 */
export function publishedReviewJoinSql(sellerRef: string): string {
  return `
      LEFT JOIN LATERAL (
        SELECT ${PUBLISHED_REVIEW_AVG_EXPRESSION} AS avg_rating,
               ${PUBLISHED_REVIEW_COUNT_EXPRESSION} AS review_count${publishedReviewSource(sellerRef)}
      ) seller_reviews ON true`;
}

/**
 * The same rule as a scalar subquery returning the rounded average rating for
 * `sellerRef`. This is the shape a WHERE predicate needs: the facet and histogram
 * statements aggregate `listings` with their own GROUP BY and cannot join a
 * LATERAL into it without a rewrite, yet they must apply exactly the same seller
 * floor as the results route. Built from the same three pieces, so the rule stays
 * defined once.
 *
 * `sellerRef` is interpolated into SQL — pass a trusted column reference, never
 * user input (same contract as `publishedReviewJoinSql`).
 */
export function publishedReviewAvgScalarSql(sellerRef: string): string {
  return `(SELECT ${PUBLISHED_REVIEW_AVG_EXPRESSION}${publishedReviewSource(sellerRef)})`;
}

export interface ListingSellerStanding {
  listingId: string;
  sellerId: string;
  sellerUsername: string | null;
  /** null when the seller has no scored review — never a fabricated 0.0. */
  sellerRating: number | null;
  sellerReviewCount: number;
}

/** Fail-closed for both halves of a standing: no scored review means no rating, and no rating
 *  means the surface says nothing about a score. A 0.0 here would be a number the server made
 *  up — order_reviews.rating is CHECK (rating >= 1 AND rating <= 5). */
function standingOf(row: {
  seller_id: string;
  seller_username: string | null;
  avg_rating: string | number | null;
  review_count: string | number | null;
}): Omit<ListingSellerStanding, 'listingId'> {
  const avgRating = row.avg_rating === null ? null : Number(row.avg_rating);
  return {
    sellerId: row.seller_id,
    sellerUsername: row.seller_username ?? null,
    sellerRating: avgRating !== null && Number.isFinite(avgRating) ? avgRating : null,
    sellerReviewCount: Number(row.review_count ?? 0) || 0,
  };
}

interface SellerStandingRow extends QueryResultRow {
  listing_id: string;
  seller_id: string;
  seller_username: string | null;
  avg_rating: string | number | null;
  review_count: string | number | null;
}

/**
 * The standing of the seller of each listing in a batch, in one query, keyed by listing id. A
 * conversation's item card states a price and a status for the thing on the table; the standing
 * is the matching fact about the person the reader is dealing with, read with the identical
 * eligibility rule the shared-listing card uses so the two can never disagree about one seller.
 * A throw means the standing could not be read at all — callers degrade the claim, never the
 * conversation.
 */
export async function resolveListingSellerStandings(
  client: DbQueryable,
  listingIds: readonly string[],
): Promise<Map<string, ListingSellerStanding>> {
  const unique = Array.from(new Set(listingIds.filter((id) => typeof id === 'string' && id.trim() !== '')));
  const standings = new Map<string, ListingSellerStanding>();
  if (unique.length === 0) return standings;

  const result = await client.query<SellerStandingRow>(
    `SELECT
        l.id AS listing_id, l.seller_id, u.username AS seller_username,${PUBLISHED_REVIEW_AGGREGATE}
      FROM listings l
      INNER JOIN users u ON u.id = l.seller_id
      WHERE l.id = ANY($1::text[])`,
    [unique],
  );

  for (const row of result.rows) {
    standings.set(row.listing_id, {
      listingId: row.listing_id,
      ...standingOf({
        seller_id: row.seller_id,
        seller_username: row.seller_username,
        avg_rating: row.avg_rating,
        review_count: row.review_count,
      }),
    });
  }
  return standings;
}

/**
 * Resolve the trading facts for a batch of listing ids in one query. A throw means
 * the facts could not be read at all (an older schema without the review
 * lifecycle tables, for instance); callers decide what an unreadable fact is worth
 * to the conversation, and no caller may invent one.
 */
export async function resolveListingShareFacts(
  client: DbQueryable,
  listingIds: readonly string[],
): Promise<Map<string, ListingShareFacts>> {
  const unique = Array.from(new Set(listingIds.filter((id) => typeof id === 'string' && id.trim() !== '')));
  const facts = new Map<string, ListingShareFacts>();
  if (unique.length === 0) return facts;

  const result = await client.query<ListingFactRow>(
    `SELECT
        l.id, l.title, l.price_gbp, l.original_price_gbp, l.brand, l.size, l.condition,
        l.status, l.seller_id, u.username AS seller_username,
        COALESCE(
          CASE WHEN cover_media.media_type = 'video' THEN cover_media.poster_url END,
          l.image_url
        ) AS cover_image,${PUBLISHED_REVIEW_AGGREGATE}
      FROM listings l
      LEFT JOIN users u ON u.id = l.seller_id
      LEFT JOIN LATERAL (
        SELECT li.media_type, li.poster_url
        FROM listing_images li
        WHERE li.listing_id = l.id
        ORDER BY li.sort_order, li.created_at
        LIMIT 1
      ) cover_media ON true
      WHERE l.id = ANY($1::text[])`,
    [unique],
  );

  for (const row of result.rows) {
    const priceGbp = Number(row.price_gbp);
    const originalPriceGbp = row.original_price_gbp === null ? null : Number(row.original_price_gbp);
    facts.set(row.id, {
      listingId: row.id,
      ...standingOf(row),
      title: row.title,
      price: Number.isFinite(priceGbp) ? Math.round(priceGbp * MINOR_UNITS) : 0,
      originalPrice:
        originalPriceGbp !== null && Number.isFinite(originalPriceGbp)
          ? Math.round(originalPriceGbp * MINOR_UNITS)
          : null,
      image: row.cover_image ?? null,
      brand: row.brand ?? null,
      size: row.size ?? null,
      condition: row.condition ?? null,
      // `sold` is the only status the card renders as closed; a listing that was
      // deleted or never published stays what the conversation last saw, and a
      // "Sold" label on it would be invented.
      isSold: row.status === 'sold',
    });
  }

  return facts;
}
