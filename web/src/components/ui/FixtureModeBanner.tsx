'use client';

/**
 * FixtureModeBanner — the deployment-truth marker for explicit fixture demos.
 *
 * Production fails closed without configuration (lib/dataMode): a forgotten
 * env never reaches the dataset, and an API base alone selects live. What
 * remains is the explicit choice — `NEXT_PUBLIC_DATA_MODE=fixture` in a
 * production build is a legitimate demo deployment, but a demo that renders
 * the bundled dataset while looking fully functional is a demo masquerading
 * as a live product (§truthful UI). This strip says so on every page: fixed,
 * persistent, one caution-family strip in the offline banner's grammar —
 * same mechanism, different message. Dev builds and live builds never render
 * it.
 *
 * Layout mirrors OfflineBanner: `html[data-fixture-demo] body { padding-top }`
 * reserves the strip height so it never covers the sticky header, and an
 * offline strip stacks below it. Mounted once by PlatformRuntime — the strip
 * and its reserve land in one post-hydration commit (no cover-then-shift
 * frame), the same pattern the offline strip ships.
 */
import { useEffect, useState } from 'react';
import { DATA_MODE } from '@/lib/api/client';
import { isFixtureDemoDeployment } from '@/lib/dataMode';

export function FixtureModeBanner() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const loud = mounted && isFixtureDemoDeployment(DATA_MODE);

  // Mirror onto <html data-fixture-demo> so globals.css can reserve strip
  // height (and stack an offline strip below it).
  useEffect(() => {
    if (!loud) return;
    document.documentElement.dataset.fixtureDemo = '';
    return () => {
      delete document.documentElement.dataset.fixtureDemo;
    };
  }, [loud]);

  if (!loud) return null;

  return (
    <div className="fixture-strip fixed inset-x-0 top-0 z-toast flex items-center justify-center border-b border-warning-border bg-warning-subtle px-4 text-warning-text">
      <p className="truncate text-meta">
        Demo deployment — sample data, not a live marketplace.
      </p>
    </div>
  );
}