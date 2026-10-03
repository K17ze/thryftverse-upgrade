'use client';

/**
 * Web-vitals reporting — the single telemetry seam for render
 * performance. `initWebVitals` registers the four layout-relevant
 * observers (LCP, INP, CLS, FCP — plus TTFB, which is free on the same
 * observer path) once per session; `providers.tsx` mounts it.
 *
 * Sink posture, stated honestly: the web app has no telemetry/analytics
 * pipeline and the API contract exposes no vitals-ingestion endpoint
 * (the backend's /creator/analytics/events is creator product-analytics,
 * not a metric sink), so there is nowhere truthful to POST to. In
 * development every metric logs to the console — the pipeline is
 * exercisable end-to-end and the payload is inspectable. In production
 * `report` is a deliberate no-op rather than a sendBeacon to a route
 * that would 404; when an ingestion contract lands, `report` is the
 * only line that changes.
 */

import { onCLS, onFCP, onINP, onLCP, onTTFB, type Metric } from 'web-vitals';

let armed = false;

function report(metric: Metric): void {
  if (process.env.NODE_ENV === 'production') {
    // No ingestion contract yet — documented no-op, not a dropped write.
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
