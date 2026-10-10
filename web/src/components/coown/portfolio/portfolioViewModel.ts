import type { CoOwnAsset, CoOwnPosition, DistributionReceipt } from '@/lib/contracts/coown';
import { coOwnMarkGbp } from '@/lib/contracts/coown';
import type { PositionRow, SortDir, SortKey } from '../positions/positionEnrichment';

const known = (value: number | null | undefined): number | null =>
  value != null && Number.isFinite(value) ? value : null;

/** Holdings own identity and money; the public market page only enriches them. */
export function portfolioRows(
  positions: readonly CoOwnPosition[],
  assets: readonly CoOwnAsset[],
  live: boolean,
): PositionRow[] {
  const byId = new Map(assets.map((asset) => [asset.id, asset]));
  return positions.filter((position) => position.units > 0).map((position) => {
    const asset = byId.get(position.assetId);
    const mark = live
      ? known(position.markPriceGbp)
      : known(position.markPriceGbp ?? (asset ? coOwnMarkGbp(asset) : null));
    const cost = known(position.costBasisGbp ?? position.units * position.avgEntryPriceGbp);
    const value = live
      ? known(position.marketValueGbp)
      : known(position.marketValueGbp ?? (mark == null ? null : position.units * mark));
    const plGbp = live
      ? known(position.unrealisedPnlGbp)
      : known(position.unrealisedPnlGbp ?? (value == null || cost == null ? null : value - cost));
    return {
      position,
      asset,
      title: position.title?.trim() || asset?.title || 'Co-Own holding',
      imageUrl: live ? position.imageUrl ?? asset?.imageUrl ?? null : asset?.imageUrl ?? position.imageUrl ?? null,
      mark,
      cost,
      value,
      plGbp,
      plPct: cost != null && cost > 0 && plGbp != null ? (plGbp / cost) * 100 : null,
    };
  });
}

/** Unknown figures stay last in either direction; they are never sorted as zero. */
export function sortPortfolioRows(rows: readonly PositionRow[], key: SortKey, direction: SortDir): PositionRow[] {
  const sign = direction === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    if (key === 'name') return sign * a.title.localeCompare(b.title);
    const left = key === 'pl' ? a.plGbp : a.value;
    const right = key === 'pl' ? b.plGbp : b.value;
    if (left == null) return right == null ? 0 : 1;
    if (right == null) return -1;
    return sign * (left - right);
  });
}

function total(values: readonly (number | null)[]): number | null {
  return values.every((value) => value != null) ? values.reduce<number>((sum, value) => sum + value!, 0) : null;
}

export function portfolioTotals(rows: readonly PositionRow[], positions: readonly CoOwnPosition[], complete: boolean) {
  const marketValue = complete ? total(rows.map((row) => row.value)) : null;
  const cost = complete ? total(rows.map((row) => row.cost)) : null;
  const returnGbp = complete ? total(rows.map((row) => row.plGbp)) : null;
  const returnPct = cost != null && cost > 0 && returnGbp != null ? (returnGbp / cost) * 100 : null;
  const todayMove = complete ? total(rows.map((row) => {
    const move = known(row.asset?.marketMovePct24h);
    return row.value != null && move != null ? row.value * move / 100 : null;
  })) : null;
  const realized = complete && positions.length > 0 ? total(positions.map((position) => known(position.realizedProfitGbp))) : null;
  return {
    marketValue, cost, returnGbp, returnPct, todayMove, realized,
    positions: marketValue != null && marketValue > 0 ? rows.map((row) => ({
      id: row.position.assetId,
      title: row.title,
      value: row.value!,
      pct: row.value! / marketValue * 100,
    })) : [],
  };
}

export function portfolioIncome(receipts: readonly DistributionReceipt[], complete: boolean, currentYear: number, live: boolean) {
  const year = !live && receipts.length > 0 ? new Date(receipts[0]!.exDate).getFullYear() : currentYear;
  return {
    year,
    ytd: complete ? receipts.filter((receipt) =>
      (receipt.status === 'settled' || receipt.status === 'paid') && new Date(receipt.exDate).getFullYear() === year,
    ).reduce((sum, receipt) => sum + receipt.totalGbp, 0) : null,
  };
}
