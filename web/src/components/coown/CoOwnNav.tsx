'use client';

/**
 * CoOwnNav — the one sibling nav for every Co-Own surface. Six views used
 * to carry divergent hand-copied subsets of these links, which is how the
 * current-page marker went missing everywhere at once. One component, one
 * list: each page shows the full destination set and marks itself
 * aria-current="page" while anywhere inside the destination.
 */

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { DATA_MODE } from '@/lib/api/client';

const DESTINATIONS: { href: string; label: string; fixtureOnly?: boolean; primary?: boolean }[] = [
  { href: '/co-own', label: 'Markets' },
  { href: '/co-own/pools', label: 'Pools', fixtureOnly: true },
  { href: '/co-own/leaderboard', label: 'Leaderboard' },
  { href: '/co-own/ledger', label: 'Tape' },
  { href: '/co-own/portfolio', label: 'Portfolio' },
  { href: '/co-own/orders', label: 'Orders' },
  { href: '/co-own/distributions', label: 'Income' },
  { href: '/co-own/alerts', label: 'Alerts' },
  { href: '/co-own/guide', label: 'Guide' },
  { href: '/co-own/create', label: 'Issue', primary: true },
];

export function CoOwnNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Co-Own" className="flex items-center gap-5">
      {DESTINATIONS.filter((d) => !d.fixtureOnly || DATA_MODE !== 'live').map((d) => {
        // The hub index is exact-match only; subroutes mark themselves
        // current while anywhere inside the destination.
        const active = d.href === '/co-own'
          ? pathname === d.href
          : pathname === d.href || pathname.startsWith(`${d.href}/`);
        // The create destination keeps its primary ink — it's an action
        // entry, not a state marker; current styling still wins on page.
        const cls = active
          ? 'text-body font-medium text-text-primary underline underline-offset-4'
          : d.primary
            ? 'text-body font-medium text-text-primary underline-offset-4 hover:underline'
            : 'text-body font-medium text-text-secondary underline-offset-4 hover:text-text-primary hover:underline';
        return (
          <Link
            key={d.href}
            href={d.href}
            aria-current={active ? 'page' : undefined}
            className={cls}
          >
            {d.label}
          </Link>
        );
      })}
    </nav>
  );
}
