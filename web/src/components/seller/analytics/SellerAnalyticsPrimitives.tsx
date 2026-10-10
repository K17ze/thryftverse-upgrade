import React from 'react';
import type { SellerAnalyticsRange } from '@/lib/hooks/seller-queries';
import { formatCount } from '@/lib/utils/format';

export type AnalyticsPreset = '7d' | '30d' | '90d' | 'custom';

export const isoDay = (d: Date): string => d.toISOString().slice(0, 10);

export function presetRange(preset: Exclude<AnalyticsPreset, 'custom'>): SellerAnalyticsRange {
  const days = preset === '7d' ? 7 : preset === '30d' ? 30 : 90;
  const to = new Date();
  const from = new Date(to.getTime() - (days - 1) * 86_400_000);
  return { from: isoDay(from), to: isoDay(to) };
}

export const shortDate = (iso: string): string =>
  new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });

/** Share of a base figure, rounded to 0.1 — used for "x% of views" on
 *  funnel rows. Null-safe: missing numerator or a zero/empty base reads
 *  as no figure rather than a fabricated 0%. */
export function calculateSharePct(num: number | null, den: number | null): number | null {
  return num != null && den != null && den > 0
    ? Math.round((num / den) * 1000) / 10
    : null;
}

export function SectionTitle({
  id,
  children,
}: {
  /** Sections above reference this h2 via aria-labelledby — the id must
   *  actually land on the element or the label dangles. */
  id?: string;
  children: React.ReactNode;
}) {
  return (
    <h2 id={id} className="text-section-title font-semibold text-text-primary">{children}</h2>
  );
}

/** Funnel row — bar scaled to the first stage, count plus the honest
 *  share of that stage ("x% of views"). There's deliberately no
 *  stage-to-stage ratio: the stages aren't monotonic (orders can exceed
 *  offers), so a step percentage would mislabel the math. The 1.5% bar
 *  floor only keeps near-zero bars visible — the printed share always
 *  carries the real figure. */
export function FunnelRow({
  label,
  value,
  widthPct,
  sharePct,
}: {
  label: string;
  value: number | null;
  widthPct: number;
  /** Share of the first stage (views). Null on the base row — the
   *  full-width bar already says 100%. */
  sharePct: number | null;
}) {
  return (
    <li>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-body text-text-primary">{label}</span>
        <span className="tnum text-meta text-text-secondary">
          {value != null ? formatCount(value) : '—'}
          {sharePct != null ? (
            <span className="text-text-muted">
              {' · '}
              {/* A nonzero count that rounds to 0.0 would print a lie
                  ("2 · 0% of views") — say it's under the step instead. */}
              {sharePct === 0 && (value ?? 0) > 0 ? '<0.1' : sharePct}% of views
            </span>
          ) : null}
        </span>
      </div>
      <div className="mt-1 h-1.5 w-full rounded-full bg-surface-alt" aria-hidden="true">
        <div
          className="h-full rounded-full bg-brand"
          style={{ width: `${Math.max(1.5, widthPct)}%` }}
        />
      </div>
    </li>
  );
}
