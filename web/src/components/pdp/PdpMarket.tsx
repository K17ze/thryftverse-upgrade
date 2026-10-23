'use client';

/**
 * PdpMarket — "Price history & market" evidence section.
 * Port of the mobile ItemDetailPriceMarket: one honest ledger (price drop,
 * previous price, similar-sold range, time on market) plus the "Similar
 * sold items" strip — the eBay sold-comps signal that anchors pricing
 * trust. Every row comes from a real source: live mode reads
 * /listings/:id/price-history and /listings/:id/sold-comparables (real
 * recorded price events and aggregated completed orders); fixture mode
 * derives the same rows from the bundled dataset. The per-item sold strip
 * is fixture-only — the live endpoint publishes aggregate stats, no card
 * data — so in live mode the range row stands alone. Nothing is invented:
 * failed history reads expose recovery while retaining cached evidence.
 * The section self-omits only after an empty successful read.
 *
 * As-of honesty (the StockX market-data rule): no unlabelled live-looking
 * numbers. The price ledger stamps itself with the newest event's real
 * changedAt ("Updated 2h ago") — or "Shown as at load" when the payload
 * carries no timestamp — and the sold-comps range carries its real window
 * ("Past 6 months" / the explicit date range). Freshness is never
 * fabricated: the labels only ever restate what the data itself says.
 */

import type { Listing } from '@/lib/contracts/domain';
import {
  useListingMarketBook,
  usePdpMarketEvidence,
} from '@/lib/hooks/pdp-market-queries';
import { formatDuration } from '@/lib/data/fixtures-auctions';
import Link from 'next/link';
import { AppImage } from '@/components/ui/AppImage';
import { Skeleton } from '@/components/ui/Skeleton';
import { Button } from '@/components/ui/Button';
import { timeAgo } from '@/lib/utils/format';
import { useDisplayCurrency } from '@/lib/currency';
import { PdpSectionTitle } from './PdpSectionTitle';

interface PdpMarketProps {
  listing: Listing;
}

function soldDate(iso: string | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/**
 * Period label for the sold-comps window — from the payload's own bounds,
 * never a fabricated freshness claim. A window reaching the present reads
 * "Past N months/days"; an older window prints its explicit range; bounds
 * the source didn't state degrade to the honest fetch-time label.
 */
function compsPeriodLabel(from?: string | null, to?: string | null): string {
  const fromMs = from ? Date.parse(from) : NaN;
  const toMs = to ? Date.parse(to) : NaN;
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs < fromMs) {
    return 'Shown as at load';
  }
  const days = Math.round((toMs - fromMs) / 86_400_000);
  if (Date.now() - toMs < 14 * 86_400_000) {
    if (days >= 60) {
      return `Past ${Math.round(days / 30.44)} months`;
    }
    return days >= 1 ? `Past ${days} days` : 'Past 24 hours';
  }
  const fmt = (ms: number) =>
    new Date(ms).toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    });
  return `${fmt(fromMs)} – ${fmt(toMs)}`;
}

interface InsightRow {
  label: string;
  value: string;
  muted?: boolean;
  success?: boolean;
  /** Quiet provenance line under the value — the row's as-of/period. */
  note?: string;
  /** Deep-link for rows whose evidence has a canonical detail surface. */
  href?: string;
}

export function PdpMarket({ listing }: PdpMarketProps) {
  // Display-currency pref — the whole market ledger (list price, comps,
  // bids, last sale) is read-only evidence, so every figure converts
  // post-hydration; GBP until a real rate exists.
  const { formatPrice } = useDisplayCurrency();
  const {
    priceEvents, soldComps, isLoading, priceHistoryStatus,
    isPriceHistoryFetching, retryPriceHistory,
  } = usePdpMarketEvidence(listing);
  // The public bid/ask book — a failing read contributes no rows rather
  // than an error state (same posture as sold comps above: the ledger
  // only ever shows evidence that resolved).
  const { book, isLoading: bookLoading } = useListingMarketBook(listing);

  // ── Insight rows — mirror mobile buildItemDetailDerived: only truthful
  //    facts, muted for the secondary evidence. ──
  const daysListed = listing.createdAt
    ? Math.max(
        0,
        Math.floor(
          (Date.now() - new Date(listing.createdAt).getTime()) / 86_400_000,
        ),
      )
    : null;
  const compsRange =
    soldComps != null &&
    soldComps.count >= 2 &&
    soldComps.minPrice != null &&
    soldComps.maxPrice != null
      ? { count: soldComps.count, min: soldComps.minPrice, max: soldComps.maxPrice }
      : null;
  // Per-item comp cards — fixture dataset only; the live comparables
  // endpoint publishes aggregates, so the strip can't exist in live mode.
  const compItems = soldComps?.items ?? [];
  const showDays = daysListed != null && daysListed >= 3;

  // As-of stamps — the price ledger's freshness is the newest real
  // changedAt in the event list (events arrive newest-first; the first
  // timestamped row is the latest known change). A payload without
  // timestamps says so instead of posing as current.
  const latestChangedAt = priceEvents.find((e) => e.changedAt)?.changedAt;
  const latestChangedLabel = latestChangedAt ? timeAgo(latestChangedAt) : '';
  const priceAsOf = priceEvents.length
    ? latestChangedLabel
      ? `Updated ${latestChangedLabel}`
      : 'Shown as at load'
    : null;
  const compsPeriod = compsRange
    ? compsPeriodLabel(soldComps?.dateFrom, soldComps?.dateTo)
    : null;

  if ((isLoading || bookLoading) && !priceEvents.length && !compsRange && !showDays && !book && priceHistoryStatus !== 'error') {
    return (
      <section role="status"
        className="border-t border-border-subtle py-6"
        aria-busy
        aria-label="Price history and market"
      >
        <Skeleton className="mb-3 h-5 w-44" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="mt-2.5 h-4 w-3/4" />
      </section>
    );
  }

  const rows: InsightRow[] = [];
  // Events arrive newest-first (the live endpoint orders changed_at DESC;
  // the fixture emits its single derived event). The oldest event's
  // previousPrice is the true list price — the latest event's isn't, once
  // more than one change has been recorded.
  const earliestEvent = priceEvents[priceEvents.length - 1];
  if (earliestEvent) {
    // The server records every price change, rises included — only real
    // reductions earn the success row; a rise gets no editorialising.
    const drops = priceEvents.filter((e) => e.newPrice < e.previousPrice);
    rows.push({
      label: 'Listed at',
      value: formatPrice(earliestEvent.previousPrice),
      muted: true,
    });
    if (drops.length) {
      const dropPercent = Math.max(
        0,
        Math.round(
          ((earliestEvent.previousPrice - listing.price) / earliestEvent.previousPrice) * 100,
        ),
      );
      rows.push({
        label: 'Reduced',
        value: `${drops.length === 1 ? 'once' : `${drops.length} times`} · −${dropPercent}%`,
        success: true,
      });
    }
  } else if (priceHistoryStatus === 'success') {
    rows.push({
      label: 'Price history',
      value: 'No reductions recorded',
      muted: true,
    });
  }
  if (compsRange) {
    rows.push({
      label: `${compsRange.count} similar sold`,
      value: `${formatPrice(compsRange.min)}–${formatPrice(compsRange.max)}`,
      muted: true,
      note: compsPeriod ?? undefined,
    });
  }

  // ── Bid/ask book rows — every figure is a public aggregate from the
  //    /market read (auction counts, live-bid totals, completed-sale
  //    price). Pending-offer detail and bidder identity never arrive. ──
  const auction = book?.auction ?? null;
  if (auction) {
    const msToEnd = auction.endsAt ? Date.parse(auction.endsAt) - Date.now() : NaN;
    const msToStart = auction.startsAt ? Date.parse(auction.startsAt) - Date.now() : NaN;
    const isLive = auction.status === 'live' || (auction.status === 'upcoming' && msToStart <= 0);
    const isUpcoming = auction.status === 'upcoming' && msToStart > 0;
    const bidLabel = isLive ? 'Current bid' : isUpcoming ? 'Starting bid' : 'Final bid';
    const note = isLive
      ? [
          Number.isFinite(msToEnd) && msToEnd > 0 ? `Ends in ${formatDuration(msToEnd)}` : '',
          auction.reserveMet === false ? 'Reserve not met' : '',
        ]
          .filter(Boolean)
          .join(' · ') || undefined
      : isUpcoming && Number.isFinite(msToStart)
        ? `Starts in ${formatDuration(msToStart)}`
        : auction.status !== 'live' && auction.status !== 'upcoming'
          ? 'Auction ended'
          : undefined;
    rows.push({
      label: bidLabel,
      value: `${formatPrice(auction.currentBidGbp)} · ${auction.bidCount} ${auction.bidCount === 1 ? 'bid' : 'bids'}`,
      note,
      href: `/auctions/${auction.auctionId}`,
    });
    const liveBids = (book?.recentBids ?? []).filter((b) => !b.retracted);
    if (liveBids.length >= 2) {
      rows.push({
        label: 'Latest bids',
        value: liveBids
          .slice(0, 3)
          .map((b) => formatPrice(b.amountGbp))
          .join(' · '),
        muted: true,
      });
    }
  }
  if (book && book.openOfferCount > 0) {
    rows.push({
      label: 'Open offers',
      value: `${book.openOfferCount}`,
      muted: true,
    });
  }
  if (book?.lastSale) {
    const saleDate = soldDate(book.lastSale.soldAt);
    rows.push({
      label: 'Sold for',
      value: formatPrice(book.lastSale.priceGbp),
      note:
        [book.lastSale.channel === 'auction' ? 'At auction' : '', saleDate]
          .filter(Boolean)
          .join(' · ') || undefined,
    });
  } else if (book?.soldOffPlatform) {
    rows.push({
      label: 'Status',
      value: 'Sold off-platform',
      muted: true,
    });
  }
  if (showDays) {
    rows.push({
      label: 'Time on market',
      value: daysListed === 1 ? '1 day' : `${daysListed} days`,
      muted: true,
    });
  }

  // No evidence at all → the section self-omits rather than publishing a
  // lone "nothing happened" row (mobile hides the whole block likewise).
  if (!earliestEvent && !compsRange && !showDays && !book && priceHistoryStatus === 'success' && !bookLoading) return null;

  return (
    <section className="border-t border-border-subtle py-6" aria-labelledby="pdp-market">
      <PdpSectionTitle id="pdp-market" className="mb-3">
        Price history &amp; market
      </PdpSectionTitle>

      {/* The ledger's as-of stamp — the newest real changedAt in the
          payload, or the honest fetch-time label when it carries none. */}
      {priceAsOf ? (
        <p suppressHydrationWarning className="tnum mb-1 text-meta text-text-muted">
          {priceAsOf}
        </p>
      ) : null}

      {priceHistoryStatus === 'pending' ? (
        <p role="status" className="py-2.5 text-body text-text-secondary">
          Loading price history…
        </p>
      ) : priceHistoryStatus === 'error' ? (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-1">
          <p role="status" className="text-body text-text-secondary">
            {priceEvents.length ? 'Couldn’t refresh price history. Showing the last loaded changes.' : 'Price history is unavailable.'}
          </p>
          <Button variant="quiet" onClick={retryPriceHistory} disabled={isPriceHistoryFetching} aria-label="Retry price history">
            {isPriceHistoryFetching ? 'Retrying…' : 'Try again'}
          </Button>
        </div>
      ) : null}

      <dl>
        {rows.map((row) => (
          <div
            key={row.label}
            className="flex items-baseline justify-between gap-4 border-b border-border-subtle py-2.5 last:border-0"
          >
            <dt className="text-body text-text-secondary">{row.label}</dt>
            <dd
              suppressHydrationWarning
              className={`tnum text-right text-body font-medium ${
                row.success
                  ? 'text-success-text'
                  : row.muted
                    ? 'text-text-secondary'
                    : 'text-text-primary'
              }`}
            >
              {row.href ? (
                <Link
                  href={row.href}
                  suppressHydrationWarning
                  className="underline-offset-4 transition-colors hover:text-text-secondary hover:underline"
                >
                  {row.value}
                </Link>
              ) : (
                row.value
              )}
              {row.note ? (
                <span
                  suppressHydrationWarning
                  className="tnum block text-meta font-normal text-text-muted"
                >
                  {row.note}
                </span>
              ) : null}
            </dd>
          </div>
        ))}
      </dl>

      {compItems.length >= 2 ? (
        <div className="mt-5">
          <h3 className="mb-3 text-label text-text-secondary">
            Similar sold items
          </h3>
          {/* Sold comparables are read-only cards — nothing inside the strip
              takes focus, so a keyboard user could never reach the half of it
              that is off-screen. The strip itself becomes the tab stop (arrow
              keys scroll it) and the global :focus-visible ring in
              globals.css draws it. The h3 above is the visible label; no
              aria-label here — a name would fight the visible card text. */}
          <div
            className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0"
            role="list"
            tabIndex={0}
          >
            {compItems.map((comp) => {
              const date = soldDate(comp.soldAt);
              return (
                <div key={comp.id} role="listitem" className="w-32.5 shrink-0 sm:w-37.5">
                  {/* No "Sold" stamp on the media — the strip's own
                      heading already states it; the badge restated the
                      same fact on every card. */}
                  <AppImage
                    src={comp.image}
                    alt={comp.title}
                    sizes="150px"
                    className="aspect-product w-full rounded-xl"
                  />
                  <p className="clamp-1 mt-1.5 text-caption text-text-secondary">
                    {comp.brand ? `${comp.brand} — ` : ''}
                    {comp.title}
                  </p>
                  <p className="mt-0.5 text-caption">
                    <span className="tnum font-semibold text-text-primary">
                      {formatPrice(comp.soldPrice)}
                    </span>
                    {date ? (
                      <span suppressHydrationWarning className="text-text-muted">
                        {' '}
                        · {date}
                      </span>
                    ) : null}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
    </section>
  );
}
