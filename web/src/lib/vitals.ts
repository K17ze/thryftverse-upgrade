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
 */

import { onCLS, onFCP, onINP, onLCP, onTTFB, type Metric } from 'web-vitals';
import { DATA_MODE } from './api/client';
import { getApiBaseUrl } from './api/http';

let armed = false;

function report(metric: Metric): void {
  if (DATA_MODE === 'live') {
    try {
      const body = JSON.stringify({
        events: [
          {
            event: 'feature_usage',
            timestamp: new Date().toISOString(),
            payload: {
              surface: 'web',
              feature: 'web_vitals',
              metric: metric.name,
              value: metric.value,
              rating: metric.rating,
              delta: metric.delta,
              metric_id: metric.id,
              route:
                typeof window !== 'undefined' ? window.location.pathname : null,
              navigation_type: metric.navigationType,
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
  console.info('[vitals]', `${metric.name}=${metric.value}`, `(${metric.rating})`, metric);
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
