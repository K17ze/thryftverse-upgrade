'use client';

/**
 * Web-vitals reporting — the single telemetry seam for render
 * performance. `initWebVitals` registers the layout-relevant observers
 * (LCP, INP, CLS, FCP — plus TTFB, which is free on the same observer
 * path) once per session; `providers.tsx` mounts it.
 *
 * Sink posture: in live mode each metric beacons to the backend's
 * `/analytics/events/batch` ingestion route — anonymous-safe (the route
 * accepts unauthenticated events and scrubs payloads server-side), sent
 * under the known `feature_usage` event name so no unknown-event warn
 * fires. sendBeacon is used deliberately: metrics flush on visibility
 * change / pagehide where a fetch can be cancelled. In fixture mode and
 * production-without-API there is nowhere truthful to POST, so the
 * beacon is skipped and development falls back to console.
 *
 * Attribution: every beacon carries `surface` — the product surface from
 * perf-budgets.json's segmentToSurface map (home/discovery/item/…), the
 * same taxonomy the static bundle gate (scripts/check-perf-budgets.mjs)
 * enforces — plus `platform` ('web') and the raw `route` pathname. The
 * backend already lifts `payload.surface` into a queryable column on
 * analytics_events, so field CWV can be sliced per surface against the
 * budgets' lcpMs/inpMs/cls targets once a reporting query exists.
 */

import { onCLS, onFCP, onINP, onLCP, onTTFB, type Metric } from 'web-vitals';
import { DATA_MODE } from './api/client';
import { getApiBaseUrl } from './api/http';
import { surfaceForPathname } from './perf-surfaces';

let armed = false;

/** Single sink for every metric this module reports — web-vitals entries
 *  and the bespoke timings below share the envelope so field data can be
 *  sliced by `metric` on the same `feature_usage` column. */
function sendMetric(metric: string, fields: Record<string, unknown>, devLog: () => void): void {
  if (DATA_MODE === 'live') {
    try {
      const pathname =
        typeof window !== 'undefined' ? window.location.pathname : null;
      const body = JSON.stringify({
        events: [
          {
            event: 'feature_usage',
            timestamp: new Date().toISOString(),
            payload: {
              platform: 'web',
              surface: pathname ? surfaceForPathname(pathname) : 'unknown',
              feature: 'web_vitals',
              metric,
              route: pathname,
              ...fields,
            },
          },
        ],
      });
      // Blob sets Content-Type: application/json — sendBeacon's default
      // text/plain would fail the backend's JSON body parser.
      navigator.sendBeacon(
        `${getApiBaseUrl()}/analytics/events/batch`,
        new Blob([body], { type: 'application/json' }),
      );
    } catch {
      // Telemetry must never break the page it measures.
    }
    return;
  }
  if (process.env.NODE_ENV === 'production') {
    // Fixture production build — no API to POST to, deliberate no-op.
    return;
  }
  devLog();
}

function report(metric: Metric): void {
  sendMetric(
    metric.name,
    {
      value: metric.value,
      rating: metric.rating,
      delta: metric.delta,
      metric_id: metric.id,
      navigation_type: metric.navigationType,
    },
    () => console.info('[vitals]', `${metric.name}=${metric.value}`, `(${metric.rating})`, metric),
  );
}

/**
 * View-transition freeze (wave37 T1 / F1). `startViewTransition`'s update
 * callback runs on the main thread inside the triggering interaction, and
 * the window between `updateCallbackDone` and `ready` — snapshot raster +
 * first new-frame render — is dead time the browser cannot paint, charged
 * to the interaction's INP. Every opted-in navigation reports that gap so
 * a slow route commit can't silently degrade the field metric.
 *
 * Flag line: 80 ms. A route whose commit regularly crosses it should be
 * dropped from the opt-in list or warmed (prefetched) before the
 * transition starts (research F1: p75 < 50 ms, p95 < 150 ms).
 */
export const VT_FREEZE_FLAG_MS = 80;

export function recordViewTransitionFreeze(freezeMs: number): void {
  if (!Number.isFinite(freezeMs) || freezeMs < 0) return;
  const value = Math.round(freezeMs * 10) / 10;
  const rating = value <= 50 ? 'good' : value <= 150 ? 'needs-improvement' : 'poor';
  if (value > VT_FREEZE_FLAG_MS) {
    // Local/dev signal regardless of data mode — this is the route-commit
    // regression F1 wants caught before it reaches field INP.
    console.warn(
      `[vitals] view-transition freeze ${value}ms exceeds the ${VT_FREEZE_FLAG_MS}ms commit line — drop this nav from the opt-in list or prefetch before transitioning`,
    );
  }
  sendMetric(
    'vt_freeze_ms',
    { value, rating },
    () => console.info('[vitals]', `vt_freeze=${value}ms`, `(${rating})`),
  );
}

export function initWebVitals(): void {
  if (armed || typeof window === 'undefined') return;
  armed = true;
  onLCP(report);
  onINP(report);
  onCLS(report);
  onFCP(report);
  onTTFB(report);
}
