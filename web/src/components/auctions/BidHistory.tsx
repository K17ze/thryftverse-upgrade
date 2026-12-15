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
 *
 * The table states no total, and it bounds itself honestly. The lot's bid count counts standing bids;
 * these rows also hold the withdrawn ones, so a heading carrying that number would promise fewer records
 * than the table shows. What the read can prove — how many rows it asked the ledger route for and
 * whether it got all of them — is stated where the rows end.
 */

import type { AuctionBid } from '@/lib/contracts/auction';
import { Icon } from '@/components/ui/Icon';
import { Skeleton } from '@/components/ui/Skeleton';
import { userById } from '@/lib/data/fixtures';
import { DATA_MODE } from '@/lib/api/client';
import { formatPrice, timeAgo } from '@/lib/utils/format';
import {
  BID_LEDGER_COVERAGE_STATES,
  isBidRowOwnedBy,
  resolveBidRetractionRecord,
  topStandingBidRow,
} from '../../../../packages/domain/auctionBidLedger';
import type {
  BidLedgerCoverage,
  BidRetractionActor,
} from '../../../../packages/domain/auctionBidLedger';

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

/** What a withdrawn row may say. The actor is derived from the value the two routes can write —
 *  `resolveBidRetractionRecord` — because `retracted_reason` is stored by the bidder's own route and
 *  by the seller's bid-cancel route, and reading it as always the bidder's attributes the wrong person
 *  to a money row. A reason is only stated when the record has one. */
const RETRACTION_RECORD_LABEL: Record<BidRetractionActor, string> = {
  bidder: 'Retracted',
  seller: 'Removed by the seller',
  unknown: 'Withdrawn',
};

const RETRACTION_REASON_COPY: Record<string, string> = {
  'bidHistory.reasons.wrongAmount': 'wrong amount',
  'bidHistory.reasons.descriptionChanged': 'description changed',
  'bidHistory.reasons.sellerUnreachable': 'couldn’t reach the seller',
};

interface BidHistoryProps {
  bids: AuctionBid[];
  /** What the reading that filled this table may claim about itself. It is handed to the table
   *  rather than worked out here: only the read knows the limit it asked for and what came back
   *  against it. */
  coverage: BidLedgerCoverage;
  /** Older rows exist beyond these, and the route gave a cursor that reaches them. */
  canLoadOlder?: boolean;
  isLoadingOlder?: boolean;
  /** The next page failed. The rows already rendered are a real reading and stay as one. */
  olderFailed?: boolean;
  /** The reader paged and reached the end — the line that closes a control they used. */
  reachedEnd?: boolean;
  onLoadOlder?: () => void;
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
  coverage,
  canLoadOlder = false,
  isLoadingOlder = false,
  olderFailed = false,
  reachedEnd = false,
  onLoadOlder,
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
      <div role="status" className="flex flex-col gap-3" aria-busy aria-label="Loading bid history">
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
  // "Top bid" means the standing leader — a withdrawn row can't hold it, and neither can the row that
  // merely arrived first. This is the same rule the native record section applies, so the two clients
  // cannot name different leaders for one lot. This model names the amount `amount`, so the rows are
  // handed to the shared rule under its own field names and the answer is matched back by id.
  const topRow = topStandingBidRow(
    ordered.map((bid) => ({ id: bid.id, amountGbp: bid.amount, retractedAt: bid.retractedAt })),
  );
  const topIndex = topRow ? ordered.findIndex((bid) => bid.id === topRow.id) : -1;
  const topBid = topIndex >= 0 ? ordered[topIndex] : null;
  // The claim about completeness is handed to this table by the read that filled it
  // (`useAuctionBids`), not worked out here from the rows on screen.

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
          // Server-declared ownership wins — the bare bidderId comparison stays the fallback where the
          // wire doesn't project it. The precedence is `isBidRowOwnedBy`, the same answer the native
          // ledger uses for the same two projections.
          const mine = isBidRowOwnedBy(bid, viewerId);
          const retracted = bid.retractedAt != null;
          const retraction = resolveBidRetractionRecord(bid.retractedReason);
          // The wire's bidderName is the identity truth — fixture
          // enrichment only for fixture ids (a live-id collision would
          // attribute the bid to the wrong member).
          // bidderId is owner-only (null for third parties, contract
          // 857faa40) — the fixture enrichment resolves only when the row
          // carries its own id; otherwise the wire's masked handle stands.
          const username =
            DATA_MODE === 'fixture' && bid.bidderId != null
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
                    · {RETRACTION_RECORD_LABEL[retraction.actor]}
                    {/* The reason is private to the bidder (and the
                        seller) — other viewers read the bare mark. And a
                        record with no reason states no reason. */}
                    {(mine || viewerIsSeller) && retraction.reasonKey
                      ? ` (${RETRACTION_REASON_COPY[retraction.reasonKey] ?? ''})`
                      : ''}
                  </span>
                ) : index === topIndex ? (
                  <span className="ml-2 text-label text-success-text">
                    Top bid
                  </span>
                ) : null}
              </td>
              <td
                className={`tnum py-2.5 pr-3 text-right text-body font-bold ${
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
    {/* What this reading reaches, and what comes next, belongs at the end of the rows it describes.
        One hairline for the whole statement, not one per sentence. */}
    {coverage.state === BID_LEDGER_COVERAGE_STATES.bounded ||
    canLoadOlder ||
    olderFailed ||
    reachedEnd ? (
      <div className="mt-2 flex flex-col gap-2 border-t border-border-subtle pt-2">
        {coverage.state === BID_LEDGER_COVERAGE_STATES.bounded ? (
          <p className="text-meta text-text-muted">
            Showing the most recent {coverage.shown} bids
          </p>
        ) : null}
        {olderFailed ? (
          // A continuation that failed is not a failed read: the rows above still stand, and the reader
          // is told only that the next page did not come.
          <p className="flex items-center justify-between gap-2 text-meta text-text-muted">
            <span className="min-w-0 flex-1">The rest of the bid history didn&apos;t load.</span>
            {onLoadOlder ? (
              <button
                type="button"
                onClick={onLoadOlder}
                className="pressable shrink-0 text-caption font-semibold text-text-primary underline-offset-4 hover:underline"
              >
                Retry loading the rest
              </button>
            ) : null}
          </p>
        ) : null}
        {canLoadOlder && onLoadOlder ? (
          <button
            type="button"
            onClick={onLoadOlder}
            // A control that will not answer is a control the surface has to explain: the read already
            // on screen is in flight, and a second page asked for now would race it.
            disabled={isLoadingOlder}
            className="pressable inline-flex min-h-11 items-center text-caption font-semibold text-text-primary underline-offset-4 hover:underline disabled:opacity-60"
          >
            {isLoadingOlder ? 'Loading earlier bids' : 'Load earlier bids'}
          </button>
        ) : reachedEnd ? (
          <p className="text-meta text-text-muted">That&apos;s every bid on this lot.</p>
        ) : null}
      </div>
    ) : null}
    </>
  );
}
