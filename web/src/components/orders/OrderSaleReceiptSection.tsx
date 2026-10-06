'use client';

/**
 * OrderSaleReceiptSection — the live-sale "video receipt" for orders won
 * during a show (W28-A / Whatnot parity).
 *
 * Reads GET /orders/:id/sale-receipt (party-gated buyer + seller). Renders
 * nothing for a non-live order — `receipt: null` is the honest absence.
 * The clip area is state-complete: an available recording renders the
 * player seeked to the lot segment; every other status renders its honest
 * line ("no recording captured" is a first-class state, never a fake
 * thumbnail). Fixture mode returns a simulated receipt flagged
 * `isPreview`, always labelled as such.
 */

import { useRef, useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { Skeleton } from '@/components/ui/Skeleton';
import { useOrderSaleReceipt } from '@/lib/hooks/order-queries';
import { formatDate, formatPrice } from '@/lib/utils/format';
import type {
  OrderSaleReceipt,
  SaleReceiptClipStatus,
  SaleReceiptTimelineEntry,
} from '@/lib/contracts/domain';

/** How many timeline rows show before the "all events" disclosure. */
const TIMELINE_VISIBLE = 8;

const clockTime = (iso: string): string =>
  new Date(iso).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

const secondsLabel = (seconds: number): string => {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
};

/** Honest clip-unavailable copy — one line per verdict, no invented detail. */
const CLIP_STATE_COPY: Record<Exclude<SaleReceiptClipStatus, 'available'>, string> = {
  pending: 'The clip unlocks once the show ends.',
  recording_disabled: 'Recording was off for this show.',
  no_recording: 'No recording was captured for this sale.',
  expired: 'This clip is no longer available — sale receipts are kept for a limited window.',
};

function timelineLabel(entry: SaleReceiptTimelineEntry, currency: string): string {
  const amount =
    entry.amountGbp != null ? ` for ${formatPrice(entry.amountGbp, currency)}` : '';
  switch (entry.type) {
    case 'bid':
      return `Bid${amount}`;
    case 'lot.scheduled':
      return 'Lot scheduled';
    case 'lot.opened':
      return 'Lot opened';
    case 'lot.closing':
      return 'Closing';
    case 'lot.closed':
      return 'Bidding closed';
    case 'lot.sold':
      return `Sold${amount}`;
    case 'lot.passed':
      return 'Passed';
    case 'lot.cancelled':
      return 'Cancelled';
    case 'lot.extension':
      return entry.extensionCount != null
        ? `Extended (×${entry.extensionCount})`
        : 'Extended';
    case 'lot.order_created':
      return 'Order created';
    case 'lot.payment_reserved':
      return 'Payment reserved';
    case 'lot.payment_failed':
      return 'Payment failed';
    case 'lot.settlement_started':
      return 'Settlement started';
    case 'lot.settlement_completed':
      return 'Settlement completed';
    case 'lot.bid_accepted':
      return `Bid accepted${amount}`;
    case 'lot.bid_rejected':
      return 'Bid rejected';
    default:
      return entry.type;
  }
}

function ClipArea({ receipt }: { receipt: OrderSaleReceipt }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const { clip } = receipt;

  if (clip.status === 'available' && clip.url) {
    return (
      <div className="mt-3">
        <video
          ref={videoRef}
          controls
          preload="metadata"
          playsInline
          src={clip.url}
          className="aspect-video w-full rounded-lg bg-black"
          onLoadedMetadata={() => {
            // Seek into the sale segment — the URL is the whole-show
            // recording; startSeconds marks where this lot opened.
            if (videoRef.current && clip.startSeconds != null && clip.startSeconds > 0) {
              videoRef.current.currentTime = clip.startSeconds;
            }
          }}
        />
        <p className="mt-2 text-caption text-text-muted">
          Sale moment from “{receipt.sessionTitle}”
          {clip.startSeconds != null && clip.endSeconds != null
            ? ` · ${secondsLabel(clip.startSeconds)}–${secondsLabel(clip.endSeconds)} into the show`
            : ''}
          {receipt.receiptExpiresAt
            ? ` · available until ${formatDate(receipt.receiptExpiresAt)}`
            : ''}
        </p>
      </div>
    );
  }

  return (
    <div className="mt-3 flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-lg border border-border bg-surface-alt">
      <Icon name="videocam" size={24} className="text-text-muted" />
      <p className="px-6 text-center text-caption text-text-muted">
        {CLIP_STATE_COPY[
          clip.status === 'available' ? 'no_recording' : clip.status
        ]}
      </p>
    </div>
  );
}

export function OrderSaleReceiptSection({ orderId }: { orderId: string }) {
  const { data: receipt, isLoading } = useOrderSaleReceipt(orderId);
  const [showAll, setShowAll] = useState(false);

  if (isLoading) {
    return (
      <section
        role="status"
        aria-busy
        aria-label="Loading sale receipt"
        className="border-b border-border-subtle py-4"
      >
        <Skeleton className="h-5 w-32" />
        <Skeleton className="mt-3 aspect-video w-full rounded-lg" />
      </section>
    );
  }

  // null is the honest verdict for a non-live order — no section at all.
  if (!receipt) return null;

  const visible = showAll
    ? receipt.timeline
    : receipt.timeline.slice(0, TIMELINE_VISIBLE);
  const hiddenCount = receipt.timeline.length - visible.length;

  return (
    <section className="border-b border-border-subtle py-4" aria-label="Sale receipt">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-body-emphasis font-semibold text-text-primary">
          <Icon name="videocam" size={18} className="text-text-secondary" />
          Won live
        </h2>
        {receipt.isPreview ? (
          <span className="rounded-full border border-border px-2 py-0.5 text-micro text-text-muted">
            Preview
          </span>
        ) : null}
      </div>
      <p className="mt-1 text-caption text-text-secondary">
        “{receipt.sessionTitle}” · sold for{' '}
        {formatPrice(receipt.salePriceGbp, receipt.currency)} ·{' '}
        {formatDate(receipt.soldAt)}
      </p>

      <ClipArea receipt={receipt} />

      {receipt.isPreview ? (
        <p className="mt-2 text-caption text-text-muted">
          Simulated receipt — live capture isn’t recorded in demo mode.
        </p>
      ) : null}

      {receipt.timeline.length > 0 ? (
        <ol className="mt-4 flex flex-col">
          {visible.map((entry, index) => {
            const isSold = entry.type === 'lot.sold';
            const key = `${entry.type}:${entry.at}:${index}`;
            return (
              <li key={key} className="flex items-baseline gap-3 py-1">
                <span
                  aria-hidden
                  className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                    isSold ? 'bg-success' : 'bg-border'
                  }`}
                />
                <span
                  className={`min-w-0 flex-1 text-caption ${
                    isSold
                      ? 'font-semibold text-text-primary'
                      : 'text-text-secondary'
                  }`}
                >
                  {timelineLabel(entry, receipt.currency)}
                </span>
                <time
                  dateTime={entry.at}
                  className="shrink-0 text-micro tabular-nums text-text-muted"
                >
                  {clockTime(entry.at)}
                </time>
              </li>
            );
          })}
        </ol>
      ) : null}

      {hiddenCount > 0 ? (
        <button
          type="button"
          onClick={() => setShowAll(true)}
          className="pressable mt-2 self-start text-caption font-medium text-text-primary underline decoration-border underline-offset-4 hover:decoration-text-secondary"
        >
          Show all {receipt.timeline.length} events
        </button>
      ) : null}
    </section>
  );
}
