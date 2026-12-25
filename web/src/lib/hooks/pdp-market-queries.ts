'use client';

/**
 * PDP market-evidence + discovery hooks — the reads queries.ts and
 * pdp-queries.ts don't own.
 *
 *  - Price history & sold comparables: live mode reads the authoritative
 *    GET /listings/:id/price-history (listing_price_events, written on every
 *    server-side price change) and GET /listings/:id/sold-comparables
 *    (aggregated real completed orders — sample/min/median/max only, the
 *    server publishes no per-item comp cards). Fixture mode derives the
 *    same evidence synchronously from the bundled dataset. In neither
 *    mode is a number invented: a failed or empty live read yields no
 *    row, and the per-item "Similar sold" strip exists only where the
 *    data exists — fixture mode.
 *  - Similar listings: live mode reads GET /listings/:id/related (real
 *    active listings matched on category/brand) so a live PDP never
 *    deep-links a fixture id into a 404; fixture mode keeps the
 *    fixtures-commerce scorer.
 */

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { DATA_MODE } from '@/lib/api/client';
import { fetchJson } from '@/lib/api/http';
import * as listingsService from '@/lib/api/services/listings';
import type { Listing } from '@/lib/contracts/domain';
import {
  ORDERS,
  priceHistoryFor,
  soldComparablesFor,
  type ListingPriceEvent,
  type SoldComparable,
} from '@/lib/data/fixtures';
import {
  AUCTIONS,
  AUCTION_BIDS,
  toViewModel,
} from '@/lib/data/fixtures-auctions';
import { similarListings } from '@/lib/data/fixtures-commerce';

// ── Price history & sold comparables ────────────────────────────────────────

/** Wire shape of GET /listings/:id/sold-comparables — aggregate stats only. */
interface SoldComparablesWire {
  sampleSize?: number;
  minPrice?: number | null;
  medianPrice?: number | null;
  maxPrice?: number | null;
  dateFrom?: string | null;
  dateTo?: string | null;
}

/** Wire shape of GET /listings/:id/price-history rows. */
interface PriceEventWire {
  previousPrice?: number | string;
  newPrice?: number | string;
  changedAt?: string;
}

/**
 * Sold-comps evidence normalised across modes. `count`/`minPrice`/`maxPrice`
 * power the "N similar sold £X–£Y" row and the buy panel's signal clause.
 * `items` carries per-sale comp cards and exists only in fixture mode — the
 * live endpoint publishes aggregates, so no card strip can be built from it
 * without fabricating the individual sales. `dateFrom`/`dateTo` are the
 * payload's own window bounds (live: the endpoint's fields; fixture: the
 * min/max soldAt of the comp set) — the PDP market panel labels the range
 * with the real period instead of implying present-tense freshness.
 */
export interface SoldCompsEvidence {
  count: number;
  minPrice: number | null;
  maxPrice: number | null;
  /** Per-item sold comps — fixture dataset only. */
  items?: SoldComparable[];
  /** The comparables' real window bounds, when the source states them. */
  dateFrom?: string | null;
  dateTo?: string | null;
}

export interface PdpMarketEvidence {
  /** Price-change events, newest first. */
  priceEvents: ListingPriceEvent[];
  soldComps: SoldCompsEvidence | null;
  /** Live reads in flight — fixture mode resolves synchronously. */
  isLoading: boolean;
  priceHistoryStatus: 'pending' | 'error' | 'success';
  isPriceHistoryFetching: boolean;
  retryPriceHistory: () => void;
}

function finitePrice(value: number | string | null | undefined): number | null {
  const n = typeof value === 'string' ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
}

export function usePdpMarketEvidence(listing: Listing | null | undefined): PdpMarketEvidence {
  const live = DATA_MODE === 'live';
  const listingId = listing?.id ?? null;

  const historyQuery = useQuery<ListingPriceEvent[]>({
    queryKey: ['listing-price-history', listingId ?? ''],
    enabled: live && !!listingId,
    staleTime: 60_000,
    queryFn: async ({ signal }) => {
      const payload = await fetchJson<{ ok?: boolean; items?: PriceEventWire[] }>(
        `/listings/${encodeURIComponent(listingId ?? '')}/price-history`,
        undefined,
        { signal },
      );
      if (payload.ok === false || !Array.isArray(payload.items)) {
        throw new Error('Price history is unavailable');
      }
      return payload.items
        .map((e): ListingPriceEvent | null => {
          const previousPrice = finitePrice(e.previousPrice);
          const newPrice = finitePrice(e.newPrice);
          if (previousPrice == null || newPrice == null) return null;
          return e.changedAt
            ? { previousPrice, newPrice, changedAt: e.changedAt }
            : { previousPrice, newPrice };
        })
        .filter((e): e is ListingPriceEvent => e != null);
    },
  });

  const compsQuery = useQuery<SoldCompsEvidence | null>({
    queryKey: ['listing-sold-comps', listingId ?? ''],
    enabled: live && !!listingId,
    staleTime: 60_000,
    queryFn: async ({ signal }) => {
      const payload = await fetchJson<{ ok?: boolean; comparables?: SoldComparablesWire }>(
        `/listings/${encodeURIComponent(listingId ?? '')}/sold-comparables`,
        undefined,
        { signal },
      );
      const c = payload.comparables;
      if (!c || typeof c.sampleSize !== 'number' || c.sampleSize <= 0) return null;
      return {
        count: c.sampleSize,
        minPrice: finitePrice(c.minPrice),
        maxPrice: finitePrice(c.maxPrice),
        dateFrom: c.dateFrom ?? null,
        dateTo: c.dateTo ?? null,
      };
    },
  });

  const fixture = useMemo(() => {
    if (!listing || live) return { priceEvents: [], soldComps: null };
    const items = soldComparablesFor(listing);
    const prices = items.map((i) => i.soldPrice);
    // The fixture set's real window — min/max of the sales' own soldAt
    // stamps, so the period label on the range row is data, not a guess.
    const soldAts = items
      .map((i) => i.soldAt)
      .filter((d): d is string => typeof d === 'string' && d.length > 0)
      .sort();
    return {
      priceEvents: priceHistoryFor(listing),
      soldComps: items.length
        ? {
            count: items.length,
            minPrice: Math.min(...prices),
            maxPrice: Math.max(...prices),
            items,
            dateFrom: soldAts[0] ?? null,
            dateTo: soldAts[soldAts.length - 1] ?? null,
          }
        : null,
    };
  }, [listing, live]);

  if (!live) return {
    ...fixture,
    isLoading: false,
    priceHistoryStatus: 'success',
    isPriceHistoryFetching: false,
    retryPriceHistory: () => undefined,
  };
  return {
    priceEvents: historyQuery.data ?? [],
    soldComps: compsQuery.data ?? null,
    isLoading: !!listingId && (historyQuery.isPending || compsQuery.isPending),
    priceHistoryStatus: historyQuery.status,
    isPriceHistoryFetching: historyQuery.isFetching,
    retryPriceHistory: () => { void historyQuery.refetch(); },
  };
}

// ── Public bid/ask market book ───────────────────────────────────────────────
//
// GET /listings/:id/market — the per-listing market book (W27-B). There is
// no repeatable-SKU catalogue to aggregate across (Thryftverse listings are
// one-offs), so the book is the honest per-item equivalent: the current ask,
// the public bid side (live auction aggregate + a count-only read of open
// private offers), and the listing's own sale history.
//
// The endpoint is public and aggregate-only: pending offer amounts and
// bidder identity never leave the server, proxy ceilings and reserve prices
// are never emitted (reserve arrives as a met/not-met boolean). Fixture mode
// derives the same shape from the bundled auction/order datasets so the
// composition is exercised without inventing numbers.

/** Wire shape of GET /listings/:id/market — the `book` payload. */
interface MarketBookWire {
  listingId?: string;
  generatedAt?: string;
  ask?: {
    status?: string;
    priceGbp?: number | string;
    originalPriceGbp?: number | string | null;
    listedAt?: string;
  };
  bid?: {
    openOfferCount?: number;
    auctionCount?: number;
    auction?: {
      auctionId?: string;
      status?: string;
      currentBidGbp?: number | string;
      bidCount?: number;
      startingBidGbp?: number | string;
      buyNowPriceGbp?: number | string | null;
      reserveMet?: boolean | null;
      startsAt?: string;
      endsAt?: string;
      settledAt?: string | null;
      paidAt?: string | null;
    } | null;
    recentBids?: Array<{
      amountGbp?: number | string;
      createdAt?: string;
      retracted?: boolean;
    }>;
  };
  sales?: {
    platformSaleCount?: number;
    lastSale?: { priceGbp?: number | string; soldAt?: string; channel?: string } | null;
    items?: Array<{ priceGbp?: number | string; soldAt?: string; channel?: string }>;
    soldOffPlatform?: boolean;
  };
}

export interface MarketBookAuction {
  auctionId: string;
  status: string;
  currentBidGbp: number;
  bidCount: number;
  startingBidGbp: number;
  buyNowPriceGbp: number | null;
  /** null when the seller set no reserve — the floor itself is never known. */
  reserveMet: boolean | null;
  startsAt: string;
  endsAt: string;
}

export interface MarketBookBid {
  amountGbp: number;
  createdAt?: string;
  retracted: boolean;
}

export interface MarketBookSale {
  priceGbp: number;
  soldAt?: string;
  channel: 'buy_now' | 'auction';
}

export interface MarketBook {
  generatedAt?: string;
  askStatus: string;
  priceGbp: number;
  originalPriceGbp: number | null;
  openOfferCount: number;
  auction: MarketBookAuction | null;
  recentBids: MarketBookBid[];
  platformSaleCount: number;
  lastSale: MarketBookSale | null;
  soldOffPlatform: boolean;
}

export interface PdpMarketBookResult {
  book: MarketBook | null;
  isLoading: boolean;
  isError: boolean;
  isFetching: boolean;
  retry: () => void;
}

function normalizeMarketBook(wire: MarketBookWire | undefined): MarketBook | null {
  if (!wire) return null;
  const price = finitePrice(wire.ask?.priceGbp);
  if (price == null) return null;
  const auctionWire = wire.bid?.auction ?? null;
  const auction: MarketBookAuction | null =
    auctionWire?.auctionId && finitePrice(auctionWire.currentBidGbp) != null
      ? {
          auctionId: auctionWire.auctionId,
          status: auctionWire.status ?? 'live',
          currentBidGbp: finitePrice(auctionWire.currentBidGbp) ?? 0,
          bidCount:
            typeof auctionWire.bidCount === 'number' && auctionWire.bidCount >= 0
              ? auctionWire.bidCount
              : 0,
          startingBidGbp: finitePrice(auctionWire.startingBidGbp) ?? 0,
          buyNowPriceGbp: finitePrice(auctionWire.buyNowPriceGbp),
          reserveMet: auctionWire.reserveMet ?? null,
          startsAt: auctionWire.startsAt ?? '',
          endsAt: auctionWire.endsAt ?? '',
        }
      : null;
  const recentBids = (wire.bid?.recentBids ?? [])
    .map((b): MarketBookBid | null => {
      const amountGbp = finitePrice(b.amountGbp);
      if (amountGbp == null) return null;
      return { amountGbp, createdAt: b.createdAt, retracted: b.retracted === true };
    })
    .filter((b): b is MarketBookBid => b != null);
  const sales = (wire.sales?.items ?? [])
    .map((s): MarketBookSale | null => {
      const priceGbp = finitePrice(s.priceGbp);
      if (priceGbp == null) return null;
      return {
        priceGbp,
        soldAt: s.soldAt,
        channel: s.channel === 'auction' ? 'auction' : 'buy_now',
      };
    })
    .filter((s): s is MarketBookSale => s != null);
  const lastSaleWire = wire.sales?.lastSale;
  const lastSale: MarketBookSale | null =
    finitePrice(lastSaleWire?.priceGbp) != null
      ? {
          priceGbp: finitePrice(lastSaleWire?.priceGbp) ?? 0,
          soldAt: lastSaleWire?.soldAt,
          channel: lastSaleWire?.channel === 'auction' ? 'auction' : 'buy_now',
        }
      : sales[0] ?? null;
  return {
    generatedAt: wire.generatedAt,
    askStatus: wire.ask?.status ?? 'active',
    priceGbp: price,
    originalPriceGbp: finitePrice(wire.ask?.originalPriceGbp),
    openOfferCount:
      typeof wire.bid?.openOfferCount === 'number' && wire.bid.openOfferCount >= 0
        ? wire.bid.openOfferCount
        : 0,
    auction,
    recentBids,
    platformSaleCount:
      typeof wire.sales?.platformSaleCount === 'number'
        ? wire.sales.platformSaleCount
        : sales.length,
    lastSale,
    soldOffPlatform: wire.sales?.soldOffPlatform === true,
  };
}

/**
 * Fixture-mode book — derived from the bundled auction + order datasets,
 * which genuinely model the listing's auction run, its bid ledger and its
 * completed orders. Offers aren't modelled by the fixture set, so the
 * bid-depth count is honestly zero rather than invented.
 */
function fixtureMarketBook(listing: Listing): MarketBook | null {
  const auctionItem = AUCTIONS.find((a) => a.listingId === listing.id) ?? null;
  const vm = auctionItem ? toViewModel(auctionItem, Date.now()) : null;
  const auction: MarketBookAuction | null =
    auctionItem && vm
      ? {
          auctionId: auctionItem.id,
          status: vm.lifecycle,
          currentBidGbp: auctionItem.currentBid,
          bidCount: auctionItem.bidCount,
          startingBidGbp: auctionItem.startingBid,
          buyNowPriceGbp: auctionItem.buyNowPrice ?? null,
          reserveMet:
            auctionItem.reservePrice != null
              ? auctionItem.currentBid >= auctionItem.reservePrice
              : null,
          startsAt: auctionItem.startsAt,
          endsAt: auctionItem.endsAt,
        }
      : null;
  const recentBids: MarketBookBid[] = auctionItem
    ? AUCTION_BIDS.filter((b) => b.auctionId === auctionItem.id)
        .slice()
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        .slice(0, 10)
        .map((b) => ({
          amountGbp: b.amount,
          createdAt: b.createdAt,
          retracted: b.retractedAt != null,
        }))
    : [];
  const sales: MarketBookSale[] = ORDERS.filter(
    (o) =>
      o.listingId === listing.id &&
      (o.status === 'shipped' || o.status === 'delivered'),
  )
    .slice()
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .map((o) => ({
      priceGbp: o.totalPrice,
      soldAt: o.createdAt,
      channel:
        auction && (auction.status === 'ended' || auction.status === 'settled')
          ? 'auction'
          : 'buy_now',
    }));
  const isSold = listing.isSold === true;
  if (!auction && sales.length === 0 && !isSold) return null;
  return {
    askStatus: isSold ? 'sold' : 'active',
    priceGbp: listing.price,
    originalPriceGbp: null,
    openOfferCount: 0,
    auction,
    recentBids,
    platformSaleCount: sales.length,
    lastSale: sales[0] ?? null,
    soldOffPlatform: isSold && sales.length === 0 && !auction,
  };
}

export function useListingMarketBook(
  listing: Listing | null | undefined,
): PdpMarketBookResult {
  const live = DATA_MODE === 'live';
  const listingId = listing?.id ?? null;

  const query = useQuery<MarketBook | null>({
    queryKey: ['listing-market-book', listingId ?? ''],
    enabled: live && !!listingId,
    staleTime: 60_000,
    queryFn: async ({ signal }) => {
      const payload = await fetchJson<{ ok?: boolean; book?: MarketBookWire }>(
        `/listings/${encodeURIComponent(listingId ?? '')}/market`,
        undefined,
        { signal },
      );
      if (payload.ok === false) {
        throw new Error('Market data is unavailable');
      }
      return normalizeMarketBook(payload.book);
    },
  });

  const fixture = useMemo(
    () => (listing && !live ? fixtureMarketBook(listing) : null),
    [listing, live],
  );

  if (!live) {
    return {
      book: fixture,
      isLoading: false,
      isError: false,
      isFetching: false,
      retry: () => undefined,
    };
  }
  return {
    book: query.data ?? null,
    isLoading: !!listingId && query.isPending,
    isError: query.isError,
    isFetching: query.isFetching,
    retry: () => { void query.refetch(); },
  };
}

// ── Similar listings rail ────────────────────────────────────────────────────

export interface PdpSimilarListings {
  items: Listing[];
  isLoading: boolean;
  /** Server-computed market position for the comparable set — null in
   *  fixture mode (the bundled dataset is not a market) and whenever the
   *  server refuses to quote a median from fewer than three comparables. */
  market: import('@/lib/api/services/listings').RelatedMarketContext | null;
}

/**
 * "More like this" for the PDP discovery foot. Live mode queries the real
 * related-listings endpoint — never the fixture scorer, whose ids would
 * deep-link to live 404s. Fixture mode keeps the brand/subcategory/category
 * scorer over the bundled dataset.
 */
export function usePdpSimilarListings(
  listing: Listing | null | undefined,
  limit = 10,
): PdpSimilarListings {
  const live = DATA_MODE === 'live';
  const listingId = listing?.id ?? null;

  const query = useQuery<{ items: Listing[]; market: import('@/lib/api/services/listings').RelatedMarketContext | null }>({
    queryKey: ['related-listings', listingId ?? ''],
    enabled: live && !!listingId,
    staleTime: 60_000,
    queryFn: ({ signal }) =>
      listingsService.fetchRelatedListings(listingId ?? '', limit, signal),
  });

  const fixtureItems = useMemo(
    () => (listing && !live ? similarListings(listing, limit) : []),
    [listing, live, limit],
  );

  if (!live) return { items: fixtureItems, isLoading: false, market: null };
  return {
    items: query.data?.items ?? [],
    isLoading: !!listingId && query.isLoading,
    market: query.data?.market ?? null,
  };
}
