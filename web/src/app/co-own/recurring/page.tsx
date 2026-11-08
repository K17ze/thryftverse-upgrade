'use client';

import { useEffect, useState } from 'react';
import { cancelCoOwnRecurringOrder, createCoOwnRecurringOrder, fetchCoOwnAssets, fetchCoOwnRecurringOrders, type CoOwnRecurringOrder } from '@/lib/api/services/coown';
import type { CoOwnAsset } from '@/lib/contracts/coown';
import { gbp } from '@/components/coown/format';
import { formatDate } from '@/lib/utils/format';

const FREQUENCIES = [
  { value: 'weekly', label: 'Weekly' },
  { value: 'biweekly', label: 'Every 2 weeks' },
  { value: 'monthly', label: 'Monthly' },
] as const;

const FREQUENCY_LABELS: Record<CoOwnRecurringOrder['frequency'], string> = {
  weekly: 'Weekly',
  biweekly: 'Every 2 weeks',
  monthly: 'Monthly',
};

const INPUT_CLASS =
  'h-11 w-full rounded-md border border-border bg-input px-3.5 text-body tnum text-input-text placeholder:text-text-muted transition-colors focus:border-text-muted';
const PRIMARY_BUTTON_CLASS =
  'pressable flex h-11 items-center justify-center rounded-md bg-brand px-4 text-body font-semibold text-text-inverse hover:bg-brand-pressed disabled:opacity-40';
const SECONDARY_BUTTON_CLASS =
  'pressable flex h-11 items-center justify-center rounded-md border border-border px-4 text-body font-semibold text-text-primary hover:border-text-muted disabled:opacity-40';

function formatUnits(value: number): string {
  return new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 }).format(value);
}

export default function CoOwnRecurringPage() {
  const [orders, setOrders] = useState<CoOwnRecurringOrder[]>([]);
  const [assets, setAssets] = useState<CoOwnAsset[]>([]);
  const [assetId, setAssetId] = useState('');
  const [units, setUnits] = useState('1');
  const [maxPrice, setMaxPrice] = useState('');
  const [frequency, setFrequency] = useState<CoOwnRecurringOrder['frequency']>('weekly');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  async function loadAssets(): Promise<CoOwnAsset[]> {
    const items: CoOwnAsset[] = [];
    const seen = new Set<string>();
    let cursor: string | undefined;
    do {
      const page = await fetchCoOwnAssets({ limit: 200, cursor });
      items.push(...page.items);
      cursor = page.nextCursor ?? undefined;
      if (cursor && seen.has(cursor)) throw new Error('Co-Own asset pagination cursor repeated');
      if (cursor) seen.add(cursor);
    } while (cursor);
    return items;
  }

  async function load() {
    setLoading(true);
    setLoadError(false);
    try {
      const [nextOrders, nextAssets] = await Promise.all([fetchCoOwnRecurringOrders(), loadAssets()]);
      setOrders(nextOrders);
      setAssets(nextAssets);
      setAssetId((current) => current || nextAssets[0]?.id || '');
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void Promise.all([fetchCoOwnRecurringOrders(), loadAssets()])
      .then(([nextOrders, nextAssets]) => {
        setOrders(nextOrders);
        setAssets(nextAssets);
        setAssetId((current) => current || nextAssets[0]?.id || '');
      })
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false));
  }, []);

  async function create() {
    const amount = Number(units);
    if (!assetId || !Number.isSafeInteger(amount) || amount < 1) {
      setMessage('Choose a market and a whole number of units');
      return;
    }
    const cap = maxPrice.trim();
    if (cap && (!/^\d+(?:\.\d{1,2})?$/.test(cap) || !Number.isSafeInteger(Math.round(Number(cap) * 100)) || Number(cap) <= 0)) {
      setMessage('Enter a price cap greater than zero, with up to 2 decimal places');
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      const order = await createCoOwnRecurringOrder({ assetId, unitsPerExecution: amount, frequency, maxPriceGbpMinor: cap ? Math.round(Number(cap) * 100) : undefined });
      setOrders((current) => [order, ...current.filter((item) => item.id !== order.id)]);
      setMessage('Recurring order scheduled');
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Could not schedule order');
    } finally {
      setBusy(false);
    }
  }

  async function cancel(id: string) {
    setBusy(true);
    setMessage('');
    try {
      await cancelCoOwnRecurringOrder(id);
      setOrders((current) => current.map((order) => order.id === id ? { ...order, active: false } : order));
      setMessage('Schedule cancelled');
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Could not cancel schedule');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-page px-5 py-10">
      <p className="text-meta uppercase tracking-wide text-text-muted">Co-Own</p>
      <h1 className="mt-1 text-screen-title font-semibold text-text-primary">Recurring orders</h1>
      <p className="mt-2 text-caption text-text-secondary">Scheduled co-own buys.</p>
      <p className="mt-1 text-meta text-text-muted">A scheduled buy runs at its next date when the market and your available balance meet the order rules. Each run is capped by current Co-Own policy.</p>
      {loadError && <div role="alert" className="mt-6 flex flex-wrap items-center gap-3 text-caption text-danger-text">Could not load recurring orders. <button className={SECONDARY_BUTTON_CLASS} onClick={() => void load()}>Try again</button></div>}
      <div className="mt-6 grid gap-4">
        <label className="grid gap-1 text-meta text-text-secondary">Market
          <select className={INPUT_CLASS} value={assetId} onChange={(event) => setAssetId(event.target.value)}>
            {assets.map((asset) => <option key={asset.id} value={asset.id}>{asset.title} — {gbp(asset.unitPriceGbp)} per unit · {formatUnits(asset.availableUnits)} available</option>)}
          </select>
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="grid gap-1 text-meta text-text-secondary">Units per execution
            <input className={INPUT_CLASS} inputMode="numeric" value={units} onChange={(event) => setUnits(event.target.value)} />
          </label>
          <label className="grid gap-1 text-meta text-text-secondary">Maximum unit price (GBP, optional)
            <input className={INPUT_CLASS} inputMode="decimal" value={maxPrice} onChange={(event) => setMaxPrice(event.target.value)} />
          </label>
        </div>
        <fieldset className="grid gap-2">
          <legend className="text-meta text-text-secondary">Frequency</legend>
          <div className="flex flex-wrap gap-2">
            {FREQUENCIES.map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => setFrequency(option.value)}
                aria-pressed={frequency === option.value}
                className={`pressable h-11 rounded-md border px-4 text-body font-semibold ${frequency === option.value ? 'border-brand bg-brand-subtle text-brand' : 'border-border text-text-secondary hover:border-text-muted'}`}
              >
                {option.label}
              </button>
            ))}
          </div>
        </fieldset>
        <div><button className={`${PRIMARY_BUTTON_CLASS} w-full sm:w-auto`} disabled={busy || loading || loadError || !assetId} onClick={() => void create()}>{busy ? 'Working…' : 'Schedule buy'}</button></div>
        {message && <p role="status" className="text-meta text-text-secondary">{message}</p>}
      </div>
      <section className="mt-10">
        <h2 className="text-section-title font-medium text-text-primary">Your schedules</h2>
        {loading ? <p className="mt-3 text-meta text-text-muted">Loading schedules…</p> : loadError ? null : orders.length === 0 ? <p className="mt-3 text-meta text-text-muted">No recurring orders yet.</p> : <ul className="mt-4 grid gap-3">
          {orders.map((order) => {
            const asset = assets.find((candidate) => candidate.id === order.assetId);
            return <li key={order.id} className="rounded-md border border-border-subtle p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-semibold text-text-primary">{asset?.title ?? order.assetId}</p>
                  <p className="mt-1 text-numeric-meta text-text-secondary tnum">{formatUnits(order.unitsPerExecution)} units · {FREQUENCY_LABELS[order.frequency] ?? order.frequency} · next {formatDate(order.nextExecutionAt)}</p>
                  <p className="mt-1 text-meta text-text-muted tnum">{formatUnits(order.executionsCount)} submitted · {order.active ? 'Active' : 'Cancelled'}</p>
                  {order.lastExecutionStatus && <p className="mt-1 text-meta text-text-secondary">Last run {order.lastExecutionStatus}{order.lastExecutionAt ? ` · ${new Date(order.lastExecutionAt).toLocaleString('en-GB')}` : ''}</p>}
                  {order.lastExecutionError && <p role="alert" className="mt-1 text-meta text-danger-text">{order.lastExecutionError}</p>}
                </div>
                {order.active && <button className={SECONDARY_BUTTON_CLASS} disabled={busy} onClick={() => void cancel(order.id)}>Cancel schedule</button>}
              </div>
            </li>;
          })}
        </ul>}
      </section>
    </main>
  );
}
