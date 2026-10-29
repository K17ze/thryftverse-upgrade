'use client';

import Link from 'next/link';
import { Icon } from '@/components/ui/Icon';

/** Published asset terms determine rights, income and exit options. */
export function EducationBand() {
  const steps = [
    {
      title: 'Buy units',
      copy: 'Review the asset’s published rights, fees and custody information before choosing units.',
    },
    {
      title: 'Check income terms',
      copy: 'Distributions depend on the asset’s rights and declared events; they are not guaranteed.',
    },
    {
      title: 'Exit by vote or sale',
      copy: 'Selling depends on market availability, buyer demand and transfer restrictions. Some exits require a holder vote.',
    },
  ] as const;

  return (
    <section aria-labelledby="how-coown-works" className="mt-16 md:grid md:grid-cols-5 md:gap-10">
      <div className="md:col-span-2">
        <h2 id="how-coown-works" className="text-editorial-title text-text-primary">
          How Co-Own works
        </h2>
        <p className="mt-2 max-w-bubble text-body text-text-secondary">
          Understand what each unit represents.
        </p>
        {/* The explainer is a page you can come back to, not a gate you have
            to sit through once. */}
        <Link
          href="/co-own/guide"
          className="group mt-4 inline-flex items-center gap-1.5 text-body font-semibold text-text-primary underline-offset-4 hover:underline"
        >
          The five things to know before your first unit
          <Icon
            name="forward"
            size={16}
            className="text-text-muted transition-transform group-hover:translate-x-0.5"
          />
        </Link>
      </div>
      <div className="mt-6 md:col-span-3 md:mt-0">
        <ol>
          {steps.map((step, i) => (
            <li key={step.title} className="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-3 py-4">
              <span aria-hidden="true" className="text-meta font-semibold text-text-muted tnum">
                {String(i + 1).padStart(2, '0')}
              </span>
              <div>
                <p className="text-body font-semibold text-text-primary">{step.title}</p>
                <p className="mt-0.5 text-body text-text-secondary">{step.copy}</p>
              </div>
            </li>
          ))}
        </ol>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-2 text-meta text-text-muted">
          <Icon name="warning" size={14} className="shrink-0 text-warning-text" />
          <span>
            Capital at risk. Unit prices can fall, and a buyer or exit may not be available.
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
