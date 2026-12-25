'use client';

/**
 * PdpReviews — seller reviews on the PDP. The aggregate line and the
 * 5→1 distribution come from the server review summary when it exists
 * (SellerReviewSummary spans the full history, so the bars are honest
 * even though the section is a teaser); the row-derived fallback only
 * renders while the loaded set provably covers the declared review
 * count — the endpoint is unpaginated, so a shortfall means truncation
 * and a partial histogram would lie. Rows render the full contract:
 * buyer photo evidence (thumbs → shared MediaLightbox), the seller's
 * nested response, platform auto-reviews labelled as such rather than
 * passed off as buyer text, and listing context when the review was for
 * another item. The list windows locally ("Show more"); star chips
 * filter only once the set is deep enough to need it — and only for
 * star levels buyer reviews actually hit.
 */

import { Fragment, useMemo, useState } from 'react';
import Link from 'next/link';
import type { Listing, Review } from '@/lib/contracts/domain';
import { usePdpReviews } from '@/lib/hooks/queries';
import { DATA_MODE } from '@/lib/api/client';
import { useSession } from '@/lib/session/SessionProvider';
import { Avatar } from '@/components/ui/Avatar';
import { PdpSectionTitle } from './PdpSectionTitle';
import { Icon } from '@/components/ui/Icon';
import { Skeleton } from '@/components/ui/Skeleton';
import { AppImage } from '@/components/ui/AppImage';
import { RatingStars } from '@/components/profile/RatingStars';
import { ReviewReportSheet } from '@/components/profile/ReviewReportSheet';
import { ReviewPhotoStrip } from '@/components/review/ReviewPhotoStrip';
import { reviewerHref as reviewerProfileHref } from '@/components/profile/profileViewModel';
import { formatCount, formatDate } from '@/lib/utils/format';

interface PdpReviewsProps {
  listing: Listing;
}

/** Rows per local window step — and the page size the cursor fetches. The
 *  first "show older" expands this window within the loaded page; once the
 *  loaded set is exhausted it fetches the next server page. */
const PAGE_SIZE = 6;

/** Wire `autoReason` ('order_completed') → quiet row copy ('order
 *  completed'); absent reason → the row just says "Automatic review". */
function autoReasonLabel(reason?: string | null): string | null {
  return reason ? reason.replace(/_/g, ' ') : null;
}

function ReviewRow({
  review,
  sellerLabel,
  currentListingId,
  onReport,
}: {
  review: Review;
  /** `@handle` of the seller being reviewed — names the response block. */
  sellerLabel: string;
  /** The PDP's own listing — a same-item context link is dead weight. */
  currentListingId: string;
  onReport?: () => void;
}) {
  const href = reviewerProfileHref(review);
  const auto = review.isAutomatic;
  const avatar = auto ? (
    <span
      className="flex h-8 w-8 shrink-0 items-center justify-center"
      aria-hidden
    >
      <Icon name="check" size={16} className="text-text-muted" />
    </span>
  ) : (
    <Avatar src={review.reviewerAvatar} name={review.reviewerName} size={32} />
  );

  return (
    <article className="border-b border-border-subtle py-4 last:border-0">
      <div className="flex items-center gap-2.5">
        {auto ? (
          avatar
        ) : href ? (
          <Link
            href={href}
            aria-label={`Open ${review.reviewerName}'s profile`}
            className="shrink-0 rounded-full"
          >
            {avatar}
          </Link>
        ) : (
          <span className="shrink-0">{avatar}</span>
        )}
        <div className="min-w-0 flex-1">
          {auto ? (
            <p className="clamp-1 text-caption font-semibold text-text-muted">
              Automatic review
              {autoReasonLabel(review.autoReason) ? (
                <span className="font-normal">
                  {' '}
                  · {autoReasonLabel(review.autoReason)}
                </span>
              ) : null}
            </p>
          ) : (
            <p className="clamp-1 text-caption font-semibold text-text-primary">
              {review.reviewerName}
            </p>
          )}
          <div className="mt-0.5 flex items-center gap-2">
            <RatingStars rating={review.rating} size={12} />
            <time className="text-meta text-text-muted">{formatDate(review.date)}</time>
          </div>
        </div>
      </div>
      {review.text ? (
        <p
          className={`mt-2 text-body leading-relaxed ${
            auto ? 'text-text-muted' : 'text-text-secondary'
          }`}
        >
          {review.text}
        </p>
      ) : null}
      {/* Buyer photo evidence — moderated contract URLs, tap → viewer. */}
      {!auto && review.photoUrls && review.photoUrls.length > 0 ? (
        <ReviewPhotoStrip
          photoUrls={review.photoUrls}
          senderLabel={review.reviewerName}
          reviewDate={review.date}
        />
      ) : null}
      {/* Listing context — only when the review was for another item;
          a link back to the page you're on carries no information. */}
      {review.listing && review.listing.id !== currentListingId ? (
        <Link
          href={`/item/${review.listing.id}`}
          className="pressable mt-1 inline-flex min-h-11 max-w-full items-center gap-2 text-meta text-text-muted hover:text-text-secondary"
        >
          {review.listing.imageUrl ? (
            <span className="relative h-6 w-6 shrink-0 overflow-hidden rounded-sm bg-surface-alt">
              <AppImage
                src={review.listing.imageUrl}
                alt=""
                fill
                sizes="24px"
                className="h-full w-full"
              />
            </span>
          ) : null}
          <span className="clamp-1">{review.listing.title}</span>
        </Link>
      ) : null}
      {/* The seller's public response — nested quote grammar (Depop/
          Vinted), flat canvas, no card-in-card. */}
      {review.sellerResponse?.text ? (
        <div className="mt-2.5 border-l-2 border-border-subtle pl-3">
          <p className="text-meta font-semibold text-text-primary">
            {sellerLabel} responded
            <span className="ml-1.5 font-normal text-text-muted">
              {formatDate(review.sellerResponse.createdAt)}
            </span>
          </p>
          <p className="mt-0.5 text-body text-text-secondary">
            {review.sellerResponse.text}
          </p>
        </div>
      ) : null}
      {onReport ? (
        <button
          type="button"
          onClick={onReport}
          className="pressable mt-1 inline-flex min-h-11 items-center gap-1 py-1 text-meta text-text-muted hover:text-text-secondary"
        >
          <Icon name="flag" size={12} aria-hidden />
          Report
        </button>
      ) : null}
    </article>
  );
}

export function PdpReviews({ listing }: PdpReviewsProps) {
  const {
    data: reviewsPage,
    isLoading,
    isError,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = usePdpReviews(listing.sellerId);
  // Flatten the loaded pages. The summary rides page 0 — the server
  // aggregate spans every eligible review, so the distribution histogram
  // never depends on how many pages have loaded.
  const reviews = useMemo(
    () => reviewsPage?.pages.flatMap((page) => page.reviews) ?? [],
    [reviewsPage],
  );
  const summary = reviewsPage?.pages[0]?.summary ?? null;
  const [ratingFilter, setRatingFilter] = useState<number | null>(null);
  const { user } = useSession();
  const [reportingId, setReportingId] = useState<string | null>(null);
  // Local window within the loaded set. "Show older" expands this first, and
  // fetches the next server page only once the loaded set is exhausted — the
  // audit's 20-review cap is gone: a deep seller is browsable in full.
  const [windowSize, setWindowSize] = useState(PAGE_SIZE);

  const seller = listing.seller;
  const sellerUsername = seller?.username ?? null;
  const sellerLabel = sellerUsername ? `@${sellerUsername}` : 'Seller';

  // Newest first. Platform auto-rows stay in the ledger — labelled on
  // the row, so the count line never claims reviews we hide.
  const rows = useMemo(
    () =>
      [...(reviews ?? [])].sort(
        (a, b) => Date.parse(b.date) - Date.parse(a.date),
      ),
    [reviews],
  );
  // Buyer-authored rows — averages, the derived distribution and a star
  // filter all describe buyer sentiment; auto rows are platform
  // bookkeeping, not signal.
  const buyerRows = useMemo(() => rows.filter((r) => !r.isAutomatic), [rows]);

  const average =
    seller?.rating ??
    (buyerRows.length > 0
      ? buyerRows.reduce((s, r) => s + r.rating, 0) / buyerRows.length
      : null);
  const count = seller?.reviewCount ?? rows.length;

  // Filter chips — only when the loaded set is deep enough to need them,
  // and only for star levels with at least one buyer review behind them.
  const filterable = (reviews?.length ?? 0) > 4;
  const starLevels = useMemo(() => {
    const counts = new Map<number, number>();
    for (const r of buyerRows) {
      const star = Math.round(r.rating);
      counts.set(star, (counts.get(star) ?? 0) + 1);
    }
    return [5, 4, 3, 2, 1]
      .filter((star) => counts.has(star))
      .map((star) => ({ star, count: counts.get(star) ?? 0 }));
  }, [buyerRows]);

  // Rating distribution — five fixed bars so the axis never reshuffles.
  // Server summary first (it spans every eligible review); otherwise
  // derive from the loaded set ONLY when it provably covers the declared
  // review count. Below five ratings a histogram is noise, not signal.
  const distribution = useMemo(() => {
    const buckets = summary
      ? [5, 4, 3, 2, 1].map((star) => ({
          star,
          count:
            summary.distribution.find((d) => d.rating === star)?.count ?? 0,
        }))
      : [5, 4, 3, 2, 1].map((star) => ({
          star,
          count: buyerRows.filter((r) => Math.round(r.rating) === star).length,
        }));
    const total = buckets.reduce((s, b) => s + b.count, 0);
    const honest = summary != null || (reviews?.length ?? 0) >= count;
    return honest && total >= 5 ? { buckets, total } : null;
  }, [summary, buyerRows, reviews?.length, count]);

  const filtered =
    filterable && ratingFilter != null
      ? buyerRows.filter((r) => Math.round(r.rating) === ratingFilter)
      : rows;
  const visible = filtered.slice(0, windowSize);
  const localRemaining = filtered.length - visible.length;
  const serverHasMore = hasNextPage === true;
  // The reader can always go deeper: expand the loaded window, or — once it
  // is exhausted — fetch the next server page. Neither available means
  // everything loaded is shown and no further page exists.
  const canShowOlder = localRemaining > 0 || serverHasMore;
  const handleShowOlder = () => {
    if (localRemaining > 0) {
      setWindowSize((v) => v + PAGE_SIZE);
    } else if (serverHasMore && !isFetchingNextPage) {
      void fetchNextPage();
    }
  };

  if (isLoading) {
    return (
      <section role="status"
        className="border-t border-border-subtle py-6"
        aria-labelledby="pdp-reviews"
        aria-busy
      >
        <Skeleton className="h-5 w-36" />
        <Skeleton className="mt-4 h-4 w-44" />
        <Skeleton className="mt-4 h-16 w-full" />
      </section>
    );
  }

  // A failed fetch is not "no reviews" — say so and offer retry instead
  // of vanishing the section.
  if (isError) {
    return (
      <section className="border-t border-border-subtle py-6" aria-labelledby="pdp-reviews">
        <PdpSectionTitle id="pdp-reviews">Seller reviews</PdpSectionTitle>
        <div className="mt-3 flex items-center gap-2" role="alert">
          <Icon name="alert" size={14} className="shrink-0 text-warning-text" />
          <span className="min-w-0 flex-1 text-body text-text-secondary">
            Couldn&apos;t load reviews.
          </span>
          <button
            type="button"
            onClick={() => void refetch()}
            className="pressable shrink-0 text-caption font-semibold text-text-primary underline-offset-4 hover:underline"
          >
            Try again
          </button>
        </div>
      </section>
    );
  }

  // No real review content — the section omits rather than publishing a
  // placeholder. The seller card above still carries the contract rating.
  if (rows.length === 0) return null;

  const showAllLink = !!sellerUsername && count > rows.length;

  return (
    <section className="border-t border-border-subtle py-6" aria-labelledby="pdp-reviews">
      <PdpSectionTitle id="pdp-reviews">Seller reviews</PdpSectionTitle>

      {average != null ? (
        <p className="mt-2 flex items-center gap-1.5 text-body text-text-primary">
          <Icon name="star" filled size={16} className="text-rating-star" />
          <span className="tnum font-semibold">{average.toFixed(1)}</span>
          <span className="tnum text-text-secondary">
            · {formatCount(count)} review{count === 1 ? '' : 's'}
          </span>
        </p>
      ) : null}

      {distribution ? (
        <div
          className="mt-3 max-w-bubble space-y-1"
          aria-label="Rating distribution"
        >
          {distribution.buckets.map(({ star, count: levelCount }) => (
            <div key={star} className="flex items-center gap-2">
              <span className="tnum w-3 text-right text-meta text-text-secondary">
                {star}
              </span>
              <Icon
                name="star"
                filled
                size={12}
                className="text-rating-star"
                aria-hidden
              />
              <span className="h-0.75 flex-1 overflow-hidden rounded-full bg-surface-alt">
                <span
                  className="block h-full rounded-full bg-brand"
                  style={{
                    width: `${
                      distribution.total > 0
                        ? Math.round((levelCount / distribution.total) * 100)
                        : 0
                    }%`,
                  }}
                />
              </span>
              <span className="tnum w-6 text-right text-meta text-text-muted">
                {levelCount}
              </span>
            </div>
          ))}
        </div>
      ) : null}

      {filterable ? (
        /* Rating filter — the auctions text-toggle grammar: a quiet
           group label, then options separated by hairlines with the
           active one carrying weight, not a filled chip. */
        <div
          className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1"
          role="group"
          aria-label="Filter by rating"
        >
          <span className="text-meta text-text-muted">Rating</span>
          <button
            type="button"
            aria-pressed={ratingFilter == null}
            onClick={() => setRatingFilter(null)}
            className={`pressable relative text-body after:absolute after:-inset-y-1 after:content-[""] ${
              ratingFilter == null
                ? 'font-semibold text-text-primary'
                : 'font-medium text-text-secondary hover:text-text-primary'
            }`}
          >
            All
          </button>
          {starLevels.map(({ star, count: levelCount }) => {
            const active = ratingFilter === star;
            return (
              <Fragment key={star}>
                <span aria-hidden className="h-3.5 w-px bg-border-subtle" />
                <button
                  type="button"
                  aria-pressed={active}
                  aria-label={`${star} star reviews, ${levelCount} reviews`}
                  onClick={() =>
                    setRatingFilter((v) => (v === star ? null : star))
                  }
                  className={`pressable relative inline-flex items-center gap-1 text-body after:absolute after:-inset-y-1 after:content-[""] ${
                    active
                      ? 'font-semibold text-text-primary'
                      : 'font-medium text-text-secondary hover:text-text-primary'
                  }`}
                >
                  <Icon name="star" filled size={12} className="text-rating-star" />
                  {star}
                  {/* The histogram already carries the counts —
                      duplicating them here is label-everything
                      chrome; the row fallback shows them only when
                      the histogram itself can't. */}
                  {!distribution ? (
                    <span className="tnum font-normal text-text-muted">
                      {levelCount}
                    </span>
                  ) : null}
                </button>
              </Fragment>
            );
          })}
        </div>
      ) : null}

      <div>
        {visible.map((r) => (
          <ReviewRow
            key={r.id}
            review={r}
            sellerLabel={sellerLabel}
            currentListingId={listing.id}
            onReport={
              DATA_MODE === 'live' &&
              user != null &&
              !r.isAutomatic &&
              r.reviewerId !== user.id
                ? () => setReportingId(r.id)
                : undefined
            }
          />
        ))}
      </div>
      <ReviewReportSheet
        open={reportingId != null}
        onClose={() => setReportingId(null)}
        reviewId={reportingId}
      />

      <div className="flex flex-wrap items-center gap-x-5">
        {canShowOlder ? (
          <button
            type="button"
            onClick={handleShowOlder}
            disabled={localRemaining === 0 && isFetchingNextPage}
            className="pressable mt-3 inline-flex min-h-11 items-center gap-1 text-caption font-semibold text-text-secondary hover:text-text-primary disabled:opacity-60"
          >
            {localRemaining > 0 ? (
              <>
                Show {Math.min(PAGE_SIZE, localRemaining)} more review
                {Math.min(PAGE_SIZE, localRemaining) === 1 ? '' : 's'}
              </>
            ) : isFetchingNextPage ? (
              <>Loading older reviews…</>
            ) : (
              <>Load older reviews</>
            )}
            <Icon name="chevronDown" size={14} aria-hidden />
          </button>
        ) : null}
        {showAllLink ? (
          <Link
            href={`/u/${sellerUsername}`}
            className="pressable mt-3 inline-flex min-h-11 items-center gap-1 text-caption font-semibold text-text-secondary hover:text-text-primary"
          >
            See all reviews
            <Icon name="forward" size={14} />
          </Link>
        ) : null}
      </div>
    </section>
  );
}
