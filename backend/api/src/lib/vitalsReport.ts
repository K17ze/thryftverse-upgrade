import type { Pool } from 'pg';

/**
 * Field web-vitals reporting (W29-C) — the read path for the beacons
 * web/src/lib/vitals.ts POSTs to /analytics/events/batch. Each beacon lands
 * in analytics_events as event_name='feature_usage' with
 * properties.feature='web_vitals', the product surface lifted into the
 * `surface` column (same taxonomy perf-budgets.json enforces) and — since
 * migration 352 — the client platform tag in `platform`.
 *
 * Percentiles are computed in Postgres with percentile_cont (continuous
 * interpolation over the stored numeric value), never in JS — the numbers
 * the report shows are the numbers the database holds. A window or surface
 * with no beacons yields an empty items array; nothing is fabricated.
 */

export const VITALS_WINDOW_SECONDS = {
  '24h': 24 * 60 * 60,
  '7d': 7 * 24 * 60 * 60,
  '28d': 28 * 24 * 60 * 60,
} as const;

export type VitalsWindow = keyof typeof VITALS_WINDOW_SECONDS;

// Lowercase: beacons send the web-vitals library's uppercase metric names
// (LCP, INP, CLS, FCP, TTFB); the report and perf-budgets.json's field
// targets speak lowercase.
export const VITALS_METRICS = ['lcp', 'inp', 'cls', 'fcp', 'ttfb'] as const;
export type VitalsMetric = (typeof VITALS_METRICS)[number];

export type VitalsMetricSummary = {
  samples: number;
  p50: number;
  p75: number;
  p95: number;
};

export type VitalsReportItem = {
  surface: string;
  platform: string;
  samples: number;
  metrics: Partial<Record<VitalsMetric, VitalsMetricSummary>>;
};

export type VitalsReport = {
  ok: true;
  window: VitalsWindow;
  windowSeconds: number;
  metrics: readonly VitalsMetric[];
  items: VitalsReportItem[];
};

type VitalsAggregateRow = {
  surface: string;
  platform: string;
  metric: string;
  samples: number;
  p50: number | null;
  p75: number | null;
  p95: number | null;
};

// The window bound is parameterised as whole seconds
// (NOW() - $1 * INTERVAL '1 second') so the ?window=24h|7d|28d enum can
// never inject interval text. jsonb_typeof guards the numeric cast: a
// malformed beacon payload can never abort the whole report.
const VITALS_AGGREGATE_SQL = `
  SELECT
    COALESCE(surface, 'unknown') AS surface,
    COALESCE(platform, 'unknown') AS platform,
    lower(properties->>'metric') AS metric,
    COUNT(*)::int AS samples,
    percentile_cont(0.5) WITHIN GROUP (
      ORDER BY (properties->>'value')::double precision
    ) AS p50,
    percentile_cont(0.75) WITHIN GROUP (
      ORDER BY (properties->>'value')::double precision
    ) AS p75,
    percentile_cont(0.95) WITHIN GROUP (
      ORDER BY (properties->>'value')::double precision
    ) AS p95
  FROM analytics_events
  WHERE event_name = 'feature_usage'
    AND properties->>'feature' = 'web_vitals'
    AND lower(properties->>'metric') = ANY($2::text[])
    AND jsonb_typeof(properties->'value') = 'number'
    AND event_time >= NOW() - ($1::double precision * INTERVAL '1 second')
  GROUP BY 1, 2, 3
  ORDER BY 1, 2, 3
`;

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

// Three decimals keeps CLS (unitless, ~0.05–0.3) meaningful while leaving
// millisecond percentiles exact enough to read.
function toPercentile(value: number | null): number | null {
  return value === null ? null : roundTo(Number(value), 3);
}

function isVitalsMetric(metric: string): metric is VitalsMetric {
  return (VITALS_METRICS as readonly string[]).includes(metric);
}

export function shapeVitalsReport(
  rows: VitalsAggregateRow[],
  window: VitalsWindow,
): VitalsReport {
  const groups = new Map<string, VitalsReportItem>();

  for (const row of rows) {
    const metric = row.metric.toLowerCase();
    if (!isVitalsMetric(metric)) continue;

    const p50 = toPercentile(row.p50);
    const p75 = toPercentile(row.p75);
    const p95 = toPercentile(row.p95);
    const samples = Number(row.samples);
    if (p50 === null || p75 === null || p95 === null || samples <= 0) {
      continue;
    }

    const surface = row.surface || 'unknown';
    const platform = row.platform || 'unknown';
    const key = `${surface} ${platform}`;
    const item = groups.get(key) ?? {
      surface,
      platform,
      samples: 0,
      metrics: {},
    };
    item.samples += samples;
    item.metrics[metric] = { samples, p50, p75, p95 };
    groups.set(key, item);
  }

  return {
    ok: true,
    window,
    windowSeconds: VITALS_WINDOW_SECONDS[window],
    metrics: VITALS_METRICS,
    items: [...groups.values()],
  };
}

export async function fetchVitalsReport(
  db: Pick<Pool, 'query'>,
  window: VitalsWindow,
): Promise<VitalsReport> {
  const result = await db.query<VitalsAggregateRow>(VITALS_AGGREGATE_SQL, [
    VITALS_WINDOW_SECONDS[window],
    [...VITALS_METRICS],
  ]);
  return shapeVitalsReport(result.rows, window);
}
