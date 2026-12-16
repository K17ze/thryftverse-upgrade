/**
 * The one reading of what a seller's record says about their standing.
 *
 * A seller's standing is two facts, and the marketplace literature is blunt about the
 * second one mattering as much as the first: 4.6 from 3,400 buyers outranks 5.0 from 12
 * (AGENTS.md §36.3, cross-platform 2026). The record has always carried both
 * (`AVG(order_reviews.rating)` and `COUNT(*)` - backend/api/src/routes/users.ts:1761-1762,
 * the same pair the seller's own profile is built from), and the app has always known it
 * was two facts - it just said it four different ways:
 *
 *   `${rating.toFixed(1)} · ${reviewCount} reviews`  components/commerce/detail/CommerceTrustDossier.tsx:77
 *   `${rating.toFixed(1)} (${reviewCount})`           components/commerce/detail/SellerInfoCard.tsx:88
 *   `listing.sellerRating.toFixed(1)` - no count at all  components/chat/MarketplaceChatCard.tsx:501
 *   `${user.rating?.toFixed(1) ?? '0.0'} · ${user.reviewCount ?? 0} reviews`  components/settings/IdentityCard.tsx:24 (since deleted — dead scaffold; this owner superseded it)
 *
 * Four grammars for one fact is what §4 calls "no one owned the system": a buyer who saw a
 * seller's standing in one place could not recognise it in another, the fourth form dropped
 * the part that makes a score mean anything, and the last one invented both of its numbers
 * when the record had neither. This is the owner. Surfaces hand it the facts they were given
 * and render what it returns.
 *
 * The wording is not here. It is in the catalogue, under the copy the checkout item card has
 * always rendered (`commerce.checkout.sellerRating` / `sellerRatingOnly` -
 * components/checkout/CheckoutItemSummary.tsx:43-51, tracked by
 * src/__tests__/pluralFormCompleteness.test.ts). What this file owns is which facts the
 * record actually carries and which of those strings that implies - the boundary the app
 * already keeps everywhere else, where the system that holds the data words it and the
 * surface only decides what to show.
 *
 * Fail-closed, per §11: a number the record does not carry is not rendered, and nothing is
 * rendered when the record carries neither. `order_reviews.rating` is bounded
 * `CHECK (rating >= 1 AND rating <= 5)` (backend/api/src/db/migrations/042_order_reviews.sql:6),
 * so an average can never legitimately be zero - a zero rating and an absent rating mean the
 * same thing, which is that no one has said anything about this seller yet. A "0.0" on a row
 * is a number invented by the client, and a client-invented number on a trust signal is the
 * same class of lie as a fabricated success state.
 *
 * Counts are passed to the catalogue as numbers, not as pre-formatted strings, so i18next
 * picks the plural form the reader's language requires - a compact "1.2K reviews" cannot be
 * plural-selected at all in a language with one/two/few/many/other forms, and a wrong plural
 * on a trust signal is a visible error. Exactness is the safe form for a number that has to
 * be read out in thirteen languages.
 */

/** The lowest and highest rating a review row can hold - the database's own bound. */
const RATING_MIN = 1;
const RATING_MAX = 5;

export interface SellerStandingFacts {
  rating?: number | null | undefined;
  reviewCount?: number | null | undefined;
}

export interface SellerStandingReading {
  /** "4.8" - null when the record states no rating. A surface draws a star glyph for a
   *  stated rating only, so this is the fact it needs rather than the whole phrase. */
  ratingText: string | null;
  /** The phrase the surface shows. Composed only from the facts the record carries. */
  phrase: string;
  /** What a screen reader hears: what the number is a rating of, and out of what. */
  spoken: string;
}

/** The surface's translate function. Keys are addressed across namespaces, as elsewhere. */
export type SellerStandingTranslate = (key: string, options?: Record<string, unknown>) => string;

const ratingOf = (value: number | null | undefined): number | null => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (value < RATING_MIN || value > RATING_MAX) return null;
  return value;
};

const countOf = (value: number | null | undefined): number | null => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const whole = Math.floor(value);
  return whole > 0 ? whole : null;
};

/**
 * The seller's standing as the record states it, or null when the record states neither
 * fact - in which case a surface says nothing, which is the truthful rendering (§11).
 */
export function describeSellerStanding(
  t: SellerStandingTranslate,
  facts: SellerStandingFacts | null | undefined,
): SellerStandingReading | null {
  const rating = ratingOf(facts?.rating);
  const reviewCount = countOf(facts?.reviewCount);
  if (rating == null && reviewCount == null) return null;

  const ratingText = rating == null ? null : rating.toFixed(1);

  if (ratingText != null && reviewCount != null) {
    return {
      ratingText,
      phrase: t('commerce:checkout.sellerRating', { rating: ratingText, count: reviewCount }),
      spoken: t('commerce:checkout.sellerRatingA11y', { rating: ratingText, count: reviewCount }),
    };
  }

  if (ratingText != null) {
    return {
      ratingText,
      phrase: t('commerce:checkout.sellerRatingOnly', { rating: ratingText }),
      spoken: t('commerce:checkout.sellerRatingOnlyA11y', { rating: ratingText }),
    };
  }

  // A count on its own is possible only on a partial read - every order_reviews row carries
  // a rating, so a real aggregate never returns one without the other. It is rendered as the
  // count it is, with no score attached, because inventing a score beside it is the lie.
  return {
    ratingText: null,
    phrase: t('commerce:checkout.sellerReviewCount', { count: reviewCount as number }),
    spoken: t('commerce:checkout.sellerReviewCount', { count: reviewCount as number }),
  };
}
