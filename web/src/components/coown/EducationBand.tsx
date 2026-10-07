'use client';

import Link from 'next/link';
import { useMemo } from 'react';
import { Icon } from '@/components/ui/Icon';
import { useCoOwnAssets } from '@/lib/hooks/coown-queries';
import { coOwnMarkGbp, deriveLifecycleState } from '@/lib/contracts/coown';
import { formatPrice } from '@/lib/utils/format';

/** Education band — a statement on the left, the three mechanics as one
 *  hairline-ruled list on the right, closed by the risk line. The entry
 *  price is the cheapest unit actually on sale across the loaded market
 *  data (shared cache, no extra read); no real minimum → no figure. */
export function EducationBand() {
  const { data: assets } = useCoOwnAssets();
  const fromPrice = useMemo(() => {
    let min: number | null = null;
    for (const a of assets ?? []) {
      const state = deriveLifecycleState(a);
      // Only units you can actually buy set the floor — paused and
      // exiting markets aren't entry points.
      if (state === 'tradingPaused' || state === 'exitUnderway') continue;
      const mark = coOwnMarkGbp(a);
      if (mark > 0 && (min == null || mark < min)) min = mark;
    }
    return min;
  }, [assets]);

  const steps = [
    {
      title: 'Buy units',
      copy: `Claim a fraction of a verified, vaulted asset${
        fromPrice != null ? ` — units from ${formatPrice(fromPrice)}` : ''
      }.`,
    },
    {
      title: 'Earn distributions',
      copy: 'Rental, resale and licensing income is paid per unit, straight to your wallet.',
    },
    {
      title: 'Exit by vote or sale',
      copy: 'Holders vote on exits together, or sell units on the market at any time.',
    },
  ] as const;

  return (
    <section
      aria-labelledby="how-coown-works"
      className="mt-14 border-t border-border-subtle pt-8 md:grid md:grid-cols-5 md:gap-10"
    >
      <div className="md:col-span-2">
        <h2 id="how-coown-works" className="text-editorial-title text-text-primary">
          How Co-Own works
        </h2>
        <p className="mt-2 max-w-bubble text-body text-text-secondary">
          Verified assets, split into tradable units.
        </p>
      </div>
      <div className="mt-6 md:col-span-3 md:mt-0">
        <ol>
          {steps.map((step) => (
            <li key={step.title} className="border-t border-border-subtle py-4">
              <p className="text-body-emphasis font-semibold text-text-primary">{step.title}</p>
              <p className="mt-0.5 text-body text-text-secondary">{step.copy}</p>
            </li>
          ))}
        </ol>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-border-subtle pt-4 text-meta text-text-muted">
          <Icon name="warning" size={14} className="shrink-0 text-warning-text" />
          <span>
            Capital at risk. Unit prices can fall as well as rise, and exits depend on holder votes.
          </span>
          <Link
            href="/help"
            className="font-semibold text-text-primary underline-offset-4 hover:underline"
          >
            Risk disclosure
          </Link>
        </p>
      </div>
    </section>
  );
}
