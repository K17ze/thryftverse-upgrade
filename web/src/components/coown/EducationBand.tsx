'use client';

import Link from 'next/link';
import { useMemo } from 'react';
import { Icon } from '@/components/ui/Icon';
import { useCoOwnAssets } from '@/lib/hooks/coown-queries';
import { coOwnMarkGbp, deriveLifecycleState } from '@/lib/contracts/coown';
import { formatPrice } from '@/lib/utils/format';

/** Education band — three quiet steps, one honest risk line. The entry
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
      icon: 'layers',
      title: 'Buy units',
      copy: `Claim a fraction of a verified, vaulted asset${
        fromPrice != null ? ` — units from ${formatPrice(fromPrice)}` : ''
      }.`,
    },
    {
      icon: 'payout',
      title: 'Earn distributions',
      copy: 'Rental, resale and licensing income is paid per unit, straight to your wallet.',
    },
    {
      icon: 'people',
      title: 'Exit by vote or sale',
      copy: 'Holders vote on exits together, or sell units on the market at any time.',
    },
  ] as const;

  return (
    <section aria-labelledby="how-coown-works" className="mt-14 border-t border-border-subtle pt-8">
      <h2 id="how-coown-works" className="text-editorial-title text-text-primary">
        How Co-Own works
      </h2>
      <ol className="mt-6 grid gap-8 sm:grid-cols-3 sm:gap-6">
        {steps.map((step, i) => (
          <li key={step.title}>
            <div className="flex items-center gap-2.5">
              <Icon name={step.icon} size={20} className="text-antique-gold" />
              <span className="text-label tracking-label text-text-muted">
                {String(i + 1).padStart(2, '0')}
              </span>
            </div>
            <h3 className="mt-2.5 text-body-emphasis font-semibold text-text-primary">{step.title}</h3>
            <p className="mt-1.5 max-w-bubble text-body text-text-secondary">{step.copy}</p>
          </li>
        ))}
      </ol>
      <p className="mt-8 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-border-subtle pt-4 text-meta text-text-muted">
        <Icon name="warning" size={14} className="shrink-0 text-warning-text" />
        <span>Capital at risk. Unit prices can fall as well as rise, and exits depend on holder votes.</span>
        <Link
          href="/help"
          className="font-semibold text-text-primary underline-offset-4 hover:underline"
        >
          Risk disclosure
        </Link>
      </p>
    </section>
  );
}
