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
 *   `${avgRating.toFixed(1)} ★ (${reviewCount} reviews)` components/seller/analytics/AnalyticsPortfolio.tsx:164
 *   `listing.sellerRating.toFixed(1)` - no count at all  components/chat/MarketplaceChatCard.tsx:501
 *
 * Four grammars for one fact is what §4 calls "no one owned the system": a buyer who saw a
 * seller's standing in one place could not recognise it in another, and the fourth form
 * dropped the part that makes a score mean anything. This is the owner. Surfaces ask it for
 * the phrase and for the reading a screen reader gets, and they render what it returns.
 *
 * Fail-closed, per §11: a number the record does not carry is not rendered, and nothing is
 * rendered when the record carries neither. `order_reviews.rating` is bounded
 * `CHECK (rating >= 1 AND rating <= 5)` (backend/api/src/db/migrations/042_order_reviews.sql:6),
 * so an average can never legitimately be zero - a zero or an absent count both mean the
 * same thing, which is that no one has said anything about this seller yet. A "0.0" or a
 * "0 reviews" on a row would be a number invented by the client, and a client-invented number
 * on a trust signal is the same class of lie as a fabricated success state.
 *
 * The visible text is compact and the spoken text is exact, because that is how every other
 * count in this app is already read (utils/numberFormat.ts, and the identity row on the
 * seller's own profile at components/profile/MyProfileIdentityHero.tsx:281-286).
 */
import { formatCompactCount, formatFullCount } from './numberFormat';

/** The lowest and highest rating a review row can hold - the database's own bound. */
const RATING_MIN = 1;
const RATING_MAX = 5;

export interface SellerStandingFacts {
  rating?: number | null | undefined;
  reviewCount?: number | null | undefined;
}

export interface SellerStandingReading {
  /** "4.8" - null when the record states no rating. */
  ratingText: string | null;
  /** "12 reviews" / "1.2K reviews" - compact, null when the record states no count. */
  reviewText: string | null;
  /** The whole phrase, joining only the parts that exist. Never empty. */
  phrase: string;
  /** What a screen reader hears: the exact count and what the number is a rating of. */
  spoken: string;
}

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
  facts: SellerStandingFacts | null | undefined,
): SellerStandingReading | null {
  const rating = ratingOf(facts?.rating);
  const reviewCount = countOf(facts?.reviewCount);
  if (rating == null && reviewCount == null) return null;

  const ratingText = rating == null ? null : rating.toFixed(1);
  const reviewText = reviewCount == null ? null :
    `${formatCompactCount(reviewCount)} ${reviewCount === 1 ? 'review' : 'reviews'}`;

  // The wordings below are not new. They are the ones the app already shows for each of
  // these three cases - the dossier row ("4.8 seller rating"), the listing row's
  // count-only branch ("12 reviews"), and the joined form used on the auction and PDP rows.
  const phrase = ratingText != null && reviewText != null
    ? `${ratingText} · ${reviewText}`
    : ratingText != null
      ? `${ratingText} seller rating`
      : (reviewText as string);

  const spoken = ratingText != null && reviewCount != null
    ? `Rated ${ratingText} out of 5 from ${formatFullCount(reviewCount)} ${reviewCount === 1 ? 'review' : 'reviews'}`
    : ratingText != null
      ? `Seller rating ${ratingText} out of 5, no published review count`
      : `${formatFullCount(reviewCount as number)} ${
          (reviewCount as number) === 1 ? 'review' : 'reviews'
        }`;

  return { ratingText, reviewText, phrase, spoken };
}
