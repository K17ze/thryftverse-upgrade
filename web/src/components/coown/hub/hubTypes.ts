'use client';

import type {
  AssetLifecycleState,
  CoOwnAsset,
  CoOwnPosition,
} from '@/lib/contracts/coown';
import type { CoOwnMarketsSort } from '@/lib/hooks/coown-hub-queries';

export const ALL_SEGMENTS = 'All';

// Native hub grammar: Offerings are initial allocations, Trading is the
// secondary market, Watchlist is the viewer's own queue.
export type HubView = 'offerings' | 'trading' | 'watchlist';

export type HubSortKey = CoOwnMarketsSort;

export const HUB_SORTS: { value: HubSortKey; label: string }[] = [
  { value: 'volume', label: 'Volume' },
  { value: 'newest', label: 'Newest' },
  { value: 'movers', label: 'Largest 24h move' },
  { value: 'price_desc', label: 'Reference price: high to low' },
  { value: 'price_asc', label: 'Reference price: low to high' },
];

export const INFORMATIVE_TAG_STATES: Record<HubView, readonly AssetLifecycleState[]> = {
  offerings: ['tradingPaused', 'exitUnderway'],
  trading: ['tradingPaused', 'exitUnderway'],
  watchlist: ['initialOffering', 'tradingPaused', 'exitUnderway'],
};

export function sortMarkets(rows: CoOwnAsset[], sort: HubSortKey): CoOwnAsset[] {
  const list = [...rows];
  switch (sort) {
    case 'newest':
      return list.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    case 'movers':
      return list.sort(
        (a, b) => Math.abs(b.marketMovePct24h ?? 0) - Math.abs(a.marketMovePct24h ?? 0),
      );
    case 'price_desc':
      return list.sort((a, b) => b.unitPriceGbp - a.unitPriceGbp);
    case 'price_asc':
      return list.sort((a, b) => a.unitPriceGbp - b.unitPriceGbp);
    case 'volume':
    default:
      return list.sort((a, b) => (b.volume24hGbp ?? -1) - (a.volume24hGbp ?? -1));
  }
}

export function matchesQuery(a: CoOwnAsset, q: string): boolean {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  return (
    a.title.toLowerCase().includes(needle) ||
    (a.subtitle ?? '').toLowerCase().includes(needle) ||
    a.issuer.username.toLowerCase().includes(needle) ||
    a.category.toLowerCase().includes(needle) ||
    (a.issuerJurisdiction ?? '').toLowerCase().includes(needle)
  );
}


/** Live holdings stand on their own; a public catalogue page is not a portfolio. */
export function hubPositionRows(positions: CoOwnPosition[], assets: CoOwnAsset[]) {
  const byId = new Map(assets.map(asset => [asset.id, asset]));
  return positions.filter(position => position.units > 0).map(position => {
    const asset = byId.get(position.assetId);
    const projected = position.marketValueGbp !== undefined || position.markBasis !== undefined;
    const value = projected
      ? position.marketValueGbp ?? null
      : asset ? position.units * (asset.lastTradePriceGbp ?? asset.unitPriceGbp) : null;
    const cost = position.costBasisGbp ?? position.units * position.avgEntryPriceGbp;
    const pnl = projected ? position.unrealisedPnlGbp ?? null : value == null ? null : value - cost;
    return {
      position,
      title: position.title || asset?.title || 'Co-Own asset',
      imageUrl: position.imageUrl ?? asset?.imageUrl ?? '',
      value,
      pnlPct: pnl != null && cost > 0 ? pnl / cost * 100 : null,
    };
  }).sort((a, b) => (b.value ?? -Infinity) - (a.value ?? -Infinity));
}
