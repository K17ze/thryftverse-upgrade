'use client';

import * as liveService from '@/lib/api/services/live';
import { AppImage } from '@/components/ui/AppImage';
import { Button } from '@/components/ui/Button';
import { formatPrice } from '@/lib/utils/format';
import { STATUS_LABEL } from './useHostLotBoardWorkflow';

interface CurrentLotCardProps {
  onTable: liveService.LiveLot | null | undefined;
  tableStatus: liveService.LiveLotStatus | null;
  tableBusy: boolean;
  queueLength: number;
  /** The show's configured bidding window (seconds) — null when this
   *  device never configured one; the terms line then states no window. */
  configuredWindowSeconds: number | null;
  openLot: (lot: liveService.LiveLot) => void;
  closeLot: (lot: liveService.LiveLot) => void;
  cancelLot: (lot: liveService.LiveLot) => void;
  settleLot: (lot: liveService.LiveLot) => void;
}

/** The lot's configured terms, stated before the hammer — the host panel's
 *  mirror of the native LiveSellerLotPanel terms line. Fail-closed: each
 *  segment renders only off a figure the lot aggregate states (null buys
 *  nothing), and terminal lots state none. The window segment is the
 *  configured window while the lot is scheduled; once open, the
 *  authoritative deadline owns the slot (closes_at moves with anti-snipe
 *  extensions, so the deadline shown is the server's). */
function lotTermsSegments(
  lot: liveService.LiveLot,
  configuredWindowSeconds: number | null,
): string[] {
  if (lot.status === 'sold' || lot.status === 'passed' || lot.status === 'cancelled') {
    return [];
  }
  const segments: string[] = [];
  if (lot.buyNowPrice != null && lot.buyNowPrice > 0) {
    segments.push(`Buy now ${formatPrice(lot.buyNowPrice)}`);
  }
  if (lot.reservePrice != null) {
    segments.push(`Reserve ${formatPrice(lot.reservePrice)}`);
  }
  if (lot.status === 'scheduled' && configuredWindowSeconds != null) {
    segments.push(`${configuredWindowSeconds / 60} min window`);
  } else if (
    (lot.status === 'open' || lot.status === 'closing') &&
    lot.closesAt != null
  ) {
    // Client-only render (the card mounts off a client fetch) — the clock
    // time never crosses the SSR boundary.
    segments.push(
      `Closes ${new Date(lot.closesAt).toLocaleTimeString('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
      })}`,
    );
  }
  return segments;
}

export function CurrentLotCard({
  onTable,
  tableStatus,
  tableBusy,
  queueLength,
  configuredWindowSeconds,
  openLot,
  closeLot,
  cancelLot,
  settleLot,
}: CurrentLotCardProps) {
  if (!onTable) {
    return (
      <p className="mt-3 border border-dashed border-border px-3 py-4 text-caption text-text-muted">
        Nothing on the table —{' '}
        {queueLength > 0
          ? 'pin a lot from the queue so viewers can bid.'
          : 'schedule a lot so viewers can bid.'}
      </p>
    );
  }

  const terms = lotTermsSegments(onTable, configuredWindowSeconds);

  return (
    <div className="mt-3 border border-border">
      <div className="flex items-center gap-3 border-b border-border-subtle px-3 py-2.5">
        <AppImage
          src={onTable.imageUrl}
          alt={onTable.title}
          fill
          className="h-12 w-12 shrink-0"
        />
        <div className="min-w-0 flex-1">
          <p className="clamp-1 text-caption font-semibold text-text-primary">
            Lot {onTable.lotNumber} — {onTable.title}
          </p>
          <p className="tnum mt-0.5 text-meta text-text-muted">
            {(onTable.bidCount ?? 0) > 0
              ? `${formatPrice(onTable.highBid)} · ${onTable.bidCount} bid${
                  onTable.bidCount === 1 ? '' : 's'
                }`
              : `Starts at ${formatPrice(onTable.startPrice)}`}
          </p>
          {terms.length > 0 ? (
            <p className="tnum mt-0.5 text-meta text-text-muted">
              {terms.join(' · ')}
            </p>
          ) : null}
        </div>
        <span className="shrink-0 text-label text-text-muted">
          {STATUS_LABEL[tableStatus ?? 'scheduled']}
        </span>
      </div>
      <div className="flex items-center gap-2 px-3 py-2.5">
        {tableStatus === 'scheduled' ? (
          <Button
            variant="primary"
            size="sm"
            onClick={() => openLot(onTable)}
            disabled={tableBusy}
          >
            Open bidding
          </Button>
        ) : null}
        {tableStatus === 'open' || tableStatus === 'closing' ? (
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => closeLot(onTable)}
              disabled={tableBusy}
            >
              Close lot
            </Button>
            <Button
              variant="quiet"
              size="sm"
              onClick={() => cancelLot(onTable)}
              disabled={tableBusy}
              className="text-danger-text"
            >
              Cancel
            </Button>
          </>
        ) : null}
        {tableStatus === 'sold' ? (
          <Button
            variant="primary"
            size="sm"
            onClick={() => settleLot(onTable)}
            disabled={tableBusy}
          >
            Settle — create the order
          </Button>
        ) : null}
        {tableStatus === 'passed' ? (
          <span className="text-meta text-text-muted">
            Passed with no winner — pick the next lot below.
          </span>
        ) : null}
        {tableStatus === 'cancelled' ? (
          <span className="text-meta text-text-muted">
            Cancelled — pick the next lot below.
          </span>
        ) : null}
      </div>
    </div>
  );
}