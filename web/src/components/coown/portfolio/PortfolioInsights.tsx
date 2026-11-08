import type { CoOwnPosition } from '@/lib/contracts/coown';
import type { PositionRow } from '@/components/coown/positions/positionEnrichment';

function groupedValue(rows: readonly PositionRow[], key: (row: PositionRow) => string) {
  const groups = new Map<string, number>();
  for (const row of rows) {
    if (row.value == null) continue;
    const label = key(row) || 'Unclassified';
    groups.set(label, (groups.get(label) ?? 0) + row.value);
  }
  const total = [...groups.values()].reduce((sum, value) => sum + value, 0);
  return [...groups].map(([label, value]) => ({ label, value, pct: total > 0 ? value / total * 100 : 0 })).sort((a, b) => b.value - a.value);
}

export function PortfolioInsights({ rows, positions, complete }: { rows: readonly PositionRow[]; positions: readonly CoOwnPosition[]; complete: boolean }) {
  if (!rows.length) return null;
  const classes = groupedValue(rows, (row) => row.asset?.category ?? 'Unclassified');
  const issuers = groupedValue(rows, (row) => row.asset?.issuer.username || row.asset?.issuer.displayName || 'Unknown issuer');
  const performers = [...rows].filter((row) => row.plGbp != null).sort((a, b) => (b.plGbp ?? 0) - (a.plGbp ?? 0));
  const realizedValues = positions.map((position) => position.realizedProfitGbp);
  const realized = complete && realizedValues.every((value) => value != null)
    ? realizedValues.reduce<number>((sum, value) => sum + value!, 0)
    : null;
  const unrealized = complete && rows.every((row) => row.plGbp != null)
    ? rows.reduce((sum, row) => sum + (row.plGbp ?? 0), 0)
    : null;

  const bars = (title: string, values: ReturnType<typeof groupedValue>) => <section className="mt-8" aria-label={title}>
    <h3 className="text-section-title font-semibold text-text-primary">{title}</h3>
    <ul className="mt-3 divide-y divide-border-subtle">
      {values.map((item) => <li key={item.label} className="py-3">
        <div className="flex justify-between gap-3 text-body"><span>{item.label}</span><span className="tnum">£{item.value.toFixed(2)} · {item.pct.toFixed(1)}%</span></div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-alt"><div className="h-full bg-text-primary" style={{ width: `${item.pct}%` }} /></div>
      </li>)}
      {!values.length && <li className="py-3 text-body text-text-muted">Allocation data is unavailable.</li>}
    </ul>
  </section>;

  return <section id="portfolio-insights" className="mt-10 scroll-mt-24 border-t border-border-subtle pt-6">
    <h2 className="text-section-title font-semibold text-text-primary">Insights</h2>
    <div className="mt-4 grid gap-3 sm:grid-cols-2">
      <div className="border-y border-border-subtle py-3"><p className="text-meta text-text-muted">Unrealised P&amp;L</p><p className="tnum mt-1 text-price-list font-semibold">{unrealized == null ? 'Not fully reported' : `£${unrealized.toFixed(2)}`}</p></div>
      <div className="border-y border-border-subtle py-3"><p className="text-meta text-text-muted">Realised P&amp;L</p><p className="tnum mt-1 text-price-list font-semibold">{realized == null ? 'Not fully reported' : `£${realized.toFixed(2)}`}</p></div>
    </div>
    <div className="grid gap-x-8 md:grid-cols-2">{bars('Allocation by class', classes)}{bars('Allocation by issuer', issuers)}</div>
    <section className="mt-8" aria-label="Position performers"><h3 className="text-section-title font-semibold text-text-primary">Position performers</h3><ul className="mt-3 divide-y divide-border-subtle">{performers.slice(0, 5).map((row) => <li key={row.position.assetId} className="flex items-center justify-between gap-3 py-3"><span>{row.title}</span><span className="tnum">{row.plGbp == null ? '—' : `${row.plGbp >= 0 ? '+' : ''}£${row.plGbp.toFixed(2)}`}</span></li>)}</ul></section>
  </section>;
}
