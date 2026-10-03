'use client';

/**
 * BidHistory — the auction's ledger, eBay grammar. Bidders are masked to
 * first name + initial ("Marie F.") — the ledger proves activity without
 * doxxing participants, so no avatars here either (a face unmasks the bid).
 * Newest first (a fresh bid lands on top), viewer's own rows marked "You",
 * top bid carries the emphasis. Server-flagged proxy rows (isAuto — the
 * resolver's automatic defence/advance) take a quiet "Automatic" marker
 * after the masked bidder name — meta tone, honest disclosure, not a
 * badge. Fixtures are authored ascending; the surface renders them
 * descending.
 */

import type { AuctionBid } from '@/lib/contracts/auction';
import { Icon } from '@/components/ui/Icon';
import { Skeleton } from '@/components/ui/Skeleton';
import { userById } from '@/lib/data/fixtures';
import { DATA_MODE } from '@/lib/api/client';
import { formatPrice, timeAgo } from '@/lib/utils/format';

/**
 * "mariefullery" → "Marie F." · "scott_art" → "Scott A." · "ellawears" →
 * "Ella W.". Deterministic from the username: split on separators/digits,
 * keep the first name and the second token's initial; a single compound
 * token keeps its first run as the given name and the rest becomes the
 * initial. Never renders enough to identify the member.
 */
export function maskBidder(username: string): string {
  const tokens = username.split(/[^a-zA-Z]+/).filter(Boolean);
  if (tokens.length >= 2) {
    return `${cap(tokens[0])} ${tokens[1].charAt(0).toUpperCase()}.`;
  }
  const word = tokens[0] ?? username;
  if (word.length <= 3) return cap(word);
  return `${cap(word.slice(0, 4))} ${word.charAt(word.length - 1).toUpperCase()}.`;
}

function cap(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

/** Wire retraction reasons → the quiet label the bidder (and seller)
 *  sees on their own withdrawn rows. Never rendered to other viewers —
 *  they get the bare "Retracted". */
const RETRACTION_REASON_LABEL: Record<string, string> = {
  wrong_amount: 'wrong amount',
  description_changed: 'description changed',
  seller_unreachable: 'couldn’t reach the seller',
};

interface BidHistoryProps {
  bids: AuctionBid[];
  /** null for guests — no row may claim "You" without a real identity. */
  viewerId: string | null | undefined;
  /** The viewer owns this auction — they read retraction reasons too. */
  viewerIsSeller?: boolean;
  /** The auction is still live — the bidder's own rows can retract. */
  canRetract?: boolean;
  onRetract?: (bid: AuctionBid) => void;
  isLoading?: boolean;
  /** Ledger fetch failed — an errored ledger is not an empty one. */
  isError?: boolean;
  onRetry?: () => void;
}

export function BidHistory({
  bids,
  viewerId,
  viewerIsSeller = false,
  canRetract = false,
  onRetract,
  isLoading,
  isError,
  onRetry,
}: BidHistoryProps) {
  if (isLoading) {
    return (
      <div className="flex flex-col gap-3" aria-busy aria-label="Loading bid history">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="flex items-center gap-3 py-2">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-4 flex-1" />
            <Skeleton className="h-4 w-16" />
          </div>
        ))}
      </div>
    );
  }

  if (isError) {
    return (
      <div className="flex items-center gap-2 py-2" role="alert">
        <Icon name="alert" size={14} className="shrink-0 text-warning-text" />
        <span className="min-w-0 flex-1 text-body text-text-secondary">
          Couldn&apos;t load bids.
        </span>
        {onRetry ? (
          <button
            type="button"
            onClick={onRetry}
            className="pressable shrink-0 text-caption font-semibold text-text-primary underline-offset-4 hover:underline"
          >
            Try again
          </button>
        ) : null}
      </div>
    );
  }

  if (bids.length === 0) {
    return (
      <p className="text-body text-text-secondary">
        No bids yet — the opening bid sets the pace.
      </p>
    );
  }

  const ordered = [...bids].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  // "Top bid" means the standing leader — a withdrawn row can't hold it.
  const topIndex = ordered.findIndex((bid) => !bid.retractedAt);
  const topBid = topIndex >= 0 ? ordered[topIndex] : null;

  return (
    <>
      {/* aria-live on a <tr> is unreliable — a visually-hidden status
          region carries the standing top bid for assistive tech instead;
          a fresh bid changes the text and gets announced while the rows
          stay purely visual. */}
      <p className="sr-only" role="status">
        {topBid != null ? `Top bid ${formatPrice(topBid.amount)}` : 'No active bids'}
      </p>
    <table className="w-full border-collapse text-left">
      <thead>
        <tr className="border-b border-border-subtle">
          <th scope="col" className="py-2 pr-3 text-left text-label text-text-muted">
            Bidder
          </th>
          <th scope="col" className="py-2 pr-3 text-right text-label text-text-muted">
            Bid
          </th>
          <th scope="col" className="py-2 text-right text-label text-text-muted">
            Time
          </th>
          {canRetract ? (
            <th scope="col" className="py-2 pl-2 text-right">
              <span className="sr-only">Bid actions</span>
            </th>
          ) : null}
        </tr>
      </thead>
      <tbody>
        {ordered.map((bid, index) => {
          // Server-declared ownership (isViewer) wins — the bare
          // bidderId comparison stays the fallback where the wire
          // doesn't project it.
          const mine =
            bid.isViewer === true || (viewerId != null && bid.bidderId === viewerId);
          const retracted = bid.retractedAt != null;
          // The wire's bidderName is the identity truth — fixture
          // enrichment only for fixture ids (a live-id collision would
          // attribute the bid to the wrong member).
          const username =
            DATA_MODE === 'fixture'
              ? (userById(bid.bidderId)?.username ?? bid.bidderName)
              : bid.bidderName;
          const exact = new Date(bid.createdAt).toLocaleString('en-GB', {
            day: 'numeric',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit',
          });
          return (
            <tr
              key={bid.id}
              className="border-b border-border-subtle last:border-b-0"
            >
              <td className="py-2.5 pr-3 text-body font-medium text-text-primary">
                {mine ? 'You' : maskBidder(username)}
                {bid.isAuto === true ? (
                  <span className="text-meta font-normal text-text-muted"> · Automatic</span>
                ) : null}
                {retracted ? (
                  <span className="text-meta font-normal text-text-muted">
                    {' '}
                    · Retracted
                    {/* The reason is private to the bidder (and the
                        seller) — other viewers read the bare mark. */}
                    {(mine || viewerIsSeller) && bid.retractedReason
                      ? ` (${RETRACTION_REASON_LABEL[bid.retractedReason] ?? 'bid withdrawn'})`
                      : ''}
                  </span>
                ) : index === topIndex ? (
                  <span className="ml-2 text-meta font-semibold uppercase tracking-wide text-success-text">
                    Top bid
                  </span>
                ) : null}
              </td>
              <td
                className={`tnum py-2.5 pr-3 text-right text-body-emphasis font-bold ${
                  retracted
                    ? 'text-text-muted line-through decoration-1'
                    : index === topIndex
                      ? 'text-text-primary'
                      : 'text-text-secondary'
                }`}
              >
                {formatPrice(bid.amount)}
              </td>
              <td
                className="tnum py-2.5 text-right text-meta text-text-muted"
                title={exact}
              >
                <time dateTime={bid.createdAt}>{timeAgo(bid.createdAt)}</time>
              </td>
              {canRetract ? (
                <td className="py-2.5 pl-2 text-right align-middle">
                  {mine && !retracted && onRetract ? (
                    <button
                      type="button"
                      onClick={() => onRetract(bid)}
                      className="pressable -my-1.5 inline-flex min-h-11 items-center rounded-sm px-1 text-caption font-semibold text-text-muted hover:text-text-primary"
                    >
                      Retract
                    </button>
                  ) : null}
                </td>
              ) : null}
            </tr>
          );
        })}
      </tbody>
    </table>
    </>
  );
}
