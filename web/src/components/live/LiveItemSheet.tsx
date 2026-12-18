'use client';

/**
 * LiveItemSheet — the lot detail sheet, web port of mobile's
 * LiveItemSheet. Opens from the dock's details glyph (the lot identity
 * zone already carries the /item/… link, so the sheet rides its own
 * control rather than nesting a button inside an anchor).
 *
 * Every figure is the lot engine's own: media and title from the pinned
 * snapshot, the standing bid or the host's opening price, the buy-now
 * price only while the lot is actually live (a null wire field stays a
 * null affordance — auction-only lots show nothing), the server-set
 * countdown through the same LotCountdown the dock runs, and the dock's
 * sold/passed/winner grammar on terminal lots. Brand/size/condition
 * aren't on the lot wire — they resolve through the shared ['listing',
 * id] cache the PDP owns; while that's in flight the spec slot holds a
 * skeleton, and a field that never lands simply doesn't render.
 *
 * The two exits are the platform-wide hand-offs: View listing to
 * /item/[listingId], and Search by photo to /search/visual?image= —
 * present only when the lot carries a still the route can score (the
 * same no-image → no-affordance rule the tile magnifier follows).
 */

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { AppImage } from '@/components/ui/AppImage';
import { Icon } from '@/components/ui/Icon';
import { Sheet } from '@/components/ui/Sheet';
import { Skeleton } from '@/components/ui/Skeleton';
import { data } from '@/lib/api/client';
import type * as liveService from '@/lib/api/services/live';
import { useSession } from '@/lib/session/SessionProvider';
import { formatPrice } from '@/lib/utils/format';
import { bidderLabel, LotCountdown } from './lotDisplay';

const LOT_MEDIA_ASPECT = 4 / 3;

export function LiveItemSheet({
  lot,
  open,
  onClose,
  onOpenBidHistory,
}: {
  lot: liveService.LiveLot;
  open: boolean;
  onClose: () => void;
  /** Opens the lot's masked bid ledger from the bid count (the dock's
   *  grammar — the sheet closes first, one sheet at a time). Absent when
   *  no ledger identity resolved, so the count stays honest text. */
  onOpenBidHistory?: () => void;
}) {
  const { user } = useSession();
  const listingQuery = useQuery({
    queryKey: ['listing', lot.listingId],
    queryFn: ({ signal }) => data.listing(lot.listingId, signal),
    enabled: open,
    staleTime: 60_000,
  });
  const listing = listingQuery.data ?? null;
  const specs = listing
    ? [listing.brand, listing.size, listing.condition].filter(
        (value): value is string => Boolean(value),
      )
    : [];

  const live = lot.status === 'open' || lot.status === 'closing';
  const statusLabel =
    lot.status === 'sold'
      ? 'Sold'
      : lot.status === 'closing'
        ? 'Closing'
        : lot.status === 'open'
          ? 'On the table'
          : lot.status === 'scheduled'
            ? 'Scheduled'
            : 'Passed';
  const statusTone =
    lot.status === 'sold'
      ? 'text-success-text'
      : lot.status === 'closing'
        ? 'text-warning-text'
        : 'text-text-secondary';
  // Before the first bid the honest figure is the host's opening price;
  // once bidding starts the standing high bid owns the slot.
  const priceLabel =
    lot.status === 'sold' ? 'Sold for' : lot.highBid > 0 ? 'Current bid' : 'Opening bid';
  const price = lot.highBid > 0 ? lot.highBid : lot.startPrice;
  const visualSearchHref = lot.imageUrl
    ? `/search/visual?image=${encodeURIComponent(lot.imageUrl)}`
    : null;

  return (
    <Sheet open={open} onClose={onClose} title={`Lot ${lot.lotNumber}`} maxWidth={480}>
      <div className="flex flex-col gap-4 px-5 pb-6">
        {lot.imageUrl ? (
          <AppImage
            src={lot.imageUrl}
            alt={lot.title || `Lot ${lot.lotNumber}`}
            aspectRatio={LOT_MEDIA_ASPECT}
            sizes="(max-width: 480px) calc(100vw - 40px), 440px"
            className="rounded-lg"
          />
        ) : null}

        <div className="flex flex-col gap-1.5">
          <p className="flex items-center gap-2 text-label">
            <span className={statusTone}>{statusLabel}</span>
            {/* Same rule as the dock: the clock exists only while the
                server deadline does — a host-closed lot shows none. */}
            {live && lot.closesAt != null ? (
              <LotCountdown
                closesAt={lot.closesAt}
                extensionCount={lot.extensionCount}
                tone="surface"
              />
            ) : null}
          </p>
          <p className="text-item-title text-text-primary">
            {lot.title || `Lot ${lot.lotNumber}`}
          </p>
          {/* The spec line is listing truth, not lot truth — it lands
              through the shared listing cache; a skeleton holds the slot
              until it resolves or fails honestly. */}
          {listingQuery.isPending ? (
            <Skeleton className="mt-0.5 h-3.5 w-3/5" />
          ) : specs.length > 0 ? (
            <p className="text-caption text-text-secondary">{specs.join(' · ')}</p>
          ) : null}
        </div>

        <dl className="flex flex-col gap-2 border-t border-border-subtle pt-3">
          <div className="flex items-baseline justify-between gap-4">
            <dt className="text-label text-text-secondary">{priceLabel}</dt>
            <dd className="tnum text-price-hero text-text-primary">
              {formatPrice(price)}
            </dd>
          </div>
          {(lot.bidCount ?? 0) > 0 ? (
            onOpenBidHistory ? (
              <button
                type="button"
                onClick={onOpenBidHistory}
                className="tnum pressable inline-flex min-h-8 items-center gap-1 self-start rounded-sm text-meta font-medium text-text-secondary underline-offset-2 hover:underline"
                aria-label={`${lot.bidCount} ${lot.bidCount === 1 ? 'bid' : 'bids'} — view bid history`}
              >
                <Icon name="auction" size={12} />
                {lot.bidCount} {lot.bidCount === 1 ? 'bid' : 'bids'}
              </button>
            ) : (
              <p className="tnum inline-flex items-center gap-1 text-meta text-text-secondary">
                <Icon name="auction" size={12} />
                {lot.bidCount} {lot.bidCount === 1 ? 'bid' : 'bids'}
              </p>
            )
          ) : null}
          {lot.status === 'sold' ? (
            <p className="text-caption text-text-secondary">
              {user != null && lot.winnerId === user.id
                ? 'You won this lot'
                : lot.winnerId != null
                  ? `Won by ${bidderLabel(lot, lot.winnerId)}`
                  : 'Sold without a recorded winner'}
            </p>
          ) : null}
          {/* Buy-now price is a live-lot figure — rendered only while the
              lot is genuinely purchasable, never echoed on a terminal or
              scheduled row, and absent entirely on auction-only lots. */}
          {live && lot.buyNowPrice != null ? (
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-label text-text-secondary">Buy it now</dt>
              <dd className="tnum text-price-list text-text-primary">
                {formatPrice(lot.buyNowPrice)}
              </dd>
            </div>
          ) : null}
          {live &&
          lot.reservePrice != null &&
          lot.highBid > 0 &&
          lot.highBid < lot.reservePrice ? (
            <p className="text-meta font-semibold text-warning-text">Reserve not met</p>
          ) : null}
          {/* Pre-first-bid postage honesty — the dock's exact rule: "Free"
              only when the frozen snapshot says the seller covers it. */}
          {live && lot.highBid <= 0 && (lot.bidCount ?? 0) === 0 ? (
            <p className="text-meta text-text-secondary">
              {lot.postageGbp === 0 && lot.postagePayer === 'seller'
                ? 'Free postage'
                : 'Postage is confirmed at checkout'}
            </p>
          ) : null}
        </dl>

        <div className="flex flex-col gap-2 pt-1">
          <Link
            href={`/item/${encodeURIComponent(lot.listingId)}`}
            className="pressable inline-flex h-11 items-center justify-center rounded-lg bg-brand px-5 text-body font-semibold text-text-inverse hover:bg-brand-pressed"
          >
            View listing
          </Link>
          {visualSearchHref ? (
            <Link
              href={visualSearchHref}
              className="pressable inline-flex h-11 items-center justify-center gap-1.5 rounded-lg border border-border px-5 text-body font-semibold text-text-primary hover:border-text-muted"
            >
              <Icon name="search" size={16} />
              Search by photo
            </Link>
          ) : null}
        </div>
      </div>
    </Sheet>
  );
}
