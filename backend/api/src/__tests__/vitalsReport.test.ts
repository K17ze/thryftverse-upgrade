/**
 * Field vitals reporting (W29-C) — GET /admin/metrics/vitals read path.
 *
 * `fetchVitalsReport` issues one analytics_events aggregate whose math is
 * delegated to Postgres percentile_cont. There is no live database in unit
 * tests, so the fake pool below emulates that contract: it holds a seeded
 * vitals table (analytics_events-shaped rows), applies the same filters
 * the SQL expresses (event_name / feature tag / metric set / numeric value
 * / window bound), and computes percentiles with the documented
 * percentile_cont algorithm — sort ascending, rank h = q·(n-1), linear
 * interpolation between the two nearest values.
 *
 * Covered:
 *   - p50/p75/p95 math on a seeded table (incl. non-integer interpolation)
 *   - ?window bound excludes older rows
 *   - per-(surface, platform) grouping; metrics absent for a surface are
 *     omitted, never zeroed
 *   - empty table → empty items, ok:true
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import type { Pool, QueryResult, QueryResultRow } from 'pg';

import {
  fetchVitalsReport,
  VITALS_METRICS,
  VITALS_WINDOW_SECONDS,
} from '../lib/vitalsReport.js';

const NOW = Date.now();
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

interface SeedRow {
  event_name: string;
  surface: string | null;
  platform: string | null;
  event_time_ms: number;
  properties: Record<string, unknown>;
}

function vitalsRow(
  surface: string | null,
  platform: string | null,
  metric: string,
  value: number,
  ageMs = HOUR,
): SeedRow {
  return {
    event_name: 'feature_usage',
    surface,
    platform,
    event_time_ms: NOW - ageMs,
    properties: { feature: 'web_vitals', metric, value },
  };
}

// Reference implementation of Postgres percentile_cont (continuous
// percentile: linear interpolation, not nearest-rank).
function percentileCont(values: number[], q: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const h = q * (sorted.length - 1);
  const lo = Math.floor(h);
  const hi = Math.ceil(h);
  return sorted[lo] + (h - lo) * (sorted[hi] - sorted[lo]);
}

function fakeDb(seeds: SeedRow[]) {
  const query = async <T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[],
  ): Promise<QueryResult<T>> => {
    // Contract guard: the math must stay in Postgres. If the query ever
    // drops percentile_cont (e.g. pulls raw rows and interpolates in JS),
    // this suite should fail loudly.
    assert.match(text, /percentile_cont\(0\.5\)/);
    assert.match(text, /percentile_cont\(0\.75\)/);
    assert.match(text, /percentile_cont\(0\.95\)/);
    assert.match(text, /FROM analytics_events/);

    const [windowSeconds, metrics] = params as [number, string[]];
    const cutoff = NOW - windowSeconds * 1000;

    const groups = new Map<string, { surface: string; platform: string; metric: string; values: number[] }>();
    for (const row of seeds) {
      if (row.event_name !== 'feature_usage') continue;
      if (row.properties.feature !== 'web_vitals') continue;
      const metric = String(row.properties.metric ?? '').toLowerCase();
      if (!metrics.includes(metric)) continue;
      if (typeof row.properties.value !== 'number') continue;
      if (row.event_time_ms < cutoff) continue;

      const surface = row.surface ?? 'unknown';
      const platform = row.platform ?? 'unknown';
      const key = `${surface} ${platform} ${metric}`;
      const group = groups.get(key) ?? { surface, platform, metric, values: [] };
      group.values.push(row.properties.value);
      groups.set(key, group);
    }

    const rows = [...groups.values()].map((group) => ({
      surface: group.surface,
      platform: group.platform,
      metric: group.metric,
      samples: group.values.length,
      p50: percentileCont(group.values, 0.5),
      p75: percentileCont(group.values, 0.75),
      p95: percentileCont(group.values, 0.95),
    }));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result: any = { rows, rowCount: rows.length };
    return result as QueryResult<T>;
  };

  return { query } as unknown as Pick<Pool, 'query'>;
}

test('window constants map to the documented bounds', () => {
  assert.equal(VITALS_WINDOW_SECONDS['24h'], 86400);
  assert.equal(VITALS_WINDOW_SECONDS['7d'], 604800);
  assert.equal(VITALS_WINDOW_SECONDS['28d'], 2419200);
  assert.deepEqual([...VITALS_METRICS], ['lcp', 'inp', 'cls', 'fcp', 'ttfb']);
});

test('p50/p75/p95 are continuous percentiles over the seeded values', async () => {
  const seeds = [1000, 2000, 3000, 4000].map((value) =>
    vitalsRow('home', 'web', 'LCP', value),
  );
  seeds.push(vitalsRow('home', 'web', 'INP', 100));
  seeds.push(vitalsRow('home', 'web', 'INP', 200));

  const report = await fetchVitalsReport(fakeDb(seeds), '7d');

  assert.equal(report.ok, true);
  assert.equal(report.window, '7d');
  assert.equal(report.items.length, 1);
  const item = report.items[0];
  assert.equal(item.surface, 'home');
  assert.equal(item.platform, 'web');
  assert.equal(item.samples, 6);

  // Sorted [1000,2000,3000,4000]: h = q·3 → p50=2500, p75=3250, p95=3850.
  // The fractional ranks prove interpolation, not nearest-rank.
  assert.deepEqual(item.metrics.lcp, { samples: 4, p50: 2500, p75: 3250, p95: 3850 });
  // Two samples: every percentile interpolates between them (h = q·1).
  assert.deepEqual(item.metrics.inp, { samples: 2, p50: 150, p75: 175, p95: 195 });
  // Unobserved metrics are omitted — no fabricated zeros.
  assert.equal(item.metrics.cls, undefined);
  assert.equal(item.metrics.fcp, undefined);
  assert.equal(item.metrics.ttfb, undefined);
});

test('window bound excludes rows older than the requested window', async () => {
  const seeds = [
    vitalsRow('home', 'web', 'LCP', 1000, HOUR),        // inside every window
    vitalsRow('home', 'web', 'LCP', 9000, 10 * DAY),    // inside 28d only
    vitalsRow('home', 'web', 'LCP', 5000, 40 * DAY),    // outside all windows
  ];

  const day = await fetchVitalsReport(fakeDb(seeds), '24h');
  assert.equal(day.items[0].metrics.lcp?.samples, 1);
  assert.equal(day.items[0].metrics.lcp?.p75, 1000);

  const week = await fetchVitalsReport(fakeDb(seeds), '7d');
  assert.equal(week.items[0].metrics.lcp?.samples, 1);

  const month = await fetchVitalsReport(fakeDb(seeds), '28d');
  assert.equal(month.items[0].metrics.lcp?.samples, 2);
  // Sorted [1000, 9000]: p75 = 1000 + 0.75·8000 = 7000.
  assert.equal(month.items[0].metrics.lcp?.p75, 7000);
});

test('groups are keyed by surface and platform; nulls read as unknown', async () => {
  const seeds = [
    vitalsRow('home', 'web', 'LCP', 2000),
    vitalsRow('discovery', 'web', 'CLS', 0.12),
    vitalsRow('discovery', 'ios', 'LCP', 2400),   // same surface, other platform
    vitalsRow(null, 'web', 'TTFB', 300),           // no surface tag
    vitalsRow('item', null, 'FCP', 1500),          // pre-migration-352 row
  ];

  const report = await fetchVitalsReport(fakeDb(seeds), '7d');
  const keys = report.items.map((i) => `${i.surface}|${i.platform}`).sort();
  assert.deepEqual(keys, [
    'discovery|ios',
    'discovery|web',
    'home|web',
    'item|unknown',
    'unknown|web',
  ]);
  assert.equal(report.items.length, 5);
});

test('non-vitals and malformed rows are excluded', async () => {
  const seeds: SeedRow[] = [
    vitalsRow('home', 'web', 'LCP', 2100),
    {
      event_name: 'feature_usage',
      surface: 'home',
      platform: 'web',
      event_time_ms: NOW - HOUR,
      properties: { feature: 'checkout', metric: 'LCP', value: 9999 },
    },
    {
      event_name: 'screen_view',
      surface: 'home',
      platform: 'web',
      event_time_ms: NOW - HOUR,
      properties: { feature: 'web_vitals', metric: 'LCP', value: 1 },
    },
    // Malformed payload: non-numeric value must never abort the report —
    // the SQL guards with jsonb_typeof(properties->'value') = 'number'.
    {
      event_name: 'feature_usage',
      surface: 'home',
      platform: 'web',
      event_time_ms: NOW - HOUR,
      properties: { feature: 'web_vitals', metric: 'LCP', value: 'oops' },
    },
  ];

  const report = await fetchVitalsReport(fakeDb(seeds), '7d');
  assert.equal(report.items.length, 1);
  assert.equal(report.items[0].metrics.lcp?.samples, 1);
});

test('empty table yields empty items, never fabricated rows', async () => {
  const report = await fetchVitalsReport(fakeDb([]), '28d');
  assert.deepEqual(report, {
    ok: true,
    window: '28d',
    windowSeconds: VITALS_WINDOW_SECONDS['28d'],
    metrics: ['lcp', 'inp', 'cls', 'fcp', 'ttfb'],
    items: [],
  });
});
