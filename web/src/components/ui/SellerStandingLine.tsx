'use client';

/**
 * SellerStandingLine — the one line the web chat surfaces use to state a seller's published
 * standing.
 *
 * The fact is two halves and the second one is what makes the first mean anything: 4.6 from
 * 3,400 buyers outranks 5.0 from 12 (AGENTS.md §36.3). The app has been saying it several
 * ways — `star + score.toFixed(1) + " · " + count` in PdpSellerCard, BundleBuilder,
 * SellPreview, LookClient, AuctionIdentity, SharePassportSheet and the chat listing cards, each
 * writing its own markup, and none of them saying out loud what the number is: read aloud,
 * "4.6 · 34 reviews" is a number, a middot and a noun. The native app has had one owner for
 * this since `frontend/src/utils/sellerStanding.ts` — a reader that returns the phrase *and*
 * the spoken form. This is the same boundary on the web: a surface hands over the facts it was
 * given and renders what this returns, or renders nothing.
 *
 * Fail-closed, per §11 and the web's own established rule (`hasRating = reviewCount > 0` in
 * components/profile/SharePassportSheet.tsx, and `reviewCount > 0` before any rating is emitted
 * into structured data in lib/seo/structuredData.ts): a rating with no reviews behind it is a
 * placeholder, not a reputation, so this states nothing rather than a score nobody has earned.
 * The bounds are the database's own — `order_reviews.rating` is CHECK (rating >= 1 AND
 * rating <= 5) (backend/api/src/db/migrations/042_order_reviews.sql) — so a zero here can only
 * mean "no record", and saying "0.0" would be claiming the worst score on the platform.
 *
 * Scope, honestly stated: this owns the two chat surfaces that now share it. The PDP, bundle,
 * sell-preview, look and auction lines still write their own markup; they are the same fact in
 * the same grammar and should move here rather than grow a sixth variant. That migration is
 * deliberately not in this change.
 */

import { formatCount } from '@/lib/utils/format';
import { Icon } from './Icon';

/** The lowest and highest rating a review row can hold — the database's own bound. */
const RATING_MIN = 1;
const RATING_MAX = 5;

export interface SellerStandingFacts {
  rating?: number | null;
  reviewCount?: number | null;
}

interface SellerStandingLineProps {
  /** The facts the record carries, passed through as they arrived. This decides what they mean. */
  facts: SellerStandingFacts | null | undefined;
  /** Where the line sits. The line itself is the same on every surface. */
  className?: string;
}

function ratingOf(value: number | null | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (value < RATING_MIN || value > RATING_MAX) return null;
  return value;
}

function countOf(value: number | null | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const whole = Math.floor(value);
  return whole > 0 ? whole : null;
}

/**
 * The standing as the record states it, or null when it does not state both halves. Exported
 * because a surface that composes a standing line into a bigger row — the shared-listing card's
 * action dock, which appears when the card has anything to say — has to ask the same question
 * the line itself asks, and two answers to it is how a card ends up with a row that renders
 * nothing.
 */
export function stateableSellerStanding(
  facts: SellerStandingFacts | null | undefined,
): { ratingText: string; reviewCount: number } | null {
  const rating = ratingOf(facts?.rating);
  const reviewCount = countOf(facts?.reviewCount);
  if (rating === null || reviewCount === null) return null;
  return { ratingText: rating.toFixed(1), reviewCount };
}

export function SellerStandingLine({ facts, className }: SellerStandingLineProps) {
  const standing = stateableSellerStanding(facts);
  if (!standing) return null;

  const { ratingText, reviewCount } = standing;
  const plural = reviewCount === 1 ? '' : 's';

  return (
    <p
      className={className ?? 'mt-0.5 flex items-center gap-1 text-caption text-text-secondary'}
      aria-label={`Rated ${ratingText} out of 5 from ${formatCount(reviewCount)} review${plural}`}
    >
      <Icon name="star" filled size={12} className="text-rating-star" />
      <span className="tnum" aria-hidden="true">
        {ratingText}
      </span>
      <span className="tnum" aria-hidden="true">
        · {formatCount(reviewCount)} review{plural}
      </span>
    </p>
  );
}
